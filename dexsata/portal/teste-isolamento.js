'use strict';
// Testes de vazamento: duas parceiras; em cada rota, a parceira B tenta alcançar dado da parceira A e precisa ser recusada.
// Rodar: node --test portal/teste-isolamento.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('./server');
const Bitrix = require('./bitrix');

// Bitrix24 de mentira, em memória, com a mesma interface do webhook.
function bitrixFalso() {
  const negocios = new Map(), contatos = new Map(); let seq = 100;
  const etapas = (cat, nomes) => nomes.map((n, i) => ({ STATUS_ID: `C${cat}:E${i}`, NAME: n, SEMANTICS: null }));
  const listas = { UF_CRM_DX_TESE: ['Revisão de veículos', 'Agronegócio'], UF_CRM_DX_PROCED: ['Financiamento veicular'], UF_CRM_DX_ORIGEM: ['Indicação'], UF_CRM_DX_ANURESP: ['Sem resposta'], UF_CRM_DX_FATTIPO: ['Pacote mensal'] };
  const metodos = {
    'crm.status.list': (p) => ({ result: p.filter.ENTITY_ID.endsWith(`_${Bitrix.FUNIL.indicacoes}`) ? etapas(Bitrix.FUNIL.indicacoes, ['Rascunho', 'Aguardando anuência do cliente']) : etapas(p.filter.ENTITY_ID.split('_').pop(), ['A vencer']) }),
    'crm.deal.userfield.list': () => ({ result: Object.entries(listas).map(([k, v]) => ({ FIELD_NAME: k, LIST: v.map((x, i) => ({ ID: `${k}-${i}`, VALUE: x })) })) }),
    'crm.company.get': (p) => ({ result: { ID: p.id, TITLE: `Parceira ${p.id}` } }),
    'crm.deal.list': (p) => ({ result: [...negocios.values()].filter((d) => d.CATEGORY_ID === p.filter.CATEGORY_ID && d.COMPANY_ID === p.filter.COMPANY_ID) }),
    'crm.deal.get': (p) => { const d = negocios.get(p.id); return d ? { result: d } : { error: 'NOT_FOUND' }; },
    'crm.deal.add': (p) => { const id = ++seq; negocios.set(id, { ID: id, DATE_CREATE: new Date().toISOString(), ...p.fields }); return { result: id }; },
    'crm.deal.update': (p) => { Object.assign(negocios.get(p.id), p.fields); return { result: true }; },
    'crm.contact.list': (p) => ({ result: [...contatos.values()].filter((c) => Object.entries(p.filter).every(([k, v]) => c[k] === v)) }),
    'crm.contact.add': (p) => { const id = ++seq; contatos.set(id, { ID: id, ...p.fields }); return { result: id }; },
    'crm.contact.get': (p) => ({ result: contatos.get(p.id) }),
  };
  const buscar = async (url, o) => { const m = url.split('/').pop(); const r = metodos[m](JSON.parse(o.body)); return { ok: !r.error, status: r.error ? 400 : 200, json: async () => r }; };
  return { bx: Bitrix.criar('https://falso/rest/1/x/', buscar), negocios, contatos };
}

test('isolamento entre parceiras', async (t) => {
  const falso = bitrixFalso();
  const { servidor, db } = criarApp({ banco: ':memory:', bitrix: falso.bx, tokenInterno: 'segredo-de-teste', cookieSeguro: false });
  await new Promise((ok) => servidor.listen(0, ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  t.after(() => { servidor.close(); db.close(); });

  const chamar = async (caminho, { corpo, cookie, interno, cabecalhos } = {}) => {
    const h = { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(interno ? { Authorization: 'Bearer segredo-de-teste', 'X-Vibe-Caller-Kind': 'external-api' } : {}), ...cabecalhos };
    const r = await fetch(base + caminho, { method: corpo ? 'POST' : 'GET', headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, corpo: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const preparar = async (empresaId, email) => {
    const c = await chamar('/interno/parceira', { corpo: { empresaId, nome: `Admin ${empresaId}`, email }, interno: true });
    assert.equal(c.status, 200);
    assert.equal((await chamar('/api/convite', { corpo: { token: c.corpo.convite, senha: 'SenhaForte123' } })).status, 200);
    const e = await chamar('/api/entrar', { corpo: { email, senha: 'SenhaForte123' } });
    assert.equal(e.status, 200);
    return e.cookie;
  };
  const A = await preparar(501, 'admin@a.test'), B = await preparar(502, 'admin@b.test');
  const nova = { nome: 'Maria da Silva', cpf: '529.982.247-25', telefone: '51999990000', tese: 'Agronegócio', resumo: 'Cliente com contrato de crédito rural a revisar.', urgente: false };

  const criada = await chamar('/api/indicacoes', { corpo: nova, cookie: A });
  assert.equal(criada.status, 200);
  const idA = criada.corpo.id;
  falso.negocios.set(900, { ID: 900, CATEGORY_ID: Bitrix.FUNIL.faturas, COMPANY_ID: 501, STAGE_ID: 'x', TITLE: 'Fatura A' });

  await t.test('sem sessão, toda rota da parceira é recusada', async () => {
    for (const c of ['/api/eu', '/api/indicacoes', `/api/indicacao?id=${idA}`, '/api/faturas', '/api/fatura?id=900', '/api/equipe', '/api/atividade', '/api/opcoes']) assert.equal((await chamar(c)).status, 401, c);
  });
  await t.test('a dona vê o que é dela', async () => {
    assert.equal((await chamar('/api/indicacoes', { cookie: A })).corpo.length, 1);
    assert.equal((await chamar(`/api/indicacao?id=${idA}`, { cookie: A })).corpo.cliente.cpf, '***.982.247-**');
    assert.equal((await chamar('/api/faturas', { cookie: A })).corpo.length, 1);
  });
  await t.test('B não lista nem abre indicação de A', async () => {
    assert.deepEqual((await chamar('/api/indicacoes', { cookie: B })).corpo, []);
    assert.equal((await chamar(`/api/indicacao?id=${idA}`, { cookie: B })).status, 404);
  });
  await t.test('B não envia indicação de A', async () => {
    assert.equal((await chamar('/api/indicacao/enviar', { corpo: { id: idA, aceites: ['cliente_ciente', 'documentos_verdadeiros', 'lgpd', 'honorarios'] }, cookie: B })).status, 404);
    assert.equal(falso.negocios.get(idA).STAGE_ID, `C${Bitrix.FUNIL.indicacoes}:E0`);
  });
  await t.test('B não lista nem abre fatura de A, e fatura não abre como indicação', async () => {
    assert.deepEqual((await chamar('/api/faturas', { cookie: B })).corpo, []);
    assert.equal((await chamar('/api/fatura?id=900', { cookie: B })).status, 404);
    assert.equal((await chamar('/api/indicacao?id=900', { cookie: A })).status, 404);
  });
  await t.test('empresa enviada pelo navegador é ignorada', async () => {
    const r = await chamar('/api/indicacoes', { corpo: { ...nova, cpf: '111.444.777-35', empresaId: 501, COMPANY_ID: 501 }, cookie: B });
    assert.equal(r.status, 200);
    assert.equal(falso.negocios.get(r.corpo.id).COMPANY_ID, 502);
    assert.equal((await chamar('/api/indicacoes?empresaId=501', { cookie: B })).corpo.length, 1);
  });
  await t.test('equipe: B não vê, bloqueia nem gera link para usuário de A', async () => {
    const u = await chamar('/api/equipe', { corpo: { nome: 'Usuário de A', email: 'u@a.test' }, cookie: A });
    assert.equal(u.status, 200);
    assert.ok(!(await chamar('/api/equipe', { cookie: B })).corpo.some((x) => x.email.endsWith('@a.test')));
    for (const acao of ['bloquear', 'reativar', 'novo-link']) assert.equal((await chamar('/api/equipe/situacao', { corpo: { id: u.corpo.id, acao }, cookie: B })).status, 404, acao);
    assert.equal((await chamar('/api/equipe', { corpo: { nome: 'Outro Nome', email: 'u@a.test' }, cookie: B })).status, 409);
  });
  await t.test('usuário comum não gerencia equipe nem vê atividade', async () => {
    const u = await chamar('/api/equipe', { corpo: { nome: 'Comum de B', email: 'c@b.test' }, cookie: B });
    await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'SenhaForte123' } });
    const c = (await chamar('/api/entrar', { corpo: { email: 'c@b.test', senha: 'SenhaForte123' } })).cookie;
    assert.equal((await chamar('/api/equipe', { cookie: c })).status, 403);
    assert.equal((await chamar('/api/atividade', { cookie: c })).status, 403);
  });
  await t.test('atividade de A não aparece para B', async () => {
    const l = (await chamar('/api/atividade', { cookie: B })).corpo;
    assert.ok(l.length > 0 && !l.some((x) => String(x.alvo || '').includes(`negocio:${idA}`)));
  });
  await t.test('rotas internas exigem o segredo e a origem certa', async () => {
    assert.equal((await chamar('/interno/auditoria', { corpo: {} })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cookie: A })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cabecalhos: { Authorization: 'Bearer segredo-de-teste' } })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, interno: true })).status, 200);
  });
  await t.test('convite não vale duas vezes e senha fraca é recusada', async () => {
    const u = await chamar('/api/equipe', { corpo: { nome: 'Convite Teste', email: 'x@a.test' }, cookie: A });
    assert.equal((await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'curta' } })).status, 400);
    assert.equal((await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'SenhaForte123' } })).status, 200);
    assert.equal((await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'SenhaForte456' } })).status, 400);
  });
  await t.test('cinco senhas erradas bloqueiam o login', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await chamar('/api/entrar', { corpo: { email: 'x@a.test', senha: 'errada' } })).status, 401);
    assert.equal((await chamar('/api/entrar', { corpo: { email: 'x@a.test', senha: 'SenhaForte123' } })).status, 429);
  });
  await t.test('parceira suspensa perde o acesso na hora', async () => {
    assert.equal((await chamar('/interno/situacao', { corpo: { empresaId: 502, situacao: 'suspensa' }, interno: true })).status, 200);
    assert.equal((await chamar('/api/indicacoes', { cookie: B })).status, 401);
    assert.equal((await chamar('/api/entrar', { corpo: { email: 'admin@b.test', senha: 'SenhaForte123' } })).status, 403);
    assert.equal((await chamar('/api/indicacoes', { cookie: A })).status, 200);
  });
});
