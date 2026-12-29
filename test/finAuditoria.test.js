'use strict';
// Regressões da auditoria do Financeiro: cada teste reproduz um erro encontrado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const F = require('../lib/fin'), C = require('../lib/finCad'), X = require('../lib/finExtra'), R = require('../lib/rules');
const { createFinStore } = require('../lib/finStore');
const { createSecrets } = require('../lib/secrets');
const { createEmpresas } = require('../lib/empresas');
const { createFinApi } = require('../lib/finApi');
const { createAsaas } = require('../lib/asaas');
const { createService } = require('../lib/service');
const { createStore } = require('../lib/store');
const D = R.todayBR(), MES = `${D.slice(0, 7)}-01`, ANO = `${D.slice(0, 4)}-01-01`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fa-'));

function api({ asaas = {}, deals = [], dir = tmp() } = {}) {
  const fin = createFinStore(dir), secrets = createSecrets(dir);
  const bitrix = { enabled: deals.length > 0, base: 'https://p.bitrix24.com.br/x', call: async () => ({ result: [] }), listAll: async () => [] };
  const empresas = createEmpresas({ fin, secrets, bitrix, createAsaas: () => ({ configure() {}, enabled: false }) });
  const a = createFinApi({ fin, empresas, svc: { dealsCached: async () => deals }, bitrix, asaas: { as: (_, f) => f(), enabled: true, ...asaas }, store: { log() {} }, dataDir: dir });
  const call = async (m, p, b, q = '') => (await a.handle(m, `/api/fin${p}`, new URL('http://x/?' + q), async () => b || {}))?.json;
  return { call, fin, dir };
}
const setup = async (o) => {
  const x = api(o); const emp = await x.call('POST', '/empresas', { nome: 'Alfa Ltda' });
  const conta = await x.call('POST', '/cad/contas', { empresaId: emp.id, nome: 'Itaú', saldoInicial: 1000, dataSaldo: ANO, padrao: true });
  const saldo = async () => (await x.call('GET', '/contas/saldos')).find(c => c.id === conta.id).saldo;
  return { ...x, emp, conta, saldo };
};
const erro = (status, m = 'falha') => Object.assign(new Error(m), { status });

test('Asaas: a mesma conta não é paga duas vezes (reenvio, clique duplo, queda de conexão)', async () => {
  let n = 0, modo = 'ok'; const asaas = { async transfer() { n++; await new Promise(r => setTimeout(r, 15)); if (modo === 'cai') throw erro(502); if (modo === 'recusa') throw erro(400, 'chave inválida'); return { id: 'tr_' + n, status: 'PENDING' }; } };
  const { call, emp, fin } = await setup({ asaas });
  const nova = async () => (await call('POST', '/pagar', { empresaId: emp.id, descricao: 'Conta', valor: 100, venc: D, forma: 'PIX' }))[0];
  const paga = (c, x = {}) => call('POST', `/pagar/${c.id}/asaas`, { confirmar: true, chavePix: 'a@b.com', ...x });
  const a = await nova(), r = await Promise.allSettled([paga(a), paga(a)]);
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1); assert.equal(n, 1);
  await assert.rejects(paga(a), /já foi enviada/); assert.equal(n, 1);
  await assert.rejects(call('POST', `/pagar/${a.id}/cancelar`, {}), /não cancela lá/);
  const b = await nova(); modo = 'cai'; await assert.rejects(paga(b), /confira no Asaas/); assert.ok(fin.pagar.get(b.id).asaasIncerto);
  modo = 'ok'; await assert.rejects(paga(b), /sem resposta/); assert.equal(n, 2);
  await paga(b, { reenviar: true }); assert.equal(n, 3); assert.equal(fin.pagar.get(b.id).asaasIncerto, undefined);
  const c = await nova(); modo = 'recusa'; await assert.rejects(paga(c), /chave inválida/); assert.equal(fin.pagar.get(c.id).asaasIncerto, undefined);   // recusa clara pode tentar de novo
  modo = 'ok'; await paga(c); assert.ok(fin.pagar.get(c.id).asaasPagamento);
});

test('Asaas: POST não se repete sozinho em erro 5xx; GET sim', async () => {
  const antes = global.fetch; const pedidos = [];
  global.fetch = async (u, o = {}) => { pedidos.push(o.method || 'GET'); const get = (o.method || 'GET') === 'GET'; return new Response(JSON.stringify(get && pedidos.length > 1 ? { data: [] } : { errors: [{ description: 'x' }] }), { status: get && pedidos.length > 1 ? 200 : 500, headers: { 'content-type': 'application/json' } }); };
  try {
    const a = createAsaas({ apiKey: '$aact_hmlg_x', env: 'sandbox', retryMs: 1 });
    await assert.rejects(a.transfer({ value: 1 })); assert.deepEqual(pedidos, ['POST']);
    pedidos.length = 0; await a.listPayments({}); assert.ok(pedidos.length === 2);
  } finally { global.fetch = antes; }
});

test('baixa: juros, desconto total e taxa do cartão chegam certos ao saldo, ao fluxo e ao DRE', async () => {
  const { call, emp, conta, saldo } = await setup();
  const forma = await call('POST', '/cad/formas', { nome: 'Cartão X', tipo: 'CREDIT_CARD', taxaPct: 3.5, prazoDias: 0 });
  const [r] = await call('POST', '/receber', { empresaId: emp.id, descricao: 'Venda', cliente: 'ACME', valor: 1000, venc: D, formaId: forma.id });
  assert.equal(r.taxa, 35);
  await call('POST', `/receber/${r.id}/baixar`, { data: D, valor: 1000, juros: 10, contaId: conta.id, forma: r.forma });
  assert.equal(await saldo(), 1975);                                            // 1000 + 1010 − 35
  const cx = await call('GET', '/caixa', null, 'atras=0&frente=1'); assert.equal(cx.linhas[0].entradaReal, 975); assert.equal(cx.linhas[0].saldo, 1975);
  const dre = C.dre({ pagar: [], receber: await call('GET', '/receber'), de: MES, ate: D, regime: 'caixa' });
  assert.equal(dre.despesas.find(d => d.categoria === 'Taxas de recebimento').valor, 35); assert.equal(dre.resultado, 975);
  assert.equal(F.pagoDe({ valor: 50, valorPago: 0, desconto: 50 }), 0); assert.equal(F.pagoDe({ valor: 50 }), 50);
});

test('desfazer baixa: volta ao que era, inclusive a parcial; a conciliada só na Conciliação', async () => {
  const { call, emp, conta, saldo, fin } = await setup();
  const [c] = await call('POST', '/pagar', { empresaId: emp.id, descricao: 'Aluguel', valor: 300, venc: D });
  await call('POST', `/pagar/${c.id}/baixar`, { data: D, valor: 100, contaId: conta.id }); assert.equal(await saldo(), 900); assert.equal(fin.pagar.all().length, 2);
  const u = await call('POST', `/pagar/${c.id}/desfazer-baixa`, {}); assert.equal(u.juntou, true);
  assert.equal(await saldo(), 1000); assert.equal(fin.pagar.all().length, 1); assert.equal(fin.pagar.get(c.id).valor, 300); assert.equal(fin.pagar.get(c.id).status, 'aberta');
  await assert.rejects(call('POST', `/pagar/${c.id}/desfazer-baixa`, {}), /não está baixado/);
  await call('POST', `/pagar/${c.id}/baixar`, { data: D, valor: 300, contaId: conta.id });
  fin.extratos.add({ id: 'ex_1', contaId: conta.id, data: D, valor: -300, descricao: 'x', status: 'conciliado', ref: { tipo: 'pagar', id: c.id } });
  await assert.rejects(call('POST', `/pagar/${c.id}/desfazer-baixa`, {}), /conciliação/);
});

test('extrato por período: abre e fecha com o saldo do período', () => {
  const conta = { id: 'c', saldoInicial: 100, dataSaldo: '2026-01-01' };
  const pagar = ['2026-02-10', '2026-03-10', '2026-04-10'].map((d, i) => ({ id: 'cp_' + i, contaId: 'c', status: 'paga', pagoEm: d, valor: 10, valorPago: 10 }));
  const e = C.extrato(conta, { pagar, receber: [], transferencias: [] }, { de: '2026-03-01', ate: '2026-03-31' });
  assert.equal(e.saldoInicial, 90); assert.equal(e.saldoFinal, 80); assert.equal(e.linhas.length, 1);
});

test('extrato: linhas iguais no mesmo dia são dois lançamentos; reimportar não duplica', () => {
  const l = { data: D, valor: -10, descricao: 'TARIFA', fitid: '' };
  const n1 = X.novasLinhas({ linhas: [l, { ...l }] }, 'c', []); assert.equal(n1.novas.length, 2);
  assert.equal(X.novasLinhas({ linhas: [l, { ...l }] }, 'c', n1.novas).novas.length, 0);
  assert.equal(X.novasLinhas({ linhas: [l, { ...l }, { ...l }] }, 'c', n1.novas).novas.length, 1);
  assert.equal(X.novasLinhas({ linhas: [{ ...l, fitid: 'A' }, { ...l, fitid: 'A', valor: -99 }] }, 'c', []).novas.length, 2);   // banco que repete o código
});

test('renomear categoria, centro e fornecedor leva os lançamentos junto', async () => {
  const { call, emp, fin } = await setup();
  const [c] = await call('POST', '/pagar', { empresaId: emp.id, descricao: 'Folder', fornecedor: 'Gráfica A', valor: 10, venc: D, categoria: 'Marketing' });
  const f = fin.fornecedores.all().find(x => x.nome === 'Gráfica A'), cat = fin.categorias.all().find(x => x.nome === 'Marketing' && x.tipo === 'despesa'); assert.ok(cat);
  await call('PUT', `/cad/fornecedores/${f.id}`, { nome: 'Gráfica B' }); await call('PUT', `/cad/categorias/${cat.id}`, { nome: 'Divulgação' });
  assert.equal(fin.pagar.get(c.id).fornecedor, 'Gráfica B'); assert.equal(fin.pagar.get(c.id).categoria, 'Divulgação');
  await call('PUT', `/pagar/${c.id}`, { valor: 12 }); assert.equal(fin.fornecedores.all().filter(x => /Gráfica/.test(x.nome)).length, 1);
});

test('fluxo de caixa: contas fixas e folha aparecem nos meses que ainda não foram lançados, sem gravar nada', async () => {
  const { call, emp, fin } = await setup();
  await call('POST', '/recorrencias', { tipo: 'pagar', empresaId: emp.id, inicio: R.addMonths(MES, 1), modelo: { descricao: 'Internet', valor: 100 } });
  const antes = fin.pagar.all().length, cx = await call('GET', '/caixa', null, `empresa=${emp.id}&atras=0&frente=6`);
  assert.deepEqual(cx.linhas.slice(1).map(l => l.saidaPrev), [100, 100, 100, 100, 100, 100]); assert.equal(fin.pagar.all().length, antes);
});

test('recorrência reativada não cobra os meses em que ficou pausada', async () => {
  const { call, emp, fin } = await setup();
  const r = { id: 'rec_x', tipo: 'pagar', empresaId: emp.id, inicio: R.addMonths(MES, -5), fim: '', util: false, ativa: false, modelo: { descricao: 'Plano', valor: 50 } }; fin.recorrencias.add(r);
  await call('PUT', '/recorrencias/rec_x', { ativa: true });
  assert.ok(fin.pagar.all().length > 0); assert.ok(fin.pagar.all().every(c => c.venc >= MES));
});

test('contrato renovado volta a avisar o vencimento', () => {
  const m = F.avisosValidos(365, [60, 30, 7, -1]); assert.deepEqual(m, []); assert.equal(F.avisoDevido(60, [60, 30, 7], m), 60); assert.equal(F.avisoDevido(29, [60, 30, 7], [60, 30]), null); assert.equal(F.avisoDevido(-2, [60, 30, 7], [60, 30, 7]), -1);
});

test('arquivo do financeiro ilegível: guarda uma cópia antes de seguir', () => {
  const dir = tmp(); createFinStore(dir).save(); const f = fs.readdirSync(dir).find(x => /fin/.test(x)); fs.writeFileSync(path.join(dir, f), '{"pagar":[{"id":');
  const err = console.error; console.error = () => {}; try { createFinStore(dir).save(); } finally { console.error = err; }
  const copia = fs.readdirSync(dir).find(x => /ilegivel/.test(x)); assert.ok(copia); assert.equal(fs.readFileSync(path.join(dir, copia), 'utf8'), '{"pagar":[{"id":');
});

test('conta Asaas: recebido em dinheiro e cartão ainda não creditado não entram no saldo', async () => {
  const deals = [{ id: 9, titulo: 'x', stageId: R.STAGES.open, valor: 1, venc: D, empresa: '' }]; const { call, emp } = await setup({ deals });
  const cx = await call('POST', '/cad/contas', { empresaId: emp.id, nome: 'Conta Asaas', tipo: 'asaas', saldoInicial: 0, dataSaldo: ANO });
  ['RECEIVED', 'RECEIVED_IN_CASH', 'CONFIRMED'].forEach((s, i) => deals.push({ id: i + 1, titulo: s, stageId: R.STAGES.paid, valor: 100, venc: D, pagoEm: D, cliente: 'A', empresa: emp.id, statusAsaas: s, asaasId: 'p' + i }));
  assert.equal((await call('GET', '/contas/saldos')).find(c => c.id === cx.id).saldo, 100);
});

test('estorno feito direto no Asaas tira o card de Pago', async () => {
  const deals = [{ ID: '10', TITLE: 'Parcela', STAGE_ID: R.STAGES.paid, OPPORTUNITY: '500', COMPANY_ID: '5', CONTACT_ID: '0', UF_CRM_CR_VENC: D + 'T03:00:00+03:00', UF_CRM_CR_ASAAS_ID: 'pay_1', UF_CRM_CR_STATUS: 'RECEIVED' }];
  const pay = { id: 'pay_1', status: 'REFUNDED', value: 500, dueDate: D };
  const bitrix = { async call(m, p) { if (m === 'crm.status.list') return { result: [{ STATUS_ID: 'GERAR' }, { STATUS_ID: 'CONTRATADO' }] }; if (m === 'crm.deal.update') Object.assign(deals[0], p.fields); return { result: m.endsWith('.list') ? [] : m.endsWith('.get') ? {} : true }; }, async listAll() { return deals; } };
  const asaas = { enabled: true, getPayment: async () => pay, activePayments: async () => [], reversedPayments: async () => [pay], listPayments: async () => ({ data: [] }), findOrCreateCustomer: async () => ({ id: 'c' }) };
  const store = createStore(tmp()); store.setConfig({ autoCreate: false });
  const r = await createService({ bitrix, asaas, store }).sync(); assert.deepEqual(r.errors, []); assert.notEqual(deals[0].STAGE_ID, R.STAGES.paid);
});
