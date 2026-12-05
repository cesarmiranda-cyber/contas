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
const lic = { cliente: cli, produto: 'Bitrix24 Professional', vencimento: '2027-01-10', custoBitrix: 800, pagoBitrixEm: '2026-12-01', valorCliente: 1200, parcelas: 3, primeiroVenc: '2027-01-05', forma: 'PIX', comissoes: [{ beneficiario: 'Vendedor', tipo: 'pct', valor: 10 }] };

test('licença: valida cadastro e calcula margem (valor - custo - comissão)', async () => {
  const w = await pronto();
  await assert.rejects(() => w.lic.criarLicenca({ ...lic, cliente: { ...cli, cnpj: '123' } }), /CNPJ/);
  await assert.rejects(() => w.lic.criarLicenca({ ...lic, vencimento: '' }), /vencimento/);
  const l = await w.lic.criarLicenca(lic);
  assert.equal(l.cliente.urlBitrix, 'acme.bitrix24.com.br');
  assert.equal(l.comissaoTotal, 120); assert.equal(l.margem, 280);
});

test('licença: lança pagamento ao Bitrix (já pago), gera parcelas a receber e comissões — sem duplicar', async () => {
  const w = await pronto();
  const l = await w.lic.criarLicenca(lic);
  const b = await w.lic.lancarBitrix(l.id); assert.ok(b.pago);
  const contas = await w.svc.pagar.contas();
  const c = contas.find(x => /Bitrix24/.test(x.titulo || x.title || ''));
  assert.ok(c, 'conta a pagar criada'); await assert.rejects(() => w.lic.lancarBitrix(l.id), /já foi lançado/);
  const g = await w.lic.gerarCobranca(l.id);
  assert.equal(g.ids.length, 3); assert.equal(w.deals.filter(d => String(d.UF_CRM_CR_ORIGEM) === 'licenca:' + l.id).length, 3);
  assert.equal(w.deals.find(d => d.UF_CRM_CR_ORIGEM === 'licenca:' + l.id).COMPANY_ID, 77);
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
  assert.deepEqual(w.deals.filter(d => /^apps:/.test(d.UF_CRM_CR_ORIGEM || '')).map(d => d.UF_CRM_CR_VENC).sort(), ['2026-12-10', '2026-12-25']);
  const r2 = await w.lic.faturar({ competencia: '2026-12' });
  assert.equal(r2.feito.receber.length, 0); assert.equal(r2.feito.pagar.length, 0); assert.equal(r2.feito.pulado, 3);
  await assert.rejects(() => w.lic.faturar({ competencia: '2026-13' }), /Competência/);
});
