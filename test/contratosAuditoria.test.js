'use strict';
// Auditoria de Contratos: cada teste cobre um erro encontrado na revisão.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const R = require('../lib/rules');
const F = require('../lib/fin');
const { createFinStore } = require('../lib/finStore');
const { createSecrets } = require('../lib/secrets');
const { createEmpresas } = require('../lib/empresas');
const { createFinApi } = require('../lib/finApi');
const { createCarteiraApi } = require('../lib/carteiraApi');
const { createBxEmpresas } = require('../lib/bxEmpresas');
const { createBxFunil } = require('../lib/bxFunil');
const { createAutentique } = require('../lib/autentique');
const { createBitrix } = require('../lib/bitrix');
const { createContracts } = require('../lib/contracts');

const hoje = R.todayBR(), em = n => new Date(Date.parse(hoje + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), br = d => d.split('-').reverse().join('/');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cta-'));
const VIG = { UF_CRM_FIM: { type: 'date', formLabel: 'Data de término da vigência' }, UF_CRM_INI: { type: 'date', formLabel: 'Data de início da vigência' }, UF_CRM_MENSAL: { type: 'money', formLabel: 'Valor mensal (R$)' }, UF_CRM_SN: { type: 'boolean', formLabel: 'Renova sozinho' } };
const ct = (o = {}) => ({ ID: '9', TITLE: 'Contrato ACME', STAGE_ID: 'C15:NEW', OPPORTUNITY: '1200', CLOSEDATE: em(5), BEGINDATE: em(-2), ASSIGNED_BY_ID: '9', COMPANY_ID: '5', CONTACT_ID: '0', UF_CRM_CR_EMPRESA: '11', ...o });

function montar({ contratos = [ct()], campos = {}, etapas, cards = [], chave = false, autoCreate = true, usuarios } = {}) {
  const dir = tmp(), fin = createFinStore(dir), secrets = createSecrets(dir), calls = [], notify = [], emitidas = [], st = { cards, falha: '' };
  const bitrix = { enabled: true, base: 'https://p.bitrix24.com.br/rest/1/x',
    async call(m, p) {
      calls.push([m, p]);
      if (m === 'crm.deal.userfield.list') return { result: [{ ID: '1', FIELD_NAME: 'UF_CRM_CR_EMPRESA', USER_TYPE_ID: 'enumeration', LIST: [{ ID: '11', VALUE: 'Alfa Ltda' }, { ID: '12', VALUE: 'Beta SA' }] }] };
      if (m === 'crm.deal.fields') return { result: campos };
      if (m === 'crm.status.list') return { result: etapas || [{ STATUS_ID: 'C15:NEW', NAME: 'Ativo' }] };
      if (m === 'crm.company.list') return { result: [{ ID: '5', TITLE: 'ACME Ltda' }] };
      if (m === 'crm.company.get') return { result: { TITLE: 'ACME Ltda', UF_CRM_CNPJ: '11.222.333/0001-81' } };
      if (m === 'crm.contact.get') return { result: { NAME: 'João', LAST_NAME: 'Silva' } };
      if (m === 'crm.requisite.list') return { result: p.filter.ENTITY_TYPE_ID === 3 ? [{ RQ_CPF: '529.982.247-25' }] : [] };
      if (m === 'user.get') return { result: (usuarios || [{ ID: '9', NAME: 'Marina' }]).filter(u => p.filter.ID.includes(u.ID)).slice(0, 50) };
      if (m === 'im.notify.personal.add') { notify.push(p); await new Promise(r => setTimeout(r, 5)); return { result: 1 }; }
      return { result: true };
    },
    async listAll(m) { if (st.falha) throw new Error(st.falha); return m === 'crm.deal.list' ? contratos : []; } };
  const asaasCli = { configure() {}, enabled: true };
  const empresas = createEmpresas({ fin, secrets, bitrix, createAsaas: () => asaasCli });
  let uid = 100; const gerados = [], syncs = [];
  const svc = { dealsCached: async () => st.cards, byId: async id => st.cards.find(d => String(d.id) === String(id)), sync: async () => { syncs.push(1); }, createCharge: async d => { emitidas.push(d.id); return d; },
    async gerar(p) { const sc = R.buildSchedule({ total: p.total, parcelas: p.parcelas, primeiroVenc: p.primeiroVenc, tipo: p.tipo }), ids = sc.map(() => String(uid++)); gerados.push(p); sc.forEach((s, i) => st.cards.push({ id: +ids[i], titulo: `P${i + 1}`, stageId: R.STAGES.open, valor: s.value, venc: s.due, companyId: p.companyId || '0', contactId: p.contactId || '0', origem: String(p.origem), empresa: '' })); return { ids, schedule: sc }; } };
  const a = createFinApi({ fin, empresas, svc, bitrix, asaas: { as: (_, f) => f(), enabled: true }, store: { log() {}, config: { autoCreate } } });
  const call = async (method, p, body, q = '') => (await a.handle(method, `/api/fin${p}`, new URL('http://x/?' + q), async () => body || {}))?.json;
  fin.empresas.add({ id: 'e1', nome: 'Alfa Ltda', cnpj: '', ativa: true, bitrixCompanyId: '' });
  if (chave) secrets.set({ 'asaas:e1': { apiKey: '$aact_hmlg_x', env: 'sandbox' } });
  return { a, call, calls, notify, fin, st, gerados, syncs, emitidas, contratos };
}

test('vencimento sai do campo de vigência; vazio é "sem vencimento", nunca a data de fechamento que o Bitrix põe sozinho', async () => {
  const x = montar({ campos: VIG, contratos: [ct({ UF_CRM_FIM: em(200) + 'T03:00:00+03:00', UF_CRM_INI: em(-165) }), ct({ ID: '10', UF_CRM_FIM: '' })] });
  const l = await x.call('GET', '/contratos'), a = l.find(c => c.id === 9), b = l.find(c => c.id === 10);
  assert.equal(a.venc, em(200)); assert.equal(a.inicio, em(-165)); assert.equal(a.status, 'vigente');
  assert.equal(b.venc, ''); assert.equal(b.status, 'sem_data'); assert.ok(b.faltas.includes('vencimento'));
  assert.equal((await x.call('POST', '/contratos/avisar', { simular: true })).enviados.length, 0);
  assert.equal((await x.call('GET', '/contratos/campos')).padrao, 'Data de término da vigência');
  await x.call('PUT', '/contratos/9', { inicio: em(-100), venc: em(300) });
  const f = x.calls.find(c => c[0] === 'crm.deal.update')[1].fields; assert.deepEqual(f, { UF_CRM_INI: em(-100), UF_CRM_FIM: em(300) });   // grava no mesmo campo que lê
});

test('contrato só com valor mensal: calcula o total pela vigência e não aparece como "sem valor"', async () => {
  const x = montar({ campos: VIG, contratos: [ct({ OPPORTUNITY: '0', UF_CRM_MENSAL: '900|BRL', UF_CRM_INI: '2026-01-01', UF_CRM_FIM: '2026-12-31' })] });
  const [c] = await x.call('GET', '/contratos'); assert.equal(c.meses, 12); assert.equal(c.valor, 10800); assert.equal(c.valorCalculado, true); assert.ok(!c.faltas.includes('valor'));
});

test('contrato perdido, cancelado ou encerrado não conta como ativo nem gera aviso (como o Bitrix devolve a etapa)', async () => {
  const etapas = [{ STATUS_ID: 'C15:NEW', NAME: 'Ativo', SEMANTICS: '', EXTRA: { SEMANTICS: 'process' } }, { STATUS_ID: 'C15:LOSE', NAME: 'Não fechou', SEMANTICS: 'F', EXTRA: { SEMANTICS: 'failure' } }, { STATUS_ID: 'C15:APO', NAME: 'Análise da perda', EXTRA: { SEMANTICS: 'apology' } }, { STATUS_ID: 'C15:ENC', NAME: 'Encerrado / Rescindido' }];
  const x = montar({ etapas, contratos: [ct(), ct({ ID: '10', STAGE_ID: 'C15:LOSE' }), ct({ ID: '11', STAGE_ID: 'C15:APO' }), ct({ ID: '12', STAGE_ID: 'C15:ENC' })] });
  assert.deepEqual((await x.call('GET', '/contratos')).map(c => c.id), [9]);
});

test('aviso: data no formato brasileiro, dois disparos juntos não duplicam e sem responsável não conta como enviado', async () => {
  const x = montar({ contratos: [ct(), ct({ ID: '10', TITLE: 'Sem dono', ASSIGNED_BY_ID: '' })] });
  const rs = await Promise.all([x.a.avisarContratos(), x.a.avisarContratos()]);
  assert.equal(x.notify.length, 1); assert.match(x.notify[0].MESSAGE, new RegExp(br(em(5)))); assert.match(rs[0].erros[0], /Sem dono.*sem responsável/);
  assert.deepEqual(x.fin.avisos('10'), []);
  assert.equal(x.a.avisaContrato('9', em(5), '9'), true); assert.equal(x.a.avisaContrato('9', em(5), '8'), false); assert.equal(x.a.avisaContrato('9', em(6), '9'), false);
});

test('gerar cobranças: exige a empresa quando alguma tem conta Asaas própria e recusa vencimento passado na emissão', async () => {
  const x = montar({ chave: true, contratos: [ct({ UF_CRM_CR_EMPRESA: '' })] }), b = { valor: 300, parcelas: 3, primeiroVenc: em(3), emitirAsaas: true };
  assert.equal((await x.call('GET', '/contratos/9')).faltaEmpresa, true); await assert.rejects(x.call('POST', '/contratos/9/gerar-cobrancas', b), /empresa do financeiro/); assert.equal(x.gerados.length, 0);
  const y = montar({ chave: true }); await assert.rejects(y.call('POST', '/contratos/9/gerar-cobrancas', { ...b, primeiroVenc: em(-1) }), /passado/); await assert.rejects(y.call('POST', '/contratos/9/gerar-cobrancas', { ...b, valor: 0.02 }), /zerado/);
  await y.call('POST', '/contratos/9/gerar-cobrancas', b); assert.equal(y.gerados[0].extra.UF_CRM_CR_EMPRESA, '11'); assert.equal(y.syncs.length, 1);
});

test('emissão automática desligada: "emitir agora" emite as parcelas deste contrato', async () => {
  const x = montar({ autoCreate: false }); await x.call('POST', '/contratos/9/gerar-cobrancas', { valor: 200, parcelas: 2, primeiroVenc: em(3), emitirAsaas: true });
  assert.deepEqual(x.emitidas, [100, 101]);
});

test('detalhe separa as cobranças do contrato das outras do cliente, com o valor realmente pago', async () => {
  const x = montar({ cards: [{ id: 50, titulo: 'Avulsa', stageId: R.STAGES.late, valor: 70, venc: em(-9), companyId: '5', contactId: '0' }] });
  await x.call('POST', '/contratos/9/gerar-cobrancas', { valor: 300, parcelas: 3, primeiroVenc: em(3) });
  Object.assign(x.st.cards.find(d => d.id === 100), { stageId: R.STAGES.paid, asaasId: 'p', valorAsaas: 104 }); x.st.cards.find(d => d.id === 101).stageId = R.STAGES.cancelled;
  const d = await x.call('GET', '/contratos/9');
  assert.deepEqual([d.cobrancas.pago, d.cobrancas.aberto, d.cobrancas.atrasado, d.cobrancas.vivas, d.cobrancas.canceladas], [104, 100, 0, 2, 1]);
  assert.equal(d.financeiro.aberto, 170); assert.deepEqual(d.financeiro.parcelas.filter(p => !p.doContrato).map(p => p.dealId), [50]);
});

test('todas as parcelas canceladas: o contrato volta a aceitar a geração; com uma viva, não', async () => {
  const x = montar(), b = { valor: 200, parcelas: 2, primeiroVenc: em(3) }; await x.call('POST', '/contratos/9/gerar-cobrancas', b);
  x.st.cards[0].stageId = R.STAGES.cancelled; await assert.rejects(x.call('POST', '/contratos/9/gerar-cobrancas', b), /já foram geradas/);
  x.st.cards[1].stageId = R.STAGES.cancelled; assert.equal((await x.call('GET', '/contratos'))[0].cobrado, false);
  assert.equal((await x.call('POST', '/contratos/9/gerar-cobrancas', b)).ids.length, 2);
  x.st.cards.length = 0; await assert.rejects(x.call('POST', '/contratos/9/gerar-cobrancas', b), /já foram geradas/);   // recém-criados que ainda não apareceram não são duplicados
});

test('cliente pessoa física: o CPF vem dos requisitos do contato; campos do contrato legíveis', async () => {
  const x = montar({ campos: VIG, contratos: [ct({ COMPANY_ID: '0', CONTACT_ID: '3', UF_CRM_SN: '0', UF_CRM_MENSAL: '900|BRL', UF_CRM_FIM: '2030-02-01' })] });
  const d = await x.call('GET', '/contratos/9'); assert.equal(d.cliente.doc, '52998224725');
  const v = n => d.dados.find(z => z.nome === n).valor; assert.equal(v('Renova sozinho'), 'Não'); assert.match(v('Valor mensal (R$)'), /R\$\s*900,00/); assert.equal(v('Data de término da vigência'), '01/02/2030');
});

test('edição: vencimento antes do início é recusado; tirar a empresa tira também a "Minha empresa"', async () => {
  const x = montar({ contratos: [ct({ UF_CRM_CR_EMPRESA: '', MYCOMPANY_ID: '2' })] }); x.fin.empresas.put({ ...x.fin.empresas.get('e1'), bitrixCompanyId: '2' });
  await assert.rejects(x.call('PUT', '/contratos/9', { inicio: em(10), venc: em(1) }), /anterior ao início/);
  await x.call('PUT', '/contratos/9', { empresaId: '' }); assert.equal(x.calls.find(c => c[0] === 'crm.deal.update')[1].fields.MYCOMPANY_ID, 0);
});

test('Bitrix fora do ar: o painel diz que não leu, em vez de mostrar zero contratos', async () => {
  const x = montar(); x.st.falha = 'portal indisponível'; assert.match((await x.call('GET', '/dashboard/contratos')).erro, /indisponível/);
  const d = await x.call('GET', '/dashboard'); assert.ok(d.alertas.some(a => /contratos não puderam/.test(a.msg)));
});

test('mais de 50 responsáveis e mais de 50 campos personalizados', async () => {
  const usuarios = Array.from({ length: 60 }, (_, i) => ({ ID: String(i + 1), NAME: `U${i + 1}` })), x = montar({ usuarios, contratos: usuarios.map((u, i) => ct({ ID: String(200 + i), ASSIGNED_BY_ID: u.ID })) });
  assert.ok((await x.call('GET', '/contratos')).every(c => c.responsavelNome));
  const real = global.fetch, todos = Array.from({ length: 120 }, (_, i) => ({ FIELD_NAME: 'F' + i }));
  global.fetch = async (_, o) => { const s = Number(new URLSearchParams(o.body).get('start') || 0), b = { result: todos.slice(s, s + 50), ...(s + 50 < 120 ? { next: s + 50 } : {}) }; return new Response(JSON.stringify(b), { status: 200 }); };
  try { const b = createBitrix('https://p.bitrix24.com.br/rest/1/x'); if (!b.enabled) b.configure('https://p.bitrix24.com.br/rest/1/x'); assert.equal((await b.call('crm.deal.userfield.list', {})).result.length, 120); } finally { global.fetch = real; }
});

test('funil de cobranças: parcela cancelada não conta como criada quando o contrato é gerado de novo', async () => {
  const adds = [], c = createContracts({ bitrix: { call: async (m, p) => { if (m === 'crm.deal.add') { adds.push(p.fields.TITLE); return { result: 900 + adds.length }; } return { result: true }; } }, asaas: { enabled: false }, store: { log() {}, config: {} }, UF: n => 'UF_CRM_' + n, enc: (_, v) => v, updateDeal: async () => {}, timeline: async () => {} });
  const m = { id: 1, titulo: 'C', cliente: 'A', doc: '11222333000181', valor: 200, venc: em(3), tipo: 'PARCELADO', qtd: 2 };
  await c.expand(m, [{ id: 2, origem: '1', parcela: '1/2', stageId: R.STAGES.cancelled }, { id: 3, origem: '1', parcela: '2/2', stageId: R.STAGES.open }]); assert.deepEqual(adds, ['C — 1/2']);
});

// ---------- Carteira ----------
function carteira({ deals, etapas, autentique, avisaContrato, dealAtual } = {}) {
  const notif = [], moved = [], coment = [];
  const st = { deals: deals || [], etapas: etapas || [['C15:P', 'Proposta'], ['C15:S', 'Contrato assinado'], ['C15:V', 'Em vigor'], ['C15:X', 'Encerrado']], falhaMover: false };
  const bitrix = { enabled: true, base: 'https://p.bitrix24.com.br/rest/1/x', async call(m, p) {
    if (m === 'crm.company.fields') return { result: { UF_SIT: { formLabel: 'Situação' } } };
    if (m === 'crm.company.list') return { result: [{ ID: '1', TITLE: 'Restaurante A', ASSIGNED_BY_ID: '10', UF_SIT: 'Cliente' }] };
    if (m === 'crm.deal.fields') return { result: { UF_INI: { formLabel: 'Data de início da vigência' }, UF_FIM: { formLabel: 'Data de término da vigência' }, UF_VAL: { formLabel: 'Valor mensal (R$)' } } };
    if (m === 'crm.status.list') return { result: p.filter.ENTITY_ID === 'DEAL_STAGE_15' ? st.etapas.map(([STATUS_ID, NAME]) => ({ STATUS_ID, NAME })) : [] };
    if (m === 'crm.deal.list') return { result: p.filter.CATEGORY_ID === 15 ? st.deals : [] };
    if (m === 'crm.deal.get') return { result: { STAGE_ID: dealAtual || 'C15:P' } };
    if (m === 'crm.deal.update') { if (st.falhaMover) throw new Error('fora do ar'); moved.push([p.id, p.fields.STAGE_ID]); return { result: true }; }
    if (m === 'crm.timeline.comment.add') { coment.push(p.fields.COMMENT); return { result: 1 }; }
    if (m === 'im.notify.personal.add') { notif.push(p); return { result: 1 }; } return { result: true }; } };
  const api = createCarteiraApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), store: { log() {} }, dir: tmp(), autentique, avisaContrato, areasDe: u => u.areas || ['contratos'] });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/car' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  return { api, call, st, notif, moved, coment, um: () => api.dados().clientes[0] };
}
const neg = (ID, fim, o = {}) => ({ ID, COMPANY_ID: '1', STAGE_ID: 'C15:V', UF_INI: '2026-01-01', UF_FIM: fim, UF_VAL: '900|BRL', ...o });

test('carteira: salvar a observação não congela o contrato; a correção à mão vale até o Bitrix24 trazer a renovação', async () => {
  const x = carteira({ deals: [neg('50', em(20))] }); await x.api.sincronizar(); assert.equal(x.um().contrato.valor, 900);
  await x.call('PUT', '/clientes/1', { obs: 'ligar', contrato: { ...x.um().contrato, valor: '900' } }); assert.ok(!x.um().contratoManual);
  x.st.deals = [neg('50', em(300))]; await x.api.sincronizar(); assert.equal(x.um().contrato.fim, em(300));
  await x.call('PUT', '/clientes/1', { contrato: { ...x.um().contrato, fim: em(100) } }); await x.api.sincronizar(); assert.equal(x.um().contrato.fim, em(100));   // correção mantida
  x.st.deals.push(neg('60', em(700))); await x.api.sincronizar(); assert.equal(x.um().contrato.fim, em(700)); assert.equal(x.um().contrato.dealId, '60');
});

test('carteira: negócio novo sem datas não esconde o contrato em vigor, e contrato encerrado para de avisar', async () => {
  const x = carteira({ deals: [neg('50', em(6)), neg('60', '', { STAGE_ID: 'C15:P' })] }); await x.api.sincronizar(); assert.equal(x.um().contrato.fim, em(6));
  x.st.deals = [neg('50', em(6), { STAGE_ID: 'C15:X' })]; await x.api.sincronizar(); assert.equal(x.um().contrato.fim, ''); assert.equal((await x.api.avisar()).enviados.length, 0);
});

test('carteira: aviso com data brasileira, sem repetir o do Financeiro, só para quem vê contratos', async () => {
  const x = carteira({ deals: [neg('50', em(6))] }); await x.api.sincronizar();
  await assert.rejects(x.call('POST', '/avisar', { simular: true }, { areas: ['clientes'] }), /acesso aos contratos/);
  await Promise.all([x.api.avisar(), x.api.avisar()]); assert.equal(x.notif.length, 1); assert.match(x.notif[0].MESSAGE, new RegExp(br(em(6))));
  const y = carteira({ deals: [neg('50', em(6))], avisaContrato: (id, fim, r) => id === '50' && fim === em(6) && r === '10' }); await y.api.sincronizar(); await y.api.avisar(); assert.equal(y.notif.length, 0);
});

test('assinatura: envio de teste não mexe no negócio; contrato adiantado não volta; Bitrix fora do ar tenta de novo', async () => {
  const aut = { pronto: () => true, enviar: async o => ({ id: 'd', total: o.signatarios.length, links: [] }), consultar: async () => ({ estado: 'assinado', assinados: 1, total: 1 }) };
  const env = { pdf: Buffer.from('%PDF-1').toString('base64'), signatarios: [{ email: 'a@x.com' }] };
  const a = carteira({ deals: [neg('50', em(90))], autentique: aut }); await a.api.sincronizar(); await a.call('POST', '/clientes/1/assinaturas', { ...env, sandbox: true }); await a.api.atualizarAssinaturas(); assert.equal(a.moved.length, 0); assert.equal(a.coment.length, 0);
  const b = carteira({ deals: [neg('50', em(90))], autentique: aut, dealAtual: 'C15:V' }); await b.api.sincronizar(); await b.call('POST', '/clientes/1/assinaturas', env); await b.api.atualizarAssinaturas(); assert.equal(b.moved.length, 0); assert.ok(b.coment.some(c => /assinado por todos/.test(c)));
  const c = carteira({ deals: [neg('50', em(90))], autentique: aut }); await c.api.sincronizar(); await c.call('POST', '/clientes/1/assinaturas', env); c.st.falhaMover = true; await c.api.atualizarAssinaturas(); assert.equal(c.moved.length, 0);
  c.st.falhaMover = false; await Promise.all([c.api.atualizarAssinaturas(), c.api.atualizarAssinaturas()]); assert.deepEqual(c.moved, [['50', 'C15:S']]);
});

test('assinatura: e-mail de signatário errado impede o envio, em vez de sair sem aquela pessoa', async () => {
  let pedidos = 0; const a = createAutentique({ secrets: { get: () => ({ token: 't' }) }, fetchFn: async () => { pedidos++; return { status: 200, text: async () => JSON.stringify({ data: { createDocument: { id: 'x', signatures: [] } } }) }; } }), pdf = Buffer.from('%PDF-1');
  await assert.rejects(a.enviar({ nome: 'C', pdf, signatarios: [{ email: 'a@x.com' }, { email: 'cliente@empresa' }] }), /cliente@empresa/); assert.equal(pedidos, 0);
  assert.equal((await a.enviar({ nome: 'C', pdf, signatarios: [{ email: 'a@x.com' }, { email: 'A@x.com' }] })).total, 1);
});
