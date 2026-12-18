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
// ---------- reconhecimento do nome digitado pela equipe (“Aminoácido L-tirosina”, “Monohidrato de creatina”, “DHA”...) ----------
const NOMES = new Map(); for (const k of Object.keys(D.limites)) { const g = GRUPOS_IDS.find(x => k.endsWith(' ' + x)), n = g ? k.slice(0, -g.length - 1) : k; NOMES.set(chave(n), n); }
const semPref = c => c.replace(/^((aminoacidos?|l|d|dl) )+/, '');
const SEM_PREF = new Map([...NOMES].map(([c, n]) => [semPref(c), n]));
const SINON = [[/^(dha|epa|dha epa|epa dha|omega 3.*|oleo de peixe.*)$/, 'EPA e DHA'], [/^(gaba|acido gama aminobutirico)$/, 'Ácido gama aminobutírico'], [/^(hmb|beta hidroxi beta metilbutirato)$/, 'Hidroximetilbutirato'], [/^(coq10|q10|ubiquinona|ubiquinol|coenzima q 10)$/, 'Coenzima Q10'], [/^(whey.*|proteina.*|proteinas.*)$/, 'Proteínas'], [/^carboidratos?$/, 'Carboidratos'], [/resveratrol/, 'Trans-resveratrol'], [/^(mio inositol|myo inositol)$/, 'Inositol'], [/^(monohidrato de creatina|creatina.*)$/, 'Creatina'], [/^(carnitina|acetil l carnitina|l carnitina.*)$/, 'L-Carnitina'], [/^(glucosamina.*)$/, 'Glucosamina'], [/^(condroitina.*)$/, 'Condroitina'], [/^(colageno.*)$/, 'Colágeno']];
SINON.push([/^(acido ascorbico|ascorbato.*)$/, 'Vitamina C'], [/^(cianocobalamina|metilcobalamina|cobalamina|vitamina b ?12)$/, 'Vitamina B12'], [/^(piridoxina.*|vitamina b ?6)$/, 'Vitamina B6'], [/^(colecalciferol|ergocalciferol|vitamina d ?\d?)$/, 'Vitamina D'], [/^(retinol.*|vitamina a.*)$/, 'Vitamina A'], [/^(tocoferol.*|alfa tocoferol|vitamina e.*)$/, 'Vitamina E'], [/^(filoquinona|menaquinona.*|vitamina k ?\d?)$/, 'Vitamina K'], [/^(vitamina b ?1|tiamina.*)$/, 'Tiamina'], [/^(vitamina b ?2|riboflavina.*)$/, 'Riboflavina'], [/^(vitamina b ?3|niacinamida|nicotinamida|niacina.*)$/, 'Niacina'], [/^(vitamina b ?5|pantotenato.*|acido pantotenico)$/, 'Ácido pantotênico'], [/^(vitamina b ?7|vitamina h|biotina.*)$/, 'Biotina'], [/^(vitamina b ?9|folato.*|acido folico|metilfolato.*)$/, 'Ácido Fólico'], [/^fibras?( alimentares?)?$/, 'Fibras alimentares']);
const porNome = alvo => { const k = chave(alvo); for (const [c, n] of NOMES) if (c === k || c.startsWith(k + ' ')) return n; return null; };
const inteira = (txt, n) => (' ' + txt + ' ').includes(' ' + n + ' ');
function resolver(texto) {
  const c = chave(texto); if (!c) return null; const sem = semPref(c);
  for (const x of [c, sem, c + 's', sem + 's', c.replace(/s$/, ''), sem.replace(/s$/, '')]) { if (NOMES.has(x)) return NOMES.get(x); if (SEM_PREF.has(x)) return SEM_PREF.get(x); }
  for (const [re, nome] of SINON) if (re.test(sem) && porNome(nome)) return porNome(nome);
  const dentro = [...SEM_PREF].filter(([k]) => k.length >= 4 && inteira(sem, k)).sort((x, y) => y[0].length - x[0].length);   // o maior nome da norma contido no texto
  if (dentro.length) return dentro[0][1];
  if (sem.length >= 7) { const contem = [...SEM_PREF].filter(([k]) => inteira(k, sem)); if (contem.length === 1) return contem[0][1]; }   // texto curto contido em um único nome da norma
  return null;
}
function sugerir(texto) {   // nomes da norma parecidos, para o aviso de “não encontrei”
  const toks = semPref(chave(texto)).split(' ').filter(t => t.length >= 4); if (!toks.length) return [];
  return [...NOMES.values()].filter(n => { const c = chave(n); return toks.some(t => c.includes(t.slice(0, Math.max(4, t.length - 2)))); }).slice(0, 4);
}
// notas de rodapé da IN 28/2018 (Anexo III) em que o mínimo vale para a SOMA de dois aminoácidos, e não para cada um
const SOMAS = [{ a: 'Fenilalanina', b: 'Tirosina', min: 262.5, un: 'mg', nota: 'viii' }, { a: 'Metionina', b: 'Cisteína', min: 157.5, un: 'mg', nota: 'ix' }];
const somaDe = nome => { const n = resolver(nome); return n ? SOMAS.find(r => r.a === n || r.b === n) || null : null; };
const nomes = () => [...NOMES.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
const ALEG = new Map(Object.entries(D.alegacoes).map(([k, v]) => [chave(k), v]));
const alegacoesDe = nome => ALEG.get(chave(nome)) || ALEG.get(chave(resolver(nome))) || [];
module.exports = { limitesNorma, comNorma, alegacoesDe, resolver, sugerir, nomes, SOMAS, somaDe, REF, meta: D.meta };
