'use strict';
// Imita a API da Vibecode em memória, com as manias documentadas (campo desconhecido ignorado, booleano "Y"/"N", múltiplo não esvazia, arquivo só em campo vazio).
const http = require('http');
function createMock({ usuarios, contatos = [], empresas = [], produtos = [] } = {}) {
  const S = 1078, TID = 12, db = { campos: [], itens: new Map(), etapas: [], tarefas: [], coment: [], notif: [], arquivos: new Map(), log: [] };
  let seq = 0, eseq = 500, fseq = 900, relogio = 0;
  [['NEW', 'Início', null], ['PREPARATION', 'Preparação', null], ['CLIENT', 'Cliente', null], ['SUCCESS', 'Sucesso', 'S'], ['FAIL', 'Falha', 'F']].forEach(([c, n, s], i) => db.etapas.push({ id: ++eseq, entityId: 'DYNAMIC_1078_STAGE_7', statusId: `DT1078_7:${c}`, name: n, sort: (i + 1) * 10, color: '#39A8EF', semantics: s }));
  const camel = f => 'ufCrm' + TID + '_' + f.replace(`UF_CRM_${TID}_`, '').split('_').map((p, i) => i ? p[0] + p.slice(1).toLowerCase() : p.toLowerCase()).join('');
  const agora = () => new Date(Date.now() + (relogio++ % 50) * 1000).toISOString().replace('Z', '+00:00');
  // Como na API real: o nome original sempre vale; o curto perde campos com letra isolada, sem avisar.
  const curto = k => (/^UF_CRM_/.test(k) ? camel(k) : db.campos.some(c => camel(c.fieldName) === k && /_[A-Z]_/.test(c.fieldName)) ? null : k);
  const defs = () => new Map(db.campos.map(c => [camel(c.fieldName), c]));
  function grava(it, b) {
    const d = defs();
    for (const [orig, v] of Object.entries(b)) {
      const k = curto(orig); if (!k) continue;
      if (['id', 'createdTime', 'updatedTime'].includes(k)) throw [400, 'READONLY_FIELD', k];
      if (k.startsWith('ufCrm')) {
        const c = d.get(k); if (!c) continue;
        if (c.multiple === 'Y') {
          if (!Array.isArray(v) || !v.length) continue;
          it[k] = v.map(x => { if (!Array.isArray(x)) return x.id ? { id: x.id } : x; const id = ++fseq; db.arquivos.set(id, x); return { id }; });
        } else if (c.userTypeId === 'enumeration') it[k] = v == null ? null : c.enum.some(o => o.id === Number(v)) ? Number(v) : 0;
        else if (c.userTypeId === 'boolean') it[k] = v === true || v === 'Y' ? 'Y' : 'N';
        else if (c.userTypeId === 'double') it[k] = v == null ? null : Number(Number(v).toFixed(c.settings?.PRECISION || 0));
        else if (c.userTypeId === 'datetime') it[k] = v ? new Date(v).toISOString().replace('.000Z', '+00:00') : null;
        else if (c.userTypeId === 'date') it[k] = v ? `${v}T00:00:00+03:00` : null;
        else it[k] = v === '' ? null : v;
      } else { if (k === 'stageId' && v !== it.stageId) { if (!db.etapas.some(e => e.statusId === v)) throw [422, 'BITRIX_ERROR', 'etapa']; it.movedTime = agora(); } it[k] = v; }
    }
    it.updatedTime = agora();
  }
  const casa = (it, f) => Object.entries(f || {}).every(([k, v]) => { if (/^UF_/.test(k) || (k.startsWith('ufCrm') && !curto(k))) throw [400, 'UNKNOWN_FILTER_FIELD', k]; return  v && typeof v === 'object' && '$contains' in v ? String(it[k] ?? '').toUpperCase().includes(String(v.$contains).toUpperCase()) : Array.isArray(v?.$in ?? v) ? (v.$in ?? v).map(String).includes(String(it[k])) : String(it[k]) === String(v); });
  const recorta = (it, s) => (!s || s.includes('*') ? it : Object.fromEntries(['id', ...s].filter(k => !k.startsWith('ufCrm') || curto(k)).map(k => [k, it[k]])));
  const busca = (arr, b) => { const r = arr.filter(x => casa(x, b.filter)); const o = /^-(ufCrm.+)$/.exec(b.sort || ''); if (o) r.sort((a, z) => (z[o[1]] || 0) - (a[o[1]] || 0)); return { data: r.slice(0, b.limit || 50).map(x => recorta(x, b.select)), meta: { hasMore: r.length > (b.limit || 50) } }; };
  function rota(m, p, q, b) {
    let x;
    if (p === '/v1/me') return { data: { portal: 'originallocacoes.bitrix24.com.br' } };
    if (p === `/v1/smart-processes/${S}`) return { data: { id: TID, entityTypeId: S, title: 'Ordem Serviço Quality', isClientEnabled: true, isStagesEnabled: true, isLinkWithProductsEnabled: false } };
    if (p === `/v1/categories/${S}`) return { data: [{ id: 7, name: 'Geral', isDefault: true }] };
    if (p === '/v1/statuses' && m === 'GET') return { data: db.etapas };
    if (p === '/v1/statuses') { const fim = db.etapas.find(e => e.semantics === 'S'); if (!b.semantics && fim && b.sort >= fim.sort) throw [422, 'BITRIX_ERROR', 'etapa após a final']; db.etapas.push({ id: ++eseq, semantics: null, ...b, statusId: `DT1078_7:${b.statusId}` }); return { data: { id: eseq } }; }
    if ((x = p.match(/^\/v1\/statuses\/(\d+)$/))) { Object.assign(db.etapas.find(e => e.id === +x[1]), b); return { data: {} }; }
    if (p === `/v1/items/${S}/userfields` && m === 'GET') return { data: db.campos.slice(0, 50), meta: { total: db.campos.length } };
    if (p === `/v1/items/${S}/userfields`) { if (!b.fieldName.startsWith(`UF_CRM_${TID}_`) || db.campos.some(c => c.fieldName === b.fieldName)) throw [422, 'BITRIX_ERROR', 'nome']; db.campos.push({ ...b, id: ++eseq, ...(b.enum ? { enum: b.enum.map(o => ({ ...o, id: ++eseq })) } : {}) }); return { data: { id: String(eseq) } }; }
    if (p === `/v1/items/${S}/fields`) return { data: { fields: Object.fromEntries(db.campos.map(c => [camel(c.fieldName), { type: c.userTypeId, ...(c.enum ? { items: c.enum.map(o => ({ ID: String(o.id), VALUE: o.value })) } : {}) }])) } };
    if (p === `/v1/items/${S}/search`) return busca([...db.itens.values()].reverse(), b);
    if (p === `/v1/items/${S}` && m === 'POST') { seq += seq ? 2 : 1; const it = { id: seq, createdTime: agora(), movedTime: agora() }; const st = b.stageId; grava(it, { ...b, stageId: undefined }); it.stageId = st; db.itens.set(seq, it); return { data: it }; }
    if ((x = p.match(/^\/v1\/items\/1078\/(\d+)$/))) { const it = db.itens.get(+x[1]); if (!it) throw [404, 'ENTITY_NOT_FOUND', 'x']; if (m === 'PATCH') grava(it, b); return { data: it }; }
    if ((x = p.match(/^\/v1\/items\/1078\/(\d+)\/files\/(\w+)$/))) { const it = db.itens.get(+x[1]); if (it[x[2]]?.length) throw [409, 'FIELD_NOT_EMPTY', 'x']; const id = ++fseq; db.arquivos.set(id, [b.fileName, b.fileContent]); it[x[2]] = [{ id }]; return { data: { outcome: 'applied', fileId: id } }; }
    if (p === '/v1/timelines') { db.coment.push(b); return { data: { id: db.coment.length } }; }
    if (p === '/v1/notifications') { db.notif.push(b); return { data: { notificationId: 1 } }; }
    if (p === '/v1/tasks' && m === 'GET') return { data: db.tarefas.filter(t => t.xmlId === q.get('filter[xmlId]')) };
    if (p === '/v1/tasks') { db.tarefas.push({ id: db.tarefas.length + 1, ...b }); return { data: { id: db.tarefas.length } }; }
    if (p === '/v1/openline-configs') return { data: [{ id: 3, name: 'Outra empresa', active: true }, { id: 21, name: 'WhatsApp Quality', active: true }] };
    if (p === '/v1/openlines/sessions/search') { const l = zap.sessoes.filter(s => mock.vaza || s.configId === b.configId), o = b.offset || 0; return { data: { sessions: l.slice(o, o + b.limit), hasNextPage: l.length > o + b.limit } }; }
    if (p === '/v1/deals/search') return busca(zap.negocios.map(n => ({ categoryId: 0, ...n })), b);
    if ((x = p.match(/^\/v1\/chats\/chat(\d+)\/messages$/))) { const l = zap.msgs.filter(z => z.chatId === +x[1]); return { data: { messages: [...l].reverse(), users: [{ id: 500, name: 'João', connector: true }, { id: 9, name: 'Atendente', connector: false }, { id: 1, name: 'Edmilson', connector: false }], files: zap.arquivos.filter(f => f.chatId === +x[1]) } }; }
    // `preso` = vínculo da conversa (pode diferir do da sessão); `apagado` = esse negócio não existe mais.
    const preso = z => z.preso || [z.crmEntityType, z.crmEntityId];
    if ((x = p.match(/^\/v1\/chats\/chat(\d+)$/))) { const z = zap.sessoes.find(s => s.chatId === +x[1]); return { data: { id: z.chatId, entityData1: `Y|${String(preso(z)[0]).toUpperCase()}|${preso(z)[1]}|N|N` } }; }
    if (p === '/v1/openlines/sessions/join') { if (mock.barraEntrada) throw [403, 'BITRIX_ACCESS_DENIED', 'x']; zap.dentro.add(b.chatId); return { data: { chatId: b.chatId, joined: true } }; }
    if ((x = p.match(/^\/v1\/chats\/(\d+)\/files$/))) { const i = +x[1]; if (!zap.dentro.has(i)) throw [403, 'BITRIX_ACCESS_DENIED', 'x']; const id = ++fseq, buf = Buffer.from(b.content, 'base64'); zap.arquivos.push({ id, chatId: i, name: b.filename, type: 'file', extension: 'pdf', size: buf.length, buf }); zap.diz(i, 1, b.message || '', id); return { data: { messageId: zap.msgs.at(-1).id, chatId: i, file: { id } } }; }
    if (p === '/v1/openlines/crm/chats') return { data: zap.sessoes.filter(z => { const t = q.get('crmEntityType'), i = +q.get('crmEntityId'); return (preso(z)[0] === t && preso(z)[1] === i && !z.apagado) || (z.crmEntityType === t && z.crmEntityId === i); }).map(z => ({ chatId: z.chatId })) };
    if (p === '/v1/openlines/crm/messages') { const s = zap.sessoes.find(z => z.chatId === b.chatId); if (!s || (s.apagado && b.crmEntityType === 'deal')) throw [404, 'ENTITY_NOT_FOUND', 'CRM chat not found']; if (preso(s)[0] !== b.crmEntityType || preso(s)[1] !== b.crmEntityId) throw [422, 'BITRIX_ERROR', 'Chat does not belong to the CRM entity being checked']; zap.diz(b.chatId, b.userId, b.message); return { data: { chatId: b.chatId, messageId: zap.msgs.at(-1).id } }; }
    if (p === '/v1/users') return { data: usuarios };
    if (p === '/v1/contacts/search') return busca(contatos, b);
    if (p === '/v1/companies/search') return busca(empresas, b);
    if (p === '/v1/catalogs') return { data: [{ iblockId: 15, productIblockId: null }, { iblockId: 17, productIblockId: 15 }] };
    if (p === '/v1/catalog-products/search') { if (!b.filter?.iblockId) throw [400, 'MISSING_REQUIRED_FILTER', 'iblockId']; return busca(produtos.map(o => ({ active: true, iblockId: 15, ...o })), b); }
    if (p === '/v1/products/search' && b.filter?.name?.$contains) throw [400, 'UNSUPPORTED_FILTER', 'name'];
    if (p === '/v1/products/search') return busca(produtos.map(o => ({ active: true, ...o })), b);
    if (p === '/v1/companies/fields') return { data: { fields: { title: { type: 'string', label: 'Company Name' }, ...Object.fromEntries(['CNPJ', 'Cep', 'Endereço', 'Número', 'Bairro', 'Cidade'].map((l, i) => [`ufCrm_${101 + i}`, { type: l === 'Cep' ? 'double' : 'string', label: l }])), ufCrm_107: { type: 'enumeration', label: 'Estado', items: [{ ID: '1', VALUE: 'São Paulo' }, { ID: '2', VALUE: 'Goiás' }] } } } };
    if (p === '/v1/contacts') { contatos.push({ id: contatos.length + 100, ...b }); return { data: contatos.at(-1) }; }
    if (p === '/v1/companies') { empresas.push({ id: empresas.length + 100, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k.replace(/^UF_CRM_/, 'ufCrm_'), v])) }); return { data: empresas.at(-1) }; }
    if ((x = p.match(/^\/v1\/(contacts|companies)\/(\d+)$/))) return { data: (x[1] === 'contacts' ? contatos : empresas).find(c => c.id === +x[2]) };
    if (p === '/v1/requisites' || p === '/v1/addresses') return { data: [] };
    throw [404, 'ROUTE_NOT_FOUND', p];
  }
  const zap = db.zap = { negocios: [{ id: 71, contactId: 11 }, { id: 72, contactId: 0 }], arquivos: [], msgs: [], dentro: new Set(),
    sessoes: [{ id: 3, configId: 21, chatId: 901, userCode: 'mandazap|21|5562999990001|500', status: 'answered', dateCreate: new Date().toISOString(), crmEntityType: 'deal', crmEntityId: 71, messageCount: 0 }, { id: 2, configId: 21, chatId: 902, userCode: 'mandazap|21|5562977776666|500', status: 'closed', dateCreate: '2026-12-01T10:00:00Z', crmEntityType: 'deal', crmEntityId: 72, messageCount: 0 }, { id: 1, configId: 3, chatId: 903, userCode: 'x|3|5562911112222|500', status: 'answered', dateCreate: new Date().toISOString(), crmEntityType: 'deal', crmEntityId: 72, messageCount: 0 }],
    diz(chatId, authorId, text, fileId) { zap.msgs.push({ id: 1000 + zap.msgs.length, chatId, authorId, date: new Date().toISOString(), text, params: fileId ? { fileId: [fileId] } : {} }); zap.sessoes.find(s => s.chatId === chatId).messageCount++; } };
  const server = http.createServer((req, res) => {
    const ch = []; req.on('data', c => ch.push(c)); req.on('end', () => {
      const u = new URL(req.url, 'http://x'), d = u.pathname.match(/\/files\/\w+\/(\d+)\/download$/);
      const zf = u.pathname.match(/^\/v1\/files\/(\d+)\/download$/); if (zf) { const f = db.zap.arquivos.find(z => z.id === +zf[1]); res.writeHead(f ? 200 : 404); return res.end(f?.buf || ''); }
      if (d) { const f = db.arquivos.get(+d[1]); res.writeHead(f ? 200 : 404); return res.end(f ? Buffer.from(f[1], 'base64') : ''); }
      let c = 200, o; db.log.push(`${req.method} ${u.pathname}`);
      try { if (mock.falha?.(req.method, u.pathname)) { req.socket.destroy(); return; } o = { success: true, ...rota(req.method, u.pathname, u.searchParams, ch.length ? JSON.parse(Buffer.concat(ch)) : null) }; if (mock.falhaDepois?.(req.method, u.pathname)) { req.socket.destroy(); return; } }
      catch (e) { if (!Array.isArray(e)) { console.error(e); e = [500, 'X', String(e)]; } c = e[0]; o = { success: false, error: { code: e[1], message: e[2] } }; }
      res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o));
    });
  });
  const mock = { server, db, camel, abrir: () => new Promise(r => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`))) };
  return mock;
}
module.exports = { createMock };
