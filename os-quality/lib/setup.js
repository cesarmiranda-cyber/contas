'use strict';
// Prepara o SPA: bloco Cliente, etapas e campos. Nunca apaga nada; `aplicar=false` só mostra o plano.
const { CAMPOS, LISTAS, ETAPAS } = require('./campos');
const limpo = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

async function lerSpa(vibe, spa) {
  const [tipo, cats] = await Promise.all([vibe.get(`/v1/smart-processes/${spa}`).then(r => r.data), vibe.get(`/v1/categories/${spa}`).then(r => r.data || [])]);
  const t = tipo.type || tipo;
  const lista = Array.isArray(cats) ? cats : cats.categories || [];
  const cat = lista.find(c => c.isDefault === true || c.isDefault === 'Y') || lista[0] || { id: 0 };
  const entityId = `DYNAMIC_${spa}_STAGE_${cat.id}`;
  const etapas = (await vibe.get(`/v1/statuses?filter[entityId]=${entityId}&limit=200`)).data.slice().sort((a, b) => a.sort - b.sort);
  return { tipo: t, typeId: t.id, cat, entityId, etapas };
}

async function setup(vibe, spa, { aplicar = false, log = () => {} } = {}) {
  const plano = [];
  const passo = async (txt, fn) => {
    const p = { txt, ok: null }; plano.push(p);
    if (!aplicar) return;
    try { await fn(); p.ok = true; } catch (e) { p.ok = false; p.erro = e.message; }
    log(`${p.ok ? '✓' : '✗'} ${txt}${p.erro ? ` — ${p.erro}` : ''}`);
  };
  const s = await lerSpa(vibe, spa);
  const liga = {};
  if (s.tipo.isClientEnabled === false || s.tipo.isClientEnabled === 'N') liga.isClientEnabled = true;
  if (s.tipo.isStagesEnabled === false || s.tipo.isStagesEnabled === 'N') liga.isStagesEnabled = true;
  if (Object.keys(liga).length) await passo(`Ligar no SPA: ${Object.keys(liga).join(', ')}`, () => vibe.patch(`/v1/smart-processes/${spa}`, liga));

  // Etapas: as padrão de um SPA vazio são aproveitadas; se já houver OS, nada existente é renomeado.
  const vazio = !((await vibe.post(`/v1/items/${spa}/search`, { limit: 1, select: ['id'] })).data || []).length;
  const suf = st => String(st.statusId).split(':').pop();
  // As finais vão primeiro: o Bitrix24 recusa etapa nova com ordem maior que a da etapa de sucesso.
  const ordem = ETAPAS.map((e, i) => ({ e, sort: (i + 1) * 10 })).sort((a, b) => !!b.e.semantics - !!a.e.semantics || a.sort - b.sort);
  for (const { e, sort } of ordem) {
    if (s.etapas.some(x => suf(x) === e.code || limpo(x.name) === limpo(e.nome))) continue;
    const padrao = e.reuso && s.etapas.find(x => suf(x) === e.reuso);
    if (padrao && (vazio || e.semantics === 'S')) await passo(`Etapa "${padrao.name}" → "${e.nome}"`, () => vibe.patch(`/v1/statuses/${padrao.id}`, { name: e.nome, color: e.cor, sort }));
    else await passo(`Criar etapa "${e.nome}"`, () => vibe.post('/v1/statuses', { entityId: s.entityId, statusId: e.code, name: e.nome, sort, color: e.cor, ...(e.semantics ? { semantics: e.semantics } : {}) }));
  }
  const nossas = new Set(ETAPAS.map(e => limpo(e.nome)));
  const sobras = s.etapas.filter(x => !ETAPAS.some(e => suf(x) === e.code || (suf(x) === e.reuso && (vazio || e.semantics === 'S'))) && !nossas.has(limpo(x.name))).map(x => x.name);

  // Campos
  const prefixo = `UF_CRM_${s.typeId}_`;
  // GET .../userfields devolve só os 50 primeiros e ignora paginação; o esquema do item traz todos.
  const esq = (await vibe.get(`/v1/items/${spa}/fields`)).data;
  const existe = new Map(Object.entries(esq.fields || esq).map(([k, d]) => [limpo(k), d]));
  for (let i = 0; i < CAMPOS.length; i++) {
    const c = CAMPOS[i], nome = prefixo + c.code, tem = existe.get(limpo(nome));
    if (tem) {
      if (tem.type && tem.type !== c.tipo) plano.push({ txt: `Campo ${nome} existe com tipo ${tem.type} (esperado ${c.tipo})`, ok: false, erro: 'tipo diferente; corrigir manualmente' });
      continue;
    }
    await passo(`Criar campo "${c.label}" (${c.tipo}${c.multi ? ', múltiplo' : ''})`, () => vibe.post(`/v1/items/${spa}/userfields`, {
      userTypeId: c.tipo, fieldName: nome, sort: String((i + 1) * 10), multiple: c.multi ? 'Y' : 'N', mandatory: 'N',
      editFormLabel: { br: c.label, en: c.label }, listColumnLabel: { br: c.label, en: c.label }, listFilterLabel: { br: c.label, en: c.label },
      showFilter: c.filtro || 'N', showInList: c.secao === 'controle' ? 'N' : 'Y', editInList: c.sis ? 'N' : 'Y', isSearchable: c.filtro === 'S' ? 'Y' : 'N',
      ...(c.settings ? { settings: c.settings } : {}),
      ...(c.lista ? { enum: LISTAS[c.lista].map((value, k) => ({ value, sort: (k + 1) * 10, ...(c.key === 'prioridade' && value === 'Normal' ? { def: 'Y' } : {}) })) } : {}),
    }));
  }
  return { spa, nome: s.tipo.title, funil: s.cat.name || String(s.cat.id), vazio, sobras, pendente: aplicar ? plano.filter(p => p.ok === false).length : plano.length, plano };
}
module.exports = { setup, lerSpa, limpo };
