'use strict';
// Troca o logotipo do modelo (ordem de produção .xlsx e relatório de cálculo .docx) pelo logotipo do cliente,
// mantendo a proporção da imagem dentro da área reservada no modelo. Sem dependências.
const { lerZip, criarZip } = require('./zip');
const tamanho = b => { try { if (b[0] === 0x89) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; let p = 2; while (p < b.length) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7) }; p += 2 + b.readUInt16BE(p + 2); } } catch { /* sem tamanho */ } return null; };
const extDe = b => (b[0] === 0x89 ? 'png' : b[0] === 0xff ? 'jpg' : null);
const encaixa = (caixaW, caixaH, img) => { const t = tamanho(img); if (!t || !t.w || !t.h) return { cx: caixaW, cy: caixaH }; const k = Math.min(caixaW / t.w, caixaH / t.h); return { cx: Math.round(t.w * k), cy: Math.round(t.h * k) }; };
function addTipo(ent, ext) { const i = ent.findIndex(e => e.nome === '[Content_Types].xml'); if (i < 0) return; let x = ent[i].dados.toString('utf8'); if (!new RegExp(`Extension="${ext}"`, 'i').test(x)) { x = x.replace(/<Types[^>]*>/, m => m + `<Default Extension="${ext}" ContentType="image/${ext === 'jpg' ? 'jpeg' : 'png'}"/>`); ent[i].dados = Buffer.from(x); } }
const get = (ent, nome) => ent.findIndex(e => e.nome === nome);
// substitui a primeira imagem (w:drawing / xdr:pic) da parte `parte`, ligando-a a um arquivo novo
function trocaPrimeira(ent, parte, relsParte, midia, logo, tag, caixaDe) {
  const i = get(ent, parte), r = get(ent, relsParte); if (i < 0 || r < 0) return false;
  let x = ent[i].dados.toString('utf8'); const re = tag === 'w' ? /<w:drawing>[\s\S]*?<\/w:drawing>/ : /<xdr:pic>[\s\S]*?<\/xdr:pic>/, m = re.exec(x); if (!m) return false;
  let d = m[0]; const emb = /r:embed="([^"]+)"/.exec(d); if (!emb) return false; const novoId = 'rIdLogoCli';
  d = d.replace(emb[0], `r:embed="${novoId}"`); const cx0 = tag === 'w' ? /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(d) : null; let caixa;
  if (tag === 'w') { if (!cx0) return false; caixa = [+cx0[1], +cx0[2]]; const n = encaixa(caixa[0], caixa[1], logo); d = d.replace(/(<wp:extent cx=")\d+(" cy=")\d+/, `$1${n.cx}$2${n.cy}`).replace(/(<a:ext cx=")\d+(" cy=")\d+/, `$1${n.cx}$2${n.cy}`); }
  x = x.slice(0, m.index) + d + x.slice(m.index + m[0].length);
  if (tag === 'x') { const caixaX = /<xdr:ext cx="(\d+)" cy="(\d+)"\/>/.exec(x); if (caixaX) { const n = encaixa(+caixaX[1], +caixaX[2], logo); x = x.replace(caixaX[0], `<xdr:ext cx="${n.cx}" cy="${n.cy}"/>`); } }
  ent[i].dados = Buffer.from(x); let rels = ent[r].dados.toString('utf8'); rels = rels.replace(new RegExp(`<Relationship [^>]*Id="${novoId}"[^>]*/>`), '').replace('</Relationships>', `<Relationship Id="${novoId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${midia.rel}"/></Relationships>`); ent[r].dados = Buffer.from(rels);
  if (get(ent, midia.zip) < 0) ent.push({ nome: midia.zip, dados: logo }); return true;
}
function trocaLogo(buf, tipo, logo) {
  if (!logo || !logo.length) return buf; const ext = extDe(logo); if (!ext) return buf; const ent = lerZip(buf);
  if (tipo === 'docx') { const nome = `logo_cliente.${ext}`; const a = trocaPrimeira(ent, 'word/document.xml', 'word/_rels/document.xml.rels', { rel: 'media/' + nome, zip: 'word/media/' + nome }, logo, 'w'); const b = trocaPrimeira(ent, 'word/header1.xml', 'word/_rels/header1.xml.rels', { rel: 'media/' + nome, zip: 'word/media/' + nome }, logo, 'w'); if (!a && !b) return buf; }
  else if (tipo === 'xlsx') { const nome = `logo_cliente.${ext}`; if (!trocaPrimeira(ent, 'xl/drawings/drawing1.xml', 'xl/drawings/_rels/drawing1.xml.rels', { rel: '../media/' + nome, zip: 'xl/media/' + nome }, logo, 'x')) return buf; }
  else return buf;
  addTipo(ent, ext); return criarZip(ent);
}
module.exports = { trocaLogo, tamanho };
