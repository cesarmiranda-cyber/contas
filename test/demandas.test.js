'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createDemandasApi } = require('../lib/demandasApi');
const { createBxEmpresas } = require('../lib/bxEmpresas');
const { createBxFunil } = require('../lib/bxFunil');
const { createAuth, hashSenha } = require('../lib/auth');
const { createFinStore } = require('../lib/finStore');
const IA = require('../lib/conferenciaIa');
const R = require('../lib/rules');
const F = require('../lib/feriados');

const fake = () => {
  const deals = [], notif = [];
  const est = { 0: [['C0:NEW', 'Novo contato', ''], ['C0:WON', 'Ganho', 'S']], 4: [['C4:A', 'Kickoff', ''], ['C4:W', 'Entregue', 'S']], 8: [['C8:NEW', 'Aviso recebido', ''], ['C8:A', 'Plano de ação', ''], ['C8:W', 'Resolvido', 'S']], 12: [['C12:A', 'Em andamento', ''], ['C12:B', 'Aguardando cliente', ''], ['C12:W', 'Concluído', 'S']], 17: [['C17:N', 'Solicitação recebida', ''], ['C17:D', 'Entregue / Concluído', 'S']] };
  return { enabled: true, base: 'https://p.bitrix24.com.br/rest/1/x', deals, notif, async call(m, p) {
    if (m === 'crm.deal.fields') return { result: { UF_PROD: { formLabel: 'Nome do Produto' }, UF_ING: { formLabel: 'Ingredientes e quantidades (g)' }, UF_GLU: { formLabel: 'Contaminação cruzada com Glúten?', items: [{ ID: '1', VALUE: 'Sim' }, { ID: '2', VALUE: 'Não' }] }, UF_SAC: { formLabel: 'SAC' } } };
    if (m === 'crm.company.fields') return { result: { UF_C: { formLabel: 'CNPJ' } } };
    if (m === 'crm.company.list') return { result: [{ ID: '5', TITLE: 'BK Anhaia' }] };
    if (m === 'user.get') return { result: [{ ID: '10', NAME: 'Suporte', LAST_NAME: 'X' }, { ID: '11', NAME: 'Ana', LAST_NAME: 'Y' }] };
    if (m === 'crm.status.list') return { result: (est[Number(p.filter.ENTITY_ID.split('_')[2])] || []).map(([STATUS_ID, NAME, SEMANTICS]) => ({ STATUS_ID, NAME, SEMANTICS })) };
    if (m === 'crm.deal.list') return { result: deals.filter(x => String(x.CATEGORY_ID) === String(p.filter.CATEGORY_ID)) };
    if (m === 'crm.deal.get') return { result: deals.find(x => x.ID === String(p.id)) };
    if (m === 'crm.deal.add') { const id = String(900 + deals.length); deals.push({ ID: id, ...p.fields }); return { result: id }; }
    if (m === 'crm.deal.update') { Object.assign(deals.find(x => x.ID === String(p.id)), p.fields); return { result: true }; }
    if (m === 'im.notify.personal.add') { notif.push(p); return { result: 1 }; } return { result: true }; } };
};
// deixa o suplemento pronto para aprovar: fórmula dentro do limite, memorial, ordem de produção e relatório de cálculo
const FORM = (o = {}) => ({ forma: 'capsula', grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', capacidadeCapsulaMg: '500', lote: '6000', itens: [{ materiaPrima: 'Dimalato de magnésio', ativo: 'Magnésio', un: 'mg', qtd: '50', teor: '20' }], ...o });
async function preparaSupl(call, P, o) { await call('PUT', `${P}/formulacao`, FORM(o)); await call('POST', `${P}/memorial`); await call('GET', `${P}/doc/ordem`); await call('GET', `${P}/doc/memorial`); }
const JUST = 'rótulo conferido à mão pela equipe', estab = async (call, P, i = 0) => { const n = await call('GET', P); await call('PUT', `${P}/campos`, { estabilidade: n.campos[0].opcoes[i], ...(i ? { previsaoLab: '2030-01-10' } : {}) }); if (i) await call('POST', `${P}/link`, { nome: 'Protocolo de estabilidade', url: 'https://a.b/p' }); await call('POST', `${P}/link`, { nome: 'Relatório / dossiê', url: 'https://a.b/r' }); };

test('processos por funil: quadro, prazo, checklist, dupla checagem, alertas e entrada de e-mail', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), unidades = [{ bkn: '23735', empresaBitrixId: '5' }];
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => unidades }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const ana = { id: 'u1', nome: 'Ana' }, bia = { id: 'u2', nome: 'Bia' };
  // multas (geridas no app): o prazo gera alertas uma vez por marco; o Bitrix24 recebe só o resumo no funil "Serviços técnicos"
  const n = await call('POST', '/multas/negocios', { titulo: 'Defesa loja BKN 23735', empresaId: '5', prazo: F.somaDias(R.todayBR(), 6), responsavel: '11' });
  assert.equal(n.checklist.length, 5); assert.equal(n.id, 'M1'); assert.equal(bitrix.deals[0].CATEGORY_ID, 12); assert.equal(bitrix.deals[0].STAGE_ID, 'C12:A'); assert.match(bitrix.deals[0].TITLE, /^\[Multas\] Defesa/); assert.equal(bitrix.deals[0].CLOSEDATE, F.somaDias(R.todayBR(), 6));
  const q = await call('GET', '/multas/quadro'); assert.equal(q.negocios[0].empresaNome, 'BK Anhaia'); assert.equal(q.negocios[0].responsavelNome, 'Ana Y'); assert.equal(q.negocios[0].situacao.estado, 'vencendo'); assert.equal(q.etapas.length, 8);
  const av = await call('POST', '/avisar', { simular: false }); assert.equal(av.enviados.length, 1); assert.equal(bitrix.notif[0].USER_ID, '11'); assert.equal((await call('POST', '/avisar', { simular: false })).enviados.length, 1 - 1 + 0);
  await call('PUT', '/multas/negocios/M1', { prazo: F.somaDias(R.todayBR(), 2) }); assert.equal((await call('POST', '/avisar', { simular: false })).enviados.length, 1);   // outro marco
  assert.equal(bitrix.deals[0].CLOSEDATE, F.somaDias(R.todayBR(), 2));
  await assert.rejects(call('POST', '/multas/negocios/M1/mover', { etapa: 'm6' }), /informe o órgão/); await call('PUT', '/multas/negocios/M1/campos', { orgao: 'VISA', numeroAuto: 'A1', dataCiencia: R.todayBR() }); for (const nome of ['Auto de infração / notificação', 'Defesa protocolada (comprovante)']) await call('POST', '/multas/negocios/M1/link', { nome, url: 'https://a.b/c' });
  await assert.rejects(call('POST', '/multas/negocios/M1/mover', { etapa: 'm6' }), /Registre a resposta/); await call('POST', '/multas/negocios/M1/resposta', { resultado: 'aceita', ciencia: R.todayBR() }); await call('POST', '/multas/negocios/M1/mover', { etapa: 'm6' }); assert.equal(bitrix.deals[0].STAGE_ID, 'C12:W'); assert.equal((await call('POST', '/avisar', { simular: false })).enviados.length, 0);   // resolvida não alerta
  // rotulagem: passo a passo com regras
  const r = await call('POST', '/rotulagem/negocios', { titulo: 'Rótulo Granola', empresaId: '5' }); assert.equal(r.checklist.length, 10); assert.equal(r.etapa, 'r1'); assert.equal(r.documentos.length, 7);
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r4' }), /Enquadramento regulatório/);   // precisa definir o enquadramento antes do relatório
  await assert.rejects(call('PUT', `/rotulagem/negocios/${r.id}/campos`, { enquadramento: 'qualquer coisa' }), /Valor inválido/);
  const camp = (await call('GET', `/rotulagem/negocios/${r.id}`)).campos.find(c => c.k === 'enquadramento'); await call('PUT', `/rotulagem/negocios/${r.id}/campos`, { enquadramento: camp.opcoes[1] });
  assert.equal((await call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r4' })).etapa, 'r4');
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r7' }), /Dupla checagem/);
  await call('POST', `/rotulagem/negocios/${r.id}/aprovacao`, { decisao: 'aprovado' }, ana); await call('POST', `/rotulagem/negocios/${r.id}/aprovacao`, { decisao: 'aprovado' }, ana);
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r7' }), /há 1/);   // a mesma pessoa duas vezes não vale
  await call('POST', `/rotulagem/negocios/${r.id}/aprovacao`, { decisao: 'aprovado', nota: 'ok' }, bia);
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r7' }), /Versão da arte aprovada/);
  await call('PUT', `/rotulagem/negocios/${r.id}/campos`, { versaoAprovada: 'arte_v3_2026-11-09.pdf' });
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r7' }), /Nunca aprovar um rótulo com pendências/);   // sem conferência das correções
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/rodada`, { resultado: 'pendencias', texto: '' }), /Descreva as pendências/);
  await call('POST', `/rotulagem/negocios/${r.id}/rodada`, { resultado: 'pendencias', texto: 'Falta a lupa frontal de sódio' }, ana);
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r7' }), /Nunca aprovar/);   // a última rodada ainda tem pendência
  const r2 = await call('POST', `/rotulagem/negocios/${r.id}/rodada`, { resultado: 'ok' }, ana); assert.deepEqual(r2.rodadas.map(x => x.resultado), ['pendencias', 'ok']);
  assert.equal((await call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r7' })).etapa, 'r7');
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r8' }), /Arte final aprovada/);   // arquivamento exige a aprovação e o e-mail guardados
  await call('POST', `/rotulagem/negocios/${r.id}/link`, { nome: 'Arte final aprovada', url: 'https://drive.google.com/a' }); await call('POST', `/rotulagem/negocios/${r.id}/link`, { nome: 'E-mail de aprovação final', url: 'https://drive.google.com/b' });
  assert.equal((await call('POST', `/rotulagem/negocios/${r.id}/mover`, { etapa: 'r8' })).etapaNome, 'Concluído e arquivado'); assert.equal((await call('GET', `/rotulagem/negocios/${r.id}`)).documentos.filter(x => x.url).length, 2);
  await call('POST', `/rotulagem/negocios/${r.id}/aprovacao`, { decisao: 'reprovado', nota: 'vírgula errada' }, bia);   // reprovou: zera as aprovações
  assert.equal((await call('GET', `/rotulagem/negocios/${r.id}`)).aprovadoresValidos, 0);
  const ck = await call('PUT', `/rotulagem/negocios/${r.id}/checklist/0`, { ok: true }, ana); assert.equal(ck.checklist[0].ok, true); assert.equal(ck.checklist[0].por, 'Ana');
  await assert.rejects(call('POST', `/rotulagem/negocios/${r.id}/link`, { url: 'javascript:alert(1)' }), /Link inválido/); assert.equal((await call('POST', `/rotulagem/negocios/${r.id}/link`, { url: 'https://drive.google.com/x', nome: 'Pasta' })).links.length, 3);
  // suplementos: 7 etapas reais, estabilidade e protocolo obrigatórios, 5 documentos + comprovante
  const sp = await call('POST', '/suplementos/negocios', { titulo: 'Suplemento Whey', empresaId: '5' }); assert.equal(sp.checklist.length, 10); assert.equal((await call('GET', '/suplementos/quadro')).etapas.length, 8);
  await assert.rejects(call('POST', `/suplementos/negocios/${sp.id}/mover`, { etapa: 's6' }), /Dupla checagem/);
  await call('PUT', `/suplementos/negocios/${sp.id}/campos`, { estabilidade: sp.campos[0].opcoes[1] });
  await assert.rejects(call('POST', `/suplementos/negocios/${sp.id}/mover`, { etapa: 's6' }), /Dupla checagem/); await assert.rejects(call('POST', `/suplementos/negocios/${sp.id}/aprovacao`, { decisao: 'aprovado' }, ana), /Ainda não dá para aprovar/); await preparaSupl(call, `/suplementos/negocios/${sp.id}`); await assert.rejects(call('POST', `/suplementos/negocios/${sp.id}/aprovacao`, { decisao: 'aprovado', nota: JUST }, ana), /estabilidade completa/); await estab(call, `/suplementos/negocios/${sp.id}`, 1); await call('POST', `/suplementos/negocios/${sp.id}/aprovacao`, { decisao: 'aprovado', nota: JUST }, ana); await call('POST', `/suplementos/negocios/${sp.id}/aprovacao`, { decisao: 'aprovado', nota: JUST }, bia); assert.equal((await call('POST', `/suplementos/negocios/${sp.id}/mover`, { etapa: 's6' })).etapa, 's6');
  await assert.rejects(call('POST', `/suplementos/negocios/${sp.id}/mover`, { etapa: 's7' }), /Nº do protocolo/);
  await call('PUT', `/suplementos/negocios/${sp.id}/campos`, { protocoloSolicita: '25351.123456/2026-11' }); await assert.rejects(call('POST', `/suplementos/negocios/${sp.id}/mover`, { etapa: 's7' }), /Comprovante do protocolo/);
  await call('POST', `/suplementos/negocios/${sp.id}/link`, { nome: 'Comprovante do protocolo', url: 'https://drive.google.com/c' }); assert.equal((await call('POST', `/suplementos/negocios/${sp.id}/mover`, { etapa: 's7' })).etapa, 's7');
  // entrada de e-mail: token, identificação da unidade pelo BKN, sem duplicar
  await assert.rejects(api.entradaEmail({ assunto: 'x' }, 'qualquer'), /não foi ativada/);
  const { token } = await call('POST', '/solicitacoes/entrada/token'); await assert.rejects(api.entradaEmail({ assunto: 'x' }, 'errado'), /Token inválido/);
  const e = await api.entradaEmail({ assunto: 'Pedido de rótulo - BKN 23735', texto: 'Precisamos do rótulo do molho.', de: 'loja@bk.com', messageId: '<m1>' }, token); assert.equal(e.identificada, true);
  const dl = bitrix.deals.find(x => x.ID === e.id); assert.equal(dl.CATEGORY_ID, 17); assert.equal(dl.COMPANY_ID, '5'); assert.match(dl.TITLE, /BKN 23735/); assert.match(dl.COMMENTS, /loja@bk\.com/);
  assert.equal((await api.entradaEmail({ assunto: 'Pedido de rótulo - BKN 23735', messageId: '<m1>' }, token)).duplicado, true);
  assert.equal((await api.entradaEmail({ assunto: 'Dúvida geral', texto: 'sem unidade' }, token)).identificada, false);
});

test('áreas: cada pessoa só abre o que foi liberado; contratos ficam restritos', async () => {
  const auth = createAuth({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), env: { ADMIN_USER: 'a', ADMIN_HASH: await hashSenha('Inicial12345') } });
  const u = auth.liberarBitrix({ bitrixId: '7', nome: 'Ana', perfil: 'operacional', areas: ['cronograma', 'rotulagem'] }), t = (await auth.entrarBitrix({ id: '7' })).token;
  const g = (m, p) => auth.porteiro({ method: m, pathname: p, headers: { authorization: `Bearer ${t}` } });
  assert.equal(g('GET', '/api/cron/bootstrap').user.nome, 'Ana'); assert.equal(g('GET', '/api/dem/rotulagem/quadro').user.nome, 'Ana');
  assert.equal(g('GET', '/api/dem/multas/quadro').status, 403); assert.equal(g('GET', '/api/bk/unidades').status, 403); assert.equal(g('GET', '/api/car/clientes').status, 403); assert.equal(g('GET', '/api/fin/bootstrap').status, 403);
  assert.deepEqual(u.areas, ['cronograma', 'rotulagem']); await auth.atualizar(u.id, { areas: ['cronograma', 'clientes'] }, auth.listar().find(x => x.perfil === 'admin'));
  assert.equal(g('GET', '/api/car/clientes').user.nome, 'Ana'); assert.equal(g('GET', '/api/dem/rotulagem/quadro').status, 403);
  assert.throws(() => auth.liberarBitrix({ bitrixId: '8', nome: 'Bia', perfil: 'consulta', areas: ['inexistente'] }), /Área inválida/);
  assert.equal(auth.areasDe({ perfil: 'consulta' }).includes('contratos'), false); assert.equal(auth.areasDe({ perfil: 'financeiro' }).includes('contratos'), true);   // antigos: padrão por perfil
  assert.equal(auth.permite('operacional', 'POST', '/api/dem/rotulagem/negocios'), true); assert.equal(auth.permite('operacional', 'POST', '/api/dem/solicitacoes/entrada/token'), false); assert.equal(auth.permite('financeiro', 'POST', '/api/dem/avisar'), false);
});

test('serviço pontual: cobrança 50/50 em Contas a receber trava o início e a entrega até o pagamento', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), fin = createFinStore(dir); fin.empresas.add({ id: 'e1', nome: 'Nutri Mix', ativa: true });
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const n = await call('POST', '/suplementos/negocios', { titulo: 'Suplemento Whey', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`;
  await assert.rejects(call('POST', '/solicitacoes/negocios/1/cobranca', { valor: 100 }), /não usa cobrança/); await assert.rejects(call('POST', `${P}/cobranca`, { valor: 1000 }), /empresa que vai faturar/);
  await call('PUT', '/config', { empresaFaturaId: 'e1' }); await assert.rejects(call('POST', `${P}/cobranca`, { valor: 1 }), /valor total/);
  const c = await call('POST', `${P}/cobranca`, { valor: 1001, vencEntrada: '2026-11-10' });
  assert.equal(c.cobranca.entrada.valor, 500.5); assert.equal(c.cobranca.final.valor, 500.5); assert.equal(fin.receber.all().length, 2); assert.equal(fin.receber.all()[0].demandaId, n.id); assert.equal(fin.receber.all()[0].venc, '2026-11-10');
  await assert.rejects(call('POST', `${P}/cobranca`, { valor: 5 }), /já tem cobrança/);
  await assert.rejects(call('POST', `${P}/mover`, { etapa: 's2' }), /entrada de 50%/);                 // não sai da 1ª etapa sem a entrada
  const ent = fin.receber.get(c.cobranca.entrada.id); fin.receber.put({ ...ent, status: 'pago', pagoEm: '2026-11-10' });
  assert.equal((await call('POST', `${P}/mover`, { etapa: 's2' })).etapa, 's2');
  await assert.rejects(call('POST', `${P}/mover`, { etapa: 's7' }), /50% finais/);                       // não finaliza sem o final
  await call('POST', `${P}/liberar`, { qual: 'final', motivo: 'Cliente antigo, combinado por escrito' }); assert.equal((await call('GET', P)).cobranca.liberacoes.length, 1);
  await assert.rejects(call('POST', `${P}/liberar`, { qual: 'final', motivo: 'x' }), /motivo/);
  await call('PUT', `${P}/campos`, { protocoloSolicita: '123' }); await call('POST', `${P}/link`, { nome: 'Comprovante do protocolo', url: 'https://drive.google.com/c' }); await assert.rejects(call('POST', `${P}/mover`, { etapa: 's7' }), /Dupla checagem/); await preparaSupl(call, P); await estab(call, P); for (const id of ['u1', 'u2']) await call('POST', `${P}/aprovacao`, { decisao: 'aprovado', nota: JUST }, { id, nome: id }); assert.equal((await call('POST', `${P}/mover`, { etapa: 's7' })).etapa, 's7');
  await assert.rejects(call('DELETE', `${P}/cobranca`), /já paga/);
  const q = await call('GET', '/suplementos/quadro'); assert.equal(q.negocios[0].cobranca.entradaPaga, true); assert.equal(q.negocios[0].cobranca.finalPaga, false);
  const auth = createAuth({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), env: { ADMIN_USER: 'a', ADMIN_HASH: await hashSenha('Inicial12345') } });
  const u9 = auth.liberarBitrix({ bitrixId: '9', nome: 'Sem Contas', perfil: 'financeiro', areas: ['cronograma'] }), t9 = (await auth.entrarBitrix({ id: '9' })).token, g9 = (m, p) => auth.porteiro({ method: m, pathname: p, headers: { authorization: `Bearer ${t9}` } });
  for (const p of ['/api/state', '/api/clientes', '/api/dashboard', '/api/links', '/api/carteiras', '/api/assinaturas']) assert.equal(g9('GET', p).status, 403, p);   // motor antigo de cobrança é da área Contas
  assert.equal(g9('GET', '/api/settings').status, 403); assert.equal(g9('GET', '/api/cron/semana').user.nome, 'Sem Contas');
  const adm = auth.listar().find(x => x.perfil === 'admin'), tAdm = (await auth.entrarBitrix({ id: adm.bitrixId || '0' }).catch(() => ({}))).token;
  assert.equal(auth.permite('operacional', 'POST', '/api/dem/rotulagem/negocios/9/liberar'), false); assert.equal(auth.permite('financeiro', 'POST', '/api/dem/rotulagem/negocios/9/liberar'), false); assert.equal(auth.permite('admin', 'POST', '/api/dem/rotulagem/negocios/9/liberar'), true); assert.equal(auth.permite('financeiro', 'POST', '/api/dem/rotulagem/negocios/9/cobranca'), true);
});

test('conferência por IA (a IA do cliente): pedido com os dados do formulário, leitura da resposta e histórico', async () => {
  const resp = IA.interpretar('1 | OK | nome confere\n2) ERRO - ordem dos ingredientes invertida (RDC 727)\nitem 3: ATENÇÃO falta ver o rótulo\n99 | ERRO | fora da lista\nlinha solta sem formato\nRESUMO: Há um erro na lista de ingredientes. Revisar o restante.');
  assert.deepEqual(resp.itens.map(i => [i.n, i.status]), [[1, 'ok'], [2, 'erro'], [3, 'atencao']]); assert.match(resp.itens[1].nota, /ordem dos ingredientes/); assert.match(resp.resumo, /erro na lista/);
  assert.equal(IA.situacao(resp.itens), 'erros'); assert.equal(IA.situacao([{ status: 'ok' }]), 'ok'); assert.equal(IA.situacao([{ status: 'ok' }, { status: 'atencao' }]), 'atencao'); assert.equal(IA.situacao([]), 'sem');
  const ped = IA.montarPedido({ titulo: 'Rótulo Granola', empresa: 'Cliente X', dados: [{ rotulo: 'Ingredientes', valor: 'Aveia 40 g' }] }); assert.match(ped, /Rótulo Granola/); assert.match(ped, /- Ingredientes: Aveia 40 g/); assert.match(ped, new RegExp(`${IA.REGRAS.length}\\. `)); assert.match(ped, /não substitui a revisão humana/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const n = await call('POST', '/rotulagem/negocios', { titulo: 'Rótulo Molho', empresaId: '5' }); await call('PUT', `/rotulagem/negocios/${n.id}/dados`, { 'nome do produto': 'Molho da casa', 'ingredientes e quantidades (g)': 'Tomate 800 g, sal 10 g', 'contaminação cruzada com glúten?': 'Não', sac: '0800 123' });
  const pe = await call('GET', `/rotulagem/negocios/${n.id}/ia/pedido`); assert.equal(pe.dados.length, 4); assert.match(pe.pedido, /Contaminação cruzada com glúten\?: Não/); assert.match(pe.pedido, /Cliente: BK Anhaia/);
  await assert.rejects(call('GET', '/multas/negocios/M1/ia/pedido'), /não tem conferência por IA/); await assert.rejects(call('POST', `/rotulagem/negocios/${n.id}/ia/resultado`, { resposta: '' }), /Cole a resposta/);
  const r = await call('POST', `/rotulagem/negocios/${n.id}/ia/resultado`, { resposta: '2 | ERRO | ordem', itens: [{ n: 2, status: 'erro', nota: 'ordem' }, { n: 1, status: 'ok' }, { n: 77, status: 'erro' }, { n: 3, status: 'qualquer' }] }, { nome: 'Ana', id: 'u1' });
  assert.equal(r.ia.length, 1); assert.equal(r.ia[0].situacao, 'erros'); assert.equal(r.ia[0].itens.length, 3); assert.equal(r.ia[0].itens.find(i => i.n === 3).status, 'atencao'); assert.equal(r.regrasIa.length, IA.REGRAS.length); assert.match(r.notas[0].t, /não substitui a dupla checagem/);
  assert.equal(r.aprovadoresValidos, 0);   // a IA nunca conta como aprovação
  const sol = await call('POST', '/solicitacoes/negocios', { titulo: 'x pedido' }); assert.equal(sol.comIa, false);
});

test('funil único "Serviços técnicos": prepara um funil vazio (simulação antes) e recusa funil com negócios de outros', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-')), chamadas = [], deals = [];
  let rows = [['NEW', 'Coleta', ''], ['A', 'Cálculo', ''], ['B', 'Enquadramento', ''], ['C', 'Layout', ''], ['W', 'Entregue', 'S'], ['L', 'Cancelado', 'F']].map(([i, n, sm], k) => ({ ID: String(100 + k), STATUS_ID: `C12:${i}`, NAME: n, SEMANTICS: sm }));
  const bitrix = { enabled: true, base: 'https://p.bitrix24.com.br/rest/1/x', async call(m, p) { chamadas.push(m);
    if (m === 'crm.dealcategory.list') return { result: [{ ID: '12', NAME: 'Rotulagem Nutricional' }] };
    if (m === 'crm.deal.list') return { result: deals };
    if (m === 'crm.status.list') return { result: rows };
    if (m === 'crm.status.update') { rows.find(r => r.ID === String(p.id)).NAME = p.fields.NAME; return { result: true }; }
    if (m === 'crm.status.delete') { rows = rows.filter(r => r.ID !== String(p.id)); return { result: true }; }
    return { result: true }; } };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix, ttl: 0 }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {})).json; };
  const sim = await call('POST', '/servicos/preparar', {}); assert.equal(sim.simulacao, true); assert.equal(sim.plano.filter(x => x.acao === 'remover etapa').length, 2); assert.ok(!chamadas.some(c => /update|delete/.test(c)));   // simulação não altera nada
  deals.push({ ID: '5', COMMENTS: 'negócio de outra pessoa' }); await assert.rejects(call('POST', '/servicos/preparar', { simular: false }), /não são do app/); deals.length = 0;
  const r = await call('POST', '/servicos/preparar', { simular: false }); assert.deepEqual(r.etapas, ['Em andamento', 'Aguardando cliente', 'Concluído', 'Cancelado']);
  assert.ok(chamadas.includes('crm.dealcategory.update'));
});

test('calculadora da tabela nutricional: arredondamento, não significativos, %VD, energia, frontal, porções e tolerância (IN 75 / RDC 429)', async () => {
  const C = require('../lib/rotulagemCalc');
  assert.deepEqual([C.arredondar(12.5, 'g'), C.arredondar(12.4, 'g'), C.arredondar(9.96, 'g'), C.arredondar(1.25, 'g'), C.arredondar(0.449, 'g'), C.arredondar(0.456, 'mg'), C.arredondar(0.0449, 'mg')], [13, 12, 10, 1.3, 0.4, 0.46, 0.04]);
  const r = C.calcular({ base: 'solido', porcao: 30, embalagem: 300, painel: 120, energia: '466', v100: { carbo: 70, acucTot: 30, acucAdic: 20, prot: 6, gordTot: 18, gordSat: 7, gordTrans: 0, fibras: 3, sodio: 650 }, lab: { sodio: 800, prot: 4, gordTot: 20 } });
  const l = k => r.linhas.find(x => x.k === k);
  assert.equal(l('carbo').vPorcao, 21); assert.equal(l('carbo').vd, 7); assert.equal(l('acucAdic').vd, 12); assert.equal(l('gordSat').vd, 11); assert.equal(l('gordTrans').ns100, true); assert.equal(l('sodio').vPorcao, 195); assert.equal(l('acucTot').vd, null);   // sem VDR: campo vazio
  assert.equal(r.energia.calculada100, 466); assert.equal(r.energia.ok, true); assert.equal(r.energia.calculadaPorcao, 140); assert.equal(r.porcoes.texto, 'Porções por embalagem: 10');
  assert.equal(r.frontal.obrigatoria, true); assert.equal(r.frontal.modeloAnexoXVII, 1); assert.equal(r.frontal.blocos, 4); assert.equal(r.frontal.ocupacaoPct, 4); assert.equal(r.frontal.areaMinCm2, 4.8); assert.deepEqual(r.frontal.fonte, { min: 9, max: 15 });
  assert.deepEqual(r.tolerancia.map(t => [t.nome, t.ok]), [['Proteínas', false], ['Gorduras totais', true], ['Sódio', false]]);
  const peq = C.calcular({ base: 'solido', porcao: 30, embalagem: 60, painel: 80, v100: { acucAdic: 20, carbo: 70, acucTot: 30, prot: 1, gordTot: 1, gordSat: 0, gordTrans: 0, fibras: 0, sodio: 10 } });
  assert.equal(peq.frontal.modeloAnexoXVII, 5); assert.equal(peq.frontal.blocos, 2); assert.equal(peq.frontal.ocupacaoPct, 3.5); assert.deepEqual(peq.frontal.fonte, { min: null, max: 9 })
  assert.equal(peq.porcoes.declarar, false);   // 60 g / 30 g = 2 porções: embalagem individual
  const liq = C.calcular({ base: 'liquido', porcao: 200, embalagem: 1000, painel: 20, v100: { acucAdic: 7.5, carbo: 10, acucTot: 9, prot: 0, gordTot: 0, gordSat: 0, gordTrans: 0, fibras: 0, sodio: 20 } });
  assert.equal(liq.frontal.obrigatoria, true); assert.equal(liq.frontal.opcional, true);   // 7,5 g/100 ml atinge o limite; painel < 35 cm² torna opcional
  assert.equal(C.calcular({ base: 'solido', v100: { acucAdic: 14.6, gordSat: 5, sodio: 590 } }).frontal.perto.length, 2);   // perto do limite: pede o valor exato
  assert.equal(C.porcoesPorEmbalagem(250, 100).texto, 'Porções por embalagem: Cerca de 3');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const n = await call('POST', '/rotulagem/negocios', { titulo: 'Granola', empresaId: '5' });
  const x = await call('POST', '/rotulagem/calculadora', { negocioId: n.id, base: 'solido', porcao: '30', v100: { carbo: '70', sodio: '650' } }, { nome: 'Ana' });
  assert.ok(x.alertas.some(a => /sem valor informado/.test(a))); const d = await call('GET', `/rotulagem/negocios/${n.id}`); assert.match(d.calculo.texto, /CONFERÊNCIA NUMÉRICA/); assert.equal(d.comCalculadora, true);
});

test('porções de referência (IN 75, Anexo V): busca por produto e utensílios', () => {
  const P = require('../lib/porcoes');
  assert.equal(P.LISTA.length, 138); assert.ok(P.GRUPOS.length === 8);
  const m = P.buscar('molho de tomate')[0]; assert.deepEqual([m.produto.slice(0, 15), m.valor, m.un, m.medida], ['Molho de tomate', 60, 'g', 'Colheres de sopa']);
  assert.equal(P.buscar('iogurte')[0].valor, 200); assert.equal(P.buscar('IOGURTE')[0].un, 'g'); assert.equal(P.buscar('refrigerante')[0].un, 'ml'); assert.equal(P.buscar('pó para gelatina')[0].qsp, true);
  assert.deepEqual(P.buscar('xyzqq'), []); assert.equal(P.UTENSILIOS.length, 6);
});


test('gestão: prioridade, cartão parado, painel por pessoa, sugestão de responsável, prazo da defesa e fechamento comercial', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-')), bitrix = fake(), fin = createFinStore(dir); fin.empresas.add({ id: 'e1', nome: 'Nutri Mix', ativa: true });
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [{ bkn: '23735', empresaBitrixId: '5' }] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  await call('PUT', '/gestao/config', { paradoDias: 3, gestorIds: ['10'], equipe: { 11: ['multas', 'rotulagem'], 10: ['suplementos'] } });
  // multas: BKN liga a empresa; ciência + prazo legal calculam o prazo da defesa
  const m = await call('POST', '/multas/negocios', { titulo: 'Auto loja Uberlândia', bkn: '23735', prioridade: 'alta', responsavel: '11' }); assert.equal(m.empresaId, '5'); assert.equal(m.prioridade, 'alta'); assert.equal(m.bkn, '23735');
  await assert.rejects(call('PUT', `/multas/negocios/${m.id}/campos`, { dataCiencia: '31/12/2026' }), /Data inválida/);
  const hj = R.todayBR(), c = await call('PUT', `/multas/negocios/${m.id}/campos`, { orgao: 'CVS', numeroAuto: '123', dataCiencia: hj, prazoDias: '10' }); assert.equal(c.prazo, F.somaDias(hj, 10));
  await assert.rejects(call('PUT', `/multas/negocios/${m.id}`, { prioridade: 'urgentíssima' }), /Prioridade inválida/); await call('PUT', `/multas/negocios/${m.id}`, { prioridade: 'baixa' }); assert.equal((await call('GET', `/multas/negocios/${m.id}`)).prioridade, 'baixa'); await call('PUT', `/multas/negocios/${m.id}`, { prioridade: 'alta' });
  // parado: cartão antigo sem movimento aparece no painel e avisa responsável e gestor uma vez
  const rot = await call('POST', '/rotulagem/negocios', { titulo: 'Rótulo parado', empresaId: '5', responsavel: '11' }); api.dados().locais[rot.id].criado = F.somaDias(hj, -9) + 'T10:00:00.000Z'; api.dados().itens[rot.id].movidoEm = F.somaDias(hj, -9) + 'T10:00:00.000Z';
  const p = await call('GET', '/gestao'); assert.equal(p.parados.length, 1); assert.equal(p.parados[0].titulo, 'Rótulo parado'); assert.ok(p.parados[0].paradoDias >= 9); assert.equal(p.pessoas.find(x => x.id === '11').abertos, 2); assert.equal(p.pessoas.find(x => x.id === '11').altas, 1);
  assert.equal(p.processos.find(x => x.chave === 'rotulagem').parados, 1);
  const av = await call('POST', '/avisar', { simular: false }); const par = bitrix.notif.filter(n => /sem movimento/.test(n.MESSAGE)); assert.deepEqual(par.map(n => n.USER_ID).sort(), ['10', '11']); assert.ok(av.enviados.some(e => /sem movimento/.test(e.msg)));
  const antes = bitrix.notif.length; await call('POST', '/avisar', { simular: false }); assert.equal(bitrix.notif.filter(n => /sem movimento/.test(n.MESSAGE)).length, 2); assert.ok(bitrix.notif.length >= antes);   // não repete no mesmo marco
  await call('POST', `/rotulagem/negocios/${rot.id}/nota`, { texto: 'retomado' }); assert.equal((await call('GET', '/gestao')).parados.length, 0);   // qualquer atividade tira da lista de parados
  // sugestão: quem tem menos carga entre quem atua no processo
  const sg = await call('GET', '/gestao/sugestao?processo=multas'); assert.deepEqual(sg.map(x => x.id), ['11']); assert.equal((await call('GET', '/gestao/sugestao?processo=suplementos'))[0].id, '10');
  // novos processos: fichas técnicas e tabela avulsa
  const fi = await call('POST', '/fichas/negocios', { titulo: 'Ficha — molho', empresaId: '5' }); assert.equal(fi.etapa, 'f1'); assert.equal(fi.documentos.length, 4); const tb = await call('POST', '/tabelas/negocios', { titulo: 'Tabela — pão', empresaId: '5' }); assert.equal(tb.comCalculadora, true); assert.equal(tb.dupla, 'Entrega ao cliente');
  await assert.rejects(call('POST', `/tabelas/negocios/${tb.id}/mover`, { etapa: 't3' }), /Como os valores nutricionais/);
  assert.equal((await call('POST', '/tabelas/calculadora', { negocioId: tb.id, base: 'solido', porcao: '30', v100: { carbo: '10' } })).linhas.length, 1);
  // questionário por processo (link guardado em Gestão)
  await assert.rejects(call('PUT', '/gestao/config', { questionarios: { fichas: 'javascript:x' } }), /Link inválido/); await call('PUT', '/gestao/config', { questionarios: { fichas: 'https://forms.example/ficha' } }); assert.equal((await call('GET', `/fichas/negocios/${fi.id}`)).questionarioUrl, 'https://forms.example/ficha');
  // fechamento comercial: negócio ganho vira cartão + cobrança de 50%; simulação não cria nada; sem classificação fica de fora
  await call('PUT', '/config', { empresaFaturaId: 'e1' });
  bitrix.deals.push({ ID: '71', CATEGORY_ID: 0, TITLE: 'Rotulagem — Padaria Sol', STAGE_ID: 'C0:WON', COMPANY_ID: '5', ASSIGNED_BY_ID: '11', OPPORTUNITY: '1200' }, { ID: '72', CATEGORY_ID: 0, TITLE: 'Consultoria mensal', STAGE_ID: 'C0:WON', COMPANY_ID: '5' }, { ID: '73', CATEGORY_ID: 0, TITLE: 'Suplemento Whey', STAGE_ID: 'C0:NEW', COMPANY_ID: '5' });
  const sim = await call('POST', '/fechamento/processar', {}); assert.equal(sim.simulacao, true); assert.deepEqual(sim.criados.map(x => [x.negocioComercial, x.processo, x.valor]), [['71', 'rotulagem', 1200]]); assert.deepEqual(sim.semClassificar.map(x => x.id), ['72']); assert.equal(Object.keys(api.dados().fechados).length, 0);
  const real = await call('POST', '/fechamento/processar', { simular: false }); assert.equal(real.criados[0].cobrado, true); assert.equal(fin.receber.all().filter(x => x.demandaProcesso === 'rotulagem' && /BK Anhaia/.test(x.descricao)).length, 2);
  assert.equal((await call('POST', '/fechamento/processar', { simular: false })).criados.length, 0);   // não duplica
  const novo = await call('GET', `/rotulagem/negocios/${real.criados[0].id}`); assert.equal(novo.origem, 'comercial'); assert.equal(novo.empresaId, '5');
});

test('formulário do site cria o cartão com as respostas; dossiê de aprovação tem selo de integridade', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  await assert.rejects(api.entradaFormulario({ processo: 'rotulagem' }, 'x'), /não foi ativada/);
  const { token } = await call('POST', '/formulario/entrada/token'); await assert.rejects(api.entradaFormulario({ processo: 'rotulagem' }, 'errado'), /Token inválido/); await assert.rejects(api.entradaFormulario({ processo: 'bk' }, token), /Processo inválido/);
  const r = await api.entradaFormulario({ processo: 'rotulagem', messageId: 'a1', empresa: { nome: 'Padaria Sol', cnpj: '11.222.333/0001-81', email: 'a@b.com' }, respostas: { 'Nome do Produto': 'Pão de queijo', 'Ingredientes e quantidades (g)': 'Polvilho 500 g', 'Contaminação cruzada com glúten?': 'Não', 'Cor da embalagem': 'azul' } }, token);
  const c = await call('GET', `/rotulagem/negocios/${r.id}`); assert.equal(c.titulo, 'Pão de queijo — Padaria Sol'); assert.equal(c.dadosIa['nome do produto'], 'Pão de queijo'); assert.equal(c.dadosIa['contaminação cruzada com glúten?'], 'Não'); assert.match(c.comentarios, /cor da embalagem: azul/); assert.match(c.comentarios, /Empresa não encontrada/); assert.equal(c.origem, 'formulario');
  assert.equal((await api.entradaFormulario({ processo: 'rotulagem', messageId: 'a1' }, token)).duplicado, true);
  await call('POST', `/rotulagem/negocios/${r.id}/aprovacao`, { decisao: 'aprovado', nota: 'ok' }, { id: 'u1', nome: 'Ana' }); await call('POST', `/rotulagem/negocios/${r.id}/rodada`, { resultado: 'ok' }, { id: 'u1', nome: 'Ana' });
  const ds = await call('GET', `/rotulagem/negocios/${r.id}/dossie`); assert.match(ds.selo, /^[0-9a-f]{64}$/); assert.equal(ds.aprovacoes[0].nome, 'Ana'); assert.equal(ds.rodadas.length, 1); assert.ok(ds.historico.length >= 2);
  const ds2 = await call('GET', `/rotulagem/negocios/${r.id}/dossie`); assert.equal(ds2.selo, ds.selo);   // mesmo conteúdo, mesmo selo
  await call('POST', `/rotulagem/negocios/${r.id}/nota`, { texto: 'nova' }); assert.notEqual((await call('GET', `/rotulagem/negocios/${r.id}/dossie`)).selo, ds.selo);
});

test('biblioteca de modelos de manuais: filtros, importação da planilha, aplicar ao cartão e aviso de norma que entra em vigor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  await assert.rejects(call('POST', '/manuais/modelos', { titulo: 'x' }), /título/); await assert.rejects(call('POST', '/manuais/modelos', { titulo: 'Manual padaria', uf: 'São Paulo' }), /sigla/); await assert.rejects(call('POST', '/manuais/modelos', { titulo: 'Manual padaria', link: 'javascript:1' }), /Link inválido/);
  const em = F.somaDias(R.todayBR(), 5);
  const imp = await call('POST', '/manuais/modelos/importar', { texto: `Título;Segmento;Atividade;UF;Município;Legislação;Link;Versão;Entra em vigor\nManual de boas práticas — padaria;Padaria;Panificação;SP;São Paulo;Portaria SMS 2619/2011;https://drive.google.com/a;v3;\nManual — restaurante de sushi;Restaurante;Comida japonesa;SP;;Nova CVS (em vigor);https://drive.google.com/b;v1;${em}\nManual indústria;Indústria;Alimentos industrializados;;;RDC 275/2002;https://drive.google.com/c;v2;\nRuim;Teste;;;;;javascript:x;;` });
  assert.equal(imp.novos, 3); assert.equal(imp.erros.length, 1); assert.match(imp.erros[0], /Linha 5/);
  assert.equal((await call('POST', '/manuais/modelos/importar', { texto: `Título;Segmento;UF;Versão\nManual indústria;Indústria;;v9` })).atualizados, 1);   // mesmo título/segmento/UF atualiza em vez de duplicar
  const todos = await call('GET', '/manuais/modelos'); assert.equal(todos.total, 3); assert.deepEqual(todos.segmentos, ['Indústria', 'Padaria', 'Restaurante']);
  assert.equal((await call('GET', '/manuais/modelos?segmento=padaria')).modelos.length, 1); assert.equal((await call('GET', '/manuais/modelos?q=sushi')).modelos[0].emVigorEm, 5); assert.equal((await call('GET', '/manuais/modelos?uf=RJ')).modelos.length, 1);   // sem UF vale para todo o país
  const m = todos.modelos.find(x => /padaria/.test(x.titulo)), n = await call('POST', '/manuais/negocios', { titulo: 'Manual — Padaria Sol', empresaId: '5' });
  const a = await call('POST', `/manuais/negocios/${n.id}/modelo`, { modeloId: m.id }); assert.ok(a.links.some(l => /Modelo base: Manual de boas práticas — padaria/.test(l.nome))); assert.equal(a.modeloBase.legislacao, 'Portaria SMS 2619/2011');
  await call('PUT', '/gestao/config', { gestorIds: ['10'] }); const av = await call('POST', '/avisar', { simular: false }); assert.ok(av.enviados.some(e => /Entra em vigor em 5 dia/.test(e.msg))); assert.ok(bitrix.notif.some(x => x.USER_ID === '10' && /Nova CVS/.test(x.MESSAGE)));
  assert.equal((await call('POST', '/avisar', { simular: false })).enviados.filter(e => /Entra em vigor/.test(e.msg)).length, 0);   // não repete o mesmo marco
});

test('qualidade do cadastro: lista o que falta e os duplicados por CNPJ e por nome', async () => {
  const { createCarteiraApi } = require('../lib/carteiraApi'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-'));
  const emp = [{ id: '1', nome: 'TR Fit', cnpj: '11222333000181', cidade: 'Santos', uf: 'SP', razao: 'TR Fit Ltda', responsavel: '10', email: 'a@a.com' }, { id: '2', nome: 'TR FIT', cnpj: '11222333000181', cidade: '', uf: '', razao: '', responsavel: '', email: '' }, { id: '3', nome: 'Sem Dados', cnpj: '', cidade: '', uf: '', razao: '', responsavel: '', email: '' }];
  const api = createCarteiraApi({ bitrix: { enabled: true, async call() { return { result: [] }; } }, bx: { listar: async () => emp, host: () => 'p.bitrix24.com.br', completar: async () => 0 }, funil: { negocios: async () => [], estagios: async () => [], camposNegocio: async () => ({}) }, store: { log() {} }, dir, cnpjApi: { cnpjValido: c => c === '11222333000181' } });
  const q = (await api.handle('GET', '/api/car/qualidade', new URL('http://x/api/car/qualidade'), async () => ({}), { perfil: 'admin' })).json;
  assert.equal(q.total, 3); assert.equal(q.resumo.semCnpj, 1); assert.equal(q.resumo.duplicados, 2); assert.deepEqual(q.duplicados.map(g => g.motivo).sort(), ['mesmo CNPJ', 'mesmo nome']); assert.deepEqual(q.itens.map(i => i.id), ['2', '3']); assert.ok(q.itens[1].problemas.includes('sem CNPJ'));
});

test('suplementos: formulação, memorial de cálculo com %VD do Anexo VIII, limites cadastrados, ordem de produção e artigos do dossiê', async () => {
  const S = require('../lib/suplementosCalc'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  assert.equal(S.VDR.length, 42); assert.equal(S.achaVdr('Vitamina B12')[0], 'Vitamina B12'); assert.equal(S.achaVdr('vitamina b1')[0], 'Tiamina'); assert.equal(S.achaVdr('Cafeína'), null);
  const n = await call('POST', '/suplementos/negocios', { titulo: 'Suplemento Mix', empresaId: '5' });
  await assert.rejects(call('PUT', `/suplementos/negocios/${n.id}/formulacao`, { grupo: 'xx', itens: [] }), /grupo populacional/); await assert.rejects(call('POST', `/suplementos/negocios/${n.id}/memorial`), /Preencha e salve/);
  await call('PUT', `/suplementos/negocios/${n.id}/formulacao`, { grupo: '19a', capsulasPorDose: '2', dosesPorDia: '1', capacidadeCapsulaMg: '500', lote: '1000', itens: [{ materiaPrima: 'Ácido ascórbico 99%', ativo: 'Vitamina C', un: 'mg', qtd: '100', teor: '99' }, { materiaPrima: 'Zinco quelato', ativo: 'Zinco', un: 'mg', qtd: '5', teor: '20' }, { materiaPrima: 'Celulose', massaMg: '150' }, { materiaPrima: 'Cafeína', ativo: 'Cafeína', un: 'mg', qtd: '100' }] });
  await assert.rejects(call('PUT', '/suplementos/limites', { ativo: 'Zinco', un: 'mg' }), /mínimo e\/ou o máximo/); await call('PUT', '/suplementos/limites', { ativo: 'Zinco', max: '8', un: 'mg', ref: 'norma de suplementos' });
  const r = await call('POST', `/suplementos/negocios/${n.id}/memorial`, {}, { nome: 'Ana' }); const m = r.memorial;
  assert.match(m.texto, /Vitamina C .*100 mg\/cápsula → 200 mg\/dose → 200 mg\/dia · %VD da dose: 200% \(VDR 100 mg\)/); assert.match(m.texto, /Zinco .*%VD da dose: 90,9%.*limite NÃO atendido/); assert.match(m.texto, /ORDEM DE PRODUÇÃO — lote de 1000 cápsulas/); assert.match(m.texto, /Ácido ascórbico 99% : ?101,01 g|Ácido ascórbico 99%: 101,01 g/);
  assert.ok(m.alertas.some(a => /Zinco: 10 mg\/dia fora do limite/.test(a))); assert.ok(!m.alertas.some(a => /Cafeína/.test(a)), 'cafeína tem limite na IN 28: sem alerta de VDR'); assert.ok(m.linhas.find(l => l.ativo === 'Cafeína').limite.ok); assert.equal(m.linhas.find(l => l.ativo === 'Vitamina C').vd, 200);
  const peq = S.memorial({ grupo: '19a', capsulasPorDose: 1, dosesPorDia: 1, capacidadeCapsulaMg: 100, itens: [{ materiaPrima: 'X', massaMg: '150' }] }); assert.ok(peq.alertas.some(a => /maior que a capacidade/.test(a)));
  assert.equal(S.memorial({ grupo: '1-3a', itens: [{ ativo: 'Potássio', un: 'g', qtd: '0.35', materiaPrima: 'KCl' }] }).linhas[0].vd, 11.7);   // 350 mg / 3.000 mg; conversão g → mg
  const a = await call('POST', '/suplementos/artigos', { ingrediente: 'Zinco', titulo: 'Zinc and immunity', link: 'https://pubmed.example/1', ano: '2020' }); await assert.rejects(call('POST', '/suplementos/artigos', { ingrediente: 'X', titulo: 'y', link: 'javascript:1' }), /Link inválido/);
  assert.equal((await call('GET', '/suplementos/artigos?q=imunity')).artigos.length, 0); assert.equal((await call('GET', '/suplementos/artigos?q=zinc')).artigos.length, 1);
  await call('POST', `/suplementos/negocios/${n.id}/artigo`, { artigoId: a.id }); assert.equal((await call('GET', `/suplementos/negocios/${n.id}`)).artigosDossie.length, 1);
  const ds = await call('GET', `/suplementos/negocios/${n.id}/dossie`); assert.match(ds.memorial.texto, /MEMORIAL DE CÁLCULO/); assert.equal(ds.artigos[0].titulo, 'Zinc and immunity');
});

test('formulário do Bitrix24: o negócio criado pelo formulário no funil Serviços técnicos vira cartão com o questionário, sem duplicar o negócio', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  bitrix.deals.push({ ID: '201', CATEGORY_ID: 12, TITLE: 'Rotulagem — Padaria Sol', STAGE_ID: 'C12:A', COMPANY_ID: '5', ASSIGNED_BY_ID: '11', COMMENTS: 'veio do formulário', UF_PROD: 'Pão de queijo', UF_ING: 'Polvilho 500 g, queijo 200 g', UF_GLU: '2' },
    { ID: '202', CATEGORY_ID: 12, TITLE: 'Contato qualquer', STAGE_ID: 'C12:A', COMMENTS: '' }, { ID: '203', CATEGORY_ID: 12, TITLE: '[Rotulagem] criado pelo app', STAGE_ID: 'C12:A', COMMENTS: 'Gerido no app Nutrimix (Rotulagem nutricional, cartão R9).' });
  const sim = await call('POST', '/formulario/importar', {}); assert.equal(sim.simulacao, true); assert.deepEqual(sim.criados.map(x => [x.negocioBitrix, x.processo, x.respostas]), [['201', 'rotulagem', 3]]); assert.deepEqual(sim.semClassificar.map(x => x.id), ['202']); assert.equal(Object.keys(api.dados().importados).length, 0);
  const n0 = bitrix.deals.length, real = await call('POST', '/formulario/importar', { simular: false }); assert.equal(real.criados.length, 1); assert.equal(bitrix.deals.length, n0);   // não cria outro negócio no Bitrix24
  const c = await call('GET', `/rotulagem/negocios/${real.criados[0].id}`); assert.equal(c.titulo, 'Rotulagem — Padaria Sol'); assert.equal(c.empresaId, '5'); assert.equal(c.responsavel, '11'); assert.equal(c.dadosIa['nome do produto'], 'Pão de queijo'); assert.equal(c.dadosIa['contaminação cruzada com glúten?'], 'Não'); assert.equal(c.origem, 'formulario-bitrix'); assert.equal(c.comentarios, 'veio do formulário');
  const dl = bitrix.deals.find(x => x.ID === '201'); assert.equal(dl.STAGE_ID, 'C12:B'); assert.equal(dl.COMMENTS, 'veio do formulário'); assert.equal(dl.TITLE, 'Rotulagem — Padaria Sol');   // espelho atualiza a etapa; não apaga o texto do cliente
  await call('POST', `/rotulagem/negocios/${c.id}/mover`, { etapa: 'r2' }); assert.equal(bitrix.deals.find(x => x.ID === '201').STAGE_ID, 'C12:A');
  assert.equal((await call('POST', '/formulario/importar', { simular: false })).criados.length, 0);   // não importa duas vezes
  assert.ok(Array.isArray((await call('GET', `/rotulagem/negocios/${c.id}/respostas`)).respostas));
  assert.equal((await call('PUT', '/gestao/config', { importarFormularios: false })).importarFormularios, false);
});


test('formulário do Bitrix24: se o cliente já tem cartão aberto do serviço, as respostas vão para ele em vez de criar outro', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fa-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {})).json; };
  const card = await call('POST', '/rotulagem/negocios', { titulo: 'Rotulagem — Padaria Sol', empresaId: '5' });   // criado no fechamento comercial
  bitrix.deals.push({ ID: '301', CATEGORY_ID: 12, TITLE: 'Rotulagem — questionário', STAGE_ID: 'C12:A', COMPANY_ID: '5', COMMENTS: '', UF_PROD: 'Granola', UF_ING: 'Aveia 400 g' });
  const sim = await call('POST', '/formulario/importar', {}); assert.equal(sim.criados[0].anexadoAo, card.id);
  const r = await call('POST', '/formulario/importar', { simular: false }); assert.equal(r.criados[0].anexadoAo, card.id); assert.equal(Object.keys(api.dados().locais).length, 1);   // nenhum cartão novo
  const c = await call('GET', `/rotulagem/negocios/${card.id}`); assert.equal(c.dadosIa['nome do produto'], 'Granola'); assert.match(c.notas.map(x => x.t).join(' '), /Questionário recebido pelo formulário/);
  assert.match(bitrix.deals.find(x => x.ID === '301').COMMENTS, /incorporadas ao cartão/); assert.equal((await call('POST', '/formulario/importar', { simular: false })).criados.length, 0);
});

test('formulário do Bitrix24: o título do negócio decide o processo (rotulagem, tabela, fichas, suplementos e multas)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {})).json; };
  const t = ['Rotulagem — A', 'Tabela nutricional — B', 'Fichas técnicas — C', 'Suplementos — D', 'Multas — E', 'Manual — F'];
  t.forEach((x, i) => bitrix.deals.push({ ID: String(400 + i), CATEGORY_ID: 12, TITLE: x, STAGE_ID: 'C12:A', COMMENTS: '' }));
  const r = await call('POST', '/formulario/importar', {}); assert.deepEqual(r.criados.map(x => x.processo), ['rotulagem', 'tabelas', 'fichas', 'suplementos', 'multas']); assert.deepEqual(r.semClassificar.map(x => x.titulo), ['Manual — F']);
});

test('solicitações criadas por formulário do Bitrix24: o BKN do título aparece no cartão', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  bitrix.deals.push({ ID: '501', CATEGORY_ID: 17, TITLE: 'BKN 23735 — pedido de rótulo', STAGE_ID: 'C17:N', COMPANY_ID: '5' });
  const u = new URL('http://x/api/dem/solicitacoes/quadro'); const q = (await api.handle('GET', u.pathname, u, async () => ({}))).json; assert.equal(q.negocios[0].bkn, '23735');
});

test('garantia nos dois sentidos: negócio apagado ou com falha é refeito; pedido sem classificação entra escolhendo o processo; abrir o processo sincroniza', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix, ttl: 0 }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {})).json; };
  const c = await call('POST', '/rotulagem/negocios', { titulo: 'Rótulo Sol', empresaId: '5' }); assert.ok(c.dealId);
  // 1) negócio apagado no Bitrix24: a sincronia recria
  bitrix.deals.splice(bitrix.deals.findIndex(x => x.ID === c.dealId), 1);
  const ver = await call('GET', '/gestao/sincronia'); assert.equal(ver.espelho.semNegocio.length, 1); assert.match(ver.espelho.semNegocio[0].motivo, /apagado/); assert.equal(bitrix.deals.length, 0);   // verificar não altera nada
  const ex = await call('POST', '/gestao/sincronia', {}); assert.equal(ex.espelho.refeitos, 1); const c2 = await call('GET', `/rotulagem/negocios/${c.id}`); assert.ok(c2.dealId); assert.equal(bitrix.deals.length, 1); assert.match(c2.notas.map(x => x.t).join(' '), /criado de novo/);
  // 2) falha anterior (sincErro) é tentada de novo
  api.dados().itens[c.id].sincErro = 'Bitrix fora do ar'; const ex2 = await call('POST', '/gestao/sincronia', {}); assert.equal(ex2.espelho.refeitos, 1); assert.equal(api.dados().itens[c.id].sincErro, ''); assert.equal(bitrix.deals.length, 1);   // atualiza o mesmo, não duplica
  // 3) pedido que não dá para classificar entra quando a equipe escolhe o processo
  bitrix.deals.push({ ID: '601', CATEGORY_ID: 12, TITLE: 'Contato do site', STAGE_ID: 'C12:A', COMPANY_ID: '5', COMMENTS: '' });
  const v2 = await call('GET', '/gestao/sincronia'); assert.deepEqual(v2.importar.semClassificar.map(x => x.id), ['601']);
  const ex3 = await call('POST', '/gestao/sincronia', { classificar: { 601: 'multas' } }); assert.equal(ex3.importar.criados[0].processo, 'multas'); assert.equal(Object.values(api.dados().locais).filter(x => x.processo === 'multas').length, 1);
  assert.equal((await call('POST', '/gestao/sincronia', { classificar: { 601: 'bk' } })).importar.criados.length, 0);   // processo inválido é ignorado
});

test('abrir o processo sincroniza: o pedido novo do formulário já aparece, e a sincronia não roda de novo em menos de 2 minutos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix, ttl: 0 }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {})).json; };
  bitrix.deals.push({ ID: '602', CATEGORY_ID: 12, TITLE: 'Rotulagem — Padaria Lua', STAGE_ID: 'C12:A', COMPANY_ID: '5', COMMENTS: '', UF_PROD: 'Pão' });
  const q = await call('GET', '/rotulagem/quadro'); assert.ok(q.negocios.some(n => n.titulo === 'Rotulagem — Padaria Lua'));
  bitrix.deals.push({ ID: '603', CATEGORY_ID: 12, TITLE: 'Rotulagem — Padaria Sol', STAGE_ID: 'C12:A', COMPANY_ID: '5', COMMENTS: '', UF_PROD: 'Bolo' });
  assert.ok(!(await call('GET', '/rotulagem/quadro')).negocios.some(n => n.titulo === 'Rotulagem — Padaria Sol'));   // dentro dos 2 minutos: espera a próxima sincronia
  await call('POST', '/gestao/sincronia', {}); assert.ok((await call('GET', '/rotulagem/quadro')).negocios.some(n => n.titulo === 'Rotulagem — Padaria Sol'));   // "Sincronizar agora" força
});

test('movimentação automática: só com prova objetiva; sugestões de um clique; regras podem ser desligadas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'au-')), bitrix = fake(), fin = createFinStore(dir); fin.empresas.add({ id: 'e1', nome: 'Nutri Mix', ativa: true });
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix, ttl: 0 }), bk: { unidades: () => [] }, fin, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  await call('PUT', '/config', { empresaFaturaId: 'e1' }); const D = api.dados();
  // 1) pagamento + questionário tiram o cartão da primeira etapa
  const r = await call('POST', '/rotulagem/negocios', { titulo: 'Rótulo Sol', empresaId: '5', responsavel: '11' }); const P = `/rotulagem/negocios/${r.id}`;
  const cb = await call('POST', `${P}/cobranca`, { valor: 1000 }); await call('PUT', `${P}/dados`, { 'nome do produto': 'Pão' });
  assert.equal((await call('POST', '/gestao/sincronia', {})).automatico.length, 0);   // questionário chegou, mas a entrada ainda não foi paga
  fin.receber.put({ ...fin.receber.get(cb.cobranca.entrada.id), status: 'pago', pagoEm: '2026-11-10' });
  const s1 = await call('POST', '/gestao/sincronia', {}); assert.deepEqual(s1.automatico.map(x => [x.id, x.para]), [[r.id, 'Conferência das informações']]); assert.equal((await call('GET', P)).etapa, 'r2'); assert.match((await call('GET', P)).notas.map(x => x.t).join(' '), /Movido automaticamente.*entrada de 50% paga/); assert.ok(bitrix.notif.some(n => /avançou sozinho/.test(n.MESSAGE)));
  assert.equal((await call('POST', '/gestao/sincronia', {})).automatico.length, 0);   // não anda duas vezes
  // 2) arte anexada ANTES de entrar na etapa não conta; só a nova depois de "Enviado ao cliente"
  await call('POST', `${P}/link`, { nome: 'Artes recebidas e corrigidas', url: 'https://drive.google.com/1' }); await call('POST', `${P}/mover`, { etapa: 'r5' });
  assert.equal((await call('POST', '/gestao/sincronia', {})).automatico.length, 0); assert.equal((await call('GET', P)).etapa, 'r5');
  await call('POST', `${P}/link`, { nome: 'Artes recebidas e corrigidas', url: 'https://drive.google.com/2' }); assert.equal((await call('GET', P)).etapa, 'r6');   // gatilho imediato ao anexar
  // 3) sugestão de um clique (não anda sozinho): aprovação final
  await call('POST', `${P}/rodada`, { resultado: 'ok' }); await call('PUT', `${P}/campos`, { versaoAprovada: 'arte_v3.pdf' }); fin.receber.put({ ...fin.receber.get(cb.cobranca.final.id), status: 'pago', pagoEm: '2026-11-12' });
  await call('POST', `${P}/aprovacao`, { decisao: 'aprovado' }, { id: 'u1', nome: 'Ana' }); await call('POST', `${P}/aprovacao`, { decisao: 'aprovado' }, { id: 'u2', nome: 'Bia' });
  const sg = await call('GET', P); assert.equal(sg.sugestao.nome, 'Aprovação final'); assert.equal(sg.etapa, 'r6'); assert.equal((await call('GET', '/rotulagem/quadro')).negocios[0].pronto, 'Aprovação final');
  assert.equal((await call('POST', '/gestao/sincronia', {})).automatico.length, 0); assert.equal((await call('GET', P)).etapa, 'r6');   // só sugere
  assert.equal((await call('POST', `${P}/mover`, { etapa: sg.sugestao.etapa })).etapa, 'r7');
  // 4) multas: dados do auto → registrado; defesa protocolada → em cumprimento de prazo
  const m = await call('POST', '/multas/negocios', { titulo: 'Auto loja' }); const M = `/multas/negocios/${m.id}`;
  await call('PUT', `${M}/campos`, { orgao: 'CVS', numeroAuto: '123', dataCiencia: R.todayBR(), prazoDias: '15' }); assert.equal((await call('GET', M)).etapa, 'm1');   // falta a cópia do auto
  await call('POST', `${M}/link`, { nome: 'Auto de infração / notificação', url: 'https://drive.google.com/a' }); assert.equal((await call('GET', M)).etapa, 'm3');
  await call('POST', `${M}/link`, { nome: 'Defesa protocolada (comprovante)', url: 'https://drive.google.com/b' }); assert.equal((await call('GET', M)).etapa, 'm5');
  // 5) regra desligada não move
  await call('PUT', '/gestao/config', { automacoes: { 'multa-registrada': false } }); const m2 = await call('POST', '/multas/negocios', { titulo: 'Auto 2' }); const M2 = `/multas/negocios/${m2.id}`;
  await call('PUT', `${M2}/campos`, { orgao: 'CVS', numeroAuto: '9', dataCiencia: R.todayBR() }); await call('POST', `${M2}/link`, { nome: 'Auto de infração / notificação', url: 'https://drive.google.com/c' }); assert.equal((await call('GET', M2)).etapa, 'm1');
  assert.equal((await call('GET', '/gestao')).config.automacoes['multa-registrada'], false); assert.ok((await call('GET', '/gestao')).regras.length >= 10);
  // 6) manuais (negócio lido direto do Bitrix24): entrada paga + questionário do manual
  bitrix.deals.push({ ID: '701', CATEGORY_ID: 4, TITLE: 'Manual — Padaria', STAGE_ID: 'C4:A', COMPANY_ID: '5', UF_CRM_MBP_ESTAB: 'Padaria Sol' });
  const mb = await call('POST', '/manuais/negocios/701/cobranca', { valor: 800 }); assert.equal((await call('POST', '/gestao/sincronia', {})).automatico.filter(x => x.processo === 'manuais').length, 0);
  fin.receber.put({ ...fin.receber.get(mb.cobranca.entrada.id), status: 'pago', pagoEm: '2026-11-10' }); const s6 = await call('POST', '/gestao/sincronia', {}); assert.deepEqual(s6.automatico.filter(x => x.processo === 'manuais').map(x => x.para), ['Entregue']); assert.equal(bitrix.deals.find(x => x.ID === '701').STAGE_ID, 'C4:W');
});

test('ficha técnica feita pela equipe: dados, Word gerado e "cliente aprovou" valem como documentos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake();
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const n = await call('POST', '/fichas/negocios', { titulo: 'Ficha comercial cacau 30%' });
  const falta = x => x.documentos.filter(d => !d.url && !d.auto).map(d => d.nome);
  assert.equal(falta(n).length, 4); assert.equal(n.pelaEquipe, true);
  const c = await call('POST', '/fichas/negocios', { titulo: 'Ficha para o cliente preencher', via: 'cliente' }); assert.ok(!c.pelaEquipe);
  const g = await call('POST', `/fichas/negocios/${n.id}/ficha-comercial`, { dados: { produto: 'Cacau 30%', cliente: 'Cliente X', alergenicos: { Soja: 'pode' } } });
  assert.match(g.nome, /Cacau 30 pct\.docx$/); assert.ok(!/%/.test(g.nome)); assert.ok(Buffer.from(g.dados, 'base64').length > 1000);
  let x = await call('GET', `/fichas/negocios/${n.id}`);
  assert.deepEqual(falta(x), ['Laudos microbiológicos', 'Aprovação do cliente (e-mail)']);
  const pdf = Buffer.from('%PDF-1.4 teste').toString('base64');
  await call('POST', `/fichas/negocios/${n.id}/ficha-comercial`, { dados: { produto: 'Cacau 30%' }, anexos: { micro: [{ nome: 'laudo.pdf', dados: pdf }] } });
  const info = await call('GET', `/fichas/negocios/${n.id}/ficha-comercial`); assert.equal(info.anexos.length, 1); assert.equal(info.anexos[0].sec, 'micro');
  const baixado = await call('GET', `/fichas/negocios/${n.id}/anexo/${info.anexos[0].id}`); assert.equal(baixado.mime, 'application/pdf'); assert.equal(Buffer.from(baixado.dados, 'base64').toString(), '%PDF-1.4 teste');
  await assert.rejects(call('POST', `/fichas/negocios/${n.id}/ficha-comercial`, { dados: { produto: 'X' }, anexos: { micro: [{ nome: 'x.exe', dados: Buffer.from('MZ').toString('base64') }] } }), /PNG, JPG ou PDF/);
  x = await call('GET', `/fichas/negocios/${n.id}`); assert.deepEqual(falta(x), ['Aprovação do cliente (e-mail)']);
  x = await call('POST', `/fichas/negocios/${n.id}/cliente-aprovou`, {}, { nome: 'Ana' });
  assert.deepEqual(falta(x), []);
});

test('pré-cadastro de cliente: cria a empresa no Bitrix24, recusa duplicada e CNPJ inválido', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), adds = [];
  const orig = bitrix.call.bind(bitrix); bitrix.call = async (m, p) => { if (m === 'crm.company.add') { adds.push(p.fields); return { result: '77' }; } return orig(m, p); };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir, cnpjApi: require('../lib/cnpj').createCnpj() });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, {})).json; };
  const r = await call('POST', '/empresas/pre-cadastro', { nome: 'Produtos da Fazenda Ltda', cidade: 'Campinas', uf: 'sp' });
  assert.equal(r.id, '77'); assert.equal(adds.length, 1); assert.match(adds[0].TITLE, /Fazenda/);
  await assert.rejects(call('POST', '/empresas/pre-cadastro', { nome: 'X' }), /mínimo de 3/);
  await assert.rejects(call('POST', '/empresas/pre-cadastro', { nome: 'Outra Empresa', cnpj: '11111111111111' }), /CNPJ inválido/);
  await assert.rejects(call('POST', '/empresas/pre-cadastro', { nome: 'BK Anhaia' }), /Já existe/);
});

test('ficha técnica: automações (empresa, logo, nutri, etapas, checklist, anteriores, Bitrix, aviso de laudo)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), chamadas = [];
  const orig = bitrix.call.bind(bitrix); bitrix.call = async (m, p) => { chamadas.push([m, p]); return orig(m, p); };
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const { lerZip } = require('../lib/zip'), midias = b64 => lerZip(Buffer.from(b64, 'base64')).filter(e => /^word\/media\//.test(e.nome)).length;
  const a = await call('POST', '/fichas/negocios', { titulo: 'Ficha A', empresaId: '5', responsavel: '10' });
  const info0 = await call('GET', `/fichas/negocios/${a.id}/ficha-comercial`); assert.equal(info0.empresa.nome, 'BK Anhaia'); assert.equal(info0.logoEmpresa, false);
  const hojeIso = R.todayBR(), em7 = F.somaDias(hojeIso, 7);
  const ga = await call('POST', `/fichas/negocios/${a.id}/ficha-comercial`, { dados: { produto: 'Cacau 30%', cliente: 'BK', edicao: '01', laudoValidade: em7, nutri: { porcaoUn: 'ml', medida: '1 colher de sopa', porcao: '10', v100: { carbo: '60', prot: '20', gordTot: '10', fibras: '30', sodio: '5', acucTot: '2', acucAdic: '0', gordSat: '5', gordTrans: '0' } } }, imagens: { logo: png } });
  assert.ok(Array.isArray(ga.alertasNutri)); assert.equal(midias(ga.dados), 1);   // o logo entrou
  const doc = lerZip(Buffer.from(ga.dados, 'base64')).find(e => e.nome === 'word/document.xml').dados.toString('utf8'); assert.match(doc, /INFORMAÇÃO NUTRICIONAL/); assert.match(doc, /Porção: 10 ml \(1 colher de sopa\)/); assert.match(doc, />100 ml</); assert.match(doc, /\*Percentual de valores diários fornecidos pela porção\./); assert.ok(!/kJ|8\.400/.test(doc), 'sem kJ');
  let x = await call('GET', `/fichas/negocios/${a.id}`); assert.equal(x.etapa, 'f4', 'gerar a ficha leva para a Revisão interna'); assert.ok(x.checklist.find(c => /Ficha técnica elaborada/.test(c.t)).ok);
  assert.equal((await call('GET', `/fichas/negocios/${a.id}/ficha-comercial`)).logoEmpresa, true);
  // segunda ficha do mesmo cliente: logo guardado entra sozinho; anteriores sugere a primeira; nova edição sobe o número
  const b = await call('POST', '/fichas/negocios', { titulo: 'Ficha B', empresaId: '5' });
  const gb = await call('POST', `/fichas/negocios/${b.id}/ficha-comercial`, { dados: { produto: 'Outro produto' } }); assert.equal(midias(gb.dados), 1);
  const ant = await call('GET', `/fichas/anteriores?negocioId=${b.id}`); assert.equal(ant.fichas[0].id, a.id); assert.equal(ant.fichas[0].mesmoCliente, true);
  assert.equal((await call('GET', `/fichas/negocios/${b.id}/ficha-anterior/${a.id}`)).proximaEdicao, '02');
  // Bitrix: anexa o último Word ao negócio
  await call('POST', `/fichas/negocios/${a.id}/enviar-bitrix`, {}); const tl = chamadas.find(([m]) => m === 'crm.timeline.comment.add'); assert.ok(tl && tl[1].fields.FILES[0][0].endsWith('.docx'));
  // aviso do laudo (7 dias)
  const av = await api.avisar(); assert.ok(av.enviados.some(e => /laudo microbiológico vence em 7 dia/.test(e.msg)), JSON.stringify(av));
  // cliente aprovou: conclui e marca o checklist
  x = await call('POST', `/fichas/negocios/${a.id}/cliente-aprovou`, {}, { nome: 'Ana' }); assert.equal(x.etapa, 'f6'); assert.ok(x.checklist.find(c => /validada por e-mail/.test(c.t)).ok);
});

test('responsáveis técnicos: só o administrador cadastra; assinatura vai para o Word da ficha', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake();
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const adm = { perfil: 'admin', nome: 'Adm' }, png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64').toString('base64');
  await assert.rejects(call('POST', '/fichas/responsaveis', { nome: 'Rafael Araújo' }, { perfil: 'editor' }), /administrador/);
  const l = await call('POST', '/fichas/responsaveis', { nome: 'Rafael Silva Araújo', crn: '79995', assinatura: png }, adm); assert.equal(l.responsaveis.length, 1); assert.equal(l.responsaveis[0].temAssinatura, true); const rid = l.responsaveis[0].id;
  const f = await call('POST', '/fichas/negocios', { titulo: 'Ficha R' });
  const g = await call('POST', `/fichas/negocios/${f.id}/ficha-comercial`, { dados: { produto: 'P', versoes: [{ versao: '01', data: '2026-12-04', alteracao: 'Emissão inicial', elaboracao: 'Nutri Mix', revisorId: rid }], aprovadores: [rid, 'inexistente'] } });
  const { lerZip } = require('../lib/zip'), ent = lerZip(Buffer.from(g.dados, 'base64')), t = ent.find(e => e.nome === 'word/document.xml').dados.toString('utf8').replace(/<[^>]+>/g, ' ');
  assert.match(t, /Rafael Silva Araújo/); assert.ok(ent.some(e => /^word\/media\//.test(e.nome)));
  const info = await call('GET', `/fichas/negocios/${f.id}/ficha-comercial`); assert.deepEqual(info.dados.aprovadores, [rid]);   // id inexistente descartado
  await call('DELETE', `/fichas/responsaveis/${rid}`, null, adm); assert.equal((await call('GET', '/fichas/responsaveis')).responsaveis.length, 0);
});

test('dossiê de aprovação em Word: linha do tempo, aprovação e selo de integridade', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake();
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const n = await call('POST', '/multas/negocios', { titulo: 'Defesa loja 12', empresaId: '5' });
  await call('POST', `/multas/negocios/${n.id}/nota`, { texto: 'Cliente enviou o auto' }, { nome: 'Ana' });
  const g = await call('GET', `/multas/negocios/${n.id}/dossie-word`), { lerZip } = require('../lib/zip');
  assert.match(g.nome, /^Dossiê de aprovação - Defesa loja 12\.docx$/);
  const t = lerZip(Buffer.from(g.dados, 'base64')).find(e => e.nome === 'word/document.xml').dados.toString('utf8').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
  assert.match(t, /Dossiê de aprovação/); assert.match(t, /Defesa loja 12/); assert.match(t, /Cliente enviou o auto/); assert.match(t, /[0-9a-f]{64}/);
});

test('ficha técnica x IN 75/2020: lupa só com limite atingido, vedação do Anexo XVI, porção do Anexo V e alegações', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake();
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const f = await call('POST', '/fichas/negocios', { titulo: 'Ficha norma' });
  const ger = (dados, nutri) => call('POST', `/fichas/negocios/${f.id}/ficha-comercial`, { dados: { produto: 'Biscoito', ...dados }, ...(nutri ? { dados: { produto: 'Biscoito', ...dados, nutri } } : {}) });
  const v100 = (o = {}) => ({ carbo: '70', acucTot: '20', acucAdic: '20', prot: '6', gordTot: '15', gordSat: '7', gordTrans: '0', fibras: '3', sodio: '650', ...o });
  // sólido: açúcar adicionado 20 ≥ 15, gordura saturada 7 ≥ 6 e sódio 650 ≥ 600 → três nutrientes; usuário marcou só um → o app corrige
  const g = await ger({ frontalLayout: 'vertical', frontalNutrientes: 'sodio' }, { porcaoUn: 'g', porcao: '30', v100: v100() });
  assert.ok(g.alertasNutri.some(a => /Ajustei os nutrientes da lupa/.test(a)));
  assert.equal((await call('GET', `/fichas/negocios/${f.id}/ficha-comercial`)).dados.frontalNutrientes, 'acucAdic,gordSat,sodio');
  // nada atinge o limite → lupa recusada
  await assert.rejects(ger({ frontalLayout: 'horizontal', frontalNutrientes: 'sodio' }, { porcaoUn: 'g', porcao: '30', v100: v100({ acucAdic: '1', acucTot: '2', gordSat: '1', sodio: '100' }) }), /nenhum nutriente atinge os limites do Anexo XV/);
  // vedada + lupa → erro; vedada sem lupa e com limites atingidos → alerta para confirmar
  await assert.rejects(ger({ frontalVedada: '4', frontalLayout: 'vertical', frontalNutrientes: 'sodio' }), /lista de vedação.*item 4/);
  assert.ok((await ger({ frontalVedada: '2' }, { porcaoUn: 'g', porcao: '30', v100: v100() })).alertasNutri.some(a => /marcado como vedado/.test(a)));
  // sem lupa escolhida, mas a calculadora exige → alerta
  assert.ok((await ger({}, { porcaoUn: 'g', porcao: '30', v100: v100() })).alertasNutri.some(a => /indica rotulagem frontal/.test(a)));
  // porção diferente da de referência (cacau em pó: 20 g)
  assert.ok((await ger({}, { porcaoUn: 'g', porcao: '10', porcaoRef: { produto: 'Cacau em pó', valor: 20, un: 'g' }, v100: v100({ acucAdic: '0', acucTot: '0', gordSat: '1', sodio: '10' }) })).alertasNutri.some(a => /diferente da porção de referência do Anexo V/.test(a)));
  // sem porção → alerta
  assert.ok((await ger({}, { porcaoUn: 'g', porcao: '', v100: v100({ gordSat: '1', sodio: '10', acucAdic: '0', acucTot: '0' }) })).alertasNutri.some(a => /Informe a porção/.test(a)));
  // alegação nutricional no texto livre
  assert.ok((await ger({ metodoUtilizacao: 'Produto rico em fibras e zero açúcar.' })).alertasNutri.some(a => /alegação nutricional/.test(a)));
});

test('ficha técnica: várias tabelas nutricionais (uma por tamanho de embalagem), com imagem e conferência de cada uma', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake();
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; };
  const f = await call('POST', '/fichas/negocios', { titulo: 'Ficha multi' });
  const v = { carbo: '60', acucTot: '2', acucAdic: '0', prot: '20', gordTot: '10', gordSat: '2', gordTrans: '0', fibras: '30', sodio: '5' };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const g = await call('POST', `/fichas/negocios/${f.id}/ficha-comercial`, { dados: { produto: 'Cacau', nutris: [
    { id: 'aaa111', rotulo: 'Embalagem de 200 g', porcaoUn: 'g', porcao: '10', embalagem: '200', v100: v },
    { id: 'bbb222', rotulo: 'Embalagem de 1 kg', porcaoUn: 'g', porcao: '10', embalagem: '1000', v100: v },
    { id: 'ccc333', rotulo: 'Embalagem de 5 kg', imagem: png },
    { id: 'ddd444', rotulo: 'Sem porção', porcaoUn: 'g', porcao: '', embalagem: '', v100: v }] } });
  const { lerZip } = require('../lib/zip'), ent = lerZip(Buffer.from(g.dados, 'base64')), t = ent.find(e => e.nome === 'word/document.xml').dados.toString('utf8').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
  assert.equal((t.match(/INFORMAÇÃO NUTRICIONAL/g) || []).length, 3);   // três tabelas calculadas
  assert.match(t, /Porções por embalagem: 20/); assert.match(t, /Porções por embalagem: 100/);
  assert.match(t, /Tabela nutricional — Embalagem de 5 kg/); assert.ok(ent.some(e => /^word\/media\//.test(e.nome)), 'imagem da 3ª tabela');
  assert.ok(g.alertasNutri.some(a => /^\[Sem porção\] Informe a porção/.test(a)), 'alerta identifica a tabela');
  const info = await call('GET', `/fichas/negocios/${f.id}/ficha-comercial`); assert.deepEqual(info.dados.nutris.map(x => x.id), ['aaa111', 'bbb222', 'ccc333', 'ddd444']); assert.equal(info.dados.nutris[2].imagem, true);
  // remover a imagem e a tabela de 1 kg
  const g2 = await call('POST', `/fichas/negocios/${f.id}/ficha-comercial`, { dados: { produto: 'Cacau', nutris: [{ id: 'aaa111', rotulo: 'Embalagem de 200 g', porcaoUn: 'g', porcao: '10', embalagem: '200', v100: v }, { id: 'ccc333', rotulo: 'Embalagem de 5 kg', imagemRem: true }] } });
  const info2 = await call('GET', `/fichas/negocios/${f.id}/ficha-comercial`); assert.deepEqual(info2.dados.nutris.map(x => x.id), ['aaa111', 'ccc333']); assert.ok(!info2.dados.nutris[1].imagem);
  assert.ok(!fs.readdirSync(path.join(dir, 'fichas-img', f.id.replace(/\W/g, ''))).some(x => /^nutri-/.test(x)), 'arquivos de imagem apagados');
});

test('suplementos: formulação por cápsula, comprimido, sachê ou líquido (ml, dose em volume, lote em litros)', () => {
  const SUP = require('../lib/suplementosCalc');
  const base = { grupo: '19a', dosesPorDia: '2', itens: [{ materiaPrima: 'Ácido ascórbico', ativo: 'Vitamina C', un: 'mg', qtd: '5', teor: '100', massaMg: '' }, { materiaPrima: 'Água purificada', ativo: '', un: 'mg', qtd: '', massaMg: '900' }] };
  const cap = SUP.memorial({ ...base, forma: 'capsula', capsulasPorDose: '2', lote: '1000' });
  assert.equal(cap.unidade, 'cápsula'); assert.equal(cap.linhas[0].porDose, 10); assert.equal(cap.ordem[0].g, 5);   // 5 mg x 1000 cápsulas = 5 g
  const liq = SUP.memorial({ ...base, forma: 'liquido', capsulasPorDose: '10', lote: '2' });   // 10 ml por dose, 2 doses por dia, lote de 2 litros
  assert.equal(liq.liquido, true); assert.equal(liq.linhas[0].porDose, 50); assert.equal(liq.linhas[0].porDia, 100);   // 5 mg/ml x 10 ml = 50 mg por dose
  assert.equal(liq.ordem[0].g, 10); assert.equal(liq.ordem[1].g, 1800); assert.equal(liq.loteTexto, '2 litro(s)');   // vitamina C 5 mg/ml x 2000 ml = 10 g; água 900 mg/ml x 2000 ml = 1.800 g
  assert.match(liq.texto, /10 ml por dose/); assert.match(liq.texto, /mg\/ml/); assert.match(liq.texto, /lote de 2 litro\(s\)/); assert.ok(!/cápsula/.test(liq.texto));
  assert.equal(SUP.memorial({ ...base, forma: 'comprimido', capsulasPorDose: '1', lote: '500' }).unidade, 'comprimido'); assert.equal(SUP.memorial({ ...base, capsulasPorDose: '1' }).unidade, 'cápsula');   // sem forma: cápsula, como antes
  // limite de peso só vale para forma sólida
  assert.ok(SUP.memorial({ ...base, forma: 'capsula', capsulasPorDose: '1', capacidadeCapsulaMg: '100' }).alertas.some(a => /maior que a capacidade informada/.test(a)));
  assert.ok(!SUP.memorial({ ...base, forma: 'liquido', capsulasPorDose: '1', capacidadeCapsulaMg: '100' }).alertas.some(a => /capacidade/.test(a)));
});

test('suplementos: travas de aprovação, documentos atuais, finalizado protegido e sugestões na ordem do quadro', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user = { id: 'u1', nome: 'Ana' }) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; }, bia = { id: 'u2', nome: 'Bia' };
  const n = await call('POST', '/suplementos/negocios', { titulo: 'Magnésio', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`, vai = etapa => call('POST', `${P}/mover`, { etapa });
  assert.ok(n.camposIa.includes('público a que se destina')); assert.ok(!n.camposIa.includes('rendimento final da receita'));
  await call('PUT', `${P}/dados`, { 'público a que se destina': 'adultos' }); assert.equal((await call('GET', P)).dadosIa['público a que se destina'], 'adultos');
  assert.deepEqual((await call('GET', '/suplementos/quadro')).etapas.map(e => e.id), ['s1', 's4', 's2', 's3', 's5', 's6', 's7', 's8']); assert.equal((await call('GET', P)).sugestao.etapa, 's4'); const sug = async () => { const s = (await call('GET', P)).sugestao; return s && s.etapa; };
  await vai('s4'); assert.equal(await sug(), null); await call('PUT', `${P}/formulacao`, FORM()); await call('POST', `${P}/memorial`); assert.equal(await sug(), 's2'); await vai('s2'); assert.equal(await sug(), null); await preparaSupl(call, P); assert.equal(await sug(), 's3');
  await vai('s3'); const marca = async re => { const c = (await call('GET', P)).checklist; await call('PUT', `${P}/checklist/${c.findIndex(x => re.test(x.t))}`, { ok: true }); }; await marca(/Teste de c/); assert.equal(await sug(), null);
  await estab(call, P); assert.match((await call('GET', P)).checklist.find(c => /Amostras/.test(c.t)).por, /não se aplica/); assert.equal(await sug(), 's5'); await vai('s5');   // o cliente já tem relatório: não há amostra a enviar
  const ok = (u, nota = '') => call('POST', `${P}/aprovacao`, { decisao: 'aprovado', nota }, u);
  await preparaSupl(call, P, { itens: [{ materiaPrima: 'Dimalato de magnésio', ativo: 'Magnésio', un: 'mg', qtd: '800', teor: '20' }] }); await assert.rejects(ok(), /limites da norma.*justificativa/); await preparaSupl(call, P); await assert.rejects(ok(), /rótulo conferido/);
  await ok(undefined, JUST); assert.equal((await ok(bia, JUST)).etapa, 's6');   // duas aprovações: avança sozinho
  await call('POST', `${P}/ia/resultado`, { itens: [{ n: 1, status: 'erro', nota: 'x' }], resposta: 'x' }); assert.equal((await call('GET', P)).aprovadoresValidos, 0);   // conferência com erro depois da aprovação derruba as aprovações
  await ok(undefined, JUST); await ok(bia, JUST); await call('PUT', `${P}/campos`, { protocoloSolicita: '1' }); await call('POST', `${P}/link`, { nome: 'Comprovante do protocolo', url: 'https://a.b/c' });
  await call('PUT', `${P}/producao`, { frascos: '200', capsPorFrasco: '30' }); await assert.rejects(vai('s7'), /gere de novo/); await call('GET', `${P}/doc/ordem`); await call('GET', `${P}/doc/memorial`); assert.equal((await vai('s7')).etapa, 's7');
  await assert.rejects(call('PUT', `${P}/formulacao`, FORM()), /já foi finalizado/); await vai('s5'); await call('PUT', `${P}/formulacao`, FORM());   // voltou a etapa: pode alterar
  // laboratório: avisa perto da data e, atrasado, uma vez por semana, até anexar o resultado
  await call('PUT', `${P}/campos`, { estabilidade: n.campos[0].opcoes[1] }); assert.equal((await call('GET', P)).faltaEstab.length, 2); await call('PUT', `${P}/campos`, { previsaoLab: F.somaDias(R.todayBR(), -10) }); const lab = async () => (await call('POST', '/avisar', { simular: true })).enviados.filter(x => /laboratório/.test(x.msg)); assert.match((await lab())[0].msg, /atrasado há 10/);
  await call('POST', `${P}/link`, { nome: 'Resultado do estudo de estabilidade', url: 'https://a.b/z' }); assert.equal((await lab()).length, 0);
  const po = await call('POST', '/suplementos/negocios', { titulo: 'Creatina', empresaId: '5' }), P2 = `/suplementos/negocios/${po.id}`; await call('PUT', `${P2}/formulacao`, FORM({ forma: 'sache' })); const tc = (await call('GET', P2)).checklist.find(c => /Teste de c/.test(c.t)); assert.equal(tc.ok, true); assert.match(tc.por, /não se aplica/);
});

test('suplementos: mudança depois da conferência não passa despercebida', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b, user = { id: 'u1', nome: 'Ana' }) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, user)).json; }, bia = { id: 'u2', nome: 'Bia' }, espera = () => new Promise(r => setTimeout(r, 5));
  const novo = async () => { const n = await call('POST', '/suplementos/negocios', { titulo: 'Magnésio', empresaId: '5' }), P = `/suplementos/negocios/${n.id}`; await preparaSupl(call, P); await estab(call, P); return P; }, itemOk = async (P, re) => (await call('GET', P)).antesAprovar.find(x => re.test(x.t)).ok;
  const rotulo = (P, q) => call('POST', `${P}/ia/resultado`, { itens: Array.from({ length: q }, (_, i) => ({ n: i + 1, status: 'ok', nota: '' })), resposta: 'x' }), aprova = async P => { for (const u of [undefined, bia]) await call('POST', `${P}/aprovacao`, { decisao: 'aprovado', nota: JUST }, u); };
  let P = await novo(); await rotulo(P, 1); assert.equal(await itemOk(P, /Rótulo/), false); await call('POST', `${P}/link`, { nome: 'Rótulo', url: 'https://a.b/1' }); await rotulo(P, 20); assert.equal(await itemOk(P, /Rótulo/), true);   // conferência parcial não vale
  await aprova(P); await espera(); await call('POST', `${P}/link`, { nome: 'Rótulo', url: 'https://a.b/2' }); assert.equal(await itemOk(P, /Rótulo/), false); assert.equal((await call('GET', P)).aprovadoresValidos, 0);   // arte trocada
  const venc = { extras: { 'Dimalato de magnésio': { loteFab: 'L9', val: '2021-01-01' } } };
  await call('PUT', `${P}/producao`, venc); await call('GET', `${P}/doc/ordem`); await call('GET', `${P}/doc/memorial`); await assert.rejects(call('POST', `${P}/aprovacao`, { decisao: 'aprovado', nota: JUST }), /validade/); await call('PUT', `${P}/producao`, {}); await call('GET', `${P}/doc/ordem`); await call('GET', `${P}/doc/memorial`); await aprova(P);
  await call('PUT', `${P}/producao`, venc); await call('GET', `${P}/doc/ordem`); await call('GET', `${P}/doc/memorial`); await assert.rejects(call('POST', `${P}/mover`, { etapa: 's6' }), /vencida/);
  P = await novo(); await call('POST', `${P}/link`, { nome: 'Ordem de produção', url: 'https://a.b/o' }); await call('PUT', `${P}/formulacao`, FORM({ lote: '7000' })); assert.equal(await itemOk(P, /^Ordem/), false); await call('POST', `${P}/link`, { nome: 'Ordem de produção', url: 'https://a.b/o2' }); assert.equal(await itemOk(P, /^Ordem/), true);
  assert.equal(await itemOk(P, /limites/), true); await call('PUT', '/suplementos/limites', { ativo: 'Magnésio', min: '1', max: '40', un: 'mg' }); assert.equal(await itemOk(P, /limites/), false); await call('PUT', '/suplementos/limites', { ativo: 'Magnésio', remover: true });
  P = await novo(); await aprova(P); await call('PUT', `${P}/campos`, { protocoloSolicita: '1' }); await call('POST', `${P}/link`, { nome: 'Comprovante do protocolo', url: 'https://a.b/c' }); await call('POST', `${P}/mover`, { etapa: 's7' });
  await assert.rejects(call('DELETE', `${P}/link/1`), /já foi finalizado/); await assert.rejects(call('PUT', `${P}/campos`, { protocoloSolicita: '' }), /já foi finalizado/); await call('PUT', `${P}/campos`, { protocoloSolicita: '1', previsaoLab: '2030-01-01' });
});

test('multas: corrigir a ciência refaz o prazo calculado, mas não passa por cima do prazo digitado à mão', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake(), api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir });
  const call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u1', nome: 'Ana' })).json; };
  const n = await call('POST', '/multas/negocios', { titulo: 'Auto 1', empresaId: '5' }), P = `/multas/negocios/${n.id}`;
  assert.equal((await call('PUT', P + '/campos', { dataCiencia: '2026-10-10', prazoDias: '15' })).prazo, '2026-10-25'); assert.equal((await call('PUT', P + '/campos', { dataCiencia: '2026-10-05' })).prazo, '2026-10-20'); assert.equal((await call('PUT', P + '/campos', { prazoDias: '10' })).prazo, '2026-10-15');
  await call('PUT', P, { prazo: '2026-10-12' }); const z = await call('PUT', P + '/campos', { dataCiencia: '2026-10-06' }); assert.equal(z.prazo, '2026-10-12'); assert.ok(JSON.stringify(z).includes('seria 2026-10-16'));
});

test('multas: lista os cartões em andamento cujo prazo não bate com a ciência, primeiro os sem defesa protocolada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), bitrix = fake();
  const api = createDemandasApi({ bitrix, bx: createBxEmpresas({ bitrix }), funil: createBxFunil({ bitrix }), bk: { unidades: () => [] }, store: { log() {} }, dir }), call = async (m, p, b) => { const u = new URL('http://x/api/dem' + p); return (await api.handle(m, u.pathname, u, async () => b || {}, { id: 'u1', nome: 'Ana' })).json; };
  const cria = async (titulo, campos, prazo) => { const n = await call('POST', '/multas/negocios', { titulo, empresaId: '5' }), P = `/multas/negocios/${n.id}`; await call('PUT', P + '/campos', campos); if (prazo) await call('PUT', P, { prazo }); return P; };
  await cria('Certo', { dataCiencia: '2026-12-01', prazoDias: '15' }); const prot = await cria('Protocolada', { dataCiencia: '2026-12-01', prazoDias: '15' }, '2026-12-20'); await call('POST', prot + '/link', { nome: 'Defesa protocolada (comprovante)', url: 'https://a.b/c' });
  await cria('Sem dados', {}, '2026-12-30'); const man = await cria('À mão', { dataCiencia: '2026-12-10', prazoDias: '15' }, '2026-12-28'); const fim = await cria('Resolvida', { dataCiencia: '2026-12-01', prazoDias: '15' }, '2026-12-20'); await call('PUT', fim + '/campos', { orgao: 'VISA', numeroAuto: 'B2' }); for (const nome of ['Auto de infração / notificação', 'Defesa protocolada (comprovante)']) await call('POST', fim + '/link', { nome, url: 'https://a.b/c' }); await call('POST', fim + '/resposta', { resultado: 'aceita', ciencia: '2026-12-20' }); await call('POST', fim + '/mover', { etapa: 'm6' });
  // cartão antigo: a ciência foi corrigida, mas o prazo calculado antes ficou
  const velho = await cria('Antigo', { dataCiencia: '2026-12-05', prazoDias: '15' }); await call('PUT', velho + '/campos', { dataCiencia: '2026-12-02' }); await call('PUT', velho, { prazo: '2026-12-20' });
  const l = (await call('GET', '/multas/quadro')).conferirPrazos; assert.deepEqual(l.map(x => [x.titulo, x.motivo, x.legal]), [['Antigo', 'desatualizado', '2026-12-17'], ['À mão', 'manual', '2026-12-25'], ['Sem dados', 'incompleto', ''], ['Protocolada', 'manual', '2026-12-16']]);
  assert.equal((await call('GET', man)).prazo, '2026-12-28'); assert.equal((await call('GET', '/rotulagem/quadro')).conferirPrazos, undefined);   // só lista, não altera
});
