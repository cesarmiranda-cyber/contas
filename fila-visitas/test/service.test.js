'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createStore } = require('../lib/store');
const { createService } = require('../lib/service');
const { createWorld } = require('./world');

const NOW = new Date('2026-05-10T15:00:00Z'); // 10/05/2026 12h BRT
function setup(extra = {}) {
  const w = createWorld(); w.now = () => NOW;
  const store = createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'fv-'))); store.setConfig({ cargosFila: ['Vendedor', 'Supervisor', 'Coordenador', 'Gerente', 'Diretor'], ...(extra.__cfg || {}) });
  const svc = createService({ bitrix: { call: w.call }, store, clock: () => NOW });
  w.empresa(1, 'Acme Marítima', { UF_CRM_MOT_CLASSE: '1', UF_CRM_MOT_VENDEDOR: '10', UF_CRM_MOT_SUPERVISOR: '10', UF_CRM_MOT_COORDENADOR: '10', UF_CRM_MOT_GERENTE: '20', UF_CRM_MOT_ULTIMA: '2026-04-20', ...extra });
  return { w, store, svc };
}
const cards = w => Object.values(w.items[1036]);

test('empresa gera os cards completos e não duplica ao reexecutar', async () => {
  const { w, svc } = setup();
  const r = await svc.sincronizarEmpresa(1);
  assert.equal(r.criados.length, 5);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  assert.equal(vend.ufCrm_data, '2026-05-20'); // 20/04 + 30 (classe A) ; sem campo custom -> closedate padrão
  assert.equal(vend.assignedById, 10);
  assert.equal(vend.stageId, w.stages.aguardando);
  const dir = cards(w).find(c => c.title.endsWith('| Diretor'));
  assert.equal(dir.assignedById, 30, 'diretor vem do chefe do departamento do gerente');
  const r2 = await svc.sincronizarEmpresa(1);
  assert.equal(r2.criados.length, 0);
  assert.equal(cards(w).length, 5);
});

test('sem classe ou responsável vira pendência, não card incompleto', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_CLASSE: '', UF_CRM_MOT_VENDEDOR: '' });
  const r = await svc.sincronizarEmpresa(1);
  assert.equal(cards(w).length, 0);
  assert.ok(r.pendencias.length >= 1 && r.pendencias.some(p => /Vendedor: sem responsável e classe/.test(p)));
  assert.ok(!r.pendencias.some(p => /Diretor: sem responsável/.test(p)), 'cargo acima do vendedor sem responsável não é pendência');
});

test('mudar classe recalcula a data; mudar responsável troca o dono', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  w.companies[1].UF_CRM_MOT_CLASSE = '3'; // C: 90 dias
  w.companies[1].UF_CRM_MOT_VENDEDOR = '20';
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  assert.equal(vend.ufCrm_data, '2026-07-19');
  assert.equal(vend.assignedById, 20);
  assert.equal(cards(w).length, 5);
});

test('job diário: hoje -> Dia da Visita, vencidos -> Atrasada e avisa o responsável', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_ULTIMA: '2026-04-10' }); // vendedor: 10/05 = hoje
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  vend.stageId = w.stages.aguardando; // como se tivesse nascido antes
  const atras = cards(w).find(c => c.title.endsWith('| Gerente'));
  atras.ufCrm_data = '2026-05-01'; atras.stageId = w.stages.aguardando;
  const r = await svc.jobDiario();
  assert.deepEqual(r, { dia: 1, atrasadas: 1, naoRealizadas: 0 });
  assert.equal(vend.stageId, w.stages.dia);
  assert.equal(atras.stageId, w.stages.atrasada);
  assert.ok(w.notifs.some(n => n.USER_ID === 10));
  assert.deepEqual(await svc.jobDiario(), { pulado: true }, 'idempotente no mesmo dia');
});

test('registrar visita: cria 1032, calcula antecipada, finaliza, atualiza última visita e cria o próximo card', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, resultado: 'Orçamento enviado' });
  assert.equal(r.antecipada, true); // hoje 10/05 < 20/05
  const v = Object.values(w.items[1032])[0];
  assert.equal(v.title, 'Acme Marítima - 10/05/2026');
  assert.equal(v.ufCrm_ant, 'Y'); assert.equal(v.ufCrm_fila, String(vend.id)); assert.equal(v.ufCrm_setor, 'Motores');
  assert.equal(vend.stageId, w.stages.finalizado);
  assert.equal(w.companies[1].UF_CRM_MOT_ULTIMA, '2026-05-10');
  const abertos = cards(w).filter(c => c.stageId !== w.stages.finalizado && c.title.endsWith('| Vendedor'));
  assert.equal(abertos.length, 1);
  assert.equal(abertos[0].ufCrm_data, '2026-06-09'); // 10/05 + 30
  // os demais cargos não são empurrados pela visita do vendedor
  const sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  const antes = sup.ufCrm_data;
  await svc.sincronizarEmpresa(1);
  assert.equal(sup.ufCrm_data, antes);
  assert.equal(cards(w).length, 6);
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, resultado: 'de novo' }), /já foi finalizada/);
});

test('reprogramar: exige motivo, recusa outro mês, grava histórico e comentário', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor')); // 20/05
  await assert.rejects(svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-28', motivo: '' }), /motivo/i);
  await assert.rejects(svc.reprogramar(vend.id, { uid: 10, nova: '2026-06-02', motivo: 'Cliente pediu' }), /outro mês/);
  await svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-28', motivo: 'Cliente pediu' });
  assert.equal(vend.ufCrm_data, '2026-05-28');
  assert.equal(store.historico.length, 1);
  assert.equal(store.historico[0].anterior, '2026-05-20');
  assert.match(w.comments[0].COMMENT, /Motivo: Cliente pediu/);
  assert.equal(w.comments[0].ENTITY_TYPE, 'dynamic_1036');
});

test('edição direta da data da visita e da data programada é revertida, sem loop', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, resultado: 'Visita feita' });
  const v = w.items[1032][r.visita], orig = v.ufCrm_dh;
  v.ufCrm_dh = '2020-01-01T10:00:00.000Z';
  assert.equal(await svc.guardarVisitas(), 1);
  assert.equal(v.ufCrm_dh, orig);
  assert.equal(await svc.guardarVisitas(), 0, 'a própria reversão não dispara novo bloqueio');
  assert.equal(store.bloqueios[0].tipo, 'visita-data');
  assert.ok(w.notifs.some(n => /não pode ser alterada/.test(n.MESSAGE)));
  const sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  const dOrig = sup.ufCrm_data;
  await svc.guardarCards(Object.values(w.items[1036]).filter(c => c.stageId !== w.stages.finalizado)); // snapshot já existe
  sup.ufCrm_data = '2026-12-31';
  assert.equal(await svc.guardarCards(Object.values(w.items[1036]).filter(c => c.stageId !== w.stages.finalizado)), 1);
  assert.equal(sup.ufCrm_data, dOrig);
});

test('correção de visita só por administrador e fica no histórico', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, resultado: 'Visita feita' });
  await assert.rejects(svc.corrigirVisita(r.visita, { uid: 10, dataHora: '2026-05-09T12:00:00Z', motivo: 'erro' }), /administradores/);
  store.setConfig({ admins: [30] });
  await svc.corrigirVisita(r.visita, { uid: 30, dataHora: '2026-05-09T12:00:00Z', motivo: 'Data errada' });
  assert.equal(w.items[1032][r.visita].ufCrm_dh, '2026-05-09T12:00:00.000Z');
  assert.equal(await svc.guardarVisitas(), 0);
  assert.equal(store.historico[0].tipo, 'correcao-visita');
});

test('minhas visitas lista só as do usuário, ordenadas por data', async () => {
  const { svc } = setup();
  await svc.sincronizarEmpresa(1);
  const mine = await svc.listarVisitas({ uid: 10, escopo: 'minhas' });
  assert.equal(mine.visitas.length, 3); // vendedor, supervisor, coordenador
  assert.ok(mine.visitas[0].data <= mine.visitas[1].data);
  const all = await svc.listarVisitas({ uid: 30, escopo: 'todas' });
  assert.equal(all.visitas.length, 5);
});

test('formulário de registro lista os campos do 1032, pré-preenchidos e travados, e valida obrigatórios', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const f = await svc.camposVisita(vend.id);
  const por = k => f.campos.find(c => c.key === k);
  assert.equal(por('ufCrm_res').obrigatorio, true);
  assert.equal(f.campos[0].key, 'ufCrm_res', 'resultado vem primeiro');
  assert.equal(por('ufCrm_setor').valor, 'Motores'); assert.equal(por('ufCrm_setor').travado, true);
  assert.equal(por('ufCrm_fila').valor, String(vend.id));
  assert.equal(por('ufCrm_ant').valor, 'Y');
  assert.equal(por('ufCrm_nota').tipo, 'numero'); assert.equal(por('ufCrm_ret').tipo, 'sim_nao');
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_nota: 9 } }), /Preencha: Resultado ou observações/);
  const r = await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok', ufCrm_nota: '9', ufCrm_ret: true, ufCrm_setor: 'HACK' } });
  const v = w.items[1032][r.visita];
  assert.equal(v.ufCrm_nota, 9); assert.equal(v.ufCrm_ret, 'Y'); assert.equal(v.ufCrm_setor, 'Motores', 'campo travado não é sobrescrito');
});

test('campos duplicados na empresa: usa o que tiver valor, a maior última visita e grava no principal', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_CLASSE: '', UF_CRM_MOT_VENDEDOR: '', UF_CRM_MOT_ULTIMA: '2026-03-01' });
  w.companyFields.UF_CRM_OLD_CLASSE = { formLabel: 'Classe Motores', type: 'string' };
  w.companyFields.UF_CRM_OLD_VEND = { formLabel: '[Motores] Vendedor Responsável', type: 'string' };
  w.companyFields.UF_CRM_OLD_ULT = { formLabel: '[Motores] Última Visita', type: 'date' };
  Object.assign(w.companies[1], { UF_CRM_OLD_CLASSE: 'B', UF_CRM_OLD_VEND: '10', UF_CRM_OLD_ULT: '2026-04-20' });
  const r = await svc.sincronizarEmpresa(1);
  assert.equal(r.criados.length, 5);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  assert.equal(vend.ufCrm_data, '2026-06-19', 'classe B (60 dias) a partir da maior última visita (20/04)');
  assert.equal(vend.assignedById, 10);
});

test('hierarquia automática: preenche os cargos vazios pela cadeia de chefes do vendedor', async () => {
  const { w, svc, store } = setup({ UF_CRM_MOT_SUPERVISOR: '', UF_CRM_MOT_COORDENADOR: '', UF_CRM_MOT_GERENTE: '' });
  store.setConfig({ hierarquiaAuto: true });
  w.users[10].UF_DEPARTMENT = [5]; // vendedor no depto 5 (chefe 20), pai = diretoria (chefe 30)
  await svc.sincronizarEmpresa(1);
  assert.equal(w.companies[1].UF_CRM_MOT_DIRETOR, 30);
  assert.equal(w.companies[1].UF_CRM_MOT_GERENTE, 20);
  assert.ok(!w.companies[1].UF_CRM_MOT_COORDENADOR, 'sem chefe suficiente na cadeia, fica para preenchimento manual');
  const ger = cards(w).find(c => c.title.endsWith('| Gerente'));
  assert.equal(ger.assignedById, 20);
});

test('alçadas configuradas por departamento preenchem os cargos vazios da empresa', async () => {
  const { w, svc, store } = setup({ UF_CRM_MOT_SUPERVISOR: '', UF_CRM_MOT_COORDENADOR: '', UF_CRM_MOT_GERENTE: '' });
  w.users[10].UF_DEPARTMENT = [5];
  store.setConfig({ alcadas: { 5: { supervisor: 20, coordenador: 20, gerente: 30 }, 1: { diretor: 30 } } });
  await svc.sincronizarEmpresa(1);
  assert.equal(w.companies[1].UF_CRM_MOT_SUPERVISOR, 20);
  assert.equal(w.companies[1].UF_CRM_MOT_GERENTE, 30);
  assert.equal(w.companies[1].UF_CRM_MOT_DIRETOR, 30, 'diretor vem do departamento pai');
  assert.equal(cards(w).length, 5);
});

test('lista de visitas traz responsável, equipe, última visita e ciclo', async () => {
  const { svc } = setup();
  await svc.sincronizarEmpresa(1);
  const v = (await svc.listarVisitas({ uid: 10, escopo: 'minhas' })).visitas.find(x => x.cargo === 'Vendedor');
  assert.equal(v.ultima, '2026-04-20'); assert.equal(v.ciclo, 30); assert.equal(v.diasDesdeUltima, 20);
  assert.equal(v.equipe.gerente, 'Gil Gerente');
});

test('visibilidade por alçada: vendedor só os seus, gerente a equipe, diretoria tudo, estranho nada', async () => {
  const { w, svc } = setup();
  w.users[99] = { ID: 99, NAME: 'Zé', LAST_NAME: 'Ninguém', UF_DEPARTMENT: [5] };
  w.empresa(2, 'Outra Ltda', { UF_CRM_MOT_CLASSE: '1', UF_CRM_MOT_VENDEDOR: '99', UF_CRM_MOT_SUPERVISOR: '99', UF_CRM_MOT_COORDENADOR: '99', UF_CRM_MOT_GERENTE: '99', UF_CRM_MOT_ULTIMA: '2026-04-20' });
  await svc.sincronizarEmpresa(1); await svc.sincronizarEmpresa(2);
  const ver = async uid => (await svc.listarVisitas({ uid })).visitas.map(v => v.empresa);
  const vend = await ver(99);
  assert.ok(vend.length && vend.every(e => e === 'Outra Ltda'), 'vendedor 99 só vê a empresa dele');
  const ger = await ver(20); // gerente de Acme (aparece nos cargos) e chefe do depto 5 (onde está o 99)
  assert.ok(ger.includes('Acme Marítima') && ger.includes('Outra Ltda'));
  const dir = await ver(30); // chefe do departamento raiz
  assert.equal(dir.length, 10);
  assert.deepEqual(await ver(777), []);
});

test('tipo da empresa (industrial/marítimo) vem do setor da empresa, conforme a tabela configurada', async () => {
  const { w, svc, store } = setup({ INDUSTRY: 'DT1036_1:LATE' }); // o mock devolve as etapas como lista de setores
  store.setConfig({ tipoPorRamo: { 'DT1036_1:LATE': 'Marítimo' } });
  await svc.sincronizarEmpresa(1);
  const v = (await svc.listarVisitas({ uid: 10 })).visitas;
  assert.ok(v.length && v.every(x => x.tipoEmpresa === 'Marítimo'));
  store.setConfig({ tipoPorRamo: { 'DT1036_1:LATE': '' } });
  assert.ok((await svc.listarVisitas({ uid: 10 })).visitas.every(x => x.tipoEmpresa === ''));
});

test('histórico de reprogramações só aparece para quem pode ver a visita', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-28', motivo: 'Cliente pediu' });
  assert.equal((await svc.historicoVisivel(10)).length, 1);
  assert.equal((await svc.historicoVisivel(30)).length, 1, 'diretoria vê tudo');
  assert.equal((await svc.historicoVisivel(777)).length, 0);
});

test('campos duplicados no Registro de Visita: formulário mostra só o padrão e a migração copia os valores antigos', async () => {
  const D = require('../lib/duplicados');
  const { w, svc } = setup();
  w.extraFields = { 1032: { ufCrm_res_old: { title: 'Resultado ou observações ', type: 'string' }, ufCrm_nota_old: { title: 'Nota do cliente', type: 'integer' } } };
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const f = await svc.camposVisita(vend.id);
  assert.equal(f.campos.filter(c => /Resultado/.test(c.titulo)).length, 1);
  assert.ok(!f.campos.some(c => c.key.endsWith('_old')), 'duplicados antigos ficam fora do formulário');
  w.items[1032][500] = { id: 500, ufCrm_res_old: 'texto antigo', ufCrm_nota_old: 7 };
  const r = await D.migrarSpa({ call: w.call }, 1032, ['ufCrm_res']);
  assert.equal(r.copiados, 2);
  assert.equal(w.items[1032][500].ufCrm_res, 'texto antigo');
  assert.equal(w.items[1032][500].ufCrm_nota, 7);
  assert.equal(w.items[1032][500].ufCrm_res_old, 'texto antigo', 'migração não apaga o valor antigo');
});

test('alçada da visita vem do cargo do card, travada, e é gravada no registro', async () => {
  const { w, svc } = setup();
  w.extraFields = { 1032: { ufCrm_alc: { title: 'Alçada', type: 'enumeration', items: [{ ID: '7', VALUE: 'Vendedor' }, { ID: '8', VALUE: 'Gerente' }] } } };
  await svc.sincronizarEmpresa(1);
  const ger = cards(w).find(c => c.title.endsWith('| Gerente'));
  const f = await svc.camposVisita(ger.id);
  const alc = f.campos.find(c => c.key === 'ufCrm_alc');
  assert.equal(alc.valor, '8'); assert.equal(alc.travado, true);
  const r = await svc.registrarVisita(ger.id, { uid: 20, campos: { ufCrm_res: 'Ok' } });
  assert.equal(w.items[1032][r.visita].ufCrm_alc, '8');
});

test('mapeamento de oportunidades vem do cadastro da empresa, travado e gravado no registro', async () => {
  const { w, svc } = setup({ UF_CRM_PEC_CLASSE: '2', UF_CRM_PEC_VENDEDOR: '10' });
  const itens = [{ ID: '1', VALUE: 'Peças' }, { ID: '2', VALUE: 'Serviços' }, { ID: '3', VALUE: 'Motores' }];
  w.extraFields = { 1032: { ufCrm_opo: { title: 'Mapeamento de oportunidades futuras', type: 'enumeration', items: itens }, ufCrm_opm: { title: 'Mapeamento de oportunidades futuras', type: 'enumeration', isMultiple: true, items: itens } } };
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor') && /Motores/.test(c.title));
  const f = await svc.camposVisita(vend.id);
  const unico = f.campos.find(c => c.key === 'ufCrm_opo'), multi = f.campos.find(c => c.key === 'ufCrm_opm');
  assert.equal(unico?.valor, '3'); assert.equal(unico?.travado, true);
  if (multi) assert.deepEqual([...multi.valor].sort(), ['1', '3']);
});

test('acesso: aberto sem listas; com listas só entra quem está nelas (admin sempre)', async () => {
  const { svc, store } = setup();
  assert.equal(svc.podeConfigurar(99), true); assert.equal(svc.podeDashboard(99), true); assert.equal(svc.acessoRestrito(), false);
  store.setConfig({ acessoConfig: [30], acessoDashboard: [10, 20], admins: [20] });
  assert.equal(svc.acessoRestrito(), true);
  assert.equal(svc.podeConfigurar(30), true); assert.equal(svc.podeConfigurar(20), true, 'admin'); assert.equal(svc.podeConfigurar(10), false);
  assert.equal(svc.podeDashboard(10), true); assert.equal(svc.podeDashboard(99), false); assert.equal(svc.podeDashboard(30), true, 'quem configura também vê');
});

test('dashboard: dados em nível de linha (fila + registros + reprogramações) respeitando a visibilidade', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  const sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  await svc.reprogramar(sup.id, { uid: 10, nova: '2026-06-20', motivo: 'Cliente pediu' });
  const d = await svc.dashboardDados({ uid: 30 }); // diretoria
  assert.equal(d.visao, 'tudo');
  assert.ok(d.cards.some(c => c.situacao === 'finalizado'), 'card finalizado entra');
  assert.ok(d.cards.filter(c => c.situacao !== 'finalizado').length >= 5);
  assert.equal(d.visitas.length, 1);
  assert.equal(d.visitas[0].antecipada, true); assert.equal(d.visitas[0].segmento, 'Motores'); assert.equal(d.visitas[0].desvio, -10);
  assert.equal(d.reprog.length, 1);
  const nada = await svc.dashboardDados({ uid: 777 });
  assert.equal(nada.cards.length, 0); assert.equal(nada.visitas.length, 0);
});

test('permissões do Bitrix prevalecem: o que o Bitrix nega ao usuário some da lista, do dashboard e do histórico', async () => {
  const { w, store } = setup();
  const permitido = new Set();
  const acesso = { ids: async (bearer, et) => (bearer ? (et === 1036 ? permitido : new Set()) : null) };
  const svc = createService({ bitrix: { call: w.call }, store, acesso, clock: () => NOW });
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor')), sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  permitido.add(vend.id);
  const l = await svc.listarVisitas({ uid: 30, bearer: 'sessao' });                       // diretoria, mas o Bitrix só libera 1 card
  assert.deepEqual(l.visitas.map(v => v.id), [vend.id]);
  assert.equal((await svc.listarVisitas({ uid: 30 })).visitas.length, 5, 'sem sessão do usuário valem só as regras do app');
  assert.equal(await svc.podeVerCard('sessao', sup.id), false); assert.equal(await svc.podeVerCard('sessao', vend.id), true);
  const d = await svc.dashboardDados({ uid: 30, bearer: 'sessao' });
  assert.deepEqual(d.cards.filter(c => c.situacao !== 'finalizado').map(c => c.id), [vend.id]);
  store.setConfig({ respeitarBitrix: false });
  assert.equal((await svc.listarVisitas({ uid: 30, bearer: 'sessao' })).visitas.length, 5, 'desligando a opção, vale só o app');
});

test('dashboard: cada linha traz o vendedor (inclusive de cards antigos, sem índice local)', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);
  for (const c of cards(w)) store.setCard(c.id, { ...(store.card(c.id) || {}), equipe: undefined }); // simula card criado antes do índice
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  const d = await svc.dashboardDados({ uid: 30 });
  assert.ok(d.cards.length && d.cards.every(c => c.vendedor === 'Vera Vendedora'));
  assert.equal(d.visitas[0].vendedor, 'Vera Vendedora');
});

test('após a visita o cadastro da empresa recebe Última e Próxima Visita do segmento', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  assert.equal(w.companies[1].UF_CRM_MOT_ULTIMA, '2026-05-10');
  assert.equal(w.companies[1].UF_CRM_MOT_PROXIMA, '2026-06-09', 'próxima = menor data entre os cards abertos do segmento');
});

test('visita criada direto no Bitrix (com ID da Fila) também finaliza o card e atualiza a empresa', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.guardarVisitas();                                   // marca o início do recurso
  w.items[1032][900] = { id: 900, assignedById: 10, companyId: 1, createdTime: new Date(Date.now() + 5000).toISOString(), ufCrm_dh: '2026-05-10T15:00:00.000Z', ufCrm_fila: String(vend.id), ufCrm_setor: 'Motores' };
  w.items[1032][900].updatedTime = new Date(Date.now() + 6000).toISOString();
  await svc.guardarVisitas();
  assert.equal(vend.stageId, w.stages.finalizado);
  assert.equal(w.companies[1].UF_CRM_MOT_ULTIMA, '2026-05-10');
  assert.equal(cards(w).filter(c => c.stageId !== w.stages.finalizado && c.title.endsWith('| Vendedor')).length, 1);
  await svc.guardarVisitas();                                   // idempotente
  assert.equal(cards(w).filter(c => c.title.endsWith('| Vendedor')).length, 2);
});

test('etapa final com outro nome (Encerrado) e card aberto com visita registrada é finalizado', async () => {
  const { w, svc } = setup();
  w.stageList.find(s => s.STATUS_ID === 'DT1036_1:DONE').NAME = 'Encerrado';
  await svc.sincronizarEmpresa(1);
  const d = await svc.campos(true);
  assert.equal(d.map.etapas.finalizado, w.stages.finalizado);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  assert.equal(vend.stageId, w.stages.finalizado);
  vend.stageId = w.stages.aguardando;                                   // simula a falha antiga: visita existe, card ficou aberto
  const r = await svc.reconciliarVisitas();
  assert.equal(r.finalizados, 1); assert.equal(vend.stageId, w.stages.finalizado);
  assert.equal((await svc.reconciliarVisitas()).finalizados, 0, 'idempotente');
});

test('varredura e registro de visita ao mesmo tempo não criam o próximo card duas vezes', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await Promise.all([svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } }), svc.sincronizarEmpresa(1), svc.sincronizarEmpresa(1, { forcar: true })]);
  const abertosVend = cards(w).filter(c => c.title.endsWith('| Vendedor') && c.stageId !== w.stages.finalizado);
  assert.equal(abertosVend.length, 1);
});

test('cards duplicados criados pelo app são removidos, mantendo um por empresa+segmento+cargo', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const { id: _omit, ...campos } = vend;
  const dup = (await w.call('crm.item.add', { entityTypeId: 1036, fields: campos })).result.item;
  store.setCard(+dup.id, { ...store.card(vend.id) });             // duplicata criada pelo próprio app
  assert.equal(cards(w).filter(c => c.title.endsWith('| Vendedor')).length, 2);
  const r = await svc.sincronizarEmpresa(1);
  assert.equal(r.removidos, 1);
  assert.equal(cards(w).filter(c => c.title.endsWith('| Vendedor')).length, 1);
});

test('etapa final é "Encerrado"; cards em "Finalizado" (sucesso do Bitrix) não contam como abertos e migram para Encerrado', async () => {
  const { w, svc } = setup();
  const done = w.stageList.find(s => s.STATUS_ID === 'DT1036_1:DONE'); done.NAME = 'Finalizado'; done.SEMANTICS = 'S';
  w.stageList.push({ STATUS_ID: 'DT1036_1:UC_ENC', NAME: 'Encerrado' }, { STATUS_ID: 'DT1036_1:FAIL', NAME: 'Removido', SEMANTICS: 'F' });
  const d = await svc.campos(true);
  assert.equal(d.map.etapas.finalizado, 'DT1036_1:UC_ENC');
  assert.deepEqual(d.map.etapas.concluidas.sort(), ['DT1036_1:DONE', 'DT1036_1:UC_ENC']);
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  assert.equal(vend.stageId, 'DT1036_1:UC_ENC', 'visita registrada move o card para Encerrado');
  const antigo = cards(w).find(c => c.title.endsWith('| Supervisor')); antigo.stageId = 'DT1036_1:DONE';  // finalizado antes, na etapa de sucesso
  assert.ok(!(await svc.listarVisitas({ uid: 30 })).visitas.some(v => v.id === antigo.id), 'não aparece como aberto');
  const m = await svc.migrarFinalizadas();
  assert.equal(m.movidos, 1); assert.equal(antigo.stageId, 'DT1036_1:UC_ENC');
});

test('tarefa vinculada ao card: é criada com o card, muda de prazo ao alterar a data e é encerrada ao registrar a visita', async () => {
  const { w, svc, store } = setup();
  store.setConfig({ tarefaAtiva: true });
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const t = w.tasks.find(x => (x.ufCrmTask || []).includes(`T40c_${vend.id}`));
  assert.ok(t, 'tarefa criada e vinculada ao card'); assert.equal(t.deadline, '2026-05-20T18:00:00-03:00');
  const r = await svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-28', motivo: 'Cliente pediu' });
  assert.equal(r.tarefasAtualizadas, 1); assert.equal(t.deadline, '2026-05-28T18:00:00-03:00');
  await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  assert.equal(t.status, 5, 'tarefa encerrada ao registrar a visita');
  assert.equal(w.tasks.filter(x => x.status !== 5 && (x.ufCrmTask || []).includes(`T40c_${vend.id}`)).length, 0);
});

test('alterar a data: só de amanhã em diante e nunca para outro mês', async () => {
  const { w, svc } = setup();                                           // hoje = 10/05/2026
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));      // programada 20/05
  await assert.rejects(svc.reprogramar(vend.id, { uid: 10, nova: '2026-06-01', motivo: 'viagem' }), /outro mês/);
  await assert.rejects(svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-10', motivo: 'viagem' }), /a partir de amanhã/);
  await assert.rejects(svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-09', motivo: 'viagem' }), /a partir de amanhã/);
  await svc.reprogramar(vend.id, { uid: 10, nova: '2026-05-31', motivo: 'viagem' });
  assert.equal(vend.ufCrm_data, '2026-05-31');
});

test('visita não realizada no mês: card vira "Não realizada", a data não muda mais e a próxima é gerada', async () => {
  const { w, svc, store } = setup();
  w.stageList.push({ STATUS_ID: 'DT1036_1:NAOREAL', NAME: 'Não realizada' });
  await svc.campos(true);
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));     // programada 20/05/2026
  const jun = new Date('2026-06-01T11:00:00Z');                          // virou o mês sem registrar a visita
  const svc2 = createService({ bitrix: { call: w.call }, store, clock: () => jun });
  const r = await svc2.encerrarNaoRealizadas();
  assert.ok(r.marcadas >= 1);
  assert.equal(vend.stageId, 'DT1036_1:NAOREAL');
  await assert.rejects(svc2.reprogramar(vend.id, { uid: 10, nova: '2026-06-25', motivo: 'tentativa' }), /já finalizada/);
  const prox = cards(w).filter(c => c.title.endsWith('| Vendedor') && c.stageId !== 'DT1036_1:NAOREAL');
  assert.equal(prox.length, 1);
  assert.equal(prox[0].ufCrm_data, '2026-06-19', 'próxima = programada (20/05) + 30 dias (classe A), no futuro');
  assert.equal((await svc2.encerrarNaoRealizadas()).marcadas, 0, 'idempotente');
});

test('empresa que já tem Última e Próxima Visita: a fila do Vendedor nasce na data da Próxima Visita', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_PROXIMA: '2026-06-15' });          // última = 20/04, próxima = 15/06
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  assert.equal(vend.ufCrm_data, '2026-06-15', 'usa a Próxima Visita do cadastro, não última + intervalo (20/05)');
  const sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  assert.equal(sup.ufCrm_data, '2026-06-19', 'outros cargos seguem a regra de intervalo');
  assert.equal(Object.keys(w.items[1032]).length, 0, 'nenhum registro de visita é criado');
});

test('lista de visitas pode incluir as encerradas (e não realizadas) com a data do encerramento', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  const so = await svc.listarVisitas({ uid: 10 });
  assert.ok(!so.visitas.some(v => v.id === vend.id));
  const com = await svc.listarVisitas({ uid: 10, encerradas: true });
  const enc = com.visitas.find(v => v.id === vend.id);
  assert.equal(enc.situacao, 'finalizado'); assert.ok(enc.encerradoEm); assert.equal(enc.dias, null);
  assert.ok(com.visitas.some(v => v.situacao === 'aguardando'), 'as abertas continuam na lista');
});

test('lista paginada no servidor: total, páginas, contadores, filtros e ordenação', async () => {
  const { w, svc } = setup();
  w.empresa(2, 'Beta Ltda', { UF_CRM_MOT_CLASSE: '2', UF_CRM_MOT_VENDEDOR: '20', UF_CRM_MOT_SUPERVISOR: '20', UF_CRM_MOT_ULTIMA: '2026-04-01' });
  await svc.sincronizarEmpresa(1); await svc.sincronizarEmpresa(2);          // 5 + 2 = 7 cards em aberto
  const base = { uid: 30, size: 3 };
  const p1 = await svc.listarVisitasPag({ ...base, page: 1 });
  assert.equal(p1.total, 7); assert.equal(p1.paginas, 3); assert.equal(p1.visitas.length, 3);
  assert.equal(p1.counts.abertas, 7);
  const p3 = await svc.listarVisitasPag({ ...base, page: 3 });
  assert.equal(p3.visitas.length, 1);
  assert.equal((await svc.listarVisitasPag({ ...base, page: 99 })).pagina, 3, 'página fora do intervalo vai para a última');
  const ids = [...p1.visitas, ...(await svc.listarVisitasPag({ ...base, page: 2 })).visitas, ...p3.visitas].map(v => v.id);
  assert.equal(new Set(ids).size, 7, 'nenhuma linha repetida entre as páginas');
  const so = await svc.listarVisitasPag({ ...base, page: 1, q: 'beta' });
  assert.equal(so.total, 2); assert.ok(so.visitas.every(v => v.empresa === 'Beta Ltda'));
  const vend = await svc.listarVisitasPag({ ...base, page: 1, vend: '20', size: 50 });
  assert.ok(vend.total >= 1 && vend.visitas.every(v => v.equipe.vendedor === 'Gil Gerente'));
  assert.ok(p1.opcoes.vendedores.length >= 1 && p1.opcoes.segmentos.includes('Motores'));
  const mes = await svc.listarVisitasPag({ ...base, page: 1, per: 'mes', size: 50 });                 // hoje = 10/05/2026
  assert.ok(mes.visitas.every(v => v.data.startsWith('2026-05')));
  const custom = await svc.listarVisitasPag({ ...base, page: 1, per: 'custom', de: '2026-07-01', ate: '2026-07-31', size: 50 });
  assert.ok(custom.visitas.every(v => v.data >= '2026-07-01' && v.data <= '2026-07-31'));
  const vend1 = cards(w).find(c => c.title.startsWith('Acme') && c.title.endsWith('| Vendedor'));
  await svc.registrarVisita(vend1.id, { uid: 10, campos: { ufCrm_res: 'Ok' } });
  const enc = await svc.listarVisitasPag({ ...base, page: 1, status: 'finalizado' });
  assert.equal(enc.total, 1); assert.equal(enc.visitas[0].situacao, 'finalizado');
  assert.equal((await svc.listarVisitasPag({ uid: 777, page: 1 })).total, 0, 'quem não pode ver nada recebe lista vazia');
});

test('segmento do cadastro da empresa (Setor): filtro na lista paginada e nome na linha', async () => {
  const { w, svc } = setup({ INDUSTRY: 'DT1036_1:LATE' });                 // o mock devolve as etapas como lista de setores
  w.empresa(2, 'Outra Ltda', { UF_CRM_MOT_CLASSE: '1', UF_CRM_MOT_VENDEDOR: '10', UF_CRM_MOT_ULTIMA: '2026-04-20', INDUSTRY: 'DT1036_1:DIA' });
  await svc.sincronizarEmpresa(1); await svc.sincronizarEmpresa(2);
  const todas = await svc.listarVisitasPag({ uid: 30, page: 1, size: 50 });
  assert.ok(todas.opcoes.ramos.some(r => r.id === 'DT1036_1:LATE'));
  const so1 = await svc.listarVisitasPag({ uid: 30, page: 1, size: 50, ramo: 'DT1036_1:LATE' });
  assert.ok(so1.total >= 1 && so1.visitas.every(v => v.empresa === 'Acme Marítima' && v.segmentoEmpresa === 'Atrasada'));
  const so2 = await svc.listarVisitasPag({ uid: 30, page: 1, size: 50, ramo: 'DT1036_1:DIA' });
  assert.deepEqual([...new Set(so2.visitas.map(v => v.empresa))], ['Outra Ltda']);
  assert.equal((await svc.listarVisitasPag({ uid: 30, page: 1, size: 50, ramo: 'NAO_EXISTE' })).total, 0);
  const d = await svc.dashboardDados({ uid: 30 });
  assert.ok(d.cards.every(c => c.ramo === 'Atrasada' || c.ramo === 'Dia da Visita'));
});

test('anexo no registro da visita: campo de arquivo aparece no formulário e o arquivo é salvo no SPA', async () => {
  const { w, svc } = setup();
  w.extraFields = { 1032: { ufCrm_anexo: { title: 'Anexo', type: 'file', isMultiple: true } } };
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const f = await svc.camposVisita(vend.id);
  const anx = f.campos.find(c => c.key === 'ufCrm_anexo');
  assert.equal(anx.tipo, 'arquivo'); assert.equal(anx.multiplo, true);
  const r = await svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok', ufCrm_anexo: [{ nome: 'relatorio:visita.pdf', base64: 'data:application/pdf;base64,JVBERi0xLjQK' }, { nome: 'foto.png', base64: 'iVBORw0KGgo=' }] } });
  const salvo = w.items[1032][r.visita].ufCrm_anexo;
  assert.equal(salvo.length, 2);
  assert.deepEqual(salvo[0], { fileData: ['relatorio_visita.pdf', 'JVBERi0xLjQK'] }, 'nome higienizado e prefixo data: removido');
  assert.ok(r.passos.some(p => /2 anexo\(s\)/.test(p)));
});

test('anexo inválido ou maior que 10 MB é recusado antes de criar a visita', async () => {
  const { w, svc } = setup();
  w.extraFields = { 1032: { ufCrm_anexo: { title: 'Anexo', type: 'file' } } };
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok', ufCrm_anexo: [{ nome: 'x.pdf', base64: '%%%não-é-base64%%%' }] } }), /formato válido/);
  const grande = 'A'.repeat(Math.ceil(11 * 1024 * 1024 / 0.75));
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, campos: { ufCrm_res: 'Ok', ufCrm_anexo: [{ nome: 'grande.bin', base64: grande }] } }), /passa de 10 MB/);
  assert.equal(Object.keys(w.items[1032]).length, 0, 'nenhum registro foi criado');
  assert.equal(vend.stageId !== w.stages.finalizado, true, 'card continua aberto');
});

test('campo "Anexo" de texto é escondido quando existe um campo de arquivo de verdade', async () => {
  const { w, svc } = setup();
  w.extraFields = { 1032: { ufCrm_anexo_txt: { title: 'Anexo', type: 'string' } } };
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  assert.ok((await svc.camposVisita(vend.id)).campos.some(c => c.key === 'ufCrm_anexo_txt'), 'sem campo de arquivo, o de texto aparece');
  w.extraFields[1032].ufCrm_anexos = { title: 'Anexos', type: 'file', isMultiple: true };
  const f = await svc.camposVisita(vend.id);
  assert.ok(!f.campos.some(c => c.key === 'ufCrm_anexo_txt'), 'com campo de arquivo, o de texto some');
  assert.equal(f.campos.find(c => c.key === 'ufCrm_anexos').tipo, 'arquivo');
});

test('empresa nunca visitada (sem Última Visita): a primeira visita do Vendedor vai para a semana seguinte; cargos acima seguem o intervalo', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_ULTIMA: '' });                      // hoje = domingo 10/05/2026, classe A
  const r = await svc.sincronizarEmpresa(1);
  assert.equal(r.criados.length, 5);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor')), sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  assert.equal(vend.ufCrm_data, '2026-05-11', 'segunda-feira da semana seguinte, nunca hoje'); assert.equal(vend.stageId, w.stages.aguardando);
  assert.equal(sup.ufCrm_data, '2026-07-09', 'supervisor: hoje + 60 dias (classe A)');
});

test('primeira visita: espalha pelos dias da semana seguinte (segunda a sexta) e não é puxada para hoje depois', async () => {
  const R = require('../lib/rules');
  assert.equal(R.primeiraVisitaData('2026-11-05', 0), '2026-11-09');          // quinta -> segunda seguinte
  assert.equal(R.primeiraVisitaData('2026-11-05', 4), '2026-11-13');          // sexta
  assert.equal(R.primeiraVisitaData('2026-11-05', 5), '2026-11-09');          // volta à segunda
  assert.equal(R.primeiraVisitaData('2026-11-09', 0), '2026-11-16');          // segunda -> segunda da semana que vem
  const { w, svc } = setup({ UF_CRM_MOT_ULTIMA: '' });
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.sincronizarEmpresa(1);
  assert.equal(vend.ufCrm_data, '2026-05-11');
});

test('visita única: só o card do Vendedor é gerado; supervisor, coordenador e gerente acompanham o mesmo registro e o enxergam', async () => {
  const { w, svc } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  const r = await svc.sincronizarEmpresa(1);
  assert.equal(r.criados.length, 1);
  assert.equal(cards(w).length, 1); assert.ok(cards(w)[0].title.endsWith('| Vendedor'));
  const sup = await svc.listarVisitasPag({ uid: 20, escopo: 'auto', status: 'todas', page: 1 });      // 20 = gerente no cadastro
  assert.equal(sup.visitas.length, 1, 'quem está em qualquer cargo da empresa enxerga a mesma visita');
  const estranho = await svc.listarVisitasPag({ uid: 777, escopo: 'auto', status: 'todas', page: 1 });
  assert.equal(estranho.visitas.length, 0);
});

test('participantes extras: quem é adicionado à visita passa a enxergá-la', async () => {
  const { w, svc } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const id = cards(w)[0].id;
  assert.equal((await svc.listarVisitasPag({ uid: 555, escopo: 'auto', status: 'todas', page: 1 })).visitas.length, 0);
  await svc.definirParticipantes(id, { uid: 10, ids: [555] });
  const r = await svc.listarVisitasPag({ uid: 555, escopo: 'auto', status: 'todas', page: 1 });
  assert.equal(r.visitas.length, 1);
  assert.deepEqual(r.visitas[0].participantes.map(x => x.id), [555]);
  await svc.definirParticipantes(id, { uid: 10, ids: [] });
  assert.equal((await svc.listarVisitasPag({ uid: 555, escopo: 'auto', status: 'todas', page: 1 })).visitas.length, 0);
});

test('reconciliação de cadastros: empresa com Vendedor e Classe sem card (edição perdida) ganha a fila sem depender da data de alteração', async () => {
  const { w, svc } = setup();                                      // empresa 1 nunca foi sincronizada
  w.empresa(2, 'Beta Ltda', { UF_CRM_PEÇ_CLASSE: '2', UF_CRM_PEÇ_VENDEDOR: '10', UF_CRM_PEÇ_ULTIMA: '2026-04-01' });
  assert.equal(cards(w).length, 0);
  const r = await svc.reconciliarCadastros();
  assert.equal(r.candidatas, 2); assert.equal(r.processadas, 2); assert.ok(r.criados >= 6);
  assert.ok(cards(w).some(c => c.title.startsWith('Beta') && c.title.endsWith('| Vendedor')));
  assert.ok(cards(w).some(c => c.title.startsWith('Acme') && c.title.endsWith('| Vendedor')));
  assert.equal((await svc.reconciliarCadastros()).candidatas, 0, 'idempotente: quem já tem card não volta');
});

test('lista: Responsável vem do campo da empresa (cargo) e o colaborador do campo enxerga o card', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const sup = cards(w).find(c => c.title.endsWith('| Supervisor'));
  sup.assignedById = 99;                                           // responsável do Bitrix diferente do campo da empresa
  const r = await svc.listarVisitasPag({ uid: 10, escopo: 'auto', status: 'todas', page: 1 });
  const v = r.visitas.find(x => x.id === sup.id);
  assert.ok(v, 'quem está no campo da empresa vê a visita');
  assert.equal(v.responsavel, 10, 'responsável = Supervisor Responsável do cadastro');
});

test('kanban: traz as primeiras visitas de cada coluna e o total por coluna', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const todos = cards(w);
  todos.forEach((c, i) => { c.ufCrm_data = i === 0 ? '2026-05-10' : '2026-04-01'; c.closedate = c.ufCrm_data; });   // 1 de hoje, o resto atrasado
  const r = await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'abertas', page: 1, size: 1, kanban: true });
  assert.equal(r.colunas.dia, 1); assert.ok(r.colunas.atrasada >= 2);
  assert.ok(r.visitas.some(v => v.situacao === 'dia'), 'coluna "dia" aparece mesmo com muitas atrasadas');
  assert.equal(r.visitas.filter(v => v.situacao === 'atrasada').length, 1, 'limite por coluna');
});

test('novo ciclo: remove os cards abertos (com tarefa encerrada), recria só o card do Vendedor e não mexe em Última/Próxima Visita; é retomável', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);                                           // fila antiga: 5 cards (um por cargo)
  const antigos = cards(w).map(c => c.id);
  assert.equal(antigos.length, 5);
  store.setConfig({ cargosFila: ['Vendedor'], ativo: true });
  const ultimaAntes = w.companies[1].UF_CRM_MOT_ULTIMA, proximaAntes = w.companies[1].UF_CRM_MOT_PROXIMA;
  const r = await svc.novoCiclo();
  assert.equal(r.fase, 'concluido'); assert.equal(r.removidos.length, 5); assert.equal(r.criados, 1);
  for (const id of antigos) assert.equal(w.items[1036][id].stageId, w.stages.removido, 'card antigo foi para Removido');
  const novos = cards(w).filter(c => !antigos.includes(c.id));
  assert.equal(novos.length, 1); assert.ok(novos[0].title.endsWith('| Vendedor'));
  assert.equal(w.companies[1].UF_CRM_MOT_ULTIMA, ultimaAntes); assert.equal(w.companies[1].UF_CRM_MOT_PROXIMA, proximaAntes, 'cadastro intacto');
  const de = await svc.novoCiclo();                                          // segunda chamada não repete
  assert.equal(de.fase, 'concluido'); assert.equal(cards(w).length, 6);
});

test('visibilidade pelo Bitrix: com a sessão do usuário vale o que o Bitrix liberou (sem as regras de equipe do app); sem sessão volta ao app', async () => {
  const { w, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  const permitido = new Set();
  const acesso = { ids: async (bearer, et) => (bearer ? (et === 1036 ? permitido : new Set()) : null) };
  const svc = createService({ bitrix: { call: w.call }, store, acesso, clock: () => NOW });
  await svc.sincronizarEmpresa(1);
  const id = cards(w)[0].id;
  assert.equal((await svc.listarVisitasPag({ uid: 555, bearer: 'sessao', escopo: 'auto', status: 'todas', page: 1 })).visitas.length, 0, 'modo app: estranho não vê');
  store.setConfig({ visibilidade: 'bitrix' }); permitido.add(id);
  assert.equal((await svc.listarVisitasPag({ uid: 555, bearer: 'sessao', escopo: 'auto', status: 'todas', page: 1 })).visitas.length, 1, 'modo bitrix: o que o Bitrix liberou aparece');
  permitido.clear();
  assert.equal((await svc.listarVisitasPag({ uid: 10, bearer: 'sessao', escopo: 'auto', status: 'todas', page: 1 })).visitas.length, 0, 'o Bitrix negou: nem o vendedor vê');
  assert.equal((await svc.listarVisitasPag({ uid: 555, escopo: 'auto', status: 'todas', page: 1 })).visitas.length, 0, 'sem sessão: regras do app');
  const vc = await svc.verComo(20);
  assert.equal(vc.total, 1);
});

test('ver o registro: mostra o que o consultor lançou (resultado, campos, quem e quando) a partir do card encerrado', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await svc.registrarVisita(vend.id, { uid: 10, resultado: 'Orçamento enviado ao cliente' });
  const r = await svc.registroVisita(vend.id);
  assert.equal(r.registros.length, 1);
  const reg = r.registros[0];
  assert.ok(reg.titulo.startsWith('Acme'));
  assert.ok(reg.campos.some(c => /Orçamento enviado/.test(c.texto || '')), 'o resultado digitado aparece');
  assert.ok(reg.por !== undefined);
  assert.equal(r.card.empresa, 'Acme Marítima');
});

test('datas iniciais por classe: espalha pelo período da classe em dias úteis e não mexe em quem já tem visita registrada ou foi alterado', async () => {
  const { w, svc, store } = setup({ UF_CRM_MOT_ULTIMA: '', __cfg: { cargosFila: ['Vendedor'] } });
  w.empresa(2, 'Beta Ltda', { UF_CRM_MOT_CLASSE: '3', UF_CRM_MOT_VENDEDOR: '10' });          // classe C
  w.empresa(3, 'Gama Ltda', { UF_CRM_MOT_CLASSE: '2', UF_CRM_MOT_VENDEDOR: '10' });          // classe B, já tem visita registrada
  await svc.sincronizarEmpresa(1); await svc.sincronizarEmpresa(2); await svc.sincronizarEmpresa(3);
  w.items[1032][900] = { id: 900, companyId: 3, title: 'Gama - registro', ufCrm_setor: 'Motores' };
  const prev = await svc.ajustarDatasIniciais({ aplicar: false });
  assert.equal(prev.classes.A.cards, 1); assert.equal(prev.classes.C.cards, 1);
  assert.equal(prev.fora.comRegistro, 1, 'empresa com visita registrada fica de fora');
  assert.equal(prev.classes.A.periodoDias, 30); assert.equal(prev.classes.C.periodoDias, 90);
  const antesGama = cards(w).find(c => c.title.startsWith('Gama')).ufCrm_data;
  const r = await svc.ajustarDatasIniciais({ aplicar: true });
  assert.equal(r.aplicados, 2);
  const A = cards(w).find(c => c.title.startsWith('Acme')).ufCrm_data, C = cards(w).find(c => c.title.startsWith('Beta')).ufCrm_data;
  assert.ok(A < C, 'classe A (30 dias) fica antes da C (90 dias)');
  assert.equal(cards(w).find(c => c.title.startsWith('Gama')).ufCrm_data, antesGama, 'não mexeu na que já tem registro');
  assert.ok(store.historico.some(h => h.tipo === 'ajuste-inicial'));
  const de = await svc.ajustarDatasIniciais({ aplicar: true });
  assert.equal(de.aplicados, 0, 'idempotente');
});

test('Clientes Estratégicos: começa em março, a cada 6 meses, o vendedor altera a data livremente e o card não vence no fim do mês', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_CLASSE: '4', UF_CRM_MOT_ULTIMA: '', __cfg: { cargosFila: ['Vendedor'] } });   // hoje = 10/05/2026
  await svc.sincronizarEmpresa(1);
  const vend = cards(w)[0];
  assert.ok(vend.ufCrm_data.startsWith('2027-03-'), `primeira visita em março: ${vend.ufCrm_data}`);
  assert.equal(vend.ufCrm_classe, 'Clientes Estratégicos');
  // o vendedor muda para qualquer data (outro mês, sem motivo)
  const r = await svc.reprogramar(vend.id, { uid: 10, nova: '2026-12-15', motivo: '' });
  assert.equal(r.ok, true); assert.equal(vend.ufCrm_data, '2026-12-15');
  // não vira "não realizada" no fim do mês, mesmo atrasado de meses anteriores
  vend.ufCrm_data = '2026-03-02'; vend.closedate = '2026-03-02';
  const nr = await svc.encerrarNaoRealizadas();
  assert.equal(nr.marcadas, 0);
});

test('Clientes Estratégicos: com Última visita o próximo é +6 meses; classes comuns continuam com regras e motivo obrigatório', async () => {
  const R = require('../lib/rules');
  assert.equal(R.dataProgramada(R.DEFAULT_CONFIG, { cargo: 'Vendedor', classe: 'E', ultima: '2026-08-31', hoje: '2026-11-16' }), '2027-02-28');
  assert.equal(R.classeDe('Clientes Estratégicos'), 'E'); assert.equal(R.classeDe('C'), 'C');
  assert.ok(R.validarReprogramacao({ atual: '2026-11-20', nova: '2026-12-10', motivo: 'x', hoje: '2026-11-16' }), 'classe comum: mês limitado');
  assert.equal(R.validarReprogramacao({ atual: '2026-11-20', nova: '2027-02-10', motivo: '', hoje: '2026-11-16', livre: true }), null);
  assert.ok(R.validarReprogramacao({ atual: '2026-11-20', nova: '2026-11-10', motivo: '', hoje: '2026-11-16', livre: true }), 'passado não vale');
});

test('empresa que vira Clientes Estratégicos sem Última visita: o card vai para março', async () => {
  const { w, svc } = setup({ UF_CRM_MOT_ULTIMA: '', __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const vend = cards(w)[0];
  assert.ok(vend.ufCrm_data < '2026-12-31');
  w.companies[1].UF_CRM_MOT_CLASSE = '4';
  await svc.sincronizarEmpresa(1);
  assert.ok(vend.ufCrm_data.startsWith('2027-03-'), vend.ufCrm_data);
});

test('contato da visita: lista os contatos da empresa, grava no registro, lembra o último e mantém o histórico ao trocar', async () => {
  const { w, svc } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  w.contacts = {
    1: { ID: 1, COMPANY_ID: 1, NAME: 'Ana', LAST_NAME: 'Souza', POST: 'Compras', PHONE: [{ VALUE: '+5511999990001' }] },
    2: { ID: 2, COMPANY_ID: 1, NAME: 'Bruno', LAST_NAME: 'Lima', POST: 'Manutenção', PHONE: [{ VALUE: '+5511999990002' }, { VALUE: '+551133334444' }] },
    3: { ID: 3, COMPANY_ID: 9, NAME: 'Outro', LAST_NAME: 'Cliente' },
  };
  await svc.sincronizarEmpresa(1);
  const v1 = cards(w)[0];
  const f1 = await svc.camposVisita(v1.id);
  assert.deepEqual(f1.contatos.map(c => c.nome), ['Ana Souza', 'Bruno Lima']);
  assert.equal(f1.contatoPadraoId, null, 'primeira visita: nenhum contato anterior');
  await assert.rejects(() => svc.registrarVisita(v1.id, { uid: 10, resultado: 'x', contatoId: 3 }), /não pertence/);
  await svc.registrarVisita(v1.id, { uid: 10, resultado: 'Reunião com a Ana', contatoId: 1 });
  const reg1 = Object.values(w.items[1032])[0];
  assert.deepEqual(reg1.contactIds, [1]);
  const r1 = await svc.registroVisita(v1.id);
  assert.equal(r1.registros[0].contato.nome, 'Ana Souza');
  assert.deepEqual(r1.registros[0].contato.telefones, ['+5511999990001']);
  // próxima visita: o contato da última já vem escolhido; o cliente trocou para o Bruno
  const v2 = cards(w).find(c => c.id !== v1.id && c.title.endsWith('| Vendedor') && c.stageId !== w.stages.finalizado);
  const f2 = await svc.camposVisita(v2.id);
  assert.equal(f2.contatoPadraoId, 1, 'o último contato vem como padrão');
  await svc.registrarVisita(v2.id, { uid: 10, resultado: 'Agora com o Bruno', contatoId: 2 });
  const r2 = await svc.registroVisita(v2.id);
  assert.equal(r2.registros[0].contato.nome, 'Bruno Lima');
  assert.deepEqual(r2.contatosHistorico.map(c => c.nome).sort(), ['Ana Souza', 'Bruno Lima'], 'o histórico mantém os dois contatos');
  assert.equal(r2.contatosHistorico[0].id, 2, 'o mais recente primeiro');
});

test('excluir visitas: só quem tem permissão; o card vai para Removido, não é recriado e pode ser restaurado', async () => {
  const { w, svc, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const card = cards(w)[0];
  await assert.rejects(() => svc.excluirCard(card.id, { uid: 10 }), /permissão/);
  store.setConfig({ acessoExcluir: [20] });
  assert.equal(svc.podeExcluir(20), true); assert.equal(svc.podeExcluir(10), false);
  const r = await svc.excluirCard(card.id, { uid: 20, motivo: 'Cadastro duplicado', gerarProxima: false });
  assert.equal(r.ok, true); assert.equal(card.stageId, w.stages.removido);
  assert.ok(w.comments.some(c => /excluída/.test(c.COMMENT || '')));
  await svc.sincronizarEmpresa(1);
  assert.equal(cards(w).filter(c => c.stageId !== w.stages.removido).length, 0, 'a sincronização não recria o card excluído');
  assert.equal((await svc.listarExcluidos()).length, 1);
  await assert.rejects(() => svc.excluirCard(card.id, { uid: 20 }), /já foi excluída/);
  await svc.restaurarCard(card.id, { uid: 20 });
  assert.notEqual(card.stageId, w.stages.removido);
  assert.equal((await svc.listarExcluidos()).length, 0);
  store.setConfig({ admins: [30] });
  assert.equal(svc.podeExcluir(30), true, 'administrador também pode');
});

test('classe em branco no cadastro: o card aberto é removido sozinho e volta quando a classe é preenchida', async () => {
  const { w, svc, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const card = cards(w)[0];
  assert.notEqual(card.stageId, w.stages.removido);
  w.companies[1].UF_CRM_MOT_CLASSE = '';                                   // classe apagada no cadastro
  const r = await svc.sincronizarEmpresa(1);
  assert.deepEqual(r.removidosAuto, [card.id]);
  assert.equal(card.stageId, w.stages.removido);
  assert.ok(w.comments.some(c => /removida automaticamente/.test(c.COMMENT || '')));
  assert.equal((await svc.sincronizarEmpresa(1)).removidosAuto, undefined, 'não repete');
  w.companies[1].UF_CRM_MOT_CLASSE = '1';                                  // classe preenchida de novo
  await svc.sincronizarEmpresa(1);
  assert.equal(cards(w).filter(c => c.stageId !== w.stages.removido).length, 1, 'a visita volta a nascer');
  // rede de segurança por hora
  w.companies[1].UF_CRM_MOT_CLASSE = '';
  const rr = await svc.reconciliarSemClasse();
  assert.equal(rr.removidos, 1);
  store.setConfig({ removerSemClasse: false });
  w.companies[1].UF_CRM_MOT_CLASSE = '1'; await svc.sincronizarEmpresa(1);
  w.companies[1].UF_CRM_MOT_CLASSE = '';
  assert.equal((await svc.reconciliarSemClasse()).removidos, 0, 'regra desligada em configuração');
});

test('gestão: supervisor que acompanhou vem da estrutura de departamentos, é gravado no registro, filtra a lista e o registro pode ser editado', async () => {
  const { w, svc, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  w.extraFields = { 1032: { ufCrm_sup: { title: 'Supervisor que acompanhou', type: 'employee' }, ufCrm_ctt: { title: 'Observação extra', type: 'string' } } };
  await svc.campos(true);
  const sups = await svc.supervisoresDoBitrix();
  assert.deepEqual(sups.map(s => s.id).sort(), [20, 30], 'chefes de departamento (Comercial e Diretoria)');
  await svc.sincronizarEmpresa(1);
  const card = cards(w)[0];
  const form = await svc.camposVisita(card.id, { uid: 10 });
  assert.equal(form.gestaoDisponivel, true); assert.equal(form.supervisorPadraoId, 20, 'padrão = chefe do departamento do vendedor');
  assert.ok(!form.campos.some(c => c.key === 'ufCrm_sup'), 'supervisor tem seção própria, fora dos campos genéricos');
  await assert.rejects(() => svc.registrarVisita(card.id, { uid: 10, resultado: 'x', supervisorId: 999 }), /estrutura de departamentos/);
  await svc.registrarVisita(card.id, { uid: 10, resultado: 'Conversa inicial', supervisorId: 20 });
  const rec = Object.values(w.items[1032])[0];
  assert.equal(rec.ufCrm_sup, 20);
  // filtro por supervisor na lista
  const l = await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'todas', sup: '20', page: 1 });
  assert.equal(l.visitas.length, 1); assert.equal(l.visitas[0].supervisorNome, 'Gil Gerente');
  assert.equal((await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'todas', sup: '30', page: 1 })).visitas.length, 0);
  assert.ok(l.opcoes.supervisores.some(x => x.id === 20));
  // edição: vendedor e supervisor escolhido podem; outra pessoa não
  const rv = await svc.registroVisita(card.id, { uid: 20 });
  assert.equal(rv.registros[0].podeEditar, true); assert.equal(rv.registros[0].supervisor.id, 20);
  assert.equal((await svc.registroVisita(card.id, { uid: 777 })).registros[0].podeEditar, false);
  await assert.rejects(() => svc.formEdicao(card.id, rec.id, { uid: 777 }), /não tem permissão para editar/);
  const ed = await svc.formEdicao(card.id, rec.id, { uid: 10 });
  assert.equal(ed.supervisorPadraoId, 20);
  const r = await svc.editarRegistro(card.id, rec.id, { uid: 20, campos: { ufCrm_res: 'Conversa inicial CORRIGIDA' }, supervisorId: 30 });
  assert.equal(r.alterado, true); assert.equal(rec.ufCrm_res, 'Conversa inicial CORRIGIDA'); assert.equal(rec.ufCrm_sup, 30);
  assert.ok(store.historico.some(h => h.tipo === 'edicao-registro' && h.mudancas.some(m => m.campo === 'Supervisor que acompanhou')));
  assert.equal((await svc.editarRegistro(card.id, rec.id, { uid: 10, campos: { ufCrm_res: 'Conversa inicial CORRIGIDA' } })).alterado, false, 'sem mudança não grava');
  const depois = await svc.registroVisita(card.id, { uid: 10 });
  assert.equal(depois.registros[0].edicoes.length, 1);
  assert.equal((await svc.registroVisita(card.id, { uid: 20 })).registros[0].podeEditar, true, 'quem está no cadastro da empresa (gerente) também edita');
  assert.equal((await svc.registroVisita(card.id, { uid: 555 })).registros[0].podeEditar, false);
  store.setConfig({ verTudo: [555] });
  assert.equal((await svc.registroVisita(card.id, { uid: 555 })).registros[0].podeEditar, true, 'quem vê tudo também edita');
});

test('filtro de data "próximos meses" mostra só as visitas depois do mês corrente', async () => {
  const { w, svc } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const c = cards(w)[0]; c.ufCrm_data = '2026-07-15'; c.closedate = '2026-07-15';       // hoje = 10/05/2026
  assert.equal((await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'abertas', per: 'proximos', page: 1 })).visitas.length, 1);
  assert.equal((await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'abertas', per: 'mes', page: 1 })).visitas.length, 0);
});

test('excluir com "gerar a próxima": a visita some e nasce a próxima do ciclo (data + intervalo da classe), sem bloquear a empresa', async () => {
  const { w, svc, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const card = cards(w)[0];                                      // classe A (30 dias), programada 20/05/2026, hoje 10/05/2026
  store.setConfig({ acessoExcluir: [20] });
  const r = await svc.excluirCard(card.id, { uid: 20, motivo: 'Visita antiga' });
  assert.equal(r.proxima.criada, true); assert.equal(r.proxima.data, '2026-06-19', 'data do card (20/05) + 30 dias');
  assert.equal(card.stageId, w.stages.removido);
  const abertos = cards(w).filter(c => c.stageId !== w.stages.removido);
  assert.equal(abertos.length, 1); assert.equal(abertos[0].ufCrm_data, '2026-06-19');
  assert.equal((await svc.listarExcluidos()).length, 0, 'nada bloqueado');
  // visita atrasada: a próxima parte de hoje
  abertos[0].ufCrm_data = '2026-03-01'; abertos[0].closedate = '2026-03-01';
  const r2 = await svc.excluirCard(abertos[0].id, { uid: 20 });
  assert.equal(r2.proxima.data, '2026-06-09', 'hoje (10/05) + 30 dias');
  // sem classe no cadastro: não gera
  w.companies[1].UF_CRM_MOT_CLASSE = '';
  const vivo = cards(w).find(c => c.stageId !== w.stages.removido);
  assert.equal((await svc.excluirCard(vivo.id, { uid: 20 })).proxima.criada, false);
});

test('não realizada: motivo (lista + texto), tarefa para o vendedor com o link do registro, que fecha quando o motivo é informado', async () => {
  const { w, svc, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  w.extraFields = { 1036: { ufCrm_mot: { title: 'Motivo da não realização', type: 'string' }, ufCrm_det: { title: 'Detalhe do motivo', type: 'string' } } };
  await svc.campos(true);
  await svc.sincronizarEmpresa(1);
  const card = cards(w)[0];
  await assert.rejects(() => svc.marcarNaoRealizada(card.id, { uid: 20, motivo: 'Inventado' }), /Motivo inválido/);
  await assert.rejects(() => svc.marcarNaoRealizada(card.id, { uid: 20, motivo: 'Outro' }), /Descreva/);
  // supervisor/gerente (uid 20) marca com motivo: o vendedor recebe a tarefa
  await svc.marcarNaoRealizada(card.id, { uid: 20, motivo: 'Cliente adiou ou cancelou', detalhe: 'Fábrica em parada' });
  assert.equal(card.ufCrm_mot, 'Cliente adiou ou cancelou'); assert.equal(card.ufCrm_det, 'Fábrica em parada');
  const t = w.tasks.find(x => /Informar o motivo/.test(x.title));
  assert.ok(t, 'tarefa criada'); assert.equal(t.status, 2);
  assert.ok(cards(w).some(c => c.id !== card.id && c.stageId !== w.stages.removido), 'a próxima visita do ciclo nasce');
  // vendedor informa/ajusta o motivo: a tarefa fecha
  await svc.informarMotivo(card.id, { uid: 10, motivo: 'Cliente indisponível / sem agenda', detalhe: '' });
  assert.equal(card.ufCrm_mot, 'Cliente indisponível / sem agenda');
  assert.equal(w.tasks.find(x => /Informar o motivo/.test(x.title)).status, 5, 'tarefa encerrada');
  await assert.rejects(() => svc.informarMotivo(cards(w).find(c => c.id !== card.id).id, { uid: 10, motivo: 'Outro', detalhe: 'xx yy' }), /não realizadas/);
  // o próprio vendedor marcando com motivo não gera tarefa
  const outra = cards(w).find(c => c.id !== card.id && c.stageId !== w.stages.removido);
  const antes = w.tasks.length;
  await svc.marcarNaoRealizada(outra.id, { uid: 10, motivo: 'Vendedor sem tempo / agenda cheia' });
  assert.equal(w.tasks.filter(x => /Informar o motivo/.test(x.title)).length, 1, 'sem nova tarefa quando o vendedor mesmo informa');
});

test('não realizadas aparecem mesmo com o filtro padrão "este mês" e a coluna do Kanban nunca some; gestores com visão total editam registros', async () => {
  const { w, svc, store } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  await svc.sincronizarEmpresa(1);
  const card = cards(w)[0];
  card.stageId = w.stages.naoreal || 'DT1036_1:NAOREAL';
  w.stageList.push({ STATUS_ID: 'DT1036_1:NAOREAL', NAME: 'Não realizada' }); w.stages.naoreal = 'DT1036_1:NAOREAL'; card.stageId = 'DT1036_1:NAOREAL';
  card.ufCrm_data = '2026-03-02'; card.closedate = '2026-03-02'; card.updatedTime = new Date(Date.now() + 1000).toISOString();
  await svc.campos(true);
  const r = await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'todas', per: 'mes', page: 1, kanban: true });
  assert.equal(r.colunas.naorealizada, 1, 'a visita não realizada de março aparece com o filtro "este mês"');
  assert.equal(r.counts.naorealizada, 1);
  const hoje = await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'todas', per: 'hoje', page: 1 });
  assert.equal(hoje.visitas.filter(v => v.situacao === 'naorealizada').length, 0, 'filtros explícitos continuam valendo');
});

test('cards antigos de cargos que não geram visita (modelo anterior) não aparecem nas listas', async () => {
  const { w, svc, store } = setup();                                  // modelo antigo: 1 card por cargo
  await svc.sincronizarEmpresa(1);
  assert.equal((await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'todas', page: 1 })).visitas.length, 5);
  store.setConfig({ cargosFila: ['Vendedor'] });
  const r = await svc.listarVisitasPag({ uid: 30, escopo: 'todas', status: 'todas', page: 1 });
  assert.deepEqual(r.visitas.map(v => v.cargo), ['Vendedor'], 'só o vendedor aparece');
});

test('contatos da visita: seleção múltipla é gravada, vem marcada na próxima visita e pode ser editada', async () => {
  const { w, svc } = setup({ __cfg: { cargosFila: ['Vendedor'] } });
  w.contacts = {
    1: { ID: 1, COMPANY_ID: 1, NAME: 'Ana', LAST_NAME: 'Souza', PHONE: [{ VALUE: '+5511999990001' }] },
    2: { ID: 2, COMPANY_ID: 1, NAME: 'Bruno', LAST_NAME: 'Lima' },
    3: { ID: 3, COMPANY_ID: 1, NAME: 'Carla', LAST_NAME: 'Dias' },
    9: { ID: 9, COMPANY_ID: 7, NAME: 'Fora', LAST_NAME: 'Da Empresa' },
  };
  await svc.sincronizarEmpresa(1);
  const v1 = cards(w)[0];
  await assert.rejects(() => svc.registrarVisita(v1.id, { uid: 10, resultado: 'x', contatoIds: [1, 9] }), /não pertence/);
  await svc.registrarVisita(v1.id, { uid: 10, resultado: 'Reunião com duas pessoas', contatoIds: [1, 2] });
  const rec = Object.values(w.items[1032])[0];
  assert.deepEqual(rec.contactIds, [1, 2]); assert.equal(rec.contactId, 1);
  const r1 = await svc.registroVisita(v1.id);
  assert.deepEqual(r1.registros[0].contatos.map(c => c.nome), ['Ana Souza', 'Bruno Lima']);
  const v2 = cards(w).find(c => c.id !== v1.id && c.stageId !== w.stages.finalizado);
  assert.deepEqual((await svc.camposVisita(v2.id, { uid: 10 })).contatoPadraoIds, [1, 2], 'os contatos da última visita vêm marcados');
  // edição: troca Ana por Carla
  const e = await svc.editarRegistro(v1.id, rec.id, { uid: 10, campos: {}, contatoIds: [2, 3] });
  assert.equal(e.alterado, true); assert.deepEqual(rec.contactIds, [2, 3]);
  assert.ok(e.mudancas.some(m => m.campo === 'Contatos da visita' && /Ana/.test(m.de) && /Carla/.test(m.para)));
  const hist = (await svc.registroVisita(v1.id)).contatosHistorico.map(c => c.nome).sort();
  assert.deepEqual(hist, ['Bruno Lima', 'Carla Dias']);
});

test('limparAbertas: prévia não altera; aplicar remove os abertos até a data e gera a próxima', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const antes = cards(w).filter(c => c.stageId !== w.stages.removido).length;
  const p = await svc.limparAbertas({ ate: '2026-12-31' });
  assert.equal(p.aplicado, false); assert.ok(p.alvo >= 1);
  assert.equal(cards(w).filter(c => c.stageId !== w.stages.removido).length, antes);
  const r = await svc.limparAbertas({ ate: '2026-05-31', aplicar: true });
  assert.ok(r.removidos >= 1 && r.falhas === 0);
  assert.equal(w.items[1036][vend.id].stageId, w.stages.removido);
  const novo = cards(w).find(c => c.title.endsWith('| Vendedor') && c.id !== vend.id && c.stageId !== w.stages.removido);
  assert.ok(novo && novo.ufCrm_data > '2026-05-31', 'próxima visita gerada depois da data limite');
});

test('avisosDoDia: vendedor é avisado do que tem hoje e atrasado; só uma vez por dia; desligado não envia', async () => {
  const { w, svc, store } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  vend.ufCrm_data = '2026-05-08'; vend.closedate = '2026-05-08';          // atrasada em relação a 10/05
  assert.deepEqual(await svc.avisosDoDia(), { pulado: 'desligado' });
  store.setConfig({ avisosAtivo: true });
  const r = await svc.avisosDoDia({ forcar: true });
  assert.ok(r.vendedores >= 1, 'o vendedor recebeu aviso');
  const n = w.notifs.find(x => +x.USER_ID === 10);
  assert.match(n.MESSAGE, /atrasada/);
  assert.match(n.MESSAGE, /Acme/);
  const antes = w.notifs.length;
  assert.deepEqual(await svc.avisosDoDia(), { pulado: 'já enviado' });
  assert.equal(w.notifs.length, antes, 'não repete no mesmo dia');
});

test('pendências de cadastro: empresa sem classe entra na lista e sai quando corrigida; log não se repete', async () => {
  const { w, svc, store } = setup();
  w.companies[1].UF_CRM_MOT_CLASSE = '';
  await svc.sincronizarEmpresa(1, { forcar: true });
  const p = svc.listarPendencias();
  assert.equal(p.length, 1); assert.match(p[0].nome, /Acme/); assert.ok(p[0].itens.length);
  const n1 = store.logs.filter(x => x.tipo === 'pendencia').length;
  await svc.sincronizarEmpresa(1, { forcar: true });
  assert.equal(store.logs.filter(x => x.tipo === 'pendencia').length, n1, 'mesma pendência não polui o log');
  w.companies[1].UF_CRM_MOT_CLASSE = '1';
  await svc.sincronizarEmpresa(1, { forcar: true });
  assert.equal(svc.listarPendencias().filter(x => x.id === 1).length, 0);
});

test('backup diário do estado: cria uma vez por dia e guarda só as últimas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-bk-'));
  const st = createStore(dir); st.setConfig({ x: 1 });
  assert.match(st.backupDiario('2026-05-01', 3), /state-2026-05-01\.json\.gz/);
  assert.equal(st.backupDiario('2026-05-01', 3), null, 'não repete no mesmo dia');
  for (const d of ['2026-05-02', '2026-05-03', '2026-05-04']) st.backupDiario(d, 3);
  const nomes = st.listaBackups().map(b => b.arquivo);
  assert.deepEqual(nomes, ['state-2026-05-04.json.gz', 'state-2026-05-03.json.gz', 'state-2026-05-02.json.gz']);
  const lido = JSON.parse(require('zlib').gunzipSync(fs.readFileSync(path.join(dir, 'backup', nomes[0]))));
  assert.equal(lido.config.x, 1);
});

test('criar contato novo na empresa da visita: valida, bloqueia duplicado e aparece na lista', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  await assert.rejects(svc.criarContato(vend.id, { uid: 10, nome: 'A' }), /nome do contato/);
  await assert.rejects(svc.criarContato(vend.id, { uid: 10, nome: 'Ana', email: 'x' }), /E-mail inválido/);
  await assert.rejects(svc.criarContato(vend.id, { uid: 10, nome: 'Ana', telefone: '123' }), /Telefone inválido/);
  const r = await svc.criarContato(vend.id, { uid: 10, nome: 'Ana', sobrenome: 'Souza', cargo: 'Compras', telefone: '(22) 99999-1234', email: 'ANA@x.com' });
  assert.equal(r.contato.nome, 'Ana Souza'); assert.equal(r.contato.cargo, 'Compras');
  const salvo = w.contacts[r.contato.id]; assert.equal(String(salvo.COMPANY_ID), '1'); assert.equal(salvo.EMAIL[0].VALUE, 'ana@x.com');
  await assert.rejects(svc.criarContato(vend.id, { uid: 10, nome: 'ana', sobrenome: 'souza' }), /Já existe o contato/);
  const form = await svc.camposVisita(vend.id);
  assert.ok(form.contatos.some(c => c.nome === 'Ana Souza'), 'novo contato já aparece no formulário');
  const reg = await svc.registrarVisita(vend.id, { uid: 10, resultado: 'Visita feita', contatoIds: [r.contato.id] });
  assert.ok(reg.visita);
});

test('participantes da visita (usuários do Bitrix) ficam gravados como observadores; edição registra a mudança', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const r = await svc.registrarVisita(vend.id, { uid: 10, resultado: 'Visita feita', participantes: [10, 11, 11, 12] });
  const v = w.items[1032][r.visita];
  assert.deepEqual(v.observers, [11, 12], 'sem repetir e sem o próprio autor');
  assert.ok(r.passos.some(p => /2 participante/.test(p)));
  const e = await svc.editarRegistro(vend.id, r.visita, { uid: 10, participantes: [12] });
  assert.ok(e.alterado && e.mudancas.some(m => m.campo === 'Participantes'));
  assert.deepEqual(w.items[1032][r.visita].observers, [12]);
  const igual = await svc.editarRegistro(vend.id, r.visita, { uid: 10, participantes: [12] });
  assert.equal(igual.alterado, false);
});

test('próxima visita escolhida na hora do registro: valida a data e cria o card nela', async () => {
  const { w, svc } = setup();
  await svc.sincronizarEmpresa(1);
  const vend = cards(w).find(c => c.title.endsWith('| Vendedor'));
  const form = await svc.camposVisita(vend.id); assert.ok(form.proximaAuto, 'mostra a data automática');
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, resultado: 'ok', proximaData: '2026-05-10' }), /data futura/);
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, resultado: 'ok', proximaData: '2026-05-16' }), /dia útil/);      // sábado
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, resultado: 'ok', proximaData: '2028-05-12' }), /12 meses/);
  await assert.rejects(svc.registrarVisita(vend.id, { uid: 10, resultado: 'ok', proximaData: 'amanha' }), /inválida/);
  const r = await svc.registrarVisita(vend.id, { uid: 10, resultado: 'ok', proximaData: '2026-07-15' });
  assert.equal(r.proximaData, '2026-07-15');
  const novo = cards(w).find(c => c.id === r.proximoCard);
  assert.equal(novo.ufCrm_data, '2026-07-15', 'card criado na data escolhida');
});
