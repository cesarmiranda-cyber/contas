'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createDemandasApi } = require('../lib/demandasApi'), { createBxEmpresas } = require('../lib/bxEmpresas'), { createBxFunil } = require('../lib/bxFunil');
const M = require('../lib/iaMultas'), F = require('../lib/feriados'), R = require('../lib/rules'), { lerZip } = require('../lib/zip');
const hj = R.todayBR(), dia = n => F.somaDias(hj, n), AUTO = M.AUTO, DEF = M.DEFESA, url = 'https://x.com/a';
function monta(resp) {
  const avisos = [], bitrix = { enabled: true, base: 'https://x.bitrix24.com.br/rest/1/a/', call: async (m, p) => { if (m === 'im.notify.personal.add') avisos.push(p); return { result: [] }; } }, pedidos = [];
  const ia = { pronto: () => !!resp, json: async p => { pedidos.push(p); return { dados: resp[p.nome] }; } };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, ia, store: { log() {} }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'mu-')) });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u1', nome: 'Ana' })).json; };
  const novo = async (o = {}) => `/multas/negocios/${(await call('POST', '/multas/negocios', { titulo: 'Auto loja', responsavel: '9', ...o })).id}`;
  const registrado = async (c = {}) => { const D = await novo(); await call('PUT', `${D}/campos`, { orgao: 'VISA', numeroAuto: String(Math.random()).slice(2), dataCiencia: dia(-3), prazoDias: '15', ...c }); await call('POST', `${D}/link`, { nome: AUTO, url }); return D; };
  return { api, call, novo, registrado, avisos, pedidos };
}
test('multas: leitura do auto confere data, prazo e norma com o texto e nunca inventa', () => {
  const fonte = 'AUTO DE INFRAÇÃO Nº 0451/2026. Vigilância Sanitária de Exemplo. Ciência em 5 de dezembro de 2026. Prazo de 10 (dez) dias úteis para defesa. Art. 12 da Lei 100/2001: lixeira sem tampa.';
  let x = M.montaDoc({ tipo: 'auto', orgao: 'Vigilância Sanitária de Exemplo', numero: '0451/2026', dataCiencia: '2026-12-05', prazoDias: '10', prazoContagem: 'uteis', irregularidades: [{ descricao: 'Lixeira sem tampa', norma: 'Art. 12 da Lei 100/2001' }, { descricao: 'lixeira sem tampa.', norma: '' }] }, fonte, '2026-12-28');
  assert.deepEqual(x.campos, { orgao: 'Vigilância Sanitária de Exemplo', numeroAuto: '0451/2026', dataCiencia: '2026-12-05', prazoDias: '10' }); assert.equal(x.irregularidades.length, 1); assert.equal(x.conferir.length, 1); assert.match(x.conferir[0], /ÚTEIS/);
  x = M.montaDoc({ tipo: 'auto', numero: '999', dataCiencia: '2026-12-06', prazoDias: '15', irregularidades: [{ descricao: 'Lixeira sem tampa', norma: 'RDC 216/2004' }] }, fonte, '2026-12-28'); assert.equal(x.conferir.length, 4);
  x = M.montaDoc({ tipo: 'auto', dataCiencia: '2027-05-01', prazoDias: '' }, fonte, '2026-12-28'); assert.equal(x.campos.dataCiencia, undefined); assert.ok(x.conferir.some(z => /futuro/.test(z)) && x.conferir.some(z => /prazo não está/.test(z)));
  assert.equal(M.montaDoc({ tipo: 'auto', dataCiencia: '2026-02-31' }, '', '2026-12-28').campos.dataCiencia, undefined);
});
test('multas: cada etapa pede a prova da anterior; voltar é livre e o cartão não avança de novo sozinho', async () => {
  const { call, novo, registrado } = monta(null); let D = await novo(); for (const e of ['m3', 'm2', 'm4', 'm8', 'm5', 'm6']) await assert.rejects(call('POST', `${D}/mover`, { etapa: e }), /informe o órgão/, e);
  await call('PUT', `${D}/campos`, { orgao: 'VISA', numeroAuto: '7', dataCiencia: dia(-1) }); await call('POST', `${D}/link`, { nome: AUTO, url }); assert.equal((await call('GET', D)).etapa, 'm1', 'sem prazo não registra'); await assert.rejects(call('POST', `${D}/mover`, { etapa: 'm3' }), /prazo da defesa/);
  assert.equal((await call('PUT', `${D}/campos`, { prazoDias: '10' })).etapa, 'm3');
  await assert.rejects(call('PUT', `${D}/campos`, { dataCiencia: dia(1) }), /futuro/); await assert.rejects(call('PUT', `${D}/campos`, { prazoDias: '0' }), /1 a 365/); await assert.rejects(call('PUT', `${D}/campos`, { dataProtocolo: dia(-9) }), /antes da data de ciência/); assert.equal((await call('GET', D)).valores.dataCiencia, dia(-1), 'recusado não grava');
  await assert.rejects(call('POST', `${D}/mover`, { etapa: 'm5' }), /Anexe/); await call('POST', `${D}/link`, { nome: DEF, url }); assert.equal((await call('GET', D)).etapa, 'm5');
  await call('POST', `${D}/mover`, { etapa: 'm4' }); assert.equal((await call('PUT', `${D}/campos`, { procedimento: 'x' })).etapa, 'm4', 'fica onde a pessoa colocou'); assert.equal((await call('POST', `${D}/link`, { nome: DEF, url })).etapa, 'm5', 'novo comprovante avança');
  await call('POST', `${D}/mover`, { etapa: 'm1' }); assert.equal((await call('PUT', `${D}/campos`, { procedimento: 'y' })).etapa, 'm1');
  D = await registrado({ numeroAuto: 'AB-77' }); const D2 = await registrado({ numeroAuto: 'ab 77' }), n = await call('GET', D2); assert.equal(n.estadoMulta.repetidos.length, 1); assert.ok(n.notas.some(z => /já está em outro cartão/.test(z.t)));
});
test('multas: protocolada para o aviso do prazo; resposta do órgão abre outro prazo, recurso e encerramento', async () => {
  const { call, registrado, avisos } = monta(null), D = await registrado({ dataCiencia: dia(-13) }), id = D.split('/').pop(), msgs = async () => (await call('POST', '/avisar', { simular: true })).enviados.filter(x => x.id === id).map(x => x.msg), q = async () => (await call('GET', '/multas/quadro')).negocios.find(z => z.id === id);
  assert.equal((await msgs()).length, 1); await assert.rejects(call('POST', `${D}/resposta`, { resultado: 'aceita', ciencia: hj }), /Anexe/); await call('POST', `${D}/link`, { nome: DEF, url }); assert.deepEqual(await msgs(), []); assert.equal((await q()).situacao.estado, 'protocolada');
  await assert.rejects(call('POST', `${D}/mover`, { etapa: 'm6' }), /Registre a resposta/); await assert.rejects(call('POST', `${D}/resposta`, { resultado: 'negada', ciencia: hj }), /dias/);
  let n = await call('POST', `${D}/resposta`, { resultado: 'negada', ciencia: hj, dias: 5 }); assert.equal(n.prazo, dia(5)); assert.equal((await q()).situacao.dias, 5); assert.equal((await msgs()).length, 1); assert.deepEqual((await call('GET', '/multas/quadro')).conferirPrazos, []); await assert.rejects(call('POST', `${D}/mover`, { etapa: 'm6' }), /em aberto/);
  n = await call('PUT', `${D}/campos`, { prazoDias: '20' }); assert.equal(n.prazo, dia(5), 'o prazo da resposta não é trocado pelo da defesa');
  n = await call('POST', `${D}/resposta/saida`, { saida: 'recurso' }); assert.equal(n.estadoMulta.aguardando, true); assert.deepEqual(await msgs(), []);
  n = await call('POST', `${D}/resposta`, { resultado: 'penalidade', ciencia: hj, dias: 20 }); assert.equal(n.prazo, dia(20)); n = await call('DELETE', `${D}/resposta`); assert.equal(n.prazo, dia(5)); await call('POST', `${D}/resposta`, { resultado: 'penalidade', ciencia: hj, dias: 20 });
  n = await call('POST', `${D}/resposta/saida`, { saida: 'pago' }); assert.equal(n.sugestao.etapa, 'm7'); assert.equal(n.sugestao.etapaNome || 'Defesa negada, multa mantida', 'Defesa negada, multa mantida'); assert.ok(n.checklist.find(c => /Resposta do órgão/.test(c.t)).ok); assert.equal((await call('POST', `${D}/mover`, { etapa: 'm6' })).etapa, 'm6'); assert.equal(avisos.filter(a => /prazo em|VENC/.test(a.MESSAGE)).length, 0);
});
test('multas: defesa aceita sugere Resolvido, não a coluna de multa mantida', async () => {
  const { call, registrado } = monta(null), D = await registrado(); await call('POST', `${D}/link`, { nome: DEF, url }); assert.equal((await call('POST', `${D}/resposta`, { resultado: 'aceita', ciencia: hj })).sugestao.etapa, 'm6');
});
test('multas: há 30 dias sem resposta o responsável é avisado uma vez por mês', async () => {
  const { call, registrado, avisos } = monta(null), D = await registrado({ dataCiencia: dia(-60), dataProtocolo: dia(-40) }); await call('POST', `${D}/link`, { nome: DEF, url }); const so = () => avisos.filter(a => /sem resposta do órgão/.test(a.MESSAGE)).length;
  await call('POST', '/avisar', { simular: false }); assert.equal(so(), 1); await call('POST', '/avisar', { simular: false }); assert.equal(so(), 1); assert.equal((await call('GET', D)).estadoMulta.foraDoPrazo, true);
});
test('multas: plano de ação com evidência, sem defesa, resolve quando tudo é concluído', async () => {
  const { call, registrado } = monta(null), D = await registrado({ defesa: M.SEM_DEFESA }); let n = await call('POST', `${D}/plano`, { itens: [{ texto: 'Lixeira sem tampa', norma: 'Art. 12' }, { texto: 'lixeira sem tampa.' }, { texto: 'Piso quebrado' }] }); assert.equal(n.multa.itens.length, 2); assert.equal(n.sugestao.etapa, 'm4');
  const [a, b] = n.multa.itens; await assert.rejects(call('PUT', `${D}/plano/${a.id}`, { feito: true }), /o que foi feito/); assert.equal((await call('GET', D)).multa.itens[0].feito, false); await call('PUT', `${D}/plano/${a.id}`, { acao: 'Trocar a lixeira', responsavel: 'Gerente', prazo: dia(2) }); n = await call('PUT', `${D}/plano/${b.id}`, { acao: 'Trocar o piso' }); await assert.rejects(call('PUT', `${D}/plano/${b.id}`, { prazo: '31/12' }), /Data inválida/);
  const av = (await call('POST', '/avisar', { simular: true })).enviados.map(x => x.msg); assert.ok(av.some(m => /Trocar a lixeira.*vence em 2 dia/.test(m)), JSON.stringify(av));
  await assert.rejects(call('POST', `${D}/plano/${a.id}/evidencia`, { arquivo: 'x.exe', dados: Buffer.from('MZ....').toString('base64') }), /JPG ou PNG/); n = await call('POST', `${D}/plano/${a.id}/evidencia`, { arquivo: 'foto.png', dados: Buffer.from('\x89PNG\r\n\x1a\n0000', 'latin1').toString('base64') }); const ev = n.multa.itens[0].evidencias[0]; assert.equal((await call('GET', `${D}/evidencia/${ev.aid}`)).mime, 'image/png');
  await call('POST', `${D}/mover`, { etapa: 'm5' }); await assert.rejects(call('POST', `${D}/mover`, { etapa: 'm6' }), /Conclua todos/); let p = (await call('GET', `${D}/pendencias`)).itens; assert.equal(p.filter(z => z.marcado).length, 2);
  await call('PUT', `${D}/plano/${a.id}`, { feito: true }); n = await call('PUT', `${D}/plano/${b.id}`, { feito: true }); assert.equal(n.estadoMulta.resolvida, true); p = (await call('GET', `${D}/pendencias`)).itens; assert.ok(p.some(z => /comprove a correção de: Piso/.test(z.texto))); assert.equal((await call('POST', `${D}/mover`, { etapa: 'm6' })).etapa, 'm6');
  await call('DELETE', `${D}/evidencia/${ev.aid}`); n = await call('DELETE', `${D}/plano/${a.id}`); assert.equal(n.multa.itens.length, 1);
});
test('multas: IA sugere ações só onde está vazio e a defesa em Word marca número que não está no cartão', async () => {
  const { call, registrado, pedidos } = monta({ plano: { itens: [{ n: 1, acao: 'Instalar lixeira com pedal.', evidencia: 'foto da lixeira' }] }, defesa: { secoes: [{ n: 1, paragrafos: ['A empresa recebeu o auto.'] }, { n: 3, paragrafos: ['Conforme a Lei 9999/1999, o auto é nulo.'] }], lacunas: ['Procuração.'] }, fiscalizacao: { tipo: 'resposta', decisao: 'negada', dataCiencia: hj, prazoDias: '15' } }), D = await registrado();
  await call('POST', `${D}/plano`, { itens: [{ texto: 'Lixeira sem tampa' }] }); await call('POST', `${D}/plano`, { itens: [{ texto: 'Piso quebrado', acao: 'Trocar' }] }); let n = await call('POST', `${D}/ia/plano`); assert.equal(n.multa.itens[0].acaoIa, true); assert.equal(n.multa.itens[1].acao, 'Trocar'); assert.ok(!/Piso/.test(pedidos.at(-1).texto)); n = await call('PUT', `${D}/plano/${n.multa.itens[0].id}`, { acao: 'Instalar outra' }); assert.equal(n.multa.itens[0].acaoIa, undefined);
  const g = await call('POST', `${D}/ia/defesa`, { argumentos: 'A lixeira estava em manutenção.' }), xml = lerZip(Buffer.from(g.dados, 'base64')).find(z => z.nome === 'word/document.xml').dados.toString('utf8'); assert.equal(g.conferir, 1); for (const t of ['Defesa administrativa', 'RASCUNHO', 'CONFERIR: número que não está no cartão', 'Em andamento', 'Dos pedidos']) assert.ok(xml.includes(t), t); assert.ok(!/Dossiê técnico|Referências anexadas/.test(xml)); assert.match(pedidos.at(-1).texto, /EM ANDAMENTO/); assert.equal((await call('GET', D)).multa.argumentos, 'A lixeira estava em manutenção.');
  const r = await call('POST', `${D}/ia/ler-doc`, { arquivo: 'r.pdf', texto: 'decisão' }); assert.equal(r.decisao, 'negada'); assert.ok((await call('GET', D)).multa.leituraResposta);
  const s = monta(null), S = await s.registrado(), h = await s.call('POST', `${S}/ia/defesa`, {}); assert.match(h.aviso, /Texto padrão/); await assert.rejects(s.call('POST', `${await s.novo()}/ia/defesa`, {}), /dados do auto/);
});
