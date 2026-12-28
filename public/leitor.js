// Arquivo escolhido → o que a leitura por IA recebe. PDF e foto viram imagem (e texto, se houver); Word e planilha vão como arquivo.
// PDF ou foto → páginas em JPG para a leitura por IA (o PDF é desenhado aqui no navegador; o pdf.js só carrega quando precisa)
async function imagensDe(f, lado, max = 4, longo = false) {   // longo: relatório com muitas páginas vai como texto; só as primeiras vão como imagem
  const cv = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(hh); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return [c, x]; };
  if (/\.(png|jpe?g)$/i.test(f.name)) { const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Não consegui ler ' + f.name)); r.readAsDataURL(f); }), im = new Image(); im.src = url; try { await im.decode(); } catch { throw new Error('Não consegui abrir a imagem ' + f.name); }
    const e = Math.min(1, lado / Math.max(im.naturalWidth, im.naturalHeight)), [c, x] = cv(im.naturalWidth * e, im.naturalHeight * e); x.drawImage(im, 0, 0, c.width, c.height); return [c.toDataURL('image/jpeg', .87)]; }
  if (!/\.pdf$/i.test(f.name)) throw new Error('Use PDF, PNG ou JPG.');
  const P = await import('/vendor/pdfjs/pdf.min.mjs'); P.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'; const tarefa = P.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false }); let d; try { d = await tarefa.promise; } catch { throw new Error(`Não consegui abrir ${f.name} (PDF com senha ou danificado?).`); }
  try { if (d.numPages > (longo ? 40 : max)) throw new Error(`${f.name} tem ${d.numPages} páginas; o limite é ${longo ? 40 : max}. Envie só as páginas necessárias.`); const out = []; out.texto = '';
    for (let i = 1; i <= d.numPages; i++) { const pg = await d.getPage(i); out.texto += (await pg.getTextContent()).items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('') + '\n'; if (i > max) continue; const v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: lado / Math.max(v0.width, v0.height) }), [c, x] = cv(v.width, v.height); await pg.render({ canvasContext: x, viewport: v }).promise; out.push(c.toDataURL('image/jpeg', .87)); } if (d.numPages > max && out.texto.trim().length < 200 * d.numPages) throw new Error(`${f.name} é escaneado e tem ${d.numPages} páginas. Anexe um PDF só com as páginas de resultados e conclusão (até ${max}).`); return out; } finally { tarefa.destroy(); }
}
// arquivo escolhido → o que a leitura por IA recebe (PDF e foto viram imagem + texto; Word e planilha vão como arquivo)
async function corpoDoc(f, longo) {
  if (/\.(pdf|png|jpe?g)$/i.test(f.name)) { const im = await imagensDe(f, 2000, 4, longo); return { arquivo: f.name, imagens: [...im], texto: im.texto || '' }; }
  return { arquivo: f.name, dados: await new Promise((ok, no) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => no(new Error('Não consegui ler ' + f.name)); l.readAsDataURL(f); }) };
}
