'use strict';
// Testes dos defeitos achados na auditoria do Portal (A1, A2, A5, M5, M6, M7, M9, B1–B5). Nenhum fala com a rede.
// Rodar: node --test portal/portal.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { criarApp } = require('./server');
const Falso = require('./bitrix-falso');
const Bitrix = require('./bitrix');
const IDS = require('../bitrix/ids.json');

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const SEGREDO = 'segredo-interno-de-teste-com-mais-de-32-caracteres';
const RAPIDO = { esperas: [1, 1, 1] };
const metodoDe = (url) => String(url).split('/').pop();
const resposta = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo });

// Bitrix24 de mentira com espera em cada chamada, contagem por método e falhas sob encomenda: falhas[metodo] = [tipo, ...]
function bancada(opcoes = RAPIDO) {
  const f = Falso.criar(), conta = {}, falhas = {};
  let noAr = 0, pico = 0;
  const buscar = async (url, o) => {
    const m = metodoDe(url); conta[m] = (conta[m] || 0) + 1;
    noAr++; pico = Math.max(pico, noAr);
    try {
      await new Promise((ok) => setTimeout(ok, 5));
      const tipo = (falhas[m] || []).shift();
      if (tipo === 'limite') return resposta(503, { error: 'QUERY_LIMIT_EXCEEDED', error_description: 'Too many requests' });
      if (tipo === '503') return { ok: false, status: 503, json: async () => { throw new SyntaxError('html'); } };
      if (tipo === 'rede') throw new TypeError('fetch failed');
      if (tipo === 'tempo') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      if (tipo === 'erro') return resposta(500, { error: 'INTERNAL', error_description: 'falha interna' });
      if (typeof tipo === 'function') return tipo();
      return await f.buscar(url, o);
    } finally { noAr--; }
  };
  const bx = Bitrix.criar('https://falso/rest/1/x/', buscar, opcoes);
  return { f, bx, conta, falhas, pico: () => pico };
}
const casoRascunho = (f, empresa, campos = {}) => f.novo('Indicações', 'Rascunho', empresa, { TITLE: 'Caso', UF_CRM_DX_TESE: f.lista('TESE', 'Agronegócio'), UF_CRM_DX_NUMERO: 'SOL-2026-0001', ...campos });

async function subir(bx) {
  const app = criarApp({ banco: ':memory:', bitrix: bx, tokenInterno: SEGREDO, cookieSeguro: false });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  const chamar = async (caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(base + caminho, { method: corpo ? 'POST' : 'GET', headers: { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...cabecalhos }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, corpo: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const entrar = async (empresaId, email) => {
    const c = await chamar('/interno/parceira', { empresaId, nome: `Admin ${empresaId}`, email }, { 'X-DX-Interno': SEGREDO });
    await chamar('/api/convite', { token: c.corpo.convite, senha: 'SenhaForte123' });
    return (await chamar('/api/entrar', { email, senha: 'SenhaForte123' })).cookie;
  };
  return { ...app, base, chamar, entrar, fechar: () => new Promise((ok) => app.servidor.close(() => { app.db.close(); ok(); })) };
}
const cru = (porta, texto) => new Promise((ok, falha) => {
  let dados = '';
  const s = net.connect(porta, '127.0.0.1', () => s.write(texto));
  s.on('data', (d) => { dados += d; }); s.on('error', falha);
  s.on('close', () => ok(dados));
  setTimeout(() => s.end(), 300);
});

test('A1: linha de pedido com endereço malformado recebe 400 e o servidor continua de pé', async (t) => {
  const app = await subir(Falso.criar().bx); t.after(app.fechar);
  const porta = app.servidor.address().port;
  for (const linha of ['GET //[ HTTP/1.1', 'GET http://[ HTTP/1.1']) {
    const r = await cru(porta, `${linha}\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.match(r.split('\r\n')[0], /^HTTP\/1\.1 400/, linha);
  }
  assert.equal((await app.chamar('/saude')).status, 200);
});

test('A1: falha fora do try do tratador vira 500 limpo, sem derrubar o processo', async (t) => {
  const app = await subir(Falso.criar().bx); t.after(app.fechar);
  const erro = console.error; console.error = () => {}; t.after(() => { console.error = erro; });
  // req.headers['x-forwarded-for'] estoura antes do try: simula um defeito qualquer fora da proteção
  app.servidor.prependListener('request', (req) => { if (req.url === '/quebra') Object.defineProperty(req, 'headers', { get() { throw new Error('defeito'); } }); });
  const r = await fetch(app.base + '/quebra', { signal: AbortSignal.timeout(3000) });   // antes: ficava sem resposta para sempre
  assert.equal(r.status, 500);
  assert.equal((await app.chamar('/saude')).status, 200);
});

test('A2: dois anexos simultâneos no mesmo caso ficam os dois no checklist', async () => {
  const { f, bx } = bancada();
  const id = casoRascunho(f, 501);
  await bx.anexar(501, id, 'procuracao', 'proc.pdf', PDF);   // pastas já criadas: o teste é só sobre a gravação do checklist
  await Promise.all([bx.anexar(501, id, 'rg_cpf', 'rg.pdf', PDF), bx.anexar(501, id, 'residencia', 'res.pdf', PDF)]);
  const enviados = (await bx.caso(501, id)).checklist.filter((i) => i.situacao === 'enviado').map((i) => i.item).sort();
  assert.deepEqual(enviados, ['procuracao', 'residencia', 'rg_cpf']);
  // caso novo, os dois envios criando a pasta ao mesmo tempo: uma pasta só, os dois gravados
  const id2 = casoRascunho(f, 501, { UF_CRM_DX_NUMERO: 'SOL-2026-0002' });
  await Promise.all([bx.anexar(501, id2, 'rg_cpf', 'rg.pdf', PDF), bx.anexar(501, id2, 'residencia', 'res.pdf', PDF)]);
  assert.equal((await bx.caso(501, id2)).checklist.filter((i) => i.situacao === 'enviado').length, 2);
  assert.equal([...f.pastas.values()].filter((p) => p.NAME === 'SOL-2026-0002').length, 1);
});

test('A2: dois anexos simultâneos no mesmo prazo e um pedido de baixa não se apagam', async () => {
  const { f, bx } = bancada();
  const caso = casoRascunho(f, 501);
  const prazo = f.novo('Diligências da parceira', 'Em andamento', 501, { TITLE: 'Docs', UF_CRM_DX_CASO: caso, UF_CRM_DX_ITENS: ['Extrato', 'Comprovante'] });
  await Promise.all([bx.anexarPrazo(501, prazo, 1, 'a.pdf', PDF), bx.anexarPrazo(501, prazo, 2, 'b.pdf', PDF)]);
  const p = (await bx.prazos(501)).find((x) => x.id === prazo);
  assert.ok(p.itens.every((i) => i.arquivo), JSON.stringify(p.itens));
  const prazo2 = f.novo('Diligências da parceira', 'Em andamento', 501, { TITLE: 'Docs 2', UF_CRM_DX_CASO: caso, UF_CRM_DX_ITENS: ['Extrato', 'Comprovante'] });
  await bx.anexarPrazo(501, prazo2, 1, 'a.pdf', PDF);
  await Promise.all([bx.anexarPrazo(501, prazo2, 2, 'b.pdf', PDF).catch(() => {}),
    bx.pedirBaixa(501, prazo2, 'Ana', '2026-12-01T10:00:00Z', { motivo: 'Outro', tentativas: [{ data: '2026-11-01', meio: 'tel', resultado: 'sem resposta' }], informacoes: 'x'.repeat(20) })]);
  const extra = JSON.parse(f.negocios.get(prazo2).UF_CRM_DX_TENTATIVAS);
  assert.ok(extra.itens['1'] && extra.itens['2'], 'os dois anexos ficaram'); assert.equal(extra.tentativas.length, 1);
});

test('A2: na tela, os botões de anexar ficam desligados durante o envio', () => {
  const pagina = require('node:fs').readFileSync(require('node:path').join(__dirname, 'public', 'index.html'), 'utf8');
  assert.match(pagina, /anexar: async[^\n]*enviando\(/);
  assert.match(pagina, /anexarprazo: async[^\n]*enviando\(/);
  assert.match(pagina, /\[data-a=anexar\],\[data-a=anexarprazo\][^\n]*\n\s*bts\.forEach\(\(b\) => \{ b\.disabled = true/);
});

test('A5: a lista de casos busca os nomes dos advogados em lote, e falha não fica guardada', async () => {
  const { f, bx, conta, falhas } = bancada();
  for (let i = 0; i < 30; i++) f.novo('Indicações', 'Aguardando distribuição', 501, { TITLE: `c${i}`, UF_CRM_DX_ADVOGADO: i % 2 ? '905' : '907' });
  falhas['user.get'] = ['erro'];
  const a = await bx.casos(501);
  assert.equal(a[0].advogado, '', 'na falha o nome vem vazio');
  assert.equal(conta['user.get'], 1, 'um user.get para os 30 casos');
  const b = await bx.casos(501);
  assert.equal(b[0].advogado, 'Dra. Helena Prado', 'a falha anterior não ficou guardada');
  assert.equal(conta['user.get'], 2);
  await Promise.all([bx.casos(501), bx.casos(501), bx.chamados(501), bx.prazos(501)]);
  assert.equal(conta['user.get'], 2, 'nomes guardados não são buscados de novo');
});

test('A5: nomes guardados vencem depois da validade', async () => {
  const { f, bx, conta } = bancada({ ...RAPIDO, validadeNome: 0 });
  f.novo('Indicações', 'Aguardando distribuição', 501, { TITLE: 'c', UF_CRM_DX_ADVOGADO: '905' });
  await bx.casos(501); await new Promise((ok) => setTimeout(ok, 5)); await bx.casos(501);
  assert.equal(conta['user.get'], 2);
});

test('M5: limite e 503 em leitura são repetidos; persistindo, viram 503 com mensagem amigável', async () => {
  const { f, bx, falhas, conta } = bancada();
  const id = casoRascunho(f, 501);
  falhas['crm.deal.get'] = ['limite', '503'];
  assert.equal((await bx.caso(501, id)).id, id);
  for (const tipo of ['limite', '503', 'rede']) {
    falhas['crm.deal.get'] = [tipo, tipo, tipo, tipo];
    await assert.rejects(bx.caso(501, id), (e) => e.status === 503 && /Bitrix24/.test(e.message), tipo);
  }
  falhas['crm.deal.get'] = ['tempo'];
  await assert.rejects(bx.caso(501, id), (e) => e.status === 503);
  falhas['crm.deal.get'] = ['erro'];
  await assert.rejects(bx.caso(501, id), (e) => e.status === 502);
  await assert.rejects(bx.caso(501, 99999999), (e) => e.status === 404, 'NOT_FOUND de verdade é 404');
  // escrita que cria registro nunca é repetida
  const antes = conta['crm.deal.add'] || 0;
  falhas['crm.deal.add'] = ['limite'];
  await assert.rejects(bx.abrirChamado(501, 'Ana', { destino: 'Financeiro', assunto: 'Assunto', mensagem: 'Mensagem longa' }), (e) => e.status === 503);
  assert.equal(conta['crm.deal.add'] - antes, 1);
  falhas['crm.timeline.comment.add'] = ['rede'];
  const c0 = conta['crm.timeline.comment.add'] || 0;
  await assert.rejects(bx.observar(501, id, 'Ana', 'Olá'), (e) => e.status === 503);
  assert.equal(conta['crm.timeline.comment.add'] - c0, 1);
});

test('M5: no máximo 2 chamadas ao Bitrix24 no ar ao mesmo tempo', async () => {
  const { f, bx, pico } = bancada();
  for (let i = 0; i < 10; i++) f.novo('Indicações', 'Aguardando distribuição', 501, { TITLE: `c${i}`, UF_CRM_DX_ADVOGADO: String(900 + i) });
  await Promise.all([bx.casos(501), bx.prazos(501), bx.chamados(501), bx.faturas(501), bx.materiais()]);
  assert.ok(pico() <= 2, `pico ${pico()}`);
});

test('M5: pelo servidor, Bitrix24 com limite vira 503 (não 404 nem 500)', async (t) => {
  const { f, bx, falhas } = bancada();
  const app = await subir(bx); t.after(app.fechar);
  const erro = console.error; console.error = () => {}; t.after(() => { console.error = erro; });
  const ck = await app.entrar(501, 'a@a.test');
  const id = casoRascunho(f, 501);
  falhas['crm.deal.get'] = ['limite', 'limite', 'limite', 'limite'];
  const r = await app.chamar(`/api/caso?id=${id}`, null, { Cookie: ck });
  assert.equal(r.status, 503); assert.match(r.corpo.erro, /Bitrix24/);
  falhas['crm.deal.list'] = ['rede', 'rede', 'rede', 'rede'];
  assert.equal((await app.chamar('/api/casos', null, { Cookie: ck })).status, 503);
});

test('M6: chamado cuja mensagem não grava é desfeito e devolve erro', async () => {
  const { f, bx, falhas } = bancada();
  const erro = console.error; console.error = () => {};
  try {
    const antes = f.negocios.size;
    falhas['crm.timeline.comment.add'] = ['erro'];
    await assert.rejects(bx.abrirChamado(501, 'Ana', { destino: 'Financeiro', assunto: 'Assunto', mensagem: 'Mensagem longa' }), (e) => e.status === 502);
    assert.equal(f.negocios.size, antes, 'o negócio criado foi apagado');
    falhas['crm.deal.update'] = ['erro'];
    await assert.rejects(bx.criarDefesa(501, 'Ana', { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS', autor: 'Fulano', tipoAcao: 'Cobrança', ar: '', contra: 'CNPJ da empresa' }));
    assert.equal(f.negocios.size, antes);
    falhas['crm.deal.update'] = ['erro'];
    await assert.rejects(bx.criarIndicacao(501, 'Ana', { nome: 'Maria Silva', cpf: '52998224725', telefone: '51999990000', tese: 'Agronegócio', procedimento: '', resumo: '', casoOrigem: 0 }));
    assert.equal(f.negocios.size, antes);
  } finally { console.error = erro; }
});

test('M6: a mesma chave de envio não cria um segundo negócio', async (t) => {
  const { f, bx } = bancada();
  const app = await subir(bx); t.after(app.fechar);
  const ck = await app.entrar(501, 'a@a.test');
  const chamado = { destino: 'Financeiro', assunto: 'Dúvida da fatura', mensagem: 'Qual o vencimento da fatura?', chave: 'chave-envio-0001' };
  const [r1, r2] = await Promise.all([app.chamar('/api/chamados', chamado, { Cookie: ck }), app.chamar('/api/chamados', chamado, { Cookie: ck })]);
  const r3 = await app.chamar('/api/chamados', chamado, { Cookie: ck });
  assert.equal(r1.status, 200); assert.equal(r1.corpo.id, r2.corpo.id); assert.equal(r1.corpo.id, r3.corpo.id);
  assert.equal([...f.negocios.values()].filter((d) => d.TITLE === 'Dúvida da fatura').length, 1);
  const r4 = await app.chamar('/api/chamados', { ...chamado, chave: 'chave-envio-0002' }, { Cookie: ck });
  assert.notEqual(r4.corpo.id, r1.corpo.id, 'chave nova é um envio novo');
  const ind = { nome: 'Maria da Silva', cpf: '529.982.247-25', telefone: '51999990000', tese: 'Agronegócio', resumo: 'Resumo', chave: 'chave-indicacao-1' };
  const [i1, i2] = await Promise.all([app.chamar('/api/indicacoes', ind, { Cookie: ck }), app.chamar('/api/indicacoes', ind, { Cookie: ck })]);
  assert.equal(i1.corpo.id, i2.corpo.id);
});

test('M7: pasta que já existe (DISK_OBJ_22000) é procurada de novo e usada', async () => {
  const { f, bx, falhas } = bancada();
  const id = casoRascunho(f, 501);
  // a pasta do cliente nasceu entre a procura e a criação (outro envio): a primeira procura não a vê
  const pai = IDS.drive.Clientes;
  f.pastas.set(9001, { ID: 9001, NAME: 'Empresa 501', TYPE: 'folder', PAI: pai });
  falhas['disk.folder.getchildren'] = [() => resposta(200, { result: [] })];
  const ck = await bx.anexar(501, id, 'rg_cpf', 'rg.pdf', PDF);
  assert.equal(ck.find((i) => i.item === 'rg_cpf').situacao, 'enviado');
  assert.equal([...f.pastas.values()].filter((p) => p.NAME === 'Empresa 501').length, 1);
  assert.equal([...f.pastas.values()].find((p) => p.NAME === 'SOL-2026-0001').PAI, 9001);
});

test('M9: CPF gravado com pontuação também é achado', async () => {
  const { f, bx } = bancada();
  const CPF = IDS.camposReaproveitados.contatoCpf;
  const contato = f.seq(); f.contatos.set(contato, { ID: contato, NAME: 'João', LAST_NAME: 'Souza', [CPF]: '529.982.247-25' });
  f.novo('Indicações', 'Aguardando distribuição', 501, { TITLE: 'c', CONTACT_ID: contato });
  const r = await bx.cpfNaCarteira(501, '52998224725');
  assert.equal(r.existe, true); assert.equal(r.nome, 'João Souza');
  const n = await bx.criarIndicacao(501, 'Ana', { nome: 'João Souza', cpf: '52998224725', telefone: '51999990000', tese: 'Agronegócio', procedimento: '', resumo: '', casoOrigem: 0 });
  assert.equal(Number(f.negocios.get(n.id).CONTACT_ID), contato, 'reaproveita o contato, sem duplicar');
  assert.equal(f.contatos.size, 1);
});

test('B1: a auditoria tem índice por empresa (também em banco antigo)', () => {
  const { DatabaseSync } = require('node:sqlite');
  const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'portal-')), 'antigo.db');
  const velho = new DatabaseSync(arq);
  velho.exec('CREATE TABLE auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, empresa_id INTEGER, usuario_id INTEGER, quem TEXT NOT NULL, acao TEXT NOT NULL, alvo TEXT, detalhe TEXT, ip TEXT)'); velho.close();
  const { db } = criarApp({ banco: arq, bitrix: Falso.criar().bx });
  const plano = db.prepare('EXPLAIN QUERY PLAN SELECT quando FROM auditoria WHERE empresa_id = ? ORDER BY id DESC LIMIT 200').all(1).map((l) => l.detail).join(' ');
  db.close();
  assert.match(plano, /USING INDEX auditoria_empresa/);
});

test('B2: materiais passam da primeira página; listas longas são cortadas com aviso', async () => {
  const pagina = (de, total, prefixo) => ({ result: Array.from({ length: Math.min(50, total - de) }, (_, i) => ({ ID: String(de + i + 1), NAME: `${prefixo}${de + i + 1}.pdf`, TYPE: 'file', SIZE: '1' })), ...(de + 50 < total ? { next: de + 50 } : {}), total });
  const bx = Bitrix.criar('https://falso/rest/1/x/', async (url, o) => resposta(200, pagina(JSON.parse(o.body).start || 0, 120, 'm')), RAPIDO);
  assert.equal((await bx.materiais()).length, 120);
  const avisos = [], erro = console.error; console.error = (...a) => avisos.push(a.join(' '));
  try {
    const bx2 = Bitrix.criar('https://falso/rest/1/x/', async (url, o) => resposta(200, pagina(JSON.parse(o.body).start || 0, 5000, 'x')), RAPIDO);
    assert.equal((await bx2.materiais()).length, 2000);
  } finally { console.error = erro; }
  assert.ok(avisos.some((a) => /cortado/.test(a)), 'o corte ficou no registro');
});

test('B3: às 22h de 31/12 em Brasília, número e data do AR usam o dia de Brasília', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T01:00:00Z') });   // 31/12/2026 22:00 em Brasília
  const { f, bx } = bancada();
  const app = await subir(bx); t.after(app.fechar);
  const ck = await app.entrar(501, 'a@a.test');
  const r = await app.chamar('/api/chamados', { destino: 'Financeiro', assunto: 'Assunto x', mensagem: 'Mensagem longa' }, { Cookie: ck });
  assert.equal(r.status, 200);
  const n = await bx.criarIndicacao(501, 'Ana', { nome: 'Maria Silva', cpf: '52998224725', telefone: '51999990000', tese: 'Agronegócio', procedimento: '', resumo: '', casoOrigem: 0 });
  assert.match(n.numero, /^SOL-2026-/);
  const id = f.novo('Indicações', 'Rascunho', 501, { TITLE: 'sem número', UF_CRM_DX_TESE: f.lista('TESE', 'Agronegócio') });
  await bx.anexar(501, id, 'rg_cpf', 'rg.pdf', PDF);
  assert.ok([...f.pastas.values()].some((p) => p.NAME === `SOL-2026-${String(id).padStart(4, '0')}`));
  const defesa = { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS 1ª Vara', autor: 'Fulano', tipoAcao: 'Cobrança' };
  assert.equal((await app.chamar('/api/defesas', { ...defesa, ar: '2027-01-01' }, { Cookie: ck })).status, 400, 'AR de amanhã (em Brasília) é recusado');
  assert.equal((await app.chamar('/api/defesas', { ...defesa, ar: '2026-12-31' }, { Cookie: ck })).status, 200, 'AR de hoje (em Brasília) vale');
  const d = (await bx.casos(501)).find((c) => c.defesa);
  assert.equal(String(d.prazoDefesa).slice(0, 10), '2027-02-12', 'prazo de defesa sem contar o recesso nem o Carnaval');
});

test('B4: aberturas simultâneas carregam os dicionários uma vez só', async () => {
  const { bx, conta } = bancada();
  await Promise.all([bx.opcoes(), bx.opcoes(), bx.opcoes(), bx.casos(501)]);
  assert.deepEqual([conta.batch, conta['crm.deal.userfield.list'], conta['crm.status.list']], [1, undefined, undefined], 'uma vez e numa ida só');
});

test('B5: envio interrompido no meio é encerrado sem virar erro interno', async (t) => {
  const app = await subir(Falso.criar().bx); t.after(app.fechar);
  const registro = [], erro = console.error; console.error = (...a) => registro.push(a.join(' ')); t.after(() => { console.error = erro; });
  let resp; app.servidor.on('request', (_req, res) => { resp = res; });
  await new Promise((ok) => {
    const s = net.connect(app.servidor.address().port, '127.0.0.1', () => {
      s.write('POST /api/entrar HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nX-DX: 1\r\nContent-Length: 1000\r\n\r\n{"email":');
      setTimeout(() => { s.destroy(); setTimeout(ok, 100); }, 50);
    });
  });
  assert.equal(resp.writableEnded, true, 'o pedido foi encerrado');
  assert.deepEqual(registro.filter((l) => /aborted|Erro interno/.test(l)), [], 'nada de erro 500 no registro');
});

// ---------- auditoria do frontend (F*): velocidade e falhas vistas pelo navegador; o roteiro completo é portal/portal.navegador.js ----------
const http = require('node:http');
const zlib = require('node:zlib');
const cruHttp = (base, caminho, cabecalhos = {}) => new Promise((ok, falha) => {
  http.get(base + caminho, { headers: cabecalhos }, (r) => { const partes = []; r.on('data', (c) => partes.push(c)); r.on('end', () => ok({ status: r.statusCode, h: r.headers, corpo: Buffer.concat(partes) })); }).on('error', falha);
});

test('F1: a página vai comprimida (brotli ou gzip), com ETag; a reabertura recebe 304 com os mesmos cabeçalhos de segurança', async (t) => {
  const app = await subir(Falso.criar().bx); t.after(app.fechar);
  // o servidor tira as linhas que são só comentário; o resto vai igual ao arquivo
  const original = Buffer.from(require('node:fs').readFileSync(require('node:path').join(__dirname, 'public', 'index.html'), 'utf8').split('\n').filter((l) => !/^[ \t]*\/\//.test(l)).join('\n'));
  const br = await cruHttp(app.base, '/', { 'Accept-Encoding': 'gzip, deflate, br' });
  assert.equal(br.status, 200); assert.equal(br.h['content-encoding'], 'br');
  assert.ok(br.corpo.length < original.length / 3, `comprimida: ${br.corpo.length} de ${original.length}`);
  assert.deepEqual(zlib.brotliDecompressSync(br.corpo), original);
  const gz = await cruHttp(app.base, '/', { 'Accept-Encoding': 'gzip' });
  assert.equal(gz.h['content-encoding'], 'gzip'); assert.deepEqual(zlib.gunzipSync(gz.corpo), original);
  const sem = await cruHttp(app.base, '/', { 'Accept-Encoding': 'br;q=0, identity' });
  assert.equal(sem.h['content-encoding'], undefined); assert.deepEqual(sem.corpo, original);
  for (const r of [br, gz, sem]) {
    assert.equal(r.h['cache-control'], 'no-cache'); assert.match(r.h.vary, /Accept-Encoding/); assert.ok(r.h.etag);
    assert.match(r.h['content-security-policy'], /frame-ancestors/); assert.equal(r.h['x-content-type-options'], 'nosniff'); assert.equal(r.h['referrer-policy'], 'no-referrer');
  }
  const de = await cruHttp(app.base, '/', { 'If-None-Match': br.h.etag, 'Accept-Encoding': 'br' });
  assert.equal(de.status, 304); assert.equal(de.corpo.length, 0); assert.match(de.h['content-security-policy'], /frame-ancestors/);
  assert.equal((await cruHttp(app.base, '/', { 'If-None-Match': '"outra"' })).status, 200, 'ETag velho baixa a versão nova');
  assert.equal((await cruHttp(app.base, '/index.html', { 'Accept-Encoding': 'br' })).h['content-encoding'], 'br');
});

test('F2: JSON grande vai comprimido; pequeno, erro e download não; dados idênticos', async (t) => {
  const { f, bx } = bancada();
  for (let i = 0; i < 40; i++) f.novo('Indicações', 'Aguardando distribuição', 501, { TITLE: `c${i}`, UF_CRM_DX_RESUMO: 'Resumo do caso '.repeat(10) });
  const app = await subir(bx); t.after(app.fechar);
  const ck = await app.entrar(501, 'a@a.test');
  const comp = await cruHttp(app.base, '/api/casos', { Cookie: ck, 'Accept-Encoding': 'gzip, br' });
  const plano = await cruHttp(app.base, '/api/casos', { Cookie: ck });
  assert.equal(comp.h['content-encoding'], 'br'); assert.equal(plano.h['content-encoding'], undefined);
  assert.equal(comp.h['cache-control'], 'no-store');
  assert.deepEqual(JSON.parse(zlib.brotliDecompressSync(comp.corpo)), JSON.parse(plano.corpo));
  assert.ok(comp.corpo.length < plano.corpo.length / 3);
  const pequeno = await cruHttp(app.base, '/saude', { 'Accept-Encoding': 'gzip, br' });
  assert.equal(pequeno.h['content-encoding'], undefined);
  const erro = await cruHttp(app.base, '/api/caso?id=999999', { Cookie: ck, 'Accept-Encoding': 'gzip, br' });
  assert.equal(erro.status, 404); assert.equal(JSON.parse(erro.corpo).erro, 'Registro não encontrado.');
  // o fetch do navegador e do Node descomprime sozinho
  assert.equal((await app.chamar('/api/casos', null, { Cookie: ck })).corpo.length, 40);
});

test('F3: casos e prazos pedidos juntos leem os casos do Bitrix24 uma vez; depois de gravar, a leitura é nova', async () => {
  const { f, bx, conta } = bancada();
  const id = f.novo('Indicações', 'Orçamento para aprovar', 501, { TITLE: 'c', UF_CRM_DX_TESE: f.lista('TESE', 'Agronegócio') });
  f.novo('Diligências da parceira', 'Novo · dar ciência', 501, { TITLE: 'p', UF_CRM_DX_CASO: id });
  await bx.opcoes();
  const antes = conta['crm.deal.list'] || 0;
  const [casos, prazos] = await Promise.all([bx.casos(501), bx.prazos(501), bx.casos(501)]);
  assert.equal(casos.length, 1); assert.equal(prazos[0].cliente, '');
  assert.equal(conta['crm.deal.list'] - antes, 2, 'uma lista de casos e uma de prazos (antes: duas de casos)');
  // leitura começada antes de uma gravação não é aproveitada por quem pede depois dela
  const lenta = bx.casos(501);
  await bx.acaoCaso(501, id, 'aprovar-orcamento', new Date().toISOString());
  const depois = await bx.casos(501);
  assert.equal(depois[0].etapa, 'Aguardando distribuição');
  await lenta;
  assert.equal((await bx.casos(501))[0].etapa, 'Aguardando distribuição');
  assert.equal(await Promise.all([bx.casos(502), bx.casos(501)]).then((r) => r[0].length), 0, 'outra empresa não aproveita a leitura');
});

test('F4: documento que sumiu do Drive vira 404 com mensagem clara (não 502 nem nova tentativa)', async (t) => {
  const { f, bx, conta } = bancada();
  const id = casoRascunho(f, 501);
  const app = await subir(bx); t.after(app.fechar);
  const ck = await app.entrar(501, 'a@a.test');
  await bx.anexar(501, id, 'rg_cpf', 'rg.pdf', PDF);
  f.arquivos.clear();   // o arquivo foi apagado do Drive por fora do portal
  const antes = conta['disk.file.get'] || 0;
  const erro = console.error; console.error = () => {}; t.after(() => { console.error = erro; });
  const r = await app.chamar(`/api/caso/documento?id=${id}&item=rg_cpf&n=0`, null, { Cookie: ck });
  assert.equal(r.status, 404); assert.match(r.corpo.erro, /não está mais disponível/);
  assert.equal(conta['disk.file.get'] - antes, 1);
});

test('F5: na tela, leitura repete em queda de rede/503, envio não; rede caída e prazo esgotado viram mensagem em português', () => {
  const pagina = require('node:fs').readFileSync(require('node:path').join(__dirname, 'public', 'index.html'), 'utf8');
  assert.match(pagina, /if \(corpo \|\| n >= 2 \|\| !\[502, 503, 504\]\.includes\(r\.status\)\) break;/);
  assert.match(pagina, /SEM_REDE = 'Sem conexão com o servidor\. Confira a internet e tente de novo\.'/);
  assert.doesNotMatch(pagina, /aviso\(e\.message/, 'nenhum aviso mostra a mensagem crua do navegador');
  assert.match(pagina, /lerPdf\(\)\.then\(\(a\) => executar\(/, 'a escolha do arquivo fica fora da trava de um envio por vez');
  assert.match(pagina, /data-a="baixar"/, 'downloads passam pela página');
});

// ───────────── rotas internas: o CRM DEXSATA libera, lista, gera convite, bloqueia e suspende ─────────────
const INTERNO = { 'X-DX-Interno': SEGREDO };
async function subirInterno(opcoes = {}) {
  const f = Falso.criar();
  const app = criarApp({ banco: ':memory:', bitrix: f.bx, tokenInterno: SEGREDO, cookieSeguro: false, ...opcoes });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  const chamar = async (caminho, corpo, cabecalhos = {}, metodo = 'POST') => {
    const r = await fetch(base + caminho, { method: metodo, headers: { ...(metodo === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...cabecalhos }, body: metodo === 'POST' ? JSON.stringify(corpo || {}) : undefined });
    return { status: r.status, corpo: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const publico = (caminho, corpo) => chamar(caminho, corpo, { 'X-DX': '1' });
  return { f, app, base, chamar, publico, interno: (c, corpo) => chamar(c, corpo, INTERNO), fechar: () => new Promise((ok) => app.servidor.close(() => { app.db.close(); ok(); })) };
}
const auditoriaDe = (app) => app.db.prepare('SELECT acao, alvo, detalhe, ip FROM auditoria ORDER BY id').all();

test('interno: sem segredo, segredo errado, segredo curto ou vazio no servidor = 404 (como endereço que não existe)', async (t) => {
  const s = await subirInterno(); t.after(s.fechar);
  const corpo = { empresaId: 7, nome: 'Paula Prado', email: 'paula@prado.test' };
  assert.equal((await s.chamar('/interno/parceira', corpo)).status, 404, 'sem segredo');
  assert.equal((await s.chamar('/interno/parceira', corpo, { 'X-DX-Interno': `${SEGREDO}x` })).status, 404, 'segredo errado');
  assert.equal((await s.chamar('/interno/parceira', corpo, { 'X-DX-Interno': SEGREDO.slice(0, 31) })).status, 404, 'segredo cortado');
  assert.equal((await s.chamar('/interno/parceira', corpo, { Authorization: SEGREDO })).status, 404, 'sem "Bearer "');
  assert.equal((await s.chamar('/interno/nao-existe', corpo, INTERNO)).status, 404, 'rota que não existe, mesmo com o segredo');
  assert.equal((await s.chamar('/interno/usuarios', null, INTERNO, 'GET')).status, 404, 'GET numa rota interna');
  const r404 = await s.chamar('/interno/parceira', corpo);
  assert.deepEqual(r404.corpo, { erro: 'Endereço não encontrado.' }, 'a recusa é igual à de um endereço qualquer');
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 0, 'nada gravado');
  // os dois caminhos do segredo: cabeçalho próprio, ou Bearer (com ou sem o cabeçalho do canal do Vibe)
  assert.equal((await s.chamar('/interno/usuarios', {}, INTERNO)).status, 200);
  assert.equal((await s.chamar('/interno/usuarios', {}, { Authorization: `Bearer ${SEGREDO}` })).status, 200);
  assert.equal((await s.chamar('/interno/usuarios', {}, { Authorization: `Bearer ${SEGREDO}`, 'X-Vibe-Caller-Kind': 'external-api' })).status, 200);
  const recusas = auditoriaDe(s.app).filter((l) => l.acao === 'interno.recusado');
  assert.equal(recusas.length, 1, 'a primeira recusa da janela vai à auditoria (as seguintes não enchem a tabela)');
  assert.equal(recusas[0].alvo, '/interno/parceira');

  for (const token of ['', 'curto', 'x'.repeat(31)]) {
    const c = await subirInterno({ tokenInterno: token });
    try {
      for (const h of [{}, { 'X-DX-Interno': token }, { Authorization: `Bearer ${token}` }]) {
        assert.equal((await c.chamar('/interno/usuarios', {}, h)).status, 404, `segredo do servidor "${token}" (${token.length}): a rota não existe`);
      }
    } finally { await c.fechar(); }
  }
});

test('interno: mais de 20 tentativas recusadas por minuto, do mesmo endereço, viram 429 — inclusive com o segredo certo', async (t) => {
  const s = await subirInterno({ limiteInterno: { max: 20, janelaMs: 400 } }); t.after(s.fechar);
  for (let i = 0; i < 20; i++) assert.equal((await s.chamar('/interno/usuarios', {}, { 'X-DX-Interno': `errado-${i}-${'y'.repeat(40)}` })).status, 404, `tentativa ${i + 1}`);
  const preso = await s.chamar('/interno/usuarios', {}, INTERNO);
  assert.equal(preso.status, 429, 'passou do limite: nem o segredo certo entra');
  assert.equal(preso.corpo.erro, 'Muitas tentativas. Tente de novo em instantes.');
  assert.equal((await s.chamar('/interno/qualquer-coisa', {})).status, 429, 'endereço inventado também recebe 429: a resposta não diz quais rotas existem');
  assert.equal((await s.publico('/api/convite', { token: 'x' })).status, 400, 'as rotas da parceira não são afetadas');
  assert.deepEqual(auditoriaDe(s.app).filter((l) => l.acao.startsWith('interno.')).map((l) => l.acao), ['interno.recusado', 'interno.limite']);
  await new Promise((ok) => setTimeout(ok, 450));
  assert.equal((await s.chamar('/interno/usuarios', {}, INTERNO)).status, 200, 'a janela virou: volta a valer');
});

test('interno/parceira: só empresa do tipo Parceiro no Bitrix24; empresa suspensa não ganha usuário; e-mail repetido é 409', async (t) => {
  const s = await subirInterno(); t.after(s.fechar);
  s.f.empresas.set(30, { ID: 30, TITLE: 'Cliente Comum Ltda', COMPANY_TYPE: 'CUSTOMER' });
  const r = await s.interno('/interno/parceira', { empresaId: 30, nome: 'Fulano de Tal', email: 'f@cliente.test' });
  assert.equal(r.status, 400);
  assert.match(r.corpo.erro, /não é do tipo Parceiro/);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM parceiras').get().n, 0, 'empresa recusada não vira parceira');
  assert.equal((await s.interno('/interno/parceira', { empresaId: 'x', nome: 'Fulano de Tal', email: 'f@x.test' })).status, 400);

  s.f.empresas.set(31, { ID: 31, TITLE: 'Prado Ltda', COMPANY_TYPE: 'PARTNER' });
  // e-mail inválido: nada gravado, nem a parceira (tudo ou nada)
  assert.equal((await s.interno('/interno/parceira', { empresaId: 31, nome: 'Paula Prado', email: 'sem-arroba' })).status, 400);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM parceiras').get().n, 0, 'e-mail recusado: a parceira não fica sem usuário');
  const ok = await s.interno('/interno/parceira', { empresaId: 31, nome: 'Paula Prado', email: 'Paula@Prado.test' });
  assert.equal(ok.status, 200);
  assert.ok(Number.isInteger(ok.corpo.id) && /^[A-Za-z0-9_-]{40,}$/.test(ok.corpo.convite) && ok.corpo.validoAte > new Date().toISOString());
  const dup = await s.interno('/interno/parceira', { empresaId: 31, nome: 'Outra Pessoa', email: 'paula@prado.test' });
  assert.equal(dup.status, 409); assert.equal(dup.corpo.erro, 'Já existe um usuário com este e-mail nesta empresa.');
  assert.equal((await s.interno('/interno/parceira', { empresaId: 31, nome: 'Segundo Admin', email: 'dois@prado.test' })).status, 200, 'segundo usuário da mesma empresa');

  assert.equal((await s.interno('/interno/situacao', { empresaId: 31, situacao: 'suspensa' })).status, 200);
  const susp = await s.interno('/interno/parceira', { empresaId: 31, nome: 'Terceiro Admin', email: 'tres@prado.test' });
  assert.equal(susp.status, 409); assert.match(susp.corpo.erro, /acesso desta empresa ao Portal está suspenso/);
  assert.equal(s.app.db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE email = 'tres@prado.test'").get().n, 0);
  assert.deepEqual((await s.interno('/interno/situacao', { empresaId: 31, situacao: 'suspensa' })).corpo, { ok: true, mudou: false });
  assert.equal((await s.interno('/interno/situacao', { empresaId: 999, situacao: 'ativa' })).status, 404);
  const acoes = auditoriaDe(s.app).map((l) => l.acao);
  assert.deepEqual(acoes, ['parceira.liberada', 'usuario.criado', 'usuario.criado', 'parceira.suspensa']);
});

test('interno/usuarios, interno/convite e interno/usuario/situacao', async (t) => {
  const s = await subirInterno(); t.after(s.fechar);
  const a = (await s.interno('/interno/parceira', { empresaId: 41, nome: 'Ana Admin', email: 'ana@a.test' })).corpo;
  const b = (await s.interno('/interno/parceira', { empresaId: 42, nome: 'Bia Admin', email: 'bia@b.test' })).corpo;
  // Ana cria a senha e entra; Bia ainda não
  assert.equal((await s.publico('/api/convite', { token: a.convite, senha: 'SenhaForte123' })).status, 200);
  const sessao = (await s.publico('/api/entrar', { email: 'ana@a.test', senha: 'SenhaForte123' })).cookie;
  assert.ok(sessao);

  const l = (await s.interno('/interno/usuarios', {})).corpo;
  assert.deepEqual(l.parceiras.map((p) => [p.empresaId, p.nome, p.situacao, p.exigeDoisPassos]), [[41, 'Parceira 41', 'ativa', false], [42, 'Parceira 42', 'ativa', false]]);
  const ana = l.usuarios.find((u) => u.email === 'ana@a.test'), bia = l.usuarios.find((u) => u.email === 'bia@b.test');
  assert.deepEqual(Object.keys(ana).sort(), ['areas', 'perfil', 'perfilNome', 'ativo', 'comSenha', 'conviteValidoAte', 'convitePendente', 'criadoEm', 'doisPassos', 'email', 'empresaId', 'id', 'nome', 'papel', 'pedidoSenhaEm', 'ultimoAcesso'].sort(), 'sem senha, resumo, código de convite nem chave do app');
  assert.ok(!/totp|segredo|v1\./.test(JSON.stringify(l)));
  assert.ok(!JSON.stringify(l).includes(a.convite) && !/scrypt|:[0-9a-f]{64,}/.test(JSON.stringify(l)));
  assert.equal(ana.comSenha, true); assert.equal(ana.convitePendente, false); assert.ok(ana.ultimoAcesso);
  assert.equal(bia.comSenha, false); assert.equal(bia.convitePendente, true); assert.equal(bia.conviteValidoAte, b.validoAte); assert.equal(bia.ultimoAcesso, '');
  assert.equal(ana.papel, 'admin'); assert.equal(ana.ativo, true);
  const so42 = (await s.interno('/interno/usuarios', { empresaId: 42 })).corpo;
  assert.deepEqual([so42.parceiras.length, so42.usuarios.map((u) => u.email)], [1, ['bia@b.test']], 'filtro por empresa');

  // novo convite: o anterior deixa de valer
  const novo = await s.interno('/interno/convite', { usuarioId: bia.id });
  assert.equal(novo.status, 200); assert.notEqual(novo.corpo.convite, b.convite);
  assert.equal((await s.publico('/api/convite', { token: b.convite })).status, 400, 'o convite anterior não vale mais');
  assert.equal((await s.publico('/api/convite', { token: novo.corpo.convite })).status, 200, 'o novo vale');
  assert.equal((await s.interno('/interno/convite', { usuarioId: 9999 })).status, 404);
  assert.equal((await s.interno('/interno/convite', { usuarioId: 'abc' })).status, 400);

  // bloquear: derruba a sessão aberta e o convite pendente; reativar devolve o acesso
  const pend = (await s.interno('/interno/convite', { usuarioId: ana.id })).corpo.convite;
  assert.equal((await s.chamar('/api/eu', null, { Cookie: sessao }, 'GET')).status, 200);
  assert.deepEqual((await s.interno('/interno/usuario/situacao', { usuarioId: ana.id, acao: 'bloquear' })).corpo, { ok: true, mudou: true });
  assert.equal((await s.chamar('/api/eu', null, { Cookie: sessao }, 'GET')).status, 401, 'sessão derrubada');
  assert.equal((await s.publico('/api/convite', { token: pend })).status, 400, 'convite pendente invalidado');
  assert.equal((await s.publico('/api/entrar', { email: 'ana@a.test', senha: 'SenhaForte123' })).status, 401, 'bloqueado não entra');
  const bloq = await s.interno('/interno/convite', { usuarioId: ana.id });
  assert.equal(bloq.status, 409); assert.match(bloq.corpo.erro, /bloqueado/);
  assert.deepEqual((await s.interno('/interno/usuario/situacao', { usuarioId: ana.id, acao: 'bloquear' })).corpo, { ok: true, mudou: false });
  assert.equal((await s.interno('/interno/usuario/situacao', { usuarioId: ana.id, acao: 'apagar' })).status, 400);
  assert.equal((await s.interno('/interno/usuarios', {})).corpo.usuarios.find((u) => u.id === ana.id).ativo, false);
  assert.deepEqual((await s.interno('/interno/usuario/situacao', { usuarioId: ana.id, acao: 'reativar' })).corpo, { ok: true, mudou: true });
  assert.equal((await s.publico('/api/entrar', { email: 'ana@a.test', senha: 'SenhaForte123' })).status, 200, 'reativada, entra com a senha de antes');

  // empresa suspensa: sem convite novo
  await s.interno('/interno/situacao', { empresaId: 42, situacao: 'suspensa' });
  const susp = await s.interno('/interno/convite', { usuarioId: bia.id });
  assert.equal(susp.status, 409); assert.match(susp.corpo.erro, /suspenso/);
  const acoes = auditoriaDe(s.app).filter((x) => /^usuario\.(novo-link|bloquear|reativar)$/.test(x.acao)).map((x) => `${x.acao} ${x.alvo}`);
  assert.deepEqual(acoes, [`usuario.novo-link usuario:${bia.id}`, `usuario.novo-link usuario:${ana.id}`, `usuario.bloquear usuario:${ana.id}`, `usuario.reativar usuario:${ana.id}`]);
});

// ───────────── 0.3.5: TOTP, QR code, migração do banco, esqueci a senha, dois passos, nome e o mesmo e-mail em várias empresas ─────────────
const TOTP = require('./totp');
const QR = require('./qr');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('TOTP: vetores da RFC 6238 (SHA-1, SHA-256, SHA-512, 8 dígitos), base32 da RFC 4648, janela de ±1 passo e passo já usado recusado', () => {
  const s1 = Buffer.from('12345678901234567890'), s256 = Buffer.from('12345678901234567890123456789012'), s512 = Buffer.from('1234567890'.repeat(6) + '1234');
  const vetores = [[59, '94287082', '46119246', '90693936'], [1111111109, '07081804', '68084774', '25091201'], [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'], [2000000000, '69279037', '90698825', '38618901'], [20000000000, '65353130', '77737706', '47863826']];
  for (const [t, a, b, c] of vetores) {
    const passo = Math.floor(t / 30);
    assert.equal(TOTP.codigo(s1, passo, { digitos: 8 }), a, `SHA-1 T=${t}`);
    assert.equal(TOTP.codigo(s256, passo, { digitos: 8, algoritmo: 'sha256' }), b, `SHA-256 T=${t}`);
    assert.equal(TOTP.codigo(s512, passo, { digitos: 8, algoritmo: 'sha512' }), c, `SHA-512 T=${t}`);
  }
  // os 6 dígitos do app são os últimos 6 do mesmo número (RFC 4226: módulo 10^6)
  assert.equal(TOTP.codigo(s1, 1), '287082');
  for (const [t, b] of [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']]) {
    assert.equal(TOTP.base32(Buffer.from(t)), b); assert.equal(TOTP.deBase32(b).toString(), t);
  }
  assert.equal(TOTP.deBase32('mzxw 6ytb-oi').toString(), 'foobar', 'aceita minúsculas, espaços e hífens');
  const agoraMs = 1_700_000_015_000, p = TOTP.passoDe(agoraMs);
  assert.equal(TOTP.conferir(s1, TOTP.codigo(s1, p), { agoraMs }), p);
  assert.equal(TOTP.conferir(s1, TOTP.codigo(s1, p - 1), { agoraMs }), p - 1, 'relógio do celular 30 s atrasado');
  assert.equal(TOTP.conferir(s1, TOTP.codigo(s1, p + 1), { agoraMs }), p + 1, 'relógio do celular 30 s adiantado');
  assert.equal(TOTP.conferir(s1, TOTP.codigo(s1, p + 2), { agoraMs }), null, 'fora da janela');
  assert.equal(TOTP.conferir(s1, TOTP.codigo(s1, p), { agoraMs, ultimoPasso: p }), null, 'o mesmo passo não vale duas vezes');
  assert.equal(TOTP.conferir(s1, TOTP.codigo(s1, p - 1), { agoraMs, ultimoPasso: p }), null, 'nem um passo anterior ao último usado');
  assert.equal(TOTP.conferir(s1, 'abcdef', { agoraMs }), null);
  assert.equal(TOTP.conferir(s1, '12345', { agoraMs }), null);
  assert.match(TOTP.uri({ segredo: s1, conta: 'paula@prado.test (Prado Ltda)' }), /^otpauth:\/\/totp\/DEXSATA:paula%40prado\.test%20\(Prado%20Ltda\)\?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=DEXSATA$/);
  assert.equal(TOTP.novoSegredo().length, 20);
});

test('QR code: Reed-Solomon, bits de formato e de versão, alinhamento e matrizes de referência de outro codificador', () => {
  const I = QR.interno;
  // exemplo clássico "HELLO WORLD" 1-M: os 16 códigos de dados e os 10 de correção conhecidos
  assert.deepEqual(I.resto([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], I.divisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  const bits = (n, l) => n.toString(2).padStart(l, '0');
  // tabela de formato da norma (nível, máscara) e a informação de versão das versões 7 e 10
  assert.equal(bits(I.bitsDeFormato('M', 0), 15), '101010000010010');
  assert.equal(bits(I.bitsDeFormato('L', 0), 15), '111011111000100');
  assert.equal(bits(I.bitsDeFormato('M', 5), 15), '100000011001110');
  assert.equal(bits(I.bitsDeFormato('H', 7), 15), '000100000111011');
  assert.equal(bits(I.bitsDeVersao(7), 18), '000111110010010100');
  assert.equal(bits(I.bitsDeVersao(10), 18), '001010010011010011');
  assert.deepEqual([2, 7, 10, 32].map(I.posicoesAlinhamento), [[6, 18], [6, 22, 38], [6, 28, 50], [6, 34, 60, 86, 112, 138]]);
  // capacidade (códigos de dados) no nível M, versões 1 a 10
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => I.codigosDeDados(v, 'M')), [16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
  // matrizes produzidas por outro codificador (o QRCode de Kazuhiko Arase, MIT) com a mesma versão, nível e máscara
  const linhas = (m) => m.modulos.map((l) => l.map((x) => (x ? '1' : '0')).join(''));
  assert.deepEqual(linhas(QR.matriz('DEXSATA', { mascara: 3 })), ['111111101010001111111', '100000101010101000001', '101110100011001011101', '101110101110001011101', '101110100011001011101', '100000100011101000001', '111111101010101111111', '000000001101100000000', '101101110111101001011', '010101011111111101100', '110011101111000000011', '101010010011001111010', '111111100010100101110', '000000001001001001101', '111111101111100110000', '100000101110000101111', '101110100010111100011', '101110101001001110010', '101110101110101001000', '100000100110010100001', '111111101000010010000']);
  const t = 'otpauth://totp/DEXSATA:paula%40revisa.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=DEXSATA&x=yyyyyyyyyy';
  const resumo = (m) => crypto.createHash('sha256').update(linhas(m).join('\n')).digest('hex');
  assert.equal(QR.matriz(t).versao, 7, 'a menor versão que cabe (110 bytes no nível M)');
  assert.equal(resumo(QR.matriz(t, { mascara: 5 })), '2bea7f12545e41644118aadc9dfe680fc95e98e67a892959e598a3b41dbcf174', 'versão 7, máscara 5');
  assert.equal(resumo(QR.matriz(t, { mascara: 2, versaoMinima: 8 })), 'a85354cb5c8ebaf7767b50f10221034e2a5b0e2b44e0cf9394104629727dd190', 'versão 8, máscara 2');
  assert.equal(resumo(QR.matriz(t, { mascara: 6, versaoMinima: 10 })), '949343f13dbf45355fa98d5f355289544574193935d94025face03e217644730', 'versão 10 (contagem de 16 bits), máscara 6');
  const m = QR.matriz(t);
  assert.ok(m.mascara >= 0 && m.mascara < 8 && m.tamanho === 45 && m.modulos.length === 45);
  const svg = QR.svg(t);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 53 53" shape-rendering="crispEdges"><rect width="53" height="53" fill="#fff"\/><path d="(M\d+ \d+h1v1h-1z)+" fill="#000"\/><\/svg>$/, 'só retângulos: nada do texto vai para dentro do SVG');
  assert.match(QR.dataUri(t), /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/);
  assert.throws(() => QR.matriz('x'.repeat(3000)), /grande demais/);
});

// O banco no formato da 0.3.4 (usuarios.email UNIQUE sozinho, sem as colunas novas), com dados de verdade.
const ESQUEMA_034 = `
  PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
  CREATE TABLE parceiras (empresa_id INTEGER PRIMARY KEY, nome TEXT NOT NULL, situacao TEXT NOT NULL DEFAULT 'ativa', criada_em TEXT NOT NULL);
  CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT, empresa_id INTEGER NOT NULL REFERENCES parceiras(empresa_id), nome TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE, senha TEXT, papel TEXT NOT NULL DEFAULT 'usuario', ativo INTEGER NOT NULL DEFAULT 1,
    falhas INTEGER NOT NULL DEFAULT 0, bloqueado_ate TEXT, criado_em TEXT NOT NULL, criado_por TEXT NOT NULL
  );
  CREATE TABLE convites (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), expira_em TEXT NOT NULL, usado_em TEXT);
  CREATE TABLE sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), expira_em TEXT NOT NULL, criada_em TEXT NOT NULL);
  CREATE TABLE aceites (id INTEGER PRIMARY KEY AUTOINCREMENT, empresa_id INTEGER NOT NULL, usuario_id INTEGER NOT NULL, negocio_id INTEGER NOT NULL, termo TEXT NOT NULL, quando TEXT NOT NULL, ip TEXT);
  CREATE TABLE auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, empresa_id INTEGER, usuario_id INTEGER, quem TEXT NOT NULL, acao TEXT NOT NULL, alvo TEXT, detalhe TEXT, ip TEXT);
  CREATE TABLE avisos (usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id), prefs TEXT NOT NULL);
  CREATE TABLE comunicados (id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT UNIQUE, titulo TEXT NOT NULL, texto TEXT NOT NULL, alvo TEXT NOT NULL, criado_em TEXT NOT NULL, criado_por TEXT NOT NULL, expira_em TEXT, encerrado_em TEXT, encerrado_por TEXT);
  CREATE TABLE leituras (comunicado_id INTEGER NOT NULL REFERENCES comunicados(id), usuario_id INTEGER NOT NULL REFERENCES usuarios(id), lido_em TEXT NOT NULL, PRIMARY KEY (comunicado_id, usuario_id));
  CREATE INDEX auditoria_empresa ON auditoria (empresa_id, id);
  CREATE INDEX comunicados_alvo ON comunicados (alvo, id);
  CREATE TRIGGER auditoria_sem_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
  CREATE TRIGGER auditoria_sem_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
  CREATE TRIGGER aceites_sem_update BEFORE UPDATE ON aceites BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
  CREATE TRIGGER aceites_sem_delete BEFORE DELETE ON aceites BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;`;
const senhaDe = (senha) => { const sal = 'aabbccddeeff00112233445566778899'; return `${sal}:${crypto.scryptSync(senha, sal, 64).toString('hex')}`; };

test('migração: o banco da 0.3.4 passa a e-mail único por empresa, sem perder nada, e subir de novo não muda nada', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-portal-migracao-')), arquivo = path.join(pasta, 'app.db');
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const { DatabaseSync } = require('node:sqlite');
  const velho = new DatabaseSync(arquivo);
  velho.exec(ESQUEMA_034);
  const agoraIso = new Date().toISOString(), daqui = new Date(Date.now() + 3600000).toISOString();
  velho.exec(`INSERT INTO parceiras VALUES (501, 'Prado Ltda', 'ativa', '${agoraIso}'), (502, 'Lima Ltda', 'ativa', '${agoraIso}')`);
  const ins = velho.prepare('INSERT INTO usuarios (id, empresa_id, nome, email, senha, papel, ativo, falhas, bloqueado_ate, criado_em, criado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  ins.run(3, 501, 'Paula Prado', 'paula@prado.test', senhaDe('SenhaForte123'), 'admin', 1, 2, null, agoraIso, 'CRM DEXSATA');
  ins.run(7, 501, 'Rui Prado', 'rui@prado.test', null, 'usuario', 1, 0, null, agoraIso, 'paula@prado.test');
  ins.run(9, 502, 'Lia Lima', 'lia@lima.test', null, 'admin', 0, 0, null, agoraIso, 'CRM DEXSATA');
  // um usuário apagado à mão no passado deixou o contador do AUTOINCREMENT em 12: a migração não pode reaproveitar ids
  velho.exec("UPDATE sqlite_sequence SET seq = 12 WHERE name = 'usuarios'");
  const tokenSessao = 'sessao-antiga-da-paula-com-bastante-texto';
  velho.prepare('INSERT INTO sessoes VALUES (?,?,?,?)').run(crypto.createHash('sha256').update(tokenSessao).digest('hex'), 3, daqui, agoraIso);
  velho.prepare('INSERT INTO convites VALUES (?,?,?,NULL)').run(crypto.createHash('sha256').update('convite-do-rui-pendente-com-texto-longo').digest('hex'), 7, daqui);
  velho.exec(`INSERT INTO avisos VALUES (3, '{"fatura":false}');
    INSERT INTO comunicados (chave, titulo, texto, alvo, criado_em, criado_por) VALUES ('chave-0001', 'Aviso', 'Texto do aviso antigo', 'todas', '${agoraIso}', 'CRM');
    INSERT INTO leituras VALUES (1, 3, '${agoraIso}');
    INSERT INTO aceites (empresa_id, usuario_id, negocio_id, termo, quando) VALUES (501, 3, 10, 'cliente_ciente', '${agoraIso}');
    INSERT INTO auditoria (quando, empresa_id, usuario_id, quem, acao) VALUES ('${agoraIso}', 501, 3, 'Paula Prado', 'login.ok');`);
  const antes = Object.fromEntries(['parceiras', 'usuarios', 'convites', 'sessoes', 'avisos', 'comunicados', 'leituras', 'aceites', 'auditoria'].map((x) => [x, velho.prepare(`SELECT * FROM ${x} ORDER BY rowid`).all().map((l) => ({ ...l }))]));
  velho.close();

  const f = Falso.criar(); f.empresas.set(502, { ID: 502, TITLE: 'Lima Ltda', COMPANY_TYPE: 'PARTNER' });
  const subirArquivo = async () => {
    const app = criarApp({ banco: arquivo, bitrix: f.bx, tokenInterno: SEGREDO, cookieSeguro: false });
    await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${app.servidor.address().port}`;
    const chamar = async (c, corpo, h = {}) => { const r = await fetch(base + c, { method: corpo ? 'POST' : 'GET', headers: { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...h }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, corpo: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
    return { app, chamar, fechar: () => new Promise((ok) => app.servidor.close(() => { app.db.close(); ok(); })) };
  };
  for (let vez = 1; vez <= 2; vez++) {
    const s = await subirArquivo();
    try {
      const db = s.app.db;
      for (const [tabela, linhas] of Object.entries(antes)) {
        const agora = db.prepare(`SELECT * FROM ${tabela} ORDER BY rowid`).all().map((l) => ({ ...l }));
        if (tabela === 'usuarios') assert.deepEqual(agora.map((l) => ({ ...l, totp_segredo: undefined, totp_pendente: undefined, totp_ativo_em: undefined, totp_passo: undefined, perfil: undefined, areas: undefined })).map((l) => JSON.parse(JSON.stringify(l))), linhas, `vez ${vez}: usuarios iguais`);
        else if (tabela === 'parceiras') assert.deepEqual(agora.map(({ exige_dois_passos: _x, ...l }) => l), linhas, `vez ${vez}: parceiras iguais`);
        else assert.deepEqual(agora.slice(0, linhas.length), linhas, `vez ${vez}: ${tabela} preservada`);
      }
      assert.ok(db.prepare('SELECT * FROM usuarios').all().every((u) => u.totp_segredo === null && u.totp_passo === -1 && u.perfil === 'completo' && u.areas === ''));
      assert.ok(db.prepare('SELECT * FROM parceiras').all().every((p) => p.exige_dois_passos === 0));
      const indices = db.prepare('PRAGMA index_list(usuarios)').all().map((i) => [i.name, i.unique, db.prepare(`PRAGMA index_info("${i.name}")`).all().map((c) => c.name).join(',')]);
      assert.ok(!indices.some(([, u, c]) => u && c === 'email'), `vez ${vez}: sem UNIQUE só no e-mail ${JSON.stringify(indices)}`);
      assert.ok(indices.some(([n, u, c]) => n === 'usuarios_empresa_email' && u && c === 'empresa_id,email'));
      assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'usuarios'").get().seq >= 12, true, 'o contador de ids não volta');
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1, 'chaves estrangeiras de volta');
      assert.ok(!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'usuarios_migracao'").get());
      assert.match(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'sessoes'").get().sql, /REFERENCES usuarios\(id\)/, 'as referências continuam apontando para usuarios');
      if (vez === 1) {
        // a sessão aberta antes da migração continua valendo, e a senha também
        assert.equal((await s.chamar('/api/eu', null, { Cookie: `dx_sessao=${tokenSessao}` })).corpo.email, 'paula@prado.test');
        assert.equal((await s.chamar('/api/entrar', { email: 'paula@prado.test', senha: 'SenhaForte123' })).status, 200);
        // o mesmo e-mail agora pode ganhar conta em outra empresa; na mesma empresa, não
        const outra = await s.chamar('/interno/parceira', { empresaId: 502, nome: 'Paula Prado', email: 'paula@prado.test' }, { 'X-DX-Interno': SEGREDO });
        assert.equal(outra.status, 200); assert.ok(outra.corpo.id > 12, 'id novo depois dos antigos');
        assert.equal((await s.chamar('/interno/parceira', { empresaId: 502, nome: 'Paula Prado', email: 'PAULA@prado.test' }, { 'X-DX-Interno': SEGREDO })).status, 409);
        // a chave estrangeira continua valendo depois da troca da tabela
        assert.throws(() => db.prepare("INSERT INTO sessoes VALUES ('x', 999, 'x', 'x')").run(), /FOREIGN KEY/);
      }
    } finally { await s.fechar(); }
    // na segunda subida (já migrado), as linhas de antes continuam lá, as mesmas; usuarios e sessões mudaram de propósito na primeira
    delete antes.usuarios; delete antes.sessoes;
  }
});

// Portal com uma parceira liberada e a admin com senha; devolve funções para as contas, códigos do app e sessões.
async function portalComContas(opcoes = {}) {
  const s = await subirInterno(opcoes);
  const sessao = (cookie) => ({ get: (c) => s.chamar(c, null, { Cookie: cookie }, 'GET'), post: (c, corpo) => s.chamar(c, corpo, { 'X-DX': '1', Cookie: cookie }) });
  const liberar = async (empresaId, nome, email, senha = 'SenhaForte123') => {
    s.f.empresas.set(empresaId, { ID: empresaId, TITLE: `Parceira ${empresaId}`, COMPANY_TYPE: 'PARTNER' });
    const r = await s.interno('/interno/parceira', { empresaId, nome, email });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    if (senha) assert.equal((await s.publico('/api/convite', { token: r.corpo.convite, senha })).status, 200);
    return r.corpo.id;
  };
  const entrar = async (email, senha = 'SenhaForte123') => s.publico('/api/entrar', { email, senha });
  const codigoDe = (chave, d = 0) => TOTP.codigo(TOTP.deBase32(chave), TOTP.passoDe(Date.now()) + d);
  // ativa os dois passos de quem está na sessão: devolve a chave e os códigos de recuperação
  const ativar = async (cookie) => {
    const ini = await sessao(cookie).post('/api/dois-passos/iniciar', {});
    assert.equal(ini.status, 200, JSON.stringify(ini.corpo));
    const r = await sessao(cookie).post('/api/dois-passos/ativar', { codigo: codigoDe(ini.corpo.chave) });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return { chave: ini.corpo.chave, codigos: r.corpo.codigos, ini: ini.corpo };
  };
  return { ...s, sessao, liberar, entrar, codigoDe, ativar };
}

test('esqueci minha senha: resposta sempre igual, pedido aberto para a parceira e a DEXSATA, novo link de redefinição resolve', async (t) => {
  const enviados = [];
  const s = await portalComContas(); t.after(s.fechar);
  const paula = await s.liberar(61, 'Paula Prado', 'paula@prado.test');
  const adm = (await s.entrar('paula@prado.test')).cookie;
  const rui = (await s.sessao(adm).post('/api/equipe', { nome: 'Rui Prado', email: 'rui@prado.test' })).corpo;
  await s.publico('/api/convite', { token: rui.convite, senha: 'SenhaDoRui123' });

  const existe = await s.publico('/api/senha/esqueci', { email: 'Rui@Prado.test' });
  const naoExiste = await s.publico('/api/senha/esqueci', { email: 'ninguem@prado.test' });
  const invalido = await s.publico('/api/senha/esqueci', { email: 'sem-arroba' });
  for (const r of [existe, naoExiste, invalido]) assert.deepEqual([r.status, r.corpo], [200, { ok: true, mensagem: 'Se o e-mail estiver cadastrado, o administrador da sua empresa e a DEXSATA foram avisados e vão te mandar um novo link.' }]);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM pedidos_senha').get().n, 1, 'só o e-mail que existe gera pedido');
  assert.equal((await s.publico('/api/senha/esqueci', { email: 'rui@prado.test' })).status, 200);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM pedidos_senha').get().n, 1, 'pedido repetido não duplica');
  assert.deepEqual(auditoriaDe(s.app).filter((a) => a.acao === 'senha.pedida').map((a) => a.alvo), [`usuario:${rui.id}`]);
  // a senha antiga continua valendo até a redefinição (o pedido não bloqueia ninguém)
  assert.equal((await s.entrar('rui@prado.test', 'SenhaDoRui123')).status, 200);

  // a admin vê o pedido na equipe; a DEXSATA vê na lista interna
  const eq = (await s.sessao(adm).get('/api/equipe')).corpo;
  assert.ok(eq.find((u) => u.id === rui.id).pedidoSenhaEm); assert.equal(eq.find((u) => u.id === paula).pedidoSenhaEm, '');
  assert.ok((await s.interno('/interno/usuarios', {})).corpo.usuarios.find((u) => u.id === rui.id).pedidoSenhaEm);
  // novo link (uso único, 72 h): a tela diz "Crie uma nova senha"; a senha nova resolve o pedido
  const link = (await s.sessao(adm).post('/api/equipe/situacao', { id: rui.id, acao: 'novo-link' })).corpo.convite;
  assert.deepEqual((await s.publico('/api/convite', { token: link })).corpo, { nome: 'Rui Prado', redefinicao: true });
  assert.equal((await s.publico('/api/convite', { token: link, senha: 'NovaSenhaRui77' })).status, 200);
  assert.equal((await s.publico('/api/convite', { token: link, senha: 'NovaSenhaRui88' })).status, 400, 'uso único');
  const pedido = s.app.db.prepare('SELECT * FROM pedidos_senha').get();
  assert.ok(pedido.resolvido_em); assert.equal(pedido.resolvido_como, 'senha.redefinida');
  assert.equal((await s.sessao(adm).get('/api/equipe')).corpo.find((u) => u.id === rui.id).pedidoSenhaEm, '');
  assert.equal((await s.interno('/interno/usuarios', {})).corpo.usuarios.find((u) => u.id === rui.id).pedidoSenhaEm, '');
  assert.ok(auditoriaDe(s.app).some((a) => a.acao === 'senha.redefinida' && JSON.parse(a.detalhe).pedidoResolvido));
  assert.equal((await s.entrar('rui@prado.test', 'NovaSenhaRui77')).status, 200);
  // convite de quem nunca teve senha continua sendo de criação
  const novo = (await s.sessao(adm).post('/api/equipe', { nome: 'Novo Prado', email: 'novo@prado.test' })).corpo;
  assert.deepEqual((await s.publico('/api/convite', { token: novo.convite })).corpo, { nome: 'Novo Prado', redefinicao: false });

  // limite por e-mail (3 por hora: o 4º não registra nada, mas a resposta é igual) e por endereço de origem (10 a cada 15 min → 429)
  const t2 = await portalComContas(); t.after(t2.fechar);
  await t2.liberar(62, 'Bia Lima', 'bia@lima.test');
  for (let i = 0; i < 3; i++) {
    assert.equal((await t2.publico('/api/senha/esqueci', { email: 'bia@lima.test' })).status, 200);
    t2.app.db.exec('UPDATE pedidos_senha SET resolvido_em = pedido_em');   // como se cada um tivesse sido resolvido
  }
  assert.equal((await t2.publico('/api/senha/esqueci', { email: 'bia@lima.test' })).status, 200);
  assert.equal(t2.app.db.prepare('SELECT COUNT(*) AS n FROM pedidos_senha').get().n, 3, 'o quarto pedido do mesmo e-mail na hora não registra');
  for (let i = 0; i < 6; i++) assert.equal((await t2.publico('/api/senha/esqueci', { email: `x${i}@y.test` })).status, 200);
  const muitos = await t2.publico('/api/senha/esqueci', { email: 'z@y.test' });
  assert.equal(muitos.status, 429); assert.match(muitos.corpo.erro, /Muitos pedidos/);

  // ponto de extensão: sem serviço de e-mail não envia nada; com opcoes.correio + endereço público, manda o link direto
  const t3 = await portalComContas({ correio: async (m) => { enviados.push(m); }, urlPublica: 'https://portal.exemplo.test/' }); t.after(t3.fechar);
  await t3.liberar(63, 'Caio Reis', 'caio@reis.test');
  await t3.publico('/api/senha/esqueci', { email: 'caio@reis.test' });
  assert.equal(enviados.length, 1); assert.equal(enviados[0].para, 'caio@reis.test');
  const tok = decodeURIComponent(enviados[0].link.split('#convite=')[1]);
  assert.match(enviados[0].link, /^https:\/\/portal\.exemplo\.test\/#convite=/);
  assert.deepEqual((await t3.publico('/api/convite', { token: tok })).corpo, { nome: 'Caio Reis', redefinicao: true });
  assert.ok(auditoriaDe(t3.app).some((a) => a.acao === 'senha.link-enviado'));
  assert.equal(auditoriaDe(s.app).filter((a) => a.acao === 'senha.link-enviado').length, 0, 'sem serviço de e-mail, nada sai');
});

test('dois passos: ativar com QR, entrar com o código (±1 passo, sem reusar), recuperação de uso único, bloqueio somado, desativar', async (t) => {
  const s = await portalComContas(); t.after(s.fechar);
  const paula = await s.liberar(71, 'Paula Prado', 'paula@prado.test');
  let ck = (await s.entrar('paula@prado.test')).cookie;
  const eu0 = (await s.sessao(ck).get('/api/eu')).corpo;
  assert.deepEqual(eu0.doisPassos, { ativo: false, exigido: false, disponivel: true, codigosRestantes: 0 });

  const ini = await s.sessao(ck).post('/api/dois-passos/iniciar', {});
  assert.match(ini.corpo.qr, /^data:image\/svg\+xml;base64,/); assert.match(ini.corpo.chave, /^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/);
  assert.match(ini.corpo.uri, /^otpauth:\/\/totp\/DEXSATA:paula%40prado\.test%20\(Parceira%2071\)\?secret=[A-Z2-7]{32}&issuer=DEXSATA$/);
  assert.ok(Buffer.from(ini.corpo.qr.split(',')[1], 'base64').toString().startsWith('<svg '));
  // a chave guardada está cifrada: nem a chave em base32 nem os bytes aparecem no banco
  const guardada = s.app.db.prepare('SELECT totp_pendente, totp_segredo FROM usuarios WHERE id = ?').get(paula);
  assert.match(guardada.totp_pendente, /^v1\.[A-Za-z0-9_-]+$/); assert.equal(guardada.totp_segredo, null);
  assert.ok(!guardada.totp_pendente.includes(ini.corpo.chave.replace(/ /g, '')));
  assert.equal((await s.sessao(ck).post('/api/dois-passos/ativar', { codigo: '000000' })).status, 400, 'código errado não ativa');
  const ativ = await s.sessao(ck).post('/api/dois-passos/ativar', { codigo: s.codigoDe(ini.corpo.chave) });
  assert.equal(ativ.status, 200);
  assert.equal(ativ.corpo.codigos.length, 8); assert.ok(ativ.corpo.codigos.every((c) => /^[a-z2-9]{5}-[a-z2-9]{5}$/.test(c)));
  assert.equal(new Set(ativ.corpo.codigos).size, 8);
  const rec = s.app.db.prepare('SELECT resumo FROM recuperacao WHERE usuario_id = ?').all(paula).map((r) => r.resumo);
  assert.equal(rec.length, 8); assert.ok(!rec.some((r) => ativ.corpo.codigos.includes(r)), 'só o resumo fica guardado');
  assert.equal((await s.sessao(ck).post('/api/dois-passos/iniciar', {})).status, 409, 'já ativa');
  assert.deepEqual((await s.sessao(ck).get('/api/eu')).corpo.doisPassos, { ativo: true, exigido: false, disponivel: true, codigosRestantes: 8 });

  // entrar agora pede o código; o código da ativação (mesmo passo) não vale de novo
  const e1 = await s.entrar('paula@prado.test');
  assert.equal(e1.status, 200); assert.equal(e1.corpo.etapa, 'codigo'); assert.equal(e1.cookie, '', 'sem sessão antes do código');
  assert.equal(e1.corpo.empresa, 'Parceira 71');
  const reuso = await s.publico('/api/entrar/codigo', { entrada: e1.corpo.entrada, codigo: s.codigoDe(ini.corpo.chave) });
  assert.equal(reuso.status, 400, 'o mesmo passo não vale duas vezes');
  const ok1 = await s.publico('/api/entrar/codigo', { entrada: e1.corpo.entrada, codigo: s.codigoDe(ini.corpo.chave, 1) });
  assert.equal(ok1.status, 200, JSON.stringify(ok1.corpo)); assert.ok(ok1.cookie);
  assert.equal((await s.sessao(ok1.cookie).get('/api/eu')).corpo.email, 'paula@prado.test');
  assert.equal((await s.publico('/api/entrar/codigo', { entrada: e1.corpo.entrada, codigo: s.codigoDe(ini.corpo.chave, 1) })).status, 400, 'a etapa acabou: o passo intermediário não vale de novo');
  // código de recuperação: vale uma vez (com ou sem hífen, maiúsculas)
  const e2 = await s.entrar('paula@prado.test');
  const r2 = await s.publico('/api/entrar/codigo', { entrada: e2.corpo.entrada, codigo: ativ.corpo.codigos[0].toUpperCase().replace('-', ' ') });
  assert.equal(r2.status, 200); assert.deepEqual([r2.corpo.recuperacao, r2.corpo.codigosRestantes], [true, 7]);
  const e3 = await s.entrar('paula@prado.test');
  assert.equal((await s.publico('/api/entrar/codigo', { entrada: e3.corpo.entrada, codigo: ativ.corpo.codigos[0] })).status, 400, 'recuperação usada não vale de novo');
  assert.ok(auditoriaDe(s.app).some((a) => a.acao === 'dois-passos.recuperacao-usada'));
  // erros de código somam no bloqueio por e-mail (5 em 15 min), junto com os de senha
  assert.equal((await s.entrar('paula@prado.test', 'errada-1234')).status, 401);
  for (let i = 0; i < 2; i++) assert.equal((await s.publico('/api/entrar/codigo', { entrada: e3.corpo.entrada, codigo: '111111' })).status, 400);
  const quinto = await s.publico('/api/entrar/codigo', { entrada: e3.corpo.entrada, codigo: '222222' });
  assert.equal(quinto.status, 429, 'o 5º erro (1 de senha + 1 de recuperação + 3 de código) bloqueia');
  assert.equal((await s.entrar('paula@prado.test')).status, 429, 'nem a senha certa entra durante o bloqueio');
  assert.equal(auditoriaDe(s.app).filter((a) => a.acao === 'dois-passos.falha').length, 5, 'o código reaproveitado lá em cima também ficou registrado');
  s.app.db.exec("UPDATE usuarios SET bloqueado_ate = NULL, falhas = 0");

  // desativar: senha + código; errado não desativa
  ck = ok1.cookie;
  assert.equal((await s.sessao(ck).post('/api/dois-passos/desativar', { senha: 'SenhaForte123', codigo: '000000' })).status, 400);
  assert.equal((await s.sessao(ck).post('/api/dois-passos/desativar', { senha: 'errada', codigo: ativ.corpo.codigos[1] })).status, 400);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM recuperacao WHERE usuario_id = ? AND usado_em IS NULL').get(paula).n, 7, 'senha errada não gasta o código de recuperação');
  const des = await s.sessao(ck).post('/api/dois-passos/desativar', { senha: 'SenhaForte123', codigo: ativ.corpo.codigos[1] });
  assert.deepEqual(des.corpo, { ok: true, exigido: false });
  assert.equal((await s.entrar('paula@prado.test')).corpo.ok, true, 'sem os dois passos, a senha basta');
  assert.equal(s.app.db.prepare('SELECT COUNT(*) AS n FROM recuperacao WHERE usuario_id = ?').get(paula).n, 0);
  assert.deepEqual(auditoriaDe(s.app).filter((a) => /^dois-passos\.(ativado|desativado)$/.test(a.acao)).map((a) => a.acao), ['dois-passos.ativado', 'dois-passos.desativado']);

  // sem chave do Portal (nem DX_PORTAL_CHAVE nem DX_INTERNO_TOKEN): não dá para ativar
  const semChave = await portalComContas({ tokenInterno: '' }); t.after(semChave.fechar);
  semChave.app.db.exec("INSERT INTO parceiras (empresa_id, nome, situacao, criada_em) VALUES (1, 'P', 'ativa', 'x')");
  semChave.app.db.prepare("INSERT INTO usuarios (empresa_id, nome, email, senha, papel, criado_em, criado_por) VALUES (1, 'Ana Lima', 'ana@p.test', ?, 'admin', 'x', 'x')").run(senhaDe('SenhaForte123'));
  const ckSem = (await semChave.entrar('ana@p.test')).cookie;
  assert.equal((await semChave.sessao(ckSem).get('/api/eu')).corpo.doisPassos.disponivel, false);
  assert.equal((await semChave.sessao(ckSem).post('/api/dois-passos/iniciar', {})).status, 503);
});

test('dois passos: a DEXSATA exige por empresa (quem não tem é levado a ativar); admin e DEXSATA tiram de quem perdeu o celular', async (t) => {
  const s = await portalComContas({ chavePortal: 'chave-propria-do-portal-com-mais-de-32-caracteres' }); t.after(s.fechar);
  const paula = await s.liberar(81, 'Paula Prado', 'paula@prado.test');
  const ck = (await s.entrar('paula@prado.test')).cookie;
  const rui = (await s.sessao(ck).post('/api/equipe', { nome: 'Rui Prado', email: 'rui@prado.test' })).corpo;
  await s.publico('/api/convite', { token: rui.convite, senha: 'SenhaDoRui123' });
  const ckRui = (await s.entrar('rui@prado.test', 'SenhaDoRui123')).cookie;

  assert.equal((await s.interno('/interno/empresa/dois-passos', { empresaId: 81, exigir: 'sim' })).status, 400);
  assert.equal((await s.interno('/interno/empresa/dois-passos', { empresaId: 999, exigir: true })).status, 404);
  assert.deepEqual((await s.interno('/interno/empresa/dois-passos', { empresaId: 81, exigir: true })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await s.interno('/interno/empresa/dois-passos', { empresaId: 81, exigir: true })).corpo, { ok: true, mudou: false });
  assert.equal((await s.interno('/interno/usuarios', {})).corpo.parceiras[0].exigeDoisPassos, true);
  // já dentro: o próximo pedido é recusado até ativar (o Portal abre a ativação); /api/eu diz o porquê
  const casos = await s.sessao(ckRui).get('/api/casos');
  assert.equal(casos.status, 403); assert.equal(casos.corpo.ativarDoisPassos, true);
  assert.equal((await s.sessao(ckRui).post('/api/caso/observacao', { id: 1, texto: 'oi' })).status, 403);
  assert.deepEqual((await s.sessao(ckRui).get('/api/eu')).corpo.doisPassos, { ativo: false, exigido: true, disponivel: true, codigosRestantes: 0 });
  // entrar de novo: a sessão abre só para ativar
  const ent = await s.entrar('rui@prado.test', 'SenhaDoRui123');
  assert.equal(ent.corpo.ok, true);
  assert.equal((await s.sessao(ent.cookie).get('/api/prazos')).status, 403);
  const { chave } = await s.ativar(ent.cookie);
  assert.equal((await s.sessao(ent.cookie).get('/api/casos')).status, 200, 'ativou: o Portal abre');
  // a admin tira os dois passos do colega (perdeu o celular): sessões caem; como a empresa exige, ele ativa de novo
  // (a admin ainda não ativou: a empresa exige, então ela também está presa à ativação)
  assert.equal((await s.sessao(ck).post('/api/equipe/situacao', { id: rui.id, acao: 'desativar-dois-passos' })).status, 403);
  const chavePaula = (await s.ativar(ck)).chave;
  assert.equal((await s.sessao(ck).get('/api/equipe')).corpo.find((u) => u.id === rui.id).doisPassos, true);
  assert.equal((await s.sessao(ck).post('/api/equipe/situacao', { id: paula, acao: 'desativar-dois-passos' })).status, 400, 'a própria pessoa não, só colegas');
  assert.deepEqual((await s.sessao(ck).post('/api/equipe/situacao', { id: rui.id, acao: 'desativar-dois-passos' })).corpo, { ok: true });
  assert.equal((await s.sessao(ent.cookie).get('/api/eu')).status, 401, 'as sessões dele caíram');
  const de_novo = await s.entrar('rui@prado.test', 'SenhaDoRui123');
  assert.equal(de_novo.corpo.ok, true, 'sem código: os dois passos foram tirados');
  assert.equal((await s.sessao(de_novo.cookie).get('/api/casos')).status, 403, 'mas a empresa exige: ativar de novo');
  const segunda = await s.ativar(de_novo.cookie);
  assert.notEqual(segunda.chave, chave, 'chave nova');
  // a DEXSATA tira de qualquer um
  assert.deepEqual((await s.interno('/interno/usuario/dois-passos', { usuarioId: rui.id })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await s.interno('/interno/usuario/dois-passos', { usuarioId: rui.id })).corpo, { ok: true, mudou: false });
  assert.equal((await s.interno('/interno/usuarios', {})).corpo.usuarios.find((u) => u.id === rui.id).doisPassos, false);
  // deixar de exigir: quem não tem volta a usar o Portal só com a senha
  assert.deepEqual((await s.interno('/interno/empresa/dois-passos', { empresaId: 81, exigir: false })).corpo, { ok: true, mudou: true });
  const sem = await s.entrar('rui@prado.test', 'SenhaDoRui123');
  assert.equal((await s.sessao(sem.cookie).get('/api/casos')).status, 200);
  const acoes = auditoriaDe(s.app).map((a) => a.acao).filter((a) => /dois-passos/.test(a) && a !== 'dois-passos.falha');
  assert.deepEqual(acoes, ['parceira.dois-passos-exigido', 'dois-passos.ativado', 'dois-passos.ativado', 'usuario.dois-passos-desativado', 'dois-passos.ativado', 'usuario.dois-passos-desativado', 'parceira.dois-passos-dispensado']);
  // a chave própria do Portal (DX_PORTAL_CHAVE) é a que cifra: a mesma linha copiada para um Portal com outra chave não serve
  const outro = await portalComContas(); t.after(outro.fechar);
  const copia = await outro.liberar(81, 'Paula Prado', 'paula@prado.test');
  assert.equal(copia, paula);
  outro.app.db.prepare('UPDATE usuarios SET totp_segredo = ? WHERE id = ?').run(s.app.db.prepare('SELECT totp_segredo FROM usuarios WHERE id = ?').get(paula).totp_segredo, copia);
  const tenta = await outro.entrar('paula@prado.test');
  assert.equal(tenta.corpo.etapa, 'codigo');
  assert.equal((await outro.publico('/api/entrar/codigo', { entrada: tenta.corpo.entrada, codigo: s.codigoDe(chavePaula, 1) })).status, 400, 'chave errada não decifra');
});

test('nome e e-mail: a pessoa, o administrador e a DEXSATA trocam o nome (nome completo); e-mail trocado derruba as sessões', async (t) => {
  const s = await portalComContas(); t.after(s.fechar);
  const paula = await s.liberar(91, 'Paula Prado', 'paula@prado.test');
  const ck = (await s.entrar('paula@prado.test')).cookie;
  const rui = (await s.sessao(ck).post('/api/equipe', { nome: 'Rui Prado', email: 'rui@prado.test' })).corpo;
  await s.publico('/api/convite', { token: rui.convite, senha: 'SenhaDoRui123' });
  assert.equal((await s.sessao(ck).post('/api/equipe', { nome: 'Rui', email: 'r2@prado.test' })).status, 400, 'cadastro: nome completo');

  assert.equal((await s.sessao(ck).post('/api/conta/nome', { nome: 'Paula' })).status, 400);
  assert.equal((await s.sessao(ck).post('/api/conta/nome', { nome: '  ' })).status, 400);
  const r = await s.sessao(ck).post('/api/conta/nome', { nome: '  Paula   Souza\u202E Prado ' });
  assert.deepEqual(r.corpo, { ok: true, nome: 'Paula Souza Prado', mudou: true });
  assert.equal((await s.sessao(ck).get('/api/eu')).corpo.nome, 'Paula Souza Prado');
  assert.deepEqual((await s.sessao(ck).post('/api/conta/nome', { nome: 'Paula Souza Prado' })).corpo, { ok: true, nome: 'Paula Souza Prado', mudou: false });
  assert.equal((await s.sessao(ck).post('/api/equipe/nome', { id: rui.id, nome: 'Rui' })).status, 400);
  assert.deepEqual((await s.sessao(ck).post('/api/equipe/nome', { id: rui.id, nome: 'Rui Prado Neto' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await s.interno('/interno/usuario/nome', { usuarioId: rui.id, nome: 'Rui Prado Filho' })).corpo, { ok: true, mudou: true });
  assert.equal((await s.interno('/interno/usuario/nome', { usuarioId: rui.id, nome: 'R' })).status, 400);
  assert.equal((await s.interno('/interno/usuarios', {})).corpo.usuarios.find((u) => u.id === rui.id).nome, 'Rui Prado Filho');
  const nomes = auditoriaDe(s.app).filter((a) => /nome$/.test(a.acao)).map((a) => [a.acao, JSON.parse(a.detalhe)]);
  assert.deepEqual(nomes, [['conta.nome', { de: 'Paula Prado', para: 'Paula Souza Prado' }], ['usuario.nome', { de: 'Rui Prado', para: 'Rui Prado Neto' }], ['usuario.nome', { de: 'Rui Prado Neto', para: 'Rui Prado Filho' }]]);

  // e-mail: o admin troca o do colega (nunca o próprio), a DEXSATA troca de qualquer um; único na empresa; sessões caem
  const ckRui = (await s.entrar('rui@prado.test', 'SenhaDoRui123')).cookie;
  assert.equal((await s.sessao(ck).post('/api/equipe/email', { id: paula, email: 'p2@prado.test' })).status, 400, 'o próprio e-mail não');
  assert.equal((await s.sessao(ck).post('/api/equipe/email', { id: rui.id, email: 'paula@prado.test' })).status, 409);
  assert.equal((await s.sessao(ck).post('/api/equipe/email', { id: rui.id, email: 'invalido' })).status, 400);
  assert.deepEqual((await s.sessao(ck).post('/api/equipe/email', { id: rui.id, email: 'Rui.Novo@Prado.test' })).corpo, { ok: true, mudou: true });
  assert.equal((await s.sessao(ckRui).get('/api/eu')).status, 401, 'sessão do Rui caiu');
  assert.equal((await s.entrar('rui@prado.test', 'SenhaDoRui123')).status, 401, 'o e-mail antigo não entra');
  assert.equal((await s.entrar('rui.novo@prado.test', 'SenhaDoRui123')).corpo.ok, true, 'o novo entra com a mesma senha');
  assert.deepEqual((await s.interno('/interno/usuario/email', { usuarioId: paula, email: 'paula.prado@prado.test' })).corpo, { ok: true, mudou: true });
  assert.equal((await s.sessao(ck).get('/api/eu')).status, 401);
  assert.equal((await s.interno('/interno/usuario/email', { usuarioId: paula, email: 'rui.novo@prado.test' })).status, 409);
  assert.deepEqual(auditoriaDe(s.app).filter((a) => a.acao === 'usuario.email').map((a) => JSON.parse(a.detalhe)), [{ de: 'rui@prado.test', para: 'rui.novo@prado.test' }, { de: 'paula@prado.test', para: 'paula.prado@prado.test' }]);
});

test('mesmo e-mail em duas empresas: escolhe a empresa (só as com a senha certa), código por conta, troca de empresa pede a senha', async (t) => {
  const s = await portalComContas(); t.after(s.fechar);
  const emA = await s.liberar(101, 'Paula Prado', 'paula@x.test');
  const emB = await s.liberar(102, 'Paula Prado', 'paula@x.test');
  const emC = await s.liberar(103, 'Paula Prado', 'paula@x.test', 'OutraSenha999');
  const e = await s.entrar('PAULA@x.test');
  assert.equal(e.status, 200); assert.equal(e.corpo.etapa, 'empresa'); assert.equal(e.cookie, '');
  assert.deepEqual(e.corpo.empresas, [{ conta: emA, empresa: 'Parceira 101' }, { conta: emB, empresa: 'Parceira 102' }], 'a empresa com outra senha não aparece');
  assert.equal((await s.publico('/api/entrar/empresa', { entrada: e.corpo.entrada, conta: emC })).status, 400, 'conta fora da lista');
  assert.equal((await s.publico('/api/entrar/empresa', { entrada: 'inventada', conta: emA })).status, 400);
  assert.equal((await s.publico('/api/entrar/codigo', { entrada: e.corpo.entrada, codigo: '123456' })).status, 400, 'código antes de escolher a empresa');
  const b = await s.publico('/api/entrar/empresa', { entrada: e.corpo.entrada, conta: emB });
  assert.equal(b.corpo.ok, true);
  const eu = (await s.sessao(b.cookie).get('/api/eu')).corpo;
  assert.equal(eu.empresa, 'Parceira 102');
  assert.deepEqual(eu.outrasEmpresas, [{ conta: emA, empresa: 'Parceira 101' }, { conta: emC, empresa: 'Parceira 103' }]);
  assert.equal((await s.publico('/api/entrar/empresa', { entrada: e.corpo.entrada, conta: emA })).status, 400, 'a etapa vale uma vez');
  // a outra senha entra direto na empresa C
  const c = await s.entrar('paula@x.test', 'OutraSenha999');
  assert.equal(c.corpo.ok, true); assert.equal((await s.sessao(c.cookie).get('/api/eu')).corpo.empresa, 'Parceira 103');

  // código por conta: só a conta A tem os dois passos
  const ckA = (await s.publico('/api/entrar/empresa', { entrada: (await s.entrar('paula@x.test')).corpo.entrada, conta: emA })).cookie;
  const { chave } = await s.ativar(ckA);
  const e2 = await s.entrar('paula@x.test');
  const viaA = await s.publico('/api/entrar/empresa', { entrada: e2.corpo.entrada, conta: emA });
  assert.equal(viaA.corpo.etapa, 'codigo'); assert.equal(viaA.corpo.entrada, e2.corpo.entrada); assert.equal(viaA.cookie, '');
  const usado = s.codigoDe(chave, 1);
  const okA = await s.publico('/api/entrar/codigo', { entrada: e2.corpo.entrada, codigo: usado });
  assert.equal(okA.corpo.ok, true);
  const e3 = await s.entrar('paula@x.test');
  assert.equal((await s.publico('/api/entrar/empresa', { entrada: e3.corpo.entrada, conta: emB })).corpo.ok, true, 'a conta B não pede código');

  // trocar de empresa: pede a senha daquela conta (mesmo igual), e o código se ela tiver; a sessão anterior sai
  const ckB = b.cookie;
  assert.equal((await s.sessao(ckB).post('/api/trocar-empresa', { conta: emC, senha: 'SenhaForte123' })).status, 400, 'a senha é a da conta C');
  const paraC = await s.sessao(ckB).post('/api/trocar-empresa', { conta: emC, senha: 'OutraSenha999' });
  assert.equal(paraC.corpo.ok, true);
  assert.equal((await s.sessao(ckB).get('/api/eu')).status, 401, 'a sessão da empresa B saiu');
  assert.equal((await s.sessao(paraC.cookie).get('/api/eu')).corpo.empresa, 'Parceira 103');
  const paraA = await s.sessao(paraC.cookie).post('/api/trocar-empresa', { conta: emA, senha: 'SenhaForte123' });
  assert.equal(paraA.corpo.etapa, 'codigo'); assert.equal(paraA.cookie, '');
  assert.equal((await s.sessao(paraC.cookie).get('/api/eu')).status, 200, 'até o código, a sessão de C continua');
  const fimA = await s.publico('/api/entrar/codigo', { entrada: paraA.corpo.entrada, codigo: usado });
  // o mesmo código da entrada anterior: não vale outra vez, ande o relógio ou não
  assert.equal(fimA.status, 400, 'código de passo já usado (ou anterior) não vale');
  const rec = s.app.db.prepare('SELECT COUNT(*) AS n FROM recuperacao WHERE usuario_id = ?').get(emA).n;
  assert.equal(rec, 8);
  s.app.db.prepare('UPDATE usuarios SET totp_passo = totp_passo - 3 WHERE id = ?').run(emA);   // o relógio andou (simulado)
  const fimA2 = await s.publico('/api/entrar/codigo', { entrada: paraA.corpo.entrada, codigo: s.codigoDe(chave) });
  assert.equal(fimA2.corpo.ok, true);
  assert.equal((await s.sessao(paraC.cookie).get('/api/eu')).status, 401, 'trocou: a sessão de C saiu');
  assert.equal((await s.sessao(fimA2.cookie).get('/api/eu')).corpo.empresa, 'Parceira 101');
  assert.equal((await s.sessao(fimA2.cookie).post('/api/trocar-empresa', { conta: emA, senha: 'SenhaForte123' })).status, 404, 'a própria conta não');
  assert.ok(auditoriaDe(s.app).filter((a) => a.acao === 'login.troca-empresa').length >= 2);

  // bloqueio por e-mail vale para todas as contas do e-mail
  for (let i = 0; i < 5; i++) await s.entrar('paula@x.test', 'errada-000');
  assert.equal((await s.entrar('paula@x.test', 'OutraSenha999')).status, 429);
  assert.equal((await s.entrar('paula@x.test')).status, 429);
  // e a conta suspensa não aparece na escolha
  s.app.db.exec('UPDATE usuarios SET bloqueado_ate = NULL, falhas = 0');
  await s.interno('/interno/situacao', { empresaId: 102, situacao: 'suspensa' });
  const e4 = await s.entrar('paula@x.test');
  assert.equal(e4.corpo.etapa, 'codigo', 'sobrou só a conta A (com os dois passos)');
  assert.equal(e4.corpo.empresa, 'Parceira 101');
});

test('painel: novidades trazem a última resposta da DEXSATA, por pessoa, e somem depois de vistas', async (t) => {
  const { f, bx, conta } = bancada(); const app = await subir(bx); t.after(app.fechar);
  const cA = await app.entrar(7, 'a@a.com'), cB = await app.entrar(8, 'b@b.com');
  const colega = (await app.chamar('/api/equipe', { nome: 'Colega Silva', email: 'c@a.com' }, { Cookie: cA })).corpo.convite;
  await app.chamar('/api/convite', { token: colega, senha: 'SenhaForte123' });
  const cC = (await app.chamar('/api/entrar', { email: 'c@a.com', senha: 'SenhaForte123' })).cookie;
  const caso = f.novo('Indicações', 'Com o advogado · conferência', 7, { UF_CRM_DX_NUMERO: 'SOL-1' }), respondida = f.novo('Indicações', 'Com o advogado · conferência', 7, {}), ch = f.novo('Chamados', 'Respondido', 7, { TITLE: 'Fatura', UF_CRM_DX_NUMERO: 'CH-1' });
  const velha = f.novo('Indicações', 'Com o advogado · conferência', 7, {});
  const diz = (id, texto, dias = 0) => f.comentarios.push({ ID: f.seq(), CREATED: new Date(Date.now() - dias * 86400000).toISOString(), AUTHOR_ID: 9, ENTITY_ID: id, ENTITY_TYPE: 'deal', COMMENT: texto });
  diz(caso, '[Para a parceira] Primeira'); diz(caso, 'nota interna da equipe'); diz(ch, '[Para a parceira] Dia 10');
  diz(respondida, '[Para a parceira] Oi'); diz(respondida, '[Portal do Parceiro] Ana\nok'); diz(velha, '[Para a parceira] antiga', 40);
  const nov = async (Cookie) => (await app.chamar('/api/novidades', null, { Cookie })).corpo;
  const n = await nov(cA);
  assert.deepEqual(n.respostas.map((r) => [r.tipo, r.numero, r.texto]).sort(), [['caso', 'SOL-1', 'Primeira'], ['chamado', 'CH-1', 'Dia 10']]);
  assert.ok(!JSON.stringify(n).includes('nota interna'));
  assert.equal(conta.batch, 2, 'uma ida para o dicionário e uma só para todas as conversas');
  assert.deepEqual((await nov(cB)).respostas, [], 'a outra empresa não vê nada');
  const c = (await app.chamar(`/api/caso?id=${caso}`, null, { Cookie: cA })).corpo;
  assert.equal((await nov(cA)).respostas.length, 2, 'abrir o caso não dá a mensagem por lida');
  await app.chamar('/api/caso/lido', { id: caso, msg: c.observacoes[0].id }, { Cookie: cA });
  await app.chamar(`/api/chamado?id=${ch}`, null, { Cookie: cA });
  const d = await nov(cA);
  assert.deepEqual(d.respostas, []); assert.equal(d.vistos[caso].etapa, 'Com o advogado · conferência');
  assert.equal((await nov(cC)).respostas.length, 2, 'a leitura é de cada pessoa');
  assert.equal((await app.chamar(`/api/caso?id=${caso}`, null, { Cookie: cB })).status, 404);
  assert.deepEqual((await nov(cB)).vistos, {}, 'caso de outra empresa não deixa rastro');
  await app.chamar('/api/caso/observacao', { id: caso, texto: 'obrigada' }, { Cookie: cA });
  assert.deepEqual((await nov(cC)).respostas.map((r) => r.numero), ['CH-1'], 'respondido por um colega, sai para todos');
});

test('nova indicação: telefone conferido, repetida barrada, telefone novo somado e rascunho corrigido', async (t) => {
  const { f, bx } = bancada(); const app = await subir(bx); t.after(app.fechar);
  const cA = await app.entrar(7, 'a@a.com'), cB = await app.entrar(8, 'b@b.com');
  const P = (rota, corpo, Cookie = cA) => app.chamar(rota, corpo, { Cookie });
  const ind = { nome: 'Maria da Silva', cpf: '529.982.247-25', telefone: '(51) 99999-1234', tese: 'Agronegócio', resumo: 'Resumo' };
  for (const telefone of ['0134567890', '5199999999', '(00) 99999-1234', '51 89999-1234', '51999999999', '']) assert.equal((await P('/api/indicacoes', { ...ind, telefone })).status, 400, telefone);
  const a = (await P('/api/indicacoes', { ...ind, telefone: '+55 (51) 99999-1234' })).corpo;
  const contato = () => [...f.contatos.values()].find((c) => Object.values(c).includes('52998224725'));
  assert.deepEqual(contato().PHONE.map((x) => x.VALUE), ['51999991234']);
  const rep = await P('/api/indicacoes', ind);
  assert.equal(rep.status, 409); assert.match(rep.corpo.erro, new RegExp(a.numero));
  // outra parceira não é barrada nem fica sabendo; o número dela entra ao lado
  const b = await P('/api/indicacoes', { ...ind, telefone: '(51) 98888-1234' }, cB);
  assert.equal(b.status, 200); assert.deepEqual(contato().PHONE.map((x) => x.VALUE), ['51999991234', '51988881234']);
  const recado = f.comentarios.filter((c) => c.ENTITY_ID === b.corpo.id);
  assert.equal(recado.length, 1); assert.match(recado[0].COMMENT, /\(51\) 98888-1234/); assert.ok(!recado[0].COMMENT.includes('99999-1234'));
  // o cliente está em dois negócios: o nome do cadastro não muda pela parceira, vira recado
  let r = await P('/api/caso/rascunho', { id: a.id, tese: 'Agronegócio', nome: 'Maria Souza', resumo: 'novo' });
  assert.match(r.corpo.recado, /Nome correto do cliente: Maria Souza/); assert.equal(contato().NAME, 'Maria'); assert.equal(contato().LAST_NAME, 'da Silva');
  // trocar o serviço e o CPF
  r = await P('/api/caso/rascunho', { id: a.id, tese: 'Revisão de imóveis', procedimento: 'Financiamento imobiliário', nome: 'Maria Souza', cpf: '111.444.777-35', resumo: 'novo' });
  assert.equal(r.status, 400); assert.match(r.corpo.erro, /WhatsApp/);
  r = await P('/api/caso/rascunho', { id: a.id, tese: 'Revisão de imóveis', procedimento: 'Financiamento imobiliário', nome: 'Maria Souza', cpf: '111.444.777-35', telefone: '51977771234', resumo: 'novo' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const c = (await app.chamar(`/api/caso?id=${a.id}`, null, { Cookie: cA })).corpo;
  assert.equal(c.cliente, 'Maria Souza'); assert.equal(c.tese, 'Revisão de imóveis'); assert.equal(c.orcamentoSituacao, 'Aguardando');
  assert.equal((await P('/api/caso/rascunho', { id: a.id, tese: 'Agronegócio', nome: 'X Y' }, cB)).status, 404);
  assert.equal((await P('/api/indicacoes', ind)).status, 200, 'o serviço antigo ficou livre');
  // corrigir não pode criar uma repetida
  assert.equal((await P('/api/caso/rascunho', { id: a.id, tese: 'Agronegócio', nome: 'Maria da Silva', cpf: ind.cpf, telefone: ind.telefone, resumo: '' })).status, 409);
});

test('defesa: repetida barrada, dados corrigidos, audiência com data, caminho certo depois do orçamento e da devolução', async (t) => {
  const { f, bx } = bancada(); const app = await subir(bx); t.after(app.fechar);
  const cA = await app.entrar(7, 'a@a.com'), cB = await app.entrar(8, 'b@b.com');
  const P = (rota, corpo, Cookie = cA) => app.chamar(rota, corpo, { Cookie });
  const def = { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS 1ª Vara', autor: 'Fulano', tipoAcao: 'Cobrança', ar: '2026-12-01' };
  assert.equal((await P('/api/defesas', { ...def, audiencia: true })).status, 400, 'audiência sem data');
  const { id } = (await P('/api/defesas', def)).corpo;
  const rep = await P('/api/defesas', { ...def, processo: '00012345620268210001' });
  assert.equal(rep.status, 409); assert.match(rep.corpo.erro, /SOL-/);
  assert.equal((await P('/api/defesas', def, cB)).status, 200, 'outra empresa não é afetada');
  assert.equal((await P('/api/defesas/corrigir', { ...def, id }, cB)).status, 404);
  const antes = f.negocios.get(id).UF_CRM_DX_PRZDEFESA;
  assert.equal((await P('/api/defesas/corrigir', { ...def, id, ar: '2026-12-08', autor: 'Beltrano', audiencia: true, audienciaEm: '2027-02-03T14:30' })).status, 200);
  const d = f.negocios.get(id);
  assert.ok(d.UF_CRM_DX_PRZDEFESA > antes); assert.equal(d.UF_CRM_DX_AUDEM, '2027-02-03T14:30:00-03:00'); assert.match(d.TITLE, /Beltrano/);
  // aprovar com documentos completos não volta a pedir documentos; devolvida volta para o advogado que devolveu
  const ck = JSON.stringify(Object.fromEntries((await bx.caso(7, id)).checklist.map((i) => [i.item, { situacao: 'nao_aplica', arquivos: [], justificativa: 'não existe' }])));
  Object.assign(d, { STAGE_ID: f.etapaId('Indicações', 'Orçamento para aprovar'), UF_CRM_DX_CHECKLIST: ck });
  assert.equal((await P('/api/caso/acao', { id, acao: 'aprovar-orcamento' })).corpo.etapa, 'Aguardando distribuição');
  Object.assign(d, { STAGE_ID: f.etapaId('Indicações', 'Devolvida · complementar documentos'), UF_CRM_DX_ADVOGADO: 9 });
  assert.equal((await P('/api/caso/acao', { id, acao: 'documentos-enviados' })).corpo.etapa, 'Com o advogado · conferência');
  assert.equal((await P('/api/defesas/corrigir', { ...def, id })).status, 409, 'só em rascunho');
});

test('prazo: conversa, resposta sem lista de documentos, arquivo só da empresa e tentativa incompleta recusada', async (t) => {
  const { f, bx } = bancada(); const app = await subir(bx); t.after(app.fechar);
  const cA = await app.entrar(7, 'a@a.com'), cB = await app.entrar(8, 'b@b.com');
  const P = (rota, corpo, Cookie = cA) => app.chamar(rota, corpo, { Cookie }), G = (rota, Cookie = cA) => app.chamar(rota, null, { Cookie });
  const caso = f.novo('Indicações', 'Protocolada · processo ativo', 7, {}), pz = f.novo('Diligências da parceira', 'Em andamento', 7, { TITLE: 'Endereço novo', UF_CRM_DX_CASO: caso });
  f.comentarios.push({ ID: f.seq(), CREATED: new Date().toISOString(), AUTHOR_ID: 9, ENTITY_ID: pz, ENTITY_TYPE: 'deal', COMMENT: '[Para a parceira] Mais prazo não atendido.' });
  assert.deepEqual((await G('/api/novidades')).corpo.respostas.map((r) => [r.tipo, r.titulo]), [['prazo', 'Endereço novo']]);
  assert.equal((await G(`/api/prazo?id=${pz}`)).corpo.mensagens[0].texto, 'Mais prazo não atendido.');
  assert.deepEqual((await G('/api/novidades')).corpo.respostas, []);
  assert.equal((await G(`/api/prazo?id=${pz}`, cB)).status, 404); assert.equal((await G(`/api/prazo/arquivo?id=${pz}&n=1`, cB)).status, 404); assert.equal((await G(`/api/prazo/arquivo?id=${pz}&n=1`)).status, 404);
  const [m1, m2] = await Promise.all([1, 2].map(() => P('/api/prazo/movimento', { id: pz, texto: 'Falei com o cliente', chave: 'abcdefgh1' })));
  assert.equal(m1.status, 200); assert.equal(m2.status, 200); assert.equal(f.comentarios.filter((c) => /Falei com/.test(c.COMMENT)).length, 1, 'repetição não duplica');
  const tent = { data: '2026-12-01', meio: 'Ligação', resultado: 'não atendeu' };
  const op = (await G('/api/opcoes')).corpo;
  const baixa = await P('/api/prazo/baixa', { id: pz, motivo: op.motivosBaixa[0], termoRisco: true, informacoes: 'Cliente não responde há semanas.', tentativas: [tent, tent, tent, { ...tent, resultado: '' }] });
  assert.equal(baixa.status, 400); assert.match(baixa.corpo.erro, /tentativa 4/);
  assert.equal((await P('/api/prazo/entregar', { id: pz })).status, 400, 'sem lista, exige a resposta');
  assert.equal((await P('/api/prazo/entregar', { id: pz, texto: 'Rua Nova, 10' })).status, 200);
  assert.ok((await G(`/api/prazo?id=${pz}`)).corpo.mensagens.some((m) => m.texto === 'Rua Nova, 10'));
  assert.equal((await P('/api/prazo/movimento', { id: pz, texto: 'Mandei o arquivo errado' })).status, 200, 'ainda dá para escrever com o advogado validando');
});

test('checklist: o 11º arquivo é recusado e dá para tirar um só', async () => {
  const { f, bx } = bancada();
  const arq = (n) => ({ id: n, nome: `${n}.pdf`, tamanho: 1, em: '' });
  const id = f.novo('Indicações', 'Rascunho', 7, { UF_CRM_DX_TESE: f.lista('TESE', 'Defesa da empresa') });
  const item = (await bx.caso(7, id)).checklist.find((i) => i.multiplo).item;
  f.negocios.get(id).UF_CRM_DX_CHECKLIST = JSON.stringify({ [item]: { situacao: 'enviado', arquivos: Array.from({ length: 10 }, (_, i) => arq(i)), justificativa: '' } });
  await assert.rejects(bx.anexar(7, id, item, 'x.pdf', 'JVBERg=='), /10 arquivos/);
  const l = (await bx.naoSeAplica(7, id, item, null, 0)).find((i) => i.item === item);
  assert.deepEqual(l.arquivos.map((a) => a.nome).slice(0, 2), ['1.pdf', '2.pdf']); assert.equal(l.arquivos.length, 9); assert.equal(l.situacao, 'enviado');
});

test('cópia diária do banco: arquivo conferido, legível só pelo servidor e com os mesmos dados', () => {
  const fs = require('node:fs'), path = require('node:path'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'dx-portal-copia-'));
  const { db, copia } = criarApp({ banco: path.join(dir, 'portal.db'), bitrix: Falso.criar().bx, tokenInterno: SEGREDO });
  try {
    db.prepare("INSERT INTO parceiras (empresa_id, nome, criada_em) VALUES (7, 'Parceira', '2026-12-01')").run();
    const c = copia.copiar('2026-12-14'), arq = path.join(dir, 'copias', c.nome);
    assert.equal(c.nome, 'portal-2026-12-14.db'); assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
    const lido = new (require('node:sqlite').DatabaseSync)(arq, { readOnly: true });
    assert.equal(lido.prepare('SELECT nome FROM parceiras WHERE empresa_id = 7').get().nome, 'Parceira'); lido.close();
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ───────────── segurança (0.4.0) ─────────────
test('origem: vale o endereço escrito pelo Gateway, nunca o que o visitante manda', async (t) => {
  const app = await subir(Falso.criar().bx); t.after(app.fechar);
  const ip = async (h) => { await app.chamar('/interno/nada', {}, h); return app.db.prepare("SELECT ip FROM auditoria WHERE acao = 'interno.recusado' ORDER BY id DESC").get().ip; };
  assert.equal(await ip({ 'x-forwarded-for': '203.0.113.77, 198.51.100.9', 'x-real-ip': '198.51.100.9' }), '198.51.100.9');
  assert.equal(await ip({ 'x-forwarded-for': '203.0.113.77, 198.51.100.10' }), '198.51.100.10');
});

test('entrada: limite por endereço, e e-mail sem conta responde igual a e-mail com conta', async (t) => {
  const f = Falso.criar(), app = await subir(f.bx); t.after(app.fechar);
  const emp = 10; await app.entrar(emp, 'ana@alfa.test');
  const errar = (email, ip) => app.chamar('/api/entrar', { email, senha: 'errada00000' }, { 'x-real-ip': ip }).then((r) => [r.status, r.corpo.erro]);
  const com = [], sem = [];
  for (let i = 0; i < 6; i++) { com.push(await errar('ana@alfa.test', '198.51.100.1')); sem.push(await errar('ninguem@alfa.test', '198.51.100.2')); }
  assert.deepEqual(com, sem); assert.equal(com[5][0], 429);
  for (let i = 0; i < 20; i++) assert.equal((await errar(`p${i}@x.test`, '198.51.100.3'))[0], 401);
  assert.equal((await errar('outro@x.test', '198.51.100.3'))[0], 429);
  assert.equal((await app.chamar('/api/convite', { token: 'x' }, { 'x-real-ip': '198.51.100.3' })).status, 429);
  assert.equal((await errar('outro@x.test', '198.51.100.4'))[0], 401, 'outro endereço não é afetado');
});

test('senha: formato antigo entra e é trocado pelo novo; senha fácil é recusada; trocar a senha com a atual errada bloqueia', async (t) => {
  const f = Falso.criar(), app = await subir(f.bx); t.after(app.fechar);
  const emp = 10; await app.entrar(emp, 'ana@alfa.test');
  app.db.prepare('UPDATE usuarios SET senha = ?').run(senhaDe('SenhaForte123'));
  const cookie = (await app.chamar('/api/entrar', { email: 'ana@alfa.test', senha: 'SenhaForte123' })).cookie;
  assert.match(app.db.prepare('SELECT senha FROM usuarios').get().senha, /^s2:/);
  assert.equal((await app.chamar('/api/entrar', { email: 'ana@alfa.test', senha: 'SenhaForte123' })).status, 200);
  for (const nova of ['Dexsata2026', 'senha12345', 'aaaaaaaaaa1', 'Portal@2026!']) assert.equal((await app.chamar('/api/senha', { atual: 'SenhaForte123', nova }, { cookie })).status, 400, nova);
  const r = []; for (let i = 0; i < 6; i++) r.push((await app.chamar('/api/senha', { atual: 'x', nova: 'OutraForte77' }, { cookie })).status);
  assert.deepEqual(r, [400, 400, 400, 400, 429, 429]);
});

test('página: só roda o próprio script, moldura por endereço exato; API sem moldura', async (t) => {
  const app = await subir(Falso.criar().bx); t.after(app.fechar);
  const r = await fetch(app.base + '/'), csp = r.headers.get('content-security-policy'), html = await r.text();
  const resumo = crypto.createHash('sha256').update(/<script>([\s\S]*?)<\/script>/.exec(html)[1]).digest('base64');
  assert.ok(csp.includes(`script-src 'sha256-${resumo}';`)); assert.ok(!csp.includes('*')); assert.match(csp, /base-uri 'none'; form-action 'self'/);
  assert.match((await fetch(app.base + '/api/eu')).headers.get('content-security-policy'), /default-src 'none'; frame-ancestors 'none'/);
});

test('trocar o e-mail ou bloquear a pessoa cancela o link de senha que já tinha saído', async (t) => {
  const f = Falso.criar(), app = await subir(f.bx); t.after(app.fechar);
  const emp = 10, cookie = await app.entrar(emp, 'ana@alfa.test');
  const novo = async (email) => (await app.chamar('/api/equipe', { nome: 'Rui Prado', email }, { cookie })).corpo;
  const a = await novo('errado@x.test'), b = await novo('b@x.test');
  const e = await app.chamar('/api/equipe/email', { id: a.id, email: 'certo@x.test' }, { cookie }); assert.equal(e.corpo.linkCancelado, true);
  await app.chamar('/api/equipe/situacao', { id: b.id, acao: 'bloquear' }, { cookie });
  for (const c of [a, b]) assert.equal((await app.chamar('/api/convite', { token: c.convite, senha: 'RuiForte9988' })).status, 400);
});

test('CPF já cadastrado por outra parceira: o Portal não revela o nome; a equipe é avisada', async () => {
  const f = Falso.criar(), a = 10, b = 20;
  const d = { cpf: '11144477735', telefone: '11988887777', tese: 'Agronegócio', procedimento: '', resumo: 'x', urgente: false };
  await f.bx.criarIndicacao(a, 'Ana <a@a.test>', { ...d, nome: 'Marina Segredo Lopes' });
  const r = await f.bx.criarIndicacao(b, 'Bia <b@b.test>', { ...d, nome: 'Fulano Chute' });
  const visto = JSON.stringify([await f.bx.casos(b), await f.bx.caso(b, r.id), await f.bx.cpfNaCarteira(b, d.cpf)]);
  assert.ok(!visto.includes('Marina') && !visto.includes('diferente do cadastro')); assert.ok(visto.includes('Fulano Chute'));
  await f.bx.editarRascunho(b, r.id, { ...d, cpf: '', nome: 'Fulano Chute', telefone: '' }, 'Bia');
  assert.ok(!JSON.stringify(await f.bx.caso(b, r.id)).includes('Marina'));
  assert.equal((await f.bx.casos(a))[0].cliente, 'Marina Segredo Lopes');
  assert.ok(JSON.stringify(f.comentarios).includes('diferente do cadastro'));
});

// ───────────── desempenho (0.4.1) ─────────────
test('desempenho: as páginas de uma lista grande vêm completas, sem repetir e na ordem; o dicionário que falha no lote é lido à parte', async () => {
  const feitas = [], total = 173;
  const rede = async (url, o) => {
    const m = metodoDe(url), p = JSON.parse(o.body); feitas.push([m, p.start]);
    if (m === 'batch') return resposta(200, { result: { result: {}, result_error: {} } });
    if (m === 'crm.status.list') return resposta(200, { result: [{ STATUS_ID: 'E1', NAME: 'Uma', SORT: 1 }] });
    if (m === 'crm.deal.userfield.list') return resposta(200, { result: [] });
    if (m === 'crm.deal.list') {
      const ini = p.start || 0; await new Promise((ok) => setTimeout(ok, ini === 50 ? 20 : 1));
      return resposta(200, { result: Array.from({ length: Math.min(50, total - ini) }, (_, i) => ({ ID: String(1000 - ini - i), TITLE: `F${ini + i}`, STAGE_ID: 'E1', CATEGORY_ID: String(p.filter.CATEGORY_ID), COMPANY_ID: '7' })), total, ...(ini + 50 < total ? { next: ini + 50 } : {}) });
    }
    return resposta(200, { result: [] });
  };
  const bx = Bitrix.criar('https://falso/rest/1/x/', rede, RAPIDO), l = await bx.faturas(7);
  assert.deepEqual(l.map((x) => x.titulo), Array.from({ length: total }, (_, i) => `F${i}`));
  assert.deepEqual(feitas.filter(([m]) => m === 'crm.deal.list').map(([, s]) => s), [0, 50, 100, 150]);
  assert.equal(feitas.filter(([m]) => m === 'crm.status.list').length, 4);
});

test('desempenho: a conexão com o Bitrix24 é reaproveitada depois de 5 s parada', async (t) => {
  const { buscar } = require('../lib/rede'), http = require('node:http'); let conexoes = 0;
  const s = http.createServer((q, r) => { q.resume(); r.end('{}'); }); s.keepAliveTimeout = 60000; s.on('connection', () => { conexoes++; });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => { s.closeAllConnections(); s.close(); });
  const ir = async () => (await buscar(`http://127.0.0.1:${s.address().port}/`)).text();
  await ir(); await new Promise((ok) => setTimeout(ok, 5200)); await ir();
  assert.equal(conexoes, 1);
});

// Tela Ajuda: cada nome entre [[ ]] é um botão, campo ou menu que existe na página (fora do próprio texto da ajuda), e toda tela do menu tem passo a passo.
test('ajuda: os nomes citados no passo a passo existem na página e todo o menu está coberto', () => {
  const pagina = require('node:fs').readFileSync(require('node:path').join(__dirname, 'public', 'index.html'), 'utf8');
  const i = pagina.indexOf('const AJUDA = ['), f = pagina.indexOf('const passoAjuda'), texto = pagina.slice(i, f), resto = pagina.slice(0, i) + pagina.slice(f);
  assert.ok(i > 0 && f > i);
  const AJUDA = JSON.parse(require('node:vm').runInNewContext(`${texto.replace('const AJUDA =', 'AJUDA =')}; JSON.stringify(AJUDA)`));
  const nomes = [...texto.matchAll(/\[\[([^\]\[]+)\]\]/g)].map((m) => m[1]);
  assert.ok(nomes.length > 60);
  assert.deepEqual([...new Set(nomes)].filter((n) => !resto.includes(n)), []);
  const menu = [...pagina.slice(pagina.indexOf('const MENU = '), pagina.indexOf('function moldura()')).matchAll(/\['([a-z]+)', '[^']+'/g)].map((m) => m[1]);
  assert.ok(menu.length >= 12);
  const cobertas = AJUDA.map((a) => a[0]);
  assert.deepEqual(menu.filter((m) => !['ajuda', 'comunicados'].includes(m) && !cobertas.includes(m)), []);
  assert.deepEqual(cobertas.filter((c) => !menu.includes(c)), []);
});

// ---------- perfis de acesso ----------
const Acessos = require('../lib/acessos-portal');
async function comEquipe(t) {
  const b = bancada(), s = await subir(b.bx); t.after(() => s.fechar());
  const admin = { Cookie: await s.entrar(501, 'ana@prado.test') };
  const criar = async (email, acesso) => {
    const c = await s.chamar('/api/equipe', { nome: 'Pessoa Teste', email, ...acesso }, admin); assert.equal(c.status, 200, JSON.stringify(c.corpo));
    await s.chamar('/api/convite', { token: c.corpo.convite, senha: 'SenhaForte123' });
    return { id: c.corpo.id, h: { Cookie: (await s.chamar('/api/entrar', { email, senha: 'SenhaForte123' })).cookie } };
  };
  return { ...b, s, admin, criar, crm: (c, corpo) => s.chamar(c, corpo, { 'X-DX-Interno': SEGREDO }) };
}
const LEITURAS = { indicacoes: [], defesas: ['/api/monitorados'], prazos: ['/api/prazos'], faturas: ['/api/faturas'], suporte: ['/api/chamados', '/api/materiais'], comunicados: ['/api/comunicados'] };
const GRAVACOES = { indicacoes: ['/api/indicacoes'], defesas: ['/api/defesas', '/api/defesas/corrigir', '/api/monitorados'], prazos: ['/api/prazo/ciencia', '/api/prazo/movimento', '/api/prazo/anexar', '/api/prazo/entregar', '/api/prazo/baixa', '/api/prazo/mais-prazo'], suporte: ['/api/chamados', '/api/chamado/responder'] };

test('perfis de acesso: cada perfil pronto lê e grava só o que tem, em todas as rotas de área', async (t) => {
  const c = await comEquipe(t);
  for (const p of Acessos.PRONTOS) {
    const u = await c.criar(`${p.id}@prado.test`, { perfil: p.id });
    const eu = (await c.s.chamar('/api/eu', null, u.h)).corpo;
    assert.deepEqual([eu.perfil, eu.perfilNome, eu.admin, eu.areas], [p.id, p.nome, false, { ...p.areas }]);
    for (const [area, l] of Object.entries(LEITURAS)) for (const r of l) assert.equal((await c.s.chamar(r, null, u.h)).status, p.areas[area] === 'nao' ? 403 : 200, `${p.id} lê ${r}`);
    for (const [area, l] of Object.entries(GRAVACOES)) for (const r of l) {
      const x = await c.s.chamar(r, { id: 1 }, u.h);
      const recusado = x.status === 403 && /O seu perfil/.test(x.corpo.erro);
      assert.equal(recusado, p.areas[area] !== 'total', `${p.id} grava ${r}: ${x.status} ${x.corpo && x.corpo.erro}`);
    }
    for (const r of ['/api/equipe', '/api/equipe/perfis', '/api/atividade']) assert.equal((await c.s.chamar(r, null, u.h)).status, 403);
    assert.equal((await c.s.chamar('/api/equipe/acesso', { id: u.id, perfil: 'admin' }, u.h)).status, 403, 'ninguém se promove');
  }
});

test('perfis de acesso: indicação e defesa são separadas caso a caso, na lista, no caso aberto, no documento e na ação', async (t) => {
  const c = await comEquipe(t);
  const ind = casoRascunho(c.f, 501), def = casoRascunho(c.f, 501, { UF_CRM_DX_TESE: c.f.lista('TESE', 'Defesa da empresa') });
  const soInd = await c.criar('ind@prado.test', { perfil: 'indicacoes' }), soDef = await c.criar('def@prado.test', { perfil: 'defesas' }), fin = await c.criar('fin@prado.test', { perfil: 'financeiro' }), ve = await c.criar('ve@prado.test', { perfil: 'consulta' });
  const lista = async (u) => (await c.s.chamar('/api/casos', null, u.h)).corpo.map((x) => x.id).sort();
  const [i, d] = [Number(ind.ID || ind), Number(def.ID || def)];
  assert.deepEqual([await lista(soInd), await lista(soDef), await lista(fin), await lista(ve)], [[i], [d], [], [i, d].sort()]);
  for (const [u, meu, outro] of [[soInd, i, d], [soDef, d, i]]) {
    assert.equal((await c.s.chamar(`/api/caso?id=${meu}`, null, u.h)).status, 200);
    assert.equal((await c.s.chamar(`/api/caso?id=${outro}`, null, u.h)).status, 403);
    assert.equal((await c.s.chamar(`/api/caso/documento?id=${outro}&item=x`, null, u.h)).status, 403);
    for (const r of ['/api/caso/acao', '/api/caso/anexar', '/api/caso/nao-se-aplica', '/api/caso/observacao', '/api/caso/rascunho', '/api/indicacao/enviar']) assert.equal((await c.s.chamar(r, { id: outro, acao: 'cancelar' }, u.h)).status, 403, r);
  }
  assert.equal((await c.s.chamar(`/api/caso?id=${i}`, null, fin.h)).status, 403);
  assert.equal((await c.s.chamar(`/api/caso?id=${i}`, null, ve.h)).status, 200);
  assert.match((await c.s.chamar('/api/caso/acao', { id: i, acao: 'cancelar' }, ve.h)).corpo.erro, /só consulta/);
  assert.equal((await c.s.chamar('/api/caso/acao', { id: i, acao: 'cancelar' }, soInd.h)).status, 200);
});

test('perfis de acesso: personalizado, troca que vale na hora, sempre um administrador, e o perfil criado pela DEXSATA', async (t) => {
  const c = await comEquipe(t), eq = (corpo) => c.s.chamar('/api/equipe/acesso', corpo, c.admin);
  const u = await c.criar('livre@prado.test', { perfil: 'proprio', areas: { faturas: 'ver', prazos: 'ver' } });
  assert.deepEqual([(await c.s.chamar('/api/prazos', null, u.h)).status, (await c.s.chamar('/api/prazo/ciencia', { id: 1 }, u.h)).status, (await c.s.chamar('/api/chamados', null, u.h)).status], [200, 403, 403]);
  assert.equal((await eq({ id: u.id, perfil: 'financeiro' })).corpo.perfilNome, 'Financeiro');
  assert.equal((await c.s.chamar('/api/prazos', null, u.h)).status, 403, 'a sessão aberta já segue o perfil novo');
  assert.equal((await eq({ id: u.id, perfil: 'financeiro' })).corpo.mudou, false);
  for (const ruim of [{ perfil: 'x' }, { perfil: 'd9' }, { perfil: 'proprio' }, { perfil: 'proprio', areas: {} }, { perfil: 'proprio', areas: { faturas: 'total' } }, { perfil: 'proprio', areas: { cofre: 'ver' } }]) assert.equal((await eq({ id: u.id, ...ruim })).status, 400, JSON.stringify(ruim));
  const eu = (await c.s.chamar('/api/equipe', null, c.admin)).corpo.find((x) => x.eu);
  assert.equal((await eq({ id: eu.id, perfil: 'consulta' })).status, 400, 'o próprio acesso não se muda');
  assert.equal((await c.crm('/interno/usuario/acesso', { usuarioId: eu.id, perfil: 'consulta' })).status, 409, 'tem de restar um administrador');
  assert.equal((await eq({ id: u.id, perfil: 'admin' })).status, 200);
  assert.equal((await c.crm('/interno/usuario/acesso', { usuarioId: eu.id, perfil: 'consulta' })).status, 200, 'com outro administrador, pode');
  assert.equal((await c.s.chamar('/api/equipe', null, c.admin)).status, 403, 'e deixa de administrar na hora');
  // criado pela DEXSATA: aparece para a parceira, muda para todos e não se apaga em uso
  const p = (await c.crm('/interno/perfil', { nome: 'Recepção', areas: { suporte: 'total' } })).corpo;
  assert.equal((await c.crm('/interno/perfil', { nome: 'recepção', areas: { suporte: 'ver' } })).status, 409);
  assert.equal((await c.crm('/interno/perfil', { nome: 'Nada', areas: {} })).status, 400);
  assert.equal((await c.crm('/interno/perfil', { id: 'completo', nome: 'Outro nome', areas: { suporte: 'ver' } })).status, 404, 'os prontos não mudam');
  assert.ok((await c.s.chamar('/api/equipe/perfis', null, u.h)).corpo.perfis.some((x) => x.id === p.id && x.nome === 'Recepção'));
  assert.equal((await c.crm('/interno/usuario/acesso', { usuarioId: eu.id, perfil: p.id })).status, 200);
  assert.equal((await c.s.chamar('/api/faturas', null, c.admin)).status, 403);
  await c.crm('/interno/perfil', { id: p.id, nome: 'Recepção', areas: { suporte: 'total', faturas: 'ver' } });
  assert.equal((await c.s.chamar('/api/faturas', null, c.admin)).status, 200, 'mudar o perfil vale para quem já o usa');
  assert.equal((await c.crm('/interno/perfil/apagar', { id: p.id })).status, 409);
  await c.crm('/interno/usuario/acesso', { usuarioId: eu.id, perfil: 'completo' });
  assert.equal((await c.crm('/interno/perfil/apagar', { id: p.id })).status, 200);
  assert.ok(c.s.db.prepare("SELECT COUNT(*) AS n FROM auditoria WHERE acao = 'usuario.acesso'").get().n >= 4);
  // de outra empresa, nem sabe que existe
  const outro = { Cookie: await c.s.entrar(502, 'lia@lima.test') };
  assert.equal((await c.s.chamar('/api/equipe/acesso', { id: u.id, perfil: 'consulta' }, outro)).status, 404);
});
