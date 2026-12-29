'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createCronApi } = require('../lib/cronApi'), FER = require('../lib/feriados'), K = require('../lib/cron'), { createBxFunil } = require('../lib/bxFunil'), { createAuth } = require('../lib/auth'), hoje = require('../lib/rules').todayBR();
const adm = { perfil: 'admin', nome: 'Ana' }, d0 = n => FER.somaDias(hoje, n), SP = { cidade: 'São Paulo', uf: 'SP' };
const util = (n, p = 1) => { let x = d0(n); while (K.dow(x) > 4 || K.feriadoDoDia(SP, x, [], new Map()).feriado.length) x = FER.somaDias(x, p); return x; };
function monta(o = {}, { bx = {}, calls = {}, logs = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), base = { consultoras: [{ id: 'm', nome: 'Mônica', bitrixId: '7' }, { id: 'i', nome: 'Iris', bitrixId: '8' }, { id: 'z', nome: 'Zoe', bitrixId: '', ativo: false }], clientes: ['A', 'B', 'C'].map(n => ({ id: n, nome: 'Cliente ' + n, ...SP })), visitas: [], modelos: [], feriadosCustom: [], conferencia: [], config: {} };
  const D = { ...base, ...o }; D.visitas = D.visitas.map((v, i) => ({ id: 'v' + (i + 1), min: 120, status: 'agendada', obs: '', consultora: 'm', clienteId: 'A', ...v })); fs.writeFileSync(path.join(dir, 'cron.json'), JSON.stringify(D));
  const feitas = [], bitrix = { enabled: true, async call(m, p) { feitas.push([m, p]); await new Promise(r => setTimeout(r, 1)); return calls[m] ? calls[m](p) : { result: [] }; } };
  const api = createCronApi({ bitrix, bx: { host: () => 'x', listar: async () => [], contatos: async () => [], ...bx }, funil: createBxFunil({ bitrix }), store: { log: (t, m) => logs.push(`${t}: ${m}`) }, dir });
  const call = async (m, p, b, user = adm) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  return { api, call, feitas, logs, dir, D: api.dados(), v: id => api.dados().visitas.find(x => x.id === id) };
}

test('virada do ano: o próximo dia útil nunca é 1º de janeiro, e a semana mostra o feriado', async () => {
  const c = { id: 'A', ...SP }, custom = [{ data: '2026-12-31', nome: 'Folga' }];
  assert.equal(K.marcaFeriados([{ clienteId: 'A', data: '2026-12-31', status: 'agendada' }], new Map([['A', c]]), custom)[0].sugestao, '2027-01-04');
  const s = await monta().call('GET', '/semana?data=2026-12-29'); assert.equal(s.dias.find(x => x.data === '2027-01-01').nacional[0].nome, 'Confraternização Universal');
});

test('feriados: Corpus Christi em São Paulo e Jundiaí, datas municipais e estaduais confirmadas', () => {
  const f = (cidade, uf, d) => (FER.feriados({ cidade, uf, ano: 2027 }).get(d) || []).some(x => !x.facultativo);
  assert.equal(f('São Paulo', 'SP', '2027-05-27'), true); assert.equal(f('Jundiaí', 'SP', '2027-05-27'), true); assert.equal(f('Santos', 'SP', '2027-05-27'), false);
  assert.equal(f('Campinas', 'SP', '2027-07-14'), false); assert.equal(f('Campinas', 'SP', '2027-12-08'), true); assert.equal(f('Jundiaí', 'SP', '2027-08-15'), true); assert.equal(f('Curitiba', 'PR', '2027-09-08'), true); assert.equal(f('Joinville', 'SC', '2027-08-11'), false); assert.equal(f('Vitória', 'ES', '2027-04-05'), true);
});

test('datas: 30/02, ano digitado errado e feriado DD/MM', async () => {
  for (const d of ['2027-02-30', '0202-01-05']) assert.throws(() => K.dataOk(d), /Data inválida/);
  const { call } = monta(); assert.equal((await call('POST', '/feriados-custom', { nome: 'Padroeiro', data: '25/01' })).data, '01-25'); assert.equal((await call('POST', '/feriados-custom', { nome: 'Folga', data: '3/2/2027' })).data, '2027-02-03');
  await assert.rejects(call('POST', '/feriados-custom', { nome: 'Errado', data: '25-01' }), /DD\/MM/);
});

test('mensal: a 4ª do mês vale também quando é a última', () => {
  const m = K.validaModelo({ freq: 'mensal', data: '2026-09-22', min: 60, consultora: 'm', clienteId: 'A' }, { consultoraOk: () => true, clienteOk: () => true });   // 4ª terça de setembro, que tem 5
  const meses = new Map(); for (let i = 0; i < 60; i++) { const s = FER.somaDias(m.ancora, 7 * i); if (K.ocorreNaSemana(m, s)) { const k = FER.somaDias(s, 1).slice(0, 7); meses.set(k, (meses.get(k) || 0) + 1); } }
  assert.ok(meses.size >= 13); assert.ok([...meses.values()].every(n => n === 1)); assert.ok(meses.has('2026-10') && meses.has('2027-02'));
});

test('duas recorrências do cliente em dias diferentes geram as duas; no mesmo dia, não duplica', async () => {
  const { call, D } = monta(), seg = FER.somaDias(K.segunda(hoje), 7), r = n => ({ freq: 'semanal', data: FER.somaDias(seg, n), min: 60, consultora: 'm' });
  assert.ok((await call('POST', '/clientes/A/recorrencia', r(0))).criadas >= 5); assert.ok((await call('POST', '/clientes/A/recorrencia', r(3))).criadas >= 5);
  await assert.rejects(call('POST', '/clientes/A/recorrencia', r(3)), /Já existe/); assert.equal((await call('POST', '/modelos/gerar', { semanas: 6 })).criadas, 0);
  assert.equal(new Set(D.visitas.map(v => v.data)).size, D.visitas.length);
});

test('ligar uma recorrência não cria visita em dia que já passou', async () => {
  const { call, D } = monta({ modelos: [0, 1, 2, 3, 4].map(dow => ({ id: 'md' + dow, clienteId: ['A', 'B', 'C'][dow % 3], consultora: dow > 2 ? 'i' : 'm', dow, min: 60, freq: 'semanal', ancora: '2026-01-05', ativo: true })) });
  for (const m of [0, 1, 2, 3, 4]) await call('PUT', `/modelos/md${m}`, { auto: true }); assert.ok(D.visitas.length); assert.ok(D.visitas.every(v => v.data >= hoje));
});

test('visita com repetição inválida não fica gravada pela metade', async () => {
  const { call, D } = monta(), b = { data: d0(3), min: 60, consultora: 'm', clienteId: 'A' };
  await assert.rejects(call('POST', '/visitas', { ...b, repetir: { freq: 'semanal', fim: d0(1) } }), /anterior/); await assert.rejects(call('POST', '/visitas', { ...b, repetir: { freq: 'personalizado', cada: 0 } }), /1 a 12/);
  assert.equal(D.visitas.length, 0); assert.equal(D.modelos.length, 0);
});

test('conferência: criar já realizada, arrastar e trocar o cliente mantêm o X certo', async () => {
  const { call, D } = monta(), X = (c, m) => (D.conferencia.find(r => r.clienteId === c && r.mes === m) || { semanas: [] }).semanas;
  const v = await call('POST', '/visitas', { data: '2026-10-06', min: 60, consultora: 'm', clienteId: 'A', status: 'realizada' }); assert.equal(X('A', '2026-10')[1], true);
  await call('POST', `/visitas/${v.id}/mover`, { data: '2026-10-14' }); assert.deepEqual(X('A', '2026-10'), [false, false, true, false, false]);
  await call('PUT', `/visitas/${v.id}`, { clienteId: 'B' }); assert.equal(X('A', '2026-10')[2], false); assert.equal(X('B', '2026-10')[2], true);
  // sábado, dia 1º: conta na 1ª semana e apagar não tira o X da outra visita
  const s = await call('POST', '/visitas', { data: '2026-08-01', min: 60, consultora: 'm', clienteId: 'C', status: 'realizada' }); await call('POST', '/visitas', { data: '2026-08-04', min: 60, consultora: 'm', clienteId: 'C', status: 'realizada' });
  await call('DELETE', `/visitas/${s.id}`); assert.equal(X('C', '2026-08')[0], true);
});

test('conferência: 2x por semana pode chegar a 100% e a frequência sai do texto', async () => {
  const { call } = monta({ visitas: [{ data: '2026-10-06', status: 'realizada' }, { data: '2026-10-08', status: 'realizada' }, { data: '2026-10-13', status: 'realizada' }] });
  const r = await call('POST', '/conferencia', { mes: '2026-10', clienteId: 'A', consultoras: ['m', 'i'], freqTxt: '2x por semana', semanas: [true, true, true, true, true] });
  assert.equal(r.freqN, 2); assert.equal(r.previsto, 10); assert.equal(r.realizado, 9);   // na 3ª semana só uma visita foi registrada
  assert.equal((await call('PUT', `/conferencia/${r.id}`, { freqTxt: '1x por semana', freqTipo: 'semanal' })).previsto, 5);
  assert.deepEqual(K.freqDeTexto('Quinzenal'), ['quinzenal', 1]); assert.deepEqual(K.freqDeTexto('mensal'), ['mensal', 1]); assert.deepEqual(K.freqDeTexto('2x por mês'), ['mensal', 2]);
  assert.equal((await call('GET', '/conferencia/meses'))[0].mes, hoje.slice(0, 7));
});

test('visita remarcada: a original não volta para a agenda nem é registrada no lugar da nova', async () => {
  const { call } = monta({ visitas: [{ data: d0(-3) }, { data: d0(-2), clienteId: 'B' }] }); await call('POST', '/visitas/v1/remarcar', { data: d0(5) });
  await assert.rejects(call('POST', '/visitas/v1/registrar', { resultado: 'realizada', resumo: 'Feita sim' }), /foi remarcada/); await assert.rejects(call('PUT', '/visitas/v1', { status: 'agendada' }), /já foi trocada/); await assert.rejects(call('POST', '/visitas/v1/mover', { data: d0(6) }), /histórico/);
  await call('POST', '/visitas/v2/registrar', { resultado: 'faltou', resumo: 'Loja fechada', novaData: d0(4) }); await assert.rejects(call('PUT', '/visitas/v2', { status: 'agendada' }), /já foi trocada/);
});

test('editar: a visita de hoje levada para frente conta como remarcada; consultora inativa não recebe', async () => {
  const { call, v } = monta({ visitas: [{ data: hoje }, { data: d0(3), clienteId: 'B' }] }), r = await call('PUT', '/visitas/v1', { data: d0(2), clienteId: 'C' });
  assert.equal(r.remarcada, true); assert.equal(r.clienteId, 'C'); assert.equal(v('v1').status, 'remarcada'); await assert.rejects(call('PUT', '/visitas/v2', { consultora: 'z' }), /inativa/);
});

test('remarcar feriados: não mexe no histórico, não junta duas visitas do cliente e inclui o fim de semana', async () => {
  const dia = util(8), prox = util(9), depois = (() => { let x = prox; do x = FER.somaDias(x, 1); while (K.dow(x) > 4 || K.feriadoDoDia(SP, x, [], new Map()).feriado.length); return x; })(), feriadosCustom = [{ id: 'f', data: dia, nome: 'Folga geral' }];
  const p = K.feriadoDoDia(SP, dia, feriadosCustom, new Map()), alvo = FER.proximoUtil(dia, p.mapa), alvo2 = FER.proximoUtil(alvo, p.mapa);
  const { call, v } = monta({ feriadosCustom, visitas: [{ data: dia }, { data: alvo }, { data: dia, clienteId: 'B', status: 'remarcada' }] });
  assert.equal((await call('POST', '/semana/remarcar-feriados', { data: dia })).remarcadas, 1); assert.equal(v('v1').data, alvo2); assert.equal(v('v3').data, dia); assert.ok(depois);
});

test('Bitrix24: sincronizações ao mesmo tempo não criam negócio em dobro', async () => {
  let id = 100; const calls = { 'crm.status.list': () => ({ result: [{ STATUS_ID: 'C6:N', NAME: 'Inativo' }, { STATUS_ID: 'C6:A', NAME: 'Ativo' }, { STATUS_ID: 'C6:L', NAME: 'Encerrado', SEMANTICS: 'F' }] }), 'crm.deal.list': () => ({ result: [{ ID: '9', COMPANY_ID: '2', STAGE_ID: 'C6:L', CLOSED: 'Y' }] }), 'crm.deal.add': () => ({ result: ++id }) };
  const { api, feitas, D } = monta({ clientes: [{ id: 'A', nome: 'A', ...SP, empresaBitrixId: '1', contatoBitrixId: '1' }, { id: 'B', nome: 'B', ...SP, empresaBitrixId: '2', contatoBitrixId: '1' }] }, { calls });
  const r = await Promise.allSettled([api.reconciliar({ simular: false }), api.reconciliar({ simular: false })]); assert.equal(r.filter(x => x.status === 'fulfilled').length, 1); assert.match(r.find(x => x.reason).reason.message, /em andamento/);
  const add = feitas.filter(c => c[0] === 'crm.deal.add'); assert.equal(add.length, 1); assert.equal(add[0][1].fields.STAGE_ID, 'C6:A');   // “Inativo” não é “Ativo”
  const b = D.clientes[1]; assert.equal(b.dealId, '9'); assert.equal(b.ativo, false);   // encerrado no funil: liga ao que existe e sai da geração
  await api.reconciliar({ simular: false }); assert.equal(feitas.filter(c => c[0] === 'crm.deal.add').length, 1);
});

test('Bitrix24: vínculo desfeito à mão não volta sozinho e um erro não segura os outros contatos', async () => {
  const cl = n => ({ id: 'c' + n, nome: 'Emp ' + n, ...SP, empresaBitrixId: String(n), dealId: '1' }), { api, call, D } = monta({ clientes: [cl(1), cl(2), cl(3)] }, { bx: { contatos: async e => { if (e === '1') throw new Error('falhou'); return [{ id: '5' + e, nome: 'Contato' }]; } }, calls: { 'user.get': () => ({ result: [{ ID: 7, NAME: 'Mônica' }] }) } });
  await call('PUT', '/clientes/c3', { contatoBitrixId: '' }); await call('PUT', '/consultoras/m', { bitrixId: '' }); const r = await api.reconciliar({ simular: false });
  assert.equal(D.clientes[1].contatoBitrixId, '52'); assert.ok(!D.clientes[2].contatoBitrixId); assert.equal(D.consultoras[0].bitrixId, ''); assert.ok(r.erros.some(x => /falhou/.test(x)));
});

test('permissões: a consultora pausa a própria recorrência, não a das outras, e não gera a agenda da equipe', async () => {
  const auth = createAuth({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), env: {} }), ok = (p, m, u) => auth.permite(p, m, '/api/cron' + u);
  assert.equal(ok('operacional', 'PUT', '/modelos/md_1'), true); assert.equal(ok('operacional', 'POST', '/clientes/x/recorrencia'), true); assert.equal(ok('financeiro', 'DELETE', '/modelos/md_1'), true); assert.equal(ok('consulta', 'PUT', '/modelos/md_1'), false); assert.equal(ok('operacional', 'POST', '/modelos/gerar'), false); assert.equal(ok('operacional', 'PUT', '/clientes/x'), false);
  const m = { id: 'md_1', clienteId: 'A', consultora: 'm', dow: 1, min: 60, freq: 'semanal', ancora: '2026-01-05', ativo: true, auto: true }, { call } = monta({ modelos: [m] }), iris = { perfil: 'operacional', bitrixId: '8' };
  await assert.rejects(call('PUT', '/modelos/md_1', { ativo: false }, iris), /própria/); await assert.rejects(call('POST', '/semana/gerar', {}, iris), /gestão/);
});

test('pendências, busca sem acento, cliente suspenso e indicadores', async () => {
  const { call, v } = monta({ clientes: [{ id: 'A', nome: 'Pão de Açúcar', ...SP, ativo: false }], visitas: [{ data: d0(-9), status: 'realizada', relatorio: { nc: [{ id: 'n1', descricao: 'Lixeira', acao: '' }], conformes: [], orientacoes: [], fotos: [] } }, { data: d0(-2) }, { data: d0(4) }] });
  const p = await call('GET', `/periodo?de=${d0(-10)}&ate=${d0(10)}&q=pao+de+acucar`); assert.equal(p.total, 3); assert.equal(p.itens.at(-1).suspenso, true); assert.equal((await call('GET', '/clientes?q=ACUCAR')).total, 1);
  assert.match((await call('GET', `/agenda-dia?consultora=m&data=${d0(5)}&min=60&clienteId=A`)).avisos.join(), /suspenso/);
  await call('POST', '/visitas/v2/registrar', { resultado: 'realizada', resumo: 'Lixeira trocada', pendencias: 'Enviar POP', relatorio: { nc: [{ descricao: 'Piso' }], resolvidas: ['n1'] } });
  assert.equal(v('v1').relatorio.nc[0].resolvida.em, d0(-2)); assert.equal(v('v2').registro.pend, 'Enviar POP'); assert.match(v('v2').registro.pendencias, /Piso/);
  const mes = d0(4).slice(0, 7), k = await call('GET', '/dashboard?mes=' + mes); assert.equal(k.minARealizar, 120);
});

test('arquivo de dados ilegível: guarda cópia antes de começar vazio', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), logs = []; fs.writeFileSync(path.join(dir, 'cron.json'), '{"visitas":[');
  createCronApi({ bitrix: { enabled: false }, bx: {}, funil: {}, store: { log: (t, m) => logs.push(m) }, dir }); assert.equal(fs.readdirSync(dir).filter(f => /ilegivel/.test(f)).length, 1); assert.match(logs.join(), /ilegível/);
});
