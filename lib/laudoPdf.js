'use strict';
// Leitura de laudos de matérias-primas em PDF: extrai o texto (pdftotext, se existir; senão leitor próprio sem dependências)
// e procura fabricante, lote, fabricação, validade, CAS e a composição por 100 g. O resultado é SUGESTÃO: a equipe confere.
const zlib = require('zlib'), cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const SUP = require('./suplementosCalc');
const sa = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const chave = s => sa(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------- extração de texto ----------------
function viaPdftotext(buf) {
  let tmp; try { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'laudo-')); const f = path.join(tmp, 'a.pdf'); fs.writeFileSync(f, buf);
    const r = cp.spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { timeout: 20000, maxBuffer: 20e6 }); return r.status === 0 ? r.stdout.toString('utf8') : null;
  } catch { return null; } finally { if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ok */ } }
}
function a85(b) { const t = b.toString('latin1').replace(/\s/g, '').replace(/^<~/, ''), fim = t.indexOf('~>'), x = fim >= 0 ? t.slice(0, fim) : t, out = []; let g = [];
  for (const ch of x) { if (ch === 'z' && !g.length) { out.push(0, 0, 0, 0); continue; } g.push(ch.charCodeAt(0) - 33); if (g.length === 5) { let v = 0; for (const d of g) v = v * 85 + d; out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); g = []; } }
  if (g.length > 1) { const n = g.length; while (g.length < 5) g.push(84); let v = 0; for (const d of g) v = v * 85 + d; const by = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...by.slice(0, n - 1)); }
  return Buffer.from(out); }
const ahex = b => Buffer.from(b.toString('latin1').replace(/[^0-9a-fA-F]/g, '').replace(/(..)/g, '$1 ').trim().split(' ').map(h => parseInt(h.padEnd(2, '0'), 16)));
function decodeStream(dict, raw) { const f = (/\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict) || [])[1] || ''; let b = raw; for (const nm of f.match(/\/\w+/g) || []) { if (!b) return null; if (nm === '/FlateDecode' || nm === '/Fl') b = infl(b); else if (nm === '/ASCII85Decode' || nm === '/A85') b = a85(b); else if (nm === '/ASCIIHexDecode' || nm === '/AHx') b = ahex(b); else return null; } return b; }
const infl = b => { try { return zlib.inflateSync(b); } catch { try { return zlib.inflateRawSync(b); } catch { return null; } } };
function objetos(buf) {
  const s = buf.toString('latin1'), obj = new Map(); const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(s))) { const ini = m.index + m[0].length, fim = s.indexOf('endobj', ini); if (fim < 0) break; const corpo = s.slice(ini, fim), si = corpo.indexOf('stream'); let dict = corpo, dados = null;
    if (si >= 0) { dict = corpo.slice(0, si); let a = ini + si + 6; if (s[a] === '\r') a++; if (s[a] === '\n') a++; const b = s.indexOf('endstream', a); let raw = buf.subarray(a, b < 0 ? fim : b); dados = decodeStream(dict, raw); }
    obj.set(+m[1], { dict, dados }); re.lastIndex = fim; }
  for (const [, o] of [...obj]) if (/\/Type\s*\/ObjStm/.test(o.dict) && o.dados) { const n = +(/\/N\s+(\d+)/.exec(o.dict) || [])[1], first = +(/\/First\s+(\d+)/.exec(o.dict) || [])[1], t = o.dados.toString('latin1'), nums = t.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) { const id = nums[2 * i], off = nums[2 * i + 1], fimI = i + 1 < n ? nums[2 * i + 3] : t.length - first; obj.set(id, { dict: t.slice(first + off, first + fimI), dados: null }); } }
  return obj;
}
const ref = (txt, chv) => { const m = new RegExp('/' + chv + '\\s+(\\d+)\\s+\\d+\\s+R').exec(txt); return m ? +m[1] : null; };
function lerCmap(dados) { const t = dados.toString('latin1'), mapa = new Map(), hex = h => { let r = ''; for (let i = 0; i < h.length; i += 4) r += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return r; };
  for (const b of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) mapa.set(parseInt(m[1], 16), hex(m[2]));
  for (const b of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) { const a = parseInt(m[1], 16), z = parseInt(m[2], 16);
    if (m[3]) { const base = hex(m[3]), c0 = base.charCodeAt(base.length - 1); for (let c = a; c <= z; c++) mapa.set(c, base.slice(0, -1) + String.fromCharCode(c0 + c - a)); } else { const l = [...(m[4] || '').matchAll(/<([0-9a-fA-F]+)>/g)]; for (let c = a; c <= z && c - a < l.length; c++) mapa.set(c, hex(l[c - a][1])); } }
  return mapa; }
function strPdf(s, i) { // devolve [bytes, próximo índice] de uma string literal ou hexadecimal que começa em s[i]
  const out = []; if (s[i] === '<') { const f = s.indexOf('>', i), h = s.slice(i + 1, f).replace(/\s/g, ''); for (let k = 0; k < h.length; k += 2) out.push(parseInt(h.substr(k, 2).padEnd(2, '0'), 16)); return [out, f + 1]; }
  let nivel = 1; i++; while (i < s.length && nivel) { const c = s[i]; if (c === '\\') { const n = s[++i]; if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i]; out.push(parseInt(o, 8) & 255); } else if (n === 'n') out.push(10); else if (n === 'r') out.push(13); else if (n === 't') out.push(9); else if (n === 'b') out.push(8); else if (n === 'f') out.push(12); else if (n === '\r' || n === '\n') { /* continuação */ } else out.push(n.charCodeAt(0) & 255); }
    else if (c === '(') { nivel++; out.push(40); } else if (c === ')') { nivel--; if (nivel) out.push(41); } else out.push(c.charCodeAt(0) & 255); i++; }
  return [out, i]; }
const W1252 = { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ' };
function decodifica(bytes, fonte) { let r = ''; if (fonte && fonte.cmap && fonte.cmap.size) { const dois = fonte.dois; for (let i = 0; i < bytes.length; i += dois ? 2 : 1) { const c = dois ? (bytes[i] << 8) | (bytes[i + 1] || 0) : bytes[i]; r += fonte.cmap.has(c) ? fonte.cmap.get(c) : (dois ? '' : String.fromCharCode(c)); } return r; }
  for (const b of bytes) r += W1252[b] || String.fromCharCode(b); return r; }
function textoStream(cont, fontes, globais) {
  const s = cont.toString('latin1'), itens = []; let fonte = null, x = 0, y = 0, lx = 0, ly = 0, lead = 12, cur = '', cx = 0, cy = 0;
  const solta = () => { if (cur) { itens.push({ x: cx, y: cy, t: cur }); cur = ''; } };
  const mostra = t => { if (!cur) { cx = x; cy = y; } cur += t; x += t.length * 5; };
  const pilha = []; const tok = /\s*(\[|\]|<<|>>|\/[^\s/\[\]<>()]*|\((?:\\.|[^\\()])*\)|<[0-9a-fA-F\s]*>|-?\d*\.?\d+|[A-Za-z'"*]+)/g; let m;
  while ((m = tok.exec(s))) { const t = m[1];
    if (t[0] === '(' || (t[0] === '<' && t !== '<<')) { const [bb] = strPdf(t, 0); pilha.push({ s: bb }); continue; }
    if (t === '[') { pilha.push('['); continue; } if (t === ']') { const it = []; while (pilha.length && pilha[pilha.length - 1] !== '[') it.unshift(pilha.pop()); pilha.pop(); pilha.push({ arr: it }); continue; }
    if (t[0] === '/') { pilha.push({ nome: t.slice(1) }); continue; } if (/^-?\d*\.?\d+$/.test(t)) { pilha.push({ n: parseFloat(t) }); continue; }
    const n = k => (pilha[pilha.length - k] || {}).n || 0;
    if (t === 'Tf') { const nm = pilha[pilha.length - 2]; fonte = nm && nm.nome ? (fontes[nm.nome] || globais[nm.nome] || null) : null; }
    else if (t === 'Tj') { const v = pilha[pilha.length - 1]; if (v && v.s) mostra(decodifica(v.s, fonte)); }
    else if (t === "'" || t === '"') { solta(); ly -= lead; lx = lx; x = lx; y = ly; const v = pilha[pilha.length - 1]; if (v && v.s) mostra(decodifica(v.s, fonte)); }
    else if (t === 'TJ') { const v = pilha[pilha.length - 1]; if (v && v.arr) for (const z of v.arr) { if (z.s) mostra(decodifica(z.s, fonte)); else if (z.n != null && z.n < -250 && cur && !/\s$/.test(cur)) mostra(' '); } }
    else if (t === 'Td' || t === 'TD') { solta(); if (t === 'TD') lead = -n(1); lx += n(2); ly += n(1); x = lx; y = ly; }
    else if (t === 'Tm') { solta(); lx = n(2); ly = n(1); x = lx; y = ly; }
    else if (t === 'TL') lead = n(1); else if (t === 'T*') { solta(); ly -= lead; x = lx; y = ly; }
    else if (t === 'BT') { solta(); lx = ly = x = y = 0; } else if (t === 'ET') solta();
    if (/^[A-Za-z'"*]+$/.test(t)) pilha.length = 0; }
  solta(); return itens; }
function juntaLinhas(itens) { const g = []; for (const it of itens) { const l = g.find(z => Math.abs(z.y - it.y) <= 2.5); if (l) l.p.push(it); else g.push({ y: it.y, p: [it] }); }
  g.sort((a, b) => b.y - a.y); return g.map(l => { l.p.sort((a, b) => a.x - b.x); let r = ''; for (const it of l.p) r += (r && !/\s$/.test(r) && !/^\s/.test(it.t) ? '   ' : '') + it.t; return r.replace(/\s+$/, ''); }).filter(x => x.trim()).join('\n'); }
function viaProprio(buf) {
  const obj = objetos(buf), fontes = new Map(), globais = {};
  const fonteDe = id => { if (fontes.has(id)) return fontes.get(id); const o = obj.get(id); let f = null; if (o) { const tu = ref(o.dict, 'ToUnicode'); const cm = tu && obj.get(tu) && obj.get(tu).dados ? lerCmap(obj.get(tu).dados) : null; const dois = /Identity-H|Identity-V/.test(o.dict) || /\/Subtype\s*\/Type0/.test(o.dict); f = { cmap: cm, dois: !!dois && !!cm }; } fontes.set(id, f); return f; };
  const mapaFontes = txt => { const r = {}; const d = /\/Font\s*(<<([\s\S]*?)>>|(\d+)\s+\d+\s+R)/.exec(txt || ''); if (!d) return r; let corpo = d[2]; if (d[3]) { const o = obj.get(+d[3]); corpo = o ? o.dict : ''; } for (const m of (corpo || '').matchAll(/\/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g)) { const f = fonteDe(+m[2]); if (f) r[m[1]] = f; } return r; };
  for (const [, o] of obj) Object.assign(globais, mapaFontes(o.dict));
  const paginas = [...obj.entries()].filter(([, o]) => /\/Type\s*\/Page\b(?!s)/.test(o.dict)).sort((a, b) => a[0] - b[0]), partes = [];
  const recursos = (o, prof = 0) => { const rr = /\/Resources\s*(<<[\s\S]*?>>\s*(?=\/|>>)|(\d+)\s+\d+\s+R)/.exec(o.dict); if (rr && rr[2]) { const z = obj.get(+rr[2]); return z ? z.dict : ''; } if (rr) return rr[1]; return o.dict; };
  for (const [, pg] of paginas) { const fs_ = mapaFontes(recursos(pg)), cs = []; const c = /\/Contents\s*(\[([^\]]*)\]|(\d+)\s+\d+\s+R)/.exec(pg.dict); if (c) { const ids = c[3] ? [+c[3]] : [...c[2].matchAll(/(\d+)\s+\d+\s+R/g)].map(x => +x[1]); for (const id of ids) { const z = obj.get(id); if (z && z.dados) cs.push(z.dados); } }
    partes.push(juntaLinhas(textoStream(Buffer.concat(cs.flatMap(x => [x, Buffer.from('\n')])), fs_, globais))); }
  return partes.join('\n\n');
}
function textoDoPdf(buf) {
  if (!buf || buf.length < 20 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw Object.assign(new Error('O arquivo não é um PDF.'), { status: 400 });
  const a = viaPdftotext(buf); if (a && a.replace(/\s/g, '').length > 30) return a;
  let b = ''; try { b = viaProprio(buf); } catch { b = ''; } return b;
}

// ---------------- interpretação ----------------
const MES = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
const p2 = n => String(n).padStart(2, '0'), ultimoDia = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
function dataIso(t, fim) { t = String(t || '').trim(); let m;
  if ((m = /(\d{1,2})\s+de\s+([A-Za-zçÇ]+)\s+de\s+(\d{4})/i.exec(t)) && MES[sa(m[2]).slice(0, 3)]) return `${m[3]}-${p2(MES[sa(m[2]).slice(0, 3)])}-${p2(m[1])}`;
  if ((m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) return `${m[1]}-${p2(m[2])}-${p2(m[3])}`;
  if ((m = /(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})/.exec(t))) { const a = +m[3]; let d = +m[1], mo = +m[2]; if (mo > 12 && d <= 12) [d, mo] = [mo, d]; return mo >= 1 && mo <= 12 ? `${a}-${p2(mo)}-${p2(d)}` : ''; }
  if ((m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})\b/.exec(t))) return `20${m[3]}-${p2(m[2])}-${p2(m[1])}`;
  if ((m = /(\d{1,2})[ -]?([A-Za-zçÇ]{3})[a-z]*\.?[ ,\-]*(\d{4})/.exec(t)) && MES[sa(m[2])]) return `${m[3]}-${p2(MES[sa(m[2])])}-${p2(m[1])}`;
  if ((m = /\b([A-Za-zçÇ]{3})[a-z]*\.?[ -/,]*(\d{4})/.exec(t)) && MES[sa(m[1])]) { const mo = MES[sa(m[1])]; return `${m[2]}-${p2(mo)}-${fim ? p2(ultimoDia(+m[2], mo)) : '01'}`; }
  if ((m = /\b(\d{1,2})[/-](\d{4})\b/.exec(t)) && +m[1] <= 12) return `${m[2]}-${p2(m[1])}-${fim ? p2(ultimoDia(+m[2], +m[1])) : '01'}`;
  return ''; }
const DATA = String.raw`(\d{1,2}\s+de\s+[A-Za-zç]+\s+de\s+\d{4}|\d{1,4}[-/. ]\d{1,2}[-/. ]\d{2,4}|\d{1,2}[-/]\d{4}|\d{1,2}[ -]?[A-Za-zç]{3,9}\.?[ ,\-]*\d{4}|[A-Za-zç]{3,9}\.?[ -/,]*\d{4})`;
const COMP_ALIAS = [[/^(valor energetico|energia|energy|calorias?|calories|caloric value)/, 'kcal'], [/^(carboidratos?( totais)?|carbohydrates?|total carbohydrates?)/, 'Carboidratos'], [/^(proteinas?( totais)?|protein|crude protein)/, 'Proteínas'], [/^(gorduras? totais|lipidios?( totais)?|total fat|fat|gordura)$/, 'Gorduras totais'], [/^(gorduras? saturadas?|saturated fat)/, 'Gorduras saturadas'], [/^(gorduras? trans|trans fat)/, 'Gorduras trans'], [/^(fibras?( alimentares?)?|dietary fiber|fiber|fibre)/, 'Fibras alimentares'], [/^(sodio|sodium)/, 'Sódio'], [/^(acucares? adicionados?|added sugars?)/, 'Açúcares adicionados']];
const UN_G = { g: 1, mg: 1e-3, 'µg': 1e-6, ug: 1e-6, mcg: 1e-6, kg: 1e3 };
function nomeComp(rotulo) { const c = chave(rotulo).replace(/\b(por|per) 100 ?g\b.*$/, '').trim(); if (!c || c.length < 3) return null; for (const [re, n] of COMP_ALIAS) if (re.test(c)) return n; if (/(umidade|moisture|cinzas|ash|agua|water|ph|densidade|bulk|granulometria|mesh|metais|chumbo|arsenio|mercurio|cadmio|contagem|bolores|leveduras|coliformes|salmonella|aerobios)/.test(c)) return null; const v = SUP.achaVdr(rotulo); return v && c.split(' ').length <= 4 ? v[0] : null; }
const fmtN = v => String(Math.round(v * 1000) / 1000).replace('.', ',');
const numBR = t => { const s = String(t).replace(/\s/g, ''); if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.')); if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, '')); return parseFloat(s.replace(',', '.')); };
function interpretar(texto) {
  const T = String(texto || '').replace(/\r/g, ''), linhas = T.split('\n'), avisos = [], r = { fabricante: '', lote: '', fab: '', val: '', cas: '', comp: '', compItens: {} };
  const apos = (re, pega) => { for (let i = 0; i < linhas.length; i++) { const m = re.exec(linhas[i]); if (m) { const v = pega(m, i); if (v) return v; } } return ''; };
  r.cas = apos(/\bCAS(?:\s*(?:n[ºo°.]*|number|no\.?|#))?\s*[:\-]?\s*(\d{2,7}-\d{2}-\d)\b/i, m => m[1]);
  r.lote = apos(/\b(?:lote|batch|lot)(?:\s*(?:n[ºo°.]*|number|no\.?|#))?\s*[:\-.]?\s*([A-Za-z0-9][A-Za-z0-9\-\/._]{2,})/i, (m, i) => { const v = m[1].replace(/[.,;]+$/, ''); if (/\d/.test(v)) return v; const prox = (linhas[i + 1] || '').trim().split(/\s+/)[0]; return /\d/.test(prox) && /^[A-Za-z0-9][A-Za-z0-9\-\/._]{2,}$/.test(prox) ? prox : ''; });
  r.fab = apos(new RegExp(String.raw`(?:data\s+de\s+)?(?:fabrica[cç][aã]o|manufactur\w*\s*date|mfg\.?\s*date|date\s+of\s+manufactur\w*|produ[cç][aã]o|production\s*date|mfd)\b\s*[:\-]?\s*${DATA}`, 'i'), m => dataIso(m[1], false));
  r.val = apos(new RegExp(String.raw`(?:data\s+de\s+)?(?:validade|vencimento|expir\w*(?:\s*date)?|best\s*before|use\s*by|exp\.?\s*date|retest\s*date|shelf\s*life\s*until)\b\s*[:\-]?\s*${DATA}`, 'i'), m => dataIso(m[1], true));
  r.fabricante = apos(/\b(?:fabricante|manufacturer|manufactured\s+by|fabricado\s+por|produced\s+by|supplier)\b\s*[:\-]\s*(.{3,80})/i, m => m[1].replace(/\s{2,}.*$/, '').replace(/[.;,]+$/, '').trim());
  if (!r.fabricante) { const l = linhas.map(x => x.trim()).find(x => /\b(ltda|s\.?a\.?|inc\.?|gmbh|co\.?,? ltd|ltd|corp|llc|b\.v\.)\b/i.test(x) && x.length < 90); if (l) r.fabricante = l.replace(/\s{2,}.*$/, ''); }
  // composição por 100 g
  for (const l of linhas) { const m = /^\s*([A-Za-zÀ-ú][A-Za-zÀ-ú ()\/.-]{2,50}?)[\s.:_-]{1,}(?:<\s*)?(\d[\d.,]*)\s*(kcal|kj|mg|µg|ug|mcg|g|kg)?\b/i.exec(l); if (!m) continue; const nome = nomeComp(m[1]); if (!nome) continue; let v = numBR(m[2]), un = (m[3] || '').toLowerCase(); if (!un && /^\s*%/.test(l.slice(m.index + m[0].length)) && nome !== 'kcal') un = 'g'; if (!isFinite(v)) continue;
    if (nome === 'kcal') { if (un === 'kj') { if (r.compItens.kcal) continue; v = v / 4.184; } else if (un && un !== 'kcal') continue; r.compItens.kcal = { v: Math.round(v * 10) / 10, un: 'kcal' }; continue; }
    const vdr = SUP.achaVdr(nome), alvo = vdr ? vdr[1] : (nome === 'Sódio' ? 'mg' : 'g'); let q = v; if (un && un !== alvo) { const de = UN_G[un], para = UN_G[alvo]; if (!de || !para) continue; q = v * de / para; } else if (!un && alvo !== 'g') q = v;
    if (!r.compItens[nome]) r.compItens[nome] = { v: q, un: alvo }; }
  const ordem = ['kcal', 'Carboidratos', 'Açúcares adicionados', 'Proteínas', 'Gorduras totais', 'Gorduras saturadas', 'Gorduras trans', 'Fibras alimentares', 'Sódio'], ks = Object.keys(r.compItens).sort((a, b) => (ordem.indexOf(a) < 0 ? 99 : ordem.indexOf(a)) - (ordem.indexOf(b) < 0 ? 99 : ordem.indexOf(b)));
  r.comp = ks.map(k => `${k}=${fmtN(r.compItens[k].v)}${r.compItens[k].un === 'kcal' ? '' : ' ' + r.compItens[k].un}`).join('\n');
  if (/por\s+por[cç][aã]o|per\s+serving/i.test(T) && ks.length) avisos.push('O laudo cita valores por porção: confira se a composição está por 100 g.');
  for (const [k, rot] of [['lote', 'lote'], ['fab', 'fabricação'], ['val', 'validade']]) if (!r[k]) avisos.push(`Não encontrei ${rot} no laudo.`);
  if (!ks.length) avisos.push('Não encontrei a composição (macronutrientes/minerais) no laudo.');
  return r.avisos = avisos, r;
}
// qual matéria-prima da formulação é este laudo? (nome no texto ou no nome do arquivo)
function casar(texto, arquivo, itens) {
  const topo = chave(String(texto).slice(0, 4000) + ' ' + String(arquivo || '')), pontos = [];
  for (const it of itens) { const nome = chave(it.materiaPrima || it.ativo); if (!nome) continue; const ws = nome.split(' ').filter(w => w.length > 2 && !['de', 'da', 'do', 'dos', 'das', 'com'].includes(w)); if (!ws.length) continue; const acha = ws.filter(w => topo.includes(w.slice(0, Math.max(4, w.length - 2)))).length; pontos.push({ it, p: acha / ws.length + (topo.includes(nome) ? 0.5 : 0) }); }
  pontos.sort((a, b) => b.p - a.p); const [a, b] = pontos; return a && a.p >= 0.99 && (!b || a.p > b.p + 0.2) ? a.it : null;
}
module.exports = { textoDoPdf, interpretar, casar, dataIso, viaProprio };
