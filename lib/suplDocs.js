'use strict';
// Documentos do processo de Suplementos gerados a partir dos modelos da equipe (pasta modelos/suplementos):
// ordem de produção (xlsx), memorial/relatório de cálculo (docx) e relatório de adequação de rotulagem (pptx).
// Os modelos são preservados (estilos, logotipo, cabeçalhos, textos legais); só os dados variáveis são preenchidos.
const fs = require('fs'), path = require('path');
const { lerZip, criarZip } = require('./zip');
const { serial } = require('./docGen');
const DIR = path.join(__dirname, '..', 'modelos', 'suplementos');
const modelo = nome => fs.readFileSync(path.join(DIR, nome));
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const bad = m => Object.assign(new Error(m), { status: 400 });
const num = v => { if (v == null || String(v).trim() === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const fmtN = (v, c = 3) => (v == null || !Number.isFinite(v) ? '—' : String(Math.round(v * 10 ** c) / 10 ** c).replace('.', ','));
const dataBR = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const mesAno = (d = new Date()) => `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

// ---------------------------------------------------------------- ordem de produção (xlsx)
// Edita células do modelo preservando o estilo (atributo s). texto → inlineStr; número → <v>; null → limpa o valor.
function celula(x, ref, valor) {
  const re = new RegExp(`<c r="${ref}"((?: [a-z]+="[^"]*")*?)(?:/>|>([\\s\\S]*?)</c>)`);
  if (!re.test(x)) return x;   // célula inexistente no modelo: ignora
  return x.replace(re, (_, attrs, miolo) => {
    const s = (/ s="\d+"/.exec(attrs) || [''])[0], f = miolo && /<f[ >]/.test(miolo) ? /<f[\s\S]*?(?:<\/f>|\/>)/.exec(miolo)[0] : '';
    if (f && valor === undefined) return `<c r="${ref}"${s}>${f}</c>`;   // fórmula mantida, valor em cache descartado (recalcula ao abrir)
    if (valor === null || valor === '') return `<c r="${ref}"${s}/>`;
    if (typeof valor === 'number') return `<c r="${ref}"${s}><v>${valor}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`;
  });
}
const FORMAS_X = { capsula: 0, frasco: 1, sache: 2, liquido: 3 };
function formaTexto(f) { const m = ['cápsula', 'frasco/pote', 'sachê', 'líquido'], i = f in FORMAS_X ? FORMAS_X[f] : 0; return 'Forma: ' + m.map((n, k) => (k === i ? `(x) ${n}` : `( ) ${n}`)).join('    '); }

// d: { produto, lote, entrada, fabricacao, validade, frascos, capsPorFrasco, amostra, fornecedor('cliente'|'pa'), destino, forma, perdaPo, capsula:{nome, pesoG, fabricante, lote, fab, val},
//      itens:[{nome, pesoG, fabricante, cas, loteFab, fab, val}], embalagens:[{nome}] }
function gerarOrdemProducao(d) {
  const ent = lerZip(modelo('ordem-producao.xlsx')), i = ent.findIndex(e => e.nome === 'xl/worksheets/sheet1.xml'); if (i < 0) throw bad('Modelo da ordem de produção inválido.');
  let x = ent[i].dados.toString('utf8'); const itens = (d.itens || []).filter(a => a && a.nome);
  if (itens.length > 5) throw bad('O modelo da ordem de produção tem 5 linhas de matéria-prima; a formulação tem ' + itens.length + '.');
  const set = (r, v) => { x = celula(x, r, v); }, data = iso => { const n = serial(iso); return n == null ? null : n; };
  set('B6', `Produto: ${String(d.produto || '').toUpperCase()}`); set('J6', `Entrada na Produção:${dataBR(d.entrada || d.fabricacao)}`); set('V6', formaTexto(d.forma));
  set('B7', `Lote: ${d.lote || ''}`); set('J7', `Fab.: ${dataBR(d.fabricacao)}`); set('P7', `Val.: ${dataBR(d.validade)}`); set('V7', 'Tempo Fabricação:');
  const nF = num(d.frascos), nC = num(d.capsPorFrasco); set('C8', nF == null ? null : nF); set('E8', nC == null ? null : nC);
  set('J8', `Amostra: ${d.amostra === false ? '(  ) Sim    ( X ) Não' : '( X ) Sim    (  ) Não'}`); set('N8', `Fornecedor: ${d.fornecedor === 'cliente' ? '( X ) Cliente   ( )P.A.' : '( ) Cliente   ( X )P.A.'}`);
  set('T8', `Destino: ${d.destino === 'terceirizado' ? '(  ) PA   ( X ) Terceirizado' : d.destino === 'pa' ? '( X ) PA   (  ) Terceirizado' : '(  ) PA   (  ) Terceirizado'}`);
  const preenche = (r, a) => {
    set('B' + r, a ? String(a.nome).toUpperCase() : null); if (r >= 13 && r <= 16) set('C' + r, a ? String(a.nome).toUpperCase() : null);
    set('D' + r, a ? (num(a.pesoG) ?? null) : null); set('H' + r, a ? a.fabricante || null : null); set('J' + r, a ? (a.cas ? `CAS: ${a.cas}` : null) : null);
    set('L' + r, a ? a.loteFab || null : null); set('N' + r, a ? data(a.fab) : null); set('P' + r, a ? data(a.val) : null);
  };
  for (let k = 0; k < 5; k++) preenche(12 + k, itens[k]);
  const c = d.capsula || {}; set('B17', String(c.nome || 'CÁPSULA').toUpperCase()); set('D17', num(c.pesoG) ?? null); set('H17', c.fabricante || null); set('J17', '*'); set('L17', c.lote || null); set('N17', data(c.fab)); set('P17', data(c.val));
  const perda = num(d.perdaPo); set('D19', perda == null ? null : perda > 1 ? perda / 100 : perda);   // a célula é formatada em % e entra em D18*(1-D19): 13 → 13%
  for (const r of [12, 13, 14, 15, 16, 17]) { for (const col of ['R', 'T', 'V', 'X']) set(col + r, null); }   // responsáveis/hora: preenchidos na fábrica
  set('Z12', nF ? `ESTE CHECK LIST EQUIVALE A UM LOTE DE ${nF}` : null); set('Z20', nF && nC ? `${nF} POTES COM ${nC} CÁPSULAS + A AMOSTRA` : null);
  const cols = []; for (let k = 8; k <= 27; k++) cols.push(k); const L = k => { let s = '', n = k; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; };
  for (let r = 28; r <= 32; r++) for (let k = 9; k <= 27; k += 2) set(L(k) + r, null);   // teste de pesagem das cápsulas: medidas feitas na fábrica
  set('S34', null); set('W34', null); set('AA34', null);
  const emb = (d.embalagens && d.embalagens.length ? d.embalagens : [{ nome: 'CÁPSULA' }, { nome: 'POTE' }, { nome: 'TAMPA COM LOGO' }, { nome: 'RÓTULO' }, { nome: 'SACHÊ DE SÍLICA' }]);
  emb.slice(0, 5).forEach((e, k) => { if (e && e.nome) set('B' + (30 + k), String(e.nome).toUpperCase()); });
  x = x.replace(/<f>F13\+F12<\/f>/, '<f>SUM(F12:F16)</f>').replace(/<f>(AVERAGE\([^<]*\))<\/f>/g, '<f>IFERROR($1,"")</f>');   // total de pó soma todas as linhas; médias em branco até pesar
  x = x.replace(/(<f[^>]*>[^<]*<\/f>|<f[^>]*\/>)<v>[^<]*<\/v>/g, '$1');   // valores em cache somem: o Excel recalcula ao abrir
  ent[i] = { ...ent[i], dados: Buffer.from(x, 'utf8') };
  const wi = ent.findIndex(e => e.nome === 'xl/workbook.xml'); if (wi >= 0) ent[wi] = { ...ent[wi], dados: Buffer.from(ent[wi].dados.toString('utf8').replace(/<calcPr[^>]*\/>/, '<calcPr calcId="152511" fullCalcOnLoad="1"/>'), 'utf8') };
  return criarZip(ent);
}

// ---------------------------------------------------------------- cálculo (nutrientes fornecidos por ingrediente, totais, limites)
const SUP = require('./suplementosCalc'), N28 = require('./normaIN28');
const chave = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const MACROS = ['Valor energético', 'Carboidratos', 'Açúcares adicionados', 'Proteínas', 'Gorduras totais', 'Gorduras saturadas', 'Gorduras trans', 'Fibras alimentares', 'Sódio'];
const COMP_CHAVES = { kcal: 'Valor energético', energia: 'Valor energético', cho: 'Carboidratos', carboidratos: 'Carboidratos', 'acucares adicionados': 'Açúcares adicionados', 'acucares totais': 'Açúcares totais', ptn: 'Proteínas', proteinas: 'Proteínas', lip: 'Gorduras totais', 'lip totais': 'Gorduras totais', 'gorduras totais': 'Gorduras totais', 'lip saturadas': 'Gorduras saturadas', 'gorduras saturadas': 'Gorduras saturadas', 'lip trans': 'Gorduras trans', 'gorduras trans': 'Gorduras trans', fib: 'Fibras alimentares', fibras: 'Fibras alimentares', 'fibras alimentares': 'Fibras alimentares', sodio: 'Sódio', na: 'Sódio' };
// "composição do laudo por 100 g": um nutriente por linha ("kcal=3,5", "Sódio=120", "Magnésio=11,86 g"); aceita também objeto
function lerComp(c) {
  const o = {}; if (!c) return o;
  const linhas = typeof c === 'string' ? c.split(/\n|;/) : Object.entries(c).map(([k, v]) => `${k}=${v}`);
  for (const l of linhas) { const m = /^\s*([^=:]+?)\s*[=:]\s*([\d.,]+)\s*([a-zA-Zµ]*)\s*$/.exec(l); if (!m) continue; const nome = COMP_CHAVES[chave(m[1])] || (SUP.achaVdr(m[1]) || [])[0] || m[1].trim(); o[nome] = { v: num(m[2]), un: m[3] || '' }; }
  return o;
}
const UNMG = { g: 1000, mg: 1, 'µg': 0.001, ug: 0.001, kcal: null };
// limites: { 'magnesio': {min,max,un,ref}, 'magnesio 19a': {...} } (cadastro/importação da norma); procura primeiro o do grupo
const limiteDe = (limites, nome, grupoId) => { const L = Object.fromEntries(Object.entries(limites || {}).map(([k, v]) => [chave(k), v])); const g = chave(grupoId); for (const n of [nome, N28.resolver(nome)].filter(Boolean)) { const k = chave(n); if (L[`${k} ${g}`]) return L[`${k} ${g}`]; if (L[k]) return L[k]; } return null; };
function calcular(form, limites = {}) {
  limites = N28.comNorma(limites);
  const base = SUP.memorial(form, {}), cpd = base.capsulasPorDose || 1, dpd = base.dosesPorDia || 1, gi = Math.max(0, SUP.GRUPOS.findIndex(x => x[0] === form.grupo)), grupoId = SUP.GRUPOS[gi][0];
  const nuts = new Map();   // nome -> {nome, un, porDose, vdr}
  const nut = (nome, un) => { if (!nuts.has(nome)) { const v = SUP.achaVdr(nome); nuts.set(nome, { nome, un: (v && v[1]) || un || 'mg', porDose: 0, vdrNum: v ? v[2][gi] : null, ordem: v ? SUP.VDR.indexOf(v) : 999 }); } return nuts.get(nome); };
  const ingredientes = (form.itens || []).filter(x => x.materiaPrima || x.ativo).map((it, k) => {
    const l = base.linhas[k] || {}, comp = lerComp(it.comp), massaMg = l.massaMgPorCapsula || 0, massaDose = massaMg * cpd, contrib = [];
    if (it.ativo && it.tipo !== 'aditivo' && l.porDose != null) { const v = SUP.achaVdr(it.ativo), un = v ? v[1] : it.un, f = UNMG[it.un], fa = UNMG[un]; const q = f != null && fa != null ? l.porDose * f / fa : (it.un === un ? l.porDose : null); if (q != null) contrib.push({ nome: v ? v[0] : it.ativo, un, porDose: q, laudo: it.teor ? `${fmtN(num(it.teor))}% de ${it.ativo}` : '' }); }
    // o ativo da formulação vale sozinho: o mesmo nutriente no laudo é a mesma massa, não soma de novo
    for (const [nome, c] of Object.entries(comp)) { if (c.v == null) continue; const v = SUP.achaVdr(nome), un = v ? v[1] : (c.un || 'g'); const q = massaDose / 1000 * c.v / 100; if (q != null) { const ex = contrib.find(z => z.nome === (v ? v[0] : nome)); if (!ex) contrib.push({ nome: v ? v[0] : nome, un, porDose: q, laudo: `${fmtN(c.v)} ${un}/100 g` }); } }
    for (const c of contrib) { const n = nut(c.nome, c.un); n.porDose += c.porDose; c.vd = n.vdrNum ? c.porDose * dpd / n.vdrNum * 100 : null; c.vdPorcao = n.vdrNum ? c.porDose / n.vdrNum * 100 : null; c.vdr = n.vdrNum; }
    return { nome: it.materiaPrima || it.ativo, ativo: it.ativo || '', cas: it.cas || '', fornecedor: it.fornecedor || '', massaMg, massaDose, contrib, teor: it.teor };
  });
  const cap = num(form.capsulaPesoMg), capMg = form.forma === 'capsula' && cap > 0 ? cap : 0;
  const massaTotalCap = base.massaTotalMgPorCapsula + capMg, massaDose = massaTotalCap * cpd;
  const totais = [...nuts.values()].filter(n => n.porDose > 0).sort((a, b) => a.ordem - b.ordem).map(n => {
    const porDia = n.porDose * dpd, L = limiteDe(limites, n.nome, grupoId); let status = 'NE', fator = L && L.un && L.un !== n.un && UNMG[L.un] != null && UNMG[n.un] != null ? UNMG[n.un] / UNMG[L.un] : 1, v = porDia * fator;
    if (L && L.na) status = 'NA'; else if (L && (L.min != null || L.max != null)) status = L.min != null && v < L.min - 1e-9 ? 'ABAIXO' : L.max != null && v > L.max + 1e-9 ? 'ACIMA' : 'OK';
    return { nome: n.nome, un: n.un, porDose: n.porDose, porDia, vdr: n.vdrNum, vd: n.vdrNum ? n.porDose / n.vdrNum * 100 : null, vdDia: n.vdrNum ? porDia / n.vdrNum * 100 : null, limite: L ? { min: L.min ?? null, max: L.max ?? null, un: L.un || n.un, ref: L.ref || '', na: !!L.na } : null, status, fator };
  });
  // nota de rodapé da IN 28/2018 (viii e ix): o mínimo vale para a soma de fenilalanina + tirosina e de metionina + cisteína
  for (const so of N28.SOMAS) {
    const par = totais.filter(t => { const n = N28.resolver(t.nome); return n === so.a || n === so.b; }); if (!par.length) continue;
    const soma = par.reduce((a, t) => a + t.porDia * (UNMG[t.un] != null && UNMG[so.un] != null ? UNMG[t.un] / UNMG[so.un] : 1), 0);
    for (const t of par) { if (!t.limite || t.limite.na || t.limite.min == null) continue; const v = t.porDia * t.fator, ok = soma >= so.min - 1e-9;
      t.limite = { ...t.limite, min: so.min, ref: `${t.limite.ref ? t.limite.ref + '; ' : ''}nota ${so.nota}: soma de ${so.a.toLowerCase()} e ${so.b.toLowerCase()} ≥ ${fmtN(so.min)} ${so.un} (soma atual ${fmtN(soma)} ${so.un})` };
      t.status = !ok ? 'ABAIXO' : t.limite.max != null && v > t.limite.max + 1e-9 ? 'ACIMA' : 'OK'; }
  }
  return { base, ingredientes, totais, cpd, dpd, grupo: SUP.GRUPOS[gi][1], grupoId, capMg, massaCapsula: massaTotalCap, massaDose };
}


// Tabela de informação nutricional no formato da IN 75/2020 (Anexo V): linhas obrigatórias sempre presentes (valor energético, carboidratos,
// açúcares totais/adicionados, proteínas, gorduras totais/saturadas/trans, fibra alimentar, sódio), arredondadas pelas regras da norma, mais os demais nutrientes.
const BASE_NUT = [['Valor energético', 'kcal', 0], ['Carboidratos', 'g', 0], ['Açúcares totais', 'g', 1], ['Açúcares adicionados', 'g', 2], ['Proteínas', 'g', 0], ['Gorduras totais', 'g', 0], ['Gorduras saturadas', 'g', 1], ['Gorduras trans', 'g', 1], ['Fibras alimentares', 'g', 0], ['Sódio', 'mg', 0]];
function tabelaNutri(r, d) {
  const tot = new Map(r.totais.map(t => [t.nome, t])), uns = r.base.unidades || 'cápsulas', un = r.base.unidade || 'cápsula', cpd = r.cpd;
  const caps = d && d.producao && num(d.producao.capsPorFrasco), porcoes = caps ? Math.floor(caps / cpd) : null;
  const g = (v, lim) => (v < lim ? '0' : v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10).replace('.', ','));
  const vdTxt = t => (!t ? null : t.vd == null ? '**' : t.vd < 0.5 ? '0' : String(Math.round(t.vd)));
  const linhas = [];
  for (const [nome, u, nivel] of BASE_NUT) {
    const t = tot.get(nome), v = t ? t.porDose : 0, vdr = SUP.achaVdr(nome);
    let val, rot = `${nome === 'Fibras alimentares' ? 'Fibra alimentar' : nome} (${u})`;
    if (nome === 'Valor energético') { rot = 'Valor energético (kcal = kJ)'; const kc = v < 4 ? 0 : Math.round(v); val = `${kc} = ${v < 4 ? 0 : Math.round(v * 4.184)}`; }
    else if (u === 'mg') val = v < 5 ? '0' : String(Math.round(v));
    else val = g(v, nome === 'Gorduras saturadas' || nome === 'Gorduras trans' ? 0.1 : 0.5);
    const vd = t ? vdTxt(t) : (vdr && vdr[2][Math.max(0, SUP.GRUPOS.findIndex(x => x[0] === r.grupoId))] != null ? '0' : '**');
    linhas.push({ nome: rot, v: val, vd: val.startsWith('0') && !/[1-9]/.test(val) ? (vd === '**' ? '**' : '0') : vd, nivel });
  }
  for (const t of r.totais) { if (BASE_NUT.some(b => b[0] === t.nome)) continue; linhas.push({ nome: `${t.nome} (${t.un})`, v: fmtN(t.porDose, t.porDose >= 10 ? 0 : 2), vd: vdTxt(t), nivel: 0 }); }
  const porcaoTxt = `${fmtN(r.massaDose / 1000, 2)} g (${cpd} ${cpd > 1 ? uns : un})`;
  return { porcoes, porcaoTxt, gPorcao: `${fmtN(r.massaDose / 1000, 2)} g`, linhas, rodape: '*Percentual de valores diários fornecidos pela porção.' + (linhas.some(l => l.vd === '**') ? ' **VD não estabelecido.' : '') };
}

// ---------------------------------------------------------------- memorial / relatório de cálculo (docx)
const FONT = '<w:rFonts w:ascii="Arial" w:cs="Arial" w:eastAsia="Arial" w:hAnsi="Arial"/>';
const run = (t, o = {}) => `<w:r><w:rPr>${FONT}${o.b ? '<w:b/><w:bCs/>' : ''}${o.i ? '<w:i/>' : ''}${o.cor ? `<w:color w:val="${o.cor}"/>` : ''}<w:sz w:val="${o.sz || 18}"/><w:szCs w:val="${o.sz || 18}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const par = (t, o = {}) => `<w:p><w:pPr>${o.keep ? '<w:keepNext/>' : ''}<w:spacing w:before="${o.antes ?? 0}" w:after="${o.depois ?? 60}"/><w:jc w:val="${o.jc || 'left'}"/></w:pPr>${(Array.isArray(t) ? t : [[t, o]]).map(([x, oo]) => run(x, { ...o, ...oo })).join('')}</w:p>`;
const quebra = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
const titulo = (t, id) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:bookmarkStart w:id="${id}" w:name="_sec${id}"/><w:bookmarkEnd w:id="${id}"/><w:r><w:rPr><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`;
const tc = (t, w, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>${par(t, { jc: o.jc || 'center', b: o.b, sz: o.sz || 16, cor: o.cor, depois: 0 })}</w:tc>`;
const tr = (cels, o = {}) => `<w:tr><w:trPr><w:cantSplit/>${o.h ? `<w:trHeight w:val="${o.h}" w:hRule="atLeast"/>` : ''}${o.cab ? '<w:tblHeader/>' : ''}</w:trPr>${cels.join('')}</w:tr>`;
const BORDAS = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(l => `<w:${l} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join('') + '</w:tblBorders>';
const tbl = (larg, linhas) => `<w:tbl><w:tblPr><w:tblW w:w="${larg.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="center"/>${BORDAS}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${larg.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${linhas.join('')}</w:tbl>`;
const sp = (a = 120) => `<w:p><w:pPr><w:spacing w:before="0" w:after="${a}"/></w:pPr></w:p>`;
const LARANJA = 'f4b083', VERDE = 'ccffcc', ESCURO = '1f1f1f', AZUL = 'dbe5f1', CINZA = 'efefef', VERM = 'ff0000', OKV = 'c6efce', RUIM = 'ffc7ce';
const STATUS_TXT = { OK: 'OK', ABAIXO: 'ABAIXO DO MÍNIMO', ACIMA: 'ACIMA DO MÁXIMO', NE: 'NE', NA: 'NA – NÃO AUTORIZADO PARA O GRUPO' };
const valU = (v, un) => (v == null ? '—' : `${fmtN(v, v < 1 ? 4 : 3)} ${un}`);
const lim2 = L => (L ? `${L.min != null ? fmtN(L.min) : '—'} / ${L.max != null ? fmtN(L.max) : 'NE'} ${L.un}` : '—');

// d: { produto, empresa, data, form, limites, producao:{frascos,capsPorFrasco}, composicaoCapsula, semGluten, ingredientesRotulo }
function gerarMemorial(d) {
  const form = d.form || {}, r = calcular(form, d.limites), produto = String(d.produto || 'Suplemento').trim(), cap = r.capMg, un = r.base.unidade || 'cápsula', uns = r.base.unidades || 'cápsulas';
  const ent = lerZip(modelo('memorial-calculo.docx')), di = ent.findIndex(e => e.nome === 'word/document.xml'); if (di < 0) throw bad('Modelo do memorial inválido.');
  let x = ent[di].dados.toString('utf8'); const b0 = x.indexOf('<w:body>') + 8, sdt = x.indexOf('<w:sdt>');
  let capa = x.slice(b0, sdt).replace('<w:t xml:space="preserve">Cloreto de Magnésio</w:t>', `<w:t xml:space="preserve">${esc(produto)}</w:t>`);
  const sect = x.slice(x.lastIndexOf('<w:sectPr'), x.lastIndexOf('</w:body>'));
  // sumário (páginas fixas: cada seção começa em página nova e cabe em uma página)
  const secoes = [[produto.toUpperCase(), 3], ['FÓRMULA E LAUDOS', 3]]; let pg = 4; r.ingredientes.forEach(i => { secoes.push([`CÁLCULOS – ${String(i.nome).toUpperCase()}`, pg++]); });
  secoes.push(['CÁLCULOS – TOTAL', pg++]); secoes.push([`TABELA NUTRICIONAL ${produto.toUpperCase()}`, pg]);
  const toc = secoes.map(([t, p]) => `<w:p><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="10400"/></w:tabs><w:spacing w:before="0" w:after="100"/></w:pPr>${run(t, { sz: 22 })}<w:r><w:tab/></w:r>${run(String(p), { sz: 22 })}</w:p>`).join('');
  let corpo = toc + quebra, bk = 10;
  // fórmula e laudos
  corpo += titulo(produto.toUpperCase(), bk++) + titulo('FÓRMULA E LAUDOS', bk++) + par(`Dose: ${r.cpd} ${r.cpd > 1 ? uns : un} ${cap ? `de ${fmtN(r.massaCapsula)} mg cada` : ''}  ·  ${r.dpd} dose(s) por dia  ·  Grupo: ${r.grupo}`, { jc: 'center', sz: 18, antes: 60 });
  // modelo da equipe: fórmula bruta → perda no processamento (só o pó; a cápsula não perde) → composição centesimal sobre o total já com a perda
  const perdaN = num(d.producao && d.producao.perdaPo), perda = perdaN == null ? 0 : (perdaN > 1 ? perdaN / 100 : perdaN), W1 = [3000, 1500, 1500, 1800, 2666];
  const proc = i => i.massaDose * (1 - perda), capDose = cap * r.cpd, totBruto = r.ingredientes.reduce((a, i) => a + i.massaDose, 0) + capDose, totProc = r.ingredientes.reduce((a, i) => a + proc(i), 0) + capDose, pct = v => (totProc > 0 ? fmtN(v / totProc * 100, 1) + '%' : '—');
  const linhas1 = [tr([tc(`Produto: ${produto.toUpperCase()}`, W1[0] + W1[1], { fill: LARANJA, b: 1, span: 2, sz: 18 }), tc('FÓRMULA BRUTA', W1[2], { fill: LARANJA, b: 1, sz: 16 }), tc('PERDA PROCESSAMENTO', W1[3], { fill: LARANJA, b: 1, sz: 16 }), tc('COMPOSIÇÃO CENTESIMAL', W1[4], { fill: LARANJA, b: 1, sz: 16 })], { h: 440 }), tr([tc('Ingrediente', W1[0], { fill: VERDE, b: 1 }), tc('CAS / INS', W1[1], { fill: VERDE, b: 1 }), tc(`${fmtN(totBruto)} mg`, W1[2], { fill: VERDE, b: 1 }), tc(`${fmtN(totProc)} mg`, W1[3], { fill: VERDE, b: 1 }), tc('', W1[4], { fill: VERDE })])];
  for (const i of r.ingredientes) linhas1.push(tr([tc(`✔ ${i.nome}`, W1[0], { jc: 'left' }), tc(i.cas || '—', W1[1]), tc(`${fmtN(i.massaDose)} mg`, W1[2]), tc(`${fmtN(proc(i))} mg`, W1[3]), tc(pct(proc(i)), W1[4])], { h: 340 }));
  if (cap) linhas1.push(tr([tc(`Cápsula (invólucro)`, W1[0], { jc: 'left' }), tc('—', W1[1]), tc(`${fmtN(capDose)} mg`, W1[2]), tc(`${fmtN(capDose)} mg`, W1[3]), tc(pct(capDose), W1[4])], { h: 340 }));
  linhas1.push(tr([tc('TOTAL', W1[0] + W1[1], { fill: VERDE, b: 1, jc: 'left', span: 2 }), tc(`${fmtN(totBruto)} mg`, W1[2], { fill: VERDE, b: 1 }), tc(`${fmtN(totProc)} mg`, W1[3], { fill: VERDE, b: 1 }), tc(totProc > 0 ? '100,0%' : '—', W1[4], { fill: VERDE, b: 1 })], { h: 340 }));
  corpo += tbl(W1, linhas1) + par(perda ? `Perda de processamento do pó: ${fmtN(perda * 100, 1)}% (a cápsula não entra na perda). A composição centesimal é calculada sobre o total após a perda.` : 'Perda de processamento não informada (campo “Perda pó” em Gerar documentos): a coluna repete a fórmula bruta.', { sz: 15, antes: 60 }) + sp(60);
  const ajust = r.ingredientes.filter(i => num(i.teor) && num(i.teor) < 100 && i.contrib.length);
  if (ajust.length) corpo += par('Massa a pesar = quantidade do ativo ÷ teor do ingrediente: ' + ajust.map(i => `${i.nome}: ${fmtN(i.contrib[0].porDose)} ${i.contrib[0].un} ÷ ${fmtN(num(i.teor))}% = ${fmtN(i.massaDose)} mg`).join('; ') + '.', { sz: 15 });
  corpo += par('Laudos dos ingredientes: anexar ao dossiê (cada cálculo abaixo informa a composição do laudo usada).', { i: 1, sz: 16 });
  if (r.base.capacidadeCapsulaMg && r.massaCapsula > r.base.capacidadeCapsulaMg + 1e-9) corpo += par(`ATENÇÃO: a massa por ${un} (${fmtN(r.massaCapsula)} mg) excede a capacidade informada (${fmtN(r.base.capacidadeCapsulaMg)} mg).`, { b: 1, cor: 'C00000', sz: 18 });
  // um cálculo por ingrediente
  const W2 = [2066, 1100, 900, 900, 500, 800, 650, 650, 800, 800, 1300]; const lg = (t, w) => tc(t, w, { fill: AZUL, b: 1, sz: 14 });
  const legenda = () => sp(80) + tbl([1100, 3800], [tr([tc('LEGENDA', 4900, { fill: VERM, b: 1, cor: 'FFFFFF', span: 2 })]), tr([tc('NE', 1100), tc('Limite não estabelecido na norma (ou não cadastrado)', 3800, { jc: 'left' })]), tr([tc('NA', 1100, { fill: RUIM }), tc('Não autorizado para o grupo populacional', 3800, { jc: 'left' })]), tr([tc('OK', 1100, { fill: OKV }), tc('Dentro dos limites', 3800, { jc: 'left' })]), tr([tc('ABAIXO / ACIMA', 1100, { fill: RUIM, sz: 12 }), tc('Fora do limite: revisar a formulação', 3800, { jc: 'left' })])]);
  for (const i of r.ingredientes) {
    corpo += quebra + titulo(`CÁLCULOS – ${String(i.nome).toUpperCase()}`, bk++) + par(`${i.nome}${i.cas ? ' · CAS/INS ' + i.cas : ''}${i.fornecedor ? ' · ' + i.fornecedor : ''}  —  ${fmtN(i.massaMg)} mg por ${un} · ${fmtN(i.massaDose)} mg por dose`, { jc: 'center', sz: 17, antes: 40 });
    const L = [tr([lg('Nutriente', W2[0]), lg('Laudo / base', W2[1]), lg(`Fornecido por ${un}`, W2[2]), lg('Fornecido por dose', W2[3]), lg('Un.', W2[4]), lg('Por dia', W2[5]), lg('VDR', W2[6]), lg('%VD (dose)', W2[7]), lg('Limite mínimo', W2[8]), lg('Limite máximo', W2[9]), lg('Situação', W2[10])], { cab: 1, h: 400 })], refs = [];
    if (!i.contrib.length) L.push(tr([tc('Sem nutriente informado para este ingrediente (cadastre o ativo ou a composição do laudo).', W2.reduce((a, c) => a + c, 0), { span: 11, jc: 'left' })], { h: 400 }));
    for (const c of i.contrib) {
      const t = r.totais.find(z => z.nome === c.nome), Lm = t && t.limite, fill = !t ? CINZA : t.status === 'OK' ? OKV : t.status === 'NE' ? CINZA : RUIM;
      if (Lm && Lm.ref) refs.push(`${c.nome}: ${Lm.ref}`);
      L.push(tr([tc(c.nome, W2[0], { jc: 'left', b: 1 }), tc(c.laudo || '—', W2[1]), tc(fmtN(c.porDose / r.cpd, 4), W2[2], { fill: 'ffff99' }), tc(fmtN(c.porDose, 4), W2[3], { fill: 'ffff99' }), tc(c.un, W2[4]), tc(fmtN(c.porDose * r.dpd, 4), W2[5]), tc(c.vdr ? fmtN(c.vdr) : '—', W2[6]), tc(c.vdPorcao == null ? 'NA' : fmtN(c.vdPorcao, 1) + '%', W2[7], { b: 1 }),
        tc(Lm && Lm.na ? 'NA' : Lm && Lm.min != null ? `${fmtN(Lm.min)} ${Lm.un}` : 'NE', W2[8]), tc(Lm && Lm.na ? 'NA' : Lm && Lm.max != null ? `${fmtN(Lm.max)} ${Lm.un}` : 'NE', W2[9]), tc(t ? STATUS_TXT[t.status] : 'NE', W2[10], { fill, b: 1, sz: 13 })], { h: 380 }));
    }
    corpo += tbl(W2, L) + par(`Limites da IN 28/2018 (Anexos III e IV) para ${r.grupo}, comparados com a quantidade por dia (${r.dpd} dose(s)) somando todos os ingredientes.${refs.length ? ' ' + refs.join(' · ') : ''}`, { sz: 14, antes: 60 }) + legenda();
  }
  // total
  const BASE_T = [['Valor energético', 'Kcal'], ['Carboidratos', 'CHO (g)'], ['Proteínas', 'PTN (g)'], ['Gorduras totais', 'LIP (g)'], ['Fibras alimentares', 'FIBRAS (g)'], ['Sódio', 'SÓDIO (mg)']];
  // colunas dos nutrientes-base (kcal, CHO, PTN, LIP, fibras, sódio) sempre presentes, mesmo zeradas; depois os demais nutrientes da fórmula
  const nt = [...BASE_T.map(([nome, rot]) => { const t = r.totais.find(z => z.nome === nome), v = SUP.achaVdr(nome); return t ? { ...t, rot } : { nome, un: v[1], porDose: 0, vd: v[2][Math.max(0, SUP.GRUPOS.findIndex(x => x[0] === r.grupoId))] != null ? 0 : null, rot, status: 'NE' }; }), ...r.totais.filter(t => !BASE_T.some(b => b[0] === t.nome)).map(t => ({ ...t, rot: `${t.nome} (${t.un})` }))];
  const WT0 = 2000, n = nt.length, wN = Math.floor((10466 - WT0 - 1000) / n), WT = [WT0, 1000, ...nt.map(() => wN)];
  const hdr = tr([tc('Componente', WT[0], { fill: ESCURO, b: 1, cor: 'FFFFFF', sz: 14 }), tc('QTD (mg)', WT[1], { fill: ESCURO, b: 1, cor: 'FFFFFF', sz: 14 }), ...nt.map((t, k) => tc(t.rot, WT[2 + k], { fill: ESCURO, b: 1, cor: 'FFFFFF', sz: 12 }))], { cab: 1, h: 500 });
  const LT = [hdr];
  for (const i of r.ingredientes) LT.push(tr([tc(i.nome, WT[0], { jc: 'left' }), tc(fmtN(i.massaDose), WT[1]), ...nt.map((t, k) => { const c = i.contrib.find(z => z.nome === t.nome); return tc(c ? fmtN(c.porDose, 4) : '-', WT[2 + k], { sz: 14 }); })], { h: 340 }));
  if (cap) LT.push(tr([tc('Cápsula (invólucro)', WT[0], { jc: 'left' }), tc(fmtN(cap * r.cpd), WT[1]), ...nt.map((t, k) => tc('-', WT[2 + k]))], { h: 340 }));
  LT.push(tr([tc('TOTAL', WT[0], { fill: VERDE, b: 1, jc: 'left' }), tc(fmtN(r.massaDose), WT[1], { fill: VERDE, b: 1 }), ...nt.map((t, k) => tc(fmtN(t.porDose, 4), WT[2 + k], { fill: VERDE, b: 1, sz: 14 }))], { h: 340 }));
  LT.push(tr([tc(`VD% (${r.grupo})`, WT[0], { fill: VERDE, b: 1, jc: 'left' }), tc('-', WT[1], { fill: VERDE }), ...nt.map((t, k) => tc(t.vd == null ? 'NA' : fmtN(t.vd, 1) + '%', WT[2 + k], { fill: VERDE, b: 1, sz: 14 }))], { h: 340 }));
  corpo += quebra + titulo('CÁLCULOS – TOTAL', bk++) + par(`Quantidades por dose (${r.cpd} ${r.cpd > 1 ? uns : un}); %VD pelos VDR do Anexo VIII da IN 75/2020 para ${r.grupo}.`, { jc: 'center', sz: 16 }) + tbl(WT, LT);
  const fora = r.totais.filter(t => ['ABAIXO', 'ACIMA', 'NA'].includes(t.status)), semLim = r.totais.filter(t => !t.limite).length;
  if (fora.length) corpo += par(`ATENÇÃO – fora dos limites da IN 28/2018: ${fora.map(t => `${t.nome} (${STATUS_TXT[t.status].toLowerCase()})`).join('; ')}. Detalhes na tabela de cada ingrediente.`, { b: 1, cor: 'C00000', sz: 16, antes: 100 });
  if (semLim) corpo += par(`${semLim} nutriente(s) sem limite na base da legislação do sistema: conferir na norma e cadastrar (Suplementos › Limites).`, { b: 1, cor: 'C00000', sz: 16, antes: 80 });
  // tabela nutricional
  const TN = tabelaNutri(r, d), BN = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH'].map(l => `<w:${l} w:val="single" w:sz="${l === 'insideH' ? 4 : 12}" w:space="0" w:color="000000"/>`).join('') + '</w:tblBorders>';
  const WN = [3900, 1600, 1000], rows = [tr([tc('INFORMAÇÃO NUTRICIONAL', 6500, { span: 3, b: 1, sz: 26, jc: 'left' })], { h: 440 }), tr([tc(`Porções por embalagem: ${TN.porcoes ?? '—'}`, 6500, { span: 3, jc: 'left', sz: 18 })]), tr([tc(`Porção: ${TN.porcaoTxt}`, 6500, { span: 3, jc: 'left', sz: 18, b: 1 })]), tr([tc('', WN[0]), tc(TN.gPorcao, WN[1], { b: 1, sz: 18 }), tc('%VD*', WN[2], { b: 1, sz: 18 })])];
  for (const l of TN.linhas) rows.push(tr([tc(`${'\u00a0\u00a0\u00a0'.repeat(l.nivel)}${l.nome}`, WN[0], { jc: 'left', sz: 18 }), tc(l.v, WN[1], { sz: 18 }), tc(l.vd == null ? '**' : l.vd, WN[2], { sz: 18 })], { h: 300 }));
  rows.push(tr([tc(TN.rodape, 6500, { span: 3, jc: 'left', sz: 14 })]));
  const tabN = tbl(WN, rows).replace(BORDAS, BN);
  const ingr = (d.ingredientesRotulo || r.ingredientes.slice().sort((a, b) => b.massaMg - a.massaMg).map(i => i.nome.toLowerCase())).join(', ');
  corpo += quebra + titulo(`TABELA NUTRICIONAL ${produto.toUpperCase()}${cap ? ' (COM CÁPSULA)' : ''}`, bk++) + tabN + sp(120)
    + par([['Ingredientes: ', { b: 1 }], [`${ingr}.${cap ? ` ` : ''}`, {}], ...(cap ? [['Composição da cápsula: ', { b: 1 }], [`${d.composicaoCapsula || 'gelatina, água e corante dióxido de titânio'}.`, {}]] : []), ...(d.semGluten ? [[' NÃO CONTÉM GLÚTEN.', { b: 1 }]] : [])], { sz: 17 });
  const ass = `<w:p><w:pPr><w:spacing w:before="200"/></w:pPr>${run('Alterações na formulação, nos fornecedores ou nos laudos exigem novo cálculo e nova verificação dos limites.', { i: 1, sz: 15 })}</w:p>`;
  x = x.slice(0, b0) + capa + corpo + ass + sect + x.slice(x.lastIndexOf('</w:body>'));
  ent[di] = { ...ent[di], dados: Buffer.from(x, 'utf8') };
  const hi = ent.findIndex(e => e.nome === 'word/header1.xml'); if (hi >= 0) ent[hi] = { ...ent[hi], dados: Buffer.from(ent[hi].dados.toString('utf8').replace('Cloreto de Magnésio', esc(produto)).replace('Data: 07/2026', 'Data: ' + (d.data || mesAno())).replace('PERFEITA ALQUIMÍA PRODUTOS NATURAIS LTDA', esc(String(d.empresa || 'PERFEITA ALQUIMÍA PRODUTOS NATURAIS LTDA').toUpperCase())), 'utf8') };
  return { buf: criarZip(ent), calculo: r };
}

// ---------------------------------------------------------------- relatório de adequação de rotulagem (pptx)
// Alegações de propriedade funcional por nutriente (IN 28/2018). Parte das frases do modelo da equipe; as demais entram pelo cadastro (Suplementos › Alegações).
const ALEGACOES_PADRAO_ANTIGO = { magnesio: ['O magnésio auxilia na formação de ossos e dentes.', 'O magnésio auxilia no metabolismo energético.', 'O magnésio auxilia no metabolismo de proteínas, carboidratos e gorduras.', 'O magnésio auxilia no equilíbrio dos eletrólitos.', 'O magnésio auxilia no funcionamento muscular.', 'O magnésio auxilia no funcionamento neuromuscular.', 'O magnésio auxilia no processo de divisão celular.', 'Fonte de magnésio.'] };
const MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
const DESIGNACAO = { capsula: 'SUPLEMENTO ALIMENTAR EM CÁPSULAS', comprimido: 'SUPLEMENTO ALIMENTAR EM COMPRIMIDOS', sache: 'SUPLEMENTO ALIMENTAR EM PÓ', scoop: 'SUPLEMENTO ALIMENTAR EM PÓ', liquido: 'SUPLEMENTO ALIMENTAR LÍQUIDO' };
const tamImg = b => { try { if (b[0] === 0x89) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; let p = 2; while (p < b.length) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7) }; p += 2 + b.readUInt16BE(p + 2); } } catch { /* sem cabeçalho legível */ } return { w: 4, h: 3 }; };
const textoDe = el => [...el.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]).join('');
// elementos de topo do spTree (sp, pic, cxnSp, grpSp) com aninhamento
function topo(x) {
  const ini = x.indexOf('<p:spTree>'), fim = x.lastIndexOf('</p:spTree>'), out = []; let p = x.indexOf('<p:grpSpPr', ini); p = x.indexOf('>', x.indexOf('</p:grpSpPr>', p) >= 0 ? x.indexOf('</p:grpSpPr>', p) : p) + 1;
  const g = x.indexOf('</p:grpSpPr>', ini); p = g + '</p:grpSpPr>'.length;
  while (p < fim) {
    const m = /^<(p:sp|p:pic|p:cxnSp|p:grpSp|p:graphicFrame)[ >]/.exec(x.slice(p, p + 30)); if (!m) { p++; continue; }
    const tag = m[1], op = `<${tag}`, cl = `</${tag}>`; let d = 0, i = p;
    for (;;) { const o = x.indexOf(op, i), c = x.indexOf(cl, i); if (o !== -1 && o < c && /[ >]/.test(x[o + op.length])) { d++; i = o + op.length; } else { d--; i = c + cl.length; if (d === 0) break; } }
    out.push({ tag, ini: p, fim: i, xml: x.slice(p, i) }); p = i;
  }
  return out;
}
const decodificaXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Tabela nutricional (IN 75/2020) como tabela nativa do PowerPoint + lista de ingredientes, no espaço do slide 12.
function tabelaPptx(TN, ingr, x, y, w, hMax) {
  const n = TN.linhas.length + 4, rh = Math.min(240000, Math.floor((hMax - 700000) / n)), fs = rh >= 230000 ? 1000 : 900, cols = [Math.round(w * 0.58), Math.round(w * 0.24)]; cols.push(w - cols[0] - cols[1]);
  const ln = t => `<a:${t} w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:${t}>`, bordas = ln('lnL') + ln('lnR') + ln('lnT') + ln('lnB');
  const cel = (t, o = {}) => `<a:tc${o.span ? ` gridSpan="${o.span}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${o.al || 'ctr'}"/><a:r><a:rPr lang="pt-BR" sz="${o.sz || fs}" b="${o.b ? 1 : 0}"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>${esc(t)}</a:t></a:r></a:p></a:txBody><a:tcPr marL="60000" marR="60000" marT="20000" marB="20000" anchor="ctr">${bordas}<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:tcPr></a:tc>`;
  const hm = '<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="pt-BR"/></a:p></a:txBody><a:tcPr/></a:tc>';
  const row = (cs, h = rh) => `<a:tr h="${h}">${cs.join('')}</a:tr>`, rows = [
    row([cel('INFORMAÇÃO NUTRICIONAL', { span: 3, b: 1, sz: 1300, al: 'l' }), hm, hm], rh + 60000), row([cel(`Porções por embalagem: ${TN.porcoes ?? '—'}`, { span: 3, al: 'l' }), hm, hm]), row([cel(`Porção: ${TN.porcaoTxt}`, { span: 3, al: 'l', b: 1 }), hm, hm]), row([cel(''), cel(TN.gPorcao, { b: 1 }), cel('%VD*', { b: 1 })]),
    ...TN.linhas.map(l => row([cel('\u00a0\u00a0\u00a0'.repeat(l.nivel) + l.nome, { al: 'l' }), cel(l.v), cel(l.vd == null ? '**' : l.vd)])), row([cel(TN.rodape, { span: 3, al: 'l', sz: 800 }), hm, hm])];
  const h = rows.length * rh + 60000 + 90000;
  const tab = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9001" name="Tabela nutricional"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${cols.map(c => `<a:gridCol w="${c}"/>`).join('')}</a:tblGrid>${rows.join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const ty = y + h + 80000, txt = `<p:sp><p:nvSpPr><p:cNvPr id="9002" name="Ingredientes"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${ty}"/><a:ext cx="${w}" cy="${Math.max(400000, y + hMax - ty)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="900" b="1"><a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>Ingredientes: </a:t></a:r><a:r><a:rPr lang="pt-BR" sz="900"><a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr><a:t>${esc(ingr)}</a:t></a:r></a:p></p:txBody></p:sp>`;
  return tab + txt;
}
// d: { produto, empresa, data:Date, rev, form, limites, alegacoes, producao, rotuloImg:Buffer, ignorar:[n], corante:boolean, origem:{...}, pesoLiquidoG }
function gerarAdequacao(d) {
  const ent = lerZip(modelo('adequacao-rotulagem.pptx')), mapa = new Map(ent.map((e, i) => [e.nome, i])), get = n => ent[mapa.get(n)].dados.toString('utf8'), put = (n, v) => { ent[mapa.get(n)] = { ...ent[mapa.get(n)], dados: Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8') }; };
  const produto = String(d.produto || 'Suplemento').trim().toUpperCase(), dt = d.data instanceof Date ? d.data : new Date(), empresa = String(d.empresa || 'PERFEITA ALQUIMIA').toUpperCase(), rev = String(d.rev ?? '00').padStart(2, '0');
  const calc = d.form && d.form.itens && d.form.itens.length ? calcular(d.form, d.limites) : null, forma = (d.form && d.form.forma) || 'capsula';
  const logo = new Set(); let usouImg = 0; const img = d.rotuloImg && d.rotuloImg.length ? d.rotuloImg : null, imgExt = img && img[0] === 0x89 ? 'png' : 'jpeg';
  const remover = new Set((d.ignorar || []).map(Number)); if (d.corante === false || d.corante == null) remover.add(6);
  const PR = d.producao || {};   // parâmetros do rótulo atual: só entram os slides que se aplicam ao produto
  if (!PR.rtNoRotulo) remover.add(15);   // slide do responsável técnico: só se o rótulo atual traz essa informação
  if (!PR.advGrupos) remover.add(10);    // slide da advertência de grupos: só se o rótulo atual traz essa advertência
  const pesoL = d.pesoLiquidoG != null ? d.pesoLiquidoG : num(PR.pesoLiquido) != null ? num(PR.pesoLiquido) : calc && num(d.producao && d.producao.capsPorFrasco) ? calc.massaCapsula * num(d.producao.capsPorFrasco) / 1000 : null;
  for (let n = 1; n <= 18; n++) {
    const nome = `ppt/slides/slide${n}.xml`; if (!mapa.has(nome)) continue; let x = get(nome);
    // cabeçalho/rodapé e títulos
    x = x.replace(/RÓTULO ALVO DA ADEQUAÇÃO – (?:CLORETO DE MAGNÉSIO|NOME DO PRODUTO|61 PRÓPOLIS 85% WAX GREEN)/g, `RÓTULO ALVO DA ADEQUAÇÃO – ${esc(produto)}`)
      .replace(/PERFEITA ALQUIMIA - DATA: JULHO\/2026(\t|\s)REV\.: 00/g, `${esc(empresa)} - DATA: ${MESES[dt.getMonth()]}/${dt.getFullYear()}$1REV.: ${rev}`)
      .replace(/Wax Green - DATA: 01\/2024 REV\.: 01/g, `${esc(empresa)} - DATA: ${MESES[dt.getMonth()]}/${dt.getFullYear()} REV.: ${rev}`)
      .replace(/<a:t>NOME DO PRODUTO<\/a:t>/g, `<a:t>${esc(produto)}</a:t>`);
    if (n === 2) x = x.replace('“SUPLEMENTO ALIMENTAR EM CÁPSULAS”', `“${esc(String(PR.designacao || '').trim().toUpperCase() || DESIGNACAO[forma] || DESIGNACAO.capsula)}”`);
    if (n === 3) {
      const caps = num(d.producao && d.producao.capsPorFrasco);
      if (pesoL != null) x = x.replace('Peso Líquido: 35,82g', `Peso Líquido: ${fmtN(pesoL, 2)}g`);
      x = x.replace('CONTÉM 60 CÁPSULAS', caps ? (forma === 'liquido' ? `CONTÉM ${fmtN(caps, 0)} ML` : `CONTÉM ${fmtN(caps, 0)} ${(calc ? calc.base.unidades : 'cápsulas').toUpperCase()}`) : 'CONTÉM __ CÁPSULAS');
    }
    if (n === 9) {   // instruções de conservação (RDC 727/2022) junto às demais informações obrigatórias
      const cons = String(PR.conservacao || '').trim() || 'Conservar em local seco e fresco, ao abrigo da luz e do calor. Após aberto, manter bem fechado.';
      const p = [...x.matchAll(/<a:p>(?:(?!<\/a:p>)[\s\S])*<\/a:p>/g)].find(m => /O grupo para o qual o produto/.test(m[0]));
      if (p) { const novo = p[0].replace(/<a:t>[^<]*<\/a:t>/, `<a:t>${esc('As instruções de conservação: “' + cons + '”')}</a:t>`); x = x.slice(0, p.index + p[0].length) + novo + x.slice(p.index + p[0].length); x = x.replace('<a:ext cx="5131500" cy="3240000"/>', '<a:ext cx="5131500" cy="3900000"/>').replace('<a:t>PORTANTO, </a:t>', '<a:t>PORTANTO, incluir as instruções de conservação e </a:t>'); }
    }
    if (n === 10) {   // diz qual advertência sai (texto igual ao do rótulo atual)
      const adv = String(PR.advTexto || '').trim() || 'Gestantes, nutrizes, idosos e crianças devem consultar o médico ou nutricionista antes de usar o produto.';
      x = x.replace('<a:t> A ADVERTÊNCIA </a:t>', `<a:t> A ADVERTÊNCIA: “${esc(adv)}”</a:t>`).replace('<a:ext cx="5131500" cy="1300500"/>', '<a:ext cx="5131500" cy="1900000"/>');
    }
    if (n === 7) {
      const A = Object.fromEntries(Object.entries(d.alegacoes || {}).map(([k, v]) => [chave(k), v])), frases = [], sem = [];
      for (const t of (calc ? calc.totais : [])) {
        const L = t.limite, v = t.porDia * (t.fator || 1), mesmo = [];
        if (t.status === 'ABAIXO' || t.status === 'NA') { sem.push(`${t.nome} (${t.status === 'NA' ? 'não autorizado para o grupo' : 'abaixo do limite mínimo'}: sem alegação)`); continue; }
        for (const c of N28.alegacoesDe(t.nome)) { if (c.tipo === 'min' && L && L.min != null && v >= L.min - 1e-9) mesmo.push(c.t); else if (c.tipo === 'dobro' && L && L.min != null && v >= 2 * L.min - 1e-9 && (L.max == null || v <= L.max + 1e-9)) mesmo.push(c.t); }
        if (A[chave(t.nome)]) mesmo.push(...A[chave(t.nome)]);
        if (mesmo.length) frases.push(...mesmo); else if (!['Valor energético', 'Sódio'].includes(t.nome)) sem.push(t.nome);
      }
      const ps = [...x.matchAll(/<a:p>(?:(?!<\/a:p>)[\s\S])*<\/a:p>/g)].filter(m => /^(O magnésio|Fonte de magnésio)/.test(textoDe(m[0]).trim()));
      if (ps.length) {
        const molde = ps[0][0], mk = t => molde.replace(/<a:t>[^<]*<\/a:t>/, `<a:t>${esc(t)}</a:t>`), lista = frases.length ? frases : ['Nenhuma alegação cadastrada na base para os nutrientes deste produto: conferir a IN 28/2018.'];
        const novo = lista.map(mk).join('') + (sem.length && frases.length ? mk(`Sem alegação cadastrada: ${sem.join(', ')} (conferir a IN 28/2018).`) : '');
        const a = ps[0].index, b = ps[ps.length - 1].index + ps[ps.length - 1][0].length; x = x.slice(0, a) + novo + x.slice(b);
      }
    }
    if (n === 14) { d.origem = d.origem || {}; const o = d.origem, rp = (a, b) => { if (b) x = x.replace(`<a:t>${a}</a:t>`, `<a:t>${esc(b)}</a:t>`); }; const f = (v, rot) => v || `[INFORMAR ${rot}]`; rp('PERFEITA ALQUIMIA PRODUTOS NATURAIS', String(o.nome ? o.nome : '[INFORMAR RAZÃO SOCIAL DO CLIENTE]').toUpperCase()); rp('LTDA', ' '); rp('CNPJ: 15.652.740/0001-80', 'CNPJ: ' + f(o.cnpj, 'CNPJ')); rp('Av. Senador Salgado Filho, 2111', f(o.endereco, 'ENDEREÇO')); rp('Santos Dumont, São Leopoldo- RS, Brasil', f(o.cidade, 'BAIRRO, CIDADE-UF')); rp('CEP: 93115-540', 'CEP: ' + f(o.cep, 'CEP')); }
    // imagens do rótulo atual: trocadas pela imagem enviada (ou por um aviso); marcações e setas do rótulo antigo saem
    const els = topo(x); let relsX = get(`ppt/slides/_rels/slide${n}.xml.rels`), mudou = false; const corta = [];
    const temImgRotulo = els.some(e => e.tag === 'p:pic' && (() => { const ext = /<a:ext cx="(\d+)" cy="(\d+)"/.exec(e.xml); return ext && ext[1] * ext[2] > 2.5 * 914400 * 914400; })());
    for (const e of els) {
      if (e.tag === 'p:cxnSp') { corta.push(e); continue; }
      if (e.tag === 'p:sp' && !/<p:ph /.test(e.xml) && !textoDe(e.xml).trim() && temImgRotulo) { corta.push(e); continue; }
      if (e.tag === 'p:pic') {
        const ext = /<a:ext cx="(\d+)" cy="(\d+)"/.exec(e.xml), off = /<a:off x="(-?\d+)" y="(-?\d+)"/.exec(e.xml); if (!ext || ext[1] * ext[2] <= 2.5 * 914400 * 914400) continue;
        if (n === 12 && calc && +off[1] > 5000000) { const ingr = (d.ingredientesRotulo || calc.ingredientes.slice().sort((a, b) => b.massaMg - a.massaMg).map(i => i.nome.toLowerCase())).join(', ') + '.' + (calc.capMg ? ` Composição da cápsula: ${(PR.composicaoCapsula || 'gelatina, água e corante dióxido de titânio')}.` : '') + (PR.semGluten ? ' NÃO CONTÉM GLÚTEN.' : ''); corta.push({ ...e, subst: tabelaPptx(tabelaNutri(calc, { producao: PR }), ingr, +off[1], 1450000, +ext[1], 4950000) }); continue; }
        const dados = img || modelo('rotulo-pendente.png'), ext2 = img ? imgExt : 'png', alvo = `ppt/media/rotulo_s${n}_${++usouImg}.${ext2}`, tm = tamImg(dados), cw = +ext[1], ch = +ext[2], f = Math.min(cw / tm.w, ch / tm.h), w = Math.round(tm.w * f), h = Math.round(tm.h * f), ox = +off[1] + Math.round((cw - w) / 2), oy = +off[2] + Math.round((ch - h) / 2);
        const rid = `rIdRot${usouImg}`; ent.push({ nome: alvo, dados }); mapa.set(alvo, ent.length - 1); relsX = relsX.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${alvo.split('/').pop()}"/></Relationships>`);
        const novo = e.xml.replace(/r:embed="[^"]*"/, `r:embed="${rid}"`).replace(/<a:srcRect[^>]*\/>/, '').replace(/<a:ln[ >][\s\S]*?<\/a:ln>|<a:ln[^>]*\/>/, '').replace(/<a:off x="-?\d+" y="-?\d+"\/>/, `<a:off x="${ox}" y="${oy}"/>`).replace(/<a:ext cx="\d+" cy="\d+"\/>/, `<a:ext cx="${w}" cy="${h}"/>`);
        corta.push({ ...e, subst: novo }); mudou = true;
      }
    }
    for (const e of corta.sort((a, b) => b.ini - a.ini)) x = x.slice(0, e.ini) + (e.subst || '') + x.slice(e.fim);
    if (mudou) put(`ppt/slides/_rels/slide${n}.xml.rels`, relsX);
    if (n === 12 && /Wax Green|NOME DO PRODUTO/.test('')) x = x;
    put(nome, x);
  }
  // [Content_Types]: extensões das imagens novas
  let ct = get('[Content_Types].xml'); for (const e of ['png', 'jpeg']) if (!new RegExp(`Extension="${e}"`, 'i').test(ct)) ct = ct.replace('<Override', `<Default Extension="${e}" ContentType="image/${e}"/><Override`);
  // slides retirados: some da lista, das relações e dos tipos de conteúdo
  if (remover.size) {
    let pres = get('ppt/presentation.xml'), prel = get('ppt/_rels/presentation.xml.rels'); const ids = [...pres.matchAll(/<p:sldId [^>]*r:id="([^"]+)"[^>]*\/>/g)];
    const alvoDe = rid => (new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"|<Relationship [^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(prel) || []).slice(1).find(Boolean);
    ids.forEach((m, k) => { if (!remover.has(k + 1)) return; const alvo = alvoDe(m[1]); if (!alvo) return; const sl = 'ppt/' + alvo.replace(/^\//, '').replace(/^ppt\//, ''); pres = pres.replace(m[0], ''); prel = prel.replace(new RegExp(`<Relationship [^>]*Id="${m[1]}"[^>]*/>`), ''); ct = ct.replace(new RegExp(`<Override [^>]*PartName="/${sl}"[^>]*/>`), '');
      const rn = sl.replace('slides/', 'slides/_rels/') + '.rels'; if (mapa.has(rn)) { const nt = /Target="\.\.\/notesSlides\/([^"]+)"/.exec(get(rn)); if (nt) { const nn = 'ppt/notesSlides/' + nt[1]; ct = ct.replace(new RegExp(`<Override [^>]*PartName="/${nn}"[^>]*/>`), ''); ent[mapa.get(nn)] = null; const nr = 'ppt/notesSlides/_rels/' + nt[1] + '.rels'; if (mapa.has(nr)) ent[mapa.get(nr)] = null; } ent[mapa.get(rn)] = null; } ent[mapa.get(sl)] = null; });
    put('ppt/presentation.xml', pres); put('ppt/_rels/presentation.xml.rels', prel);
  }
  put('[Content_Types].xml', ct);
  return criarZip(ent.filter(Boolean));
}
module.exports = { tabelaNutri, gerarOrdemProducao, gerarMemorial, gerarAdequacao, ALEGACOES_PADRAO: {}, celula, esc, num, fmtN, dataBR, mesAno, modelo, bad, calcular, lerComp, limiteDe, chave, MACROS };
