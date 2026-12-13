'use strict';
// Módulo "acervo" (crm/modulos/acervo.js): #acervo/<classe>. Quem tem o módulo lista e baixa; diretoria e coordenação
// técnica também enviam (na subpasta de uma tese) e apagam (lixeira do Drive). Entrada conferida; recusa não grava nada.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const IDS = require('../../bitrix/ids.json');

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const PDF = PDF_BYTES.toString('base64');
const DOCX_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('modelo em Word')]);
const DOCX = DOCX_BYTES.toString('base64');

async function cena(t) {
  const a = await montar({ modulos: ['acervo'] });
  t.after(() => a.fechar());
  const f = a.f;
  const veic = f.pasta(IDS.drive['Jurisprudências'], 'Revisão de veículos'), trab = f.pasta(IDS.drive['Jurisprudências'], 'Trabalhista');
  const mod = f.pasta(IDS.drive['Modelos de peça'], 'Revisão de veículos');
  const x = {
    juros: f.arquivo(veic, 'TJRS · apelação cível · capitalização de juros.pdf', PDF_BYTES),
    stj: f.arquivo(veic, 'STJ · recurso repetitivo · capitalização mensal.pdf', PDF_BYTES),
    tst: f.arquivo(trab, 'TST · horas extras habituais.pdf', PDF_BYTES),
    solta: f.arquivo(IDS.drive['Jurisprudências'], 'Sem pasta · decisão avulsa.pdf', PDF_BYTES),
    replica: f.arquivo(mod, 'Réplica · TJRS · contrato divergente.docx', DOCX_BYTES),
  };
  const foto = () => JSON.parse(JSON.stringify({ arquivos: [...f.arquivos.keys()], pastas: [...f.pastas.keys()], auditoria: a.db.all('SELECT * FROM auditoria ORDER BY 1') }));
  async function recusa(pedido, status) {
    const antes = foto();
    const r = await pedido();
    assert.equal(r.status, status, JSON.stringify(r.corpo));
    assert.deepEqual(foto(), antes, 'a recusa gravou alguma coisa');
  }
  const listar = (q, usuario = 905) => a.get(`/api/acervo/listar?${new URLSearchParams(q)}`, { usuario });
  return { a, f, x, foto, recusa, listar };
}

test('acesso: sem perfil e perfis sem acervo recebem 403; a advogada vê e baixa, mas não envia nem apaga', async (t) => {
  const c = await cena(t);
  for (const u of [999, 903, 904, 906]) assert.equal((await c.listar({ classe: 'jurisprudencias' }, u)).status, 403, `usuário ${u}`);
  const r = await c.listar({ classe: 'jurisprudencias' });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.podeEditar, false);
  assert.deepEqual(r.corpo.categoriasDeEnvio, []);
  assert.equal((await c.a.get(`/api/acervo/baixar?classe=jurisprudencias&arquivo=${c.x.juros}`, { usuario: 905 })).status, 200);
  await c.recusa(() => c.a.post('/api/acervo/enviar', { classe: 'jurisprudencias', categoria: 'Trabalhista', arquivo: { nome: 'x.pdf', base64: PDF } }, { usuario: 905 }), 403);
  await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: c.x.juros }, { usuario: 905 }), 403);
  await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: c.x.juros }, { usuario: 902, semXDX: true }), 403);
});

test('listar: busca por todas as palavras, filtro por tese (e pelos soltos na raiz), contagem por tese', async (t) => {
  const c = await cena(t);
  const tudo = (await c.listar({ classe: 'jurisprudencias' })).corpo;
  assert.equal(tudo.total, 4);
  assert.deepEqual(tudo.categorias.map((x) => [x.id, x.n]), [['Revisão de veículos', 2], ['Trabalhista', 1], ['-', 1]]);
  const busca = (await c.listar({ classe: 'jurisprudencias', busca: 'capitalizacao TJRS' })).corpo;
  assert.deepEqual(busca.itens.map((x) => x.id), [c.x.juros], 'sem acento também acha');
  assert.equal(busca.encontrados, 1);
  assert.deepEqual((await c.listar({ classe: 'jurisprudencias', categoria: 'Trabalhista' })).corpo.itens.map((x) => x.id), [c.x.tst]);
  assert.deepEqual((await c.listar({ classe: 'jurisprudencias', categoria: '-' })).corpo.itens.map((x) => x.id), [c.x.solta]);
  const modelos = (await c.listar({ classe: 'modelos' })).corpo;
  assert.deepEqual([modelos.nome, modelos.formato, modelos.total], ['Modelos de peça', 'Word (.docx)', 1]);
  assert.equal((await c.listar({ classe: 'outra' })).status, 400);
  assert.equal((await c.listar({ classe: 'modelos', busca: 'x'.repeat(81) })).status, 400);
});

test('baixar: só arquivo de dentro da classe pedida', async (t) => {
  const c = await cena(t);
  const r = await c.a.get(`/api/acervo/baixar?classe=modelos&arquivo=${c.x.replica}`, { usuario: 905 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.bytes, DOCX_BYTES);
  assert.equal((await c.a.get(`/api/acervo/baixar?classe=modelos&arquivo=${c.x.juros}`, { usuario: 905 })).status, 404);
  assert.equal((await c.a.get('/api/acervo/baixar?classe=modelos&arquivo=abc', { usuario: 905 })).status, 400);
});

test('enviar: PDF de jurisprudência e Word de modelo, na subpasta de uma tese conhecida', async (t) => {
  const c = await cena(t);
  const r = await c.a.post('/api/acervo/enviar', { classe: 'jurisprudencias', categoria: 'Revisão de empréstimos', arquivo: { nome: 'STJ · súmula 530.pdf', base64: PDF } }, { usuario: 902 });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const guardado = c.f.arquivos.get(r.corpo.arquivo.id);
  assert.equal(c.f.pastas.get(Number(guardado.PARENT_ID)).NAME, 'Revisão de empréstimos');
  assert.equal(Number(c.f.pastas.get(Number(guardado.PARENT_ID)).PARENT_ID), IDS.drive['Jurisprudências']);
  const m = await c.a.post('/api/acervo/enviar', { classe: 'modelos', categoria: 'Revisão de veículos', arquivo: { nome: 'Apelação · revisional.docx', base64: DOCX } }, { usuario: 901 });
  assert.equal(m.status, 200, JSON.stringify(m.corpo));
  assert.equal((await c.listar({ classe: 'modelos' })).corpo.total, 2);
  await c.recusa(() => c.a.post('/api/acervo/enviar', { classe: 'modelos', categoria: 'Revisão de veículos', arquivo: { nome: 'x.pdf', base64: PDF } }, { usuario: 902 }), 400);
  await c.recusa(() => c.a.post('/api/acervo/enviar', { classe: 'jurisprudencias', categoria: 'Pasta inventada', arquivo: { nome: 'x.pdf', base64: PDF } }, { usuario: 902 }), 400);
  await c.recusa(() => c.a.post('/api/acervo/enviar', { classe: 'jurisprudencias', categoria: 'Trabalhista', arquivo: 'x.pdf' }, { usuario: 902 }), 400);
  await c.recusa(() => c.a.post('/api/acervo/enviar', { classe: 'jurisprudencias', categoria: 'Trabalhista', arquivo: { nome: 'x.pdf', base64: Buffer.from('não é pdf').toString('base64') } }, { usuario: 902 }), 400);
});

test('apagar: vai para a lixeira do Drive, com auditoria; arquivo de fora do acervo não sai', async (t) => {
  const c = await cena(t);
  const caso = c.f.pasta(IDS.drive.Clientes, 'Cliente qualquer'), deCaso = c.f.arquivo(caso, 'Contrato.pdf', PDF_BYTES);
  await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: deCaso }, { usuario: 902 }), 404);
  await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'modelos', arquivo: c.x.juros }, { usuario: 902 }), 404);
  await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: '-3' }, { usuario: 902 }), 400);
  const r = await c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: c.x.tst }, { usuario: 902 });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.nome, 'TST · horas extras habituais.pdf');
  assert.equal(c.f.arquivos.has(c.x.tst), false);
  const aud = c.a.db.get("SELECT quem_id, acao FROM auditoria WHERE acao = 'acervo.apagar'");
  assert.deepEqual({ ...aud }, { quem_id: '902', acao: 'acervo.apagar' });
  assert.equal((await c.listar({ classe: 'jurisprudencias' })).corpo.total, 3);
});
