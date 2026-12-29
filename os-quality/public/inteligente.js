'use strict';
/* Conversas do WhatsApp, laboratório por voz, orçamento, sugestão de técnico, resumo e perguntas. */
const hora = s => { if (!s) return ''; const h0 = agora().slice(0, 10); return s.slice(0, 10) === h0 ? s.slice(11, 16) : `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`; };
const foneBR = t => { const d = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.replace(/^(\d\d)(\d{4,5})(\d{4})$/, '($1) $2-$3'); };
const nomeConv = s => (s.nome && !/^\+?[\d\s()-]+$/.test(s.nome) ? s.nome : foneBR(s.telefone) || 'Sem nome');
let C = null;   // tela de conversas: { lista, id, tempo }

/* ---------- mensagens (usado na tela Conversas e dentro da OS) ---------- */
function mensagem(chatId, m, os) {
  const url = a => `/api/conversas/${chatId}/arquivo/${a.id}`;
  return h('div', { class: `msg ${m.de}` }, m.arquivos.map(a => (a.tipo === 'imagem' ? h('div', null, h('a', { href: url(a), target: '_blank', rel: 'noopener' }, h('img', { src: url(a), alt: 'Foto enviada na conversa', loading: 'lazy' })), os && pode('fotos') && !fechadaEd(os) && h('button', { class: 'b s', type: 'button', 'data-t': 'Guardando…', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await api('POST', `/api/os/${os.id}/guardar`, { chatId, arquivo: a.id, campo: 'fotosEntrada' }); if (E?.os.id === os.id) { E.os.arquivos = r.arquivos; E.os.versao = r.versao; fotos(); } avisar('Foto guardada nas fotos de entrada.'); }) }, 'Guardar na OS')) : a.tipo === 'audio' ? h('audio', { src: url(a), controls: true, preload: 'none' }) : h('a', { href: url(a), target: '_blank', rel: 'noopener' }, a.nome || 'Arquivo'))), m.texto && h('p', null, m.texto), h('small', { class: 'num' }, m.de === 'equipe' && m.nome ? `${m.nome} · ` : '', hora(m.em)));
}
function painel(chatId, { os, depois } = {}) {
  const rol = h('div', { class: 'msgs', tabindex: 0, 'aria-label': 'Mensagens' }, h('p', { class: 'vazio' }, 'Carregando a conversa…')), txt = h('textarea', { rows: 2, placeholder: 'Escreva para o cliente', 'aria-label': 'Mensagem para o cliente' }), nota = h('div');
  let ult = 0, chave = novoId(); txt.addEventListener('input', () => { chave = novoId(); });
  const pinta = ms => { const u = ms.at(-1)?.id || -1; if (u === ult) return; const perto = !ult || rol.scrollHeight - rol.scrollTop - rol.clientHeight < 80; ult = u; rol.replaceChildren(...(ms.length ? ms.map(m => mensagem(chatId, m, os)) : [h('p', { class: 'vazio' }, 'Nenhuma mensagem recente.')])); if (perto) rol.scrollTop = rol.scrollHeight; };
  // Negócio da conversa apagado no Bitrix: a resposta sai pelo WhatsApp do aparelho, com o texto já pronto.
  const presa = h('p', { class: 'nota', hidden: true }, 'O Bitrix não deixa responder esta conversa por aqui, porque o negócio ligado a ela foi apagado. Escreva abaixo e use “Abrir no WhatsApp”: a mensagem sai do WhatsApp deste aparelho. Quando o cliente escrever de novo, o Bitrix pode liberar.');
  const fora = h('a', { class: 'b p', target: '_blank', rel: 'noopener', hidden: true }, 'Abrir no WhatsApp'); let foneC = '';
  fora.addEventListener('click', ev => { if (!txt.value.trim()) { ev.preventDefault(); return avisar('Escreva a mensagem.', true); } fora.href = `https://wa.me/${foneC}?text=${encodeURIComponent(txt.value.trim())}`; });
  const trava = c => { const d = String(c.telefone || '').replace(/\D/g, ''); foneC = d.length >= 12 ? d : `55${d}`; presa.hidden = !c.travada; b.hidden = !!c.travada; fora.hidden = !c.travada || d.length < 10; if (d.length >= 10) fora.href = `https://wa.me/${foneC}`; };
  const busca = async () => { try { const r = await api('GET', `/api/conversas/${chatId}`); pinta(r.mensagens); trava(r.conversa); depois?.(r); } catch (e) { if (!ult) rol.replaceChildren(h('p', { class: 'vazio' }, e.message)); } };
  const b = h('button', { class: 'b p', type: 'button', 'data-t': 'Enviando…', onclick: () => ocupado(b, async () => { const t = txt.value.trim(); if (!t) return avisar('Escreva a mensagem.', true); await api('POST', `/api/conversas/${chatId}`, { texto: t, chave, ...(os ? { os: os.id } : {}) }).catch(async e => { await busca(); throw e; }); txt.value = ''; chave = novoId(); nota.replaceChildren(); avisar('Mensagem enviada.'); const fim = b.aoEnviar; b.aoEnviar = null; await busca(); if (fim) await fim(); }) }, 'Enviar');
  const tm = setInterval(() => { if (!rol.isConnected) return clearInterval(tm); if (!document.hidden) busca(); }, 12000); busca();
  const poe = (t, fim) => { txt.value = t; txt.rows = Math.min(12, t.split('\n').length + 2); chave = novoId(); b.aoEnviar = fim || null; txt.focus(); };
  const ia = S.ia && os && h('button', { class: 'b', type: 'button', 'data-t': 'Escrevendo…', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await api('POST', '/api/ia/mensagem', { id: os.id, pedido: txt.value }); poe(r.mensagem); nota.replaceChildren(notaConferir(r.conferir) || ''); }) }, 'Escrever com IA');
  const orc = os && somar().total > 0 && pode('orcamento') && h('button', { class: 'b', type: 'button', onclick: () => poe(textoOrcamento(os), () => aguardar(os)) }, 'Colocar orçamento');
  const pdf = os && !semContato() && h('button', { class: 'b', type: 'button', onclick: () => { const f = modal('Qual documento vai em PDF?', h('div', { class: 'qualpdf' }, DOCS.filter(([t]) => t !== 'orcamento' || !semValor()).map(([t, n]) => h('button', { class: 'b', type: 'button', onclick: () => { f(); enviarPdf(t, busca); } }, ic('doc'), n)))); } }, 'Anexar PDF');
  return h('div', { class: 'painel' }, rol, presa, nota, txt, h('div', { class: 'tags envia' }, ia, orc, pdf, S.ia && ditar(txt), b, fora));
}
const DOCS = [['recibo', 'Recebimento'], ['orcamento', 'Orçamento'], ['laudo', 'Laudo']];
// O PDF vai como arquivo na conversa do cliente da OS. Antes de sair, mostra para quem vai.
async function enviarPdf(tipo, depois) {
  const o = E.os, c = o.campos, oque = { recibo: 'a nota de recebimento', orcamento: 'o orçamento', laudo: 'o laudo técnico' }[tipo];
  if (E.sujo) return avisar('Salve a OS antes de enviar.', true);
  if (tipo === 'orcamento' && !(somar().total > 0)) return avisar('O orçamento ainda está sem valor.', true);
  let r; try { r = await api('GET', `/api/os/${o.id}/conversa`); } catch (e) { return avisar(e.message, true); } if (E?.os !== o) return;
  const s = r.conversa, nome = String(c.contatoResp || s?.nome || '').trim().split(' ')[0].replace(/^[^\p{L}].*/u, ''), chave = novoId(), t = h('textarea', { rows: 3, value: `Olá${nome ? `, ${nome[0].toUpperCase()}${nome.slice(1).toLowerCase()}` : ''}! Segue ${oque} da OS ${c.numero || o.id}${c.veiculo ? ` (${c.veiculo})` : ''}.${tipo === 'orcamento' ? ' Podemos seguir com o serviço?' : ''}` });
  const baixar = h('a', { class: s ? 'b' : 'b p', href: `/api/os/${o.id}/pdf/${tipo}`, download: '' }, 'Baixar PDF');
  if (!s) return modal('Enviar no WhatsApp', h('p', null, 'Este cliente ainda não tem conversa no WhatsApp da Quality, e o Bitrix não deixa começar uma por aqui. Baixe o PDF e mande pelo seu WhatsApp.'), () => baixar);
  modal(`Enviar ${DOCS.find(d => d[0] === tipo)[1].toLowerCase()} em PDF`, [h('p', { class: 'nota i' }, 'Vai como anexo para ', h('b', null, nomeConv(s)), `, ${foneBR(s.telefone)}.`), h('label', null, 'Mensagem junto com o PDF', t)],
    f => [baixar, h('button', { class: 'b p', type: 'button', 'data-t': 'Enviando…', onclick: ev => ocupado(ev.currentTarget, async () => { await api('POST', `/api/os/${o.id}/enviar`, { tipo, texto: t.value.trim(), chave }); f(); avisar('PDF anexado na conversa.'); await depois?.(); if (tipo === 'orcamento' && E?.os.id === o.id) await aguardar(o); }) }, 'Enviar PDF')]);
}
// Texto do orçamento sai dos valores da OS, não da IA.
function textoOrcamento(o) {
  const junta = a => Object.values(a.reduce((r, x) => { const k = `${x.descricao}|${x.valor}`; r[k] ? r[k].qtd += Number(x.qtd) : r[k] = { ...x, qtd: Number(x.qtd) }; return r; }, {}));
  const c = o.campos, t = somar(), l = (q, d, v) => `• ${q > 1 ? `${q} × ` : ''}${d}: ${brl(v)}`, nome = String(c.contatoResp || c.clienteNome || '').trim().split(' ')[0];
  return [`Olá${nome ? `, ${nome[0].toUpperCase()}${nome.slice(1).toLowerCase()}` : ''}! Segue o orçamento da OS ${c.numero}${c.veiculo ? ` (${c.veiculo})` : ''}:`, '', ...junta(o.servicos).map(x => l(x.qtd, x.descricao, x.qtd * x.valor)), ...o.pecas.map(x => l(x.qtd, x.descricao, x.qtd * x.valor - (x.desconto || 0))), ...o.vendas.map(x => l(x.qtd, x.descricao, x.qtd * x.valor - (x.desconto || 0))), Number(c.outros) > 0 && l(1, 'Deslocamento / outros', c.outros), Number(c.desconto) > 0 && `• Desconto: -${brl(c.desconto)}`, '', `Total: ${brl(t.total)}`, c.previsao ? `Previsão de entrega: ${dBR(c.previsao)}` : null, '', 'Podemos seguir com o serviço?'].filter(x => typeof x === 'string').join('\n');
}
async function aguardar(o) {
  if (!['NEW', 'PREPARATION', 'CLIENT'].includes(cod(o.stageId)) || !pode('status')) return; const st = S.etapas.find(e => cod(e.id) === 'OSQ_AUTORIZACAO'); if (!st) return;
  const r = await trocarStatus(o.id, st.id); if (r && E?.os.id === o.id) { E.os = r; E.sujo = false; naLista(r); editor(); }
}
async function abrirZap(waN) {
  const o = E.os; if (!pode('cliente')) return iaMensagem(waN);
  let r; try { r = await api('GET', `/api/os/${o.id}/conversa`); } catch (e) { avisar(e.message, true); } if (E?.os !== o) return;
  // Sem conversa no canal, o Bitrix não deixa começar uma: abre o WhatsApp do aparelho.
  if (!r?.conversa) return iaMensagem(waN);
  modal(`WhatsApp · ${nomeConv(r.conversa)}`, painel(r.conversa.chatId, { os: o }));
}
/* o cliente respondeu ao orçamento? */
async function respostaCliente() {
  const o = E.os; if (cod(o.stageId) !== 'OSQ_AUTORIZACAO' || o.campos.orcAprovado || !pode('cliente') || !S.ia) return;
  const r = await api('GET', `/api/os/${o.id}/conversa`).catch(() => null), cx = $('#b-zap'), p = r?.resposta; if (E?.os !== o || !cx || !p || p.decisao === 'sem resposta') return;
  const sim = p.decisao === 'autorizou', nao = p.decisao === 'não autorizou';
  const autorizar = ev => ocupado(ev.currentTarget, async () => {
    const c = o.campos; c.orcAprovado = true; c.orcPor ||= c.contatoResp || c.clienteNome; c.orcData = agora(); c.obsInternas = [c.obsInternas, `Autorizado pelo WhatsApp em ${dhBR(p.em)}: "${p.trecho}"`].filter(Boolean).join('\n');
    try { if (!await gravar()) throw new Error('A autorização não foi salva.'); } catch (e) { if (E?.os === o) { c.orcAprovado = false; } throw e; }
    const st = S.etapas.find(e => cod(e.id) === 'OSQ_AUTORIZADO'); if (st && cod(E.os.stageId) === 'OSQ_AUTORIZACAO') { const n = await trocarStatus(E.os.id, st.id); if (n) { E.os = n; naLista(n); } } E.sujo = false; editor();
  });
  cx.replaceChildren(h('div', { class: `resp ${sim ? 'o' : nao ? 'e' : 'a'}` }, h('div', null, h('b', null, sim ? 'O cliente parece ter autorizado' : nao ? 'O cliente parece não ter autorizado' : 'O cliente respondeu e espera retorno'), h('p', null, `“${p.trecho}”`)), h('div', { class: 'tags' }, sim && pode('orcamento') && h('button', { class: 'b p', type: 'button', 'data-t': 'Registrando…', onclick: autorizar }, 'Registrar autorização'), h('button', { class: 'b', type: 'button', onclick: () => modal(`WhatsApp · ${nomeConv(r.conversa)}`, painel(r.conversa.chatId, { os: o })) }, 'Ver conversa'))));
}

/* ---------- tela Conversas ---------- */
const avatar = n => h('i', { class: 'av', 'aria-hidden': 'true' }, /^[(+\d]/.test(n) || n === 'Sem nome' ? ic('pessoa') : iniciais(n));
async function conversas(manter) {
  if (!manter) { C = { id: 0, filtro: '', so: '' }; $('#tela').replaceChildren(h('p', { class: 'vazio' }, 'Carregando as conversas do WhatsApp…')); }
  const meu = C; let d; try { d = await api('GET', '/api/conversas'); } catch (e) { if (tela === 'conversas' && !E && !manter) $('#tela').replaceChildren(h('div', { class: 'vazio' }, h('p', null, e.message), h('button', { class: 'b', type: 'button', onclick: () => conversas() }, 'Tentar de novo'))); return; }
  if (tela !== 'conversas' || E || C !== meu) return; C.lista = d.lista; if (d.velha) setTimeout(() => { if (C === meu && tela === 'conversas' && !E) conversas(true); }, 3000);
  if (!manter) {
    const lista = h('div', { id: 'cv-lista' }), f = h('input', { type: 'search', placeholder: 'Nome ou telefone', 'aria-label': 'Filtrar conversas', oninput: () => { C.filtro = f.value; pintarConversas(); } });
    $('#tela').replaceChildren(cabeca('Conversas', d.canal), h('div', { class: 'conv', id: 'cv' }, h('div', { class: 'cv-esq' }, f, h('div', { class: 'seg', role: 'group', 'aria-label': 'Mostrar' }, [['', 'Todas'], ['espera', 'Esperando resposta']].map(([k, t]) => h('button', { type: 'button', 'data-so': k, onclick: () => { C.so = k; pintarConversas(); } }, t, h('span', { class: 'num' })))), lista), h('div', { id: 'cv-dir', class: 'sec' }, h('div', { class: 'vazio' }, ic('zap'), h('p', null, 'Escolha uma conversa para ler, responder ou abrir a OS.')))));
    C.tm = setInterval(() => { if (C !== meu || tela !== 'conversas' || E) return clearInterval(meu.tm); if (!document.hidden) conversas(true); }, 30000);
  }
  pintarConversas();
}
function pintarConversas() {
  const q = norm(C.filtro), es = C.lista.filter(s => s.espera), l = (C.so ? es : C.lista).filter(s => !q || norm(s.nome).includes(q) || norm(s.telefone).includes(q));
  document.querySelectorAll('.cv-esq [data-so]').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.so === C.so)); b.lastChild.textContent = b.dataset.so ? es.length || '' : ''; });
  $('#cv-lista')?.replaceChildren(...(l.length ? l.map(s => { const n = nomeConv(s); return h('button', { type: 'button', class: s.espera ? 'espera' : '', 'aria-current': s.chatId === C.id ? 'true' : null, onclick: () => abrirConversa(s) }, avatar(n), h('span', { class: 'cv-t' }, h('b', null, n), h('small', { class: 'num' }, hora(s.em))), h('small', { class: 'cv-u' }, s.ultima || (s.aberta ? 'Em atendimento' : 'Encerrada')), s.espera && h('span', { class: 'tag a' }, 'Esperando resposta')); }) : [h('p', { class: 'vazio' }, C.so && !q ? 'Ninguém esperando resposta.' : 'Nenhuma conversa com esse filtro.')]));
}
function abrirConversa(s) {
  C.id = s.chatId; pintarConversas(); $('#cv').classList.add('aberta'); const osd = h('div', { class: 'tags cv-os' }); let visto = '';
  const depois = r => { const k = JSON.stringify(r.os); if (k === visto) return; visto = k; osd.replaceChildren(...r.os.map(o => h('button', { class: 'b s', type: 'button', onclick: () => abrir(o.id) }, `OS ${o.numero}: ${o.status}`))); };
  $('#cv-dir').replaceChildren(h('header', { class: 'cv-top' }, h('button', { class: 'b cv-volta', type: 'button', onclick: () => { C.id = 0; $('#cv').classList.remove('aberta'); pintarConversas(); } }, 'Voltar'), avatar(nomeConv(s)), h('div', null, h('h2', null, nomeConv(s)), h('small', { class: 'num' }, foneBR(s.telefone))), S.ia && pode('criar') && h('button', { class: 'b p', type: 'button', 'data-t': 'Lendo a conversa…', onclick: ev => osDaConversa(ev.currentTarget, s) }, 'Criar OS desta conversa')), osd, painel(s.chatId, { depois }));
}
const osDaConversa = (b, s) => ocupado(b, async () => {
  const r = await api('POST', `/api/conversas/${s.chatId}/rascunho`); if (tela !== 'conversas' || E) return;
  abrirNova(); E.iaTexto = r.texto; if (!E.os.campos.origem) E.os.campos.origem = r.origem; const ed = E;
  // Cliente vem do CRM; a IA completa o que faltar.
  if (r.companyId || r.contactId) await usarCliente(r.contactId ? { tipo: 'contact', id: r.contactId } : { tipo: 'company', id: r.companyId }); if (E !== ed) return;
  aplicarPedido(r); E.sujo = true; if (E.os.companyId || E.os.contactId) E.passo = 1; editor(); avisar('Rascunho pronto. Confira os campos em amarelo antes de abrir a OS.');
});

/* ---------- laboratório ---------- */
function bancada() {
  const area = h('textarea', { rows: 2, value: E.testeTxt || '', 'aria-label': 'Resultado do teste', placeholder: 'Ex.: bico 1 reprovado, retorno 85 ml, vedação gasta. Bico 2 aprovado, retorno 32.', oninput: () => { E.testeTxt = area.value; } });
  const b = h('button', { class: 'b p', type: 'button', 'data-t': 'Preenchendo…', onclick: () => ocupado(b, async () => { if (E.sujo && !await gravar()) return; const ed = E, r = await api('POST', '/api/ia/teste', { id: E.os.id, texto: E.testeTxt || area.value }); if (E === ed) mostrarTeste(r); }) }, 'Preencher resultados');
  const rot = h('span', null, 'Ler folha de teste'), inp = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: () => lerFolha(inp, rot) });
  return h('div', { class: 'ia bancada' }, h('b', null, 'Resultado da bancada'), h('p', null, 'Fale o teste de cada peça, ou envie a foto ou o PDF da folha.'), area, h('div', { class: 'tags' }, b, ditar(area), h('label', { class: 'b lerfoto' }, rot, inp)));
}
async function paginas(f) {
  if (f.type !== 'application/pdf') return [await emBase64((await reduzir(f))[0])];
  const P = await import('/pdf.mjs'); P.GlobalWorkerOptions.workerSrc = '/pdf-worker.mjs'; const d = await P.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false }).promise, r = [];
  for (let i = 1; i <= Math.min(4, d.numPages); i++) { const p = await d.getPage(i), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(3, 1700 / Math.max(v0.width, v0.height)) }), cv = h('canvas'); cv.width = v.width; cv.height = v.height; await p.render({ canvasContext: cv.getContext('2d'), viewport: v }).promise; r.push(await emBase64(await new Promise(ok => cv.toBlob(ok, 'image/jpeg', .85)))); }
  return r;
}
async function lerFolha(inp, rot) {
  const fs = [...inp.files].slice(0, 4); if (!fs.length) return; inp.disabled = true; rot.textContent = 'Lendo a folha…';
  try {
    if (E.sujo && !await gravar()) return; const ed = E, im = (await Promise.all(fs.map(paginas))).flat().slice(0, 4), r = await api('POST', '/api/ia/folha', { id: E.os.id, imagens: im }); if (E !== ed) return;
    mostrarTeste(r, fs);
  } catch (e) { avisar(/PDF|password/i.test(e.name + e.message) && !e.status ? 'Não consegui abrir este PDF. Envie uma foto da folha.' : e.message, true); } finally { inp.disabled = false; inp.value = ''; rot.textContent = 'Ler folha de teste'; }
}
function mostrarTeste(r, arqs) {
  const o = E.os, ed = E, cor = { Aprovado: 'o', Reprovado: 'e', Reparado: 'i' }, med = h('textarea', { rows: Math.min(10, r.valoresMedidos.split('\n').length + 2), value: r.valoresMedidos });
  const lin = r.itens.map(x => { const i = o.itens.find(y => y.id === x.id), s = h('select', { value: x.resultado, onchange: () => { x.resultado = s.value; } }, h('option', { value: '' }, 'Sem resultado'), S.listas.resultado.map(v => h('option', { value: v }, v))), t = h('input', { value: x.laudo, placeholder: 'Observação', oninput: () => { x.laudo = t.value; } }); return h('div', { class: 'tst' }, h('b', null, `${x.item}. ${i?.tipo || 'Item'}${i?.serie ? ` · ${i.serie}` : ''}`), i?.resultado && i.resultado !== x.resultado && x.resultado && h('span', { class: `tag ${cor[i.resultado]}` }, `Hoje: ${i.resultado}`), s, t); });
  const fica = o.itens.length - r.itens.length;
  modal('Confira o teste', [notaConferir(r.conferir), fica > 0 && h('p', { class: 'nota i' }, `${fica} ${fica === 1 ? 'item ficou' : 'itens ficaram'} sem resultado nesta leitura.`), lin, h('label', null, 'Valores medidos', med)], f => h('button', { class: 'b p', type: 'button', 'data-t': 'Salvando…', onclick: ev => ocupado(ev.currentTarget, async () => {
    if (E !== ed) return f(); const c = o.campos;
    for (const x of r.itens) { const i = o.itens.find(y => y.id === x.id); if (!i) continue; if (x.resultado) i.resultado = x.resultado; if (x.laudo && !String(i.laudo || '').includes(x.laudo)) i.laudo = [i.laudo, x.laudo].filter(Boolean).join('. '); }
    if (med.value.trim() && !String(c.valoresMedidos || '').includes(med.value.trim())) c.valoresMedidos = [c.valoresMedidos, med.value.trim()].filter(Boolean).join('\n');
    E.sujo = true; if (!await gravar()) return; E.testeTxt = ''; f();
    for (const a of arqs || []) try { const [b, n] = await reduzir(a), v = await api('POST', `/api/os/${E.os.id}/arquivo/laudoArq`, { nome: n, base64: await emBase64(b) }); E.os.arquivos = v.arquivos; E.os.versao = v.versao; } catch (e) { avisar(`Resultado salvo, mas a folha não foi anexada: ${e.message}`, true); }
    editor(); irSecao('laudo'); avisar('Resultado do teste salvo na OS.');
  }) }, 'Salvar na OS'));
}

/* ---------- orçamento e distribuição ---------- */
async function iaOrcamento(b) {
  await ocupado(b, async () => {
    if (E.sujo && !await gravar()) return; const ed = E, r = await api('POST', '/api/ia/orcamento', { id: E.os.id }); if (E !== ed) return;
    const l = [...r.servicos.map(x => ({ k: 'servicos', x, on: true })), ...r.pecas.map(x => ({ k: 'pecas', x, on: true }))], tot = h('b', { class: 'num' }), soma = () => { tot.textContent = brl(l.filter(y => y.on).reduce((t, y) => t + y.x.qtd * y.x.valor, 0)); }; soma();
    const item = x => { const i = E.os.itens.findIndex(y => y.id === x.itemId); return i < 0 ? '' : ` · item ${i + 1}`; };
    modal('Orçamento sugerido', [!l.length && h('p', { class: 'nota' }, 'Nenhuma linha da tabela serve para o que está anotado. Preencha o resultado do teste e o laudo.'), l.map(y => h('label', { class: 'chk orc' }, h('input', { type: 'checkbox', checked: true, onchange: e => { y.on = e.target.checked; soma(); } }), h('span', null, `${y.x.qtd} × ${y.x.descricao}`, h('small', null, `${y.k === 'pecas' ? 'Peça' : 'Serviço'}${item(y.x)}`)), h('span', { class: 'num' }, brl(y.x.qtd * y.x.valor)))), r.semPreco.length > 0 && h('p', { class: 'nota' }, `Falta preço na tabela: ${r.semPreco.join('; ')}.`), l.length > 0 && h('p', { class: 'orct' }, 'Total sugerido ', tot), h('p', { class: 'nota i' }, 'Preços da tabela da oficina. Confira antes de enviar ao cliente.')],
      f => l.length > 0 && h('button', { class: 'b p', type: 'button', onclick: () => { for (const y of l.filter(z => z.on)) E.os[y.k].push({ ...linhaNova(y.k), ...y.x }); E.sujo = true; f(); editor(); irSecao('valores'); avisar('Orçamento lançado. Falta salvar a OS.'); } }, 'Lançar na OS'));
  });
}
function botaoSugerir() {
  const nota = h('small', null, E.motivo || '');
  return h('div', { class: 'w12 sugere' }, h('button', { class: 'b', type: 'button', 'data-t': 'Calculando…', onclick: ev => ocupado(ev.currentTarget, async () => {
    const o = E.os, c = o.campos, ed = E, r = await api('POST', '/api/sugestao', { id: o.id, itens: o.itens.length, series: o.itens.map(i => i.serie).filter(Boolean), prioridade: c.prioridade }); if (E !== ed) return;
    for (const k of ['tecnico', 'previsao', 'prioridade']) if (c[k] !== r[k]) { c[k] = r[k]; veioDaIa(c, k); } E.motivo = r.motivo; E.sujo = true; const y = scrollY; editor(); scrollTo(0, y);
  }) }, 'Sugerir técnico e prazo'), nota);
}

/* ---------- assistente ---------- */
const linhaOs = (x, t) => h('li', null, h('button', { type: 'button', onclick: () => abrir(x.id) }, h('b', null, `OS ${x.numero}`), ` ${x.cliente || ''}${x.veiculo ? ` · ${x.veiculo}` : ''}`, h('small', null, t || `${x.status} ${x.dias ? `há ${x.dias} ${x.dias === 1 ? 'dia' : 'dias'}` : 'desde hoje'}${x.atraso ? `, atrasada ${x.atraso} ${x.atraso === 1 ? 'dia' : 'dias'}` : ''}`)));
let R1 = null;
function faixaResumo() {
  if (!pode('status') || !dados?.lista.length) return '';
  const cx = h('div', { class: 'faixa' }), p = r => { const l = r.prioridades.length ? r.prioridades : r.fila.slice(0, 3); if (!l.length) return cx.remove(); cx.replaceChildren(h('b', null, 'Fazer primeiro'), h('ol', null, l.slice(0, 3).map(x => linhaOs(x, x.acao))), h('button', { class: 'b s', type: 'button', onclick: () => ir('assistente') }, 'Ver o dia todo')); };
  if (R1 && Date.now() - R1.t < 3e5) p(R1.r); else api('GET', '/api/resumo').then(r => { R1 = { t: Date.now(), r }; if (cx.isConnected) p(r); }).catch(() => cx.remove());
  return cx;
}
function assistente() {
  const per = h('input', { id: 'as-p', placeholder: 'Ex.: quantos bicos reprovaram este mês?', 'aria-label': 'Pergunta' }), res = h('div', { id: 'as-r', 'aria-live': 'polite', class: 'sec' }), dia = h('div', null, h('p', { class: 'vazio' }, 'Montando o resumo…'));
  const b = h('button', { class: 'b p', type: 'submit', 'data-t': 'Procurando…' }, 'Perguntar'), faz = () => ocupado(b, async () => { const r = await api('POST', '/api/ia/pergunta', { texto: per.value }); if (res.isConnected) res.replaceChildren(...respostaPergunta(r)); });
  const mostra = r => { const g = (t, l, cl) => l.length > 0 && h('section', { class: 'sec' }, h('h2', null, t, ' ', h('span', { class: `tag ${cl}` }, l.length)), h('ul', { class: 'los' }, l.slice(0, 8).map(x => linhaOs(x))), l.length > 8 && h('small', null, `e mais ${l.length - 8}`)); dia.replaceChildren(...[!r.abertas && h('p', { class: 'vazio' }, 'Nenhuma OS em aberto.'), r.prioridades.length > 0 && h('section', { class: 'prim' }, h('h2', null, 'Fazer primeiro'), h('ol', null, r.prioridades.map(x => linhaOs(x, x.acao)))), h('div', { class: 'dias' }, g('Atrasadas', r.atrasadas, 'e'), g('Entregar hoje', r.hoje, 'a'), g('Esperando autorização', r.autorizacao, 'a'), g('Paradas', r.paradas, 'a'), g('Prontas sem retirar', r.prontas, 'o'), g('Para devolver', r.devolucao, 'a'), g('Sem técnico', r.semTecnico, 'i'))].filter(Boolean)); };
  const puxa = f => api('GET', `/api/resumo${f ? '?fresco=1' : ''}`).then(r => { if (dia.isConnected) mostra(r); }).catch(e => dia.replaceChildren(h('p', { class: 'vazio' }, e.message)));
  $('#tela').replaceChildren(cabeca('Assistente', 'O que precisa de atenção hoje', h('button', { class: 'b', type: 'button', 'data-t': 'Atualizando…', onclick: ev => ocupado(ev.currentTarget, () => puxa(true)) }, 'Atualizar'), S.ia && [h('form', { class: 'perg', onsubmit: e => { e.preventDefault(); faz(); } }, per, b), h('div', { class: 'tags sugs' }, ['Quais OS estão paradas?', 'Quantos bicos reprovaram este mês?', 'Quanto temos em aberto por técnico?'].map(t => h('button', { class: 'b s', type: 'button', onclick: () => { per.value = t; faz(); } }, t)))]), res, dia); puxa();
}
function respostaPergunta(r) {
  const n = v => (v === null ? 'Sem dados' : r.medida === 'valor' ? brl(v) : r.medida === 'dias até ficar pronta' ? `${String(v).replace('.', ',')} dias em média` : r.medida === 'itens' ? `${v} ${v === 1 ? 'peça' : 'peças'}` : `${v} OS`), max = Math.max(...r.grupos.map(g => g.valor), 1);
  return [h('p', { class: 'rnum' }, n(r.valor)), h('p', { class: 'ent' }, r.usados.length ? `Entendi assim: ${r.usados.join(' · ')}` : 'Entendi assim: todas as OS'), r.grupos.length > 0 && h('div', { class: 'grp' }, r.grupos.map(g => h('div', null, h('span', null, g.nome), h('i', { style: `width:${Math.max(2, g.valor / max * 100)}%` }), h('b', { class: 'num' }, n(g.valor))))), r.lista.length > 0 && h('ul', { class: 'los' }, r.lista.map(x => linhaOs(x))), r.total > r.lista.length && h('small', null, `Mostrando ${r.lista.length} de ${r.total} OS.`)].filter(Boolean);
}

/* ---------- configurações ---------- */
function configInteligente(c, chk) {
  const canal = h('select', { disabled: true, 'aria-label': 'Canal do WhatsApp' }, h('option', null, 'Carregando…')), quem = h('small'), nomes = () => { quem.textContent = c.resumoPara.map(nomeU).join(', ') || 'ninguém'; }; nomes();
  api('GET', '/api/canais').then(r => { canal.replaceChildren(...(r.atual ? [] : [h('option', { value: '' }, 'Escolha')]), ...r.lista.map(x => h('option', { value: x.id }, x.nome))); canal.value = r.atual || ''; canal.disabled = false; canal.onchange = () => { c.canalNovo = +canal.value; }; }).catch(e => canal.replaceChildren(h('option', null, e.message)));
  return {
    zap: h('section', { class: 'sec' }, h('h2', null, 'WhatsApp'), h('label', { class: 'f' }, h('span', null, 'Canal aberto do Bitrix'), canal, h('small', null, 'O app mostra só as conversas deste canal.')), chk('avisaResposta', 'Avisar o responsável', 'Quando o cliente responder ao orçamento')),
    resumo: h('section', { class: 'sec' }, h('h2', null, 'Resumo do dia'), chk('resumoAtivo', 'Enviar o resumo no Bitrix', 'De segunda a sexta'), h('label', { class: 'f curto' }, h('span', null, 'A partir das'), h('input', { type: 'time', value: c.resumoHora, oninput: e => { c.resumoHora = e.target.value; } })), h('details', { class: 'det' }, h('summary', null, 'Quem recebe', quem), h('div', { class: 'quemr' }, S.usuarios.map(u => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: c.resumoPara.includes(u.id), onchange: e => { c.resumoPara = c.resumoPara.filter(x => x !== u.id).concat(e.target.checked ? u.id : []); nomes(); } }), u.nome))))),
    precos: h('section', { class: 'sec' }, h('h2', null, 'Tabela de preços'), h('p', { class: 'expl' }, S.precos ? `${S.precos} ${S.precos === 1 ? 'preço cadastrado' : 'preços cadastrados'}. A IA monta o orçamento com eles.` : 'Cadastre mão de obra e peças para a IA montar o orçamento.'), h('button', { class: 'b', type: 'button', onclick: ev => ocupado(ev.currentTarget, editarPrecos) }, 'Abrir a tabela')) };
}
async function editarPrecos() {
  const l = await api('GET', '/api/precos'), cx = h('div', { class: 'precos' }), cola = h('textarea', { rows: 4, placeholder: 'Copie do Excel e cole aqui. Ex.: Teste de bico   80,00' });
  const pinta = () => cx.replaceChildren(...l.map((p, i) => h('div', null, h('select', { 'aria-label': 'Tipo', value: p.tipo, onchange: e => { p.tipo = e.target.value; } }, h('option', { value: 'servico' }, 'Serviço'), h('option', { value: 'peca' }, 'Peça')), h('input', { 'aria-label': 'Nome', value: p.nome, placeholder: 'Nome', oninput: e => { p.nome = e.target.value; } }), h('select', { 'aria-label': 'Para qual peça', value: p.para || '', onchange: e => { p.para = e.target.value; } }, h('option', { value: '' }, 'Qualquer'), S.listas.tipoItem.map(t => h('option', { value: t }, t))), h('input', { 'aria-label': 'Valor', class: 'num', inputmode: 'decimal', value: p.valor === '' ? '' : Number(p.valor).toFixed(2).replace('.', ','), placeholder: '0,00', oninput: e => { p.valor = lerNum(e.target.value); } }), h('button', { class: 'b x s', type: 'button', 'aria-label': `Remover ${p.nome}`, onclick: () => { l.splice(i, 1); pinta(); } }, 'Remover'))));
  pinta();
  modal('Tabela de preços', null, null, null); const m = document.querySelector('.veu:last-child .mod'); m.classList.add('largo');
  m.querySelector('h2').after(cx, h('button', { class: 'b', type: 'button', onclick: () => { l.push({ tipo: 'servico', nome: '', para: '', codigo: '', valor: '' }); pinta(); cx.lastChild.querySelector('input').focus(); } }, 'Adicionar linha'), h('details', { class: 'det', open: !l.length }, h('summary', null, 'Colar do Excel'), cola, h('button', { class: 'b', type: 'button', 'data-t': 'Lendo…', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await api('POST', '/api/precos/ler', { texto: cola.value }); if (!r.linhas.length) return avisar('Não achei linhas com preço nesse texto.', true); l.push(...r.linhas); pinta(); cola.value = ''; avisar(`${r.linhas.length} ${r.linhas.length === 1 ? 'linha lida' : 'linhas lidas'}. ${r.fora.length ? `Sem preço claro: ${r.fora.slice(0, 3).join('; ')}. ` : ''}Confira e salve.`); }) }, 'Ler tabela')));
  m.querySelector('footer').append(h('button', { class: 'b p', type: 'button', 'data-t': 'Salvando…', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await api('PUT', '/api/precos', { precos: l }); S.precos = r.total; m.closest('.veu').remove(); avisar('Tabela de preços salva.'); }) }, 'Salvar tabela'));
}
