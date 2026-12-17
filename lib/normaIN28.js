'use strict';
// Limites mínimos/máximos (Anexos III e IV) e alegações autorizadas (Anexo V) da IN 28/2018 da Anvisa, extraídos do texto consolidado
// publicado no AnvisaLegis (ver lib/dadosIN28.json › meta). Os limites cadastrados pela equipe sempre prevalecem sobre estes.
const D = require('./dadosIN28.json');
const REF = 'IN 28/2018, Anexo III (mín.) e IV (máx.)';
const chave = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
// nomes que o app (Anexo VIII da IN 75) usa diferente da IN 28
const ALIAS = { 'Gorduras totais': 'Lipídeos totais', 'Ômega 6': 'Ácido linoleico n-6', 'Ômega 3': 'Ácido alfa-linolênico n-3', 'Vitamina B12': 'Vitamina B12' };
let cache = null;
function limitesNorma() {
  if (cache) return cache; cache = {};
  for (const [k, v] of Object.entries(D.limites)) cache[k] = v.na ? { na: true, un: v.un, ref: REF } : { min: v.min ?? null, max: v.max ?? null, un: v.un, ref: REF + (v.nota ? ' (ver nota de rodapé)' : '') };
  for (const [app, norma] of Object.entries(ALIAS)) for (const g of D.meta.grupos) if (D.limites[`${norma} ${g}`] && !cache[`${app} ${g}`]) cache[`${app} ${g}`] = cache[`${norma} ${g}`];
  return cache;
}
// limites da equipe prevalecem: um limite do ativo sem grupo vale para todos os grupos (a menos que haja um do grupo)
const GRUPOS_IDS = D.meta.grupos, terminaEmGrupo = k => GRUPOS_IDS.some(g => k.endsWith(' ' + g));
function comNorma(usuario) {
  const m = { ...limitesNorma() }; const u = usuario || {};
  for (const [k, v] of Object.entries(u)) if (!terminaEmGrupo(k)) for (const g of GRUPOS_IDS) { const kk = chave(`${k} ${g}`); for (const ex of Object.keys(m)) if (chave(ex) === kk) delete m[ex]; }
  return { ...m, ...u };
}
const ALEG = new Map(Object.entries(D.alegacoes).map(([k, v]) => [chave(k), v]));
const alegacoesDe = nome => ALEG.get(chave(nome)) || [];
module.exports = { limitesNorma, comNorma, alegacoesDe, REF, meta: D.meta };
