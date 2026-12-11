'use strict';
// Ficha técnica comercial (.docx editável) montada pelo app a partir dos dados do produto, sem precisar do Forms do cliente.
// Estrutura do modelo "Ficha técnica comercial" da Nutrimix: cabeçalho com logo/edição, 13 seções, tabela de alergênicos.
const fs = require('fs'), path = require('path');
const { criarZip } = require('./zip');
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const bad = m => Object.assign(new Error(m), { status: 400 });

const ALERGENICOS = ['Trigo', 'Cevada', 'Centeio', 'Triticale', 'Aveia', 'Crustáceos', 'Ovos', 'Peixes', 'Amendoim', 'Soja', 'Leites de todas as espécies de animais mamíferos', 'Amêndoa (Prunus dulcis, sin.: Prunus amygdalus, Amygdalus communis L.)', 'Avelãs (Corylus spp.)', 'Castanha-de-caju (Anacardium occidentale)', 'Castanha-do-brasil ou castanha-do-pará (Bertholletia excelsa)', 'Macadâmias (Macadamia spp.)', 'Nozes (Juglans spp.)', 'Pecãs (Carya spp.)', 'Pistaches (Pistacia spp.)', 'Pinoli (Pinus spp.)', 'Castanhas (Castanea spp.)', 'Látex natural'];
const UNIDADES = ['g', 'kg', 'mg', 'ton', 'oz', 'lb', 'mL', 'L', 'un', 'cápsulas', 'sachês'];
const SLOTS = [['logo', 'Logo do cliente (cabeçalho)'], ['produto', 'Foto do produto'], ['palete', 'Imagem do empilhamento / palete'], ['embPrimaria', 'Foto da embalagem primária'], ['embSecundaria', 'Foto da embalagem secundária'], ['tabelaNutri', 'Tabela nutricional (imagem)'], ['laudo', 'Laudo microbiológico (imagem)']];
// textos padrão do modelo (a equipe edita no formulário)
const PADRAO = {
  armazenamento: 'local arejado, limpo, organizado, seco, sem exposição ao sol, distante do chão, parede, teto, produtos químicos e outros que possam causar a contaminação do alimento. Quando transportado, o veículo deve obedecer aos mesmos critérios.',
  empilhamento: 'colunar, máximo de 4 caixas de modo a não danificar as embalagens secundárias e/ou primárias.',
  fabricanteEmbalagem: 'Fabricante das embalagens em conformidade com as exigências da ANVISA, que estabelecem os critérios para embalagens que entrarão em contato com alimentos.',
  validade: 'O produto possui validade de {{meses}} meses a contar da data de fabricação, se mantido em condições de armazenamento adequadas.',
  analiseAlergenicos: 'A informação de alergênicos foi feita com base nos alergênicos presentes na matéria prima e considerando a contaminação cruzada na própria produção através do PCAL para controle dos alergênicos. Para maior confiabilidade, deve ser feita análise AOAC Intl., OMA – 22a edição, Método 991.19. para quantificação de glúten e análise MTFQ-008 para quantificação de lactose.',
  micro: 'O produto atende aos requisitos microbiológicos estabelecidos na RDC 724/2022 e IN 161/2022.',
  registro: 'Produto isento de registro na ANVISA conforme RDC 27/2010 e RDC 240 de 2018.',
  controle: 'As revisões acontecem a cada dois anos ou em menor período conforme a necessidade.'
};

// IN 75/2020, Anexo XVI: alimentos cuja rotulagem nutricional frontal é vedada (itens 1 a 6: desde que sem ingredientes que agreguem açúcares adicionados, gorduras saturadas ou sódio significativos, Anexo IV)
const VEDADAS = ['Frutas, hortaliças, leguminosas, tubérculos, cereais, nozes, castanhas, sementes e cogumelos', 'Farinhas', 'Carnes e pescados embalados, refrigerados ou congelados', 'Ovos', 'Leites fermentados', 'Queijos', 'Leites de todas as espécies de animais mamíferos', 'Leite em pó', 'Azeite de oliva e outros óleos vegetais, prensados a frio ou refinados', 'Sal destinado ao consumo humano', 'Fórmulas infantis', 'Fórmulas para nutrição enteral', 'Alimentos para controle de peso', 'Suplementos alimentares', 'Bebidas alcoólicas', 'Produtos destinados exclusivamente ao processamento industrial', 'Produtos destinados exclusivamente aos serviços de alimentação', 'Aditivos alimentares e coadjuvantes de tecnologia', 'Fórmulas dietoterápicas para erros inatos do metabolismo'];
const ORDEM_FRONTAL = ['acucAdic', 'gordSat', 'sodio'];
const ptData = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };
const tipoImg = buf => (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 ? 'png' : buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 ? 'jpeg' : null);
function dimensoes(buf, t) {   // largura/altura em pixels, para manter a proporção
  try {
    if (t === 'png') return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    let p = 2; while (p < buf.length) { if (buf[p] !== 0xff) { p++; continue; } const m = buf[p + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7) }; p += 2 + buf.readUInt16BE(p + 2); }
  } catch { /* imagem fora do padrão */ }
  return { w: 4, h: 3 };
}

function gerar(d, imagens = {}, anexos = [], resp = {}) {
  if (!String(d.produto || '').trim()) throw bad('Informe o nome do produto.');
  const midia = [], rel = {};   // rel[slot] = { id, nome }
  let n = 0;
  for (const [slot] of SLOTS) {
    const im = imagens[slot]; if (!im || !im.length) continue; const t = tipoImg(im); if (!t) throw bad(`A imagem “${slot}” precisa ser PNG ou JPG.`);
    n++; const nome = `image${n}.${t === 'jpeg' ? 'jpg' : 'png'}`; midia.push({ nome: `word/media/${nome}`, dados: im }); rel[slot] = { id: `rIdI${n}`, nome, t, ...dimensoes(im, t), n };
  }
  // anexos das análises (micro, físico-química, matéria estranha): imagem entra no Word; PDF fica citado (não dá para embutir)
  const imgPor = {}, pdfPor = {};
  anexos.forEach((x, i) => { const t = tipoImg(x.buf); if (t) { n++; const slot = 'x' + i, nome = `image${n}.${t === 'jpeg' ? 'jpg' : 'png'}`; midia.push({ nome: `word/media/${nome}`, dados: x.buf }); rel[slot] = { id: `rIdI${n}`, nome, t, ...dimensoes(x.buf, t), n }; (imgPor[x.sec] ||= []).push(slot); } else (pdfPor[x.sec] ||= []).push(x.nome); });
  // ---------- lupa da rotulagem frontal (IN 75/2020): ícone gerado aqui + tabela editável ----------
  const NUT_FRONTAL = { acucAdic: 'AÇÚCAR ADICIONADO', gordSat: 'GORDURA SATURADA', sodio: 'SÓDIO' };
  const nutFrontal = String(d.frontalNutrientes || '').split(',').map(x => x.trim()).filter(k => NUT_FRONTAL[k]);
  const layoutFrontal = ['vertical', 'quadrada', 'horizontal'].includes(d.frontalLayout) && nutFrontal.length ? d.frontalLayout : '';
  const vedada = Number(d.frontalVedada) >= 1 && Number(d.frontalVedada) <= VEDADAS.length ? Number(d.frontalVedada) : 0;
  const layoutLupa = vedada ? '' : layoutFrontal, nutLupa = ORDEM_FRONTAL.filter(k => nutFrontal.includes(k));
  const arqLupa = layoutLupa ? path.join(__dirname, '..', 'modelos', 'lupa', `${layoutLupa}-${nutLupa.join('+')}.png`) : '';
  if (arqLupa && fs.existsSync(arqLupa)) { const dadosL = fs.readFileSync(arqLupa); n++; const nome = `image${n}.png`; midia.push({ nome: `word/media/${nome}`, dados: dadosL }); rel.lupaImg = { id: `rIdI${n}`, nome, t: 'png', ...dimensoes(dadosL, 'png'), n }; }
  else if (layoutLupa) { n++; const nome = `image${n}.png`; midia.push({ nome: `word/media/${nome}`, dados: lupaPng() }); rel.lupa = { id: `rIdI${n}`, nome, t: 'png', w: 96, h: 96, n }; }
  // assinaturas dos responsáveis técnicos (revisão e aprovação): uma imagem por pessoa
  const usados = new Set([...(Array.isArray(d.versoes) ? d.versoes.map(v => v.revisorId) : []), ...(Array.isArray(d.aprovadores) ? d.aprovadores : [])].filter(Boolean));
  for (const id of usados) { const r = resp[id]; if (!r || !r.buf) continue; const t = tipoImg(r.buf); if (!t) continue; n++; const nome = `image${n}.${t === 'jpeg' ? 'jpg' : 'png'}`; midia.push({ nome: `word/media/${nome}`, dados: r.buf }); rel['r_' + id] = { id: `rIdI${n}`, nome, t, ...dimensoes(r.buf, t), n }; }
  const EMU = 9525, AZ = '1B4B82', AZC = 'EAF1F8', CZ = '5B6573', LN = 'D5DCE6', ZEBRA = 'F6F8FB';
  const imagem = (slot, maxW, maxH, centro, mar) => {
    const r = rel[slot]; if (!r) return ''; let w = Math.min(maxW, r.w), h = w * r.h / r.w; if (h > maxH) { h = maxH; w = h * r.w / r.h; }
    const cx = Math.round(w * EMU), cy = Math.round(h * EMU);
    return `<w:p><w:pPr><w:spacing w:before="${mar ?? 80}" w:after="${mar ?? 80}"/>${centro ? '<w:jc w:val="center"/>' : ''}</w:pPr>${imgRun(r, cx, cy)}</w:p>`;
  };
  const imgRun = (r, cx, cy) => `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${r.n}" name="Imagem ${r.n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${r.n}" name="${esc(r.nome)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${r.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  // texto e parágrafos (ordem dos elementos segue o esquema do Word)
  const run = (t, o = {}) => `<w:r><w:rPr>${o.f ? `<w:rFonts w:ascii="${o.f}" w:hAnsi="${o.f}" w:cs="${o.f}"/>` : ''}${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.caps ? '<w:caps/>' : ''}${o.c ? `<w:color w:val="${o.c}"/>` : ''}${o.sp ? `<w:spacing w:val="${o.sp}"/>` : ''}${o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const par = (runs, o = {}) => `<w:p><w:pPr>${o.keep ? '<w:keepNext/>' : ''}${o.bb ? `<w:pBdr><w:bottom w:val="single" w:sz="${o.bb[1]}" w:space="3" w:color="${o.bb[0]}"/></w:pBdr>` : ''}<w:spacing w:before="${o.antes ?? 40}" w:after="${o.depois ?? 60}" w:line="${o.linha ?? 276}" w:lineRule="auto"/>${o.ind ? `<w:ind w:left="${o.ind}"/>` : ''}${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}</w:pPr>${runs}</w:p>`;
  const texto = (t, o) => String(t || '').split(/\n/).filter(l => l.trim()).map(l => par(run(l), o)).join('');
  const sec = (num, titulo) => par(run(String(num).padStart(2, '0') + '  ', { b: 1, c: '8FA9C8', sz: 24 }) + run(titulo, { b: 1, c: AZ, caps: 1, sp: 8, sz: 22 }), { antes: 340, depois: 140, keep: 1, bb: [AZ, 8] });
  const sub = t => par(run(t, { b: 1, c: AZ, caps: 1, sp: 6, sz: 18 }), { antes: 120, depois: 40, keep: 1 });
  const lista = t => String(t || '').trim() ? `<w:p><w:pPr><w:spacing w:before="30" w:after="30"/><w:ind w:left="300" w:hanging="220"/></w:pPr>${run('•  ', { b: 1, c: AZ })}${run(t)}</w:p>` : '';
  const borda = (c, sz = 4, v = true) => `<w:tblBorders><w:top w:val="single" w:sz="${sz}" w:color="${c}"/><w:left w:val="${v ? 'single' : 'nil'}" w:sz="${sz}" w:color="${c}"/><w:bottom w:val="single" w:sz="${sz}" w:color="${c}"/><w:right w:val="${v ? 'single' : 'nil'}" w:sz="${sz}" w:color="${c}"/><w:insideH w:val="single" w:sz="${sz}" w:color="${c}"/><w:insideV w:val="${v ? 'single' : 'nil'}" w:sz="${sz}" w:color="${c}"/></w:tblBorders>`;
  const semBorda = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
  const mar = (t, l, b, r) => `<w:tcMar><w:top w:w="${t}" w:type="dxa"/><w:left w:w="${l}" w:type="dxa"/><w:bottom w:w="${b}" w:type="dxa"/><w:right w:w="${r}" w:type="dxa"/></w:tcMar>`;
  const tc = (cont, w, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ''}${o.bd ? `<w:tcBorders>${o.bd}</w:tcBorders>` : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}${o.mar || mar(60, 110, 60, 110)}<w:vAlign w:val="${o.va || 'center'}"/></w:tcPr>${cont || par('', { antes: 0, depois: 0 })}</w:tc>`;
  const tbl = (rows, grid, o = {}) => `<w:tbl><w:tblPr><w:tblW w:w="${grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}${o.bd || semBorda}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;
  const tr = (cells, o = {}) => `<w:tr>${o.cab ? '<w:trPr><w:tblHeader/></w:trPr>' : `<w:trPr><w:cantSplit/>${o.h ? `<w:trHeight w:val="${o.h}" w:hRule="atLeast"/>` : ''}</w:trPr>`}${cells.join('')}</w:tr>`;
  const respiro = (x = 60) => par('', { antes: 0, depois: x, linha: 120 });
  const kv = rows => { const l = rows.filter(([, v]) => String(v || '').trim()); return l.length ? tbl(l.map(([k, v]) => tr([tc(par(run(k, { b: 1, c: AZ, caps: 1, sp: 6, sz: 16 }), { antes: 0, depois: 0 }), 2500, { fill: AZC }), tc(String(v).split(/\n/).map(x => par(run(x), { antes: 0, depois: 0 })).join(''), 7200)])), [2500, 7200], { bd: borda(LN, 4, false) }) + respiro() : ''; };
  const callout = (conteudo, cor = AZ, fill = AZC) => tbl([tr([tc(conteudo, 9700, { fill, bd: `<w:left w:val="single" w:sz="36" w:color="${cor}"/>`, mar: mar(100, 200, 100, 160) })])], [9700]) + respiro();
  const alerg = d.alergenicos || {};
  const marca = (v, tipo) => (v !== tipo ? { t: tipo === 'nao' ? '–' : '', fill: undefined, c: 'B8C0CC' } : tipo === 'sim' ? { t: 'X', fill: 'FBE3E1', c: '9F1C12' } : tipo === 'pode' ? { t: 'X', fill: 'FFF0C2', c: '7A5200' } : { t: '✓', fill: 'E3F4E8', c: '1E6B3A' });
  const GA = [5700, 1000, 1000, 1700];
  const cabAl = ['ALERGÊNICO', 'SIM', 'NÃO', 'PODE CONTER'].map((t, i) => tc(par(run(t, { b: 1, c: 'FFFFFF', sz: 16, sp: 6 }), { jc: i ? 'center' : undefined, antes: 0, depois: 0 }), GA[i], { fill: AZ }));
  const linhasAl = ALERGENICOS.map((nome, i) => { const v = alerg[nome] || alerg[i] || 'nao', fz = i % 2 ? ZEBRA : undefined;
    return tr([tc(par(run(nome, { sz: 19 }), { antes: 0, depois: 0 }), GA[0], { fill: fz }), ...['sim', 'nao', 'pode'].map((tp, k) => { const m = marca(v, tp); return tc(par(run(m.t, { b: 1, c: m.c, sz: 20 }), { jc: 'center', antes: 0, depois: 0 }), GA[k + 1], { fill: m.fill || fz }); })]); });
  const tabAl = tbl([tr(cabAl, { cab: 1 }), ...linhasAl], GA, { bd: borda(LN, 4, false) }) + respiro();
  const validade = d.validadeMeses ? PADRAO.validade.replace('{{meses}}', d.validadeMeses) : '';
  // pesos/medidas: lista livre (rótulo + valor + unidade); aceita também os três campos antigos
  const pesos = (Array.isArray(d.pesos) && d.pesos.length ? d.pesos : [{ rotulo: 'Peso da unidade ou porção', valor: d.pesoUnidade }, { rotulo: 'Peso do pacote', valor: d.pesoPacote }, { rotulo: 'Peso da caixa', valor: d.pesoCaixa }])
    .map(x => ({ rotulo: String(x.rotulo || '').trim(), texto: String(x.valor || '').trim() ? [x.valor, x.un].filter(v => String(v || '').trim()).join(' ').trim() : '' })).filter(x => x.rotulo && x.texto);
  // declaração de alergênicos: texto livre (se preenchido) ou montada pelas escolhas de glúten/lactose e pela tabela de alergênicos
  const nomeCurto = nm => nm.replace(/\s*\(.*$/, '').replace(/^Leites.*/, 'leite').toUpperCase();
  const alergPor = v => ALERGENICOS.filter((nm, i) => (alerg[nm] || alerg[i]) === v).map(nomeCurto);
  const declaracao = String(d.declaracaoAlergenicos || '').trim() || [d.gluten === 'contem' ? 'CONTÉM GLÚTEN.' : d.gluten === 'nao' ? 'NÃO CONTÉM GLÚTEN.' : '', d.lactose === 'contem' ? 'CONTÉM LACTOSE.' : d.lactose === 'nao' ? 'NÃO CONTÉM LACTOSE.' : '',
    alergPor('sim').length ? `ALÉRGICOS: CONTÉM ${alergPor('sim').join(', ')}.` : '', alergPor('pode').length ? `ALÉRGICOS: PODE CONTER ${alergPor('pode').join(', ')}.` : ''].filter(Boolean).join(' ');
  const resultadoAnalise = [d.analiseGluten ? `Resultado da análise de glúten: ${d.analiseGluten}` : '', d.analiseLactose ? `Resultado da análise de lactose: ${d.analiseLactose}` : ''].filter(Boolean).join('\n');
  const blocoAnalise = k => (imgPor[k] || []).map(sl => imagem(sl, 470, 620, true)).join('') + ((pdfPor[k] || []).length ? callout(par(run('Laudo(s) em arquivo separado: ', { b: 1, c: AZ }) + run(pdfPor[k].join('; ')), { antes: 0, depois: 0 })) : '');
  // tabela de informação nutricional (RDC 429 + IN 75, Anexos II, III, IV, VI, XI e XII): título, porções, colunas "100 g | X g | %VD*", unidades no nome, nota de rodapé oficial
  const fnum = v => (v == null ? '—' : String(v).replace('.', ','));
  const tabelaNutri = () => {
    const r = d.nutri && d.nutri.resultado; if (!r || !(r.linhas || []).length) return '';
    const un = r.un100 === 'ml' ? 'ml' : 'g', en = r.energia || {}, kc100 = en.calculada100 != null ? en.calculada100 : en.informada100, kcP = en.calculadaPorcao, vdE = kcP != null ? Math.round(kcP / 2000 * 100) : null, F = 'Arial', PRETO = '000000';
    const W = [3300, 1300, 1300, 1000], bdN = `<w:tblBorders><w:top w:val="single" w:sz="8" w:color="${PRETO}"/><w:left w:val="single" w:sz="8" w:color="${PRETO}"/><w:bottom w:val="single" w:sz="8" w:color="${PRETO}"/><w:right w:val="single" w:sz="8" w:color="${PRETO}"/><w:insideH w:val="single" w:sz="4" w:color="${PRETO}"/><w:insideV w:val="single" w:sz="4" w:color="${PRETO}"/></w:tblBorders>`;
    const c = (t, i, o = {}) => tc(par(run(t, { f: F, b: o.b, sz: o.sz || 16, c: PRETO }), { jc: o.jc, antes: 0, depois: 0, linha: 240, ind: o.ind }), o.span ? W.reduce((a, b) => a + b, 0) : W[i], { span: o.span, mar: mar(15, 80, 15, 80), va: 'center' });
    const linhaN = (nome, a, b, vd, ind) => tr([c(nome, 0, { ind }), c(a, 1, { jc: 'center' }), c(b, 2, { jc: 'center' }), c(vd, 3, { jc: 'center' })], { h: 270 });
    const sub = [r.porcoesTexto ? par(run(r.porcoesTexto, { f: F, sz: 16, c: PRETO }), { antes: 0, depois: 0, linha: 240 }) : '', par(run(`Porção: ${r.porcao ? fnum(r.porcao) + ' ' + un : '—'}${r.medida ? ` (${r.medida})` : ''}`, { f: F, sz: 16, c: PRETO }), { antes: 0, depois: 0, linha: 240 })].join('');
    const linhas = [
      tr([tc(par(run('INFORMAÇÃO NUTRICIONAL', { f: F, b: 1, caps: 1, sz: 20, c: PRETO }), { jc: 'center', antes: 0, depois: 0, linha: 240 }), W.reduce((a, b) => a + b, 0), { span: 4, mar: mar(40, 80, 40, 80) })]),
      tr([tc(sub, W.reduce((a, b) => a + b, 0), { span: 4, mar: mar(20, 80, 20, 80) })]),
      tr([c('', 0), c(`100 ${un}`, 1, { b: 1, jc: 'center' }), c(r.porcao ? `${fnum(r.porcao)} ${un}` : '—', 2, { b: 1, jc: 'center' }), c('%VD*', 3, { b: 1, jc: 'center' })], { h: 270 }),
      linhaN('Valor energético (kcal)', fnum(kc100), kcP == null ? '' : fnum(kcP), vdE == null ? '' : String(vdE), 0),
      ...r.linhas.map(l => linhaN(`${l.nome} (${l.un})`, fnum(l.v100), l.vPorcao == null ? '' : fnum(l.vPorcao), l.vd == null ? '' : String(l.vd), (l.indent || 0) * 89)),
      tr([tc(par(run('*Percentual de valores diários fornecidos pela porção.', { f: F, sz: 12, c: PRETO }), { antes: 0, depois: 0, linha: 220 }), W.reduce((a, b) => a + b, 0), { span: 4, mar: mar(20, 80, 20, 80) })])
    ];
    return tbl(linhas, W, { jc: 'center', bd: bdN }) + respiro(100);
  };
  // lupa: "ALTO EM" + um bloco preto por nutriente, no formato escolhido (vertical, quadrada ou horizontal)
  const lupa = () => {
    if (rel.lupaImg) return respiro(80) + imagem('lupaImg', layoutLupa === 'vertical' ? 150 : layoutLupa === 'quadrada' ? 270 : 480, 300, true, 40) + respiro(80);
    if (!rel.lupa) return '';
    const F = 'Arial Narrow', b1 = '<w:left w:val="single" w:sz="14" w:color="FFFFFF"/><w:right w:val="single" w:sz="14" w:color="FFFFFF"/><w:top w:val="single" w:sz="14" w:color="FFFFFF"/><w:bottom w:val="single" w:sz="14" w:color="FFFFFF"/>';
    const alto = w => tc(`<w:p><w:pPr><w:keepNext/><w:spacing w:before="40" w:after="40"/><w:jc w:val="center"/></w:pPr>${imgRun(rel.lupa, 34 * EMU, 34 * EMU)}${run(' ALTO EM', { f: F, b: 1, sz: 28, c: '000000' })}</w:p>`, w, { fill: 'FFFFFF', mar: mar(60, 100, 60, 100) });
    const nut = (k, w, span) => tc(par(run(NUT_FRONTAL[k], { f: F, b: 1, sz: 26, c: 'FFFFFF' }), { jc: 'center', antes: 20, depois: 20, linha: 220, keep: 1 }), w, { fill: '000000', span, mar: mar(60, 80, 60, 80) });
    const bd = '<w:tblBorders><w:top w:val="single" w:sz="18" w:color="000000"/><w:left w:val="single" w:sz="18" w:color="000000"/><w:bottom w:val="single" w:sz="18" w:color="000000"/><w:right w:val="single" w:sz="18" w:color="000000"/><w:insideH w:val="single" w:sz="14" w:color="FFFFFF"/><w:insideV w:val="single" w:sz="14" w:color="FFFFFF"/></w:tblBorders>';
    let t;
    if (layoutFrontal === 'vertical') t = tbl([tr([alto(2300)]), ...nutFrontal.map(k => tr([nut(k, 2300)]))], [2300], { jc: 'center', bd });
    else if (layoutFrontal === 'horizontal') t = tbl([tr([alto(2200), ...nutFrontal.map(k => nut(k, 2100))])], [2200, ...nutFrontal.map(() => 2100)], { jc: 'center', bd });
    else { const [a, b2, c2] = nutFrontal; t = tbl([tr([alto(2200), nut(a, 2200)]), ...(nutFrontal.length === 2 ? [tr([nut(b2, 4400, 2)])] : nutFrontal.length === 3 ? [tr([nut(b2, 2200), nut(c2, 2200)])] : [])], [2200, 2200], { jc: 'center', bd }); }
    return respiro(80) + t + respiro(80);
  };
  const frontalTxt = (() => {
    const user = String(d.rotulagemFrontal || '').trim(); if (user) return user;
    if (vedada) return `A rotulagem nutricional frontal é vedada para este produto, conforme o item ${vedada} do Anexo XVI da IN 75/2020 (${VEDADAS[vedada - 1].toLowerCase()})${vedada <= 6 ? ', desde que não sejam adicionados ingredientes que agreguem açúcares adicionados ou valor nutricional significativo de gorduras saturadas ou de sódio ao produto (Anexo IV)' : ''}.`;
    if (layoutLupa) { const nm = nutLupa.map(k => NUT_FRONTAL[k].toLowerCase()); return `O produto ultrapassa os limites do Anexo XV da IN 75/2020 para ${nm.length > 1 ? nm.slice(0, -1).join(', ') + ' e ' + nm[nm.length - 1] : nm[0]}, portanto irá receber a rotulagem nutricional frontal (lupa).`; }
    const fr = d.nutri && d.nutri.resultado && d.nutri.resultado.frontal; if (fr && !fr.obrigatoria) return 'O produto não atinge os limites de açúcares adicionados, gorduras saturadas e sódio do Anexo XV da IN 75/2020; portanto, não é exigida a rotulagem nutricional frontal.';
    return '';
  })();
  // bloco de abertura (página 1): nome do produto em destaque, ao lado da foto
  const chips = [['Origem', d.origem], ['Código', d.codigo]].filter(([, v]) => String(v || '').trim()).map(([k, v]) => run(k + '  ', { c: CZ, caps: 1, sz: 15, sp: 10 }) + run(v + '        ', { b: 1, c: AZ, sz: 20 })).join('');
  const esquerda = par(run('Ficha técnica comercial', { b: 1, c: CZ, caps: 1, sp: 30, sz: 16 }), { antes: 0, depois: 40 }) + par(run(d.produto, { b: 1, c: AZ, sz: 48 }), { antes: 0, depois: 60, linha: 240 }) + (d.descricao ? par(run(d.descricao, { i: 1, c: CZ, sz: 22 }), { antes: 0, depois: 100 }) : '') + (chips ? par(chips, { antes: 60, depois: 0 }) : '');
  const hero = rel.produto
    ? tbl([tr([tc(esquerda, 5900, { fill: AZC, mar: mar(260, 300, 260, 200) }), tc(imagem('produto', 190, 170, true, 0), 3800, { fill: AZC, mar: mar(160, 100, 160, 200) })])], [5900, 3800]) + respiro(40)
    : tbl([tr([tc(esquerda, 9700, { fill: AZC, mar: mar(260, 300, 260, 300) })])], [9700]) + respiro(40);
  const sensorial = [['Cor', d.cor], ['Aparência', d.aparencia], ['Aroma', d.aroma], ['Consistência / textura', d.textura]];
  const embs = [['Embalagem primária', d.embPrimaria, 'embPrimaria', 150, 190], ['Embalagem secundária', d.embSecundaria, 'embSecundaria', 200, 170]];
  const temEmb = embs.some(([, t, sl]) => String(t || '').trim() || rel[sl]);
  const blocoEmb = temEmb ? tbl([tr(embs.map(([t, tx, sl, mw, mh]) => tc(sub(t) + lista(tx) + imagem(sl, mw, mh, true), 4850, { va: 'top', fill: ZEBRA, mar: mar(80, 160, 100, 160) })))], [4850, 4850], { bd: semBorda }) + respiro(60) : '';
  // ---------- controle de versão e aprovação (assinaturas dos responsáveis técnicos) ----------
  const assinatura = (id, mw, mh) => (rel['r_' + id] ? imagem('r_' + id, mw, mh, true, 20) : '');
  const dadosResp = id => { const r = resp[id]; return r ? par(run(r.nome, { b: 1, sz: 15 }), { jc: 'center', antes: 0, depois: 0, linha: 220 }) + par(run([r.cargo, r.crn ? 'CRN ' + r.crn : ''].filter(Boolean).join(' · '), { sz: 14, c: CZ }), { jc: 'center', antes: 0, depois: 0, linha: 220 }) : ''; };
  const tabelaVersoes = () => {
    const W = [1000, 1400, 2800, 1700, 2800], cab = ['Versão', 'Data', 'Alteração realizada', 'Elaboração', 'Revisão'].map((t, i) => tc(par(run(t, { b: 1, c: 'FFFFFF', sz: 16, caps: 1, sp: 6 }), { jc: 'center', antes: 0, depois: 0, keep: 1 }), W[i], { fill: AZ }));
    const lista = (Array.isArray(d.versoes) && d.versoes.length ? d.versoes : [{ versao: d.edicao || '01', data: d.elaboracao, alteracao: 'Emissão inicial', elaboracao: 'Nutri Mix', revisorId: '' }]).slice(0, 12);
    while (lista.length < 3) lista.push({});
    const linhas = lista.map((v, ri) => { const cel = (t, i, o = {}) => tc(par(run(t || '', { sz: 18, b: o.b }), { jc: 'center', antes: 0, depois: 0, keep: 1 }), W[i], { fill: ri % 2 ? ZEBRA : undefined, mar: mar(90, 80, 90, 80) });
      return tr([cel(v.versao, 0, { b: 1 }), cel(/^\d{4}-\d{2}-\d{2}/.test(v.data || '') ? ptData(v.data) : v.data, 1), cel(v.alteracao, 2), cel(v.elaboracao, 3), tc(v.revisorId && resp[v.revisorId] ? assinatura(v.revisorId, 110, 40) + dadosResp(v.revisorId) : '', W[4], { fill: ri % 2 ? ZEBRA : undefined, mar: mar(60, 60, 60, 60) })]); });
    return tbl([tr(cab, { cab: 1 }), ...linhas], W, { bd: borda(LN, 4, true) }) + respiro(80);
  };
  const aprovacao = () => {
    const ap = (Array.isArray(d.aprovadores) ? d.aprovadores : []).filter(id => resp[id]).slice(0, 2); if (!ap.length) return '';
    const W = ap.length === 1 ? [9700] : [4850, 4850], bloco = id => tc(assinatura(id, 170, 70) + par('', { antes: 0, depois: 0, linha: 120, bb: ['1F2937', 6] }) + dadosResp(id), W[0], { va: 'bottom', mar: mar(80, 400, 80, 400) });
    return sec(19, 'Aprovação') + tbl([tr(ap.map(bloco))], W) + respiro();
  };
  const corpo = [
    hero,
    sec(1, 'Identificação do produto'), kv([['Produto', d.produto], ['Descrição', d.descricao], ['Origem', d.origem], ['Código', d.codigo]]),
    sec(2, 'Armazenamento e distribuição'), kv([...pesos.map(x => [x.rotulo.replace(/^Peso\b/i, 'Peso'), x.texto]), ['Armazenamento', d.armazenamento || PADRAO.armazenamento], ['Empilhamento', d.empilhamento || PADRAO.empilhamento], ['Conservação', d.conservacao]]), imagem('palete', 170, 140, true),
    sec(3, 'Método de utilização'), texto(d.metodoUtilizacao),
    sec(4, 'Características sensoriais'), kv(sensorial),
    sec(5, 'Material e capacidade das embalagens'), blocoEmb, texto(d.fabricanteEmbalagem === undefined ? PADRAO.fabricanteEmbalagem : d.fabricanteEmbalagem, { antes: 80 }),
    sec(6, 'Informação nutricional, ingredientes e declaração de alergênicos'), (d.nutri && d.nutri.resultado ? tabelaNutri() : imagem('tabelaNutri', 280, 380, true)),
    d.ingredientes ? callout(par(run('Ingredientes: ', { b: 1, c: AZ }) + run(d.ingredientes), { antes: 0, depois: 0 })) : '', declaracao ? callout(par(run(declaracao.toUpperCase(), { b: 1, c: '1F2937', sz: 20 }), { antes: 0, depois: 0 }), 'B42318', 'FDF1F0') : '',
    sec(7, 'Informação de alergênicos'), tabAl,
    sec(8, 'Rotulagem nutricional frontal'), texto(frontalTxt, rel.lupaImg || rel.lupa ? { keep: 1 } : undefined), lupa(),
    sec(9, 'Informação de rotulagem relativa a OGM'), texto(d.ogm),
    sec(10, 'Validade'), texto(validade),
    sec(11, 'Processo de fabricação'), texto(d.processo),
    sec(12, 'Análise de alergênicos, glúten e lactose'), texto(d.analiseAlergenicos === undefined ? PADRAO.analiseAlergenicos : d.analiseAlergenicos), texto(resultadoAnalise, { antes: 80 }),
    sec(13, 'Análise microbiológica'), texto(d.micro === undefined ? PADRAO.micro : d.micro), imagem('laudo', 470, 620, true), blocoAnalise('micro'),
    (d.fisicoquimica || imgPor.fq || pdfPor.fq) ? sec(14, 'Análise físico-química') + texto(d.fisicoquimica) + blocoAnalise('fq') : '',
    (d.materiaEstranha || imgPor.mat || pdfPor.mat) ? sec(15, 'Análise de matérias estranhas (macro e microscópica)') + texto(d.materiaEstranha) + blocoAnalise('mat') : '',
    sec(16, 'Registro nos órgãos competentes'), texto(d.registro === undefined ? PADRAO.registro : d.registro),
    (d.contatoEmail || d.contatoSite || d.contatoTelefone) ? sec(17, 'Contato e redes sociais') + kv([['E-mail', d.contatoEmail], ['Site', d.contatoSite], ['Telefone', d.contatoTelefone]]) : '',
    sec(18, 'Controle de versão'), texto(d.controle === undefined ? PADRAO.controle : d.controle, { antes: 20, keep: 1 }), tabelaVersoes(), aprovacao()
  ].join('');

  const fld = (instr, sz) => `<w:r><w:rPr><w:color w:val="${CZ}"/><w:sz w:val="${sz}"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="${CZ}"/><w:sz w:val="${sz}"/></w:rPr><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:rPr><w:color w:val="${CZ}"/><w:sz w:val="${sz}"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:color w:val="${CZ}"/><w:sz w:val="${sz}"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:color w:val="${CZ}"/><w:sz w:val="${sz}"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const logoCel = rel.logo ? imagem('logo', 95, 48, false, 0) : par(run(d.cliente || '', { b: 1, c: AZ, sz: 20 }), { antes: 0, depois: 0 });
  const meta = par(run(`Edição ${d.edicao || '01'}`, { b: 1, c: AZ, sz: 17 }), { jc: 'right', antes: 0, depois: 0 }) + par(run(`Elaboração ${ptData(d.elaboracao) || ptData(new Date().toISOString())}`, { c: CZ, sz: 15 }), { jc: 'right', antes: 0, depois: 0 });
  const header = `<w:hdr ${NS}>${tbl([tr([tc(logoCel, 2100, { va: 'center', mar: mar(40, 0, 80, 60) }), tc(par(run('Ficha técnica comercial', { b: 1, c: AZ, caps: 1, sp: 16, sz: 18 }), { antes: 0, depois: 0, jc: 'center' }) + par(run(d.produto, { c: CZ, sz: 16 }), { antes: 0, depois: 0, jc: 'center' }), 5300, { mar: mar(40, 60, 80, 60) }), tc(meta, 2300, { mar: mar(40, 60, 80, 0) })])], [2100, 5300, 2300], { bd: `<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="12" w:color="${AZ}"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>` })}${par('', { antes: 0, depois: 0, linha: 120 })}</w:hdr>`;
  const footer = `<w:ftr ${NS}>${tbl([tr([tc(par(run(d.cliente || '', { b: 1, c: CZ, sz: 15 }), { antes: 0, depois: 0 }) + par(run(d.endereco || '', { c: CZ, sz: 14 }), { antes: 0, depois: 0 }), 6900, { mar: mar(80, 0, 20, 60) }), tc(`<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="right"/></w:pPr>${run('Página ', { c: CZ, sz: 15 })}${fld('PAGE', 15)}${run(' de ', { c: CZ, sz: 15 })}${fld('NUMPAGES', 15)}</w:p>`, 2800, { mar: mar(80, 60, 20, 0) })]), tr([tc(par(run('Elaborado por Nutrimix Assessoria e Consultoria Nutricional', { c: '8A94A3', sz: 13, caps: 1, sp: 6 }), { antes: 0, depois: 0 }), 9700, { span: 2, mar: mar(0, 0, 0, 0) })])], [6900, 2800], { bd: `<w:tblBorders><w:top w:val="single" w:sz="6" w:color="${LN}"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>` })}</w:ftr>`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${corpo}<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1750" w:right="1100" w:bottom="1250" w:left="1100" w:header="500" w:footer="450"/></w:sectPr></w:body></w:document>`;
  const relsMidia = Object.values(rel).map(r => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${r.nome}"/>`).join('');
  const relsDoc = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${relsMidia}</Relationships>`;
  const relsHeader = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsMidia}</Relationships>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:color w:val="1F2937"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const tipos = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const raiz = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const b = x => Buffer.from(x, 'utf8');
  return criarZip([{ nome: '[Content_Types].xml', dados: b(tipos) }, { nome: '_rels/.rels', dados: b(raiz) }, { nome: 'word/document.xml', dados: b(doc) }, { nome: 'word/_rels/document.xml.rels', dados: b(relsDoc) }, { nome: 'word/header1.xml', dados: b(header) }, { nome: 'word/_rels/header1.xml.rels', dados: b(relsHeader) }, { nome: 'word/footer1.xml', dados: b(footer) }, { nome: 'word/styles.xml', dados: b(styles) }, ...midia]);
}

// ícone da lupa (círculo + cabo) desenhado em PNG com suavização, sem dependências
function lupaPng(T = 96) {
  const zlib = require('zlib'), px = Buffer.alloc(T * T * 4), cx = T * 0.42, cy = T * 0.42, R = T * 0.27, e = T * 0.075, x1 = T * 0.62, y1 = T * 0.62, x2 = T * 0.9, y2 = T * 0.9, eh = T * 0.1;
  const dSeg = (x, y) => { const vx = x2 - x1, vy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy))); return Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy)); };
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const a1 = Math.max(0, Math.min(1, e / 2 + 0.7 - Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - R))), a2 = Math.max(0, Math.min(1, eh / 2 + 0.7 - dSeg(x + 0.5, y + 0.5))), a = Math.max(a1, a2), o = (y * T + x) * 4;
    px[o] = 0; px[o + 1] = 0; px[o + 2] = 0; px[o + 3] = Math.round(a * 255);
  }
  const raw = Buffer.alloc((T * 4 + 1) * T); for (let y = 0; y < T; y++) { raw[y * (T * 4 + 1)] = 0; px.copy(raw, y * (T * 4 + 1) + 1, y * T * 4, (y + 1) * T * 4); }
  const tab = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = buf => { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = tab[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (tipo, dados) => { const l = Buffer.alloc(4); l.writeUInt32BE(dados.length); const td = Buffer.concat([Buffer.from(tipo), dados]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(T, 0); ihdr.writeUInt32BE(T, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
module.exports = { gerar, ALERGENICOS, SLOTS, PADRAO, UNIDADES, VEDADAS, ORDEM_FRONTAL };
