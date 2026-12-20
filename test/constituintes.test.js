'use strict';
const test = require('node:test'), assert = require('node:assert');
const C = require('../lib/constituintes'), { decodifica } = require('../scripts/anvisaBI');
test('base de constituintes da Anvisa', () => {
  assert.ok(C.total() > 400);
  assert.equal(C.melhor('Creatina monohidratada').cas, '6020-87-7');
  assert.equal(C.melhor('Vitamina C'), null);           // ambíguo: não chuta
  assert.ok(C.buscar('magnésio').length > 3);
  assert.deepEqual(C.buscar('ab'), []);
});
test('decodifica o formato compacto do Power BI', () => {
  const ds = { ValueDicts: { D0: ['x', 'y'] }, PH: [{ DM0: [{ S: [{ N: 'G0', DN: 'D0' }, { N: 'G1' }], C: [0, 'a'] }, { C: [1], R: 2 }, { C: ['b'], 'Ø': 1 }] }] };
  assert.deepEqual(decodifica(ds, 2), [['x', 'a'], ['y', 'a'], [null, 'b']]);
});

test('colar lista do cliente: separa linhas, converte por dose/dia e completa o tipo', () => {
  const F = require('../lib/formulaTexto');
  const r = F.interpretar('Creatina monohidratada 3 g\nVitamina B12 2,4 mcg, Taurina 1.000 mg\nBeta alanina 3 g por dia\nEstearato de magnésio 10 mg\nCitrulina 500 mg\nsem número', { por: 'dose', capsulasPorDose: 2, dosesPorDia: 1 });
  const g = n => r.itens.find(i => i.ativo === n);
  assert.deepEqual([g('Creatina').qtd, g('Creatina').un, g('Creatina').cas], ['1,5', 'g', '6020-87-7']);
  assert.equal(g('Vitamina B12').qtd, '1,2'); assert.equal(g('Vitamina B12').un, 'µg');
  assert.equal(g('Taurina').qtd, '500');                       // 1.000 mg = mil (não 1)
  assert.equal(g('Beta-alanina').qtd, '1,5');                  // 3 g por dia ÷ (2 cáps × 1 dose)
  assert.equal(g('Estearato de magnésio').tipo, 'aditivo');
  assert.ok(r.avisos.some(a => /Citrulina/.test(a)) && r.avisos.some(a => /sem número/.test(a)));
  const c = F.completa('Vitamina B12', '19a'); assert.equal(c.limite.un, 'µg'); assert.equal(c.vdr.valor, 2.4);
});
