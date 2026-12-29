'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const FER = require('../lib/feriados'), K = require('../lib/cron');
const { createCronApi } = require('../lib/cronApi');
const { createBxEmpresas, similar, chave } = require('../lib/bxEmpresas');
const { createBxFunil } = require('../lib/bxFunil');
const { createAuth, hashSenha } = require('../lib/auth');

test('feriados: Páscoa, Carnaval, Corpus Christi, estaduais e municipais', () => {
  assert.equal(FER.pascoa(2026), '2026-04-05'); assert.equal(FER.pascoa(2025), '2025-04-20');
  const sp = FER.feriados({ cidade: 'São Paulo', uf: 'SP', ano: 2026 });
  assert.ok(sp.has('2026-01-25') && sp.has('2026-07-09') && sp.has('2026-10-12') && sp.has('2026-11-20'));
  assert.equal(sp.get('2026-02-16')[0].facultativo, true); assert.equal(sp.get('2026-04-03')[0].facultativo, false);
  const rj = FER.feriados({ cidade: 'Rio de Janeiro', uf: 'RJ', ano: 2026 }); assert.ok(rj.has('2026-04-23') && !rj.has('2026-07-09'));
  const outra = FER.feriados({ cidade: 'Cidade X', uf: 'SP', ano: 2026, custom: [{ data: '08-15', cidade: 'Cidade X', nome: 'Padroeira' }, { data: '03-03', cidade: 'Outra', nome: 'Não vale' }] });
  assert.ok(outra.has('2026-08-15') && !outra.has('2026-03-03'));
  assert.equal(FER.proximoUtil('2026-10-09', sp), '2026-10-13');   // 10 e 11 fim de semana, 12 feriado
  assert.equal(FER.ehUtil('2026-02-16', sp), true);                 // facultativo não bloqueia
});

test('semana, validação e carga', () => {
  assert.equal(K.segunda('2026-10-22'), '2026-10-19'); assert.deepEqual(K.semana('2026-10-19').length, 5);
  const ok = { consultoraOk: () => true, clienteOk: () => true };
  assert.throws(() => K.validaVisita({ data: '2026-10-19', min: 5, consultora: 'a', clienteId: 'c' }, ok), /duração/);
  assert.throws(() => K.validaVisita({ data: '19/10', min: 60, consultora: 'a', clienteId: 'c' }, ok), /Data/);
  assert.equal(K.fmtMin(90), '1h30'); assert.equal(K.fmtMin(120), '2h');
  assert.deepEqual(K.cargaPorConsultora([{ consultora: 'a', min: 60, status: 'agendada' }, { consultora: 'a', min: 30, status: 'cancelada' }]), { a: 60 });
});

test('recorrência: semanal, quinzenal e geração com feriado do cliente', () => {
  const base = ['2026-10-05', '2026-10-12', '2026-10-19'], v = (c, d) => ({ clienteId: c, consultora: 'm', data: d, min: 120, status: 'agendada' });
  const modelos = K.derivaModelos([v('A', '2026-10-06'), v('A', '2026-10-13'), v('A', '2026-10-20'), v('B', '2026-10-07'), v('B', '2026-10-21'), v('C', '2026-10-08')], base);
  assert.equal(modelos.find(m => m.clienteId === 'A').freq, 'semanal'); assert.equal(modelos.find(m => m.clienteId === 'B').freq, 'quinzenal'); assert.ok(!modelos.some(m => m.clienteId === 'C'));
  const clientes = new Map([['A', { id: 'A', cidade: 'São Paulo', uf: 'SP' }], ['B', { id: 'B', cidade: 'São Paulo', uf: 'SP' }]]);
  const sem = K.gerarSemana({ modelos, seg: '2026-11-02', existentes: [], clientesPorId: clientes, custom: [] });   // 02/11 = Finados (segunda)... A cai na terça 03/11
  assert.equal(sem.filter(x => x.clienteId === 'A').length, 1);
  const quinz = K.gerarSemana({ modelos, seg: '2026-10-26', existentes: [], clientesPorId: clientes, custom: [] }); assert.ok(!quinz.some(x => x.clienteId === 'B'));   // semana de folga
  const fer = K.gerarSemana({ modelos: [{ id: 'x', clienteId: 'A', consultora: 'm', dow: 0, min: 60, freq: 'semanal', ancora: '2026-10-05', ativo: true }], seg: '2026-10-12', existentes: [], clientesPorId: clientes, custom: [] });
  assert.equal(fer[0].data, '2026-10-13'); assert.match(fer[0].obs, /Nossa Senhora Aparecida/);   // segunda 12/10 é feriado
  assert.equal(K.gerarSemana({ modelos: [{ id: 'x', clienteId: 'A', consultora: 'm', dow: 0, min: 60, freq: 'semanal', ancora: '2026-10-05', ativo: true }], seg: '2026-10-12', existentes: fer, clientesPorId: clientes, custom: [] }).length, 0);   // idempotente
});

test('nomes: similaridade de clientes e abreviações', () => {
  assert.equal(similar('Sac. Cupecê', 'Sacolão Cupecê'), 1); assert.equal(similar('Bortoletto 4', 'Bortoletto 5'), 0); assert.ok(similar('Chur. Petroni', 'Churrascaria Petroni') >= 0.5);
  assert.equal(chave('ACAI NO COPAO LTDA'), chave('Açaí no Copão'));
});

const fakeBitrix = () => {
  const empresas = [{ ID: '1', TITLE: 'Domus Food Service', UF_CNPJ: '11', UF_CID: 'Santos', UF_UF: 'SP' }, { ID: '2', TITLE: 'Sacolão Cupecê', UF_CID: '', UF_UF: '' }];
  const calls = [], deals = [];
  return { enabled: true, deals, base: 'https://portal.bitrix24.com.br/rest/1/x', calls, empresas,
    async call(m, p) {
      calls.push([m, p]);
      if (m === 'crm.company.fields') return { result: { TITLE: { title: 'Nome' }, UF_CNPJ: { formLabel: 'CNPJ' }, UF_CID: { formLabel: 'Cidade' }, UF_UF: { formLabel: 'Estado' } } };
      if (m === 'crm.company.list') return { result: empresas };
      if (m === 'crm.contact.list') return { result: p.filter.COMPANY_ID === '1' ? [{ ID: '31', NAME: 'Ana', LAST_NAME: 'Lima', PHONE: [{ VALUE: '1199' }] }] : [{ ID: '41', NAME: 'A' }, { ID: '42', NAME: 'B' }] };
      if (m === 'crm.status.list') return { result: [{ STATUS_ID: 'C6:NEW', NAME: 'Onboarding' }, { STATUS_ID: 'C6:PREPARATION', NAME: 'Ativo' }, { STATUS_ID: 'C6:LOSE', NAME: 'Suspenso' }] };
      if (m === 'crm.company.add') { empresas.push({ ID: String(100 + empresas.length), TITLE: p.fields.TITLE, UF_CID: p.fields.UF_CID || '' }); return { result: String(100 + empresas.length - 1) }; }
      if (m === 'crm.deal.list') return { result: deals.filter(x => String(x.CATEGORY_ID) === String(p.filter.CATEGORY_ID)) };
      if (m === 'crm.deal.add') { const id = '900' + calls.length; deals.push({ ID: id, ...p.fields, CLOSED: 'N' }); return { result: id }; }
      if (m === 'crm.deal.update') { deals.find(x => x.ID === p.id).STAGE_ID = p.fields.STAGE_ID; return { result: true }; }
      if (m === 'user.get') return { result: [{ ID: '7', NAME: 'Mônica', LAST_NAME: 'Silva' }, { ID: '8', NAME: 'Iris', LAST_NAME: 'X' }] };
      return { result: true };
    } };
};
test('API do cronograma: cliente ← empresa do Bitrix24, consultora ← usuário, funil sem duplicar, feriado e permissões', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json');
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica', 'Iris'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }, { nome: 'Sac. Cupecê', empresaBitrixId: '', sugestaoId: '2' }],
    visitas: ['2026-10-05', '2026-10-12', '2026-10-19'].flatMap(s => [{ data: FER.somaDias(s, 1), consultora: 'Mônica', cliente: 'Domus', min: 180 }, { data: FER.somaDias(s, 2), consultora: 'Iris', cliente: 'Sac. Cupecê', min: 120 }]) }));
  const bitrix = fakeBitrix(), bx = createBxEmpresas({ bitrix }), api = createCronApi({ bitrix, bx, funil: createBxFunil({ bitrix }), store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/cron' + p); const r = await api.handle(m, u.pathname, u, async () => b || {}, user); return r.json; };
  assert.equal(api.dados().visitas.length, 6); assert.equal(api.dados().modelos.length, 2);
  assert.equal((await call('POST', '/vincular-auto', {})).vinculados, 1);            // "Sac. Cupecê" = "Sacolão Cupecê"; "Domus" fica para vínculo manual
  const [domus] = api.dados().clientes; assert.equal(domus.empresaBitrixId, '');
  assert.ok((await call('GET', `/clientes/${domus.id}/sugestoes`)).some(e => e.id === '1'));
  await assert.rejects(call('PUT', `/clientes/${domus.id}`, { empresaBitrixId: '999' }), /não encontrada/);
  const c1 = await call('PUT', `/clientes/${domus.id}`, { empresaBitrixId: '1' }); assert.equal(c1.cidade, 'Santos');
  await call('POST', '/consultoras/auto', {}); assert.ok(api.dados().consultoras.every(c => c.bitrixId));   // já ligadas pela reconciliação (primeiro nome)
  const simul = await call('POST', '/funil/sincronizar', {}); assert.equal(simul.simulacao, true); assert.equal(simul.criar, 2); assert.equal(bitrix.calls.filter(c => c[0] === 'crm.deal.add').length, 0);
  assert.equal((await call('GET', `/clientes/${domus.id}/contatos`))[0].nome, 'Ana Lima');
  await assert.rejects(call('PUT', `/clientes/${domus.id}`, { contatoBitrixId: '99' }), /não pertence/);
  const ct = await call('PUT', `/clientes/${domus.id}`, { contatoBitrixId: '31' }); assert.equal(ct.contatoNome, 'Ana Lima');
  const real = await call('POST', '/funil/sincronizar', { simular: false }); assert.equal(real.criados, 2);
  const add = bitrix.calls.filter(c => c[0] === 'crm.deal.add'); assert.equal(add[0][1].fields.CATEGORY_ID, 6); assert.equal(add[0][1].fields.COMPANY_ID, '1'); assert.equal(add[0][1].fields.ASSIGNED_BY_ID, '7'); assert.equal(add.find(a => a[1].fields.COMPANY_ID === '1')[1].fields.CONTACT_ID, '31');
  assert.equal((await call('POST', '/funil/sincronizar', { simular: false })).criados, 0);      // não duplica
  assert.equal(add[0][1].fields.STAGE_ID, 'C6:PREPARATION');                                     // cliente existente entra como "Ativo"
  bitrix.deals.find(x => x.COMPANY_ID === '1').STAGE_ID = 'C6:LOSE';                              // alguém suspende no Bitrix24
  const rec = await call('POST', '/reconciliar', { simular: false }); assert.equal(rec.desativados, 1); assert.equal(api.dados().clientes.find(c => c.empresaBitrixId === '1').ativo, false);
  bitrix.deals.find(x => x.COMPANY_ID === '1').STAGE_ID = 'C6:PREPARATION';
  assert.equal((await call('POST', '/reconciliar', { simular: false })).reativados, 1);
  const m = api.dados().consultoras[0], visita = await call('POST', '/visitas', { data: '2026-10-12', min: 60, consultora: m.id, clienteId: domus.id });
  const sem = await call('GET', '/semana?data=2026-10-12'); assert.equal(sem.comFeriado, 1);
  const per = await call('GET', '/periodo?de=2026-10-01&ate=2026-10-31'); assert.ok(per.total >= 7); assert.equal(per.comFeriado, 1); assert.ok(per.feriadosNacionais.some(f => f.data === '2026-10-12'));
  assert.equal((await call('GET', '/periodo?de=2026-10-01&ate=2026-10-31&feriado=1')).itens.length, 1); assert.equal((await call('GET', `/periodo?de=2026-10-01&ate=2026-10-31&consultora=${api.dados().consultoras[1].id}`)).itens.every(v => v.consultoraNome === 'Iris'), true);
  assert.equal((await call('GET', '/periodo?de=2026-10-12&ate=2026-10-12')).total, 1); await assert.rejects(call('GET', '/periodo?de=2026-01-01&ate=2026-12-31'), /Período inválido/);
  assert.equal(visita.feriado, 'Nossa Senhora Aparecida'); assert.equal(visita.sugestao, '2026-10-13');
  assert.equal((await call('POST', '/semana/remarcar-feriados', { data: '2026-10-12' })).remarcadas, 1);
  assert.equal((await call('GET', '/semana?data=2026-10-12')).comFeriado, 0);
  await assert.rejects(call('POST', `/visitas/${visita.id}/oportunidade`, { titulo: 'x' }), /mínimo/);
  const op = await call('POST', `/visitas/${visita.id}/oportunidade`, { titulo: 'Rótulos fora do contrato', detalhes: 'Pediram 3 rótulos' }); assert.ok(op.dealId);
  const dop = bitrix.deals.find(x => x.ID === op.dealId); assert.equal(dop.CATEGORY_ID, 0); assert.equal(dop.COMPANY_ID, '1'); assert.match(dop.TITLE, /Rótulos fora do contrato/); assert.match(dop.COMMENTS, /Pediram 3 rótulos/);
  const rem = await call('POST', `/visitas/${visita.id}/remarcar`, { data: '2026-10-22' }); assert.equal(rem.status, 'agendada'); assert.equal(rem.data, '2026-10-22'); assert.equal(api.dados().visitas.find(x => x.id === visita.id).status, 'remarcada');
  await assert.rejects(call('POST', `/visitas/${rem.id}/remarcar`, { data: '2026-10-22' }), /diferente/);
  assert.equal((await call('POST', '/visitas/lote', { ids: [rem.id], status: 'realizada', motivo: 'Visita cumprida' })).atualizadas, 1); assert.equal((await call('POST', '/visitas/lote', { ids: [rem.id], status: 'realizada', motivo: 'Visita cumprida' })).atualizadas, 0);
  await assert.rejects(call('POST', '/visitas/lote', { ids: [rem.id], status: 'xx' }), /inválida/);
  const g = await call('POST', '/semana/gerar', { data: '2026-10-26', semanas: 1 }); assert.ok(g.criadas >= 1);
  const outra = { perfil: 'operacional', bitrixId: '8' };   // Iris
  await assert.rejects(call('PUT', `/visitas/${visita.id}`, { status: 'realizada' }, outra), /própria/);
  const dela = api.dados().visitas.find(v => v.consultora === api.dados().consultoras[1].id);
  assert.equal((await call('PUT', `/visitas/${dela.id}`, { status: 'realizada' }, outra)).status, 'realizada');
  assert.ok(bitrix.calls.some(c => c[0] === 'crm.timeline.comment.add'));
});

test('perfis: consultora só vê o cronograma; funil e vínculos são do administrador', async () => {
  const auth = createAuth({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), env: { ADMIN_USER: 'a', ADMIN_HASH: await hashSenha('Inicial12345') } });
  assert.equal(auth.permite('operacional', 'POST', '/api/cron/visitas'), true);
  assert.equal(auth.permite('operacional', 'GET', '/api/fin/bootstrap'), false); assert.equal(auth.permite('operacional', 'GET', '/api/bk/unidades'), true); assert.equal(auth.permite('operacional', 'POST', '/api/bk/unidades'), false);
  assert.equal(auth.permite('operacional', 'POST', '/api/cron/funil/sincronizar'), false); assert.equal(auth.permite('operacional', 'GET', '/api/cron/clientes'), true);
  assert.equal(auth.permite('financeiro', 'POST', '/api/cron/funil/sincronizar'), false); assert.equal(auth.permite('financeiro', 'POST', '/api/cron/visitas'), true); assert.equal(auth.permite('admin', 'POST', '/api/cron/funil/sincronizar'), true);
  assert.equal(auth.permite('consulta', 'POST', '/api/cron/visitas'), false);
});

test('lista de conferência: carga mensal ligada aos clientes, edição e histórico', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-')), seed = path.join(dir, 'c.json'), bitrix = { enabled: false };
  const linha = (nome, c, sem) => ({ nome, consultoras: c, consultoraTxt: c[0] || '', horasTxt: '2h', min: 120, freqTxt: '1x por semana', freqTipo: 'semanal', freqN: 1, semanas: sem });
  fs.writeFileSync(seed, JSON.stringify({ meses: { '2026-09': { obsMes: ['obs set'], linhas: [linha('Askoll', ['Iris'], [true, false, false, false, false]), linha('Cliente Novo', ['Tais'], [false, false, false, false, false])] }, '2026-10': { obsMes: [], linhas: [linha('Askoll', ['Iris'], [false, true, false, false, true])] } },
    obsClientes: ['Askoll: só terça ou quinta;'], clientes: { 'Cliente Novo': { cidade: 'Santos', uf: 'SP' } } }));
  const api = createCronApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), store: { log() {} }, dir, confSeedFile: seed });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {})).json; };
  assert.equal(api.dados().conferencia.length, 3); assert.ok(api.dados().consultoras.some(c => c.nome === 'Tais'));
  const meses = await call('GET', '/conferencia/meses'); assert.equal(meses.find(m => m.linhas).mes, '2026-10');
  const lst = await call('GET', '/conferencia?mes=2026-10'); assert.equal(lst.total, 1); assert.equal(lst.itens[0].marcadas, 2); assert.match(lst.itens[0].restricao, /terça ou quinta/);
  const id = lst.itens[0].id, up = await call('PUT', '/conferencia/' + id, { semanas: [true, true, true, true, true], obs: 'ok' }); assert.equal(up.marcadas, 5);
  assert.equal((await call('GET', `/clientes/${lst.itens[0].clienteId}/conferencia`)).length, 2);   // set + out
  await assert.rejects(call('POST', '/conferencia', { mes: '2026-10', clienteId: lst.itens[0].clienteId }), /já está/);
  await assert.rejects(call('PUT', '/conferencia/' + id, { mes: '2026-13' }), /Mês inválido/);
  assert.equal(K.semanasDoMes('2026-10'), 5); assert.equal(K.semanasDoMes('2026-02'), 4);
  assert.equal(K.previstoDe({ mes: '2026-10', freqTipo: 'semanal', freqN: 2 }), 10); assert.equal(K.previstoDe({ mes: '2026-10', freqTipo: 'quinzenal' }), 3); assert.equal(K.previstoDe({ mes: '2026-10', freqTipo: 'mensal' }), 1); assert.equal(K.previstoDe({ mes: '2026-10', freqTipo: '' }), null);
  const rs = await call('GET', '/conferencia/resumo?mes=2026-10'); assert.equal(rs.previsto, 5); assert.equal(rs.realizado, 5); assert.equal(rs.pct, 100); assert.equal(rs.porConsultora[0].consultora, 'Iris');
  const r9 = await call('GET', '/conferencia/resumo?mes=2026-09'); assert.equal(r9.linhas, 2); assert.equal(r9.realizado, 1); assert.equal(r9.pct, 10);   // 1 de 10 (2 clientes × 5 semanas)
  await call('PUT', '/conferencia/mes/2026-10', { obs: ['a', 'b'] }); assert.deepEqual(api.dados().confMeses['2026-10'].obs, ['a', 'b']);
  assert.equal(api.dados().clientes.find(c => c.nome === 'Cliente Novo').cidade, 'Santos');
  const auth = createAuth({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), env: { ADMIN_USER: 'a', ADMIN_HASH: await hashSenha('Inicial12345') } });
  assert.equal(auth.permite('operacional', 'GET', '/api/cron/conferencia'), true); assert.equal(auth.permite('operacional', 'PUT', '/api/cron/conferencia/x'), false); assert.equal(auth.permite('financeiro', 'PUT', '/api/cron/conferencia/x'), true);
});

test('conferência: o X acompanha as visitas realizadas (marca, desmarca, cria a linha do mês)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xc-')), bitrix = { enabled: false };
  fs.writeFileSync(path.join(dir, 'cron.json'), JSON.stringify({ consultoras: [{ id: 'c1', nome: 'Iris', bitrixId: '' }], clientes: [{ id: 'k1', nome: 'Askoll', cidade: 'São Paulo', uf: 'SP', freqTxt: '1x por semana', horasTxt: '2h' }], visitas: [], modelos: [], feriadosCustom: [], conferencia: [{ id: 'cf1', mes: '2026-10', clienteId: 'k1', estabelecimento: 'Askoll', consultoras: ['c1'], horasTxt: '2h', freqTxt: '1x por semana', freqTipo: 'semanal', freqN: 1, semanas: [false, false, false, false, false], obs: '' }], confMeses: {}, confGeral: { obsClientes: [] }, config: { funilId: 6 } }));
  const api = createCronApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, null)).json; };
  assert.deepEqual(K.indiceSemana('2026-10-01'), { mes: '2026-10', i: 0 }); assert.deepEqual(K.indiceSemana('2026-10-20'), { mes: '2026-10', i: 3 }); assert.equal(K.indiceSemana('2026-10-30').i, 4);
  assert.deepEqual(K.freqDeTexto('15x15'), ['quinzenal', 1]); assert.deepEqual(K.freqDeTexto('2x por semana'), ['semanal', 2]); assert.deepEqual(K.freqDeTexto('1x por mês'), ['mensal', 1]);
  const v1 = await call('POST', '/visitas', { data: '2026-10-20', min: 120, consultora: 'c1', clienteId: 'k1' }); assert.deepEqual(api.dados().conferencia[0].semanas, [false, false, false, false, false]);   // agendada não marca
  await call('PUT', `/visitas/${v1.id}`, { status: 'realizada' }); assert.deepEqual(api.dados().conferencia[0].semanas, [false, false, false, true, false]);
  await call('PUT', `/visitas/${v1.id}`, { status: 'agendada' }); assert.deepEqual(api.dados().conferencia[0].semanas, [false, false, false, false, false]);   // voltou: desmarca
  const v2 = await call('POST', '/visitas', { data: '2026-11-04', min: 60, consultora: 'c1', clienteId: 'k1' }); await call('POST', '/visitas/lote', { ids: [v2.id], status: 'realizada', motivo: 'Visita cumprida' });
  const nov = api.dados().conferencia.find(x => x.mes === '2026-11'); assert.ok(nov); assert.equal(nov.semanas[0], true); assert.equal(nov.freqTipo, 'semanal');   // cria a linha do mês
  await call('DELETE', `/visitas/${v2.id}`); assert.equal(api.dados().conferencia.find(x => x.mes === '2026-11').semanas[0], false);
});

test('empresas pendentes: vincula igual, não cria quando há parecida, cria o resto sem duplicar e em lotes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ep-')), bitrix = fakeBitrix();
  fs.writeFileSync(path.join(dir, 'cron.json'), JSON.stringify({ consultoras: [], visitas: [], modelos: [], feriadosCustom: [], conferencia: [], confMeses: {}, confGeral: { obsClientes: [] }, config: { funilId: 6 },
    clientes: [{ id: 'a', nome: 'Domus Food Service' }, { id: 'b', nome: 'Sacolão Cupecê' }, { id: 'c', nome: 'Pizzaria Nova Estrela', cidade: 'Santos', uf: 'SP' }, { id: 'd', nome: 'Cantina Vó Maria' }, { id: 'e', nome: 'Inativo Ltda', ativo: false }] }));
  const api = createCronApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, null)).json; };
  const sim = await call('POST', '/empresas/criar-pendentes', {}); assert.equal(sim.simulacao, true); assert.deepEqual([sim.vincular, sim.criar, sim.comSugestao], [2, 2, 0]); assert.equal(bitrix.calls.filter(c => c[0] === 'crm.company.add').length, 0);
  const r1 = await call('POST', '/empresas/criar-pendentes', { simular: false, lote: 2 }); assert.equal(r1.restantes, 2);   // lote de 2 por chamada
  const r2 = await call('POST', '/empresas/criar-pendentes', { simular: false, lote: 5 }); assert.equal(r2.restantes, 0);
  const cl = api.dados().clientes; assert.equal(cl.find(c => c.id === 'a').empresaBitrixId, '1'); assert.equal(cl.find(c => c.id === 'b').empresaBitrixId, '2'); assert.ok(cl.find(c => c.id === 'c').empresaBitrixId.length >= 3); assert.ok(cl.find(c => c.id === 'd').empresaBitrixId); assert.equal(cl.find(c => c.id === 'e').empresaBitrixId, undefined);
  assert.equal(bitrix.calls.filter(c => c[0] === 'crm.company.add').length, 2); assert.equal((await call('POST', '/empresas/criar-pendentes', { simular: false })).criadas, 0);   // idempotente
});

test('clientes duplicados: lista os parecidos e junta tudo no que fica sem perder visita nem conferência', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-')), bitrix = { enabled: false };
  fs.writeFileSync(path.join(dir, 'cron.json'), JSON.stringify({ consultoras: [{ id: 'c1', nome: 'Iris', bitrixId: '' }], clientes: [{ id: 'a', nome: 'Bortoletto 1', cidade: '' }, { id: 'b', nome: 'Empório Bortoletto 1', empresaBitrixId: '77', cidade: 'Santos', uf: 'SP', freqTxt: '1x por semana' }, { id: 'c', nome: 'Bortoletto 2' }, { id: 'd', nome: 'Outro Cliente', empresaBitrixId: '88' }],
    visitas: [{ id: 'v1', data: '2026-10-06', min: 90, consultora: 'c1', clienteId: 'a', status: 'agendada' }], modelos: [{ id: 'm1', clienteId: 'a', consultora: 'c1', dow: 1, min: 90, freq: 'semanal', ancora: '2026-10-05', ativo: true }, { id: 'm2', clienteId: 'b', consultora: 'c1', dow: 1, min: 90, freq: 'semanal', ancora: '2026-10-05', ativo: true }],
    conferencia: [{ id: 'f1', mes: '2026-10', clienteId: 'a', estabelecimento: 'Bortoletto 1', consultoras: ['c1'], semanas: [true, false, false, false, false], obs: 'x' }, { id: 'f2', mes: '2026-10', clienteId: 'b', estabelecimento: 'Empório Bortoletto 1', consultoras: ['c1'], semanas: [false, true, false, false, false], obs: '' }, { id: 'f3', mes: '2026-09', clienteId: 'a', estabelecimento: 'Bortoletto 1', consultoras: [], semanas: [false, false, true, false, false], obs: '' }], feriadosCustom: [], confMeses: {}, confGeral: { obsClientes: [] }, config: { funilId: 6 } }));
  const api = createCronApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, null)).json; };
  const dup = await call('GET', '/clientes-duplicados'); assert.ok(dup.some(x => [x.a.nome, x.b.nome].sort().join() === ['Bortoletto 1', 'Empório Bortoletto 1'].sort().join())); assert.ok(!dup.some(x => [x.a.nome, x.b.nome].includes('Outro Cliente')));
  await assert.rejects(call('POST', '/clientes/a/mesclar', { destinoId: 'a' }), /diferentes/); await assert.rejects(call('POST', '/clientes/d/mesclar', { destinoId: 'b' }), /empresas diferentes/);
  const r = await call('POST', '/clientes/a/mesclar', { destinoId: 'b' }); assert.equal(r.visitas, 1); assert.equal(r.linhas, 2);
  const dd = api.dados(); assert.equal(dd.clientes.find(c => c.id === 'a'), undefined); assert.equal(dd.visitas[0].clienteId, 'b'); assert.equal(dd.modelos.filter(m => m.clienteId === 'b').length, 1);   // modelo igual não duplica
  const out = dd.conferencia.find(x => x.mes === '2026-10' && x.clienteId === 'b'); assert.deepEqual(out.semanas, [true, true, false, false, false]); assert.equal(out.obs, 'x'); assert.equal(dd.conferencia.filter(x => x.mes === '2026-10').length, 1);   // mesmo mês: marcações somadas
  assert.equal(dd.conferencia.find(x => x.mes === '2026-09').clienteId, 'b'); assert.equal(dd.conferencia.find(x => x.mes === '2026-09').estabelecimento, 'Empório Bortoletto 1'); assert.equal(dd.clientes.find(c => c.id === 'b').empresaBitrixId, '77');
});

test('recorrência: quinzenal, mensal, personalizada, data final e criação pela visita', async () => {
  const K2 = require('../lib/cron'), ok = { consultoraOk: () => true, clienteOk: () => true };
  const base = { clienteId: 'A', consultora: 'm', min: 60, data: '2026-11-10' };   // terça, 2ª terça do mês
  const quinz = K2.validaModelo({ ...base, freq: 'quinzenal' }, ok), mens = K2.validaModelo({ ...base, freq: 'mensal' }, ok), pers = K2.validaModelo({ ...base, freq: 'personalizado', cada: 3, fim: '2026-12-31' }, ok);
  const seg = n => FER.somaDias('2026-11-09', 7 * n);
  assert.deepEqual([0, 1, 2, 3].map(n => K2.ocorreNaSemana(quinz, seg(n))), [true, false, true, false]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(n => K2.ocorreNaSemana(mens, seg(n))), [true, false, false, false, true, false]);   // 10/11 e 8/12 (2ª terça)
  assert.deepEqual([0, 1, 2, 3, 6].map(n => K2.ocorreNaSemana(pers, seg(n))), [true, false, false, true, true]);
  assert.equal(K2.ocorreNaSemana(pers, seg(8)), false);   // depois da data final (04/01)
  assert.throws(() => K2.validaModelo({ ...base, freq: 'personalizado', cada: 0 }, ok), /1 a 12/); assert.throws(() => K2.validaModelo({ ...base }, ok), /Escolha a repetição/); assert.throws(() => K2.validaModelo({ ...base, freq: 'mensal', fim: '2026-11-01' }, ok), /anterior/);
  // pela API: criar a visita com repetição já gera as próximas
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json');
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }], visitas: [] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); const r = await api.handle(m, u.pathname, u, async () => b || {}, { papel: 'admin', areas: [] }); return r.json; };
  const d0 = api.dados(), cl = d0.clientes[0].id, co = d0.consultoras[0].id, hoje = require('../lib/rules').todayBR();
  const r = await call('POST', '/visitas', { clienteId: cl, consultora: co, data: hoje, min: 120, repetir: { freq: 'semanal', fim: FER.somaDias(hoje, 21) } });
  assert.ok(r.recorrencia && r.recorrencia.criadas >= 2 && r.recorrencia.criadas <= 4, JSON.stringify(r.recorrencia)); assert.equal(api.dados().modelos.length, 1);
  assert.equal((await call('POST', '/modelos/gerar', { semanas: 4 })).criadas, 0);   // idempotente
  const m = api.dados().modelos[0]; await call('PUT', `/modelos/${m.id}`, { ativo: false }); assert.equal(api.dados().modelos[0].ativo, false);
  await call('DELETE', `/modelos/${m.id}`); assert.equal(api.dados().modelos.length, 0);
});

test('consultoras: incluir, inativar, transferir; recorrência a partir do cliente', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json');
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica', 'Iris'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }], visitas: [] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); const r = await api.handle(m, u.pathname, u, async () => b || {}, { papel: 'admin', areas: [] }); return r.json; };
  const hoje = require('../lib/rules').todayBR(), [mo, ir] = api.dados().consultoras, cl = api.dados().clientes[0].id;
  const nova = await call('POST', '/consultoras', { nome: 'Luana' }); assert.equal(nova.ativo, true); await assert.rejects(call('POST', '/consultoras', { nome: 'luana' }), /Já existe/);
  const r = await call('POST', `/clientes/${cl}/recorrencia`, { freq: 'quinzenal', data: hoje, min: 90, consultora: mo.id });
  assert.ok(r.criadas >= 3); assert.equal(api.dados().clientes[0].padrao.freq, 'quinzenal');
  await assert.rejects(call('POST', `/clientes/${cl}/recorrencia`, { freq: 'semanal', data: hoje, min: 90, consultora: mo.id }), /Já existe uma recorrência/);
  const ina = await call('PUT', `/consultoras/${mo.id}`, { ativo: false }); assert.equal(ina.ativo, false); assert.ok(ina.visitasFuturas >= 3); assert.equal(ina.modelosAtivos, 1); assert.equal(ina.bitrixId, mo.bitrixId);
  await assert.rejects(call('POST', '/visitas', { clienteId: cl, consultora: mo.id, data: hoje, min: 60 }), /inativa/);
  assert.equal((await call('POST', '/modelos/gerar', { semanas: 12 })).criadas, 0);   // inativa não gera
  const t = await call('POST', `/consultoras/${mo.id}/transferir`, { para: ir.id }); assert.ok(t.visitas >= 3); assert.equal(t.recorrencias, 1);
  assert.ok(api.dados().visitas.filter(v => v.status === 'agendada').every(v => v.consultora === ir.id));
  assert.ok((await call('POST', '/modelos/gerar', { semanas: 12 })).criadas > 0);   // agora a Iris gera
  await call('PUT', `/consultoras/${mo.id}`, { ativo: true }); assert.equal(api.dados().consultoras[0].ativo, true);
});

test('visibilidade: consultora vê só as próprias visitas, salvo se o administrador a incluir em "vê tudo"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json'), hoje = require('../lib/rules').todayBR();
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica', 'Iris'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }], visitas: [{ data: hoje, consultora: 'Mônica', cliente: 'Domus', min: 60 }, { data: hoje, consultora: 'Iris', cliente: 'Domus', min: 90 }] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/cron' + p); const r = await api.handle(m, u.pathname, u, async () => b || {}, user); return r.json; };
  const [mo, ir] = api.dados().consultoras; mo.bitrixId = '7'; ir.bitrixId = '8';
  const adm = { perfil: 'admin' }, eu = { perfil: 'operacional', bitrixId: '7' }, q = `/periodo?de=${hoje}&ate=${hoje}`;
  assert.equal((await call('GET', q, null, adm)).itens.length, 2);
  const meu = await call('GET', q + `&consultora=${ir.id}`, null, eu); assert.equal(meu.itens.length, 1); assert.equal(meu.itens[0].consultora, mo.id);   // pedir a agenda da outra não adianta
  const b = await call('GET', '/bootstrap', null, eu); assert.equal(b.consultoras.length, 1); assert.equal(b.escopoProprio, true); assert.equal((await call('GET', '/bootstrap', null, adm)).escopoProprio, false);
  assert.equal((await call('GET', `/semana?data=${hoje}`, null, eu)).total, 1);
  assert.equal((await call('GET', '/periodo?de=' + hoje + '&ate=' + hoje, null, { perfil: 'operacional', bitrixId: '999' })).itens.length, 0);   // não ligada a nenhuma consultora: não vê nada
  await call('POST', '/consultoras/visibilidade', { ids: [mo.id, 'inexistente'] }, adm); assert.deepEqual(api.dados().config.verTudo, [mo.id]);
  assert.equal((await call('GET', q, null, eu)).itens.length, 2); assert.equal((await call('GET', '/bootstrap', null, eu)).escopoProprio, false);
  assert.equal((await call('GET', q, null, { perfil: 'operacional', bitrixId: '8' })).itens.length, 1);   // a Iris continua só com as dela
});

test('dashboard: cumprimento, sem registro, cobertura e escopo da consultora', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json'), hoje = require('../lib/rules').todayBR(), mes = hoje.slice(0, 7);
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica', 'Iris'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }, { nome: 'Alfa', empresaBitrixId: '' }], visitas: [] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const d = api.dados(), [mo, ir] = d.consultoras, [cd, ca] = d.clientes; mo.bitrixId = '7';
  const passado = FER.somaDias(hoje, -3), futuro = FER.somaDias(hoje, 3), mk = (data, status, c, cons, min = 60) => d.visitas.push({ id: K.uid('vs'), data: data.slice(0, 7) === mes ? data : `${mes}-01`, min, consultora: cons.id, clienteId: c.id, status, obs: '', origem: 'manual' });
  mk(passado, 'realizada', cd, mo); mk(passado, 'realizada', cd, mo, 120); mk(passado, 'agendada', ca, mo); mk(`${mes}-01`, 'faltou', ca, ir); mk(futuro, 'agendada', cd, mo); mk(`${mes}-02`, 'cancelada', cd, ir);
  const call = async (p, user) => { const u = new URL('http://x/api/cron' + p); return (await api.handle('GET', u.pathname, u, async () => ({}), user)).json; };
  const r = await call('/dashboard?mes=' + mes, { perfil: 'admin' });
  assert.equal(r.total, 6); assert.equal(r.realizadas, 2); assert.equal(r.canceladas, 1); assert.ok(r.semRegistro >= 1); assert.equal(r.minReal, 180);
  assert.equal(r.cumprimento, Math.round(2 / r.vencidas * 100)); assert.equal(r.clientes.previstos, 2); assert.equal(r.clientes.atendidos, 1); assert.equal(r.clientes.cobertura, 50);
  assert.ok(r.clientes.semVisita.some(x => x.nome === 'Alfa')); assert.equal(r.serie.length, 6); assert.equal(r.serie[5].mes, mes); assert.ok(r.porConsultora.length === 2);
  const eu = await call('/dashboard?mes=' + mes + '&consultora=' + ir.id, { perfil: 'operacional', bitrixId: '7' }); assert.equal(eu.escopoProprio, true); assert.ok(eu.porConsultora.every(x => x.id === mo.id)); assert.ok(eu.total < r.total);
});

test('registro da visita: resultado, relato e pendências ficam no histórico; PUT não perde campos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json'), hoje = require('../lib/rules').todayBR();
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica', 'Iris'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }], visitas: [{ data: hoje, consultora: 'Mônica', cliente: 'Domus', min: 60 }] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const [mo, ir] = api.dados().consultoras; mo.bitrixId = '7'; const v = api.dados().visitas[0]; v.modeloId = 'md_x';
  const eu = { perfil: 'operacional', bitrixId: '7', nome: 'Mônica S.' };
  await assert.rejects(call('POST', `/visitas/${v.id}/registrar`, { resultado: 'realizada', resumo: 'ok' }, eu), /Descreva/);
  await assert.rejects(call('POST', `/visitas/${v.id}/registrar`, { resultado: 'realizada', resumo: 'Conferência dos POPs', min: 5 }, eu), /entre 15/);
  await assert.rejects(call('POST', `/visitas/${v.id}/registrar`, { resultado: 'realizada', resumo: 'Conferência dos POPs' }, { perfil: 'operacional', bitrixId: '8' }), /própria/);   // outra consultora não registra
  const r = await call('POST', `/visitas/${v.id}/registrar`, { resultado: 'realizada', resumo: 'Conferência dos POPs e orientação de higienização', pendencias: 'Enviar rótulos até sexta', min: 150, obs: 'cliente satisfeito' }, eu);
  assert.equal(r.status, 'realizada'); assert.equal(r.min, 150); assert.equal(r.registros.length, 1); assert.equal(r.registros[0].por, 'Mônica S.'); assert.equal(r.registros[0].pendencias, 'Enviar rótulos até sexta'); assert.equal(r.obs, 'cliente satisfeito');
  const e = await call('PUT', `/visitas/${v.id}`, { obs: 'ajuste' }, { perfil: 'admin' }); assert.equal(e.modeloId, 'md_x'); assert.equal(e.registros.length, 1);   // editar não apaga o registro nem o vínculo com a recorrência
  const f = await call('POST', `/visitas/${v.id}/registrar`, { resultado: 'faltou', resumo: 'Cliente ausente, loja fechada' }, { perfil: 'admin' }); assert.equal(f.status, 'faltou'); assert.equal(f.registros.length, 2);
});

test('cadastro único: edita no app (grava no Bitrix24), traz o que mudou no Bitrix24 e consulta a Receita', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json'), bitrix = fakeBitrix(), orig = bitrix.call.bind(bitrix);
  bitrix.call = async (m, p) => { if (m === 'crm.company.update') { bitrix.calls.push([m, p]); const e = bitrix.empresas.find(x => x.ID === String(p.id)); for (const [k, v] of Object.entries(p.fields)) e[k] = k === 'TITLE' ? v : v; return { result: true }; } if (m === 'crm.company.get') return { result: { ID: p.id, EMAIL: [{ ID: '9', VALUE: 'velho@x.com' }] } }; return orig(m, p); };
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }, { nome: 'Outro', empresaBitrixId: '' }], visitas: [] }));
  const cnpjApi = { cnpjValido: require('../lib/cnpj').cnpjValido, consultar: async c => { if (!require('../lib/cnpj').cnpjValido(c)) throw Object.assign(new Error('CNPJ inválido.'), { status: 400 }); return { cnpj: c, razao: 'DOMUS FOOD SERVICE LTDA', fantasia: 'Domus', cidade: 'Santos', uf: 'SP', cep: '11000000', bairro: 'Centro' }; } };
  const api = createCronApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), cnpjApi, store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { perfil: 'admin' })).json; };
  const [dom, outro] = api.dados().clientes; dom.empresaBitrixId = '1';
  const rf = await call('POST', '/clientes/consultar-cnpj', { cnpj: '11.222.333/0001-81' }); assert.equal(rf.razao, 'DOMUS FOOD SERVICE LTDA');
  await assert.rejects(call('POST', '/clientes/consultar-cnpj', { cnpj: '123' }), /CNPJ inválido/);
  await assert.rejects(call('PUT', `/clientes/${dom.id}/cadastro`, { cnpj: '11111111111111' }), /CNPJ inválido/);
  const r = await call('PUT', `/clientes/${dom.id}/cadastro`, { cnpj: '11.222.333/0001-81', cidade: 'Guarujá', uf: 'sp', email: 'novo@domus.com' });
  assert.equal(r.gravadoNoBitrix, true); const up = bitrix.calls.filter(c => c[0] === 'crm.company.update').pop()[1].fields;
  assert.equal(up.UF_CNPJ, '11.222.333/0001-81'); assert.equal(up.UF_CID, 'Guarujá'); assert.equal(up.EMAIL[0].ID, '9'); assert.equal(up.EMAIL[0].VALUE, 'novo@domus.com'); assert.ok(!('UF_UF' in up));   // só o que mudou; reaproveita o e-mail existente
  assert.equal(api.dados().clientes[0].cidade, 'Guarujá');
  await assert.rejects(call('PUT', `/clientes/${outro.id}/cadastro`, { nome: 'domus' }), /Já existe outro cliente/);
  bitrix.empresas[0].UF_CID = 'Praia Grande'; bitrix.empresas[0].TITLE = 'Domus Food Service SA';   // alguém mudou no Bitrix24
  const sim = await call('POST', '/clientes/sincronizar-dados', {}); assert.equal(sim.simulacao, true); assert.ok(sim.alterados >= 1); assert.equal(api.dados().clientes[0].cidade, 'Guarujá');
  await call('POST', '/clientes/sincronizar-dados', { simular: false }); assert.equal(api.dados().clientes[0].cidade, 'Praia Grande'); assert.equal(api.dados().clientes[0].nome, 'Domus Food Service SA');
});

test('geração automática não duplica: excluída/movida não volta, 1 visita por cliente na semana, só recorrências automáticas, limpeza do gerador antigo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json'), hoje = require('../lib/rules').todayBR();
  fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Mônica'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }, { nome: 'Alfa', empresaBitrixId: '' }], visitas: [] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user || { perfil: 'admin' })).json; };
  const D = api.dados(), [mo] = D.consultoras, [dom, alfa] = D.clientes, seg0 = K.segunda(hoje);
  await call('POST', '/visitas', { clienteId: dom.id, consultora: mo.id, data: FER.somaDias(seg0, 7 + 1), min: 120, repetir: { freq: 'semanal' } });   // terça da semana que vem, toda semana
  const lista = () => D.visitas.filter(v => v.clienteId === dom.id).sort((a, b) => a.data.localeCompare(b.data));
  const antes = lista().length; assert.ok(antes >= 4); assert.equal((await call('POST', '/modelos/gerar', { semanas: 6 })).criadas >= 0, true);
  const n1 = lista().length; assert.equal((await call('POST', '/modelos/gerar', { semanas: 6 })).criadas, 0); assert.equal(lista().length, n1);   // rodar de novo não cria nada
  const v2 = lista()[1]; await call('PUT', `/visitas/${v2.id}`, { data: FER.somaDias(v2.data, 2) });                                              // mover a visita (ter → qui)
  await call('POST', '/modelos/gerar', { semanas: 6 }); assert.equal(lista().length, n1);                                                       // não nasce outra no dia original
  const v3 = lista()[2]; await call('DELETE', `/visitas/${v3.id}`); await call('POST', '/modelos/gerar', { semanas: 6 }); assert.equal(lista().length, n1 - 1); assert.ok(!lista().some(v => v.data === v3.data));   // excluída não volta
  const porSemana = new Map(); for (const v of lista()) porSemana.set(K.segunda(v.data), (porSemana.get(K.segunda(v.data)) || 0) + 1); assert.ok([...porSemana.values()].every(n => n === 1));   // nunca duas na mesma semana
  // modelo antigo (sem "auto") não gera sozinho; ligar gera
  D.modelos.push({ id: 'md_velho', clienteId: alfa.id, consultora: mo.id, dow: 3, min: 60, freq: 'semanal', ancora: seg0, ativo: true });
  await call('POST', '/modelos/gerar', { semanas: 4 }); assert.equal(D.visitas.filter(v => v.clienteId === alfa.id).length, 0);
  await call('PUT', '/modelos/md_velho', { auto: true }); const a1 = D.visitas.filter(v => v.clienteId === alfa.id).length; assert.ok(a1 >= 3); assert.ok(D.visitas.filter(v => v.clienteId === alfa.id).every(v => v.modeloId === 'md_velho'));
  // limpeza do gerador antigo: só visitas de recorrência, futuras, agendadas, sem modelo, criadas pelo job
  const antigaId = 'vs_' + Date.UTC(2026, 10, 26).toString(36) + 'abcdef', semana = 'vs_' + Date.UTC(2026, 9, 1).toString(36) + 'abcdef', fut = FER.somaDias(hoje, 20);
  D.visitas.push({ id: antigaId, data: fut, min: 60, consultora: mo.id, clienteId: alfa.id, status: 'agendada', obs: '', origem: 'recorrencia' }, { id: semana, data: fut, min: 60, consultora: mo.id, clienteId: dom.id, status: 'agendada', obs: '', origem: 'recorrencia' }, { id: 'vs_' + Date.UTC(2026, 10, 26).toString(36) + 'ffffff', data: fut, min: 60, consultora: mo.id, clienteId: dom.id, status: 'agendada', obs: '', origem: 'manual' });
  await assert.rejects(call('POST', '/visitas/limpar-automaticas', { simular: false }, { perfil: 'operacional' }), /administrador/);
  assert.equal((await call('POST', '/visitas/limpar-automaticas', {})).removiveis, 1); const t = D.visitas.length; assert.equal((await call('POST', '/visitas/limpar-automaticas', { simular: false })).removidas, 1); assert.equal(D.visitas.length, t - 1); assert.ok(!D.visitas.some(v => v.id === antigaId) && D.visitas.some(v => v.id === semana));
});

test('semana: sábado e domingo aparecem quando há visita marcada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), seed = path.join(dir, 'seed.json'); fs.writeFileSync(seed, JSON.stringify({ consultoras: ['Iris'], clientes: [{ nome: 'Domus', empresaBitrixId: '' }], visitas: [{ data: '2026-10-10', consultora: 'Iris', cliente: 'Domus', min: 60 }] }));
  const api = createCronApi({ bitrix: fakeBitrix(), bx: createBxEmpresas({ bitrix: fakeBitrix() }), funil: createBxFunil({ bitrix: fakeBitrix() }), store: { log() {} }, dir, seedFile: seed });
  const sem = async d => { const u = new URL('http://x/api/cron/semana?data=' + d); return (await api.handle('GET', u.pathname, u, async () => ({}), { perfil: 'admin' })).json; };
  const s = await sem('2026-10-07'); assert.equal(s.total, 1); assert.deepEqual(s.dias.map(x => x.data).slice(4), ['2026-10-09', '2026-10-10']); assert.equal((await sem('2026-10-14')).dias.length, 5);
});
