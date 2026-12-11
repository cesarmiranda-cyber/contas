'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { world, R } = require('../testkit/world');
const { createLicencas } = require('../lib/licencas');

async function pronto() {
  const w = world([]); await w.svc.pagar.ensure();
  const bitrix = { call: async (m, p) => (m === 'crm.company.list' ? { result: [] } : m === 'crm.company.add' ? { result: '77' } : { result: true }) };
  return { ...w, lic: createLicencas({ store: w.store, bitrix, svc: w.svc }) };
}
const cli = { empresa: 'ACME Ltda', cnpj: '11.222.333/0001-81', telefone: '11 99999-0000', email: 'fin@acme.com', contato: 'Ana', urlBitrix: 'https://acme.bitrix24.com.br/' };
const lic = { cliente: cli, produto: 'Bitrix24 Professional', vencimento: '2027-01-10', custoBitrix: 800, pagoBitrixEm: '2026-12-01', valorCliente: 1200, parcelas: 3, primeiroVenc: '2027-01-05', forma: 'PIX', comissoes: [{ beneficiario: 'Vendedor', tipo: 'pct', valor: 10, modo: 'vista' }] };

test('licença: valida cadastro e calcula margem (valor - custo - comissão)', async () => {
  const w = await pronto();
  await assert.rejects(() => w.lic.criarLicenca({ ...lic, cliente: { ...cli, cnpj: '123' } }), /CNPJ/);
  await assert.rejects(() => w.lic.criarLicenca({ ...lic, vencimento: '' }), /vencimento/);
  const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false });
  assert.equal(l.cliente.urlBitrix, 'acme.bitrix24.com.br');
  assert.equal(l.comissaoTotal, 40); assert.equal(l.margem, 360);   // split padrão: 10% do que a Manda4 fica (1200 − 800)
});

test('licença: lança pagamento ao Bitrix (já pago), gera parcelas a receber e comissões — sem duplicar', async () => {
  const w = await pronto();
  const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false });
  const b = await w.lic.lancarBitrix(l.id); assert.ok(b.pago);
  const contas = await w.svc.pagar.contas();
  const c = contas.find(x => /Bitrix24/.test(x.titulo || x.title || ''));
  assert.ok(c, 'conta a pagar criada'); await assert.rejects(() => w.lic.lancarBitrix(l.id), /já foi lançado/);
  const g = await w.lic.gerarCobranca(l.id);
  assert.equal(g.ids.length, 3); assert.equal(w.deals.filter(d => String(d.UF_CRM_CR_LIC) === 'licenca:' + l.id).length, 3);
  assert.equal(w.deals.find(d => d.UF_CRM_CR_LIC === 'licenca:' + l.id).COMPANY_ID, 77);
  await assert.rejects(() => w.lic.gerarCobranca(l.id), /já foi gerada/);
  const k = await w.lic.lancarComissoes(l.id); assert.equal(k.ids.length, 1);
  await assert.rejects(() => w.lic.removerLicenca(l.id), /lançamentos/);
});

test('apps: agrupa por cliente (1 cobrança) e por parceiro (1 conta a pagar), idempotente por mês', async () => {
  const w = await pronto();
  await w.lic.salvarServico({ nome: 'Chat Fácil', fornecedor: 'FaleFácil', custoUnit: 30, precoUnit: 50, diaPagto: 5 });
  await w.lic.salvarServico({ nome: 'Telefonia', fornecedor: 'FaleFácil', custoUnit: 20, precoUnit: 40 });
  const [s1, s2] = w.store.lic.servicos;
  const ass = (empresa, cnpj, dia, itens) => w.lic.salvarAssinatura({ cliente: { empresa, cnpj }, itens, inicio: '2026-11-01', diaCobranca: dia, forma: 'BOLETO', comissoes: [] });
  await ass('ACME Ltda', '11.222.333/0001-81', 10, [{ servicoId: s1.id, qtd: 3 }, { servicoId: s2.id, qtd: 1 }]);
  await ass('Beta SA', '11.444.777/0001-61', 25, [{ servicoId: s1.id, qtd: 2 }]);
  const prev = await w.lic.faturar({ competencia: '2026-12', dryRun: true });
  assert.equal(prev.receber.length, 2); assert.equal(prev.pagar.length, 1);
  assert.equal(prev.pagar[0].total, 3 * 30 + 20 + 2 * 30); assert.equal(prev.pagar[0].clientes, 2);
  assert.equal(prev.totais.receber, 190 + 100);
  const r = await w.lic.faturar({ competencia: '2026-12' });
  assert.equal(r.feito.receber.length, 2); assert.equal(r.feito.pagar.length, 1);
  assert.deepEqual(w.deals.filter(d => /^apps:/.test(d.UF_CRM_CR_LIC || '')).map(d => d.UF_CRM_CR_VENC).sort(), ['2026-12-10', '2026-12-25']);
  const r2 = await w.lic.faturar({ competencia: '2026-12' });
  assert.equal(r2.feito.receber.length, 0); assert.equal(r2.feito.pagar.length, 0); assert.equal(r2.feito.pulado, 3);
  await assert.rejects(() => w.lic.faturar({ competencia: '2026-13' }), /Competência/);
});

// ---- sincronização com o funil do Bitrix ----
function fakeBitrix(deals) {
  const calls = [];
  const b = {
    enabled: true, base: 'https://x.bitrix24.com.br/rest/1/t', calls,
    async call(m, p = {}) {
      calls.push([m, p]);
      switch (m) {
        case 'crm.deal.fields': return { result: { TITLE: { type: 'string', title: 'Título' }, OPPORTUNITY: { type: 'double', title: 'Valor' }, CLOSEDATE: { type: 'date', title: 'Fechamento' }, UF_CRM_CUSTO: { type: 'money', formLabel: 'Custo Bitrix' }, UF_CRM_URL: { type: 'string', formLabel: 'URL' } } };
        case 'crm.dealcategory.list': return { result: [] };
        case 'crm.status.list': return { result: [{ STATUS_ID: 'NEW', NAME: 'Novo' }, { STATUS_ID: 'LOSE', NAME: 'Perdido' }] };
        case 'crm.company.list': return { result: (p.filter?.ID || []).map(id => ({ ID: id, TITLE: 'Empresa ' + id, UF_CRM_CNPJ: '11.222.333/0001-81', EMAIL: [{ VALUE: 'e@x.com' }], PHONE: [{ VALUE: '1199' }] })) };
        case 'crm.company.get': return { result: { ID: p.id, TITLE: 'Empresa ' + p.id, EMAIL: [{ ID: '1', VALUE: 'e@x.com' }], PHONE: [{ ID: '2', VALUE: '1199' }] } };
        case 'crm.contact.list': case 'crm.requisite.list': return { result: [] };
        case 'crm.deal.get': return { result: deals.find(d => d.ID == p.id) };
        case 'crm.deal.update': { const d = deals.find(x => x.ID == p.id); Object.assign(d, p.fields); return { result: true }; }
        default: return { result: true };
      }
    },
    async listAll(m, p) { return deals.filter(d => String(d.CATEGORY_ID) === String(p.filter.CATEGORY_ID)); },
  };
  return b;
}
test('sync com funil: importa cards, card→app, app→card e cancelamento', async () => {
  const w = world([]);
  const deals = [
    { ID: '1', TITLE: 'Bitrix Pro — Acme', CATEGORY_ID: '0', COMPANY_ID: '10', CONTACT_ID: '0', STAGE_ID: 'NEW', OPPORTUNITY: '1500', CLOSEDATE: '2027-02-10T00:00:00+03:00', UF_CRM_CUSTO: '900|BRL', UF_CRM_URL: 'https://acme.bitrix24.com.br/' },
    { ID: '2', TITLE: 'Outro funil', CATEGORY_ID: '5', COMPANY_ID: '11' },
    { ID: '3', TITLE: 'Perdido', CATEGORY_ID: '0', COMPANY_ID: '12', STAGE_ID: 'LOSE', STAGE_SEMANTIC_ID: 'F', OPPORTUNITY: '10' },
  ];
  const bitrix = fakeBitrix(deals);
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  l.sync.salvar({ ativo: true, importar: true, map: { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE', custoBitrix: 'UF_CRM_CUSTO', urlBitrix: 'UF_CRM_URL' } });
  let r = await l.runSync();
  assert.equal(r.importadas, 1); assert.equal(w.store.lic.licencas.length, 1);
  let x = w.store.lic.licencas[0];
  assert.equal(x.valorCliente, 1500); assert.equal(x.custoBitrix, 900); assert.equal(x.vencimento, '2027-02-10'); assert.equal(x.cliente.urlBitrix, 'acme.bitrix24.com.br'); assert.equal(x.cliente.empresa, 'Empresa 10'); assert.equal(x.etapa, 'Novo');
  // card mudou → app muda
  deals[0].OPPORTUNITY = '1800'; deals[0].CLOSEDATE = '2027-03-01';
  r = await l.runSync(); assert.equal(r.doApp, 1); x = w.store.lic.licencas[0]; assert.equal(x.valorCliente, 1800); assert.equal(x.vencimento, '2027-03-01');
  // app mudou → card muda (na hora, ao salvar)
  await l.editarLicenca(x.id, { valorCliente: 2000, custoBitrix: 950, autoTitulos: false });
  assert.equal(deals[0].OPPORTUNITY, 2000); assert.equal(deals[0].UF_CRM_CUSTO, '950|BRL');
  // dados do cliente editados no app vão para a empresa do card e não voltam ao valor antigo
  bitrix.calls.length = 0;
  await l.editarLicenca(x.id, { cliente: { ...x.cliente, empresa: 'Acme Nova', telefone: '1188887777' } });
  const up = bitrix.calls.find(c => c[0] === 'crm.company.update');
  assert.ok(up && up[1].fields.TITLE === 'Acme Nova' && up[1].fields.PHONE[0].VALUE === '1188887777' && up[1].fields.PHONE[0].ID === '2');
  r = await l.runSync(); assert.equal(r.doApp, 0); assert.equal(r.doCard, 0);   // estável: nada a fazer
  // card perdido → licença cancelada; reaberto → volta
  deals[0].STAGE_SEMANTIC_ID = 'F'; await l.runSync(); assert.equal(w.store.lic.licencas[0].status, 'cancelada');
  deals[0].STAGE_SEMANTIC_ID = 'S'; await l.runSync(); assert.equal(w.store.lic.licencas[0].status, 'ativa');
  // card apagado
  deals.splice(0, 1); r = await l.runSync(); assert.equal(r.limpas, 1);
});
test('sync: licença criada no app cria o card no funil configurado', async () => {
  const w = world([]); const deals = []; const bitrix = fakeBitrix(deals);
  bitrix.call = (orig => async (m, p) => { if (m === 'crm.deal.add') { deals.push({ ID: '9', ...p.fields }); return { result: '9' }; } if (m === 'crm.company.list' && p.filter?.TITLE) return { result: [{ ID: '4' }] }; return orig(m, p); })(bitrix.call);
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc }); l.sync.salvar({ ativo: true, importar: true, categoria: '0', map: { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE', custoBitrix: '', urlBitrix: '' } });
  const c = await l.criarLicenca({ ...lic, autoTitulos: false });
  assert.equal(c.avisoSync, ''); assert.equal(deals.length, 1); assert.equal(deals[0].CATEGORY_ID, '0'); assert.equal(deals[0].OPPORTUNITY, 1200); assert.equal(w.store.lic.licencas[0].dealId, 9);
});

test('sync de apps: agrupa cards por empresa, 3 vias em preço, encerra item perdido e não fatura encerrado', async () => {
  const w = world([]);
  const deals = [
    { ID: '1', TITLE: 'a.bitrix24.com.br', CATEGORY_ID: '54', COMPANY_ID: '10', STAGE_ID: 'ZAP', OPPORTUNITY: '40', UF_CRM_APP: ['5'], UF_CRM_REN: '2026-12-25T00:00:00+03:00', DATE_CREATE: '2026-01-10T10:00:00+03:00' },
    { ID: '2', TITLE: 'a.bitrix24.com.br', CATEGORY_ID: '54', COMPANY_ID: '10', STAGE_ID: 'ZAP', OPPORTUNITY: '89', UF_CRM_APP: ['6'], UF_CRM_REN: '2026-12-25T00:00:00+03:00', DATE_CREATE: '2026-01-10T10:00:00+03:00' },
    { ID: '3', TITLE: 'Sem empresa', CATEGORY_ID: '54', COMPANY_ID: '0', STAGE_ID: 'ZAP', OPPORTUNITY: '50', UF_CRM_APP: ['5'], UF_CRM_REN: '2026-12-10', DATE_CREATE: '2026-02-01T10:00:00+03:00' },
  ];
  const bitrix = fakeBitrix(deals);
  const orig = bitrix.call;
  bitrix.call = async (m, p = {}) => m === 'crm.deal.fields' ? { result: { OPPORTUNITY: { type: 'double', title: 'Valor' }, UF_CRM_APP: { type: 'enumeration', isMultiple: true, formLabel: 'App', items: [{ ID: '5', VALUE: 'MandaZap' }, { ID: '6', VALUE: 'Fale Facil Chat' }] }, UF_CRM_REN: { type: 'date', formLabel: 'Renovação' }, UF_CRM_URL: { type: 'string', formLabel: 'URL' } } } : orig(m, p);
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  l.appsync.salvar({ ativo: true, importar: true, categoria: '54', map: { preco: 'OPPORTUNITY', servico: 'UF_CRM_APP', renovacao: 'UF_CRM_REN', urlBitrix: '' } });
  let r = await l.runAppSync(); assert.equal(r.importados, 3); assert.equal(r.assinaturas, 2);
  const A = w.store.lic.assinaturas, ac = A.find(a => a.syncKey === 'C10');
  assert.equal(ac.itens.length, 2); assert.equal(ac.diaCobranca, 25); assert.deepEqual(w.store.lic.servicos.map(s => s.nome).sort(), ['Fale Facil Chat', 'MandaZap']);
  assert.equal(l.listar().assinaturas.find(a => a.syncKey === 'C10').mensal, 129);
  // card mudou o preço → app muda; app muda preço → card muda
  deals[0].OPPORTUNITY = '45'; r = await l.runAppSync(); assert.equal(r.doApp, 1); assert.equal(ac.itens[0].preco, 45);
  await l.salvarAssinatura({ cliente: { empresa: ac.cliente.empresa }, itens: ac.itens.map(i => ({ servicoId: i.servicoId, qtd: 1, preco: i.dealId == 2 ? 95 : i.preco, dealId: i.dealId })), inicio: ac.inicio, diaCobranca: 25, ativa: true }, ac.id);
  assert.equal(deals[1].OPPORTUNITY, 95);
  r = await l.runAppSync(); assert.equal(r.doApp, 0); assert.equal(r.doCard, 0);
  // card perdido: item encerrado e fora da cobrança
  deals[1].STAGE_SEMANTIC_ID = 'F'; await l.runAppSync();
  assert.equal(l.listar().assinaturas.find(a => a.syncKey === 'C10').mensal, 45);
  assert.equal(l.planoFaturamento('2026-12').receber.find(x => x.assinaturaId === ac.id).total, 45);
});

test('catálogo: preço do site, regra de custo Manda4 × valor do cliente e planos editáveis', async () => {
  const w = await pronto(); const l = createLicencas({ store: w.store, bitrix: {}, svc: w.svc });
  const c = l.listar().catalogo; assert.ok(c.planos.length >= 30);
  assert.deepEqual((await l.precificar({ planoId: 'professional', periodo: 'mensal' })).tabela, 1599);
  const a = await l.precificar({ planoId: 'standard-vibeplus', periodo: 'anual' }); assert.equal(a.tabela, 7920); assert.equal(a.meses, 12);
  await l.salvarCatalogo({ regras: { descontoParceiroPct: 20, markupPct: 10 } });
  const b = await l.precificar({ planoId: 'basic', periodo: 'anual' }); assert.equal(b.tabela, 3348); assert.equal(b.custo, 2678.4); assert.equal(b.valor, 3682.8);
  await assert.rejects(() => l.salvarCatalogo({ regras: { descontoParceiroPct: 120, markupPct: 0 } }), /Desconto/);
  await assert.rejects(() => l.precificar({ planoId: 'nao-existe' }), /Plano/);
});
test('vincular cobranças já existentes (Asaas) à licença: controle de recebimento, sem duplicar em outra licença', async () => {
  const w = await pronto(); const l = createLicencas({ store: w.store, bitrix: { call: async () => ({ result: [] }) }, svc: w.svc });
  const g = await w.svc.gerar({ titulo: 'Bitrix Pro — Acme', total: 900, parcelas: 3, primeiroVenc: R.addMonths(R.todayBR(), 1), tipo: 'PARCELADO', forma: 'PIX', doc: '11222333000181', companyId: 5 });
  const a = await l.criarLicenca({ ...lic, autoTitulos: false }), b = await l.criarLicenca({ ...lic, cliente: { ...cli, empresa: 'Outra' } });
  const busca = await l.cobrancasParaVincular({ q: 'acme' }); assert.ok(busca.grupos.length >= 1);
  const v = await l.vincularCobrancas(a.id, { ids: g.ids.map(Number) });
  assert.equal(v.financeiro.qtd, 3); assert.equal(v.financeiro.total, 900); assert.equal(v.financeiro.pagas, 0);
  await assert.rejects(() => l.vincularCobrancas(b.id, { ids: [Number(g.ids[0])] }), /já está ligada/);
  await assert.rejects(() => l.gerarCobranca(a.id), /já foi gerada/);
  const d = await l.desvincularCobrancas(a.id, { ids: [Number(g.ids[0])] }); assert.equal(d.financeiro.qtd, 2);
  await assert.rejects(() => l.vincularCobrancas(a.id, { ids: [999999] }), /não encontrada/);
});

test('sync: só importa cards das etapas escolhidas (licenças e apps)', async () => {
  const w = world([]);
  const deals = [{ ID: '1', TITLE: 'A', CATEGORY_ID: '0', COMPANY_ID: '10', STAGE_ID: 'NEW', OPPORTUNITY: '10', CLOSEDATE: '2027-01-01' }, { ID: '2', TITLE: 'B', CATEGORY_ID: '0', COMPANY_ID: '11', STAGE_ID: 'PREP', OPPORTUNITY: '20', CLOSEDATE: '2027-01-02' }];
  const l = createLicencas({ store: w.store, bitrix: fakeBitrix(deals), svc: w.svc });
  const map = { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE', custoBitrix: '', urlBitrix: '' };
  await assert.rejects(async () => l.sync.salvar({ etapas: ['x y'] }), /Etapas/);
  l.sync.salvar({ ativo: true, importar: true, map, etapas: ['NEW'] });
  const est = await l.sync.estado(); assert.deepEqual(est.config.etapas, ['NEW']); assert.ok(est.etapasFunil.some(e => e.id === 'LOSE' && e.tipo === ''));
  const r = await l.runSync(); assert.equal(r.importadas, 1); assert.equal(r.foraDasEtapas, 1); assert.equal(w.store.lic.licencas[0].dealId, 1);
  l.sync.salvar({ etapas: [] }); const r2 = await l.runSync(); assert.equal(r2.importadas, 1); assert.equal(w.store.lic.licencas.length, 2);   // vazio = todas
});

test('limpar licenças de cards fora do funil: remove só as sem lançamentos', async () => {
  const w = world([]);
  const deals = [{ ID: '1', TITLE: 'A', CATEGORY_ID: '0', COMPANY_ID: '10', STAGE_ID: 'NEW', OPPORTUNITY: '10', CLOSEDATE: '2027-01-01' }, { ID: '9', TITLE: 'Apps', CATEGORY_ID: '54', COMPANY_ID: '11', STAGE_ID: 'NEW', OPPORTUNITY: '20', CLOSEDATE: '2027-01-02' }];
  const l = createLicencas({ store: w.store, bitrix: fakeBitrix(deals), svc: w.svc });
  const map = { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE', custoBitrix: '', urlBitrix: '' };
  l.sync.salvar({ ativo: true, importar: true, categoria: '54', map }); await l.runSync();           // importou o card do funil errado
  w.store.lic.licencas.find(x => x.dealId === 9).lanc.cobranca = [77];               // este tem cobrança: deve ficar
  l.sync.salvar({ categoria: '0' }); const rr = await l.runSync();
  assert.equal(w.store.lic.licencas.length, 2);
  assert.equal(rr.removidas, 1);
  w.store.lic.licencas.push({ ...JSON.parse(JSON.stringify(w.store.lic.licencas[0])), id: 'Lx', dealId: 55 });
  const p = await l.handle('POST', { pathname: '/api/lic/sync/limpar' }, async () => ({ dryRun: true }));
  assert.equal(p.orfas, 2); assert.equal(p.removiveis, 1); assert.equal(w.store.lic.licencas.length, 3);
  const r = await l.handle('POST', { pathname: '/api/lic/sync/limpar' }, async () => ({ dryRun: false }));
  assert.equal(r.removidas, 1); assert.deepEqual(w.store.lic.licencas.map(x => x.dealId).sort(), [1, 9]);
});

test('sync remove sozinha licenças de cards fora do funil (sem lançamentos) quando o funil muda', async () => {
  const w = world([]);
  const deals = [{ ID: '1', TITLE: 'A', CATEGORY_ID: '0', COMPANY_ID: '10', STAGE_ID: 'NEW', OPPORTUNITY: '10', CLOSEDATE: '2027-01-01' }, { ID: '9', TITLE: 'Apps', CATEGORY_ID: '54', COMPANY_ID: '11', STAGE_ID: 'NEW', OPPORTUNITY: '20', CLOSEDATE: '2027-01-02' }];
  const l = createLicencas({ store: w.store, bitrix: fakeBitrix(deals), svc: w.svc });
  const map = { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE', custoBitrix: '', urlBitrix: '' };
  l.sync.salvar({ ativo: true, importar: true, categoria: '54', map }); await l.runSync(); assert.equal(w.store.lic.licencas.length, 1);
  l.sync.salvar({ categoria: '0' }); const r = await l.runSync();
  assert.equal(r.limpas, 1); assert.deepEqual(w.store.lic.licencas.map(x => x.dealId), [1]);
});

test('vincular licença do app a card existente, buscar cards, remover todas e não importar sem opção', async () => {
  const w = world([]);
  const deals = [
    { ID: '1', TITLE: 'Bitrix Pro — Acme', CATEGORY_ID: '0', COMPANY_ID: '10', CONTACT_ID: '0', STAGE_ID: 'NEW', OPPORTUNITY: '1500', CLOSEDATE: '2027-02-10T00:00:00+03:00' },
    { ID: '2', TITLE: 'Outro cliente', CATEGORY_ID: '0', COMPANY_ID: '11', CONTACT_ID: '0', STAGE_ID: 'NEW', OPPORTUNITY: '10', CLOSEDATE: '2027-03-10T00:00:00+03:00' },
  ];
  const bitrix = fakeBitrix(deals);
  const base = bitrix.call.bind(bitrix);
  bitrix.call = async (m, p = {}) => m === 'crm.deal.list' ? { result: deals.filter(d => String(d.CATEGORY_ID) === String(p.filter.CATEGORY_ID) && (!p.filter.ID || d.ID === p.filter.ID) && (!p.filter['%TITLE'] || d.TITLE.includes(p.filter['%TITLE']))) } : base(m, p);
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  l.sync.salvar({ ativo: true, map: { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE' } });
  const r = await l.runSync();
  assert.equal(r.importadas, 0); assert.equal(w.store.lic.licencas.length, 0);          // sem "importar", cards novos não entram
  const achados = await l.handle('GET', new URL('http://x/api/lic/cards?q=Acme'), async () => ({}));
  assert.equal(achados.length, 1); assert.equal(achados[0].id, 1);
  const c = await l.criarLicenca({ autoTitulos: false, cliente: { empresa: 'Acme manual' }, produto: 'Pro', vencimento: '2027-02-10', valorCliente: 1500, dealId: 1 });
  assert.equal(w.store.lic.licencas[0].dealId, 1); assert.equal(deals.length, 2);     // ligou ao card existente, não criou outro
  await assert.rejects(() => l.criarLicenca({ cliente: { empresa: 'Dup' }, produto: 'Pro', vencimento: '2027-02-10', dealId: 1 }), /já está vinculado/);
  const rr = await l.handle('POST', new URL('http://x/api/lic/licencas/limpar-todas'), async () => ({ confirmar: true }));
  assert.equal(rr.removidas, 1); assert.equal(w.store.lic.licencas.length, 0);
});

test('cadastro do cliente: dados da Receita normalizados; empresa, requisito (CNPJ) e contato criados no Bitrix24', async () => {
  const { deBrasilApi, deReceitaWs } = require('../lib/cnpj');
  const a = deBrasilApi({ razao_social: 'ACME LTDA', nome_fantasia: 'Acme', ddd_telefone_1: '4833334444', email: 'A@ACME.COM', descricao_situacao_cadastral: 'ATIVA', logradouro: 'DAS FLORES', descricao_tipo_de_logradouro: 'RUA', numero: '10', bairro: 'Centro', municipio: 'Floripa', uf: 'SC', cep: '88000000', qsa: [{ nome_socio: 'FULANO' }] }, '11222333000181');
  assert.equal(a.razaoSocial, 'ACME LTDA'); assert.equal(a.endereco.logradouro, 'RUA DAS FLORES'); assert.equal(a.email, 'a@acme.com'); assert.deepEqual(a.socios, ['FULANO']);
  assert.equal(deReceitaWs({ nome: 'X SA', telefone: '(48) 3333-4444 / 9999', logradouro: 'R A', municipio: 'Y', uf: 'SC', cep: '88.000-000' }, '1').telefone, '4833334444');
  const w = world([]); const calls = [];
  const bitrix = { enabled: true, base: 'https://x.bitrix24.com.br/rest/1/t', async call(m, p = {}) { calls.push([m, p]);
    if (m === 'crm.company.add') return { result: 501 }; if (m === 'crm.contact.add') return { result: 601 };
    if (m === 'crm.requisite.preset.list') return { result: [{ ID: '1', COUNTRY_ID: '1' }, { ID: '3', COUNTRY_ID: '34' }] };
    return { result: [] }; }, async listAll() { return []; } };
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  await l.criarLicenca({ cliente: { empresa: 'ACME LTDA', cnpj: '11222333000181', fantasia: 'Acme', logradouro: 'Rua A, 10', cidade: 'Floripa', uf: 'sc', cep: '88000-000', contato: 'José Molinaro', telefone: '48999', email: 'j@a.com' }, produto: 'Pro', vencimento: '2027-02-10' });
  const lic = w.store.lic.licencas[0];
  assert.equal(lic.cliente.uf, 'SC'); assert.equal(lic.cliente.cep, '88000000'); assert.equal(lic.companyId, 501); assert.equal(lic.contactId, 601);
  const emp = calls.find(c => c[0] === 'crm.company.add')[1].fields; assert.equal(emp.TITLE, 'ACME LTDA'); assert.equal(emp.ADDRESS_CITY, 'Floripa'); assert.equal(emp.ADDRESS_POSTAL_CODE, '88000000');
  const rq = calls.find(c => c[0] === 'crm.requisite.add')[1].fields; assert.equal(rq.RQ_CNPJ, '11222333000181'); assert.equal(rq.PRESET_ID, '3'); assert.equal(rq.ENTITY_ID, 501);
  const ct = calls.find(c => c[0] === 'crm.contact.add')[1].fields; assert.equal(ct.NAME, 'José'); assert.equal(ct.LAST_NAME, 'Molinaro'); assert.equal(ct.COMPANY_ID, 501);
});

test('produtos: vários por licença (cada um com vencimento e valor), resumo na licença, split sobre a margem e ficha completa nos títulos', async () => {
  const w = world([]); await w.svc.pagar.ensure(); const calls = [];
  const bitrix = { enabled: true, base: 'https://x.bitrix24.com.br/rest/1/t', async call(m, p = {}) { calls.push([m, p]); if (m === 'crm.company.add') return { result: 77 }; return { result: m.endsWith('.list') ? [] : true }; } };
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  const v = await l.criarLicenca({ autoTitulos: false, cliente: cli, parcelas: 2, primeiroVenc: '2027-01-05', forma: 'PIX', produtos: [
    { planoId: 'standard', periodo: 'mensal', produto: 'Bitrix24 Standard', vencimento: '2027-03-10', valor: 799, custo: 700 },
    { produto: 'Bitrix24 Professional', vencimento: '2027-02-01', valor: 1599, custo: 1300 }],
    comissoes: [{ beneficiario: 'Parceiro Z', tipo: 'pct', valor: 10, base: 'margem', venc: '2027-02-20', modo: 'vista' }] });
  assert.equal(v.vencimento, '2027-02-01'); assert.equal(v.valorCliente, 2398); assert.equal(v.custoBitrix, 2000); assert.equal(v.produtos.length, 2);
  assert.equal(v.comissaoTotal, 39.8); assert.equal(v.margem, 358.2);                          // 10% de (2398-2000)
  await assert.rejects(() => l.criarLicenca({ autoTitulos: false, cliente: cli, produtos: [{ produto: 'X', valor: 1 }] }), /vencimento/);
  await l.lancarBitrix(v.id); await l.gerarCobranca(v.id); await l.lancarComissoes(v.id);
  const t = (await w.svc.pagar.contas()).find(x => /Split/.test(x.titulo || ''));
  assert.ok(t); assert.equal(t.valor, 39.8);
  const obs = w.deals.find(d => /Split/.test(d.TITLE)).COMMENTS;
  assert.match(obs, /CLIENTE: ACME Ltda/); assert.match(obs, /11\.222\.333\/0001-81/); assert.match(obs, /Bitrix24 Standard \(vence 10\/03\/2027/); assert.match(obs, /1\.599,00|1599,00/); assert.match(obs, /SPLIT: 10% sobre a margem/);
  assert.match(w.deals.find(d => d.UF_CRM_CR_LIC === 'licenca:' + v.id).COMMENTS, /RECEBER DO CLIENTE: R\$ 2\.398,00 em 2x/);
  // um produto só: o resumo acompanha o produto
  const e = await l.editarLicenca(v.id, { produtos: [{ produto: 'Bitrix24 Standard', vencimento: '2027-04-01', valor: 799, custo: 700 }] });
  assert.equal(e.vencimento, '2027-04-01'); assert.equal(e.valorCliente, 799);
});

test('planos no catálogo de produtos do Bitrix24: prévia, cadastro e atualização de preço', async () => {
  const w = world([]); await w.svc.pagar.ensure(); const prods = []; let id = 900;
  const bitrix = { enabled: true, base: 'https://x.bitrix24.com.br/rest/1/t', async call(m, p = {}) {
    if (m === 'crm.product.list') return { result: prods.filter(x => (!p.filter?.XML_ID || x.XML_ID === p.filter.XML_ID) && (!p.filter?.NAME || x.NAME === p.filter.NAME)) };
    if (m === 'crm.product.get') return { result: prods.find(x => x.ID == p.id) };
    if (m === 'crm.product.add') { const x = { ID: String(++id), ...p.fields }; prods.push(x); return { result: id }; }
    if (m === 'crm.product.update') { Object.assign(prods.find(x => x.ID == p.id), p.fields); return { result: true }; }
    return { result: [] }; } };
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  const prev = await l.handle('POST', new URL('http://x/api/lic/catalogo/bitrix'), async () => ({}));
  assert.equal(prev.dryRun, true); assert.equal(prods.length, 0); assert.ok(prev.criados >= 50);
  const r = await l.handle('POST', new URL('http://x/api/lic/catalogo/bitrix'), async () => ({ dryRun: false }));
  assert.equal(prods.length, r.criados); assert.ok(prods.some(x => /Standard — mensal/.test(x.NAME) && x.PRICE === 799));
  const r2 = await l.handle('POST', new URL('http://x/api/lic/catalogo/bitrix'), async () => ({ dryRun: false }));
  assert.equal(r2.criados, 0); assert.equal(r2.iguais, r.criados);
  await l.salvarCatalogo({ regras: { descontoParceiroPct: 0, markupPct: 10 } });
  const r3 = await l.handle('POST', new URL('http://x/api/lic/catalogo/bitrix'), async () => ({ dryRun: false }));
  assert.ok(r3.atualizados > 0 && prods.find(x => /Standard — mensal/.test(x.NAME)).PRICE === 878.9);
  const novo = await l.criarLicenca({ autoTitulos: false, cliente: cli, produtos: [{ planoId: 'standard', periodo: 'mensal', produto: 'Bitrix24 Standard — mensal', vencimento: '2027-03-10', valor: 878.9, custo: 799 }] });
  assert.ok(novo.produtos[0].bitrixProductId > 900);                                           // produto da licença já nasce ligado ao produto do Bitrix24
});

test('card recebe os produtos (linhas de produto com vencimento, valor do cliente) e o campo de vencimentos', async () => {
  const w = world([]); const deals = []; const bitrix = fakeBitrix(deals);
  const base = bitrix.call.bind(bitrix); let uf = false;
  bitrix.call = async (m, p = {}) => { if (m === 'crm.deal.add') { const d = { ID: '50', ...p.fields }; deals.push(d); return { result: 50 }; } if (m === 'crm.deal.userfield.add') { uf = true; return { result: 1 }; } if (m === 'crm.deal.fields' && uf) { const r = await base(m, p); r.result.UF_CRM_M4_VENCS = { type: 'string', title: 'Vencimentos' }; return r; } return base(m, p); };
  const l = createLicencas({ store: w.store, bitrix, svc: w.svc });
  l.sync.salvar({ ativo: true, map: { produto: 'TITLE', valorCliente: 'OPPORTUNITY', vencimento: 'CLOSEDATE' } });
  await l.criarLicenca({ autoTitulos: false, cliente: cli, produtos: [{ produto: 'Standard', vencimento: '2027-03-10', valor: 799, custo: 700, bitrixProductId: 12 }, { produto: 'Professional', vencimento: '2027-02-01', valor: 1599, custo: 1300 }] });
  const rows = bitrix.calls.find(c => c[0] === 'crm.deal.productrows.set')[1].rows;
  assert.equal(rows.length, 2); assert.equal(rows[0].PRODUCT_ID, 12); assert.match(rows[0].PRODUCT_NAME, /vence 10\/03\/2027/); assert.equal(rows[1].PRICE, 1599);
  assert.equal(deals[0].CLOSEDATE, '2027-02-01'); assert.equal(deals[0].OPPORTUNITY, 2398);          // vencimento mais próximo e total no card
  assert.match(deals[0].UF_CRM_M4_VENCS, /Standard: 10\/03\/2027\nProfessional: 01\/02\/2027/);
  const n = bitrix.calls.length; await l.runSync(); assert.equal(bitrix.calls.slice(n).filter(c => c[0] === 'crm.deal.productrows.set').length, 0);   // sem mudança: não reenvia
});

test('recomeço do zero: ao subir, remove licenças importadas (sem lançamentos) uma única vez e nunca mais', async () => {
  const w = world([]);
  w.store.setLic({ licencas: [{ id: 'A', dealId: 5, lanc: { bitrix: [], cobranca: [], comissoes: [] }, cliente: { empresa: 'x' } }, { id: 'B', dealId: 6, lanc: { bitrix: [], cobranca: [9], comissoes: [] }, cliente: { empresa: 'y' } }], servicos: [], assinaturas: [], faturas: {}, seq: 0 });
  createLicencas({ store: w.store, bitrix: fakeBitrix([]), svc: w.svc });
  assert.deepEqual(w.store.lic.licencas.map(l => l.id), ['B']); assert.equal(w.store.lic.sync.importar, false);
  w.store.lic.licencas.push({ id: 'C', lanc: { bitrix: [], cobranca: [], comissoes: [] }, cliente: { empresa: 'z' } });
  createLicencas({ store: w.store, bitrix: fakeBitrix([]), svc: w.svc });   // novo boot: não apaga de novo
  assert.deepEqual(w.store.lic.licencas.map(l => l.id), ['B', 'C']);
});

test('recebimento lançado à mão: parcelas combinadas (valor e data de cada), com ou sem Asaas, sem duplicar', async () => {
  const w = await pronto(); const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false });
  await assert.rejects(() => w.lic.lancarParcelas(l.id, { parcelas: [{ venc: '2027-01-05', valor: 0 }] }), /valor inválido/);
  const r = await w.lic.lancarParcelas(l.id, { parcelas: [{ venc: '2027-01-05', valor: 500 }, { venc: '2027-03-10', valor: 700 }], semAsaas: true });
  assert.equal(r.ids.length, 2); assert.equal(r.total, 1200); assert.equal(r.diferenca, 0);
  const ds = w.deals.filter(d => d.UF_CRM_CR_LIC === 'licenca:' + l.id);
  assert.deepEqual(ds.map(d => d.OPPORTUNITY), [500, 700]); assert.deepEqual(ds.map(d => d.UF_CRM_CR_VENC), ['2027-01-05', '2027-03-10']); assert.ok(ds.every(d => d.UF_CRM_CR_MANUAL === 1));
  await assert.rejects(() => w.lic.lancarParcelas(l.id, { parcelas: [{ venc: '2027-01-05', valor: 1 }] }), /já tem parcelas/);
});

test('mesclar com o Asaas: cobranças reais escolhidas substituem as parcelas geradas (sem duplicar) e passam a ser da licença', async () => {
  const w = await pronto(); const real = createLicencas({ store: w.store, bitrix: w.bitrix || { call: async (m, p) => { if (m === 'crm.deal.update') Object.assign(w.deals.find(d => d.ID == p.id), p.fields); return m === 'crm.company.list' ? { result: [] } : m === 'crm.company.add' ? { result: '77' } : { result: true }; } }, svc: w.svc }); w.lic = real; const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false });
  await w.lic.gerarCobranca(l.id);                                                                  // 3 parcelas geradas, ainda sem cobrança no Asaas
  const gerados = w.store.lic.licencas[0].lanc.cobranca.slice();
  w.deals.push({ ID: '900', TITLE: 'Renovação Bitrix24 — 1/1', CATEGORY_ID: R.CATEGORY_ID, STAGE_ID: R.STAGES.open, OPPORTUNITY: '1200', COMPANY_ID: '0', CONTACT_ID: '0', UF_CRM_CR_VENC: '2027-01-05', UF_CRM_CR_ASAAS_ID: 'pay_real', UF_CRM_CR_DOC: '11222333000181' });
  w.svc.invalidate();
  const r = await w.lic.vincularCobrancas(l.id, { ids: [900] });
  assert.equal(r.substituidas, 3);
  assert.deepEqual(w.store.lic.licencas[0].lanc.cobranca, [900]);
  assert.equal(w.deals.find(d => d.ID === '900').UF_CRM_CR_LIC, 'licenca:' + l.id);             // aparece no Contas a receber como da licença
  assert.ok(gerados.every(id => w.deals.find(d => +d.ID === +id).STAGE_ID === R.STAGES.cancelled));
});

test('salvar em segundo plano: responde na hora e termina o envio ao Bitrix24 depois', async () => {
  const w = await pronto();
  const r = await w.lic.criarLicenca({ ...lic, background: true, autoCobranca: true });
  assert.equal(r.enviando, true); assert.equal(r.lanc.cobranca.length, 0);
  for (let i = 0; i < 50 && w.store.lic.licencas[0].enviando; i++) await new Promise(ok => setTimeout(ok, 20));
  const x = w.store.lic.licencas[0]; assert.equal(x.enviando, false); assert.equal(x.avisoSync, ''); assert.equal(x.lanc.cobranca.length, 3);   // cobrança automática gerada depois
});

test('cancelar licença: cancela parcelas a receber e títulos a pagar em aberto, mantém o pago, e marca a licença', async () => {
  const w = await pronto(); const l = await w.lic.criarLicenca({ ...lic, pagoBitrixEm: '', autoTitulos: false });
  await w.lic.lancarBitrix(l.id); await w.lic.gerarCobranca(l.id); await w.lic.lancarComissoes(l.id);
  const ids = w.store.lic.licencas[0].lanc.cobranca; w.deals.find(d => +d.ID === +ids[0]).UF_CRM_CR_ASAAS_ID = 'pay_1'; w.pays.pay_1 = { id: 'pay_1', status: 'PENDING' }; w.svc.invalidate();
  const prev = await w.lic.cancelarLicenca(l.id, {});
  assert.equal(prev.parcelasACancelar, 3); assert.equal(prev.comAsaas, 1); assert.equal(prev.pagarACancelar, 2); assert.equal(w.store.lic.licencas[0].status, 'ativa');   // prévia não muda nada
  const r0 = await w.lic.cancelarLicenca(l.id, { dryRun: false });
  assert.equal(r0.iniciado, true); assert.equal(w.store.lic.licencas[0].status, 'cancelada');              // já aparece cancelada; o resto termina em segundo plano
  for (let i = 0; i < 100 && w.store.lic.licencas[0].cancelando; i++) await new Promise(ok => setTimeout(ok, 20));
  const r = w.store.lic.licencas[0].cancelamento;
  assert.equal(r.canceladas, 3); assert.equal(r.canceladasPagar, 2); assert.deepEqual(r.erros, []);
  assert.ok(ids.every(id => w.deals.find(d => +d.ID === +id).STAGE_ID === R.STAGES.cancelled));
  assert.deepEqual(w.cancelled, ['pay_1']);   // a cobrança também foi cancelada no Asaas
});

test('ao salvar gera sozinho: título a receber (manual sem Asaas), pagamento ao Bitrix24 e split', async () => {
  const w = await pronto();
  const r = await w.lic.criarLicenca({ ...lic, comissoes: [{ tipo: 'valor', valor: 100, beneficiario: 'Parceiro X', base: 'margem', modo: 'vista' }] });
  assert.ok(r.lanc.cobranca.length >= 1, 'a receber'); assert.equal(r.lanc.bitrix.length, 1, 'a pagar Bitrix24'); assert.equal(r.lanc.comissoes.length, 1, 'split');
  const e = await w.lic.editarLicenca(r.id, { obs: 'x' }); assert.equal(e.lanc.cobranca.length, r.lanc.cobranca.length, 'sem duplicar ao editar');
});

test('cartão parcelado: uma cobrança no Asaas em N vezes; os N títulos recebem as N parcelas do Asaas', async () => {
  const w = await pronto();
  const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false, forma: 'CREDIT_CARD', cartaoParcelado: true, parcelas: 3 });
  const g = await w.lic.gerarCobranca(l.id); assert.equal(g.ids.length, 3);
  const ds = w.deals.filter(d => d.UF_CRM_CR_LIC === 'licenca:' + l.id); assert.ok(ds.every(d => /^cc_/.test(d.UF_CRM_CR_GRUPO)), 'grupo cartão');
  const deal = await w.svc.dealsCached(0); const c = deal.find(x => x.id === Number(g.ids[1]));
  await w.svc.createCharge(c);
  assert.equal(w.created.length, 1, 'uma única cobrança'); assert.equal(w.created[0].installmentCount, 3); assert.equal(w.created[0].billingType, 'CREDIT_CARD');
  const ids = w.deals.filter(d => d.UF_CRM_CR_LIC === 'licenca:' + l.id).map(d => d.UF_CRM_CR_ASAAS_ID); assert.equal(new Set(ids).size, 3); assert.ok(ids.every(Boolean));
});

test('emitir no Asaas as parcelas que estavam manuais; novas licenças já saem para o Asaas por padrão', async () => {
  const w = await pronto(); w.lic = createLicencas({ store: w.store, bitrix: { call: async (m, p) => { if (m === 'crm.deal.update') Object.assign(w.deals.find(d => d.ID == p.id), p.fields); return m === 'crm.company.list' ? { result: [] } : m === 'crm.company.add' ? { result: '77' } : { result: true }; } }, svc: w.svc });
  const m = await w.lic.criarLicenca({ ...lic, autoCobranca: false, forma: 'BOLETO' });
  assert.ok(m.lanc.cobranca.length >= 1); const dm = () => w.deals.filter(d => d.UF_CRM_CR_LIC === 'licenca:' + m.id);
  assert.ok(dm().every(d => d.UF_CRM_CR_MANUAL === 1), 'manual');
  const r = await w.lic.emitirNoAsaas(m.id); assert.equal(r.parcelas, m.lanc.cobranca.length);
  assert.ok(dm().every(d => !d.UF_CRM_CR_MANUAL), 'sem a marca manual');
  const n = await w.lic.criarLicenca({ ...lic, cliente: { ...lic.cliente, empresa: 'Outra SA' } });
  assert.ok(w.deals.filter(d => d.UF_CRM_CR_LIC === 'licenca:' + n.id).every(d => !d.UF_CRM_CR_MANUAL), 'padrão: Asaas');
});

test('refazer recebimento: cancela as parcelas em aberto e gera de novo como cartão parcelado', async () => {
  const w = await pronto(); w.lic = createLicencas({ store: w.store, bitrix: { call: async (m, p) => { if (m === 'crm.deal.update') Object.assign(w.deals.find(d => d.ID == p.id), p.fields); return m === 'crm.company.list' ? { result: [] } : m === 'crm.company.add' ? { result: '77' } : { result: true }; } }, svc: w.svc });
  const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false, parcelas: 1 }); await w.lic.gerarCobranca(l.id);
  await w.lic.editarLicenca(l.id, { forma: 'CREDIT_CARD', cartaoParcelado: true, parcelas: 12, autoTitulos: false });
  const r = await w.lic.refazerRecebimento(l.id); assert.equal(r.canceladas, 1); assert.equal(r.ids.length, 12);
  assert.ok(w.deals.filter(d => /^cc_/.test(d.UF_CRM_CR_GRUPO || '')).length === 12);
});

test('split acompanha o recebimento parcelado, ou paga tudo de uma vez', async () => {
  const w = await pronto();
  const l = await w.lic.criarLicenca({ ...lic, autoTitulos: false, parcelas: 3, comissoes: [{ tipo: 'pct', valor: 10, beneficiario: 'Parceiro A', base: 'valor' }, { tipo: 'pct', valor: 5, beneficiario: 'Parceiro B', base: 'valor', modo: 'vista' }] });
  const k = await w.lic.lancarComissoes(l.id); assert.equal(k.ids.length, 4, '3 parcelas do A + 1 título do B');
  const contas = await w.svc.pagar.contas(); const sp = contas.filter(c => /^Split/.test(c.titulo || c.title || ''));
  assert.equal(sp.filter(c => / — \d\/3$/.test(c.titulo || c.title)).length, 3);
});

test('total que o cliente paga pode ser editado (desconto/ajuste) sem mexer nos produtos', async () => {
  const w = await pronto();
  const prods = [{ produto: 'A', vencimento: '2027-03-10', valor: 1000, custo: 600 }, { produto: 'B', vencimento: '2027-04-10', valor: 500, custo: 300 }];
  const l = await w.lic.criarLicenca({ cliente: cli, produtos: prods, autoTitulos: false, valorClienteManual: 1350 });
  assert.equal(l.valorCliente, 1350); assert.equal(l.custoBitrix, 900); assert.equal(l.margem, 450);
  const e = await w.lic.editarLicenca(l.id, { produtos: prods.map(p => ({ ...p, valor: p.valor + 10 })) }); assert.equal(e.valorCliente, 1350, 'o total combinado permanece');
  const r = await w.lic.editarLicenca(l.id, { valorClienteManual: null, produtos: prods }); assert.equal(r.valorCliente, 1500, 'voltou à soma');
});
