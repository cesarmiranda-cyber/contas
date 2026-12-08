const test = require('node:test'), assert = require('node:assert');
const { createCnpj, cnpjValido, formataCnpj } = require('../lib/cnpj');

test('validação e formatação de CNPJ', () => {
  assert.ok(cnpjValido('00.000.000/0001-91') && cnpjValido('00000000000191'));
  assert.ok(!cnpjValido('11.111.111/1111-11') && !cnpjValido('00000000000192') && !cnpjValido('123'));
  assert.equal(formataCnpj('00000000000191'), '00.000.000/0001-91');
});

function ambiente({ empresa, req, end } = {}) {
  const chamadas = [], logs = [];
  const bitrix = { async call(m, p) {
    chamadas.push([m, p]);
    if (m === 'crm.company.get') return { result: empresa };
    if (m === 'crm.requisite.list') return { result: req ? [req] : [] };
    if (m === 'crm.address.list') return { result: end ? [end] : [] };
    if (m === 'crm.requisite.add') return { result: 77 };
    return { result: true };
  } };
  return { chamadas, logs, svc: createCnpj({ bitrix, store: { log: (...a) => logs.push(a) } }) };
}
const receita = { razao_social: 'ACME INDUSTRIA LTDA', nome_fantasia: 'ACME', descricao_situacao_cadastral: 'ATIVA', data_situacao_cadastral: '2005-01-01', cep: '20040001', descricao_tipo_de_logradouro: 'AVENIDA', logradouro: 'RIO BRANCO', numero: '123', complemento: 'SALA 9', bairro: 'CENTRO', municipio: 'RIO DE JANEIRO', uf: 'RJ', ddd_telefone_1: '2137475307', ddd_telefone_2: '', email: 'CONTATO@ACME.COM', cnae_fiscal_descricao: 'Comércio', porte: 'DEMAIS' };
const comFetch = fn => { const f = global.fetch; global.fetch = async () => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(receita) }); return fn().finally(() => { global.fetch = f; }); };

test('comparar: acha o CNPJ do cadastro, marca diferenças e não mexe no que já está igual', () => comFetch(async () => {
  const a = ambiente({ empresa: { TITLE: 'ACME', UF_CRM_1551201820: '00.000.000/0001-91', PHONE: [{ VALUE: '+552137475307' }], EMAIL: [{ VALUE: 'x@y.com' }] }, req: { ID: 5, RQ_COMPANY_FULL_NAME: 'Acme Industria Ltda' }, end: { TYPE_ID: 11, ADDRESS_1: 'Avenida Rio Branco, 123', CITY: 'Rio de Janeiro', POSTAL_CODE: '20040-001' } });
  const r = await a.svc.comparar(10, '');
  assert.equal(r.cnpj, '00.000.000/0001-91'); assert.ok(r.ativa);
  const k = Object.fromEntries(r.linhas.map(l => [l.key, l]));
  assert.ok(k.razao.igual && k.endereco.igual && k.telefone.igual, 'razão, endereço e telefone já iguais');
  assert.ok(!k.email.igual && k.email.novo === 'contato@acme.com'); assert.ok(!k.cnpj);
  assert.equal(a.chamadas.filter(c => /\.(update|add)$/.test(c[0])).length, 0, 'comparar nunca grava');
}));

test('comparar: empresa sem CNPJ pede o número', async () => {
  const a = ambiente({ empresa: { TITLE: 'SEM' } }); const r = await a.svc.comparar(1, ''); assert.ok(r.semCnpj);
});

test('salvar: grava só o que foi marcado, mantém telefones e cria o requisito quando falta', () => comFetch(async () => {
  const a = ambiente({ empresa: { TITLE: 'ACME', PHONE: [{ VALUE: '2199999999' }], EMAIL: [] } });
  const r = await a.svc.salvar(10, '00000000000191', ['razao', 'endereco', 'telefone', 'cnpj', 'inexistente'], 651);
  const m = a.chamadas.map(c => c[0]);
  assert.ok(m.includes('crm.requisite.add') && m.includes('crm.requisite.update') && m.includes('crm.address.add') && m.includes('crm.company.update') && m.includes('crm.timeline.comment.add'));
  const up = a.chamadas.find(c => c[0] === 'crm.company.update')[1].fields;
  assert.deepEqual(up.PHONE, [{ VALUE: '+552137475307', VALUE_TYPE: 'WORK' }]); assert.equal(up.UF_CRM_1551201820, '00.000.000/0001-91'); assert.ok(!('EMAIL' in up) && !('UF_CRM_1551202694' in up));
  assert.equal(r.atualizados.length, 4); assert.ok(a.logs.some(l => l[0] === 'cadastro'));
  await assert.rejects(a.svc.salvar(10, '00000000000191', [], 1), /Marque pelo menos/);
}));

test('consultar: CNPJ inválido é recusado sem chamar a Receita', async () => {
  const f = global.fetch; let n = 0; global.fetch = async () => { n++; throw new Error('não deveria'); };
  try { await assert.rejects(createCnpj({ bitrix: {}, store: { log() {} } }).consultar('123'), /inválido/); assert.equal(n, 0); } finally { global.fetch = f; }
});
