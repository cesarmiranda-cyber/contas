'use strict';
// Cada empresa cobra pela própria conta do Asaas: emissão, contratos, assinaturas, links e importação.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { world, userfields, TIPO_ID, today, in10, R } = require('../testkit/world');
const { createAsaasRouter } = require('../lib/asaasRouter');
const { createEmpresas } = require('../lib/empresas');
const { createFinStore } = require('../lib/finStore');
const { createSecrets } = require('../lib/secrets');

function conta(nome) {   // uma conta Asaas isolada: só conhece o que foi criado nela
  let n = 0; const pays = {}, subs = {}, links = {}, feitos = [];
  const acha = (t, id) => { if (!t[id]) throw Object.assign(new Error('não encontrado'), { status: 404 }); return t[id]; };
  const pay = b => { const id = `pay_${nome}_${++n}`; return (pays[id] = { id, status: 'PENDING', invoiceUrl: `https://asaas/${id}`, customer: 'cus_' + nome, ...b }); };
  return { nome, pays, subs, links, feitos, pay, fora: false, enabled: true, configure() {},
    async listPayments({ externalReference: x }) { return { data: Object.values(pays).filter(p => p.externalReference === x) }; },
    async listSubscriptions() { return { data: [] }; },
    async findOrCreateCustomer() { return { id: 'cus_' + nome }; }, async getCustomer(id) { if (id !== 'cus_' + nome) acha({}, id); return { id, name: 'Cliente ' + nome, cpfCnpj: '11222333000181' }; },
    async createPayment(b) { return pay(b); }, async getPayment(id) { return acha(pays, id); },
    async activePayments() { if (this.fora) throw Object.assign(new Error('chave inválida'), { status: 401 }); return Object.values(pays).filter(p => p.status === 'PENDING'); },
    async reversedPayments() { return []; }, async allPayments() { return Object.values(pays); },
    async identificationField(id) { acha(pays, id); return {}; }, async pixQrCode(id) { acha(pays, id); return {}; },
    async refund(id) { acha(pays, id).status = 'REFUNDED'; feitos.push('refund ' + id); }, async cancelPayment(id) { acha(pays, id).status = 'DELETED'; },
    async createSubscription(b) { const s = { id: `sub_${nome}_${++n}`, status: 'ACTIVE', ...b }; subs[s.id] = s; pay({ subscription: s.id, value: b.value, dueDate: b.nextDueDate, billingType: b.billingType }); return s; },
    async subscriptionPayments(id) { return { data: Object.values(pays).filter(p => p.subscription === id) }; },
    async allSubscriptions() { if (this.fora) throw Object.assign(new Error('chave inválida'), { status: 401 }); return Object.values(subs); },
    async updateSubscription(id, b) { return Object.assign(acha(subs, id), b); }, async cancelSubscription(id) { acha(subs, id); feitos.push('cancela ' + id); delete subs[id]; },
    async createPaymentLink(b) { const id = `lnk_${nome}_${++n}`; return (links[id] = { id, url: 'https://asaas/l/' + id, ...b }); }, async deletePaymentLink(id) { acha(links, id); delete links[id]; } };
}
function monta(deals = [], chaves = ['alfa', 'beta']) {
  const base = conta('base'), contas = { alfa: conta('alfa'), beta: conta('beta') }, comChave = new Set(chaves); let empresas;
  const w = world(deals, ({ bitrix }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ma-')), fin = createFinStore(dir), orig = bitrix.call.bind(bitrix);
    fin.empresas.add([['alfa', 'Alfa Ltda'], ['beta', 'Beta SA'], ['gama', 'Gama ME']].map(([id, nome]) => ({ id, nome, cnpj: '', ativa: true, bitrixCompanyId: '' })));
    bitrix.call = async (m, p) => (m === 'crm.deal.userfield.list' ? { result: [...userfields(), { ID: '9', FIELD_NAME: 'UF_CRM_CR_EMPRESA', USER_TYPE_ID: 'enumeration', LIST: [{ ID: '11', VALUE: 'Alfa Ltda' }, { ID: '12', VALUE: 'Beta SA' }, { ID: '13', VALUE: 'Gama ME' }] }] } : orig(m, p));
    empresas = createEmpresas({ fin, secrets: createSecrets(dir), bitrix, createAsaas: () => conta('x') });
    empresas.comChave = () => [...comChave];
    return { empresas, asaas: createAsaasRouter({ base, clientFor: id => (comChave.has(id) ? contas[id] : null), idsComChave: () => [...comChave] }) };
  });
  const n = c => Object.keys(c.pays).length;
  return { ...w, base, ...contas, comChave, n };
}
const nova = (x = {}) => ({ tipo: 'avulsa', companyId: '5', titulo: 'Consultoria', valor: 600, venc: in10, forma: 'BOLETO', ...x });

test('avulsa, parcelada, assinatura e link saem pela conta da empresa escolhida e o card guarda a empresa', async () => {
  const w = monta();
  const r = await w.svc.cobrar.nova(nova({ empresaId: 'alfa' })); assert.equal(r.empresa, 'Alfa Ltda'); assert.equal(r.contaPropria, true);
  assert.equal(w.n(w.alfa), 1); assert.equal(w.n(w.base) + w.n(w.beta), 0); assert.equal(w.deals[0].UF_CRM_CR_EMPRESA, '11');
  await w.svc.cobrar.nova(nova({ tipo: 'assinatura', ciclo: 'MENSAL', empresaId: 'beta', titulo: 'Mensal' }));
  assert.equal(Object.keys(w.beta.subs).length, 1); assert.ok(w.deals.filter(d => /Mensal/.test(d.TITLE)).length === 2 && w.deals.filter(d => /Mensal/.test(d.TITLE)).every(d => d.UF_CRM_CR_EMPRESA === '12'));
  await w.svc.cobrar.nova({ tipo: 'link', nome: 'Curso', empresaId: 'beta' }); assert.equal(Object.keys(w.beta.links).length, 1); assert.equal(Object.keys(w.base.links).length, 0);
  const g = await w.svc.cobrar.nova(nova({ empresaId: 'gama' })); assert.equal(g.contaPropria, false); assert.equal(w.n(w.base), 1);          // sem chave própria: conta principal
});

test('sem escolher a empresa (ou com uma que não existe) nada é emitido', async () => {
  const w = monta();
  for (const x of [nova(), { tipo: 'link', nome: 'X' }]) await assert.rejects(w.svc.cobrar.nova(x), /Escolha a empresa/);
  for (const x of [nova({ empresaId: 'zzz' }), { tipo: 'link', nome: 'X', empresaId: 'zzz' }]) await assert.rejects(w.svc.cobrar.nova(x), /não encontrada/);
  assert.equal(w.n(w.base) + w.n(w.alfa) + w.n(w.beta), 0); assert.equal(w.deals.length, 0); assert.equal(Object.keys(w.base.links).length, 0);
});

test('contrato: as parcelas herdam a empresa e são emitidas na conta dela', async () => {
  const w = monta([{ ID: '10', TITLE: 'Contrato', STAGE_ID: R.STAGES.gerar, OPPORTUNITY: '900', COMPANY_ID: '5', CONTACT_ID: '0', UF_CRM_CR_VENC: in10, UF_CRM_CR_TIPO: TIPO_ID('PARCELADO'), UF_CRM_CR_QTD: '3', UF_CRM_CR_EMPRESA: '11', UF_CRM_CR_DOC: '11222333000181' }]);
  w.store.setConfig({ autoCreate: true }); const r = await w.svc.sync(); assert.deepEqual(r.errors, []);
  const f = w.deals.filter(d => d.UF_CRM_CR_ORIGEM == 10); assert.equal(f.length, 3); assert.ok(f.every(d => d.UF_CRM_CR_EMPRESA === '11')); assert.equal(w.n(w.alfa), 3); assert.equal(w.n(w.base), 0);
});

test('empresa que ganha chave depois: a cobrança antiga continua na conta principal e segue funcionando', async () => {
  const w = monta([], ['beta']); await w.svc.cobrar.nova(nova({ empresaId: 'alfa' })); assert.equal(w.n(w.base), 1);
  w.comChave.add('alfa'); const [p] = Object.values(w.base.pays); p.status = 'RECEIVED'; p.paymentDate = today;
  const r = await w.svc.sync(); assert.deepEqual(r.errors, []); assert.equal(w.deals[0].STAGE_ID, R.STAGES.paid);
  await w.svc.estornar(await w.svc.byId(w.deals[0].ID), {}); assert.deepEqual(w.base.feitos, ['refund ' + p.id]);
  await w.svc.cobrar.nova(nova({ empresaId: 'alfa' })); assert.equal(w.n(w.alfa), 1);                                                         // as novas já saem pela própria
});

test('assinaturas: lista todas as contas, altera e cancela na conta certa; conta fora do ar vira aviso', async () => {
  const w = monta(); for (const e of ['alfa', 'gama']) await w.svc.cobrar.nova(nova({ tipo: 'assinatura', ciclo: 'MENSAL', empresaId: e }));
  const { itens, avisos } = await w.svc.cobrar.assinaturas(); assert.deepEqual(avisos, []); assert.deepEqual(itens.map(s => s.empresa).sort(), ['Alfa Ltda', 'Gama ME']);
  const s = itens.find(x => x.empresa === 'Alfa Ltda'); await w.svc.cobrar.editarAssinatura(s.id, { valor: 700 }); assert.equal(w.alfa.subs[s.id].value, 700);
  await w.svc.cobrar.cancelarAssinatura(s.id); assert.deepEqual(w.alfa.feitos, ['cancela ' + s.id]);
  w.beta.fora = true; const l = await w.svc.cobrar.assinaturas(); assert.equal(l.itens.length, 1); assert.match(l.avisos[0], /Beta SA/);
  const q = await w.svc.sync(); assert.deepEqual(q.errors, []);                                                                              // uma chave ruim não para a sincronização das outras
});

test('link: remove na conta em que foi criado e não finge remover quando a chave saiu', async () => {
  const w = monta(); const a = await w.svc.cobrar.nova({ tipo: 'link', nome: 'A', empresaId: 'alfa' }), b = await w.svc.cobrar.nova({ tipo: 'link', nome: 'B', empresaId: 'alfa' });
  await w.svc.cobrar.removerLink(a.id); assert.equal(w.alfa.links[a.id], undefined);
  w.comChave.delete('alfa'); await assert.rejects(w.svc.cobrar.removerLink(b.id), /sem chave/); assert.equal(w.store.links.length, 1);
});

test('importar: a pedido traz todas as contas já com a empresa; no automático, só o que é de contrato conhecido', async () => {
  const w = monta(); w.alfa.pay({ value: 50, dueDate: in10, billingType: 'PIX', description: 'Direto na Alfa' }); w.base.pay({ value: 70, dueDate: in10, billingType: 'PIX', description: 'Direto na principal' });
  assert.equal((await w.svc.importar({ dias: 30, dryRun: true })).novos, 2); assert.equal(w.deals.length, 0);
  assert.equal((await w.svc.contracts.importFromAsaas({ auto: true })).novos, 1); assert.match(w.deals[0].TITLE, /principal/);
  assert.equal((await w.svc.importar({ dias: 30 })).novos, 1); assert.equal(w.deals.find(d => /Alfa/.test(d.TITLE)).UF_CRM_CR_EMPRESA, '11');
  assert.equal((await w.svc.importar({ dias: 30 })).novos, 0);
});
