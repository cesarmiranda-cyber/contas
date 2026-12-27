'use strict';
// Orçamento recusado pela parceira no Portal → o comercial tenta recuperar (crm/dominio/recusas.js e as rotas de indicacoes,
// funil e executiva): a rotina indicacoes.recusas registra cada recusa uma vez e agenda UM follow-up para o comercial do caso
// (sem ele, a diretoria) em 2 dias úteis, com o motivo; Recuperado volta o caso a "Orçamento para aprovar"; Perdido só marca;
// 15 dias sem decisão → definitivo. O caminho com o Portal de verdade está em indicacoes-ponta.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const R = require('../../lib/regras');
const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const HORA = 3600000;
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, BEATRIZ = 905, COMERCIAL = 906;
const ha = (horas, de = AGORA) => new Date(Date.parse(de) - horas * HORA).toISOString();

function relogio(inicio = AGORA) {
  let t = Date.parse(inicio);
  const r = () => new Date(t);
  r.ir = (iso) => { t = Date.parse(iso); };
  return r;
}
async function cena(t) {
  const r = relogio();
  const a = await montar({ modulos: ['indicacoes', 'funil', 'executiva'], relogio: r });
  a.relogio = r;
  t.after(() => a.fechar());
  return a;
}
const parametro = (a, k, v) => a.db.run('INSERT OR REPLACE INTO config (k, v) VALUES (?, ?)', k, JSON.stringify(v));
function ok(r, oque = '') { assert.equal(r.status, 200, `${oque} ${JSON.stringify(r.corpo)}`); return r.corpo; }
// Um orçamento recusado pela parceira (como o Portal grava: etapa, ORCSIT e o motivo no MOTENC).
function recusado(a, o = {}) {
  const { cliente = 'Ana P. Souza', motivo = 'Recusa do orçamento: Preço', comercial = COMERCIAL, recusadoHa = 2, valor = 1800, ...campos } = o;
  const id = a.f.novo('Indicações', 'Orçamento recusado', {
    TITLE: `${cliente} — Defesa`, CONTACT_ID: a.f.contato({ nome: cliente, cpf: '52998224725' }), COMPANY_ID: a.empresas['Revisa Mais Consultoria'],
    TESE: 'Defesa da empresa', ORIGEM: 'Defesa manual', ENVPOR: 'Camila Duarte <camila@revisa.test>', DATE_CREATE: ha(24 * 20),
    ORCVALOR: valor, ORCSIT: 'Recusado', MOTENC: motivo, ...(comercial ? { COMERCIAL: String(comercial) } : {}), ...campos,
  });
  a.f.negocios.get(id).MOVED_TIME = ha(recusadoHa);
  return id;
}
const recusas = (a) => a.db.all('SELECT * FROM recusas ORDER BY caso_id, id');
const followups = (a) => a.db.all('SELECT * FROM followups ORDER BY caso_id, id');

test('lerMotivo: o formato do Portal; o que não segue vira "Não informado"', () => {
  const D = require('../dominio');
  assert.deepEqual(D.recusas.lerMotivo('Recusa do orçamento: Preço'), { motivo: 'Preço', detalhe: '' });
  assert.deepEqual(D.recusas.lerMotivo('Recusa do orçamento: Outro — cliente vai negociar'), { motivo: 'Outro', detalhe: 'cliente vai negociar' });
  for (const v of ['', null, 'Reprovado pelo escritório', 'Recusa do orçamento: Caro']) assert.deepEqual(D.recusas.lerMotivo(v), { motivo: 'Não informado', detalhe: '' }, String(v));
  // o mesmo texto que o Portal grava (portal/bitrix.js)
  const P = require('../../portal/bitrix');
  assert.deepEqual(D.recusas.MOTIVOS, P.MOTIVOS_RECUSA);
  assert.equal(D.recusas.lerMotivo(P.textoDaRecusa('Prazo', 'precisa em 5 dias')).detalhe, 'precisa em 5 dias');
});

test('rotina: só com auto_followups; uma recusa e UM follow-up para o comercial em 2 dias úteis, com o motivo; sem comercial, a diretoria; não repete', async (t) => {
  const a = await cena(t);
  const c1 = recusado(a, { motivo: 'Recusa do orçamento: Outro — o cliente <b>achou</b> caro' });
  const c2 = recusado(a, { cliente: 'Bruno Lima', comercial: null, motivo: 'Reprovado à mão no Bitrix24' });
  a.f.novo('Indicações', 'Orçamento para aprovar', { TITLE: 'Outro', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], TESE: 'Defesa da empresa' });

  const desligada = await a.rotina('indicacoes.recusas');
  assert.equal(desligada.motivo, 'desligada');
  assert.deepEqual(recusas(a), []); assert.deepEqual(followups(a), []);

  parametro(a, 'auto_followups', true);
  const r = await a.rotina('indicacoes.recusas');
  assert.deepEqual(r.criadas.map((x) => x.casoId).sort(), [c1, c2].sort());
  const l = recusas(a);
  assert.deepEqual(l.map((x) => [x.caso_id, x.motivo, x.situacao, x.responsavel_id, x.valor]), [[c1, 'Outro', 'aberta', String(COMERCIAL), 180000], [c2, 'Não informado', 'aberta', String(DIRETOR), 180000]]);
  const f = followups(a);
  assert.equal(f.length, 2);
  const f1 = f.find((x) => x.caso_id === c1);
  assert.equal(f1.oque, 'Recuperar orçamento recusado');
  assert.equal(f1.quando, R.somaUteis(HOJE, 2));
  assert.equal(f1.responsavel_id, String(COMERCIAL)); assert.equal(f1.auto, 1);
  assert.match(f1.detalhe, /Motivo: Outro — o cliente <b>achou<\/b> caro/);
  assert.equal(f.find((x) => x.caso_id === c2).responsavel_id, String(DIRETOR), 'sem comercial no caso: a diretoria');

  // rodar de novo não repete nada
  const r2 = await a.rotina('indicacoes.recusas');
  assert.deepEqual([r2.criadas, r2.definitivas], [[], []]);
  assert.equal(recusas(a).length, 2); assert.equal(followups(a).length, 2);
  // a auditoria em nome da Automação
  assert.equal(a.db.all("SELECT * FROM auditoria WHERE acao = 'recusas.registrar' AND quem_id = '0'").length, 2);
});

test('agenda e funil de indicações mostram a recusa; o comercial marca Recuperado e o caso volta para a parceira aprovar', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const c = recusado(a);
  await a.rotina('indicacoes.recusas');
  const rec = recusas(a)[0];

  // Agenda de follow-up (semana: vence em 2 dias úteis)
  const ag = ok(await a.get('/api/funil/followups?periodo=semana', { usuario: COMERCIAL }));
  const item = ag.itens.find((x) => x.casoId === c);
  assert.equal(item.tipo, 'recusa');
  assert.deepEqual({ ...item.recusa, recusadoEm: undefined }, { id: rec.id, numero: rec.numero, empresa: 'Revisa Mais Consultoria', valor: 1800, motivo: 'Preço', detalhe: '', situacao: 'aberta', recusadoEm: undefined });
  // Funil de indicações: o cartão leva a recusa
  const p = ok(await a.get('/api/indicacoes/painel', { usuario: COORD_TEC }));
  const k = p.colunas.flatMap((x) => x.cartoes).find((x) => x.id === c);
  assert.deepEqual(k.recusa, { id: rec.id, motivo: 'Preço', detalhe: '', situacao: 'aberta', responsavel: 'Lúcia Andrade', followupId: rec.followup_id });
  assert.ok(!('_em' in k.recusa));
  const det = ok(await a.get(`/api/indicacoes/caso?id=${c}`, { usuario: DIRETOR }));
  assert.deepEqual(det.caso.recusa, k.recusa, 'o painel do caso traz a mesma recusa do cartão');

  // quem não decide
  assert.equal((await a.post('/api/funil/recusa', { id: rec.id, decisao: 'recuperado' }, { usuario: BEATRIZ })).status, 403, 'advogado');
  assert.equal((await a.post('/api/indicacoes/recusa', { id: rec.id, decisao: 'perdido' }, { usuario: COORD_ADM })).status, 403, 'coordenação administrativa');
  assert.equal((await a.post('/api/funil/recusa', { id: rec.id, decisao: 'talvez' }, { usuario: COMERCIAL })).status, 400);
  assert.equal((await a.post('/api/funil/recusa', { id: rec.id, decisao: 'recuperado', valor: 1500 }, { usuario: COMERCIAL })).status, 200, 'o valor não passa pela rota da agenda');
  const d = a.f.negocios.get(c);
  assert.equal(d.STAGE_ID, a.f.etapa('Indicações', 'Orçamento para aprovar'));
  assert.equal(d.UF_CRM_DX_MOTENC, '', 'o motivo da recusa sai do campo (fica no banco do CRM)');
  assert.equal(Number(String(d.UF_CRM_DX_ORCVALOR).split('|')[0]), 1800, 'o mesmo valor');
  const msg = [...a.f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === c).map((x) => x.COMMENT);
  assert.ok(msg.some((x) => x.startsWith('[Para a parceira]') && x.includes('Reenviamos o orçamento')), msg.join(' | '));
  assert.deepEqual(recusas(a).map((x) => [x.situacao, x.decidido_por_id]), [['recuperado', String(COMERCIAL)]]);
  assert.equal(followups(a)[0].status, 'feito');
  assert.equal((await a.post('/api/funil/recusa', { id: rec.id, decisao: 'perdido' }, { usuario: COMERCIAL })).status, 409, 'já decidida');
  // a parceira recusa de novo: nova entrada na etapa, nova recusa e novo follow-up
  a.relogio.ir(ha(-2));
  a.f.negocios.get(c).STAGE_ID = a.f.etapa('Indicações', 'Orçamento recusado');
  a.f.negocios.get(c).MOVED_TIME = a.relogio().toISOString();
  a.f.negocios.get(c).UF_CRM_DX_MOTENC = 'Recusa do orçamento: Prazo';
  await a.rotina('indicacoes.recusas');
  assert.deepEqual(recusas(a).map((x) => [x.motivo, x.situacao]), [['Preço', 'recuperado'], ['Prazo', 'aberta']]);
  assert.equal(followups(a).filter((x) => x.status === 'aberto').length, 1);
});

test('Perdido pelo funil de indicações; comercial não decide a recusa de outro; valor novo só da coordenação técnica e diretoria', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const c1 = recusado(a, { comercial: null });
  const c2 = recusado(a, { cliente: 'Carla Dias' });
  await a.rotina('indicacoes.recusas');
  const [r1, r2] = recusas(a);
  assert.equal((await a.post('/api/funil/recusa', { id: r1.id, decisao: 'perdido' }, { usuario: COMERCIAL })).status, 404, 'recusa da diretoria: o comercial não acha');
  assert.deepEqual(ok(await a.post('/api/indicacoes/recusa', { id: r1.id, decisao: 'perdido', nota: 'A parceira desistiu de vez.' }, { usuario: COORD_TEC })), { ok: true, situacao: 'perdido', avisos: [] });
  assert.equal(a.f.negocios.get(c1).STAGE_ID, a.f.etapa('Indicações', 'Orçamento recusado'), 'perdido não muda nada no Bitrix24');
  assert.equal(recusas(a)[0].nota, 'A parceira desistiu de vez.');
  assert.equal(followups(a).find((x) => x.caso_id === c1).status, 'feito');
  // valor novo: só pela coordenação técnica e diretoria
  assert.equal((await a.post('/api/indicacoes/recusa', { id: r2.id, decisao: 'recuperado', valor: 'abc' }, { usuario: DIRETOR })).status, 400);
  ok(await a.post('/api/indicacoes/recusa', { id: r2.id, decisao: 'recuperado', valor: '1.500,00', nota: 'Desconto combinado com a parceira.' }, { usuario: DIRETOR }));
  assert.equal(Number(String(a.f.negocios.get(c2).UF_CRM_DX_ORCVALOR).split('|')[0]), 1500);
  // Visão executiva: o bloco por motivo
  const ex = ok(await a.get('/api/executiva/painel', { usuario: DIRETOR }));
  assert.equal(ex.recusas.ligada, true);
  assert.deepEqual(ex.recusas.motivos, [{ motivo: 'Preço', total: 2, valor: 3600, aberta: 0, recuperado: 1, perdido: 1, definitivo: 0 }]);
});

test('15 dias sem recuperar: definitivo (só no CRM) e o follow-up sai da agenda; recusa já velha entra definitiva', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const c = recusado(a);
  const velho = recusado(a, { cliente: 'Dora Velha', recusadoHa: 24 * 20 });
  await a.rotina('indicacoes.recusas');
  assert.deepEqual(recusas(a).map((x) => [x.caso_id, x.situacao, x.followup_id === null]), [[c, 'aberta', false], [velho, 'definitivo', true]]);
  assert.equal(followups(a).length, 1, 'a velha não ganha follow-up');
  a.relogio.ir('2026-12-30T15:00:00.000Z');
  const r = await a.rotina('indicacoes.recusas');
  assert.deepEqual(r.definitivas.map((x) => x.casoId), [c]);
  assert.equal(recusas(a)[0].situacao, 'definitivo');
  assert.equal(followups(a)[0].status, 'cancelado');
  assert.equal(a.f.negocios.get(c).STAGE_ID, a.f.etapa('Indicações', 'Orçamento recusado'), 'o Bitrix24 não muda');
  assert.equal((await a.post('/api/indicacoes/recusa', { id: recusas(a)[0].id, decisao: 'recuperado' }, { usuario: DIRETOR })).status, 409);
  const p = ok(await a.get('/api/indicacoes/painel', { usuario: DIRETOR }));
  assert.equal(p.colunas.flatMap((x) => x.cartoes).find((x) => x.id === c).recusa.situacao, 'definitivo');
});

test('automação desligada: a diretoria e a coordenação técnica decidem direto pelo caso, e a linha da recusa nasce com a decisão', async (t) => {
  const a = await cena(t);
  const c1 = recusado(a), c2 = recusado(a, { cliente: 'Carla Dias', recusadoHa: 24 * 30 }), outro = a.f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Outro', TESE: 'Agronegócio' });
  const p = ok(await a.get('/api/indicacoes/painel', { usuario: COORD_TEC }));
  assert.equal(p.colunas.flatMap((x) => x.cartoes).find((x) => x.id === c1).recusa.situacao, 'nova');
  const pedir = (corpo, usuario) => a.post('/api/indicacoes/recusa', corpo, { usuario });
  for (const u of [COORD_ADM, COMERCIAL, BEATRIZ]) assert.equal((await pedir({ caso: c1, decisao: 'perdido' }, u)).status, 403, String(u));
  assert.equal((await pedir({ caso: 999999, decisao: 'perdido' }, DIRETOR)).status, 404);
  assert.equal((await pedir({ decisao: 'perdido' }, DIRETOR)).status, 400);
  assert.equal((await pedir({ caso: c1, decisao: 'talvez' }, DIRETOR)).status, 400);
  assert.equal((await pedir({ caso: outro, decisao: 'perdido' }, DIRETOR)).status, 409);
  assert.equal((await pedir({ caso: c2, decisao: 'recuperado', valor: 'abc' }, DIRETOR)).status, 400);
  assert.deepEqual(recusas(a), [], 'recusa do pedido não deixa linha');
  // dois cliques: uma linha só
  const [x, y] = await Promise.all([pedir({ caso: c1, decisao: 'perdido', nota: 'Desistiu.' }, COORD_TEC), pedir({ caso: c1, decisao: 'perdido', nota: 'Desistiu.' }, COORD_TEC)]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  assert.deepEqual(ok(await pedir({ caso: c2, decisao: 'recuperado', valor: '1.500,00' }, DIRETOR)), { ok: true, situacao: 'recuperado', avisos: [] });
  assert.equal(a.f.negocios.get(c2).STAGE_ID, a.f.etapa('Indicações', 'Orçamento para aprovar'));
  assert.deepEqual(recusas(a).map((l) => [l.caso_id, l.situacao, l.motivo, l.valor, l.followup_id, l.decidido_por_id]), [[c1, 'perdido', 'Preço', 180000, null, String(COORD_TEC)], [c2, 'recuperado', 'Preço', 180000, null, String(DIRETOR)]]);
  // a rotina, ligada depois, não registra de novo
  parametro(a, 'auto_followups', true);
  assert.deepEqual((await a.rotina('indicacoes.recusas')).criadas, []);
  assert.equal(recusas(a).length, 2);
});

test('Reabrir: a recusa perdida ou definitiva volta a aberta, com follow-up novo, e os 15 dias recomeçam', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const velho = recusado(a, { cliente: 'Dora Velha', recusadoHa: 24 * 20 }), motivo = 'A parceira pediu para negociar de novo.';
  await a.rotina('indicacoes.recusas');
  const { id } = recusas(a)[0];
  assert.equal(recusas(a)[0].situacao, 'definitivo');
  const pedir = (corpo, usuario) => a.post('/api/indicacoes/recusa/reabrir', corpo, { usuario });
  for (const u of [COORD_ADM, COMERCIAL, BEATRIZ]) assert.equal((await pedir({ id, motivo }, u)).status, 403, String(u));
  assert.equal((await pedir({ id, motivo: 'curto' }, DIRETOR)).status, 400);
  assert.equal((await pedir({ id: 999, motivo }, DIRETOR)).status, 404);
  assert.equal((await a.post('/api/indicacoes/recusa/reabrir', { id, motivo }, { usuario: DIRETOR, cabecalhos: { 'x-dx': null } })).status, 403, 'sem X-DX');
  assert.equal(recusas(a)[0].situacao, 'definitivo');
  assert.deepEqual(ok(await pedir({ id, motivo }, COORD_TEC)), { ok: true, situacao: 'aberta', avisos: [] });
  assert.equal((await pedir({ id, motivo }, COORD_TEC)).status, 409, 'já aberta');
  const l = recusas(a)[0];
  assert.deepEqual([l.situacao, l.decidido_em, l.responsavel_id], ['aberta', null, String(COMERCIAL)]);
  assert.deepEqual(followups(a).map((f) => [f.id, f.status, f.quando.slice(0, 10)]), [[l.followup_id, 'aberto', R.somaUteis(HOJE, 2)]]);
  assert.ok(a.db.get("SELECT 1 AS ok FROM eventos WHERE caso_id = ? AND titulo = 'Recusa do orçamento reaberta'", velho));
  await a.rotina('indicacoes.recusas');
  assert.equal(recusas(a)[0].situacao, 'aberta', 'a rotina não fecha de novo no dia seguinte');
  a.relogio.ir('2026-12-31T15:00:00.000Z');
  await a.rotina('indicacoes.recusas');
  assert.equal(recusas(a)[0].situacao, 'definitivo', '15 dias depois da reabertura, sim');
  // o caso que já saiu de "Orçamento recusado" não se reabre
  a.f.negocios.get(velho).STAGE_ID = a.f.etapa('Indicações', 'Cancelada');
  assert.equal((await pedir({ id, motivo }, DIRETOR)).status, 409);
});

test('sem ninguém cadastrado: a diretoria pelo administrador decide e reabre mesmo com colaboradores vazios', async (t) => {
  const a = await cena(t), c = recusado(a, { comercial: null });
  a.db.run('DELETE FROM colaboradores');
  parametro(a, 'auto_followups', true);
  const r = await a.rotina('indicacoes.recusas');
  assert.equal(r.falhas.length, 1); assert.deepEqual(recusas(a), []);
  const adm = { usuario: DIRETOR, papel: 'ADMIN' };
  ok(await a.post('/api/indicacoes/recusa', { caso: c, decisao: 'perdido' }, adm));
  const [l] = recusas(a);
  const reaberta = ok(await a.post('/api/indicacoes/recusa/reabrir', { id: l.id, motivo: 'A parceira pediu para negociar de novo.' }, adm));
  assert.match(reaberta.avisos[0], /sem follow-up/);
  assert.equal(recusas(a)[0].situacao, 'aberta');
});
