'use strict';
// Recesso forense (20/12 a 20/01) na conta dos prazos processuais.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../../lib/regras');

test('recesso: os dois extremos entram e os vizinhos não', () => {
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-31', '2027-01-01', '2027-01-20', '2027-01-21'].map(R.recesso), [false, true, true, true, true, false]);
});
test('prazo processual: para no recesso e volta a correr em 21/01', () => {
  assert.equal(R.somaProcessuais('2026-12-18', 1), '2027-01-21');     // véspera
  assert.equal(R.somaProcessuais('2026-12-10', 15), '2027-02-02');    // 6 dias antes, 9 depois
  assert.equal(R.somaProcessuais('2027-01-05', 5), '2027-01-27');     // intimação no meio do recesso
  assert.equal(R.somaProcessuais('2027-01-20', 1), '2027-01-21');
  assert.equal(R.somaProcessuais('2026-12-11', 5), '2026-12-18');     // termina antes: nada muda
  assert.equal(R.somaProcessuais('2027-02-01', 8), R.somaUteis('2027-02-01', 8));   // Carnaval continua fora
});
test('processuaisEntre é o inverso da soma', () => {
  for (const n of [1, 5, 15, 30]) assert.equal(R.processuaisEntre('2026-12-10', R.somaProcessuais('2026-12-10', n)), n);
  assert.equal(R.processuaisEntre('2026-12-10', '2026-12-10'), 0);
  assert.equal(R.processuaisEntre('2026-12-10', '2026-12-01'), 0);
});
