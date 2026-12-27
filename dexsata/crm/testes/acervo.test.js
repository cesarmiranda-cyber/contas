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
  const foto = () => JSON.parse(JSON.stringify({ arquivos: [...f.arquivos.keys()], pastas: [...f.pastas.keys()], auditoria: a.db.all("SELECT * FROM auditoria WHERE acao <> 'arquivo.baixado' ORDER BY 1") }));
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

// ---------- revisão: regra de acesso por tabela e entrada estranha ----------
// Cada rota com os seis perfis, outra advogada e sem perfil. Quem passa da regra manda um dado que o servidor recusa (400) ou
// só lê; nada da tabela grava.
test('acesso por tabela: cada rota do acervo com os seis perfis, outra advogada e sem perfil, sem gravar nada', async (t) => {
  const c = await cena(t);
  const QUEM = [999, 901, 902, 903, 904, 905, 906, 907];
  const tabela = [
    ['GET', '/api/acervo/listar?classe=jurisprudencias', null, [403, 200, 200, 403, 403, 200, 403, 200]],
    ['GET', `/api/acervo/baixar?classe=jurisprudencias&arquivo=${c.x.juros}`, null, [403, 200, 200, 403, 403, 200, 403, 200]],
    ['POST', '/api/acervo/enviar', { classe: 'outra', categoria: 'Trabalhista', arquivo: { nome: 'x.pdf', base64: PDF } }, [403, 400, 400, 403, 403, 403, 403, 403]],
    ['POST', '/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: '-3' }, [403, 400, 400, 403, 403, 403, 403, 403]],
  ];
  const antes = c.foto(), errados = [];
  for (const [metodo, caminho, corpo, esperado] of tabela) {
    for (const [i, usuario] of QUEM.entries()) {
      const r = metodo === 'GET' ? await c.a.get(caminho, { usuario }) : await c.a.post(caminho, corpo, { usuario });
      if (r.status !== esperado[i]) errados.push(`${metodo} ${caminho.split('?')[0]} · ${usuario}: ${r.status} (esperado ${esperado[i]})`);
      if (r.status === 403) assert.ok(!r.bytes.includes(PDF_BYTES), `${caminho} · ${usuario}: a recusa levou o arquivo`);
    }
  }
  assert.deepEqual(errados, []);
  assert.deepEqual(c.foto(), antes, 'algum pedido da tabela gravou');
  assert.equal((await c.a.get('/api/acervo/listar?classe=modelos', { usuario: null })).status, 401);
});

test('entrada estranha: __proto__, lista, objeto, texto gigante, base64 inválido, PDF falso, arquivo grande e arquivo de fora', async (t) => {
  const c = await cena(t);
  for (const classe of ['__proto__', 'constructor', 'toString', 'Jurisprudencias']) assert.equal((await c.listar({ classe })).status, 400, classe);
  assert.equal((await c.listar({ classe: 'jurisprudencias', categoria: 'c'.repeat(81) })).status, 400);
  const proto = await c.listar({ classe: 'jurisprudencias', categoria: '__proto__' });
  assert.deepEqual([proto.status, proto.corpo.encontrados], [200, 0]);
  for (const arquivo of ['__proto__', '0', '1.5', '1e3', `${c.x.juros}abc`]) {
    assert.equal((await c.a.get(`/api/acervo/baixar?classe=jurisprudencias&arquivo=${encodeURIComponent(arquivo)}`, { usuario: 905 })).status, 400, arquivo);
  }
  const caso = c.f.pasta(IDS.drive.Clientes, 'Cliente qualquer'), deCaso = c.f.arquivo(caso, 'Contrato.pdf', PDF_BYTES);
  const fora = await c.a.get(`/api/acervo/baixar?classe=jurisprudencias&arquivo=${deCaso}`, { usuario: 905 });
  assert.equal(fora.status, 404, 'arquivo da pasta de um caso não sai pelo acervo');
  assert.ok(!fora.bytes.includes(PDF_BYTES));
  const enviar = (corpo) => c.a.post('/api/acervo/enviar', corpo, { usuario: 902 });
  const ok = { classe: 'jurisprudencias', categoria: 'Trabalhista' };
  for (const corpo of [
    { ...ok, classe: ['jurisprudencias'] },
    { ...ok, classe: '__proto__' },
    { ...ok, categoria: '__proto__' },
    { ...ok, categoria: ['Trabalhista'] },
    { ...ok, categoria: { nome: 'Trabalhista' } },
    { ...ok, categoria: 'T'.repeat(81) },
    { ...ok, arquivo: [{ nome: 'x.pdf', base64: PDF }] },
    { ...ok, arquivo: { nome: { x: 1 }, base64: PDF } },
    { ...ok, arquivo: { nome: 'x.pdf', base64: '%%% isto não é base64 %%%' } },
    { ...ok, arquivo: { nome: 'x.exe', base64: PDF } },
    { ...ok, arquivo: { nome: 'x.pdf', base64: DOCX } },
  ]) await c.recusa(() => enviar(corpo), 400);
  // nome gigante: o domínio encurta (o Drive não guarda o texto inteiro), sem perder a extensão
  const longo = await enviar({ ...ok, arquivo: { nome: `${'n'.repeat(5000)}.pdf`, base64: PDF } });
  assert.equal(longo.status, 200, JSON.stringify(longo.corpo).slice(0, 200));
  assert.ok(longo.corpo.arquivo.nome.length <= 120 && longo.corpo.arquivo.nome.endsWith('.pdf'), longo.corpo.arquivo.nome);
  assert.equal(c.f.arquivos.get(longo.corpo.arquivo.id).NAME, longo.corpo.arquivo.nome);
  await c.recusa(() => c.a.post('/api/acervo/enviar', `{"__proto__":{"classe":"jurisprudencias"},"categoria":"Trabalhista","arquivo":{"nome":"x.pdf","base64":"${PDF}"}}`, { usuario: 902 }), 400);
  const grande = Buffer.concat([PDF_BYTES, Buffer.alloc(10 * 1024 * 1024 + 100000, 0x20)]).toString('base64');
  await c.recusa(() => enviar({ ...ok, arquivo: { nome: 'grande.pdf', base64: grande } }), 413);
  for (const arquivo of [{}, [c.x.juros], '__proto__', true, `${c.x.juros} `.repeat(2)]) {
    await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo }, { usuario: 902 }), 400);
  }
  // a pasta de uma tese não é um arquivo do acervo: não vai para a lixeira por aqui
  await c.recusa(() => c.a.post('/api/acervo/apagar', { classe: 'jurisprudencias', arquivo: caso }, { usuario: 902 }), 404);
  // e listar/baixar não gravam nada
  const antes = c.foto();
  await c.listar({ classe: 'modelos', busca: 'replica' });
  await c.a.get(`/api/acervo/baixar?classe=modelos&arquivo=${c.x.replica}`, { usuario: 905 });
  assert.deepEqual(c.foto(), antes);
});
