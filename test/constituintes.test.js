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
