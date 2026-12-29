'use strict';
/* Interface da OS. Todo texto entra por textContent/atributos (função h), nunca por HTML. */
const $ = s => document.querySelector(s);
function h(tag, at, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v; else if (k === 'cor') e.style.setProperty('--cor', v);
    else if (k === 'checked' || k === 'disabled' || k === 'selected') e[k] = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  // value de <select> só vale depois das opções
  e.append(...filhos.flat(3).filter(f => f !== null && f !== undefined && f !== false));
  if (tag === 'select' && at?.value !== undefined) e.value = at.value;
  return e;
}
// Ícones de traço, desenhados aqui: nada vem de fora.
const TR = { volta: 'M15 5l-7 7 7 7', zap: 'M4 20l1.4-4.2A8 8 0 1 1 8.4 18.7L4 20zM9 11h6M9 14h4', imprime: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z', mais: 'M5 11v2M12 11v2M19 11v2', soma: 'M12 5v14M5 12h14', copia: 'M9 9h11v11H9zM5 15H4V4h11v1', lixo: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', edita: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', fone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z', carta: 'M3 6h18v12H3zM3 7l9 7 9-7', doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', pessoa: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', local: 'M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', tarefa: 'M4 5h16v15H4zM8 12l3 3 5-6', fora: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6' };
function ic(n) { const N = 'http://www.w3.org/2000/svg', v = document.createElementNS(N, 'svg'), p = document.createElementNS(N, 'path'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('class', 'ic'); v.setAttribute('aria-hidden', 'true'); p.setAttribute('d', TR[n]); v.append(p); return v; }
const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dBR = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
const dhBR = s => s ? `${dBR(s)} ${s.slice(11, 16)}` : '';
const cent = v => Math.round((Number(v) || 0) * 100 + 1e-6) / 100;
const agora = () => new Date(Date.now() - 108e5).toISOString().slice(0, 16);
const dias = s => s ? Math.floor((Date.parse(agora() + 'Z') - Date.parse(s.slice(0, 16) + 'Z')) / 864e5) : 0;
const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const novoId = () => { const a = crypto.getRandomValues(new Uint8Array(16)); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };

let adiantada = null, S = null, tela = 'quadro', dados = null, F = { tecnico: '', resp: '', prioridade: '', etapa: '', extra: '', de: '', ate: '' }, busca = '', E = null, seq = 0, arrastando = false;

function avisar(msg, erro) { const d = h('div', { class: erro ? 'e' : '' }, msg), cx = $('#avisos'); cx.querySelectorAll('.e').forEach(x => x.remove()); while (cx.children.length > 1) cx.firstChild.remove(); cx.append(d); setTimeout(() => d.remove(), erro ? 9000 : 4000); }
async function api(met, url, corpo = met === 'GET' ? undefined : {}) {
  let r; try { r = await fetch(url, { method: met, headers: corpo ? { 'Content-Type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined }); } catch { throw new Error('Sem conexão com o servidor. O que você digitou continua na tela.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.erro || 'O servidor não respondeu como esperado. Tente de novo.'), { status: r.status });
  return j;
}
const pode = a => S.eu.pode.includes(a);
// O servidor já não manda valores nem contato a quem não pode ver; aqui a tela só não mostra o espaço vazio.
const semValor = () => !pode('verValores'), semContato = () => !pode('verContato');
const etapa = id => S.etapas.find(e => e.id === id) || { nome: 'Etapa removida', cor: '#888', papel: '' };
const nomeU = id => S.usuarios.find(u => u.id === Number(id))?.nome || (id ? `Usuário ${id}` : '');
async function ocupado(b, fn) { if (b.disabled) return; b.disabled = true; const t = b.textContent; if (b.dataset.t) b.textContent = b.dataset.t; try { return await fn(); } catch (e) { avisar(e.message, true); } finally { b.disabled = false; b.textContent = t; } }

function modal(titulo, corpo, botoes, larg) {
  const antes = document.activeElement, fechar = () => { v.remove(); antes?.focus?.(); };
  const v = h('div', { class: 'veu', onkeydown: e => { if (e.key === 'Escape') fechar(); if (e.key === 'Tab') { const f = [...v.querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled); const a = f[0], z = f.at(-1); if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } } },
    larg || h('div', { class: 'mod', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo }, h('h2', null, titulo), corpo, h('footer', null, h('button', { class: 'b', type: 'button', onclick: () => fechar() }, 'Voltar'), botoes?.(fechar))));
  $('#camada').append(v); (v.querySelector('input,select,textarea') || v.querySelector('button'))?.focus(); return fechar;
}
const sair = fn => { if (!E?.sujo) return fn(); modal('Sair sem salvar?', h('p', null, 'As alterações desta OS ainda não foram salvas.'), f => h('button', { class: 'b p', type: 'button', onclick: () => { E.sujo = false; f(); fn(); } }, 'Sair sem salvar')); };
addEventListener('beforeunload', e => { if (E?.sujo) e.preventDefault(); });

/* ---------- topo ---------- */
function topo() {
  document.body.classList.toggle('na-os', !!E);
  const aba = (id, t) => h('button', { type: 'button', 'aria-current': tela === id && !E ? 'page' : null, onclick: () => sair(() => ir(id)) }, t);
  let tm;
  $('#topo').replaceChildren(
    h('button', { class: 'logo', type: 'button', onclick: () => sair(() => ir('quadro')) }, h('span', { class: 'placa' }, h('img', { src: '/logo.webp', alt: 'Original Locações', width: 350, height: 128 })), h('span', null, 'OS Quality')),
    h('nav', { class: 'abas', 'aria-label': 'Telas' }, aba('quadro', 'Quadro'), aba('lista', 'Lista'), pode('cliente') && aba('conversas', 'Conversas'), pode('status') && aba('assistente', 'Assistente'), pode('relatorios') && aba('relatorios', 'Relatórios'), pode('config') && aba('config', 'Configurações')),
    h('form', { class: 'busca', role: 'search', onsubmit: e => e.preventDefault() }, h('input', { type: 'search', value: busca, 'aria-label': 'Buscar OS', placeholder: 'Nº de série, OS, cliente, modelo ou veículo', oninput: e => { clearTimeout(tm); const v = e.target.value; tm = setTimeout(() => sair(() => { busca = v; E = null; if (tela !== 'quadro') tela = 'lista'; if (busca) tela = 'lista'; carregar(true); }), 350); } })),
    pode('criar') ? h('button', { class: 'b p', type: 'button', onclick: () => sair(() => abrirNova()) }, 'Nova OS') : '');
  // No celular as telas não cabem na linha: a atual fica à vista.
  const at = $('.abas [aria-current]'); if (at) at.parentElement.scrollLeft = at.offsetLeft - at.parentElement.offsetLeft - 60;
}
// Cabeçalho comum a todas as telas.
const cabeca = (t, sub, acoes, ...mais) => h('header', { class: 'capa painelc' }, h('div', { class: 'cid' }, h('div', null, h('h1', null, t), sub && h('p', { id: 'cab-sub' }, sub)), acoes && h('div', { class: 'filtros' }, acoes)), mais);
function ir(t) { if (busca && t !== 'lista') { busca = ''; dados = null; } tela = t; E = null; history.replaceState(null, '', '#' + t); topo(); if (t === 'relatorios') relatorios(); else if (t === 'config') configurar(); else if (t === 'conversas') conversas(); else if (t === 'assistente') assistente(); else carregar(); }

/* ---------- quadro e lista ---------- */
// Troca a OS gravada na lista em memória: voltar ao quadro mostra na hora, e a conferência com o Bitrix vem em seguida.
function naLista(r) { if (!dados || !r?.id) return; const i = dados.lista.findIndex(o => o.id === r.id); if (i >= 0) dados.lista[i] = r; else if (!busca) dados.lista.unshift(r); }
async function carregar(manterFoco) {
  const n = ++seq; if (!manterFoco) topo();
  if (!dados) $('#tela').replaceChildren(h('p', { class: 'vazio' }, 'Carregando as OS…')); else if (!manterFoco) pintar();
  const pre = adiantada; adiantada = null; const antes = dados && JSON.stringify(dados);
  try { const d = !busca && pre && await pre.catch(() => null) || await api('GET', `/api/os?q=${encodeURIComponent(busca)}`); if (n !== seq || E || !['quadro', 'lista'].includes(tela) || arrastando) return; dados = d; if (JSON.stringify(d) !== antes) pintar(); }
  catch (e) { if (n === seq && !E) $('#tela').replaceChildren(h('div', { class: 'vazio' }, h('p', null, e.message), h('button', { class: 'b', type: 'button', onclick: () => carregar() }, 'Tentar de novo'))); }
}
const parada = o => { const e = etapa(o.stageId), d = dias(o.campos.statusDesde || o.movida); return !e.fechada && d >= S.diasParada ? d : 0; };
const atrasada = o => !etapa(o.stageId).fechada && etapa(o.stageId).papel !== 'devolucao' && !o.campos.pronto && o.campos.previsao && o.campos.previsao < agora().slice(0, 10);
function filtradas() {
  const hoje = agora().slice(0, 10), em30 = new Date(Date.parse(hoje) + 30 * 864e5).toISOString().slice(0, 10);
  return dados.lista.filter(o => {
    const c = o.campos, e = etapa(o.stageId);
    if (F.tecnico && c.tecnico !== +F.tecnico || F.resp && o.assignedById !== +F.resp || F.prioridade && c.prioridade !== F.prioridade || F.etapa && o.stageId !== F.etapa) return false;
    if (F.extra === 'abertas' && e.fechada || F.extra === 'paradas' && !parada(o) || F.extra === 'atrasadas' && !atrasada(o) || F.extra === 'prontas' && e.papel !== 'pronto' || F.extra === 'garantia' && !(c.garantiaAte >= hoje) || F.extra === 'vencendo' && !(c.garantiaAte >= hoje && c.garantiaAte <= em30) || F.extra === 'retorno' && !c.retorno) return false;
    const base = { pronto: c.pronto, saida: c.saida }[F.base] ?? (F.base && F.base !== 'entrada' ? '' : c.entrada);
    return !(F.de && !(base && base.slice(0, 10) >= F.de) || F.ate && !(base && base.slice(0, 10) <= F.ate));
  });
}
function selos(o, semAtraso) {
  const c = o.campos, p = parada(o), r = [];
  if (c.prioridade === 'Urgente' || c.prioridade === 'Alta') r.push(h('span', { class: `tag ${c.prioridade === 'Urgente' ? 'e' : 'a'}` }, c.prioridade));
  if (atrasada(o) && !semAtraso) r.push(h('span', { class: 'tag e' }, 'Atrasada')); if (p) r.push(h('span', { class: 'tag a' }, `Parada há ${p} ${p === 1 ? 'dia' : 'dias'}`));
  if (c.retorno) r.push(h('span', { class: 'tag i' }, 'Retorno')); return r;
}
function pintar() {
  const l = filtradas(), ex = F.extra; F.extra = ''; const todas = filtradas(); F.extra = ex;
  const sel = (k, t, op) => h('select', { 'aria-label': t, value: F[k] || '', onchange: e => { F[k] = e.target.value; pintar(); } }, h('option', { value: '' }, t), op.map(([v, n]) => h('option', { value: v }, n)));
  const us = f => S.usuarios.filter(u => dados.lista.some(o => f(o) === u.id)).map(u => [u.id, u.nome]);
  const abertas = todas.filter(o => !etapa(o.stageId).fechada), corte = F.extra || F.de || F.ate || busca;
  const naLst = tela === 'lista', ativos = Object.values(F).some(Boolean), filtros = [
    sel('tecnico', 'Todos os técnicos', us(o => o.campos.tecnico)), naLst && sel('resp', 'Todos os responsáveis', us(o => o.assignedById)), sel('prioridade', 'Toda prioridade', S.listas.prioridade.map(x => [x, x])), naLst && sel('etapa', 'Todos os status', S.etapas.map(e => [e.id, e.nome])),
    naLst && sel('extra', 'Todas as situações', [['abertas', 'Em aberto'], ['paradas', `Paradas há ${S.diasParada}+ dias`], ['atrasadas', 'Atrasadas'], ['prontas', 'Prontas não retiradas'], ['garantia', 'Garantia vigente'], ['vencendo', 'Garantia vence em 30 dias'], ['retorno', 'Retornos']]),
    naLst && h('div', { class: 'periodo' }, sel('base', 'Período de entrada', [['pronto', 'Período de pronto'], ['saida', 'Período de saída']]), h('input', { type: 'date', 'aria-label': 'De', value: F.de, onchange: e => { F.de = e.target.value; pintar(); } }), h('span', null, 'até'), h('input', { type: 'date', 'aria-label': 'Até', value: F.ate, onchange: e => { F.ate = e.target.value; pintar(); } })),
    ativos && h('button', { class: 'b n', type: 'button', onclick: () => { for (const k in F) F[k] = ''; pintar(); } }, 'Limpar filtros')];
  // Cada número é também um filtro: clicar mostra só aquelas OS; clicar de novo volta tudo.
  const n = (k, q, t, sub, cl) => h('button', { type: 'button', class: q ? cl : 'zero', 'aria-pressed': String(F.extra === k), onclick: () => { F.extra = F.extra === k ? '' : k; pintar(); } }, h('b', { class: 'num' }, q), h('span', null, t), sub && h('small', { class: 'num' }, sub));
  const res = h('div', { class: 'atalhos' }, n('abertas', abertas.length, 'em aberto', semValor() ? 'na oficina' : brl(abertas.reduce((t, o) => t + o.campos.total, 0)), ''), n('atrasadas', abertas.filter(atrasada).length, 'atrasadas', 'passaram da previsão', 'e'), n('paradas', abertas.filter(parada).length, 'paradas', `há ${S.diasParada} dias ou mais`, 'a'), n('prontas', abertas.filter(o => etapa(o.stageId).papel === 'pronto').length, 'prontas', 'esperando o cliente', 'o'));
  let corpo;
  if (!dados.lista.length) corpo = h('div', { class: 'vazio' }, h('p', null, busca ? 'Nenhuma OS encontrada com esse termo.' : 'Nenhuma OS ainda. A primeira aparece aqui assim que for aberta.'), !busca && pode('criar') && h('button', { class: 'b p', type: 'button', onclick: () => abrirNova() }, 'Abrir a primeira OS'));
  else if (tela === 'quadro') corpo = quadro(l, corte); else corpo = lista(l);
  const rol = $('.quadro')?.scrollLeft || 0, qd = tela === 'quadro' && dados.lista.length > 0;
  const sub = busca ? `${l.length} ${l.length === 1 ? 'OS encontrada' : 'OS encontradas'}` : naLst ? `${l.length} OS${semValor() ? '' : ` · ${brl(l.reduce((t, o) => t + o.campos.total, 0))}`}` : new Date(Date.parse(agora() + 'Z')).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  $('#tela').replaceChildren(h('header', { class: 'capa painelc' }, h('div', { class: 'cid' }, h('div', null, h('h1', null, busca ? `Resultado para “${busca}”` : naLst ? 'Lista de OS' : saudacao()), h('p', null, sub)), !naLst && h('div', { class: 'filtros' }, filtros)), res),
    qd ? pulos(l, corte) : naLst ? h('div', { class: 'faixa-g so' }, estreita.matches ? h('details', { class: 'fil', open: filAberto, ontoggle: ev => { filAberto = ev.currentTarget.open; } }, h('summary', null, 'Filtros', h('span', { class: 'num' }, Object.entries(F).filter(([k, v]) => v && k !== 'base').length || '')), h('div', { class: 'filtros' }, filtros)) : h('div', { class: 'filtros' }, filtros)) : h('div', { class: 'respiro' }),
    qd && !busca ? faixaResumo() : '', dados.cortada ? h('p', { class: 'nota' }, 'Mostrando as 2.000 OS mais recentes. Use a busca para achar as mais antigas.') : '', dados.ruins?.length ? h('p', { class: 'nota e' }, `Não foi possível ler: OS ${dados.ruins.join(', ')}.`) : '', corpo);
  if ($('.quadro')) $('.quadro').scrollLeft = rol;
}
// Encerradas antigas ficam na Lista; o quadro mostra os últimos 30 dias.
const noQuadro = (o, e, corte) => corte || !e.fechada || dias(o.campos.statusDesde || o.movida) <= 30;
// Atalho para a fase: são 17 etapas, e rolar o quadro de lado procurando a certa cansa.
function pulos(l, corte) {
  const vai = e => { const q = $('.quadro'), c = q.querySelector(`[data-et="${CSS.escape(e.id)}"]`); q.scrollTo({ left: c.offsetLeft - q.offsetLeft, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
  return h('nav', { class: 'faixa-g so pulos', 'aria-label': 'Ir para a fase' }, h('div', { class: 'guias' }, [...FASES, ['Não realizadas', ['FAIL', 'OSQ_CANCELADA']]].map(([n, cs]) => {
    const es = S.etapas.filter(e => cs.includes(cod(e.id))), q = l.filter(o => es.some(e => e.id === o.stageId && noQuadro(o, e, corte))), e = es.find(x => q.some(o => o.stageId === x.id));
    return h('button', { type: 'button', disabled: !e, onclick: () => vai(e) }, n, h('span', { class: 'num' }, q.length));
  })));
}
function quadro(l, corte) {
  const lim = 40;
  return h('div', { class: 'quadro' }, S.etapas.map(e => {
    const os = l.filter(o => o.stageId === e.id && noQuadro(o, e, corte)), soma = os.reduce((t, o) => t + o.campos.total, 0);
    const col = h('section', { class: `col${os.length ? '' : ' vaz'}`, cor: e.cor, 'aria-label': e.nome, 'data-et': e.id, title: os.length ? null : e.nome,
      ondragover: ev => { if (pode('status')) { ev.preventDefault(); col.classList.add('sobre'); } }, ondragleave: ev => { if (!col.contains(ev.relatedTarget)) col.classList.remove('sobre'); },
      ondrop: ev => { ev.preventDefault(); col.classList.remove('sobre'); const o = dados.lista.find(x => x.id === +ev.dataTransfer.getData('text/plain')); if (o && o.stageId !== e.id) mover(o, e.id); } },
    h('header', null, h('b', null, e.nome), h('span', { class: 'num' }, os.length), soma > 0 && h('small', { class: 'num' }, brl(soma))), h('div', null, os.slice(0, lim).map(o => cartao(o)), os.length > lim && h('button', { class: 'b s', type: 'button', onclick: () => { F.etapa = e.id; ir('lista'); } }, `Ver mais ${os.length - lim} na lista`)));
    return col;
  }));
}
const saudacao = () => { const H = +agora().slice(11, 13), n = String(S.eu.nome || '').trim().split(' ')[0]; return `${H < 12 ? 'Bom dia' : H < 18 ? 'Boa tarde' : 'Boa noite'}${n ? `, ${n[0].toUpperCase()}${n.slice(1).toLowerCase()}` : ''}`; };
const PLURAL = { 'Bico injetor': 'bicos injetores', 'Bomba injetora': 'bombas injetoras', 'Bomba de alta': 'bombas de alta', Outro: 'outros itens' };
// "1 bomba de alta, 4 bicos injetores" diz mais, no cartão, que uma fila de números de série.
function contagem(t) { const m = new Map(); for (const l of String(t || '').split('\n').filter(Boolean)) { const k = l.replace(/^\d+\. /, '').split(' · ')[0]; m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([k, n]) => `${n} ${n > 1 ? PLURAL[k] || k : k === 'Outro' ? 'outro item' : k.toLowerCase()}`).join(', '); }
const iniciais = n => n.split(/\s+/).filter(Boolean).map(x => x[0]).slice(0, 2).join('').toUpperCase();
function cartao(o) {
  const c = o.campos, s = selos(o, true), at = atrasada(o), prev = dBR(c.previsao).slice(0, 5);
  return h('button', { class: 'card', type: 'button', draggable: pode('status') ? 'true' : null, ondragstart: ev => { arrastando = true; ev.dataTransfer.setData('text/plain', String(o.id)); }, ondragend: () => { arrastando = false; }, onclick: () => abrir(o.id) },
    h('div', { class: 'l' }, h('span', { class: 'n num os-n' }, `OS ${c.numero || o.id}`), c.previsao && h('span', { class: `n num${at ? ' mal' : ''}` }, at ? `venceu ${prev}` : `para ${prev}`)), h('strong', null, c.clienteNome || 'Sem cliente'), c.veiculo && h('span', { class: 'vei' }, c.veiculo), c.itensTxt && h('small', null, contagem(c.itensTxt)), s.length > 0 && h('div', { class: 'tags' }, s), h('div', { class: 'l n pe' }, c.tecnico ? h('span', { class: 'quem' }, h('i', { 'aria-hidden': 'true' }, iniciais(nomeU(c.tecnico))), nomeU(c.tecnico)) : h('span', null, 'Sem técnico'), c.total > 0 && h('b', { class: 'num' }, brl(c.total))));
}
// Clicar no título da coluna ordena; clicar de novo inverte.
let ORD = null, filAberto = false;
const estreita = matchMedia('(max-width:820px)'); estreita.addEventListener('change', () => { if (!E && dados && tela === 'lista') pintar(); });
const COLS = [['OS', o => o.campos.numero || o.id], ['Cliente', o => o.campos.clienteNome], ['Itens', null], ['Status', o => S.etapas.findIndex(e => e.id === o.stageId)], ['Técnico', o => nomeU(o.campos.tecnico)], ['Entrada', o => o.campos.entrada], ['Previsão', o => o.campos.previsao], ['Total', o => o.campos.total]];
function lista(l) {
  if (!l.length) return h('p', { class: 'vazio' }, 'Nenhuma OS com esses filtros.');
  if (ORD) { const f = COLS[ORD.c][1]; l = [...l].sort((a, b) => { const x = f(a), y = f(b), vx = x === '' || x == null, vy = y === '' || y == null; return vx || vy ? vx - vy : ORD.d * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR')); }); }
  const resto = l.length > 500 && h('p', { class: 'vazio' }, `Mostrando 500 de ${l.length}. Use os filtros para reduzir.`);
  if (estreita.matches) return h('div', { class: 'fichas' }, l.slice(0, 500).map(o => { const e = etapa(o.stageId), k = cartao(o); k.draggable = false; k.children[0].after(h('span', { class: 'tag et', cor: e.cor }, h('i'), e.nome)); return k; }), resto);
  return h('div', { class: 'tab' }, h('table', { class: 'lst' }, h('thead', null, h('tr', null, COLS.map(([t, f], c) => { if (t === 'Total' && semValor()) return ''; const on = ORD?.c === c; return h('th', { class: t === 'Total' ? 'd' : '', 'aria-sort': on ? ORD.d > 0 ? 'ascending' : 'descending' : null }, f ? h('button', { type: 'button', onclick: () => { ORD = { c, d: on ? -ORD.d : 1 }; pintar(); } }, t, h('i', { 'aria-hidden': 'true' }, on ? ORD.d > 0 ? '↑' : '↓' : '')) : t); }))),
    h('tbody', null, l.slice(0, 500).map(o => { const c = o.campos, e = etapa(o.stageId), at = atrasada(o), se = [...String(c.series).split('\n'), ...String(c.seriesVendidas).split('\n')].filter(Boolean), sl = selos(o);
      return h('tr', { class: 'c', tabindex: 0, onclick: () => abrir(o.id), onkeydown: ev => { if (ev.key === 'Enter') abrir(o.id); } }, h('td', { class: 'num os-n' }, c.numero || o.id), h('td', null, h('strong', null, c.clienteNome), c.veiculo && h('small', null, c.veiculo), sl.length > 0 && h('div', { class: 'tags' }, sl)), h('td', null, contagem(c.itensTxt) || (c.seriesVendidas ? 'Só venda' : ''), se.length > 0 && h('small', { title: se.join(', ') }, `${se.slice(0, 3).join(', ')}${se.length > 3 ? ` e mais ${se.length - 3}` : ''}`)), h('td', null, h('span', { class: 'tag et', cor: e.cor }, h('i'), e.nome)),
        h('td', null, c.tecnico ? h('span', { class: 'quem' }, h('i', { 'aria-hidden': 'true' }, iniciais(nomeU(c.tecnico))), nomeU(c.tecnico)) : h('span', { class: 'n' }, 'Sem técnico')), h('td', { class: 'num' }, dBR(c.entrada)), h('td', { class: `num${at ? ' mal' : ''}` }, dBR(c.previsao)), !semValor() && h('td', { class: 'd num' }, h('b', null, brl(c.total)))); }))), resto);
}
async function trocarStatus(id, stageId) {
  const e = etapa(stageId), envia = async (motivo, conferir) => { const r = await api('POST', `/api/os/${id}/status`, { stageId, motivo, conferir }); if (r.pendencias) return r; avisar(`OS ${r.campos.numero}: ${e.nome}`); if (r.aviso) avisar(r.aviso, true); return r; };
  if (e.papel !== 'cancelada') {
    const r = await envia('', true); if (!r.pendencias) return r;
    return new Promise(ok => { let feito = false; const cx = h('ul', { class: 'pend' }, r.pendencias.map(t => h('li', null, t))); modal(`Antes de mover para "${e.nome}"`, [h('p', null, 'Confira o que falta nesta OS:'), cx], fechar => h('button', { class: 'b p', type: 'button', 'data-t': 'Movendo…', onclick: ev => ocupado(ev.currentTarget, async () => { const x = await envia(''); feito = true; fechar(); ok(x); }) }, 'Mover assim mesmo')); const ob = new MutationObserver(() => { if (!cx.isConnected) { ob.disconnect(); setTimeout(() => !feito && ok(null), 0); } }); ob.observe($('#camada'), { childList: true, subtree: true }); });
  }
  return new Promise(ok => { const t = h('textarea', { required: true }); let feito = false; const f = modal('Cancelar a OS', h('label', null, 'Motivo do cancelamento', t), fechar => h('button', { class: 'b p', type: 'button', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await envia(t.value); feito = true; fechar(); ok(r); }) }, 'Cancelar OS')); const ob = new MutationObserver(() => { if (!t.isConnected) { ob.disconnect(); setTimeout(() => !feito && ok(null), 0); } }); ob.observe($('#camada'), { childList: true }); });
}
async function mover(o, st) { arrastando = false; const antes = o.stageId; o.stageId = st; pintar(); try { const r = await trocarStatus(o.id, st); if (!r) { o.stageId = antes; return pintar(); } Object.assign(o, { campos: { ...o.campos, ...r.campos }, movida: r.movida, stageId: r.stageId }); } catch (e) { o.stageId = antes; avisar(e.message, true); } if (!E) pintar(); }

/* ---------- editor ---------- */
const vazia = () => ({ id: 0, stageId: S.etapas.find(e => !e.fechada)?.id, contactId: 0, companyId: 0, assignedById: S.eu.id, arquivos: {}, historico: [], itens: [], servicos: [], pecas: [], vendas: [], campos: { prioridade: 'Normal', entrada: agora(), garantiaDias: 90, statusPgto: 'Pendente', formaPgto: '', origem: '' } });
function abrirNova() { E = { guiado: localStorage.getItem('osq-completa') !== '1', passo: 0, det: {}, os: vazia(), sujo: false, chave: novoId(), aberta: {}, series: {} }; E.os.itens.push(linhaNova('itens')); editor(); scrollTo(0, 0); $('#tela').focus(); }
async function abrir(id) { const n = ++seq; try { const os = await api('GET', `/api/os/${id}`); if (n !== seq) return; E = { os, sujo: false, aberta: {}, series: {} }; history.replaceState(null, '', '#os-' + id); editor(); scrollTo(0, 0); $('#tela').focus(); os.itens.forEach(i => i.serie && verSerie(i.serie)); } catch (e) { avisar(e.message, true); } }
const linhaNova = k => ({ id: novoId().slice(0, 10), ...{ itens: { tipo: '', serie: '' }, servicos: { qtd: 1, valor: 0, tecnico: E?.os.campos.tecnico || 0 }, pecas: { qtd: 1, valor: 0, desconto: 0, tecnico: E?.os.campos.tecnico || 0 }, vendas: { qtd: 1, valor: 0, desconto: 0, condicao: 'Novo' } }[k] });
const sujar = () => { if (!E.sujo) { E.sujo = true; } totais(); };
function somar() { const o = E.os, s = (a, f) => cent(a.reduce((t, l) => t + f(l), 0)), b = l => cent(cent(l.qtd * l.valor || 0) - (Number(l.desconto) || 0)); const mao = s(o.servicos, l => cent((l.qtd || 0) * (l.valor || 0))), pecas = s(o.pecas, b), vendas = s(o.vendas, b), total = cent(mao + pecas + vendas + Number(o.campos.outros || 0) - Number(o.campos.desconto || 0)); return { mao, pecas, vendas, total, falta: cent(total - Number(o.campos.sinal || 0)) }; }
function totais() {
  const t = somar(), c = E.os.campos, l = (n, v, cl) => h('div', { class: cl }, h('span', null, n), h('b', { class: 'num' }, brl(v)));
  $('#totais')?.replaceChildren(l('Mão de obra', t.mao), l('Peças', t.pecas), l('Vendas', t.vendas), Number(c.outros) > 0 ? l('Deslocamento / outros', c.outros) : '', Number(c.desconto) > 0 ? l('Desconto', -c.desconto) : '', l('Total da OS', t.total, 't'), Number(c.sinal) > 0 ? l(c.statusPgto === 'Pago' ? 'Adiantamento' : 'Falta receber', c.statusPgto === 'Pago' ? c.sinal : t.falta) : '');
  if ($('#res-end')) $('#res-end').textContent = resumoEnd(c);
  $('#res-nova')?.replaceChildren(...resumoNova());
  if ($('#totmob')) $('#totmob').textContent = brl(t.total);
  const av = $('#sujo'); if (av) { av.textContent = E.sujo ? 'Há alterações para salvar' : 'Tudo salvo'; av.classList.toggle('sim', E.sujo); }
  if ($('#cap-total')) $('#cap-total').textContent = brl(t.total);
  document.querySelectorAll('[data-salvar]').forEach(b => { b.disabled = !!E.os.id && !E.sujo; });
}
/* campo ligado a obj[k] */
function fx(obj, k, rot, tipo, { w = '', op, dis, ph, dica, ao, vz = 'Selecione' } = {}) {
  let el; const v = obj[k] ?? '', muda = x => { obj[k] = x; el.classList.remove('ruim', 'pela-ia'); E?.ia?.get(obj)?.delete(k); sujar(); ao?.(x, el); };
  if (tipo === 'chk') return h('label', { class: `chk f ${w}`, style: 'display:flex' }, el = h('input', { type: 'checkbox', checked: !!v, disabled: dis, onchange: e => muda(e.target.checked) }), rot);
  if (tipo === 'sel') { const o = op.map(x => Array.isArray(x) ? x : [x, x]); if (v !== '' && v !== 0 && !o.some(x => String(x[0]) === String(v))) o.push([v, typeof v === 'number' ? nomeU(v) : v]); el = h('select', { value: v === 0 ? '' : v, disabled: dis, onchange: e => muda(typeof o.find(x => String(x[0]) === e.target.value)?.[0] === 'number' ? +e.target.value : e.target.value) }, h('option', { value: '' }, vz), o.map(([a, b]) => h('option', { value: a }, b))); }
  else if (tipo === 'area') el = h('textarea', { value: v, disabled: dis, placeholder: ph, oninput: e => muda(e.target.value) });
  else { const din = tipo === 'din', nu = din || tipo === 'num'; el = h('input', { type: nu ? 'text' : tipo || 'text', inputmode: nu ? 'decimal' : null, value: din ? (Number(v) ? Number(v).toFixed(2).replace('.', ',') : '') : nu ? String(v).replace('.', ',') : v, disabled: dis, placeholder: ph || (din ? '0,00' : null), class: nu ? 'num' : null,
    oninput: e => muda(nu ? lerNum(e.target.value) : e.target.value), onblur: din ? e => { if (Number.isFinite(obj[k]) && e.target.value) e.target.value = Number(obj[k]).toFixed(2).replace('.', ','); } : null }); }
  el.dataset.campo = k; if (E?.ia?.get(obj)?.has(k)) { el.classList.add('pela-ia'); el.title = 'Preenchido pela IA. Confira.'; }
  return h('label', { class: `f ${w}` }, h('span', null, rot), el, dica && h('small', null, dica));
}
function lerNum(s) { s = String(s).replace(/[R$\s]/g, ''); if (!s) return ''; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return /^\d+(\.\d*)?$/.test(s) ? Number(s) : s; }
const US = () => S.usuarios.map(u => [u.id, u.nome]);

function sugerir(rot, w, ph, buscar, escolher, { valor = '', dis, digitar, rodape } = {}) {
  let tm, n = 0; const ul = h('ul', { hidden: true });
  const inp = h('input', { type: 'text', value: valor, disabled: dis, placeholder: ph, autocomplete: 'off', oninput: () => { digitar?.(inp.value); clearTimeout(tm); const q = inp.value.trim(); if (q.length < 2) { ul.hidden = true; return; } tm = setTimeout(async () => { const k = ++n; ul.hidden = false; ul.replaceChildren(h('li', null, h('p', null, 'Buscando…'))); try { const r = await buscar(q); if (k !== n) return; ul.replaceChildren(...r.map(x => h('li', null, h('button', { type: 'button', onclick: () => { ul.hidden = true; escolher(x); } }, x.nome, h('small', null, x.sub || '')))), ...(r.length ? [] : [h('li', null, h('p', null, 'Nada encontrado no cadastro.'))]), ...(rodape ? [h('li', null, rodape(q, () => { ul.hidden = true; }))] : [])); } catch (e) { if (k === n) ul.replaceChildren(h('li', null, h('p', null, e.message))); } }, 300); }, onkeydown: e => { if (e.key === 'Escape') ul.hidden = true; if (e.key === 'ArrowDown' && !ul.hidden) { e.preventDefault(); ul.querySelector('button')?.focus(); } } });
  const cx = h('div', { class: `f sug ${w}`, onfocusout: e => { if (!cx.contains(e.relatedTarget)) setTimeout(() => { if (!cx.contains(document.activeElement)) ul.hidden = true; }, 150); } }, h('label', { class: 'f', style: 'grid-column:auto' }, h('span', null, rot), inp), ul); return cx;
}

// Campos menos usados ficam recolhidos; o estado aberto/fechado sobrevive aos redesenhos.
function det(k, tit, sub, ...f) { const g = E.det ||= {}; const d = h('details', { class: 'det w12', open: !!g[k], ontoggle: () => { g[k] = d.open; } }, h('summary', null, tit, sub), h('div', { class: 'g' }, f)); return d; }
const resumoEnd = c => [[c.endRua, c.endNumero].filter(Boolean).join(', '), c.endBairro, [c.endCidade, c.endUf].filter(Boolean).join('/')].filter(Boolean).join(' · ');

/* fases e próximo passo: traduzem os 16 status em um caminho simples */
const APELIDO = { OSQ_RECEBIDO: 'NEW', OSQ_AVALIACAO: 'PREPARATION', OSQ_COTACAO: 'CLIENT', OSQ_ENTREGUE: 'SUCCESS', OSQ_NAO_AUT: 'FAIL' };
const cod = id => { const c = String(id).split(':').pop(); return APELIDO[c] || c; };
const FASES = [['Recebida', ['NEW']], ['Avaliação', ['PREPARATION', 'CLIENT']], ['Autorização', ['OSQ_AUTORIZACAO', 'OSQ_AUTORIZADO']], ['Serviço', ['OSQ_PEDIR_PECAS', 'OSQ_PECAS', 'OSQ_PRODUCAO', 'OSQ_FINAL', 'OSQ_EMBALAGEM', 'OSQ_LAUDOS', 'OSQ_GARANTIA']], ['Pronta', ['OSQ_PRONTO', 'OSQ_DEVOLUCAO']], ['Entregue', ['SUCCESS']]];
const PROXIMO = { NEW: [['PREPARATION', 'Enviar para avaliação do técnico']], PREPARATION: [['OSQ_AUTORIZACAO', 'Pedir autorização ao cliente'], ['CLIENT', 'Cotar peças antes']], CLIENT: [['OSQ_AUTORIZACAO', 'Pedir autorização ao cliente']], OSQ_AUTORIZACAO: [['OSQ_AUTORIZADO', 'Cliente autorizou'], ['OSQ_DEVOLUCAO', 'Cliente não autorizou']], OSQ_AUTORIZADO: [['OSQ_PRODUCAO', 'Iniciar o serviço'], ['OSQ_PEDIR_PECAS', 'Precisa pedir peças']], OSQ_PEDIR_PECAS: [['OSQ_PECAS', 'Peças pedidas']], OSQ_PECAS: [['OSQ_PRODUCAO', 'Peças chegaram: iniciar']], OSQ_PRODUCAO: [['OSQ_FINAL', 'Passar para a fase final']], OSQ_FINAL: [['OSQ_EMBALAGEM', 'Enviar para embalagem'], ['OSQ_LAUDOS', 'Falta o laudo']], OSQ_EMBALAGEM: [['OSQ_PRONTO', 'Pronta para retirada'], ['OSQ_LAUDOS', 'Falta o laudo']], OSQ_LAUDOS: [['OSQ_PRONTO', 'Pronta para retirada']], OSQ_GARANTIA: [['OSQ_PRODUCAO', 'Iniciar o serviço']], OSQ_PRONTO: [['SUCCESS', 'Cliente retirou']], OSQ_DEVOLUCAO: [['FAIL', 'Cliente retirou a peça'], ['OSQ_AUTORIZADO', 'Mudou de ideia: autorizou']] };
function fases(o) { const i = FASES.findIndex(f => f[1].includes(cod(o.stageId))); return i < 0 ? null : h('ol', { class: 'fases', 'aria-label': 'Andamento da OS' }, FASES.map(([n], k) => h('li', { class: k < i ? 'feita' : k === i ? 'atual' : '', 'aria-current': k === i ? 'step' : null, 'data-f': n }, h('i', null), n))); }
function proximo(o) {
  const l = (PROXIMO[cod(o.stageId)] || []).map(([c, t]) => [S.etapas.find(e => cod(e.id) === c), t]).filter(x => x[0]); if (!l.length || !pode('status')) return null;
  return h('div', { class: 'prox' }, h('span', null, 'Próximo passo'), l.map(([e, t], i) => h('button', { class: `b${i ? '' : ' p'}`, type: 'button', onclick: ev => { const b = ev.currentTarget; status({ value: e.id, set disabled(v) { b.disabled = v; } }); } }, t)));
}

/* Nova OS em três passos */
const PASSOS = [['Cliente', 'Quem é o cliente?', 'Busque pelo nome, telefone ou CNPJ. Se for novo, preencha aqui e ele entra no CRM.'], ['Veículo e defeito', 'O que está acontecendo?', 'Escreva o defeito do jeito que o cliente contou.'], ['Itens', 'O que ele deixou?', 'Registre cada peça que entrou, com o número de série.']];
const PASSO_DE = { cliente: 0, os: 1, itens: 2, vendas: 2 };
function irPasso(n, foco = true) {
  E.passo = n; document.querySelectorAll('[data-passo]').forEach(d => { d.hidden = +d.dataset.passo !== n; });
  document.querySelectorAll('.passos button').forEach((b, i) => { b.setAttribute('aria-current', i === n ? 'step' : 'false'); b.classList.toggle('feito', i < n); });
  $('#p-tit').textContent = PASSOS[n][1]; $('#p-sub').textContent = PASSOS[n][2];
  $('#p-volta').hidden = !n; $('#p-vai').hidden = n === 2; $('#p-abre').hidden = n !== 2; totais();
  if (foco) { scrollTo(0, 0); document.querySelector(`[data-passo="${n}"] input:not([type=checkbox]), [data-passo="${n}"] .tipos button`)?.focus({ preventScroll: true }); }
}
function resumoNova() {
  const o = E.os, c = o.campos, l = (t, v, n) => h('button', { type: 'button', onclick: () => irPasso(n) }, h('span', null, t), h('b', { class: v ? '' : 'falta' }, v || 'Falta preencher')), it = o.itens.filter(i => i.tipo);
  return [l('Cliente', c.clienteNome, 0), l('Veículo', c.veiculo, 1), l('Defeito', c.defeito, 1), l('Itens', contagem(it.map(i => i.tipo).join('\n')) || (o.vendas.length ? 'Só venda' : ''), 2)];
}
function guiada(no) {
  const p = (n, ...f) => h('div', { 'data-passo': n, hidden: n !== E.passo }, f);
  const completa = () => { localStorage.setItem('osq-completa', '1'); E.guiado = false; editor(); };
  $('#tela').replaceChildren(h('div', { class: 'guia' },
    h('header', { class: 'capa capan' }, h('div', { class: 'cbar' }, h('button', { class: 'b', type: 'button', onclick: () => sair(() => ir('quadro')) }, ic('volta'), 'Cancelar'), h('button', { class: 'b', type: 'button', onclick: completa }, 'Ver a ficha completa')), h('h1', null, 'Nova OS'),
      h('ol', { class: 'passos' }, PASSOS.map(([t], i) => h('li', null, h('button', { type: 'button', onclick: () => { if (i > 0 && !E.os.campos.clienteNome?.trim()) { irPasso(0, false); return avisar(conferir(), true); } irPasso(i); } }, h('i', { class: 'num' }, i + 1), t))))),
    h('div', { class: 'gcorpo' }, h('div', null, h('h2', { id: 'p-tit' }), h('p', { id: 'p-sub' }), p(0, iaPedido(), sCliente(no('cliente'))), p(1, sDados(no('cabecalho'))), p(2, h('div', { id: 'b-itens' }), h('div', { id: 'b-vendas' })), h('div', { hidden: true }, h('div', { id: 'b-servicos' }), h('div', { id: 'b-pecas' })),
      h('div', { class: 'pes' }, h('button', { class: 'b gr', id: 'p-volta', type: 'button', onclick: () => irPasso(E.passo - 1) }, 'Voltar'), h('button', { class: 'b p gr', id: 'p-vai', type: 'button', onclick: () => { if (E.passo === 0 && !E.os.campos.clienteNome?.trim()) return avisar(conferir(), true); irPasso(E.passo + 1); } }, 'Continuar'), h('button', { class: 'b p gr', id: 'p-abre', type: 'button', 'data-salvar': 1, 'data-t': 'Abrindo…', onclick: ev => salvar(ev.currentTarget) }, 'Abrir OS'))),
      h('aside', { class: 'sec rnova' }, h('h3', null, 'Resumo'), h('div', { id: 'res-nova' })))));
  ['itens', 'servicos', 'pecas', 'vendas'].forEach(bloco); irPasso(E.passo, false);
}

/* ---------- IA: sempre rascunho; a pessoa confere e salva ---------- */
const veioDaIa = (obj, k) => { const m = E.ia ||= new Map(); if (!m.has(obj)) m.set(obj, new Set()); m.get(obj).add(k); };
const emBase64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error('Não foi possível ler o arquivo.')); r.readAsDataURL(b); });
// Ditado: grava no navegador; se o Bitrix não liberar o microfone, abre o gravador do aparelho.
function ditar(area) {
  let rec = null, tempo; const arq = h('input', { type: 'file', accept: 'audio/*', capture: true, hidden: true, onchange: () => { if (arq.files[0]) manda(arq.files[0]); arq.value = ''; } });
  const rot = t => { b.textContent = t; b.setAttribute('aria-pressed', String(!!rec)); b.classList.toggle('grava', !!rec); };
  const manda = async bl => { b.disabled = true; rot('Transcrevendo…'); try { if (bl.size > 10e6) throw new Error('Áudio longo demais. Grave até 5 minutos.'); const r = await api('POST', '/api/ia/transcrever', { tipo: (bl.type || '').split(';')[0], base64: await emBase64(bl) }); if (!r.texto) throw new Error('Não consegui ouvir nada. Grave de novo, mais perto.'); area.value = [area.value.trim(), r.texto].filter(Boolean).join('\n'); area.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { avisar(e.message, true); } finally { b.disabled = false; rot('Falar'); } };
  const b = h('button', { class: 'b', type: 'button', onclick: async () => {
    if (rec) return rec.stop();
    let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return arq.click(); }
    const ps = []; rec = new MediaRecorder(st, { audioBitsPerSecond: 32000 }); rec.ondataavailable = e => ps.push(e.data);
    rec.onstop = () => { clearTimeout(tempo); st.getTracks().forEach(t => t.stop()); const tp = rec.mimeType; rec = null; if (b.isConnected) manda(new Blob(ps, { type: tp })); };
    rec.start(); tempo = setTimeout(() => rec?.stop(), 3e5); rot('Parar e transcrever');
  } }, 'Falar');
  return [b, arq];
}
// Preenche só o que está vazio; o que veio da IA fica marcado em amarelo.
function aplicarPedido(r) {
  const o = E.os, c = o.campos, lig = o.companyId || o.contactId; let n = 0;
  for (const [k, v] of Object.entries(r.campos)) { if (!v || lig && (k === 'clienteNome' || DO_CRM.includes(k)) && String(c[k] || '').trim()) continue; if (!String(c[k] || '').trim() || k === 'prioridade' && c[k] === 'Normal' && v !== 'Normal') { c[k] = v; veioDaIa(c, k); n++; } }
  if (r.itens.length) { o.itens = o.itens.filter(i => i.tipo || i.serie || i.marca || i.modelo); const tem = new Set(o.itens.map(i => norm(i.serie)).filter(Boolean)); for (const i of r.itens) { if (i.serie && tem.has(norm(i.serie))) continue; const l = { ...linhaNova('itens'), ...i }; for (const k of Object.keys(i)) if (i[k]) veioDaIa(l, k); o.itens.push(l); n++; } if (!o.itens.length) o.itens.push(linhaNova('itens')); }
  return n;
}
function iaPedido() {
  if (!S.ia || !pode('criar')) return null;
  const area = h('textarea', { id: 'ia-txt', value: E.iaTexto || '', 'aria-label': 'Conte o que o cliente disse', oninput: () => { E.iaTexto = area.value; }, placeholder: 'Ex.: Carlos da Dois Irmãos, 62 99999-0000, Hilux 2.8 2019 falhando na subida. Deixou 4 bicos Bosch, séries…' });
  const b = h('button', { class: 'b p', type: 'button', 'data-t': 'Lendo…', onclick: () => ocupado(b, async () => {
    const ed = E, r = await api('POST', '/api/ia/pedido', { texto: area.value }); if (E !== ed) return;
    const o = E.os, c = o.campos, n = aplicarPedido(r);
    if (!n) return avisar('Não achei nada novo nesse texto para preencher.', true);
    E.sujo = true; editor(); avisar('Pronto. Confira os campos em amarelo antes de abrir a OS.');
    if (!o.companyId && !o.contactId) for (const k of ['cpfCnpj', 'telefone', 'email', 'clienteNome']) if (c[k]) { E.procurar?.(c[k], document.querySelector(`#s-cliente [data-campo=${k}]`), true); break; }
  }) }, 'Preencher com IA');
  return h('section', { class: 'sec ia', id: 's-ia' }, h('h2', null, 'Conte e a IA preenche'), h('p', null, 'Fale, digite ou cole a conversa do WhatsApp.'), area, h('div', { class: 'tags' }, b, ditar(area)));
}
function iaEtiqueta(l, fixo) {
  if (!S.ia || fixo) return null;
  const inp = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: async () => {
    const f = inp.files[0], ed = E; if (!f) return; inp.disabled = true; rot.textContent = 'Lendo a foto…';
    try {
      const [b] = await reduzir(f), r = await api('POST', '/api/ia/etiqueta', { tipo: b.type, base64: await emBase64(b) }); if (E !== ed) return;
      const difere = []; let n = 0;
      for (const k of ['tipo', 'marca', 'modelo', 'serie']) if (r[k]) { if (!l[k]) { if (k === 'serie') l.semSerie = false; l[k] = r[k]; veioDaIa(l, k); n++; } else if (norm(l[k]) !== norm(r[k])) difere.push(`${{ tipo: 'tipo', marca: 'marca', modelo: 'modelo', serie: 'série' }[k]} ${r[k]}`); }
      if (n) { E.aberta[l.id] = true; sujar(); if (l.serie) verSerie(l.serie); }
      if (!r.legivel && !n) avisar('Não consegui ler esta foto. Tente mais perto e com luz de lado, ou digite.', true);
      else if (difere.length) avisar(`A foto mostra ${difere.join(', ')}, diferente do que está digitado. Mantive o digitado.`, true);
      else avisar(r.duvida ? `Confira com a peça: ${r.duvida}` : l.serie ? 'Leitura pronta. Confira a série com a peça.' : 'Li a peça, mas não achei o número de série.', !!r.duvida);
    } catch (e) { avisar(e.message, true); } finally { if (E === ed) bloco('itens'); }
  } });
  const rot = h('span', null, 'Ler etiqueta pela foto'); return h('div', { class: 'w12' }, h('label', { class: 'b lerfoto' }, rot, inp));
}
const notaConferir = l => l.length > 0 && h('p', { class: 'nota' }, `Confira: ${l.join(', ')} não ${l.length > 1 ? 'aparecem' : 'aparece'} nos dados da OS.`);
async function iaLaudo(b) {
  await ocupado(b, async () => {
    if (E.sujo && !await gravar()) return; const ed = E, c = E.os.campos, r = await api('POST', '/api/ia/laudo', { id: E.os.id }); if (E !== ed) return;
    const a = h('textarea', { value: r.laudo, rows: 11 }), rec = h('textarea', { value: r.recomendacao, rows: 3 });
    modal('Laudo sugerido pela IA', [h('p', { class: 'nota i' }, 'Feito só com as anotações do técnico. Leia e corrija antes de usar.'), notaConferir(r.conferir), h('label', null, 'Laudo', a), h('label', null, 'Recomendação ao cliente', rec), c.laudo?.trim() && h('details', null, h('summary', null, 'Ver as anotações originais'), h('p', { style: 'white-space:pre-wrap;margin-top:8px' }, c.laudo))],
      f => h('button', { class: 'b p', type: 'button', onclick: () => { c.laudo = a.value; if (rec.value.trim()) c.recomendacao = rec.value; for (const k of ['laudo', 'recomendacao']) { const el = document.querySelector(`#s-laudo [data-campo=${k}]`); if (el) el.value = c[k] || ''; } sujar(); f(); avisar('Laudo no lugar. Falta salvar a OS.'); } }, 'Usar este laudo'));
  });
  if (E) totais();
}
function iaMensagem(waN) {
  const o = E.os, ped = h('textarea', { rows: 2, placeholder: 'Opcional. Ex.: avisar que a peça atrasou para quinta' }), msg = h('textarea', { rows: 7, value: msgWa(o, etapa(o.stageId)) }), nota = h('div');
  const link = h('a', { class: 'b p', target: '_blank', rel: 'noopener' }, 'Abrir no WhatsApp'), arruma = () => { link.href = `https://wa.me/${waN}?text=${encodeURIComponent(msg.value)}`; }; msg.addEventListener('input', arruma); arruma();
  modal('Mensagem para o cliente', [h('label', null, 'O que você quer dizer?', ped), h('div', { class: 'tags', style: 'margin-bottom:12px' }, h('button', { class: 'b', type: 'button', 'data-t': 'Escrevendo…', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await api('POST', '/api/ia/mensagem', { id: o.id, pedido: ped.value }); msg.value = r.mensagem; nota.replaceChildren(notaConferir(r.conferir) || ''); arruma(); }) }, 'Escrever com IA'), ditar(ped)), nota, h('label', null, 'Mensagem', msg)], () => link);
}

/* ---------- tela da OS: cabeçalho e abas ---------- */
const ABA_DE = { cliente: 'geral', os: 'geral', itens: 'itens', laudo: 'itens', servicos: 'orc', pecas: 'orc', vendas: 'orc', valores: 'orc', fotos: 'fotos', hist: 'hist' };
function mostrarAba(a) { if (!E) return; E.aba = a; const ed = $('.ed[data-aba]'); if (!ed) return; ed.dataset.aba = a; document.querySelectorAll('.guias [role=tab]').forEach(b => { const on = b.dataset.g === a; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) { const p = b.parentElement; p.scrollLeft = b.offsetLeft - (p.clientWidth - b.offsetWidth) / 2; } }); document.querySelectorAll('[role=tabpanel]').forEach(p => { p.hidden = p.dataset.g !== a; }); }
function irSecao(k) { mostrarAba(ABA_DE[k]); $('#s-' + k)?.scrollIntoView(); }
function menu(rot, icone, ...f) { return h('details', { class: 'menu' }, h('summary', { class: 'b' }, ic(icone), h('span', null, rot)), h('div', { onclick: ev => { ev.currentTarget.parentElement.open = false; } }, f)); }
addEventListener('click', e => document.querySelectorAll('details.menu[open]').forEach(m => { if (!m.contains(e.target)) m.open = false; }));
addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach(m => { m.open = false; m.firstChild.focus(); }); });
function capa(o, et, trav, waN) {
  const c = o.campos, d = dias(c.statusDesde || o.movida), item = (t, i, fn) => h('button', { type: 'button', onclick: fn }, ic(i), t), fato = (t, ...v) => h('div', null, h('dt', null, t), h('dd', null, v)), at = atrasada(o);
  const zap = semContato() ? '' : !waN ? h('button', { class: 'b', disabled: true, title: 'Informe o telefone do cliente' }, ic('zap'), 'WhatsApp')
    : S.ia && pode('cliente') ? h('button', { class: 'b', type: 'button', onclick: async () => { if (E.sujo && !await gravar().catch(e => { avisar(e.message, true); })) return; abrirZap(waN); } }, ic('zap'), 'WhatsApp')
      : h('a', { class: 'b', target: '_blank', rel: 'noopener', href: `https://wa.me/${waN}?text=${encodeURIComponent(msgWa(o, et))}` }, ic('zap'), 'WhatsApp');
  return h('header', { class: 'capa' },
    h('div', { class: 'cbar' }, h('button', { class: 'b', type: 'button', onclick: () => sair(() => ir(tela === 'quadro' ? 'quadro' : 'lista')) }, ic('volta'), h('span', null, 'Voltar')), h('div', { class: 'cac' }, zap,
      menu('Imprimir', 'imprime', !semContato() && item('Recebimento', 'doc', () => imprimir('recibo')), !semContato() && !semValor() && item('Orçamento', 'doc', () => imprimir('orcamento')), item('Laudo', 'doc', () => imprimir('laudo'))),
      (pode('tarefa') && !trav || !semValor() && !semContato()) && menu('Mais', 'mais', pode('tarefa') && !trav && item('Criar tarefa para o técnico', 'tarefa', () => tarefa()), !semValor() && !semContato() && h('a', { target: '_blank', rel: 'noopener', href: `https://${S.portal}/crm/type/${S.spa}/details/${o.id}/` }, ic('fora'), 'Abrir no Bitrix')))),
    h('div', { class: 'cid' }, h('div', null, h('h1', null, h('span', { class: 'num' }, `OS ${c.numero || o.id}`), h('i', null, ' · '), c.clienteNome || 'Sem cliente'), h('p', null, [c.veiculo, contagem(c.itensTxt)].filter(Boolean).join(' · ') || 'Veículo não informado'), h('div', { class: 'tags' }, h('span', { class: 'tag et', cor: et.cor }, h('i'), et.nome), selos(o))),
      h('dl', { class: 'fatos' }, fato('Técnico', c.tecnico ? nomeU(c.tecnico) : 'A definir'), h('div', { class: at ? 'mal' : '' }, h('dt', null, 'Previsão'), h('dd', { class: 'num' }, c.previsao ? dBR(c.previsao).slice(0, 5) : 'Sem data')), fato('Nesta etapa', d < 1 ? 'Desde hoje' : `${d} ${d === 1 ? 'dia' : 'dias'}`), !semValor() && h('div', null, h('dt', null, 'Total'), h('dd', { class: 'num', id: 'cap-total' })))),
    fases(o));
}
function abas(o, salva) {
  const G = [['geral', 'Atendimento'], ['itens', 'Itens e laudo', 'itens', o.itens.length], ['orc', semValor() ? 'Serviços e peças' : 'Orçamento'], ['fotos', 'Fotos', 'fotos', Object.values(o.arquivos).reduce((t, a) => t + a.length, 0)], ['hist', 'Histórico']];
  return h('div', { class: 'faixa-g' }, h('div', { class: 'guias', role: 'tablist', 'aria-label': 'Partes da OS', onkeydown: e => { const i = G.findIndex(g => g[0] === E.aba), n = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); mostrarAba(G[(n + G.length) % G.length][0]); $('.guias [aria-selected=true]').focus(); } },
    G.map(([g, t, k, n]) => h('button', { type: 'button', role: 'tab', 'data-g': g, id: 'g-' + g, 'aria-controls': 'p-' + g, onclick: () => { mostrarAba(g); const y = $('.faixa-g').offsetTop - ($('#topo').offsetHeight || 0); if (scrollY > y) scrollTo(0, y); } }, t, k && h('span', { class: 'num', 'data-n': k }, n || '')))), salva && h('div', { class: 'gsalva' }, h('small', { id: 'sujo', role: 'status' }), salva()));
}
const folhaAba = (g, ...f) => h('div', { role: 'tabpanel', id: 'p-' + g, 'data-g': g, 'aria-labelledby': 'g-' + g }, f);

function secao(id, t, ...f) { return h('section', { class: 'sec', id: 's-' + id }, h('header', null, h('h2', null, t), f[0]), f.slice(1)); }
// Cancelada ou entregue: itens, valores e fotos não mudam mais.
const fechadaEd = o => ['cancelada', 'entregue'].includes(etapa(o.stageId).papel);
function editor() {
  const o = E.os, c = o.campos, et = etapa(o.stageId), nova = !o.id, trav = et.papel === 'cancelada', ent = et.papel === 'entregue', no = a => trav || ent && a !== 'pagamento' || !pode(a);
  const secs = [['cliente', 'Cliente'], ['os', 'Dados da OS'], ['itens', 'Itens de entrada', o.itens.length], ['servicos', 'Mão de obra', o.servicos.length], ['pecas', 'Peças', o.pecas.length], ['vendas', 'Vendas', o.vendas.length], ['laudo', 'Laudo'], !nova && ['fotos', 'Fotos e documentos', Object.values(o.arquivos).reduce((t, a) => t + a.length, 0)], ['valores', 'Pagamento'], !nova && ['hist', 'Histórico']].filter(Boolean);
  const wa = String(c.telefone || '').replace(/\D/g, ''), waN = wa.length >= 12 ? wa : wa.length >= 10 ? '55' + wa : '';
  const statusOp = S.etapas.filter(e => e.papel !== 'cancelada' || pode('cancelar') || e.id === o.stageId);
  topo();
  if (nova && E.guiado) return guiada(no);
  const botao = (nova || S.eu.edita) && !trav && (!ent || pode('pagamento')) && (() => h('button', { class: 'b p', type: 'button', 'data-salvar': 1, 'data-t': 'Salvando…', onclick: ev => salvar(ev.currentTarget) }, nova ? 'Abrir OS' : 'Salvar'));
  const rodape = h('div', { class: 'salvar' }, !semValor() && h('b', { class: 'num', id: 'totmob' }), botao && botao());
  if (nova) $('#tela').replaceChildren(
    h('header', { class: 'capa capan larga' }, h('div', { class: 'cbar' }, h('button', { class: 'b', type: 'button', onclick: () => sair(() => ir(tela === 'quadro' ? 'quadro' : 'lista')) }, ic('volta'), 'Voltar'), h('button', { class: 'b', type: 'button', onclick: () => { localStorage.removeItem('osq-completa'); E.guiado = true; editor(); } }, 'Preencher em 3 passos')), h('h1', null, 'Nova OS')),
    h('div', { class: 'ed' },
      h('nav', { class: 'nav', 'aria-label': 'Seções da OS' }, secs.map(([i, t, n], k) => h('a', { href: '#s-' + i, class: k ? '' : 'on', onclick: ev => { ev.preventDefault(); $('#s-' + i).scrollIntoView(); } }, t, h('span', { class: 'num', 'data-n': i }, n > 0 ? n : '')))),
      h('div', null, iaPedido(), sCliente(no('cliente')), sDados(no('cabecalho')), h('div', { id: 'b-itens' }), h('div', { id: 'b-servicos' }), h('div', { id: 'b-pecas' }), h('div', { id: 'b-vendas' }), sLaudo(no('laudo')), sValores(no)),
      h('aside', { class: 'lado' }, h('div', { class: 'sec' }, h('span', { class: 'st', cor: et.cor }, h('i'), `Entra em “${et.nome}”`), h('div', { class: 'tot', id: 'totais' }), botao && botao()))), rodape);
  else {
    E.aba ||= pode('laudo') && !pode('criar') ? 'itens' : 'geral';
    $('#tela').replaceChildren(capa(o, et, trav, waN), abas(o, botao), h('div', { id: 'b-zap' }), trav ? h('p', { class: 'nota e' }, `OS cancelada. Motivo: ${c.motivoCancel || 'não informado'}`) : ent && S.eu.edita ? h('p', { class: 'nota i' }, `OS entregue${c.saida ? ` em ${dhBR(c.saida)}` : ''}. ${pode('pagamento') ? 'Só o pagamento pode mudar.' : 'Não pode mais ser alterada.'} ${pode('reabrir') ? 'Para corrigir outra coisa, volte a OS para uma etapa em aberto.' : 'Para corrigir algo, peça a um administrador para reabrir.'}`) : '', !S.eu.edita ? h('p', { class: 'nota i' }, 'Você está em modo de leitura. Peça ao administrador para mudar seu perfil em Configurações.') : '',
      h('div', { class: 'ed os', 'data-aba': E.aba },
        h('div', null, folhaAba('geral', h('div', { class: `duas${E.cliAberto || !c.clienteNome?.trim() ? ' uma' : ''}` }, sCliente(no('cliente')), sDados(no('cabecalho')))), folhaAba('itens', h('div', { id: 'b-itens' }), sLaudo(no('laudo'))), folhaAba('orc', h('div', { id: 'b-servicos' }), h('div', { id: 'b-pecas' }), h('div', { id: 'b-vendas' }), sValores(no)), folhaAba('fotos', h('div', { id: 'b-fotos' })), folhaAba('hist', sHist())),
        h('aside', { class: 'lado' },
          h('div', { class: 'sec passo' }, !trav && proximo(o), h('label', { class: 'f', style: 'grid-column:auto' }, h('span', null, 'Mudar para outra etapa'), h('select', { value: o.stageId, disabled: !pode('status') || trav && !pode('cancelar') || ent && !pode('reabrir'), onchange: ev => status(ev.target) }, statusOp.map(e => h('option', { value: e.id }, e.nome))))),
          !semValor() && h('div', { class: 'sec conta' }, h('div', { class: 'tot', id: 'totais' })))), rodape);
    mostrarAba(E.aba);
  }
  ['itens', 'servicos', 'pecas', 'vendas'].forEach(bloco); if (!nova) { fotos(); respostaCliente(); } totais(); espiar();
}
// A barra de cima quebra em duas linhas em telas médias: as abas grudam logo abaixo dela, na altura real.
new ResizeObserver(() => document.documentElement.style.setProperty('--topo', `${$('#topo').offsetHeight}px`)).observe($('#topo'));
let obs; function espiar() { obs?.disconnect(); obs = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + x.target.id)); }), { rootMargin: '-90px 0px -65% 0px' }); document.querySelectorAll('.sec[id]').forEach(s => obs.observe(s)); }
const msgWa = (o, e) => `Olá! Aqui é da Quality Diesel. Sobre a OS ${o.campos.numero || o.id}${o.campos.veiculo ? ` (${o.campos.veiculo})` : ''}: ${e.papel === 'pronto' ? 'seu serviço está pronto para retirada.' : e.papel === 'devolucao' ? 'sua peça está disponível para retirada, sem reparo, como combinado.' : /autoriza/i.test(e.nome) && !/n[ãa]o/i.test(e.nome) && somar().total > 0 ? `o orçamento ficou em ${brl(somar().total)}. Podemos seguir com o serviço?` : `o status atual é "${e.nome}".`}`;
function status(sel) {
  const st = sel.value, volta = () => { sel.value = E.os.stageId; };
  const vai = async () => { sel.disabled = true; try { const r = await trocarStatus(E.os.id, st); if (!r) return volta(); E.os = r; E.sujo = false; naLista(r); editor(); } catch (e) { volta(); avisar(e.message, true); } finally { sel.disabled = false; } };
  if (!E.sujo) return vai();
  // Salva antes de mudar o status, para não perder o que foi digitado.
  sel.disabled = true; gravar().then(ok => { if (ok) { return trocarStatus(E.os.id, st).then(r => { if (r) { E.os = r; naLista(r); } E.sujo = false; editor(); }); } volta(); sel.disabled = false; }).catch(e => { avisar(e.message, true); editor(); });
}

const docDe = s => { const d = String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); return /^(\d{11}|[0-9A-Z]{12}\d{2})$/.test(d) ? d : ''; };
const DO_CRM = ['telefone', 'telefone2', 'email', 'cpfCnpj', 'endRua', 'endNumero', 'endBairro', 'endCidade', 'endUf', 'endCep', 'contatoResp'];
async function usarCliente(x) {
  const ed = E, o = E.os, c = o.campos;
  try {
    const d = await api('GET', `/api/clientes/${x.tipo}/${x.id}`); if (E !== ed) return;
    // Trocar de cliente limpa os dados do anterior; ligar uma OS solta preserva o que já foi digitado.
    const troca = o.companyId || o.contactId;
    o.companyId = d.companyId; o.contactId = d.contactId; c.clienteNome = d.nome;
    for (const k of DO_CRM) c[k] = d[k] || (troca ? '' : c[k] || '');
    E.crm = d; E.semCrm = false; E.achou = null; E.sujo = true; editor();
  } catch (e) { avisar(e.message, true); }
}
function sCliente(dis) {
  const o = E.os, c = o.campos, lig = o.companyId || o.contactId, d = E.crm, curto = !!o.id && !!c.clienteNome?.trim() && !E.cliAberto;
  const fichar = v => { E.cliAberto = v; editor(); if (v) document.querySelector('#s-cliente [data-campo=clienteNome]')?.focus({ preventScroll: true }); };
  const buscar = async q => (await api('GET', `/api/clientes?q=${encodeURIComponent(q)}`)).map(x => ({ ...x, sub: [x.tipo === 'company' ? 'Empresa' : 'Contato', x.telefone, x.email].filter(Boolean).join(' · ') }));
  const pe = (q, f) => h('button', { type: 'button', onclick: () => { f(); cadastrar(q, usarCliente); } }, `Cadastrar “${q}” no CRM`);
  const link = (t, id, n) => h('a', { target: '_blank', rel: 'noopener', href: `https://${S.portal}/crm/${t}/details/${id}/` }, n);
  // Dados do vínculo de uma OS já gravada chegam depois, sem travar a tela.
  if (lig && !d && !E.crmPedido && pode('cliente')) { const ed = E; E.crmPedido = true; api('GET', `/api/clientes/${o.companyId ? 'company' : 'contact'}/${o.companyId || o.contactId}`).then(r => { if (E !== ed) return; r.anteriores = r.anteriores.filter(a => a.id !== o.id); ed.crm = r; ed.pintarCrm(); }).catch(() => {}); }
  const pintarCrm = () => {
    const d = E.crm, cont = d?.contatos || [];
    cx.replaceChildren(...[
      !dis && !lig && !curto && sugerir('Buscar no CRM', 'w12', 'Nome, telefone, CPF/CNPJ ou e-mail', buscar, usarCliente, { rodape: pe }),
      lig && (!curto || cont.length > 1) && h('div', { class: 'crm' },
        !curto && h('div', null, o.companyId ? h('p', null, 'Empresa: ', link('company', o.companyId, d?.empresaNome || c.clienteNome)) : null, o.contactId ? h('p', null, 'Contato: ', link('contact', o.contactId, cont.find(x => x.id === o.contactId)?.nome || d?.contatoNome || (o.companyId ? 'abrir' : c.clienteNome))) : null),
        cont.length > 1 && !dis && h('label', { class: 'f' }, h('span', null, 'Quem trouxe / autoriza'), h('select', { value: o.contactId || '', onchange: e => { const x = cont.find(y => y.id === +e.target.value); o.contactId = x?.id || 0; if (x) { c.contatoResp = x.nome; if (x.telefone) c.telefone = x.telefone; if (x.email) c.email = x.email; } E.sujo = true; editor(); } }, h('option', { value: '' }, 'Selecione'), cont.map(x => h('option', { value: x.id }, x.nome)))),
        !dis && !curto && h('div', { class: 'tags' }, h('button', { class: 'b', type: 'button', onclick: () => usarCliente(o.companyId ? { tipo: 'company', id: o.companyId } : { tipo: 'contact', id: o.contactId }) }, 'Atualizar do CRM'), h('button', { class: 'b', type: 'button', onclick: () => { o.companyId = 0; o.contactId = 0; E.crm = null; E.semCrm = false; for (const k of ['clienteNome', ...DO_CRM]) c[k] = ''; E.sujo = true; editor(); document.querySelector('#s-cliente .sug input')?.focus(); } }, 'Trocar cliente'))),
      E.achou?.length > 0 && !lig && h('p', { class: 'nota i' }, 'Já existe no CRM: ', E.achou.slice(0, 4).map((x, i) => [i ? ', ' : '', h('button', { type: 'button', onclick: () => usarCliente(x) }, x.nome)]), '. Clique para usar.'),
      d?.anteriores?.length > 0 && h('p', { class: 'nota i' }, `${d.anteriores.length === 1 ? 'Outra OS deste cliente' : d.anteriores.length === 5 ? 'Últimas OS deste cliente' : `Outras ${d.anteriores.length} OS deste cliente`}: `, d.anteriores.map((a, i) => [i ? ', ' : '', h('button', { type: 'button', onclick: () => sair(() => abrir(a.id)) }, `OS ${a.numero} (${dBR(a.entrada)})`)]))].filter(Boolean));
  };
  const cx = h('div', { id: 'b-crm' }); E.pintarCrm = pintarCrm; pintarCrm();
  // Digitou telefone, documento ou e-mail completo: procura sozinho no CRM.
  const procurar = E.procurar = async (v, el, livre) => {
    const ed = E, n = v.replace(/\D/g, ''); if (dis || o.companyId || o.contactId || !(livre || n.length >= 10 || docDe(v) || /\S+@\S+\.\S+/.test(v))) return;
    const r = await buscar(v).catch(() => []); if (E !== ed || o.companyId || o.contactId || el.value !== v) return;
    if (r.length === 1 && !c.clienteNome?.trim()) { avisar(`${r[0].nome} encontrado no CRM.`); return usarCliente(r[0]); }
    E.achou = r; pintarCrm();
  };
  // Receita e Correios só completam o que está vazio, ou o que eles mesmos preencheram antes.
  const completar = (d, chaves) => { const ja = E.publico ||= {}; let n = 0; for (const k of chaves) if (d[k] && (!String(c[k] || '').trim() || c[k] === ja[k])) { if (c[k] !== d[k]) n++; c[k] = ja[k] = d[k]; const el = document.querySelector(`#s-cliente [data-campo="${k}"]`); if (el) el.value = d[k]; } if (n) sujar(); return n; };
  const END = ['endRua', 'endNumero', 'endBairro', 'endCidade', 'endUf', 'endCep'];
  const receita = async v => {
    const ed = E, d = docDe(v); if (dis || d.length !== 14 || (c.clienteNome?.trim() && c.endRua?.trim())) return;
    try {
      const r = await api('GET', `/api/cnpj?n=${d}`); if (E !== ed || docDe(c.cpfCnpj) !== d) return;
      // Endereço já digitado não se mistura com o da Receita.
      const livre = END.every(k => !String(c[k] || '').trim() || c[k] === E.publico?.[k]);
      if (completar(r, ['clienteNome', ...(livre ? END : [])])) avisar('Dados do CNPJ preenchidos.');
      if (r.situacao && r.situacao !== 'ATIVA') avisar(`Atenção: situação do CNPJ na Receita é ${r.situacao}.`, true);
    } catch (e) { avisar(e.message, true); }
  };
  const correio = async v => {
    const ed = E, d = v.replace(/\D/g, ''); if (dis || d.length !== 8) return;
    try { const r = await api('GET', `/api/cep?n=${d}`); if (E === ed && String(c.endCep).replace(/\D/g, '') === d) completar(r, ['endRua', 'endBairro', 'endCidade', 'endUf']); } catch (e) { avisar(e.message, true); }
  };
  const com = (f, fn) => { f.querySelector('input').addEventListener('change', e => fn(e.target.value, e.target)); return f; };
  const auto = (...a) => { const f = fx(...a); f.querySelector('input').addEventListener('change', e => procurar(e.target.value, e.target)); return f; };
  if (curto) {
    const li = (i, v, href) => v && h('li', null, ic(i), href ? h('a', { href }, v) : h('span', null, v)), so = String(c.telefone || '').replace(/[^\d+]/g, '');
    return secao('cliente', 'Cliente', !dis && h('button', { class: 'b s', type: 'button', onclick: () => fichar(true) }, ic('edita'), 'Editar'),
      h('div', { class: 'perfil' }, h('i', { 'aria-hidden': 'true' }, iniciais(c.clienteNome)), h('div', null, h('b', null, c.clienteNome), semContato() ? h('small', null, 'O contato fica com o atendimento') : lig ? h('small', null, 'No CRM: ', link(o.companyId ? 'company' : 'contact', o.companyId || o.contactId, 'abrir cadastro')) : h('small', { class: 'falta' }, 'Ainda não ligado ao CRM'))),
      h('ul', { class: 'meios' }, li('fone', foneBR(c.telefone), `tel:${so}`), li('fone', foneBR(c.telefone2)), li('carta', c.email, `mailto:${c.email}`), li('doc', c.cpfCnpj), li('pessoa', c.contatoResp && `${c.contatoResp} autoriza`), li('local', resumoEnd(c)), li('edita', c.obsCliente)), cx);
  }
  return secao('cliente', 'Cliente', [h('span', { class: `tag ${lig ? 'o' : 'a'}` }, lig ? 'Vinculado ao CRM' : 'Ainda não ligado ao CRM'), !!o.id && c.clienteNome?.trim() && h('button', { class: 'b s', type: 'button', onclick: () => fichar(false) }, 'Fechar edição')], cx,
    h('div', { class: 'g' }, fx(c, 'clienteNome', 'Nome / Razão social', '', { dis, w: 'w8' }), com(fx(c, 'cpfCnpj', 'CPF/CNPJ', '', { dis, w: 'm12', ph: 'CNPJ preenche o resto' }), async (v, el) => { await procurar(v, el); receita(v); }), auto(c, 'telefone', 'Telefone / WhatsApp', 'tel', { dis, w: 'w6 m12' }), auto(c, 'email', 'E-mail', 'email', { dis, w: 'w6 m12' }),
      fx(c, 'contatoResp', 'Quem autoriza o serviço', '', { dis, w: 'w12' }),
      det('end', 'Endereço e mais dados', h('small', { id: 'res-end' }, resumoEnd(c)), com(fx(c, 'endCep', 'CEP', '', { dis, ph: 'Preenche o endereço', w: 'w3' }), correio), fx(c, 'endRua', 'Rua', '', { dis, w: 'w7 m12' }), fx(c, 'endNumero', 'Número', '', { dis, w: 'w2' }), fx(c, 'endBairro', 'Bairro', '', { dis }), fx(c, 'endCidade', 'Cidade', '', { dis }), fx(c, 'endUf', 'UF', '', { dis }),
      fx(c, 'telefone2', 'Telefone alternativo', 'tel', { dis, w: 'w6' }), fx(c, 'origem', 'Origem do cliente', 'sel', { dis, op: S.listas.origem, w: 'w6' }), fx(c, 'obsCliente', 'Observações do cliente', 'area', { dis, w: 'w12', ph: 'Frota, condições especiais, histórico' })),
      !dis && !lig && h('label', { class: 'chk f w12', style: 'display:flex' }, h('input', { type: 'checkbox', checked: !E.semCrm, onchange: e => { E.semCrm = !e.target.checked; sujar(); } }), 'Ao salvar, vincular ao CRM e cadastrar o cliente se ele não existir')));
}
function cadastrar(q, usar) {
  const d = { tipo: 'contact', nome: q, telefone: /^[\d\s()+-]+$/.test(q) ? q : '', email: '' }; if (d.telefone) d.nome = '';
  const i = (k, r, t) => h('label', null, r, h('input', { type: t || 'text', value: d[k], oninput: e => { d[k] = e.target.value; } }));
  modal('Cadastrar cliente no CRM', [h('label', null, 'Tipo', h('select', { value: 'contact', onchange: e => { d.tipo = e.target.value; } }, h('option', { value: 'contact' }, 'Pessoa'), h('option', { value: 'company' }, 'Empresa'))), i('nome', 'Nome / Razão social'), i('telefone', 'Telefone / WhatsApp', 'tel'), i('email', 'E-mail', 'email')], f => h('button', { class: 'b p', type: 'button', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await api('POST', '/api/clientes', d); f(); await usar(r); avisar('Cliente cadastrado no CRM.'); }) }, 'Cadastrar'));
}
function sDados(dis) {
  const o = E.os, c = o.campos;
  return secao('os', 'Dados da OS', null, h('div', { class: 'g' }, fx(c, 'veiculo', 'Veículo / aplicação', '', { dis, w: 'w8', ph: 'Ex.: Hilux 2.8 2019' }), fx(c, 'prioridade', 'Prioridade', 'sel', { dis, op: S.listas.prioridade, w: 'm12' }), fx(c, 'defeito', 'Defeito / reclamação, nas palavras do cliente', 'area', { dis, w: 'w12' }),
    fx(c, 'tecnico', 'Técnico responsável', 'sel', { dis, op: US(), w: 'w6 m12' }), fx(c, 'previsao', 'Previsão de entrega', 'date', { dis, w: 'w6 m12' }), !dis && botaoSugerir(),
    det('dados', 'Mais detalhes', h('small', null, 'entrada, garantia, acessórios, observações'), fx(o, 'assignedById', 'Responsável pelo atendimento', 'sel', { dis, op: US(), w: 'w5 m12' }), fx(c, 'entrada', 'Entrada', 'datetime-local', { dis, w: 'm12' }), fx(c, 'garantiaDias', 'Garantia (dias)', 'num', { dis, dica: c.garantiaAte ? `Vale até ${dBR(c.garantiaAte)}` : 'Conta a partir da entrega', w: 'w3' }),
    o.id ? [fx(c, 'pronto', 'Pronto em', 'datetime-local', { dis, w: 'w6' }), fx(c, 'saida', 'Entregue em', 'datetime-local', { dis, w: 'w6' })] : null, fx(c, 'acessorios', 'Acessórios entregues', '', { dis, w: 'w12', ph: 'Caixa, chicote…' }), fx(c, 'obsGerais', 'Observações gerais', 'area', { dis, w: 'w6 m12' }), fx(c, 'obsInternas', 'Observações internas (o cliente não vê)', 'area', { dis, w: 'w6 m12' }))));
}

const SERIAL = ['Bico injetor', 'Bomba injetora', 'Bomba de alta'];
const DEF = {
  itens: { t: 'Itens de entrada', add: 'Adicionar item', vazio: 'Um registro para cada peça que entrou, com sua série.', res: l => [h('b', null, l.tipo || 'Novo item'), [l.marca, l.modelo].filter(Boolean).join(' '), l.serie ? h('span', { class: 'tag' }, `Série ${l.serie}`) : l.semSerie ? h('span', { class: 'tag a' }, 'Sem série') : SERIAL.includes(l.tipo) && h('span', { class: 'tag e' }, 'Falta a série'), l.resultado && h('span', { class: `tag ${l.resultado === 'Reprovado' ? 'e' : 'o'}` }, l.resultado)] },
  servicos: { t: 'Serviços / mão de obra', add: 'Adicionar serviço', vazio: 'Nenhum serviço lançado.', res: l => [h('b', null, l.descricao || 'Novo serviço'), l.tipo, h('span', { class: 'num' }, semValor() ? `${l.qtd || 0}×` : brl((l.qtd || 0) * (l.valor || 0)))] },
  pecas: { t: 'Peças utilizadas no reparo', add: 'Adicionar peça', vazio: 'Nenhuma peça lançada.', res: l => [h('b', null, l.descricao || 'Nova peça'), l.codigo, h('span', { class: 'num' }, semValor() ? `${l.qtd || 0}×` : `${l.qtd || 0} × ${brl(l.valor)}`)] },
  vendas: { t: 'Vendas nesta OS', add: 'Adicionar venda', vazio: 'Nenhum produto vendido nesta OS.', res: l => [h('b', null, l.descricao || 'Novo produto'), l.serie && h('span', { class: 'tag' }, `Série ${l.serie}`), h('span', { class: 'num' }, semValor() ? `${l.qtd || 0}×` : `${l.qtd || 0} × ${brl(l.valor)}`)] },
};
function bloco(k) {
  const o = E.os, D = DEF[k], trav = fechadaEd(o), edita = !trav && (pode(k) || k === 'itens' && pode('itensTecnico')), inclui = !trav && pode(k);
  const inc = copia => { const n = copia || linhaNova(k); o[k].push(n); E.aberta[n.id] = true; sujar(); bloco(k); const l = document.getElementById('l-' + n.id); l?.scrollIntoView({ block: 'nearest' }); l?.querySelector('select,input')?.focus({ preventScroll: true }); };
  $('#b-' + k).replaceChildren(secao(k, D.t, inclui && h('button', { class: 'b s', type: 'button', onclick: () => inc() }, ic('soma'), D.add), !o[k].length && h('p', { class: 'nada' }, D.vazio), o[k].map((l, i) => {
    const ab = E.aberta[l.id] ?? (!o.id || !l.tipo && k === 'itens'), tit = h('button', { class: 'ab', type: 'button', 'aria-expanded': String(ab), onclick: () => { E.aberta[l.id] = !ab; bloco(k); } }, D.res(l));
    const upd = () => tit.replaceChildren(...D.res(l).flat().filter(Boolean));
    return h('div', { class: 'lin', id: 'l-' + l.id, oninput: () => setTimeout(upd), onchange: () => setTimeout(upd) }, h('header', null, h('span', { class: 'k num' }, i + 1), tit, inclui && k === 'itens' && h('button', { class: 'b s ico', type: 'button', title: 'Duplicar: cria outro item igual, sem a série', 'aria-label': `Duplicar item ${i + 1}`, onclick: () => inc({ ...l, id: novoId().slice(0, 10), serie: '', resultado: '', laudo: '', destino: '' }) }, ic('copia')), inclui && h('button', { class: 'b x s ico', type: 'button', title: 'Remover', 'aria-label': `Remover ${i + 1}`, onclick: () => { o[k] = o[k].filter(x => x !== l); sujar(); bloco(k); } }, ic('lixo'))), ab && h('div', { class: 'g' }, CAMPOSL[k](l, !edita, !inclui)));
  })));
  if (k === 'itens') o.itens.forEach(l => pintarSerie(l));
  const nn = document.querySelector(`[data-n=${k}]`); if (nn) { nn.textContent = o[k].length || ''; espiar(); }
}
const CAMPOSL = {
  itens: (l, dis, fixo) => !l.tipo && !fixo ? [h('div', { class: 'tipos w12', 'data-campo': 'tipo', tabindex: -1 }, h('p', null, 'Que peça é essa?'), S.listas.tipoItem.map(t => h('button', { type: 'button', onclick: () => { l.tipo = t; E.aberta[l.id] = true; sujar(); bloco('itens'); document.querySelector(`#l-${CSS.escape(l.id)} [data-campo=${SERIAL.includes(t) ? 'serie' : 'descricao'}]`)?.focus(); } }, t))), iaEtiqueta(l, fixo)] : [iaEtiqueta(l, fixo), fx(l, 'tipo', 'Tipo do item', 'sel', { dis: fixo, op: S.listas.tipoItem, w: 'w3', ao: () => bloco('itens') }), fx(l, 'marca', 'Marca', '', { dis: fixo, w: 'w3', ph: 'Bosch, Delphi, Denso…' }), fx(l, 'modelo', 'Modelo / código', '', { dis: fixo, w: 'w3', ph: '0445 110 682' }), fx(l, 'servico', 'Serviço solicitado', 'sel', { dis, op: S.listas.servicoItem, w: 'w3' }),
    h('div', { class: 'f w6 m12' }, l.semSerie ? fx(l, 'semSerieMotivo', 'Por que está sem série visível?', '', { dis: fixo, w: 'w12', ph: 'Ex.: gravação apagada' }) : fx(l, 'serie', `Número de série${SERIAL.includes(l.tipo) ? ' (obrigatório)' : ''}`, '', { dis: fixo, w: 'w12', ao: v => { clearTimeout(E.ts); E.ts = setTimeout(() => verSerie(v), 500); } }), !fixo && fx(l, 'semSerie', 'Sem série visível', 'chk', { w: 'w12', ao: () => { l.serie = ''; bloco('itens'); } })), fx(l, 'descricao', 'Descrição', '', { dis: fixo, w: 'w6 m12', ph: 'Bico injetor common rail' }),
    h('div', { class: 'w12', 'data-serie': l.id }), det('i' + l.id, 'Teste, destino e mais detalhes', '', fx(l, 'resultado', 'Resultado do teste', 'sel', { dis, op: S.listas.resultado }), fx(l, 'destino', 'Destino do item', 'sel', { dis, op: S.listas.destino }),
    fx(l, 'estado', 'Estado na entrada', 'area', { dis, w: 'w6 m12', ph: 'Avaria visível, lacre…' }), fx(l, 'laudo', 'Observação / laudo do item', 'area', { dis, w: 'w6 m12' }), fx(l, 'ano', 'Ano de fabricação', '', { dis: fixo, w: 'w6' }), fx(l, 'garantiaDias', 'Garantia do item (dias)', 'num', { dis: fixo, w: 'w6', dica: 'Só se for diferente da geral' }))],
  servicos: (l, dis) => [fx(l, 'descricao', 'Descrição do serviço', '', { dis, w: 'w8' }), fx(l, 'tipo', 'Tipo', 'sel', { dis, op: S.listas.servicoItem }), fx(l, 'itemId', 'Item vinculado', 'sel', { dis, w: 'w6', vz: 'OS toda', op: E.os.itens.map((x, i) => [x.id, `Item ${i + 1}: ${[x.tipo, x.serie].filter(Boolean).join(' ')}`]) }), fx(l, 'tecnico', 'Técnico que executou', 'sel', { dis, op: US(), w: 'w6' }), fx(l, 'inicio', 'Início', 'datetime-local', { dis }), fx(l, 'fim', 'Fim', 'datetime-local', { dis }), fx(l, 'qtd', 'Quantidade', 'num', { dis, w: 'w2' }), !semValor() && fx(l, 'valor', 'Valor unitário', 'din', { dis: dis || !pode('servicosValor'), w: 'w2' })],
  pecas: (l, dis) => [prod(l, 'pecas', 'Peça', dis), fx(l, 'codigo', 'Código', '', { dis, w: 'm12' }), fx(l, 'qtd', 'Quantidade', 'num', { dis, w: 'w3' }), !semValor() && [fx(l, 'valor', 'Valor unitário', 'din', { dis, w: 'w3' }), fx(l, 'desconto', 'Desconto (R$)', 'din', { dis: dis || !pode('desconto'), w: 'w3' })], fx(l, 'tecnico', 'Técnico que aplicou', 'sel', { dis, op: US(), w: 'w3' }), !l.produtoId && fx(l, 'avulsaMotivo', 'Justificativa da peça fora do cadastro', '', { dis, w: 'w12' })],
  vendas: (l, dis) => [prod(l, 'vendas', 'Produto vendido', dis), fx(l, 'condicao', 'Condição', 'sel', { dis, op: S.listas.condicao, w: 'm12' }), fx(l, 'serie', 'Nº de série do produto vendido', '', { dis }), fx(l, 'qtd', 'Quantidade', 'num', { dis, w: 'w2' }), !semValor() && [fx(l, 'valor', 'Valor unitário', 'din', { dis, w: 'w3' }), fx(l, 'desconto', 'Desconto (R$)', 'din', { dis: dis || !pode('desconto'), w: 'w3' })], fx(l, 'garantiaDias', 'Garantia da venda (dias)', 'num', { dis }), fx(l, 'casco', 'Casco do cliente retido', 'chk', { dis, ao: () => bloco('vendas') }), l.casco && fx(l, 'cascoSerie', 'Série do casco', '', { dis })],
};
function prod(l, k, rot, dis) { const s = sugerir(rot, 'w8', 'Buscar no cadastro de produtos', async q => (await api('GET', `/api/produtos?q=${encodeURIComponent(q)}`)).map(p => ({ ...p, sub: [p.codigo, brl(p.preco)].filter(Boolean).join(' · ') })), p => { l.produtoId = p.id; l.descricao = p.nome; l.valor = p.preco; if (k === 'pecas') l.codigo = p.codigo; sujar(); bloco(k); }, { valor: l.descricao || '', dis, digitar: v => { const tinha = l.produtoId; l.descricao = v; l.produtoId = 0; sujar(); if (tinha && k === 'pecas') { bloco(k); const i = document.querySelector(`#l-${l.id} .sug input`); i.focus(); i.setSelectionRange(v.length, v.length); } } }); s.querySelector('input').dataset.campo = 'descricao'; return s; }
async function verSerie(v) { const s = norm(v); if (s.length < 3 || !E) return; const ed = E; if (!(s in ed.series)) try { ed.series[s] = await api('GET', `/api/serie?s=${encodeURIComponent(v)}&menos=${ed.os.id}`); } catch { return; } if (E === ed) ed.os.itens.forEach(pintarSerie); }
function pintarSerie(l) {
  const cx = document.querySelector(`[data-serie="${l.id}"]`); if (!cx) return; const s = norm(l.serie), r = E.series[s], dup = s && E.os.itens.filter(x => norm(x.serie) === s).length > 1, hoje = agora().slice(0, 10);
  cx.replaceChildren(dup ? h('p', { class: 'nota e', style: 'margin:0' }, 'Esta série está repetida em outro item desta mesma OS.') : '', r?.some(a => a.garantiaAte >= hoje) ? h('p', { class: 'nota e', style: 'margin:0 0 8px' }, h('b', null, 'Peça em garantia. '), 'Confira a OS anterior antes de cobrar.') : '', r?.length ? h('p', { class: 'nota', style: 'margin:0' }, 'Esta série já passou pela casa: ', r.slice(0, 5).map((a, i) => [i ? '; ' : '', h('button', { type: 'button', onclick: () => sair(() => abrir(a.id)) }, `OS ${a.numero}`), ` de ${a.cliente}, ${dBR(a.entrada)}${a.vendida ? ', vendida por nós' : ''}${a.garantiaAte ? a.garantiaAte >= hoje ? `, em garantia até ${dBR(a.garantiaAte)}` : ', garantia vencida' : ''}`])) : '');
}
function sLaudo(dis) { const c = E.os.campos; return secao('laudo', 'Laudo técnico', S.ia && E.os.id && !dis && h('button', { class: 'b s', type: 'button', 'data-t': 'Escrevendo…', onclick: ev => iaLaudo(ev.currentTarget) }, 'Organizar com IA'), S.ia && E.os.id && !dis && bancada(), h('div', { class: 'g' }, fx(c, 'laudo', 'Laudo', 'area', { dis, w: 'w12' }), fx(c, 'valoresMedidos', 'Valores medidos / códigos de calibração', 'area', { dis, w: 'w6 m12' }), fx(c, 'recomendacao', 'Recomendação ao cliente', 'area', { dis, w: 'w6 m12', ph: 'Trocar, reparar, monitorar…' }))); }
function sValores(no) {
  const c = E.os.campos, pg = no('pagamento'), orc = no('orcamento');
  if (semValor()) return secao('valores', 'Autorização do cliente', null, h('p', { style: 'margin:0' }, c.orcAprovado ? `Orçamento aprovado${c.orcPor ? ` por ${c.orcPor}` : ''}${c.orcData ? ` em ${dhBR(c.orcData)}` : ''}.` : 'O orçamento ainda não foi aprovado.'));
  return secao('valores', 'Orçamento e pagamento', S.ia && E.os.id && !orc && h('button', { class: 'b s', type: 'button', 'data-t': 'Montando…', onclick: ev => iaOrcamento(ev.currentTarget) }, 'Montar orçamento com IA'), h('div', { class: 'g' }, fx(c, 'orcAprovado', 'Orçamento aprovado', 'chk', { dis: orc, ao: v => { if (v && !c.orcData) c.orcData = agora(); editor(); irSecao('valores'); } }), c.orcAprovado && [fx(c, 'orcPor', 'Quem aprovou', '', { dis: orc }), fx(c, 'orcData', 'Aprovado em', 'datetime-local', { dis: orc })]),
    h('div', { class: 'g', style: 'margin-top:12px' }, fx(c, 'outros', 'Deslocamento / outros', 'din', { dis: no('valores') }), fx(c, 'desconto', 'Desconto total', 'din', { dis: no('desconto'), dica: pode('desconto') ? '' : 'Seu perfil não concede desconto' }), fx(c, 'statusPgto', 'Status do pagamento', 'sel', { dis: pg, op: S.listas.statusPgto }), fx(c, 'formaPgto', 'Forma de pagamento', 'sel', { dis: pg, op: S.listas.formaPgto }), fx(c, 'sinal', 'Adiantamento / sinal', 'din', { dis: pg }), fx(c, 'sinalData', 'Data do adiantamento', 'date', { dis: pg })));
}
function sHist() { return secao('hist', 'Histórico de status', null, h('ol', { class: 'hist' }, [...E.os.historico].reverse().map(x => h('li', null, h('span', { class: 'num' }, dhBR(x.em)), h('div', null, h('b', null, S.etapas.find(e => e.id === x.para)?.nome || x.nome), ` por ${x.por}`))))); }
function fotos() {
  const o = E.os, trav = fechadaEd(o), g = (k, t, perm) => h('div', { class: 'album' }, h('h3', null, t, (o.arquivos[k] || []).length > 0 && h('span', { class: 'num' }, o.arquivos[k].length)), h('div', { class: 'fotos' }, (o.arquivos[k] || []).map((a, i) => { const u = `/api/os/${o.id}/arquivo/${k}/${a.id}`, img = h('img', { src: u, alt: `${t} ${i + 1}`, loading: 'lazy', onerror: () => img.replaceWith(`Documento ${i + 1}`) }); return h('a', { href: u, target: '_blank', rel: 'noopener' }, img); }), !trav && pode(perm) && h('label', null, h('span', null, 'Adicionar'), ic('camera'), h('input', { type: 'file', multiple: true, accept: 'image/*,application/pdf', 'aria-label': `Adicionar: ${t}`, onchange: ev => enviar(k, ev.target) })), (trav || !pode(perm)) && !(o.arquivos[k] || []).length && h('span', { style: 'color:var(--sub)' }, 'Nenhum arquivo')));
  $('#b-fotos').replaceChildren(secao('fotos', 'Fotos e documentos', null, h('div', { class: 'albuns' }, g('fotosEntrada', 'Entrada', 'fotos'), g('fotosProcesso', 'Processo', 'fotos'), g('fotosEntrega', 'Entrega', 'fotos'), g('laudoArq', 'Teste de bancada', 'laudo'), !semValor() && !semContato() && g('autorizacaoArq', 'Autorização do cliente', 'fotos'))));
  const nn = document.querySelector('[data-n=fotos]'); if (nn) nn.textContent = Object.values(o.arquivos).reduce((t, a) => t + a.length, 0) || '';
}
async function reduzir(f) {
  if (!/^image\/(jpeg|png|webp)/.test(f.type)) return [f, f.name];
  try { const b = await createImageBitmap(f), e = Math.min(1, 1800 / Math.max(b.width, b.height)), cv = h('canvas'); cv.width = Math.round(b.width * e); cv.height = Math.round(b.height * e); cv.getContext('2d').drawImage(b, 0, 0, cv.width, cv.height); const n = await new Promise(r => cv.toBlob(r, 'image/jpeg', .85)); if (n && n.size < f.size) return [n, f.name.replace(/\.\w+$/, '') + '.jpg']; } catch { /* envia o original */ }
  return [f, f.name];
}
async function enviar(k, inp) {
  const ed = E, arqs = [...inp.files], rot = inp.parentElement; inp.disabled = true; let n = 0;
  // Um por vez: o Bitrix regrava o campo inteiro a cada anexo.
  for (const f of arqs) { rot.firstElementChild.textContent = `Enviando ${++n} de ${arqs.length}`; try { const [b, nome] = await reduzir(f); if (b.size > 10 * 1024 * 1024) throw new Error(`${f.name}: acima de 10 MB.`); const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error(`${f.name}: não foi possível ler.`)); r.readAsDataURL(b); }); const os = await api('POST', `/api/os/${ed.os.id}/arquivo/${k}`, { nome, base64: b64 }); ed.os.arquivos = os.arquivos; ed.os.versao = os.versao; } catch (e) { avisar(e.message, true); } }
  if (E === ed) fotos();
}

async function gravar() {
  const o = E.os, ed = E, falta = conferir(); if (falta) { avisar(falta, true); return false; }
  const b = { versao: o.versao, chave: ed.chave, campos: o.campos, itens: o.itens, servicos: o.servicos, pecas: o.pecas, vendas: o.vendas, assignedById: o.assignedById || 0, contactId: o.contactId, companyId: o.companyId, semCrm: !!E.semCrm };
  const r = o.id ? await api('PUT', `/api/os/${o.id}`, b) : await api('POST', '/api/os', b);
  if (r.aviso) avisar(r.aviso, /^OS salva/.test(r.aviso));
  naLista(r); if (E === ed) { if (r.contactId !== o.contactId || r.companyId !== o.companyId) { ed.crm = null; ed.crmPedido = false; } ed.achou = null; ed.os = r; ed.sujo = false; } return true;
}
// Aponta o primeiro campo faltando, na tela, antes de enviar.
function conferir() {
  const o = E.os, marca = (k, l, campo, msg) => { if (E.guiado && !o.id && k in PASSO_DE && PASSO_DE[k] !== E.passo) irPasso(PASSO_DE[k], false); if (o.id) mostrarAba(ABA_DE[k]); if (l) { E.aberta[l.id] = true; bloco(k); } const el = document.querySelector(`${l ? '#l-' + l.id : '#s-' + k} [data-campo="${campo}"]`); el?.classList.add('ruim'); el?.focus(); el?.scrollIntoView({ block: 'center' }); return msg; };
  if (!o.campos.clienteNome?.trim()) return marca('cliente', null, 'clienteNome', 'Informe o cliente.');
  if (pode('itens')) for (const [i, l] of o.itens.entries()) { if (!l.tipo) return marca('itens', l, 'tipo', `Item ${i + 1}: escolha o tipo.`); if (SERIAL.includes(l.tipo) && !l.semSerie && !norm(l.serie)) return marca('itens', l, 'serie', `Item ${i + 1}: informe o número de série ou marque "Sem série visível".`); if (SERIAL.includes(l.tipo) && l.semSerie && (l.semSerieMotivo || '').trim().length < 3) return marca('itens', l, 'semSerieMotivo', `Item ${i + 1}: diga por que está sem série visível.`); }
  for (const [k, n] of [['servicos', 'Serviço'], ['pecas', 'Peça'], ['vendas', 'Venda']]) if (pode(k)) for (const [i, l] of o[k].entries()) { if (!l.descricao?.trim()) return marca(k, l, 'descricao', `${n} ${i + 1}: falta a descrição.`); for (const c of ['qtd', 'valor', 'desconto']) if (typeof l[c] === 'string' && l[c]) return marca(k, l, c, `${n} ${i + 1}: "${l[c]}" não é um número.`); if (k === 'pecas' && !l.produtoId && (l.avulsaMotivo || '').trim().length < 3) return marca(k, l, 'avulsaMotivo', `Peça ${i + 1}: justifique a peça fora do cadastro.`); }
  if (o.campos.orcAprovado && pode('orcamento') && !o.campos.orcPor?.trim()) return marca('valores', null, 'orcPor', 'Informe quem aprovou o orçamento.');
  return '';
}
const salvar = b => { const nova = !E.os.id; return ocupado(b, async () => { if (await gravar()) { avisar(nova ? `OS ${E.os.campos.numero} aberta.` : 'OS salva.'); const y = scrollY; if (nova) history.replaceState(null, '', '#os-' + E.os.id); editor(); scrollTo(0, nova ? 0 : y); } }).then(() => E && totais()); };
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's' && E) { e.preventDefault(); const b = document.querySelector('[data-salvar]'); if (b && !b.disabled) salvar(b); } });

function tarefa() {
  const o = E.os, c = o.campos, d = { responsavel: c.tecnico || '', titulo: `OS ${c.numero}: ${c.veiculo || c.clienteNome}`, prazo: c.previsao ? `${c.previsao}T17:00` : '', descricao: '' };
  const i = (k, r, el) => h('label', null, r, (el.addEventListener('input', () => { d[k] = el.value; }), el));
  modal('Criar tarefa no Bitrix', [i('responsavel', 'Quem vai executar', h('select', { value: d.responsavel }, h('option', { value: '' }, 'Selecione'), US().map(([v, n]) => h('option', { value: v }, n)))), i('titulo', 'Título', h('input', { value: d.titulo })), i('prazo', 'Prazo', h('input', { type: 'datetime-local', value: d.prazo })), i('descricao', 'Instruções', h('textarea', { placeholder: 'Os itens, séries e o defeito já vão junto' }))],
    f => h('button', { class: 'b p', type: 'button', onclick: ev => ocupado(ev.currentTarget, async () => { await api('POST', `/api/os/${o.id}/tarefa`, d); f(); avisar(`Tarefa criada para ${nomeU(d.responsavel)}.`); }) }, 'Criar tarefa'));
}

/* ---------- documentos ---------- */
function imprimir(tipo) {
  if (E.sujo) return avisar('Salve a OS antes de imprimir.', true);
  const o = E.os, c = o.campos, t = somar(), T = { recibo: 'Nota de recebimento', orcamento: 'Orçamento', laudo: 'Laudo técnico' }[tipo], ln = (r, v) => v ? h('div', null, h('b', null, r + ': '), v) : null;
  const tb = (cab, ls) => h('table', null, h('thead', null, h('tr', null, cab.map(x => h('th', { class: /^(Qtd|Valor|Total|Desc)/.test(x) ? 'd' : '' }, x)))), h('tbody', null, ls.map(l => h('tr', null, l.map((x, i) => h('td', { class: /^(Qtd|Valor|Total|Desc)/.test(cab[i]) ? 'd' : '' }, x || ''))))));
  const end = [[c.endRua, c.endNumero].filter(Boolean).join(', '), c.endBairro, [c.endCidade, c.endUf].filter(Boolean).join('/'), c.endCep].filter(Boolean).join(' · '), bl = (r, v) => v ? [h('h2', null, r), h('pre', null, v)] : null;
  const vl = l => brl(cent(l.qtd * l.valor) - (l.desconto || 0));
  const folha = h('article', { class: 'folha' }, h('div', { class: 'cab' }, h('div', { class: 'marca' }, h('img', { src: '/logo.webp', alt: 'Original Locações', width: 350, height: 128 }), h('div', null, h('h1', null, 'Quality Diesel'), T)), h('div', { class: 'd' }, h('h1', null, `OS ${c.numero}`), dhBR(tipo === 'recibo' ? c.entrada : agora()))),
    h('h2', null, 'Cliente'), h('div', { class: 'ln' }, ln('Nome', c.clienteNome), ln('CPF/CNPJ', c.cpfCnpj), ln('Telefone', c.telefone), ln('E-mail', c.email), ln('Endereço', end), ln('Quem autoriza', c.contatoResp), ln('Veículo', c.veiculo), tipo !== 'laudo' && ln('Previsão', dBR(c.previsao))),
    o.itens.length > 0 && [h('h2', null, 'Itens recebidos'), tipo === 'laudo' ? tb(['#', 'Item', 'Modelo', 'Nº de série', 'Resultado', 'Observação'], o.itens.map((l, i) => [i + 1, [l.tipo, l.marca].filter(Boolean).join(' '), l.modelo, l.serie || 'Sem série visível', l.resultado, l.laudo])) : tb(['#', 'Item', 'Modelo', 'Nº de série', 'Serviço', 'Estado na entrada'], o.itens.map((l, i) => [i + 1, [l.tipo, l.marca, l.descricao].filter(Boolean).join(' '), l.modelo, l.serie || 'Sem série visível', l.servico, l.estado]))],
    tipo !== 'laudo' && bl('Defeito informado pelo cliente', c.defeito), tipo === 'recibo' && [bl('Acessórios entregues', c.acessorios), bl('Observações', c.obsGerais)],
    tipo === 'orcamento' && [o.servicos.length > 0 && [h('h2', null, 'Mão de obra'), tb(['Serviço', 'Qtd', 'Valor unit.', 'Total'], o.servicos.map(l => [l.descricao, String(l.qtd), brl(l.valor), vl(l)]))], o.pecas.length > 0 && [h('h2', null, 'Peças'), tb(['Peça', 'Código', 'Qtd', 'Valor unit.', 'Total'], o.pecas.map(l => [l.descricao, l.codigo, String(l.qtd), brl(l.valor), vl(l)]))], o.vendas.length > 0 && [h('h2', null, 'Produtos'), tb(['Produto', 'Condição', 'Nº de série', 'Qtd', 'Valor unit.', 'Total'], o.vendas.map(l => [l.descricao, l.condicao, l.serie, String(l.qtd), brl(l.valor), vl(l)]))], h('table', { style: 'margin-top:14px' }, h('tbody', null, [Number(c.outros) > 0 && ['Deslocamento / outros', c.outros], Number(c.desconto) > 0 && ['Desconto', -c.desconto], ['Total', t.total], Number(c.sinal) > 0 && ['Adiantamento', -c.sinal], Number(c.sinal) > 0 && ['Restante', t.falta]].filter(Boolean).map(([n, v]) => h('tr', null, h('td', null, h('b', null, n)), h('td', { class: 'd' }, h('b', null, brl(v))))))), ln('Garantia', c.garantiaDias ? `${c.garantiaDias} dias a partir da entrega` : '')],
    tipo === 'laudo' && [bl('Laudo', c.laudo), bl('Valores medidos', c.valoresMedidos), bl('Recomendação', c.recomendacao), ln('Técnico', nomeU(c.tecnico))],
    tipo !== 'laudo' && h('div', { class: 'ass' }, h('div', null, tipo === 'recibo' ? 'Assinatura do cliente' : 'Autorizo o serviço (cliente)'), h('div', null, 'Quality Diesel')));
  const f = modal(T, null, null, h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': T, style: 'width:min(820px,100%)' }, h('div', { class: 'acoesimp' }, h('button', { class: 'b', type: 'button', onclick: () => f() }, 'Fechar'), !semContato() && pode('cliente') && h('button', { class: 'b', type: 'button', onclick: () => enviarPdf(tipo) }, ic('zap'), 'Enviar no WhatsApp'), h('button', { class: 'b p', type: 'button', onclick: () => { const n = document.title; document.title = `${T} - OS ${c.numero}`; print(); document.title = n; } }, 'Imprimir ou salvar PDF')), folha));
}

/* ---------- relatórios e configurações ---------- */
async function relatorios() {
  const hoje = agora().slice(0, 10), mes = hoje.slice(0, 8) + '01', menos = (d, n) => new Date(Date.parse(d) - n * 864e5).toISOString().slice(0, 10), fimAnt = menos(mes, 1), p = relatorios.p ||= { de: mes, ate: hoje }, n = ++seq;
  const PER = [['Este mês', mes, hoje], ['Mês passado', fimAnt.slice(0, 8) + '01', fimAnt], ['30 dias', menos(hoje, 29), hoje], ['Este ano', hoje.slice(0, 5) + '01-01', hoje]];
  const topoR = (...x) => cabeca('Relatórios', `OS com entrada de ${dBR(p.de)} a ${dBR(p.ate)}`, [h('div', { class: 'seg', role: 'group', 'aria-label': 'Período' }, PER.map(([t, de, ate]) => h('button', { type: 'button', 'aria-pressed': String(p.de === de && p.ate === ate), onclick: () => { p.de = de; p.ate = ate; relatorios(); } }, t))), h('div', { class: 'periodo' }, ['de', 'ate'].map((k, i) => [i ? h('span', null, 'até') : '', h('input', { type: 'date', 'aria-label': k === 'de' ? 'Entrada de' : 'Entrada até', value: p[k], onchange: e => { if (e.target.value) { p[k] = e.target.value; relatorios(); } } })]))], ...x);
  $('#tela').replaceChildren(topoR(), h('p', { class: 'vazio' }, 'Calculando…'));
  try {
    const [r, l] = await Promise.all([api('GET', `/api/relatorios?de=${p.de}&ate=${p.ate}`), api('GET', '/api/os?q=')]); if (n !== seq || tela !== 'relatorios' || E) return;
    // `v` desenha a barra de cada linha; o número continua escrito ao lado, a barra só ajuda a comparar.
    const tb = (t, cab, ls, { dir = 1, v } = {}) => { const mx = Math.max(...(v || []), 0); return h('section', { class: 'sec' }, h('h2', null, t), ls.length ? h('div', { style: 'overflow-x:auto' }, h('table', null, h('thead', null, h('tr', null, cab.map((x, i) => h('th', { class: i >= dir ? 'd' : '' }, x)))), h('tbody', null, ls.map((x, k) => h('tr', null, x.map((y, i) => h('td', { class: i >= dir ? 'd num' : '' }, y, !i && mx > 0 && h('i', { class: 'br', 'aria-hidden': 'true', style: `width:${v[k] > 0 ? Math.max(2, v[k] / mx * 100) : 0}%` })))))))) : h('p', { class: 'nada' }, 'Nada no período.')); };
    const em30 = new Date(Date.parse(hoje) + 30 * 864e5).toISOString().slice(0, 10), hr = v => v >= 48 ? `${(v / 24).toFixed(1).replace('.', ',')} dias` : `${v.toFixed(1).replace('.', ',')} h`, ab = o => h('button', { class: 'b s', type: 'button', onclick: () => abrir(o.id) }, `OS ${o.campos.numero || o.id}`);
    const pr = l.lista.filter(o => etapa(o.stageId).papel === 'pronto'), gv = l.lista.filter(o => o.campos.garantiaAte >= hoje && o.campos.garantiaAte <= em30), no = d => d && d.slice(0, 10) >= p.de && d.slice(0, 10) <= p.ate;
    const recusou = o => ['devolvida', 'devolucao'].includes(etapa(o.stageId).papel), val = l.lista.filter(o => etapa(o.stageId).papel !== 'cancelada'), rec = val.filter(o => no(o.campos.entrada)), ent = val.filter(o => etapa(o.stageId).papel === 'entregue' && no(o.campos.saida)), soma = a => a.reduce((t, o) => t + o.campos.total, 0), ret = rec.filter(o => o.campos.retorno).length, com = rec.filter(o => o.campos.total > 0 && !recusou(o));
    const k = (q, t, sub) => h('div', null, h('b', { class: 'num' }, q), h('span', null, t), h('small', null, sub));
    const te = r.tecnicos.sort((a, b) => b.valor - a.valor), ve = r.vendas.sort((a, b) => b.valor - a.valor), st = S.etapas.map(e => [e, l.lista.filter(o => o.stageId === e.id)]).filter(x => x[1].length);
    $('#tela').replaceChildren(topoR(h('div', { class: 'numeros' }, k(rec.length, rec.length === 1 ? 'OS recebida' : 'OS recebidas', `${brl(soma(com))} sem as recusadas`), k(ent.length, ent.length === 1 ? 'OS entregue' : 'OS entregues', brl(soma(ent))), k(brl(com.length ? soma(com) / com.length : 0), 'por OS, em média', 'das recebidas com valor'), k(ret, ret === 1 ? 'retorno' : 'retornos', rec.length ? `${Math.round(ret / rec.length * 100)}% das recebidas` : 'no período'))),
      r.cortada ? h('p', { class: 'nota' }, 'Calculado sobre as 2.000 OS mais recentes.') : '', h('div', { class: 'rel' },
        tb('Produção por técnico (serviços autorizados)', ['Técnico', 'Serviços', 'Horas', 'Valor'], te.map(t => [nomeU(t.id) || 'Sem técnico', String(t.servicos), t.horas.toFixed(1).replace('.', ','), brl(t.valor)]), { v: te.map(t => t.valor) }), tb('Tempo médio por etapa', ['Etapa', 'Passagens', 'Média'], r.tempo.map(t => [t.nome, String(t.n), hr(t.horas)]), { v: r.tempo.map(t => t.horas) }),
        tb('OS por status (hoje)', ['Status', 'OS', 'Valor'], st.map(([e, x]) => [h('span', { class: 'st', cor: e.cor }, h('i'), e.nome), String(x.length), brl(soma(x))]), { v: st.map(x => x[1].length) }), tb('Vendas por produto', ['Produto', 'Séries', 'Qtd', 'Valor'], ve.map(v => [v.nome, v.series.join(', '), String(v.qtd), brl(v.valor)]), { dir: 2, v: ve.map(v => v.valor) }),
        tb('Prontas não retiradas', ['OS', 'Cliente', 'Pronta há'], pr.map(o => { const d = dias(o.campos.pronto || o.movida); return [ab(o), o.campos.clienteNome, d < 1 ? 'hoje' : `${d} ${d === 1 ? 'dia' : 'dias'}`]; }), { dir: 2 }), tb('Garantias vencendo em 30 dias', ['OS', 'Cliente', 'Vence em'], gv.map(o => [ab(o), o.campos.clienteNome, dBR(o.campos.garantiaAte)]), { dir: 2 })));
  } catch (e) { if (n === seq) $('#tela').replaceChildren(topoR(), h('p', { class: 'vazio' }, e.message)); }
}
async function configurar() {
  $('#tela').replaceChildren(h('p', { class: 'vazio' }, 'Carregando…'));
  let c; try { c = await api('GET', '/api/config'); } catch (e) { return $('#tela').replaceChildren(h('p', { class: 'vazio' }, e.message)); }
  if (tela !== 'config' || E) return;
  let proxima = c.proximaOs;
  // Envia só o que mudou nesta tela: salvar daqui não desfaz o que outro administrador mudou enquanto isso.
  const foto = () => structuredClone({ perfis: c.perfis, diasParada: Number(c.diasParada), alertaParada: c.alertaParada, tarefaPronto: c.tarefaPronto, tarefaTecnico: c.tarefaTecnico, autoAutorizar: c.autoAutorizar, funilAbre: c.funilAbre, ia: c.ia, tecnicos: c.tecnicos, resumoPara: c.resumoPara, resumoAtivo: c.resumoAtivo, resumoHora: c.resumoHora, avisaResposta: c.avisaResposta });
  let antes = foto();
  const mudancas = () => { const { perfis, ...x } = foto(), r = Object.fromEntries(Object.entries(x).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(antes[k]))), p = Object.fromEntries([...new Set([...Object.keys(perfis), ...Object.keys(antes.perfis)])].filter(i => (perfis[i] || 'sem') !== (antes.perfis[i] || 'sem')).map(i => [i, perfis[i] || 'sem'])); return Object.keys(p).length ? { ...r, mudaPerfis: p } : r; };
  const doBitrix = u => c.visitas[u.id]?.admin === true, plano = h('div'), sel = u => h('select', { 'aria-label': `Perfil de ${u.nome}`, value: c.perfis[u.id] || 'sem', class: c.perfis[u.id] || doBitrix(u) ? '' : 'sem', onchange: e => { c.perfis[u.id] = e.target.value; e.target.classList.toggle('sem', e.target.value === 'sem' && !doBitrix(u)); contar(); pintaPerfis(); } }, c.papeis.map(p => h('option', { value: p.id }, p.id === 'sem' && doBitrix(u) ? 'Administrador do Bitrix' : p.nome)));
  const mostra = (r, fez) => { const erros = r.plano.filter(p => p.ok === false); plano.replaceChildren(h('p', { class: `nota ${erros.length ? 'e' : 'i'}` }, !r.plano.length ? 'O SPA está completo: todos os campos e etapas existem.' : fez ? `${r.plano.length - erros.length} de ${r.plano.length} passos concluídos.` : `${r.plano.length} passos para preparar “${r.nome}”. Nada existente é apagado.`), r.sobras.length ? h('p', { class: 'nota' }, `Etapas que já existiam e continuam no funil: ${r.sobras.join(', ')}. Remova pelo Bitrix se não forem usadas.`) : '', h('ul', { style: 'max-height:260px;overflow:auto;padding-left:18px;margin:0' }, (erros.length ? erros : r.plano).map(p => h('li', null, p.txt, p.erro ? ` — ${p.erro}` : '')))); };
  const rodar = (b, aplicar) => ocupado(b, async () => { const r = await api('POST', '/api/setup', { aplicar }); mostra(r, aplicar); if (aplicar) S = await api('GET', '/api/inicio'); });
  const chk = (k, t, dica) => h('label', { class: 'chk op' }, h('input', { type: 'checkbox', checked: c[k], 'data-auto': k, onchange: e => { c[k] = e.target.checked; } }), h('span', null, t, dica && h('small', null, dica))), qtd = h('small'), contar = () => { const n = S.usuarios.filter(u => c.perfis[u.id] && c.perfis[u.id] !== 'sem' || doBitrix(u)).length; qtd.textContent = `${n} de ${S.usuarios.length} com acesso`; };
  const aviso = h('small', { id: 'sujo', role: 'status' }, 'Tudo salvo'), marca = v => { aviso.textContent = v ? 'Há alterações para salvar' : 'Tudo salvo'; aviso.classList.toggle('sim', v); };
  const salva = h('button', { class: 'b p', type: 'button', 'data-t': 'Salvando…', onclick: ev => ocupado(ev.currentTarget, async () => { const rs = await api('PUT', '/api/config', { ...mudancas(), ...(c.canalNovo !== undefined ? { canal: c.canalNovo } : {}), ...(+c.proximaOs !== proxima ? { proximaOs: Number(c.proximaOs) } : {}) }); antes = foto(); marca(false); pintaAcessos(rs.acessos); proxima = +c.proximaOs; S = await api('GET', '/api/inicio'); avisar('Configurações salvas.'); }) }, 'Salvar');
  // Quem já entra ou é do laboratório vem primeiro: são quase 50 pessoas no Bitrix, e a oficina é pequena.
  const peso = u => (c.perfis[u.id] || doBitrix(u) ? 0 : c.tecnicos.includes(u.id) ? 1 : 2), gente = [...S.usuarios].sort((a, b) => peso(a) - peso(b) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const visto = u => { const v = c.visitas[u.id]; return v && (v.em.slice(0, 10) === agora().slice(0, 10) ? `entrou hoje, ${v.em.slice(11)}` : `entrou em ${dBR(v.em)}`); };
  const time = h('ul', { class: 'time' }), nada = h('p', { class: 'nada', hidden: true }, 'Ninguém com esse filtro.');
  const pintaTime = () => { time.replaceChildren(...gente.map(u => h('li', { 'data-n': norm(`${u.nome} ${u.cargo || ''}`), 'data-u': u.id }, h('span', { class: 'quem' }, h('i', { 'aria-hidden': 'true' }, iniciais(u.nome)), h('span', null, h('b', null, u.nome), h('small', null, [u.externo && 'Usuário externo', u.cargo, visto(u)].filter(Boolean).join(' · ')))), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: c.tecnicos.includes(u.id), 'data-lab': u.id, onchange: e => { c.tecnicos = c.tecnicos.filter(x => x !== u.id).concat(e.target.checked ? u.id : []); } }), 'Laboratório'), sel(u)))); filtra(); };
  const acha = h('input', { type: 'search', placeholder: 'Nome ou cargo', 'aria-label': 'Procurar pessoa', oninput: ev => { ev.stopPropagation(); filtra(); }, onchange: ev => ev.stopPropagation() });
  const quais = h('select', { 'aria-label': 'Filtrar por perfil', oninput: ev => ev.stopPropagation(), onchange: ev => { ev.stopPropagation(); filtra(); } });
  const filtra = () => { const q = norm(acha.value), f = quais.value; let n = 0; for (const li of time.children) { const id = li.dataset.u, p = c.perfis[id] || 'sem', ad = doBitrix({ id }); li.hidden = !li.dataset.n.includes(q) || !!f && !(f === 'com' ? p !== 'sem' || ad : f === 'sem' ? p === 'sem' && !ad : p === f || f === 'admin' && ad); n += !li.hidden; } nada.hidden = n > 0; };
  const pintaQuais = () => { const v = quais.value; quais.replaceChildren(h('option', { value: '' }, 'Todos os usuários'), h('option', { value: 'com' }, 'Com acesso'), h('option', { value: 'sem' }, 'Sem acesso'), ...c.papeis.filter(p => p.id !== 'sem').map(p => h('option', { value: p.id }, p.nome))); quais.value = v; if (quais.selectedIndex < 0) quais.value = ''; };
  const acessos = h('div'), pintaAcessos = l => acessos.replaceChildren(l?.length ? h('ol', { class: 'hist' }, l.map(a => h('li', null, h('span', { class: 'num' }, dhBR(a.em)), h('div', null, h('b', null, a.perfil ? `Perfil ${a.nome}` : a.nome), a.perfil ? `: ${a.texto}, por ${a.por}` : `: ${a.de} → ${a.para}, por ${a.por}`)))) : h('p', { class: 'nada' }, 'Nenhuma mudança registrada ainda.')); pintaAcessos(c.acessos);
  // Perfis: um cartão para cada um, com quantas pessoas usam; clicar abre as permissões.
  const usam = p => S.usuarios.filter(u => (c.perfis[u.id] || 'sem') === p.id || p.id === 'admin' && doBitrix(u)), cartoes = h('div', { class: 'perfis' });
  const resumoP = p => (p.fixo ? 'Acesso total, inclusive a estas configurações' : [p.pode.includes('criar') ? 'Abre OS' : p.pode.some(a => !['verValores', 'verContato', 'relatorios'].includes(a)) ? 'Trabalha nas OS existentes' : 'Só consulta', p.pode.includes('verValores') ? 'vê valores' : 'não vê valores', p.pode.includes('verContato') ? 'vê contato do cliente' : 'não vê contato do cliente', p.pode.includes('laudo') && 'preenche laudo', p.pode.includes('pagamento') && 'registra pagamento'].filter(Boolean).join(', '));
  const pintaPerfis = () => cartoes.replaceChildren(...c.papeis.filter(p => p.id !== 'sem').map(p => { const n = usam(p).length; return h('button', { type: 'button', 'data-p': p.id, onclick: () => editarPerfil(p) }, h('b', null, p.nome), h('small', null, resumoP(p)), h('span', { class: `tag ${n ? 'i' : ''}` }, n === 0 ? 'Ninguém usa' : n === 1 ? '1 pessoa' : `${n} pessoas`), p.ajustado && h('span', { class: 'tag' }, 'Ajustado')); }));
  const recebe = async r => { c.papeis = r.papeis; pintaAcessos(r.acessos); pintaQuais(); pintaTime(); pintaPerfis(); S = await api('GET', '/api/inicio'); };
  function editarPerfil(p) {
    const novo = !p, base = c.papeis.filter(x => x.id !== 'sem' && x.id !== 'admin'), tem = new Set(p ? p.pode : []), itens = c.acoes.flatMap(g => g.itens), cx = new Map(), nome = h('input', { value: p?.nome || '', maxlength: 40, disabled: !!p?.fixo, placeholder: 'Ex.: Recepção' });
    const pinta = () => cx.forEach((el, id) => { el.checked = tem.has(id); });
    const liga = id => { if (tem.has(id)) return; tem.add(id); (itens.find(a => a.id === id).exige || []).forEach(liga); }, desliga = id => { if (!tem.delete(id)) return; itens.filter(a => a.exige?.includes(id)).forEach(a => desliga(a.id)); };
    const grupo = g => h('fieldset', null, h('legend', null, g.grupo), g.itens.map(a => { const el = h('input', { type: 'checkbox', disabled: !!p?.fixo, 'data-acao': a.id, onchange: () => { (el.checked ? liga : desliga)(a.id); pinta(); } }); cx.set(a.id, el); return h('label', { class: 'chk op' }, el, h('span', null, a.nome, a.dica && h('small', null, a.dica))); }));
    const quem = p ? usam(p) : [], sai = p && !p.fixo && (p.ajustado || !p.fabrica);
    const corpo = h('div', { class: 'perms' }, p?.fixo ? h('p', { class: 'nota i' }, 'O administrador sempre pode tudo. Quem é administrador no Bitrix entra aqui com este perfil.') : h('div', { class: 'duo' }, h('label', null, 'Nome do perfil', nome), novo && h('label', null, 'Começar a partir de', h('select', { onchange: e => { tem.clear(); (base.find(x => x.id === e.target.value)?.pode || []).forEach(a => tem.add(a)); pinta(); } }, h('option', { value: '' }, 'Nenhuma permissão'), base.map(x => h('option', { value: x.id }, x.nome))))), h('div', { class: 'grupos' }, c.acoes.map(grupo)), quem.length > 0 && h('p', { class: 'expl' }, h('b', null, 'Quem usa: '), quem.map(u => u.nome).join(', '))); pinta();
    modal(novo ? 'Novo perfil' : `Perfil ${p.nome}`, corpo, f => (p?.fixo ? '' : [sai && h('button', { class: 'b x', type: 'button', 'data-t': 'Aguarde…', onclick: ev => { const b = ev.currentTarget; if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = p.fabrica ? 'Confirmar: voltar ao padrão' : 'Confirmar exclusão'; return; } ocupado(b, async () => { await recebe(await api('POST', `/api/papeis/${p.id}/apagar`)); f(); avisar(p.fabrica ? 'Perfil de volta ao padrão.' : 'Perfil excluído.'); }); } }, p.fabrica ? 'Voltar ao padrão' : 'Excluir perfil'),
      h('button', { class: 'b p', type: 'button', 'data-t': 'Salvando…', onclick: ev => ocupado(ev.currentTarget, async () => { await recebe(await api('POST', '/api/papeis', { ...(p ? { id: p.id } : {}), nome: nome.value, pode: [...tem] })); f(); avisar(novo ? 'Perfil criado. Agora escolha quem vai usá-lo.' : 'Perfil salvo e já valendo. Quem está com o app aberto vê a tela nova ao recarregar.'); }) }, novo ? 'Criar perfil' : 'Salvar perfil')]));
  }
  pintaQuais(); pintaTime(); pintaPerfis();
  const partes = [['usuarios', 'Usuários', h('section', { class: 'sec' }, h('header', null, h('div', null, h('h2', null, 'Usuários do Bitrix'), qtd), h('div', { class: 'achar' }, quais, acha)), h('p', { class: 'expl' }, 'Escolha o perfil de cada pessoa e clique em Salvar. Sem perfil, ninguém entra. Marque “Laboratório” em quem executa o serviço.'), time, nada)],
    ['perfis', 'Perfis', h('section', { class: 'sec' }, h('header', null, h('div', null, h('h2', null, 'Perfis de acesso'), h('small', null, 'O que cada perfil vê e faz')), h('button', { class: 'b', type: 'button', onclick: () => editarPerfil() }, ic('soma'), 'Novo perfil')), cartoes)],
    ['mudancas', 'Mudanças', h('section', { class: 'sec' }, h('h2', null, 'Mudanças de acesso'), acessos)]];
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Controle de acesso' }, partes.map(([k, t]) => h('button', { type: 'button', 'data-sub': k, onclick: () => mostraParte(k) }, t))), mostraParte = k => { configurar.parte = k; partes.forEach(([x, , el]) => { el.hidden = x !== k; }); for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.sub === k)); };
  mostraParte(configurar.parte || 'usuarios');
  const X = configInteligente(c, chk), P = {
    equipe: ['Usuários e perfis', [seg, partes.map(x => x[2])]],
    auto: ['Automações', [h('section', { class: 'sec' }, h('h2', null, 'Tarefas e etapas'), chk('funilAbre', 'Abrir OS pelo funil Quality', 'Quando o card chegar na etapa “Abertura de OS”'), chk('tarefaTecnico', 'Criar tarefa para o técnico', 'Quando ele for definido na OS'), chk('tarefaPronto', 'Criar tarefa “avisar cliente”', 'Quando a OS ficar pronta'), chk('autoAutorizar', 'Mover a OS para “Autorizado”', 'Quando o orçamento for aprovado')),
      h('section', { class: 'sec' }, h('h2', null, 'OS parada'), chk('alertaParada', 'Avisar o responsável quando a OS ficar parada'), h('label', { class: 'f curto' }, h('span', null, 'Dias sem mudar de status'), h('input', { type: 'number', min: 1, max: 90, value: c.diasParada, oninput: e => { c.diasParada = e.target.value; } }))), X.resumo]],
    zap: ['WhatsApp e IA', [X.zap, h('section', { class: 'sec' }, h('h2', null, 'Inteligência artificial'), !c.iaPronta ? h('p', { class: 'nota' }, 'A chave de IA não está no servidor.') : [chk('ia', 'Usar a IA do Bitrix no app'), c.iaUso === null ? h('p', { class: 'expl' }, 'Não foi possível consultar a cota agora.') : [h('p', { class: 'expl' }, `${c.iaUso}% da cota mensal da empresa já usada.`), h('div', { class: 'medidor' }, h('i', { style: `width:${Math.min(100, Math.max(0, Number(c.iaUso) || 0))}%` }))]])]],
    preco: ['Preços e número', [X.precos, h('section', { class: 'sec' }, h('h2', null, 'Numeração'), h('label', { class: 'f curto' }, h('span', null, 'Número da próxima OS'), h('input', { type: 'number', min: proxima, value: c.proximaOs, oninput: e => { c.proximaOs = e.target.value; } })), h('p', { class: 'expl' }, 'Aumente para continuar a sequência do sistema antigo. Não dá para voltar.'))]],
    bitrix: ['Bitrix', [h('section', { class: 'sec' }, h('h2', null, 'Status e campos no Bitrix'), h('p', { class: 'expl' }, 'Para criar, renomear ou reordenar status, use as configurações do funil no Bitrix. O app acompanha.'), h('div', { class: 'tags', style: 'margin-bottom:12px' }, h('button', { class: 'b', type: 'button', onclick: ev => rodar(ev.currentTarget, false) }, 'Conferir SPA'), h('button', { class: 'b', type: 'button', 'data-t': 'Preparando…', onclick: ev => rodar(ev.currentTarget, true) }, 'Preparar SPA')), plano)]] };
  const ks = Object.keys(P), vai = k => { configurar.aba = k; for (const b of guia.children) { const on = b.dataset.g === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; } for (const x of corpo.children) x.hidden = x.dataset.g !== k; };
  const guia = h('div', { class: 'guias', role: 'tablist', 'aria-label': 'Assuntos', onkeydown: e => { const i = ks.indexOf(configurar.aba), n = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); vai(ks[(n + ks.length) % ks.length]); guia.querySelector('[aria-selected=true]').focus(); } }, ks.map(k => h('button', { type: 'button', role: 'tab', 'data-g': k, id: 'g-' + k, 'aria-controls': 'p-' + k, onclick: () => vai(k) }, P[k][0])));
  const corpo = h('div', { class: 'cfg', oninput: () => marca(true), onchange: () => marca(true) }, ks.map(k => folhaAba(k, P[k][1])));
  contar(); $('#tela').replaceChildren(cabeca('Configurações', 'Controle de acesso, automações, WhatsApp, preços e numeração'), h('div', { class: 'faixa-g cfgs' }, guia, h('div', { class: 'gsalva' }, aviso, salva)), corpo); vai(S.faltam ? 'bitrix' : configurar.aba || 'equipe');
}

(async () => {
  // As duas primeiras leituras saem juntas.
  if (!/^#(os-|conv|assi|conf|rela)/.test(location.hash)) { adiantada = api('GET', '/api/os?q='); adiantada.catch(() => {}); }
  try { S = await api('GET', '/api/inicio'); } catch (e) { return $('#tela').replaceChildren(h('div', { class: 'vazio' }, h('p', null, e.message), h('button', { class: 'b', type: 'button', onclick: () => location.reload() }, 'Tentar de novo'))); }
  const m = location.hash.slice(1); if (S.faltam) adiantada = null; if (S.faltam && pode('config')) return ir('config');
  if (/^os-\d+$/.test(m)) { topo(); return abrir(m.slice(3)); }
  ir(['lista', 'relatorios', 'config', 'conversas', 'assistente'].includes(m) && (m === 'lista' || pode({ conversas: 'cliente', assistente: 'status' }[m] || m)) ? m : 'quadro');
  setInterval(() => { if (!E && !arrastando && !document.hidden && ['quadro', 'lista'].includes(tela) && !$('#camada').childElementCount && !document.activeElement?.closest?.('.barra')) carregar(true); }, 60000);
})();
