'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createCronApi } = require('../lib/cronApi'), A = require('../lib/iaAgenda'), FER = require('../lib/feriados'), K = require('../lib/cron'), hoje = require('../lib/rules').todayBR();
const adm = { perfil: 'admin', nome: 'Ana' }, monica = { perfil: 'operacional', nome: 'Mônica', bitrixId: '7' }, iris = { perfil: 'operacional', nome: 'Iris', bitrixId: '8' }, d0 = n => FER.somaDias(hoje, n);
const util = (n, passo = 1) => { let x = d0(n); while (K.dow(x) > 4 || (FER.feriados({ ano: +x.slice(0, 4), cidade: 'São Paulo', uf: 'SP', custom: [] }).get(x) || []).some(y => !y.facultativo)) x = FER.somaDias(x, passo); return x; };
function monta(visitas, { ia, config = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-')), enviados = [];
  fs.writeFileSync(path.join(dir, 'cron.json'), JSON.stringify({ consultoras: [{ id: 'm', nome: 'Mônica', bitrixId: '7' }, { id: 'i', nome: 'Iris', bitrixId: '8' }, { id: 'z', nome: 'Zoe', bitrixId: '', ativo: false }], clientes: ['A', 'B', 'C', 'D'].map((n, i) => ({ id: n, nome: 'Cliente ' + n, cidade: i < 2 ? 'Santos' : 'São Paulo', uf: 'SP' })), visitas: visitas.map((v, i) => ({ id: 'v' + (i + 1), min: 120, status: 'agendada', obs: '', consultora: 'm', clienteId: 'A', ...v })), modelos: [], feriadosCustom: [], conferencia: [], config }));
  const bitrix = { enabled: true, async call(m, p) { if (m === 'im.notify.personal.add') enviados.push(p); return { result: true }; } };
  const api = createCronApi({ bitrix, bx: { host: () => 'x' }, funil: {}, store: { log() {} }, dir, ia, gestores: () => ['10'] });
  const call = async (m, p, b, user = adm) => { const u = new URL('http://x/api/cron' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  return { api, call, enviados, v: id => api.dados().visitas.find(x => x.id === id) };
}

test('visita futura não pode ser registrada como feita, por nenhum caminho', async () => {
  const { call } = monta([{ data: d0(3) }]), re = /ainda não chegou/;
  await assert.rejects(call('POST', '/visitas/v1/registrar', { resultado: 'realizada', resumo: 'Feita ontem' }), re); await assert.rejects(call('PUT', '/visitas/v1', { status: 'realizada' }), re);
  await assert.rejects(call('POST', '/visitas', { data: d0(2), min: 60, consultora: 'm', clienteId: 'B', status: 'realizada' }), re);
  const l = await call('POST', '/visitas/lote', { ids: ['v1'], acao: 'realizada', motivo: 'Todas feitas' }); assert.equal(l.atualizadas, 0); assert.match(l.motivos[0], /não chegou/);
  assert.equal((await call('POST', '/visitas/v1/registrar', { resultado: 'cancelada', resumo: 'Cliente pediu' })).status, 'cancelada');   // cancelar antes pode
});

test('mudar a data: vencida vira remarcada, futura só anda, em todos os caminhos', async () => {
  const { call, v, api } = monta([{ data: d0(-5), hora: '09:00' }, { data: d0(5), clienteId: 'B' }, { data: d0(-3), clienteId: 'C' }, { data: d0(-2), clienteId: 'D' }]);
  const r = await call('POST', '/visitas/v1/remarcar', { data: d0(4), motivo: 'Chuva' }); assert.equal(r.remarcada, true); assert.equal(v('v1').status, 'remarcada'); assert.equal(r.hora, '09:00'); assert.match(r.obs, /Remarcada de .*Chuva/); assert.equal(v('v1').remarcadaPara, r.id);
  const f = await call('POST', '/visitas/v2/remarcar', { data: d0(6) }); assert.equal(f.id, 'v2'); assert.equal(f.remarcada, false); assert.equal(v('v2').status, 'agendada');
  const a = await call('PUT', '/visitas/v3', { data: d0(7), min: 90 }); assert.equal(a.remarcada, true); assert.equal(a.min, 90); assert.equal(v('v3').status, 'remarcada');
  const b = await call('POST', '/visitas/v4/mover', { data: d0(8), consultora: 'i' }); assert.equal(b.remarcada, true); assert.equal(b.consultora, 'i'); assert.equal(v('v4').consultora, 'm');
  await assert.rejects(call('POST', '/visitas/v1/remarcar', { data: d0(9) }), /Só dá para mudar/);
  await assert.rejects(call('POST', `/visitas/${r.id}/remarcar`, { data: d0(9) }, iris), /própria/); assert.equal(api.dados().visitas.length, 7);
});

test('não aconteceu com nova data: a falta fica registrada e nasce outra visita', async () => {
  const { call, v, api } = monta([{ data: d0(-1) }, { data: d0(10) }]);
  await assert.rejects(call('POST', '/visitas/v1/registrar', { resultado: 'faltou', resumo: 'Loja fechada', novaData: d0(10) }), /já tem visita/); assert.equal(v('v1').status, 'agendada');
  const r = await call('POST', '/visitas/v1/registrar', { resultado: 'faltou', resumo: 'Loja fechada', novaData: d0(3) }); assert.equal(r.status, 'faltou'); assert.equal(r.novaData, d0(3)); assert.equal(api.dados().visitas.length, 3); assert.equal(api.dados().visitas[2].remarcadaDe, 'v1');
});

test('lote: exige texto, marca sem relato, desfaz e respeita o que mudou depois', async () => {
  const { call, v, api } = monta([{ data: d0(-90) }, { data: d0(-2), clienteId: 'B' }, { data: d0(-2), clienteId: 'C', consultora: 'i' }]);
  await assert.rejects(call('POST', '/visitas/lote', { ids: ['v1'], acao: 'realizada' }), /Escreva/);
  assert.equal((await call('POST', '/visitas/lote', { ids: ['v1', 'v2', 'v3'], acao: 'realizada', motivo: 'Visitas de outubro' }, monica)).atualizadas, 2); assert.equal(v('v3').status, 'agendada');   // só as próprias
  const lt = api.dados().lotes[0]; assert.equal(v('v1').registro.lote, true); await call('POST', '/visitas/v2/registrar', { resultado: 'realizada', resumo: 'Relato de verdade' });
  await assert.rejects(call('POST', `/lotes/${lt.id}/desfazer`, {}, iris), /Só quem fez/); const u = await call('POST', `/lotes/${lt.id}/desfazer`); assert.deepEqual(u, { desfeitas: 1, mantidas: 1 });
  assert.equal(v('v1').status, 'agendada'); assert.equal(v('v1').registro, undefined); assert.equal(v('v2').registro.resumo, 'Relato de verdade'); await assert.rejects(call('POST', `/lotes/${lt.id}/desfazer`), /já foi/);
  const t = await call('POST', '/visitas/lote', { acao: 'trocar', itens: [{ id: 'v1', consultora: 'i' }] }); assert.equal(v('v1').consultora, 'i'); await call('POST', `/lotes/${t.lote}/desfazer`); assert.equal(v('v1').consultora, 'm');
  await assert.rejects(call('POST', '/visitas/lote', { acao: 'trocar', itens: [{ id: 'v1', consultora: 'z' }] }), /inativa/); await assert.rejects(call('POST', '/visitas/lote', { acao: 'trocar', itens: [{ id: 'v1', consultora: 'i' }] }, monica), /própria/);
  const s = await call('POST', '/sugestoes', { ids: ['v1', 'v3'] }), n0 = api.dados().visitas.length, m = await call('POST', '/visitas/lote', { acao: 'remarcar', itens: s.itens.map(x => ({ id: x.id, data: x.data })) }); assert.equal(m.atualizadas, 2); assert.equal(api.dados().visitas.length, n0 + 2);
  await call('POST', `/lotes/${m.lote}/desfazer`); assert.equal(api.dados().visitas.length, n0); assert.equal(v('v1').status, 'agendada');
});

test('atrasadas: aparecem todas, por consultora, e o quadro traz as antigas', async () => {
  const { call } = monta([{ data: d0(-200) }, { data: d0(-3), clienteId: 'B' }, { data: d0(-20), clienteId: 'C', consultora: 'i' }, { data: d0(2), clienteId: 'D' }]);
  const r = await call('GET', '/atrasadas'); assert.equal(r.total, 3); assert.equal(r.grupos[0].nome, 'Mônica'); assert.equal(r.grupos[0].mais30, 1); assert.equal(r.grupos[0].ate7, 1); assert.equal(r.grupos[1].ate30, 1);
  assert.equal((await call('GET', '/atrasadas?consultora=m', null, iris)).total, 1);   // cada uma só vê as suas
  const p = `/periodo?de=${d0(-60)}&ate=${d0(45)}`; assert.equal((await call('GET', p)).total, 3); assert.equal((await call('GET', p + '&abertas=1')).total, 4); assert.equal((await call('GET', '/bootstrap')).atrasadas, 3);
});

test('horário, carga do dia e sugestão de data', async () => {
  const dia = util(3), { call } = monta([{ data: dia, hora: '09:00' }, { data: dia, clienteId: 'B', min: 300, hora: '13:00' }, { data: d0(-1), clienteId: 'C' }]);
  await assert.rejects(call('POST', '/visitas', { data: dia, min: 60, consultora: 'm', clienteId: 'C', hora: '9h' }), /Horário/);
  const r = await call('POST', '/visitas', { data: dia, min: 90, consultora: 'm', clienteId: 'C', hora: '10:30' }); assert.ok(r.avisos.some(x => /8h30/.test(x))); assert.ok(r.avisos.some(x => /Horário junto com Cliente A/.test(x)));
  const p = await call('GET', `/periodo?de=${dia}&ate=${dia}`); assert.equal(p.cargas[`m|${dia}`], 510); assert.equal(p.itens.find(x => x.id === 'v1').conflito, true); assert.equal(p.itens.find(x => x.id === 'v2').conflito, false);
  const g = await call('GET', `/agenda-dia?consultora=m&data=${dia}&min=60&hora=08:00&clienteId=A`); assert.equal(g.visitas.length, 3); assert.ok(g.avisos.some(x => /já tem visita/.test(x)));
  const s = await call('GET', '/visitas/v3/sugestoes'); assert.equal(s.datas.length, 3); assert.ok(s.datas.every(x => x.data !== dia && K.dow(x.data) < 5 && x.data > hoje));
  const rec = await call('POST', '/visitas', { data: util(1), min: 60, consultora: 'i', clienteId: 'D', hora: '08:30', repetir: { freq: 'semanal' } }); assert.ok(rec.recorrencia.criadas >= 1); assert.ok((await call('GET', `/periodo?de=${d0(5)}&ate=${d0(40)}&cliente=D`)).itens.every(x => x.hora === '08:30'));
});

test('redistribuir: quem já atende e tem espaço cobre; sem espaço, sugere outra data', async () => {
  const dia = util(2), { call, v } = monta([{ data: dia }, { data: dia, clienteId: 'B', min: 400 }, { data: d0(-30), clienteId: 'A', consultora: 'i', status: 'realizada' }]);
  const r = await call('POST', '/redistribuir', { consultora: 'm', de: dia, ate: dia }), b = r.itens.find(x => x.id === 'v2'), a = r.itens.find(x => x.id === 'v1'); assert.equal(b.para, 'i'); assert.equal(a.para, ''); assert.ok(a.novaData > dia);   // a maior entra primeiro e enche o dia
  await assert.rejects(call('POST', '/redistribuir', { consultora: 'm', de: dia }, monica), /gestão/); assert.equal(v('v1').consultora, 'm');
});

test('avisos: hora certa, uma vez só, sem dia parado, e respeitam o liga/desliga', async () => {
  const dia = '2027-03-10', em = h => new Date(`${dia}T${h}:00-03:00`), { api, call, enviados } = monta([{ data: dia, hora: '09:00' }, { data: '2027-03-01', clienteId: 'B' }, { data: '2027-03-03', clienteId: 'C', status: 'realizada' }]);
  await api.avisar({ agora: new Date('2027-03-09T08:00:00-03:00') }); assert.equal(enviados.length, 0);   // no dia em que é instalado não envia nada
  assert.equal((await api.avisar({ agora: em('06:50') })).enviados.length, 0);
  await api.avisar({ agora: em('07:01') }); assert.deepEqual(enviados.map(x => x.USER_ID).sort(), ['10', '7']); const m = enviados.find(x => x.USER_ID === '7').MESSAGE; assert.match(m, /09:00 Cliente A/); assert.match(enviados.find(x => x.USER_ID === '10').MESSAGE, /Semana de 01\/03 a 07\/03/); assert.match(enviados.find(x => x.USER_ID === '10').MESSAGE, /1 de 2 \(50%\)/);
  await api.avisar({ agora: em('07:10') }); assert.equal(enviados.length, 2); await api.avisar({ agora: em('17:35') }); assert.equal(enviados.length, 3); assert.match(enviados[2].MESSAGE, /falta registrar 1/);
  await call('PUT', '/avisos', { manha: false, tarde: false, semanal: false, cargaDia: 360 }); assert.equal((await call('GET', '/bootstrap')).cargaDia, 360); assert.equal((await api.avisar({ agora: new Date('2027-03-15T08:00:00-03:00') })).enviados.length, 0);
  await assert.rejects(call('PUT', '/avisos', { manha: true }, monica), /administrador/); assert.ok(Array.isArray((await call('POST', '/avisos/previa')).previa)); assert.equal(enviados.length, 3);
});

test('IA: preparo, registro rápido e resumo do mês conferem o que a IA devolve', async () => {
  const mes = d0(-1).slice(0, 7), respostas = { preparo: { resumo: 'Câmara a 9 °C na última visita.', pendencias: [{ n: 1, verificar: 'Ver a tampa' }, { n: 9, verificar: 'inventada' }], atencao: ['Temperatura de 45 °C'], perguntas: [] }, registro: { resumo: 'Foram conferidos os POPs.', pendencias: [{ texto: 'Trocar a lixeira', quem: 'gerente', prazo: d0(4) }, { texto: 'Velha', quem: '', prazo: '2020-01-01' }] }, resumo_mes: { resumo: 'Duas visitas.', evolucao: 'Melhorou.', repetidos: [{ problema: 'Lixeira', visitas: [1, 2] }, { problema: 'Solta', visitas: [1, 7] }], recomendacoes: ['Trocar a lixeira'] } }, pedidos = [];
  const ia = { pronto: () => true, json: async o => { pedidos.push(o); return { dados: respostas[o.nome] }; } }, reg = r => ({ status: 'realizada', registro: { resumo: r, resultado: 'realizada' } }), nc = { id: 'n1', descricao: 'Lixeira sem tampa', acao: 'Trocar', prazo: '', local: '' };
  const { call } = monta([{ data: d0(-1), ...reg('Câmara a 9 °C'), relatorio: { nc: [nc], conformes: [], orientacoes: [], fotos: [] } }, { data: hoje }, { data: hoje, clienteId: 'B' }, { data: mes + '-01', ...reg('POPs revistos') }], { ia });
  const p = await call('POST', '/visitas/v2/ia/preparar', {}); assert.equal(p.pendencias.length, 1); assert.equal(p.pendencias[0].verificar, 'Ver a tampa'); assert.match(p.conferir[0], /45/); assert.equal((await call('POST', '/visitas/v3/ia/preparar', {})).semHistorico, true); assert.equal(pedidos.length, 1);
  const q = await call('POST', '/visitas/v2/ia/registro', { notas: 'conferi os POPs, gerente troca a lixeira' }); assert.match(q.pendencias, /Trocar a lixeira \(gerente\) até/); assert.ok(!/2020/.test(q.pendencias)); assert.ok(q.conferir.some(x => /confirme o prazo/.test(x)));
  await assert.rejects(call('POST', '/visitas/v2/ia/registro', { notas: 'conferi os POPs do cliente' }, iris), /própria/);
  const r = await call('POST', '/resumo-mes', { clienteId: 'A', mes, ia: true }); assert.equal(r.abertas.length, 1); assert.equal(r.texto.repetidos.length, r.realizadas >= 2 ? 1 : 0); await assert.rejects(call('POST', '/resumo-mes', { clienteId: 'A', mes }, iris), /própria/);
  const w = await call('POST', '/resumo-mes/doc', { clienteId: 'A', mes, resumo: 'Texto conferido', repetidos: '', evolucao: '', recomendacoes: 'Trocar' }); assert.match(w.nome, /Resumo do mês - Cliente A/); assert.equal(Buffer.from(w.dados, 'base64').slice(0, 2).toString(), 'PK'); await assert.rejects(call('POST', '/resumo-mes/doc', { clienteId: 'A', mes, resumo: '' }), /resumo/);
});
