'use strict';
// Testes da TRAVA (real-guarda.js) — só com buscar de mentira: nenhum pedido sai desta máquina.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarGuarda, MARCA } = require('./real-guarda');

const HOST = 'portal.exemplo.invalid';
const BASE = `https://${HOST}/rest/1/abcdefgh/`;

// Bitrix24 de mentira: anota o que chegou e devolve um resultado por método (ids crescentes nas criações).
function montar(opcoes = {}) {
  const chegou = [];
  let proximo = 100;
  const respostas = opcoes.respostas || {};
  const buscar = async (url, o = {}) => {
    const u = new URL(url);
    const metodo = u.pathname.split('/').pop();
    chegou.push({ url: String(url), metodo, o });
    if ((o.method || 'GET') === 'GET') return new Response('%PDF-1.4', { status: 200 });
    let result;
    if (respostas[metodo] !== undefined) result = typeof respostas[metodo] === 'function' ? respostas[metodo]() : respostas[metodo];
    else if (metodo === 'tasks.task.add') result = { task: { id: String(++proximo) } };
    else if (/addsubfolder|uploadfile/.test(metodo)) result = { ID: ++proximo, NAME: 'x' };
    else if (/\.add$/.test(metodo)) result = ++proximo;
    else result = true;
    return new Response(JSON.stringify({ result }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const g = criarGuarda({ buscar, host: HOST, responsaveis: [11], raizes: [3, 35], ...(opcoes.guarda || {}) });
  const post = (metodo, corpo, url) => g(url || BASE + metodo, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });
  async function chamar(metodo, corpo, url) {
    const r = await post(metodo, corpo, url);
    const d = await r.json().catch(() => null);
    return { status: r.status, d };
  }
  return { g, chegou, chamar, post };
}
const saiu = async (t, metodo, corpo) => {
  const antes = t.chegou.length;
  const r = await t.chamar(metodo, corpo);
  assert.equal(r.status, 200, `${metodo} deveria passar: ${JSON.stringify(r.d)}`);
  assert.equal(t.chegou.length, antes + 1);
  return r.d.result;
};
const barrou = async (t, metodo, corpo, trecho) => {
  const antes = t.chegou.length, v = t.g.violacoes.length;
  const r = await t.chamar(metodo, corpo);
  assert.equal(r.status, 403, `${metodo} deveria ser barrado`);
  assert.equal(r.d.error, 'GUARDA_BARROU');
  assert.equal(t.chegou.length, antes, 'pedido barrado não pode sair');
  assert.equal(t.g.violacoes.length, v + 1);
  if (trecho) assert.match(t.g.violacoes.at(-1).motivo, trecho);
};
// Monta uma rodada com empresa, contato e negócio da rodada.
async function rodada(t) {
  const empresa = await saiu(t, 'crm.company.add', { fields: { TITLE: `${MARCA} Parceira`, COMPANY_TYPE: 'PARTNER' } });
  const contato = await saiu(t, 'crm.contact.add', { fields: { NAME: '[TESTE', LAST_NAME: 'AUTOMÁTICO - pode apagar] Cliente', EMAIL: [{ VALUE: 'a@example.com', VALUE_TYPE: 'WORK' }], PHONE: [{ VALUE: '51900001234' }] } });
  const negocio = await saiu(t, 'crm.deal.add', { fields: { TITLE: 'Caso qualquer', COMPANY_ID: empresa, CONTACT_ID: contato } });
  return { empresa, contato, negocio };
}

test('construção exige buscar e host', () => {
  assert.throws(() => criarGuarda({ host: HOST }), /buscar/);
  assert.throws(() => criarGuarda({ buscar: async () => {} }), /host/);
});

test('endereço: só https, só o host permitido, sem usuário/senha, prefixo respeitado', async () => {
  const t = montar({ guarda: { prefixo: '/rest/1/abcdefgh/' } });
  await saiu(t, 'crm.deal.list', {});
  for (const url of [`http://${HOST}/rest/1/abcdefgh/crm.deal.list`, 'https://outro.invalid/rest/1/abcdefgh/crm.deal.list',
    `https://${HOST}.outro.invalid/rest/1/abcdefgh/crm.deal.list`, `https://u:s@${HOST}/rest/1/abcdefgh/crm.deal.list`,
    `https://${HOST}/rest/2/outra/crm.deal.list`, `https://${HOST}/rest/1/abcdefgh/x/crm.deal.list`, 'nada disso']) {
    const antes = t.chegou.length;
    const r = await t.chamar('crm.deal.list', {}, url);
    assert.equal(r.status, 403, url);
    assert.equal(t.chegou.length, antes);
  }
});

test('GET só para download, sem corpo; outros verbos barrados', async () => {
  const t = montar();
  assert.equal((await t.g(`${BASE}download/?token=disk%7C5`)).status, 200);
  assert.equal((await t.g(`https://${HOST}/rest/download.json?token=x`)).status, 200);
  assert.equal((await t.g(`${BASE}crm.deal.delete?id=1`)).status, 403);
  assert.equal((await t.g(`${BASE}download/`, { method: 'GET', body: '{}' })).status, 403);
  assert.equal((await t.g(`${BASE}crm.deal.list`, { method: 'PUT', body: '{}' })).status, 403);
  assert.equal((await t.g(`${BASE}crm.deal.list`, { method: 'DELETE' })).status, 403);
  assert.equal(t.chegou.length, 2);
});

test('POST: sem query string, corpo JSON de objeto, nome de método válido', async () => {
  const t = montar();
  assert.equal((await t.post('crm.deal.list', {}, `${BASE}crm.deal.list?id=1`)).status, 403);
  await barrou(t, 'crm.deal.list', 'não é json', /não é JSON/);
  await barrou(t, 'crm.deal.list', '[1,2]', /não é objeto/);
  assert.equal((await t.g(`${BASE}crm.deal.list`, { method: 'POST', body: Buffer.from('{}') })).status, 403);
  assert.equal((await t.post('', {}, `${BASE}crm%2Edeal%2Edelete`)).status, 403);
  assert.equal(t.chegou.length, 0);
});

test('leitura passa; batch só de leituras passa; método desconhecido e batch com escrita são barrados; maiúsculas não contornam', async () => {
  const t = montar();
  for (const m of ['crm.deal.list', 'crm.deal.get', 'user.get', 'disk.folder.getchildren', 'tasks.task.list', 'CRM.DEAL.LIST', 'crm.deal.list.json']) await saiu(t, m, {});
  await barrou(t, 'batch', { cmd: { a: 'crm.deal.delete?id=1' } }, /não é leitura/);
  await barrou(t, 'batch', { halt: 0, cmd: { a: 'crm.deal.list?start=50', b: 'CRM.DEAL.UPDATE?id=1&fields[TITLE]=x' } }, /não é leitura/);
  await barrou(t, 'batch', { cmd: { a: 'batch?cmd[x]=crm.deal.delete' } }, /não é leitura/);
  await barrou(t, 'batch', { cmd: {} }, /sem comandos/);
  await barrou(t, 'batch', { cmd: { a: { metodo: 'crm.deal.list' } } }, /não é texto/);
  await barrou(t, 'batch', { cmd: { a: 'crm.deal.list' }, CMD: { b: 'crm.deal.delete?id=1' } }, /repetida/);
  await saiu(t, 'batch', { halt: 0, cmd: { p1: 'crm.deal.list?start=50&filter[CATEGORY_ID]=17', p2: 'crm.deal.list?start=100' } });
  await saiu(t, 'batch', { cmd: ['user.get?ID=1', 'disk.folder.getchildren?id=37'] });
  await barrou(t, 'crm.lead.add', { fields: { TITLE: MARCA } }, /fora da lista/);
  await barrou(t, 'user.update', { ID: 1 }, /fora da lista/);
  await barrou(t, 'crm.deal.userfield.add', {}, /fora da lista/);
  await barrou(t, 'CRM.DEAL.DELETE', { id: 1 }, /não é desta rodada/);
  await barrou(t, 'Crm.Deal.Update', { id: 1, fields: { TITLE: 'x' } }, /não é desta rodada/);
});

test('empresa: add só com a marca no TITLE; update/delete só da rodada; TITLE não perde a marca', async () => {
  const t = montar();
  await barrou(t, 'crm.company.add', { fields: { TITLE: 'Empresa de verdade' } }, /marca/);
  await barrou(t, 'crm.company.add', { fields: { TITLE: `${MARCA} x`, title: 'outra' } }, /repetida/);
  const id = await saiu(t, 'crm.company.add', { fields: { TITLE: `${MARCA} Parceira` } });
  assert.ok(t.g.pertence('empresa', id));
  await saiu(t, 'crm.company.update', { id: String(id), fields: { UF_CRM_X: 1 } });
  await barrou(t, 'crm.company.update', { id: 1, fields: { UF_CRM_X: 1 } }, /não é desta rodada/);
  await barrou(t, 'crm.company.update', { id, fields: { TITLE: 'sem marca' } }, /marca/);
  await barrou(t, 'crm.company.update', { id: [id], fields: {} }, /id inválido/);
  await barrou(t, 'crm.company.update', { id: `${id} `, fields: {} }, /id inválido/);
  await barrou(t, 'crm.company.update', { id, ID: 1, fields: {} }, /repetida/);
  await barrou(t, 'crm.company.delete', { id: 1 });
  await saiu(t, 'crm.company.delete', { id });
});

test('contato: marca em NAME/LAST_NAME; e-mail e telefone só de teste; update/delete só da rodada', async () => {
  const t = montar();
  await barrou(t, 'crm.contact.add', { fields: { NAME: 'Maria', LAST_NAME: 'Silva' } }, /marca/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, EMAIL: [{ VALUE: 'pessoa@gmail.com' }] } }, /EMAIL/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, PHONE: [{ VALUE: '+55 51 99876-5432' }] } }, /PHONE/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, PHONE: '51998765432' } }, /PHONE/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, EMAIL: [{ VALUE: { x: 1 } }] } }, /texto/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, COMPANY_ID: 7 } }, /não é desta rodada/);
  const id = await saiu(t, 'crm.contact.add', { fields: { NAME: MARCA, LAST_NAME: 'Cliente', EMAIL: [{ VALUE: 'a@example.com' }], PHONE: [{ VALUE: '+55 (51) 90000-1234' }] } });
  await saiu(t, 'crm.contact.add', { fields: { NAME: '[TESTE', LAST_NAME: 'AUTOMÁTICO - pode apagar] Outro', email: [{ value: 'b@teste.test' }] } });
  await saiu(t, 'crm.contact.update', { id, fields: { PHONE: [{ ID: 5, DELETE: 'Y' }] } });
  await barrou(t, 'crm.contact.update', { id, fields: { NAME: 'Maria' } }, /marca/);
  await barrou(t, 'crm.contact.update', { id, fields: { EMAIL: [{ VALUE: 'real@empresa.com.br' }] } }, /EMAIL/);
  await barrou(t, 'crm.contact.update', { id: 1, fields: {} }, /não é desta rodada/);
  await barrou(t, 'crm.contact.delete', { id: 1 });
  await saiu(t, 'crm.contact.delete', { id: String(id) });
});

test('negócio: add com empresa/contato da rodada ou marca; ligações só para registros da rodada', async () => {
  const t = montar();
  const { empresa, contato, negocio } = await rodada(t);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'Caso' } }, /sem empresa/);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: MARCA, COMPANY_ID: 1 } }, /COMPANY_ID/);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'x', COMPANY_ID: empresa, CONTACT_ID: 1 } }, /CONTACT_ID/);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'x', CONTACT_IDS: [contato, 1] } }, /CONTACT_IDS/);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'x', CONTACT_IDS: [`${contato}`, [1]] } }, /id inválido/);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'x', COMPANY_ID: `${empresa}abc` } }, /id inválido/);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'x', COMPANY_ID: empresa, ASSIGNED_BY_ID: 5 } }, /responsáveis/);
  await saiu(t, 'crm.deal.add', { fields: { TITLE: 'x', CONTACT_IDS: [String(contato)] } });
  await saiu(t, 'crm.deal.add', { fields: { TITLE: `${MARCA} sem ligação`, COMPANY_ID: 0 } });
  await saiu(t, 'crm.deal.add', { fields: { TITLE: 'x', COMPANY_ID: String(empresa), ASSIGNED_BY_ID: '11' } });
  await saiu(t, 'crm.deal.update', { id: negocio, fields: { STAGE_ID: 'C17:NEW', COMPANY_ID: 0 } });
  await barrou(t, 'crm.deal.update', { id: 1, fields: {} }, /não é desta rodada/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: { COMPANY_ID: 1 } }, /COMPANY_ID/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: { CONTACT_ID: '1' } }, /CONTACT_ID/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: { company_id: 1 } }, /COMPANY_ID/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: { CONTACT_IDS: [contato, 99] } }, /CONTACT_IDS/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: 'texto' }, /fields/);
  await barrou(t, 'crm.deal.delete', { id: 1 });
  await saiu(t, 'crm.deal.delete', { ID: negocio });
});

test('ligações entre registros (items.set, company.contact.add…): dono e alvo da rodada', async () => {
  const t = montar();
  const { empresa, contato, negocio } = await rodada(t);
  await saiu(t, 'crm.deal.contact.items.set', { id: negocio, items: [{ CONTACT_ID: contato }] });
  await barrou(t, 'crm.deal.contact.items.set', { id: negocio, items: [{ CONTACT_ID: contato }, { CONTACT_ID: 1 }] });
  await barrou(t, 'crm.deal.contact.items.set', { id: 1, items: [] });
  await barrou(t, 'crm.deal.contact.items.set', { id: negocio, items: { CONTACT_ID: contato } }, /lista/);
  await saiu(t, 'crm.deal.contact.add', { id: negocio, fields: { CONTACT_ID: contato } });
  await barrou(t, 'crm.deal.contact.add', { id: negocio, fields: { CONTACT_ID: 1 } });
  await saiu(t, 'crm.company.contact.add', { id: empresa, fields: { CONTACT_ID: contato } });
  await barrou(t, 'crm.company.contact.add', { id: 1, fields: { CONTACT_ID: contato } });
  await barrou(t, 'crm.company.contact.items.set', { id: empresa, items: [{ CONTACT_ID: 2 }] });
  await saiu(t, 'crm.contact.company.items.set', { id: contato, items: [{ COMPANY_ID: empresa }] });
  await barrou(t, 'crm.contact.company.add', { id: contato, fields: { COMPANY_ID: 1 } });
});

test('comentário: só em entidade da rodada; update/delete só comentário da rodada', async () => {
  const t = montar();
  const { empresa, contato, negocio } = await rodada(t);
  const c = await saiu(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: negocio, COMMENT: 'oi' } });
  await saiu(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'CONTACT', ENTITY_ID: String(contato), COMMENT: 'oi' } });
  await saiu(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'company', ENTITY_ID: empresa, COMMENT: 'oi' } });
  await barrou(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: 1, COMMENT: 'oi' } }, /não é desta rodada/);
  await barrou(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'contact', ENTITY_ID: negocio, COMMENT: 'oi' } }, /não é desta rodada/);
  await barrou(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'lead', ENTITY_ID: negocio, COMMENT: 'oi' } }, /ENTITY_TYPE/);
  await barrou(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: negocio, entity_id: 1, COMMENT: 'oi' } }, /repetida/);
  await saiu(t, 'crm.timeline.comment.delete', { id: c, ownerTypeId: 2, ownerId: negocio });
  await barrou(t, 'crm.timeline.comment.delete', { id: 1 });
  await barrou(t, 'crm.timeline.comment.update', { id: 1, fields: { COMMENT: 'x' } });
});

test('tarefa: ligada a negócio da rodada ou com marca; responsável na lista; update/complete/renew/delete só da rodada', async () => {
  const t = montar();
  const { negocio, contato } = await rodada(t);
  const r = await saiu(t, 'tasks.task.add', { fields: { TITLE: 'Prazo · Cliente', RESPONSIBLE_ID: 11, UF_CRM_TASK: [`D_${negocio}`] } });
  const tarefa = Number(r.task.id);
  assert.ok(t.g.pertence('tarefa', tarefa));
  await saiu(t, 'tasks.task.add', { fields: { TITLE: `${MARCA} lembrete`, RESPONSIBLE_ID: '11' } });
  await barrou(t, 'tasks.task.add', { fields: { TITLE: 'Lembrete', RESPONSIBLE_ID: 11 } }, /sem negócio/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA, RESPONSIBLE_ID: 1 } }, /responsáveis/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA } }, /RESPONSIBLE_ID ausente/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA, RESPONSIBLE_ID: 11, ACCOMPLICES: [11, 5] } }, /ACCOMPLICES/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA, RESPONSIBLE_ID: 11, AUDITORS: [7] } }, /AUDITORS/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA, RESPONSIBLE_ID: 11, UF_CRM_TASK: ['D_1'] } }, /não é desta rodada/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: 'x', RESPONSIBLE_ID: 11, UF_CRM_TASK: [`D_${negocio}`, 'D_1'] } }, /não é desta rodada/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: 'x', RESPONSIBLE_ID: 11, UF_CRM_TASK: [`L_${negocio}`] } }, /não conhece/);
  await saiu(t, 'tasks.task.add', { fields: { TITLE: 'x', RESPONSIBLE_ID: 11, UF_CRM_TASK: [`C_${contato}`, `D_${negocio}`] } });
  await saiu(t, 'tasks.task.update', { taskId: tarefa, fields: { DEADLINE: '2026-12-31T18:00:00' } });
  await barrou(t, 'tasks.task.update', { taskId: tarefa, fields: { RESPONSIBLE_ID: 1 } }, /responsáveis/);
  await barrou(t, 'tasks.task.update', { taskId: tarefa, fields: { UF_CRM_TASK: ['D_1'] } }, /não é desta rodada/);
  await barrou(t, 'tasks.task.update', { taskId: 1, fields: {} });
  await barrou(t, 'tasks.task.update', { taskid: tarefa, taskId: 1, fields: {} }, /repetida/);
  for (const m of ['tasks.task.complete', 'tasks.task.renew', 'tasks.task.delete']) { await barrou(t, m, { taskId: 1 }); await saiu(t, m, { taskId: String(tarefa) }); }
});

test('Drive: subpasta sob pasta da rodada ou sob raiz do app com a marca; upload só em pasta da rodada; apagar só da rodada', async () => {
  const t = montar();
  const { empresa } = await rodada(t);
  await barrou(t, 'disk.folder.addsubfolder', { id: 3, data: { NAME: 'Cliente de verdade' } }, /marca/);
  await barrou(t, 'disk.folder.addsubfolder', { id: 99, data: { NAME: MARCA } }, /nem raiz/);
  await barrou(t, 'disk.folder.addsubfolder', { id: 3, data: { NAME: 'Empresa 1' } }, /marca/);
  await barrou(t, 'disk.folder.addsubfolder', { id: 3, data: 'x' }, /data/);
  const p1 = (await saiu(t, 'disk.folder.addsubfolder', { id: 3, data: { NAME: `000.000.000-00 - ${MARCA} Cliente` } })).ID;
  await saiu(t, 'disk.folder.addsubfolder', { id: '35', data: { NAME: '_Teste Automático 1' } });
  await saiu(t, 'disk.folder.addsubfolder', { id: 3, data: { NAME: `Empresa ${empresa}` } });
  const p2 = (await saiu(t, 'disk.folder.addsubfolder', { id: p1, data: { NAME: 'SOL-2026-0001' } })).ID;
  const arq = (await saiu(t, 'disk.folder.uploadfile', { id: p2, data: { NAME: 'a.pdf' }, fileContent: ['a.pdf', 'JVBERi0='] })).ID;
  await barrou(t, 'disk.folder.uploadfile', { id: 3, data: { NAME: 'a.pdf' }, fileContent: ['a.pdf', 'x'] }, /não é desta rodada|raiz/);
  await barrou(t, 'disk.file.markdeleted', { id: 1 });
  await saiu(t, 'disk.file.markdeleted', { id: arq });
  await saiu(t, 'disk.file.delete', { id: arq });
  await barrou(t, 'disk.folder.deletetree', { id: 3 });
  await barrou(t, 'disk.folder.markdeleted', { id: 35 });
  await saiu(t, 'disk.folder.deletetree', { id: p1 });
  await barrou(t, 'disk.folder.rename', { id: p1, newName: 'x' }, /fora da lista/);
});

test('posse anotada pela resposta: criação recusada pelo Bitrix24 não entra; resposta sem JSON também não', async () => {
  const chegou = [];
  const g = criarGuarda({ host: HOST, responsaveis: [11], buscar: async (url) => { chegou.push(url); return new Response(JSON.stringify({ error: 'X', error_description: 'não' }), { status: 400 }); } });
  const r = await g(`${BASE}crm.company.add`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { TITLE: MARCA } }) });
  assert.equal(r.status, 400);
  assert.equal(g.criados.empresa.size, 0);
  const g2 = criarGuarda({ host: HOST, buscar: async () => new Response('<html>', { status: 200 }) });
  await g2(`${BASE}crm.company.add`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { TITLE: MARCA } }) });
  assert.equal(g2.criados.empresa.size, 0);
});

test('adotar só o que tem a marca; pertence/criados expostos', async () => {
  const t = montar();
  assert.throws(() => t.g.adotar('negocio', 5, 'Caso real'), /sem a marca/);
  assert.throws(() => t.g.adotar('negocio', 'x', MARCA), /id inválido/);
  assert.throws(() => t.g.adotar('lead', 5, MARCA), /tipo desconhecido/);
  assert.equal(t.g.adotar('negocio', '5', `${MARCA} caso`), 5);
  assert.equal(t.g.adotar('pasta', 6, '_teste automatico 3'), 6);
  assert.throws(() => t.g.adotar('pasta', 7, 'Empresa 7'), /sem a marca/);
  assert.ok(t.g.pertence('negocio', 5) && t.g.pertence('pasta', '6'));
  await saiu(t, 'crm.deal.delete', { id: 5 });
});

test('rota que lê amplo e grava em lote: só o registro alheio é barrado, os da rodada passam', async () => {
  const t = montar();
  const { negocio } = await rodada(t);
  const lote = [negocio, 1, 2];
  const status = [];
  for (const id of lote) status.push((await t.chamar('crm.deal.update', { id, fields: { STAGE_ID: 'C29:WON' } })).status);
  assert.deepEqual(status, [200, 403, 403]);
  assert.equal(t.g.violacoes.length, 2);
  assert.equal(t.chegou.filter((c) => c.metodo === 'crm.deal.update').length, 1);
});

// ---------------------------------------------------------------------------------------------------------------
// Furos achados na revisão adversária (cada teste falhava antes da correção correspondente na trava)
// ---------------------------------------------------------------------------------------------------------------
test('furo: corpo JSON enviado como formulário (o Bitrix24 leria id=1 escondido num texto) é barrado; Content-Type tem de ser JSON', async () => {
  const t = montar();
  const { negocio } = await rodada(t);
  const corpo = JSON.stringify({ id: negocio, fields: { COMMENTS: 'x' }, z: 'a&id=1&fields[TITLE]=y&w=' });
  const antes = t.chegou.length;
  for (const headers of [{ 'Content-Type': 'application/x-www-form-urlencoded' }, {}, { 'Content-Type': 'text/plain' }, { 'Content-Type': 'multipart/form-data; boundary=x' },
    [['Content-Type', 'application/json'], ['Content-Type', 'application/x-www-form-urlencoded']]]) {
    const r = await t.g(`${BASE}crm.deal.update`, { method: 'POST', headers, body: corpo });
    assert.equal(r.status, 403, JSON.stringify(headers));
  }
  assert.equal(t.chegou.length, antes);
  assert.equal((await t.g(`${BASE}crm.deal.update`, { method: 'POST', headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }), body: JSON.stringify({ id: negocio, fields: {} }) })).status, 200);
});

test('furo: GET "download" pendurado em caminho de método de escrita é barrado (com e sem prefixo)', async () => {
  const com = montar({ guarda: { prefixo: '/rest/1/abcdefgh/' } });
  assert.equal((await com.g(`${BASE}crm.deal.delete/download?id=1`)).status, 403);
  assert.equal((await com.g(`${BASE}crm.deal.delete/download/?id=1`)).status, 403);
  assert.equal((await com.g(`https://${HOST}/rest/crm.deal.delete/download.json?id=1`)).status, 403);
  assert.equal((await com.g(`${BASE}download/?token=disk%7C5`)).status, 200);
  assert.equal((await com.g(`https://${HOST}/rest/download.json?token=x`)).status, 200);
  const sem = montar();
  assert.equal((await sem.g(`${BASE}crm.deal.delete/download?id=1`)).status, 403);
  assert.equal((await sem.g(`https://${HOST}/rest/1/abcdefgh/x/y/download`)).status, 403);
  assert.equal((await sem.g(`${BASE}download/?token=disk%7C5`)).status, 200);
  assert.equal(com.chegou.length + sem.chegou.length, 3);
});

test('furo: sem prefixo, POST com mais de um trecho depois da chave (método de escrita escondido antes do último) é barrado', async () => {
  const t = montar();
  assert.equal((await t.post('', {}, `${BASE}crm.deal.delete/crm.deal.list`)).status, 403);
  assert.equal((await t.post('', {}, `https://${HOST}/crm.deal.list`)).status, 403);
  assert.equal(t.chegou.length, 0);
});

test('furo: e-mail/telefone real no formato associativo {n0:{VALUE}}, em FM, em IM ou em UF de e-mail/WhatsApp é barrado', async () => {
  const t = montar();
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, EMAIL: { n0: { VALUE: 'pessoa@gmail.com', VALUE_TYPE: 'WORK' } } } }, /EMAIL/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, PHONE: { n0: { VALUE: '51998765432' } } } }, /PHONE/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, FM: { EMAIL: { n0: { VALUE: 'pessoa@gmail.com' } } } } }, /FM/);
  await barrou(t, 'crm.contact.add', { fields: { NAME: MARCA, IM: [{ VALUE: '51998765432', VALUE_TYPE: 'WHATSAPP' }] } }, /IM/);
  await barrou(t, 'crm.company.add', { fields: { TITLE: MARCA, UF_CRM_DX_FINEMAIL: 'financeiro@empresa.com.br' } }, /e-mail/);
  await barrou(t, 'crm.company.add', { fields: { TITLE: MARCA, UF_CRM_DX_FINWHATS: '(51) 99876-5432' } }, /FINWHATS/);
  await barrou(t, 'crm.company.add', { fields: { TITLE: MARCA, COMMENTS: 'fale com joao@empresa.com.br' } }, /e-mail/);
  await saiu(t, 'crm.contact.add', { fields: { NAME: MARCA, EMAIL: { n0: { VALUE: 'a@example.com' } }, PHONE: [{ ID: 5, DELETE: 'Y' }] } });
  await saiu(t, 'crm.company.add', { fields: { TITLE: MARCA, UF_CRM_DX_FINEMAIL: 'fin@example.com', UF_CRM_DX_FINWHATS: '51900001234' } });
});

test('furo: notificar gente real — OBSERVER_IDS, menção [USER=n], AUTHOR_ID, GROUP_ID, REGISTER_SONET_EVENT, campo funcionário fora da lista', async () => {
  const t = montar({ guarda: { camposFuncionario: ['UF_CRM_DX_ADVOGADO'], prefixo: '/rest/1/abcdefgh/' } });
  const { negocio, empresa } = await rodada(t);
  await barrou(t, 'crm.deal.add', { fields: { TITLE: 'x', COMPANY_ID: empresa, OBSERVER_IDS: [5] } }, /OBSERVER_IDS/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: { OBSERVER_IDS: [11, 7] } }, /OBSERVER_IDS/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: {}, params: { REGISTER_SONET_EVENT: 'Y' } }, /REGISTER_SONET_EVENT/);
  await barrou(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: negocio, COMMENT: 'veja [USER=5]Fulano[/USER]' } }, /USER=5/);
  await barrou(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: negocio, COMMENT: 'oi', AUTHOR_ID: 5 } }, /AUTHOR_ID/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA, RESPONSIBLE_ID: 11, DESCRIPTION: 'avise [user = 7]' } }, /USER=7/);
  await barrou(t, 'tasks.task.add', { fields: { TITLE: MARCA, RESPONSIBLE_ID: 11, GROUP_ID: 3 } }, /GROUP_ID/);
  await barrou(t, 'crm.deal.update', { id: negocio, fields: { UF_CRM_DX_ADVOGADO: 5 } }, /UF_CRM_DX_ADVOGADO/);
  await saiu(t, 'crm.deal.update', { id: negocio, fields: { UF_CRM_DX_ADVOGADO: 11, OBSERVER_IDS: [] } });
  await saiu(t, 'crm.deal.update', { id: negocio, fields: { UF_CRM_DX_ADVOGADO: '1' } });          // o dono do webhook (quem grava) pode
  await saiu(t, 'crm.timeline.comment.add', { fields: { ENTITY_TYPE: 'deal', ENTITY_ID: negocio, COMMENT: 'para [USER=11]x[/USER]' } });
});

test('furo: pasta raiz nunca entra na posse (resposta adulterada ou adotar) nem é apagada/recebe arquivo', async () => {
  const t = montar({ respostas: { 'disk.folder.addsubfolder': { ID: 35, NAME: 'x' } } });
  await saiu(t, 'disk.folder.addsubfolder', { id: 3, data: { NAME: `${MARCA} pasta` } });
  assert.equal(t.g.pertence('pasta', 35), false);
  assert.throws(() => t.g.adotar('pasta', 35, `${MARCA} DEXSATA`), /raiz/);
  await barrou(t, 'disk.folder.deletetree', { id: 35 });
  await barrou(t, 'disk.folder.uploadfile', { id: 3, data: { NAME: 'a.pdf' }, fileContent: ['a.pdf', 'x'] }, /raiz/);
});

test('furo: POST sai com redirect "error" (o fetch não segue redirecionamento para fora da trava)', async () => {
  const vistos = [];
  const g = criarGuarda({ host: HOST, buscar: async (url, o) => { vistos.push(o.redirect); return new Response('{"result":[]}', { status: 200 }); } });
  await g(`${BASE}crm.deal.list`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  await g(`${BASE}crm.deal.list`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', redirect: 'follow' });
  assert.deepEqual(vistos, ['error', 'error']);
});

test('adotar ligado: negócio sem marca só entra se a empresa ou o contato dele já for da rodada', async () => {
  const t = montar();
  const { empresa, contato } = await rodada(t);
  assert.throws(() => t.g.adotar('negocio', 500, 'Caso real', { COMPANY_ID: 1 }), /sem a marca/);
  assert.equal(t.g.adotar('negocio', 501, 'Caso sem marca', { COMPANY_ID: String(empresa) }), 501);
  assert.equal(t.g.adotar('negocio', 502, 'Caso sem marca', { CONTACT_ID: contato }), 502);
  assert.equal(t.g.adotar('pasta', 503, `Empresa ${empresa}`), 503);
});

test('adotar ligado: tarefa sem marca só entra se UF_CRM_TASK apontar negócio da rodada', async () => {
  const t = montar();
  const { negocio } = await rodada(t);
  assert.throws(() => t.g.adotar('tarefa', 600, 'Prazo', { UF_CRM_TASK: ['D_1'] }), /sem a marca/);
  assert.equal(t.g.adotar('tarefa', 601, 'Prazo', { UF_CRM_TASK: [`D_${negocio}`] }), 601);
});
