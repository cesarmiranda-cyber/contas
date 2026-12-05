'use strict';
// Diagnósticos de leitura, ligados por variável de ambiente (DIAG_*, SPA_DUPLICADOS). Ficam fora do server.js e só rodam quando a variável é definida no deploy.
module.exports = function diagnosticos({ bitrix, svc, store, DATA_DIR, D }) {
  if (bitrix.enabled && process.env.DIAG_DEPTS) setTimeout(async () => {
    try {
      const deps = (await bitrix.call('department.get', {})).result || [];
      const us = (await bitrix.call('user.get', { filter: { ACTIVE: true } })).result || [];
      const nome = Object.fromEntries(us.map(u => [u.ID, `${u.NAME || ''} ${u.LAST_NAME || ''}`.trim()]));
      console.log('depts', JSON.stringify(deps.map(d => `${d.ID}|${d.NAME}|pai=${d.PARENT || '-'}|chefe=${d.UF_HEAD && d.UF_HEAD !== '0' ? d.UF_HEAD + ':' + (nome[d.UF_HEAD] || '?') : '-'}`)));
      const emp = (await bitrix.call('crm.company.get', { id: +process.env.DIAG_DEPTS })).result || {};
      const ids = Object.entries(emp).filter(([k, x]) => k.startsWith('UF_CRM') && /^\d+$/.test(String(Array.isArray(x) ? x[0] : x)) && nome[String(Array.isArray(x) ? x[0] : x)]).map(([k, x]) => `${k}=${Array.isArray(x) ? x[0] : x}:${nome[String(Array.isArray(x) ? x[0] : x)]}`);
      console.log('depts-empresa', JSON.stringify(ids));
      const vend = us.filter(u => ids.some(i => i.includes(`=${u.ID}:`)));
      console.log('depts-usuarios', JSON.stringify(vend.map(u => `${u.ID}:${u.NAME} ${u.LAST_NAME}|dept=${JSON.stringify(u.UF_DEPARTMENT)}|cargo=${u.WORK_POSITION || '-'}`)));
    } catch (e) { console.error('depts:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_TIPO) setTimeout(async () => {
    try {
      const f = (await bitrix.call('crm.company.fields')).result || {};
      const ach = Object.entries(f).filter(([k, x]) => { const lbl = JSON.stringify([x.formLabel, x.listLabel, x.title]).toLowerCase(); const its = JSON.stringify(x.items || []).toLowerCase(); return /industri|marit|mar[ií]tim|tipo|ramo|setor|segmento/.test(lbl) || /industri|marit/.test(its); })
        .map(([k, x]) => `${k}|${x.type}|${x.formLabel || x.title}|itens=${(x.items || []).slice(0, 12).map(i => i.VALUE || i.NAME || i.value).join('/')}`);
      console.log('tipo-campos', JSON.stringify(ach));
      for (const e of ['COMPANY_TYPE', 'INDUSTRY']) { const st = (await bitrix.call('crm.status.list', { filter: { ENTITY_ID: e } })).result || []; console.log('tipo-status-' + e, JSON.stringify(st.map(x => x.NAME))); }
    } catch (e) { console.error('tipo:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.SPA_DUPLICADOS) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const prot = Object.values(map.visita);
      const modo = process.env.SPA_DUPLICADOS;
      if (modo === 'apagar') console.log('spa-apagar', JSON.stringify(await D.apagarSpa(bitrix, 1032, DATA_DIR, prot)));
      else { const a = await D.analisarSpa(bitrix, 1032, prot); console.log('spa-analise', JSON.stringify({ itens: a.itens, grupos: a.grupos.map(g => `${g.titulo}: padrão ${g.padrao}(${g.usoPadrao}) outros ${g.usoOutros.map(([k, n]) => k + '(' + n + ')').join(',')}`) })); }
    } catch (e) { console.error('spa-duplicados:', e.message); }
  }, 3000);
  if (bitrix.enabled && process.env.DIAG_OPORT) setTimeout(async () => {
    try {
      const f = (await bitrix.call('crm.company.fields')).result || {};
      const ach = Object.entries(f).filter(([k, x]) => /oportun|mapeament|potencial|futur|atende|segmentos?\b/i.test(JSON.stringify([x.formLabel, x.listLabel, x.title]))).map(([k, x]) => `${k}|${x.type}|${x.formLabel || x.title}|mult=${x.isMultiple}|itens=${(x.items || []).map(i => i.VALUE).join('/')}`);
      console.log('oport-empresa', JSON.stringify(ach));
      const g = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
      console.log('oport-visita', JSON.stringify(Object.entries(g).filter(([k, x]) => /mapeament/i.test(x.title || '')).map(([k, x]) => `${k}|${x.type}|mult=${x.isMultiple}|itens=${(x.items || []).map(i => i.ID + ':' + i.VALUE).join('/')}`)));
    } catch (e) { console.error('oport:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_CAMPOS36) setTimeout(async () => { try { const f = (await bitrix.call('crm.item.fields', { entityTypeId: 1036 })).result?.fields || {}; console.log('diag36', JSON.stringify(Object.entries(f).filter(([k, d]) => /observ|assigned|created|accomp|users|resp/i.test(k + JSON.stringify(d.title || '')) ).map(([k, d]) => [k, d.type, d.isMultiple, d.title]))); } catch (e) { console.error('diag36:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CLASSES) setTimeout(async () => { try {
    const { map, meta } = await svc.campos(true); const out = { fila: [map.fila.classe, (meta[map.fila.classe] || {}).itens], empresa: {} };
    for (const seg of Object.keys(map.empresa)) { const k = map.empresa[seg].classe; out.empresa[seg] = [k, (meta[k] || {}).itens, ((map.alt || {})[seg] || {}).classe]; }
    const j = JSON.stringify(out); for (let i = 0; i < j.length; i += 1500) console.log('diag-classes', j.slice(i, i + 1500));
  } catch (e) { console.error('diag-classes:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CONTATO) setTimeout(async () => { try {
    const f = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
    console.log('diag-contato campos', JSON.stringify(Object.entries(f).filter(([k, d]) => /contact|client|compan/i.test(k + (d.title || ''))).map(([k, d]) => [k, d.type, d.isMultiple])));
    const c = (await bitrix.call('crm.contact.list', { filter: { COMPANY_ID: +process.env.DIAG_CONTATO }, select: ['ID', 'NAME', 'LAST_NAME', 'POST', 'PHONE', 'EMAIL'] })).result || [];
    console.log('diag-contato lista', JSON.stringify(c.slice(0, 6)));
    const it = (await bitrix.call('crm.item.list', { entityTypeId: 1032, select: ['id', 'companyId', 'contactId', 'contactIds'], order: { id: 'desc' } })).result?.items || [];
    console.log('diag-contato visitas', JSON.stringify(it.slice(0, 3)));
  } catch (e) { console.error('diag-contato:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_POPULA) setTimeout(async () => { try {
    const lista = (await bitrix.call('userfieldconfig.list', { moduleId: 'crm', filter: { entityId: 'CRM_9' } })).result?.fields || [];
    console.log('diag-popula total', lista.length, JSON.stringify(lista.slice(0, 3).map(f => f.fieldName))); const alvo = lista.filter(f => /1777735855|1777735863/.test(String(f.fieldName)));
    console.log('diag-popula', JSON.stringify(alvo.map(f => ({ id: f.id, fieldName: f.fieldName, userTypeId: f.userTypeId, multiple: f.multiple, settings: f.settings, label: f.editFormLabel }))));
    const def = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
    console.log('diag-popula item', JSON.stringify(Object.entries(def).filter(([k, d]) => /popula|regime/i.test(d.title || '')).map(([k, d]) => [k, d.type, d.title])));
  } catch (e) { console.error('diag-popula:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CARDS) setTimeout(async () => { try {
    const { map } = await svc.campos();
    for (const id of process.env.DIAG_CARDS.split(',').map(Number)) { const it = (await bitrix.call('crm.item.get', { entityTypeId: 1036, id })).result?.item || {}; const d = await svc.dadosCard(it); console.log('diag-card', id, JSON.stringify({ stage: it.stageId, data: d.data, classe: d.classe, campoData: it[map.fila.data], closedate: it.closedate, criado: it.createdTime, atualizado: it.updatedTime })); }
    const h = store_historico_para(process.env.DIAG_CARDS); console.log('diag-card historico', JSON.stringify(h));
  } catch (e) { console.error('diag-card:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_E) setTimeout(async () => { try {
    const { map, meta } = await svc.campos(true); const out = [];
    for (const seg of Object.keys(map.empresa)) {
      const keys = [map.empresa[seg].classe, ...(((map.alt || {})[seg] || {}).classe || [])].filter(Boolean);
      for (const k of keys) { const it = ((meta[k] || {}).itens || []).find(i => /estrat/i.test(i.value)); if (!it) continue;
        const r = (await bitrix.call('crm.company.list', { filter: { [k]: it.id }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || [];
        for (const c of r) { const cards = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: +c.ID }, select: ['id', 'title', 'stageId', 'createdTime', 'updatedTime', map.fila.data, map.fila.classe].filter(Boolean) })).result?.items || []; out.push({ seg, campo: k, empresa: c.ID, titulo: c.TITLE, mod: c.DATE_MODIFY, cards: cards.filter(x => String(x.title).includes(seg)).map(x => [x.id, x.stageId, x[map.fila.data] || '', x[map.fila.classe] || '', x.createdTime]) }); }
      }
    }
    const j = JSON.stringify(out); for (let i = 0; i < j.length; i += 1500) console.log('diag-e', j.slice(i, i + 1500)); if (!out.length) console.log('diag-e vazio');
  } catch (e) { console.error('diag-e:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_SUP) setTimeout(async () => { try { const l = await svc.supervisoresDoBitrix(); console.log('diag-sup', l.length, JSON.stringify(l.slice(0, 40).map(x => [x.id, x.nome, x.departamentos.join('/')]))); } catch (e) { console.error('diag-sup:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_ENC) setTimeout(async () => { try {
    const { map } = await svc.campos(true);
    const cards = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { stageId: map.etapas.concluidas }, select: ['*', 'uf*'] })).result?.items || [];
    const regs = (await bitrix.call('crm.item.list', { entityTypeId: 1032, select: ['id', 'companyId', 'assignedById', 'createdBy', map.visita.filaId, map.visita.supervisor].filter(Boolean) })).result?.items || [];
    const porCard = new Map(regs.map(r => [String(r[map.visita.filaId]), r]));
    const out = [];
    for (const it of cards) { const c = await svc.dadosCard(it); const r = porCard.get(String(it.id)); out.push([it.id, c.empresa, c.segmento, c.data, it.updatedTime, r ? { visita: r.id, por: r.assignedById, sup: map.visita.supervisor ? r[map.visita.supervisor] : null } : 'SEM REGISTRO']); }
    const j = JSON.stringify({ encerrados: out.length, semRegistro: out.filter(x => x[5] === 'SEM REGISTRO').length, lista: out.slice(0, 30), podeEditarCfg: { admins: store.config.admins } }); for (let i = 0; i < j.length; i += 1500) console.log('diag-enc', j.slice(i, i + 1500));
  } catch (e) { console.error('diag-enc:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_SUPREG) setTimeout(async () => { try {
    const { map } = await svc.campos(true);
    const f = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
    console.log('diag-supreg mapa', JSON.stringify({ supervisor: map.visita.supervisor, filaId: map.visita.filaId, candidatos: Object.entries(f).filter(([k, d]) => /supervisor/i.test(d.title || '')).map(([k, d]) => [k, d.type, d.title]) }));
    const it = (await bitrix.call('crm.item.list', { entityTypeId: 1032, order: { id: 'desc' }, select: ['*', 'uf*'] })).result?.items || [];
    console.log('diag-supreg itens', JSON.stringify(it.slice(0, 8).map(x => ({ id: x.id, cr: x.createdTime, sup: map.visita.supervisor ? x[map.visita.supervisor] : '(sem mapa)', todos: Object.entries(x).filter(([k, v]) => /^ufCrm9_/.test(k) && /supervisor|1\d{12}/.test(k) && v && v !== 0).length }))));
  } catch (e) { console.error('diag-supreg:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_DASH) setTimeout(async () => { try {
    const d = await svc.dashboardDados({ uid: +process.env.DIAG_DASH, espera: 300000 });
    console.log('diag-dash', JSON.stringify({ visitas: (d.visitas || []).length, comSup: (d.visitas || []).filter(v => v.supervisor).length, amostra: (d.visitas || []).slice(0, 3).map(v => [v.id, v.dia, v.supervisor, v.supervisorNome, v.resp]), carregando: d.carregando || false, visao: d.visao }));
  } catch (e) { console.error('diag-dash:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_FORM) setTimeout(async () => { try {
    for (const et of [1032, 1036]) { const f = (await bitrix.call('crm.item.fields', { entityTypeId: et })).result?.fields || {}; console.log('diag-form', et, JSON.stringify(Object.entries(f).filter(([k]) => k.startsWith('ufCrm')).map(([k, d]) => [String(d.title || d.formLabel || k).trim(), d.type, d.isRequired ? 'obrig' : '', d.isMultiple ? 'multi' : '', (d.items || []).length ? (d.items || []).length + ' opções' : '']))); }
  } catch (e) { console.error('diag-form:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_DATAS) setTimeout(async () => { try {
    const abertos = await svc.cardsAbertos(); const por = {}, ex = [];
    const ids = [...new Set(abertos.map(it => +it.companyId).filter(Boolean))]; const emps = new Map(); let i = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (i < ids.length) { const id = ids[i++]; emps.set(id, await svc.lerEmpresa(id).catch(() => null)); } }));
    for (const it of abertos) { const t = String(it.title).split(' | '); const e = emps.get(+it.companyId), sg = e?.segs?.[t[1]] || {}; const d = (await svc.dadosCard(it)).data || '', k = `${sg.ultima ? 'COM' : 'SEM'}-ultima classe=${sg.classe || '?'} data=${d}`; por[k] = (por[k] || 0) + 1; if (sg.classe === 'E') ex.push([it.id, it.title, d, it.stageId, sg.classe, sg.ultima || null, sg.proxima || null]); }
    const j = JSON.stringify({ total: abertos.length, distribuicao: Object.entries(por).sort(), aggrekoMacae: ex }); for (let k = 0; k < j.length; k += 1500) console.log('diag-datas', j.slice(k, k + 1500));
  } catch (e) { console.error('diag-datas:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CICLO) setTimeout(async () => { try { const r = await svc.previaNovoCiclo(); const j = JSON.stringify(r); for (let i = 0; i < j.length; i += 1500) console.log('previa-ciclo', j.slice(i, i + 1500)); } catch (e) { console.error('previa-ciclo:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_EMPRESA) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const nome = process.env.DIAG_EMPRESA;
      const emp = (await bitrix.call('crm.company.list', { filter: /^\d+$/.test(nome) ? { ID: nome } : { '%TITLE': nome }, select: ['ID', 'TITLE'] })).result || [];
      console.log('diag-empresas', JSON.stringify(emp));
      console.log('diag-etapas', JSON.stringify(((await bitrix.call('crm.status.list', { filter: { ENTITY_ID: `DYNAMIC_1036_STAGE_${map.categoriaFila}` } })).result || []).map(s => `${s.STATUS_ID}=${s.NAME}/${s.SEMANTICS || '-'}`)));
      for (const e of emp.slice(0, 3)) {
        const c = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: +e.ID }, select: ['*', 'uf*'] })).result?.items || [];
        console.log('diag-cards', e.ID, JSON.stringify(c.map(i => ({ id: i.id, t: i.title, st: i.stageId, d: i.closedate || i[map.fila.data], cr: i.createdTime, up: i.updatedTime }))));
        const v2 = (await bitrix.call('crm.item.list', { entityTypeId: 1032, filter: { companyId: +e.ID }, select: ['*', 'uf*'] })).result?.items || [];
        console.log('diag-visitas', e.ID, JSON.stringify(v2.map(i => ({ id: i.id, fila: i[map.visita.filaId], seg: i[map.visita.segmento], cr: i.createdTime, by: i.createdBy, resp: i.assignedById }))), 'campoFila=', map.visita.filaId);
      }
    } catch (e) { console.error('diag-empresa:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_CAMPO) setTimeout(async () => {
    try {
      const g = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
      const k = process.env.DIAG_CAMPO;
      console.log('diag-campo', k, JSON.stringify(g[k] || Object.entries(g).filter(([x, d]) => /anexo/i.test(JSON.stringify(d))).map(([x, d]) => [x, d])));
    } catch (e) { console.error('diag-campo:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_EMP_RAW) setTimeout(async () => {
    try {
      const id = +process.env.DIAG_EMP_RAW, { map, meta } = await svc.campos(true);
      const r = (await bitrix.call('crm.company.get', { id })).result || {};
      const out = {};
      for (const seg of Object.keys(map.empresa)) {
        out[seg] = {};
        for (const [campo, k] of Object.entries(map.empresa[seg])) for (const key of [k, ...(((map.alt || {})[seg] || {})[campo] || [])]) out[seg][`${campo}:${key}`] = r[key] === undefined ? '(sem)' : JSON.stringify(r[key]) + (meta[key]?.itens?.length ? ' => ' + JSON.stringify(meta[key].itens.map(i => i.id + '=' + i.value)) : '');
      }
      console.log('raw-empresa', id, JSON.stringify(out));
      console.log('raw-lida', JSON.stringify(await svc.sincronizarEmpresa(id)));
      const c = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: id }, select: ['id', 'title', 'stageId', 'closedate'] })).result?.items || [];
      console.log('raw-cards', JSON.stringify(c.map(i => [i.id, i.title, i.stageId, i.closedate])));
    } catch (e) { console.error('raw-empresa:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_VEND) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const [nome, ...resto] = process.env.DIAG_VEND.split(' ');
      const us = (await bitrix.call('user.get', { filter: { NAME: nome, LAST_NAME: resto.join(' ') } })).result || [];
      console.log('vend-usuarios', JSON.stringify(us.map(u => [u.ID, u.NAME, u.LAST_NAME])));
      for (const u of us.slice(0, 2)) {
        const achadas = new Set();
        for (const seg of Object.keys(map.empresa)) {
          const k = map.empresa[seg].vendedor, alt = ((map.alt || {})[seg] || {}).vendedor || [];
          for (const key of [k, ...alt]) { const r = (await bitrix.call('crm.company.list', { filter: { [key]: u.ID }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || []; r.forEach(c => achadas.add(`${c.ID}|${c.TITLE}|${c.DATE_MODIFY}`)); }
        }
        console.log('vend-empresas', u.ID, JSON.stringify([...achadas].slice(0, 40)));
      }
    } catch (e) { console.error('vend:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_PROX) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const [mot, pec] = process.env.DIAG_PROX.split(',');
      const a = (await bitrix.call('crm.company.list', { filter: { [map.empresa['Motores'].proxima]: mot }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || [];
      const b = (await bitrix.call('crm.company.list', { filter: { [map.empresa['Peças'].proxima]: pec }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || [];
      const ids = a.map(x => x.ID).filter(x => b.some(y => y.ID === x));
      console.log('prox-empresas', JSON.stringify({ motores: a.map(x => x.ID + ':' + x.TITLE), pecas: b.map(x => x.ID + ':' + x.TITLE), ambas: ids }));
      for (const id of ids.slice(0, 3)) {
        const c = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: +id }, select: ['id', 'title', 'stageId', 'createdTime'] })).result?.items || [];
        console.log('prox-cards', id, JSON.stringify(c.map(i => [i.id, i.title.split(' | ').slice(1).join('|'), i.stageId, i.createdTime])));
        console.log('prox-sync', id, JSON.stringify(await svc.sincronizarEmpresa(+id)));
      }
    } catch (e) { console.error('prox:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_FILTRO) setTimeout(async () => {
    try {
      const k = process.env.DIAG_FILTRO;
      for (const [nome, filtro] of [['!vazio', { ['!' + k]: '' }], ['>0', { ['>' + k]: 0 }], ['!=false', { ['!=' + k]: false }], ['!null', { ['!' + k]: false }]]) {
        try { const r = await bitrix.call('crm.company.list', { filter: filtro, select: ['ID'] }); console.log('filtro', nome, 'total=', r.total, 'pagina=', (r.result || []).length); }
        catch (e) { console.log('filtro', nome, 'ERRO', e.message); }
      }
    } catch (e) { console.error('filtro:', e.message); }
  }, 2000);
};
