'use strict';
// Ficha técnica comercial (.docx editável) montada pelo app a partir dos dados do produto, sem precisar do Forms do cliente.
// Estrutura do modelo "Ficha técnica comercial" da Nutrimix: cabeçalho com logo/edição, 13 seções, tabela de alergênicos.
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
  rotulagemFrontal: 'Por se tratar de produto in natura, a rotulagem nutricional frontal é vedada conforme a IN 75/2020.',
  validade: 'O produto possui validade de {{meses}} meses a contar da data de fabricação, se mantido em condições de armazenamento adequadas.',
  analiseAlergenicos: 'A informação de alergênicos foi feita com base nos alergênicos presentes na matéria prima e considerando a contaminação cruzada na própria produção através do PCAL para controle dos alergênicos. Para maior confiabilidade, deve ser feita análise AOAC Intl., OMA – 22a edição, Método 991.19. para quantificação de glúten e análise MTFQ-008 para quantificação de lactose.',
  micro: 'O produto atende aos requisitos microbiológicos estabelecidos na RDC 724/2022 e IN 161/2022.'
};

const ptData = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };
const tipoImg = buf => (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 ? 'png' : buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 ? 'jpeg' : null);
function dimensoes(buf, t) {   // largura/altura em pixels, para manter a proporção
  try {
    if (t === 'png') return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    let p = 2; while (p < buf.length) { if (buf[p] !== 0xff) { p++; continue; } const m = buf[p + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7) }; p += 2 + buf.readUInt16BE(p + 2); }
  } catch { /* imagem fora do padrão */ }
  return { w: 4, h: 3 };
}

function gerar(d, imagens = {}, anexos = []) {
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
  const EMU = 9525;
  const imagem = (slot, maxW, maxH, centro) => {
    const r = rel[slot]; if (!r) return ''; let w = Math.min(maxW, r.w), h = w * r.h / r.w; if (h > maxH) { h = maxH; w = h * r.w / r.h; }
    const cx = Math.round(w * EMU), cy = Math.round(h * EMU);
    return `<w:p><w:pPr><w:spacing w:before="80" w:after="80"/>${centro ? '<w:jc w:val="center"/>' : ''}</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${r.n}" name="Imagem ${r.n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${r.n}" name="${esc(r.nome)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${r.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  };
  const run = (t, o = {}) => `<w:r><w:rPr>${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.sz ? `<w:sz w:val="${o.sz}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const par = (runs, o = {}) => `<w:p><w:pPr><w:spacing w:before="${o.antes ?? 60}" w:after="${o.depois ?? 60}" w:line="300" w:lineRule="auto"/>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}${o.keep ? '<w:keepNext/>' : ''}</w:pPr>${runs}</w:p>`;
  const texto = (t, o) => String(t || '').split(/\n/).map(l => par(run(l), { jc: 'both', ...o })).join('');
  const rot = (rotulo, v) => (String(v || '').trim() ? par(run(rotulo + ': ', { b: true }) + run(v), { jc: 'both' }) : '');
  const sec = (num, titulo) => par(run(`${num}.  ${titulo}`, { b: true }), { antes: 240, depois: 100, keep: true });
  const sub = t => par(run(t, { b: true }), { antes: 160, keep: true });
  const lista = t => String(t || '').trim() ? `<w:p><w:pPr><w:spacing w:before="40" w:after="40"/><w:ind w:left="360" w:hanging="260"/><w:jc w:val="both"/></w:pPr>${run('●  ' + t)}</w:p>` : '';
  const sim = v => (v === 'sim' ? 'X' : ''), nao = v => (v === 'nao' ? 'X' : ''), pode = v => (v === 'pode' ? 'X' : '');
  const cel = (t, w, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${par(run(t, { b: o.b }), { jc: o.jc, antes: 20, depois: 20 })}</w:tc>`;
  const borda = '<w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders>';
  const alerg = d.alergenicos || {}, linhasAl = ALERGENICOS.map((nome, i) => { const v = alerg[nome] || alerg[i] || 'nao'; return `<w:tr>${cel(nome, 6200)}${cel(sim(v), 800, { jc: 'center' })}${cel(nao(v), 800, { jc: 'center' })}${cel(pode(v), 1400, { jc: 'center' })}</w:tr>`; }).join('');
  const tabAl = `<w:tbl><w:tblPr><w:tblW w:w="9200" w:type="dxa"/>${borda}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="6200"/><w:gridCol w:w="800"/><w:gridCol w:w="800"/><w:gridCol w:w="1400"/></w:tblGrid><w:tr>${cel('ALERGÊNICOS', 6200, { b: 1 })}${cel('SIM', 800, { b: 1, jc: 'center' })}${cel('NÃO', 800, { b: 1, jc: 'center' })}${cel('PODE CONTER', 1400, { b: 1, jc: 'center' })}</w:tr>${linhasAl}</w:tbl>`;
  const validade = d.validadeMeses ? PADRAO.validade.replace('{{meses}}', d.validadeMeses) : '';
  // pesos/medidas: lista livre (rótulo + valor + unidade); aceita também os três campos antigos
  const pesos = (Array.isArray(d.pesos) && d.pesos.length ? d.pesos : [{ rotulo: 'Peso da unidade', valor: d.pesoUnidade }, { rotulo: 'Peso do pacote', valor: d.pesoPacote }, { rotulo: 'Peso da caixa', valor: d.pesoCaixa }])
    .map(x => ({ rotulo: String(x.rotulo || '').trim(), texto: String(x.valor || '').trim() ? [x.valor, x.un].filter(v => String(v || '').trim()).join(' ').trim() : '' })).filter(x => x.rotulo && x.texto);
  // declaração de alergênicos: texto livre (se preenchido) ou montada pelas escolhas de glúten/lactose e pela tabela de alergênicos
  const nomeCurto = n => n.replace(/\s*\(.*$/, '').replace(/^Leites.*/, 'leite').toUpperCase();
  const alergPor = v => ALERGENICOS.filter((n, i) => (alerg[n] || alerg[i]) === v).map(nomeCurto);
  const declaracao = String(d.declaracaoAlergenicos || '').trim() || [d.gluten === 'contem' ? 'CONTÉM GLÚTEN.' : d.gluten === 'nao' ? 'NÃO CONTÉM GLÚTEN.' : '', d.lactose === 'contem' ? 'CONTÉM LACTOSE.' : d.lactose === 'nao' ? 'NÃO CONTÉM LACTOSE.' : '',
    alergPor('sim').length ? `ALÉRGICOS: CONTÉM ${alergPor('sim').join(', ')}.` : '', alergPor('pode').length ? `ALÉRGICOS: PODE CONTER ${alergPor('pode').join(', ')}.` : ''].filter(Boolean).join(' ');
  const resultadoAnalise = [d.analiseGluten ? `Resultado da análise de glúten: ${d.analiseGluten}` : '', d.analiseLactose ? `Resultado da análise de lactose: ${d.analiseLactose}` : ''].filter(Boolean).join('\n');
  const orig = d.origem ? `Origem: ${d.origem}` : '', cod = d.codigo ? `Código: ${d.codigo}` : '';

  const blocoAnalise = k => (imgPor[k] || []).map(sl => imagem(sl, 480, 640, true)).join('') + ((pdfPor[k] || []).length ? par(run('Laudo(s) em arquivo separado: ' + pdfPor[k].join('; '), { i: 1 }), { jc: 'both' }) : '');
  // tabela de informação nutricional calculada pela calculadora do app (RDC 429 + IN 75): por 100 g/ml, por porção e %VD
  const fnum = v => (v == null ? '—' : String(v).replace('.', ','));
  const tabelaNutri = () => {
    const r = d.nutri && d.nutri.resultado; if (!r || !(r.linhas || []).length) return '';
    const un = r.un100 === 'ml' ? 'ml' : 'g', en = r.energia || {}, kc100 = en.calculada100 != null ? en.calculada100 : en.informada100, kcP = en.calculadaPorcao, vdE = kcP != null ? Math.round(kcP / 2000 * 100) : null;
    const rows = [['Valor energético', `${fnum(kc100)} kcal`, kcP == null ? '' : `${fnum(kcP)} kcal`, vdE == null ? '' : `${vdE}%`]].concat(r.linhas.map(l => [(l.indent ? '   '.repeat(l.indent) : '') + l.nome, `${fnum(l.v100)} ${l.un}`, l.vPorcao == null ? '' : `${fnum(l.vPorcao)} ${l.un}`, l.vd == null ? '' : `${l.vd}%`]));
    const W = [3900, 1700, 1700, 1100], c = (t, i, o = {}) => cel(t, W[i], { b: o.b, jc: i ? 'center' : undefined });
    const cab = `<w:tr>${c('Informação Nutricional', 0, { b: 1 })}${c(`Por 100 ${un}`, 1, { b: 1 })}${c(r.porcao ? `Por porção de ${fnum(r.porcao)} ${un}` : 'Por porção', 2, { b: 1 })}${c('%VD*', 3, { b: 1 })}</w:tr>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="8400" w:type="dxa"/>${borda}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${W.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${cab}${rows.map(x => `<w:tr>${x.map((t, i) => c(t, i)).join('')}</w:tr>`).join('')}</w:tbl>`
      + par(run('*% Valores Diários de referência com base em uma dieta de 2.000 kcal ou 8.400 kJ. Seus valores diários podem ser maiores ou menores dependendo de suas necessidades energéticas.', { sz: 16 }), { jc: 'both' });
  };
  const corpo = [
    sec(1, 'IDENTIFICAÇÃO DO PRODUTO'), imagem('produto', 200, 150),
    d.descricao ? par(run(d.descricao), { jc: 'both' }) : '', orig ? par(run(orig)) : '', cod ? par(run(cod)) : '',
    sec(2, 'ARMAZENAMENTO E DISTRIBUIÇÃO'), ...pesos.map(x => rot(x.rotulo, x.texto)),
    rot('Armazenamento', d.armazenamento || PADRAO.armazenamento), rot('Empilhamento', d.empilhamento || PADRAO.empilhamento), imagem('palete', 160, 130), rot('Conservação', d.conservacao),
    sec(3, 'MÉTODO DE UTILIZAÇÃO'), texto(d.metodoUtilizacao),
    sec(4, 'CARACTERÍSTICAS SENSORIAIS'), ...[['COR', d.cor], ['APARÊNCIA', d.aparencia], ['AROMA', d.aroma], ['CONSISTÊNCIA/TEXTURA', d.textura]].map(([a, b]) => (String(b || '').trim() ? par(run(`${a}: ${b}`)) : '')),
    sec(5, 'MATERIAL E CAPACIDADE DAS EMBALAGENS'), sub('EMBALAGEM PRIMÁRIA'), lista(d.embPrimaria), imagem('embPrimaria', 160, 200, true), sub('EMBALAGEM SECUNDÁRIA'), lista(d.embSecundaria), imagem('embSecundaria', 220, 180, true), texto(d.fabricanteEmbalagem === undefined ? PADRAO.fabricanteEmbalagem : d.fabricanteEmbalagem, { antes: 160 }),
    sec(6, 'INFORMAÇÃO NUTRICIONAL, INGREDIENTES E DECLARAÇÃO DE ALERGÊNICOS'), (d.nutri && d.nutri.resultado ? tabelaNutri() : imagem('tabelaNutri', 260, 360, true)),
    d.ingredientes ? par(run('Ingredientes: ', { b: true }) + run(d.ingredientes), { jc: 'both' }) : '', declaracao ? par(run(declaracao.toUpperCase(), { b: true }), { jc: 'both' }) : '',
    sec(7, 'INFORMAÇÃO DE ALERGÊNICOS'), tabAl,
    sec(8, 'ROTULAGEM NUTRICIONAL FRONTAL'), texto(d.rotulagemFrontal === undefined ? PADRAO.rotulagemFrontal : d.rotulagemFrontal),
    sec(9, 'INFORMAÇÃO DE ROTULAGEM RELATIVA A OGM'), texto(d.ogm),
    sec(10, 'VALIDADE'), texto(validade),
    sec(11, 'PROCESSO DE FABRICAÇÃO'), texto(d.processo),
    sec(12, 'ANÁLISE DE ALERGÊNICOS, GLÚTEN E LACTOSE'), texto(d.analiseAlergenicos === undefined ? PADRAO.analiseAlergenicos : d.analiseAlergenicos), texto(resultadoAnalise, { antes: 120 }),
    sec(13, 'ANÁLISE MICROBIOLÓGICA'), texto(d.micro === undefined ? PADRAO.micro : d.micro), imagem('laudo', 480, 640, true), blocoAnalise('micro'),
    (d.fisicoquimica || imgPor.fq || pdfPor.fq) ? sec(14, 'ANÁLISE FÍSICO-QUÍMICA') + texto(d.fisicoquimica) + blocoAnalise('fq') : '',
    (d.materiaEstranha || imgPor.mat || pdfPor.mat) ? sec(15, 'ANÁLISE DE MATÉRIAS ESTRANHAS (MACRO E MICROSCÓPICA)') + texto(d.materiaEstranha) + blocoAnalise('mat') : ''
  ].join('');

  const cab = rel.logo ? imagem('logo', 70, 50, true).replace(/<w:p>.*?<w:r>/, m => m) : par(run(d.cliente || ''), { jc: 'center' });
  const celH = (conteudo, w, extra = '') => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${extra}<w:vAlign w:val="center"/></w:tcPr>${conteudo}</w:tc>`;
  const header = `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:tbl><w:tblPr><w:tblW w:w="9900" w:type="dxa"/>${borda}</w:tblPr><w:tblGrid><w:gridCol w:w="1400"/><w:gridCol w:w="6000"/><w:gridCol w:w="2500"/></w:tblGrid>
<w:tr>${celH(cab, 1400)}${celH(par(run('FICHA TÉCNICA COMERCIAL', { b: true, sz: 30 }), { jc: 'center', antes: 20, depois: 0 }) + par(run(String(d.produto).toUpperCase(), { b: true, sz: 30 }), { jc: 'center', antes: 0, depois: 20 }), 6000)}${celH(par(run(`Elaboração ${ptData(d.elaboracao) || ptData(new Date().toISOString())}`, { b: true, sz: 14 }), { antes: 20, depois: 20 }) + par(run(`Edição: ${d.edicao || '01'}`, { b: true, sz: 14 }), { antes: 20, depois: 20 }) + par(run('Revisão ____/____/______', { b: true, sz: 14 }), { antes: 20, depois: 20 }), 2500)}</w:tr>
<w:tr><w:tc><w:tcPr><w:tcW w:w="9900" w:type="dxa"/><w:gridSpan w:val="3"/></w:tcPr>${par(run('ELABORADO POR NUTRIMIX ASSESSORIA E CONSULTORIA NUTRICIONAL', { b: true, sz: 14 }), { jc: 'center', antes: 20, depois: 20 })}</w:tc></w:tr></w:tbl>${par('', { antes: 0, depois: 0 })}</w:hdr>`;
  const footer = `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:tbl><w:tblPr><w:tblW w:w="9900" w:type="dxa"/>${borda}</w:tblPr><w:tblGrid><w:gridCol w:w="9900"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9900" w:type="dxa"/></w:tcPr>${par(run(d.endereco || '', { sz: 20 }), { jc: 'center', antes: 20, depois: 20 })}</w:tc></w:tr></w:tbl>${par(run(String(d.cliente || '').toUpperCase(), { b: true, sz: 14 }), { jc: 'center' })}</w:ftr>`;
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${corpo}<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1900" w:right="1000" w:bottom="1300" w:left="1000" w:header="500" w:footer="400"/></w:sectPr></w:body></w:document>`;
  const relsMidia = Object.values(rel).map(r => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${r.nome}"/>`).join('');
  const relsDoc = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${relsMidia}</Relationships>`;
  const relsHeader = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsMidia}</Relationships>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const tipos = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const raiz = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const b = s => Buffer.from(s, 'utf8');
  return criarZip([{ nome: '[Content_Types].xml', dados: b(tipos) }, { nome: '_rels/.rels', dados: b(raiz) }, { nome: 'word/document.xml', dados: b(doc) }, { nome: 'word/_rels/document.xml.rels', dados: b(relsDoc) }, { nome: 'word/header1.xml', dados: b(header) }, { nome: 'word/_rels/header1.xml.rels', dados: b(relsHeader) }, { nome: 'word/footer1.xml', dados: b(footer) }, { nome: 'word/styles.xml', dados: b(styles) }, ...midia]);
}
module.exports = { gerar, ALERGENICOS, SLOTS, PADRAO, UNIDADES };
