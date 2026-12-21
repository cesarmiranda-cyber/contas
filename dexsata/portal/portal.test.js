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
  const app = criarApp({ banco: ':memory:', bitrix: bx, tokenInterno: 'segredo', cookieSeguro: false });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  const chamar = async (caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(base + caminho, { method: corpo ? 'POST' : 'GET', headers: { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...cabecalhos }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, corpo: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const entrar = async (empresaId, email) => {
    const c = await chamar('/interno/parceira', { empresaId, nome: `Admin ${empresaId}`, email }, { Authorization: 'Bearer segredo', 'X-Vibe-Caller-Kind': 'external-api' });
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
});

test('B4: aberturas simultâneas carregam os dicionários uma vez só', async () => {
  const { bx, conta } = bancada();
  await Promise.all([bx.opcoes(), bx.opcoes(), bx.opcoes(), bx.casos(501)]);
  assert.equal(conta['crm.deal.userfield.list'], 1);
  assert.equal(conta['crm.status.list'], 4);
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
  const original = require('node:fs').readFileSync(require('node:path').join(__dirname, 'public', 'index.html'));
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
