'use strict';
// Interpreta uma formulação colada em texto (e-mail/planilha do cliente) e completa a linha a partir do nome do ativo.
const SUP = require('./suplementosCalc'), N28 = require('./normaIN28'), CONS = require('./constituintes');
const sa = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const ADITIVO = /(dioxido de silicio|silica|estearato|celulose|talco|croscarmelose|amido|maltodextrina|lactose|manitol|sorbitol|gelatina|capsula|corante|aroma|saborizante|edulcorante|sucralose|estevia|goma|acido citrico|bicarbonato de sodio|polietilenoglicol|antiumectante|excipiente|carbonato de calcio precipitado|dioxido de titanio|povidona|crospovidona|aerosil)/;
const UNS = { mg: 'mg', g: 'g', 'µg': 'µg', 'μg': 'µg', mcg: 'µg', ug: 'µg' };
const num = t => { let s = String(t); if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return Number(s.replace(',', '.')); };
const fmtN = v => String(Math.round(v * 1e6) / 1e6).replace('.', ',');
const limpaNome = s => s.replace(/\b(por|na|no|em|a|de|da|do)\s+(c[aá]psulas?|dose|dia|por[cç][aã]o|scoop|sach[eê])\b.*$/i, '').replace(/^[\s\-–—:•*·.\d)]+(?=[A-Za-zÀ-ú])/, '').replace(/[\s\-–—:=•*·(),]+$/g, '').replace(/^(de|da|do)\s+/i, '').replace(/\s+/g, ' ').trim();
let _lim = null; const limNorm = () => _lim || (_lim = Object.fromEntries(Object.entries(N28.comNorma({})).map(([k, v]) => [sa(k).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(), v])));
// teor típico (% do ativo na matéria-prima) só quando é conhecido pela estequiometria; é sugestão, o laudo do fornecedor manda
const TEOR = [[/creatina monohidratada/, 87.9]];
// completa a linha: tipo, unidade padrão, matéria-prima sugerida, CAS e faixa do grupo
function completa(nome, grupo) {
  const n = String(nome || '').trim(); if (!n) return null;
  const canon = N28.resolver(n), v = SUP.achaVdr(n), cons = CONS.melhor(n), reconhecido = !!(canon || v);
  const tipo = ADITIVO.test(sa(n)) ? 'aditivo' : 'nutriente';
  const L = tipo === 'nutriente' ? SUP.acha(limNorm(), n, grupo || '19a') : null, g = Math.max(0, SUP.GRUPOS.findIndex(x => x[0] === (grupo || '19a')));
  return { ativo: canon || (v && v[0]) || n, tipo, reconhecido, un: (L && L.un) || (v && v[1]) || 'mg', materiaPrima: cons ? cons.nome.split('/')[0].trim() : n, cas: cons ? cons.cas : '', teorSugerido: (t => (t ? t[1] : null))(TEOR.find(([re]) => re.test(sa(n)) || re.test(sa(cons ? cons.nome : '')))), rotulagem: cons && cons.rotulagemExigida ? cons.rotulagem : '', soma: (so => so ? { a: so.a, b: so.b, min: so.min, un: so.un } : null)(N28.somaDe(n)),
    limite: L ? { min: L.min ?? null, max: L.max ?? null, na: !!L.na, un: L.un || '', ref: L.ref || '' } : null, vdr: v && v[2][g] != null ? { valor: v[2][g], un: v[1] } : null };
}
// texto → linhas. por: 'capsula' | 'dose' | 'dia' (a que a quantidade se refere)
function interpretar(texto, { por = 'dose', capsulasPorDose = 1, dosesPorDia = 1, grupo = '19a' } = {}) {
  const divDe = (pp, ref) => (ref === 'dia' ? (+capsulasPorDose || 1) * (+dosesPorDia || 1) : ref === 'dose' ? (+capsulasPorDose || 1) : 1);
  const div0 = divDe(null, por);
  const itens = [], avisos = [];
  const partes = String(texto || '').split(/\r?\n|;|\|/).flatMap(l => l.split(/,\s+(?=[A-Za-zÀ-ú])/)).map(s => s.trim()).filter(Boolean);
  for (const p of partes) {
    const m = /(\d+(?:[.,]\d+)*)\s*(mg|g|µg|μg|mcg|ug|ui|iu)\b/i.exec(p);
    if (!m) { if (/[A-Za-zÀ-ú]{3}/.test(p) && !/^(ingredientes?|formula[cç][aã]o|ativos?|composi[cç][aã]o)\b/i.test(p)) avisos.push(`Linha ignorada (sem quantidade e unidade): “${p}”`); continue; }
    if (/^(ui|iu)$/i.test(m[2])) { avisos.push(`“${p}”: unidade em UI não é convertida; informe em mg ou µg.`); continue; }
    const nome = limpaNome((p.slice(0, m.index) + ' ' + p.slice(m.index + m[0].length)).trim()); if (!nome) { avisos.push(`Sem nome do ativo em “${p}”.`); continue; }
    const q = num(m[1]), c = completa(nome, grupo), un = UNS[m[2].toLowerCase()];
    itens.push({ tipo: c.tipo, materiaPrima: c.materiaPrima, ativo: c.tipo === 'aditivo' ? nome : c.ativo, un, qtd: fmtN(q / (/(por|\/|ao)\s*dia/i.test(p) ? divDe(0, 'dia') : /(por|\/)\s*dose/i.test(p) ? divDe(0, 'dose') : /(por|\/)\s*c[aá]ps/i.test(p) ? 1 : div0)), cas: c.cas, reconhecido: c.reconhecido, original: p });
    if (!c.reconhecido && c.tipo === 'nutriente') avisos.push(`“${nome}” não foi reconhecido nas tabelas (IN 28 / Anexo VIII); confira o nome ou marque como aditivo.`);
  }
  return { itens, avisos };
}
module.exports = { interpretar, completa };
