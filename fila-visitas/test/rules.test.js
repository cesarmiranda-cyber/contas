'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../lib/rules');

test('data programada = última visita + intervalo do cargo/classe', () => {
  assert.equal(R.dataProgramada(R.DEFAULT_CONFIG, { cargo: 'Vendedor', classe: 'A', ultima: '2026-01-10', hoje: '2026-06-01' }), '2026-02-09');
  assert.equal(R.dataProgramada(R.DEFAULT_CONFIG, { cargo: 'Diretor', classe: 'C', ultima: '2026-01-01', hoje: '2026-06-01' }), '2026-07-30');
  assert.equal(R.dataProgramada(R.DEFAULT_CONFIG, { cargo: 'Gerente', classe: 'B', ultima: null, hoje: '2026-06-01' }), '2026-10-29');
  assert.equal(R.dataProgramada(R.DEFAULT_CONFIG, { cargo: 'Gerente', classe: '', ultima: null, hoje: '2026-06-01' }), null);
});
test('antecipada: visita antes da data programada', () => {
  assert.equal(R.antecipada('2026-05-01', '2026-05-10'), true);
  assert.equal(R.antecipada('2026-05-10', '2026-05-10'), false);
  assert.equal(R.antecipada('2026-05-12', '2026-05-10'), false);
});
test('etapa por data', () => {
  assert.equal(R.etapaPara('2026-05-09', '2026-05-10'), 'atrasada');
  assert.equal(R.etapaPara('2026-05-10', '2026-05-10'), 'dia');
  assert.equal(R.etapaPara('2026-05-11', '2026-05-10'), 'aguardando');
});
test('reprogramação: motivo obrigatório e mesmo mês', () => {
  const ok = { atual: '2026-05-10', nova: '2026-05-25', motivo: 'Cliente viajando' };
  assert.equal(R.validarReprogramacao(ok), null);
  assert.match(R.validarReprogramacao({ ...ok, motivo: ' ' }), /motivo/i);
  assert.match(R.validarReprogramacao({ ...ok, nova: '2026-06-01' }), /dentro de 05\/2026/);
  assert.match(R.validarReprogramacao({ ...ok, nova: '' }), /nova data/i);
  assert.match(R.validarReprogramacao({ ...ok, nova: '2026-05-10' }), /igual/);
});
test('prazo em horas úteis pula o fim de semana', () => {
  // sexta 16:00 (BRT) + 8h úteis = segunda 15:00
  assert.equal(R.prazoUtil(new Date('2026-05-08T19:00:00Z'), 8), '2026-05-11T15:00:00-03:00');
});

test('brIso formata a data com deslocamento de Brasília', () => {
  assert.equal(R.brIso('2026-10-22T00:11:05.000Z'), '2026-10-21T21:11:05-03:00');
});

test('alteração da data: só do dia seguinte em diante e dentro do mês da visita', () => {
  const base = { atual: '2026-05-20', motivo: 'Cliente pediu', hoje: '2026-05-10' };
  assert.equal(R.validarReprogramacao({ ...base, nova: '2026-05-11' }), null);
  assert.equal(R.validarReprogramacao({ ...base, nova: '2026-05-31' }), null);
  assert.match(R.validarReprogramacao({ ...base, nova: '2026-06-01' }), /não é permitido passar a visita para outro mês/i);
  assert.match(R.validarReprogramacao({ ...base, nova: '2026-05-10' }), /a partir de amanhã \(11\/05\/2026\) e até 31\/05\/2026/);
  assert.match(R.validarReprogramacao({ ...base, nova: '2026-05-02' }), /a partir de amanhã/);
  assert.equal(R.mesLimite('2026-03-10', '2026-05-02'), '2026-05', 'card nascido vencido ganha o mês em que nasceu');
  assert.equal(R.mesLimite('2026-06-10', '2026-05-02'), '2026-06');
  assert.equal(R.ultimoDiaDoMes('2026-02'), '2026-02-28');
});

test('data/hora sem fuso é horário de Brasília', () => {
  const R = require('../lib/rules');
  assert.equal(R.parseBR('2026-11-05T14:30').toISOString(), '2026-11-05T17:30:00.000Z');
  assert.equal(R.parseBR('2026-11-05 14:30').toISOString(), '2026-11-05T17:30:00.000Z');
  assert.equal(R.parseBR('2026-11-05T20:30:00Z').toISOString(), '2026-11-05T20:30:00.000Z');
  assert.equal(R.todayBR(R.parseBR('2026-11-05T23:30')), '2026-11-05');       // 23h30 em Brasília ainda é dia 05
});

test('primeira visita por classe: cai dentro do período da classe, em dia útil, e se espalha', () => {
  const R = require('../lib/rules'), cfg = R.DEFAULT_CONFIG;
  const datas = { A: new Set(), B: new Set(), C: new Set() };
  for (const k of Object.keys(datas)) for (let n = 0; n < 30; n++) datas[k].add(R.primeiraVisitaClasse(cfg, '2026-11-16', k, n));
  const max = k => [...datas[k]].sort().pop();
  assert.ok(max('A') <= '2026-12-22' && max('B') <= '2027-01-21' && max('C') <= '2027-02-19');
  assert.ok(datas.A.size > 10 && datas.C.size > 20, 'não junta tudo no mesmo dia');
  for (const k of Object.keys(datas)) for (const d of datas[k]) { const dow = new Date(d + 'T12:00:00Z').getUTCDay(); assert.ok(dow !== 0 && dow !== 6); assert.ok(d >= '2026-11-23'); }
  assert.equal(R.primeiraVisitaClasse(cfg, '2026-11-16', 'A', 0), '2026-11-23');
});

test('feriados móveis e extras entram nos dias úteis', () => {
  const R2 = require('../lib/rules');
  R2.setFeriados({ moveis: true, extras: [] });
  assert.equal(R2.pascoa(2027), '2027-03-28');
  assert.ok(R2.ehFeriado('2027-02-08') && R2.ehFeriado('2027-02-09'), 'Carnaval');
  assert.ok(R2.ehFeriado('2027-03-26'), 'Sexta-feira Santa');
  assert.ok(R2.ehFeriado('2027-05-27'), 'Corpus Christi');
  assert.ok(!R2.diasUteis('2027-02-08', 2).length, 'segunda e terça de Carnaval não são úteis');
  R2.setFeriados({ moveis: false, extras: ['2027-02-10', '07-26'] });
  assert.ok(!R2.ehFeriado('2027-02-08'));
  assert.ok(R2.ehFeriado('2027-02-10') && R2.ehFeriado('2031-07-26'));
  R2.setFeriados({ moveis: true, extras: [] });
});
