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
const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dBR = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
const dhBR = s => s ? `${dBR(s)} ${s.slice(11, 16)}` : '';
const cent = v => Math.round((Number(v) || 0) * 100 + 1e-6) / 100;
const agora = () => new Date(Date.now() - 108e5).toISOString().slice(0, 16);
const dias = s => s ? Math.floor((Date.parse(agora() + 'Z') - Date.parse(s.slice(0, 16) + 'Z')) / 864e5) : 0;
const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const novoId = () => { const a = crypto.getRandomValues(new Uint8Array(16)); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };

let S = null, tela = 'quadro', dados = null, F = { tecnico: '', resp: '', prioridade: '', etapa: '', extra: '', de: '', ate: '' }, busca = '', E = null, seq = 0, arrastando = false;

function avisar(msg, erro) { const d = h('div', { class: erro ? 'e' : '' }, msg); $('#avisos').append(d); setTimeout(() => d.remove(), erro ? 9000 : 4000); }
async function api(met, url, corpo) {
  let r; try { r = await fetch(url, { method: met, headers: corpo ? { 'Content-Type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined }); } catch { throw new Error('Sem conexão com o servidor. O que você digitou continua na tela.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.erro || 'O servidor não respondeu como esperado. Tente de novo.'), { status: r.status });
  return j;
}
const pode = a => S.eu.pode.includes(a);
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
  const aba = (id, t) => h('button', { type: 'button', 'aria-current': tela === id && !E ? 'page' : null, onclick: () => sair(() => ir(id)) }, t);
  let tm;
  $('#topo').replaceChildren(
    h('button', { class: 'logo', type: 'button', onclick: () => sair(() => ir('quadro')) }, h('img', { src: '/icon.svg', alt: '' }), 'OS Quality'),
    h('nav', { class: 'abas', 'aria-label': 'Telas' }, aba('quadro', 'Quadro'), aba('lista', 'Lista'), pode('relatorios') && aba('relatorios', 'Relatórios'), pode('config') && aba('config', 'Configurações')),
    h('form', { class: 'busca', role: 'search', onsubmit: e => e.preventDefault() }, h('input', { type: 'search', value: busca, 'aria-label': 'Buscar OS', placeholder: 'Nº de série, OS, cliente, modelo ou veículo', oninput: e => { clearTimeout(tm); const v = e.target.value; tm = setTimeout(() => sair(() => { busca = v; E = null; if (tela !== 'quadro') tela = 'lista'; if (busca) tela = 'lista'; carregar(true); }), 350); } })),
    pode('criar') && h('button', { class: 'b p', type: 'button', onclick: () => sair(() => abrirNova()) }, 'Nova OS'));
}
function ir(t) { if (busca && t !== 'lista') { busca = ''; dados = null; } tela = t; E = null; history.replaceState(null, '', '#' + t); topo(); if (t === 'relatorios') relatorios(); else if (t === 'config') configurar(); else carregar(); }

/* ---------- quadro e lista ---------- */
async function carregar(manterFoco) {
  const n = ++seq; if (!manterFoco) topo();
  if (!dados) $('#tela').replaceChildren(h('p', { class: 'vazio' }, 'Carregando as OS…'));
  try { const d = await api('GET', `/api/os?q=${encodeURIComponent(busca)}`); if (n !== seq || E || !['quadro', 'lista'].includes(tela)) return; dados = d; pintar(); }
  catch (e) { if (n === seq && !E) $('#tela').replaceChildren(h('div', { class: 'vazio' }, h('p', null, e.message), h('button', { class: 'b', type: 'button', onclick: () => carregar() }, 'Tentar de novo'))); }
}
const parada = o => { const e = etapa(o.stageId), d = dias(o.campos.statusDesde || o.movida); return !e.fechada && d >= S.diasParada ? d : 0; };
const atrasada = o => !etapa(o.stageId).fechada && !o.campos.pronto && o.campos.previsao && o.campos.previsao < agora().slice(0, 10);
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
function selos(o) {
  const c = o.campos, p = parada(o), r = [];
  if (c.prioridade === 'Urgente' || c.prioridade === 'Alta') r.push(h('span', { class: `tag ${c.prioridade === 'Urgente' ? 'e' : 'a'}` }, c.prioridade));
  if (atrasada(o)) r.push(h('span', { class: 'tag e' }, 'Atrasada')); if (p) r.push(h('span', { class: 'tag a' }, `Parada há ${p} ${p === 1 ? 'dia' : 'dias'}`));
  if (c.retorno) r.push(h('span', { class: 'tag i' }, 'Retorno')); return r;
}
function pintar() {
  const l = filtradas(), sel = (k, t, op) => h('select', { 'aria-label': t, value: F[k] || '', onchange: e => { F[k] = e.target.value; pintar(); } }, h('option', { value: '' }, t), op.map(([v, n]) => h('option', { value: v }, n)));
  const us = f => S.usuarios.filter(u => dados.lista.some(o => f(o) === u.id)).map(u => [u.id, u.nome]);
  const abertas = l.filter(o => !etapa(o.stageId).fechada), corte = F.extra || F.de || F.ate || busca;
  const barra = h('div', { class: 'barra' }, h('h1', null, busca ? `Resultado para “${busca}”` : tela === 'quadro' ? 'Quadro de OS' : 'Lista de OS'),
    sel('tecnico', 'Todos os técnicos', us(o => o.campos.tecnico)), sel('resp', 'Todos os responsáveis', us(o => o.assignedById)), sel('prioridade', 'Toda prioridade', S.listas.prioridade.map(x => [x, x])), tela === 'lista' && sel('etapa', 'Todos os status', S.etapas.map(e => [e.id, e.nome])),
    sel('extra', 'Todas as situações', [['abertas', 'Em aberto'], ['paradas', `Paradas há ${S.diasParada}+ dias`], ['atrasadas', 'Atrasadas'], ['prontas', 'Prontas não retiradas'], ['garantia', 'Garantia vigente'], ['vencendo', 'Garantia vence em 30 dias'], ['retorno', 'Retornos']]),
    tela === 'lista' && [sel('base', 'Período de entrada', [['pronto', 'Período de pronto'], ['saida', 'Período de saída']]), h('input', { type: 'date', 'aria-label': 'De', value: F.de, onchange: e => { F.de = e.target.value; pintar(); } }), h('input', { type: 'date', 'aria-label': 'Até', value: F.ate, onchange: e => { F.ate = e.target.value; pintar(); } })]);
  const n = (v, t) => h('div', null, h('b', { class: 'num' }, v), h('span', null, t));
  const res = h('div', { class: 'resumo' }, n(abertas.length, 'em aberto'), n(brl(abertas.reduce((t, o) => t + o.campos.total, 0)), 'somam as abertas'), n(abertas.filter(atrasada).length, 'atrasadas'), n(abertas.filter(parada).length, 'paradas'), n(abertas.filter(o => etapa(o.stageId).papel === 'pronto').length, 'prontas para retirar'));
  let corpo;
  if (!dados.lista.length) corpo = h('div', { class: 'vazio' }, h('p', null, busca ? 'Nenhuma OS encontrada com esse termo.' : 'Nenhuma OS ainda. A primeira aparece aqui assim que for aberta.'), !busca && pode('criar') && h('button', { class: 'b p', type: 'button', onclick: () => abrirNova() }, 'Abrir a primeira OS'));
  else if (tela === 'quadro') corpo = quadro(l, corte); else corpo = lista(l);
  const rol = $('.quadro')?.scrollLeft || 0;
  $('#tela').replaceChildren(barra, res, dados.cortada ? h('p', { class: 'nota' }, 'Mostrando as 2.000 OS mais recentes. Use a busca para achar as mais antigas.') : '', dados.ruins?.length ? h('p', { class: 'nota e' }, `Não foi possível ler: OS ${dados.ruins.join(', ')}.`) : '', corpo);
  if ($('.quadro')) $('.quadro').scrollLeft = rol;
}
function quadro(l, corte) {
  const lim = 40;
  return h('div', { class: 'quadro' }, S.etapas.map(e => {
    // Encerradas antigas ficam na Lista; o quadro mostra os últimos 30 dias.
    const os = l.filter(o => o.stageId === e.id && (corte || !e.fechada || dias(o.campos.statusDesde || o.movida) <= 30));
    const col = h('section', { class: `col${os.length ? '' : ' vaz'}`, cor: e.cor, 'aria-label': e.nome,
      ondragover: ev => { if (pode('status')) { ev.preventDefault(); col.classList.add('sobre'); } }, ondragleave: ev => { if (!col.contains(ev.relatedTarget)) col.classList.remove('sobre'); },
      ondrop: ev => { ev.preventDefault(); col.classList.remove('sobre'); const o = dados.lista.find(x => x.id === +ev.dataTransfer.getData('text/plain')); if (o && o.stageId !== e.id) mover(o, e.id); } },
    h('header', null, e.nome, h('span', { class: 'num' }, os.length)), h('div', null, os.slice(0, lim).map(o => cartao(o)), os.length > lim && h('button', { class: 'b s', type: 'button', onclick: () => { F.etapa = e.id; ir('lista'); } }, `Ver mais ${os.length - lim} na lista`)));
    return col;
  }));
}
const primeira = t => String(t || '').split('\n').map(x => x.replace(/^\d+\. /, '')).filter(Boolean).join(', ');
function cartao(o) {
  const c = o.campos, s = selos(o);
  return h('button', { class: 'card', type: 'button', draggable: pode('status') ? 'true' : null, ondragstart: ev => { arrastando = true; ev.dataTransfer.setData('text/plain', String(o.id)); }, ondragend: () => { arrastando = false; }, onclick: () => abrir(o.id) },
    h('div', { class: 'l' }, h('span', { class: 'n num' }, `OS ${c.numero || o.id}`), c.previsao && h('span', { class: 'n num' }, `para ${dBR(c.previsao).slice(0, 5)}`)), h('strong', null, c.clienteNome || 'Sem cliente'), (c.veiculo || c.itensTxt) && h('small', null, [c.veiculo, primeira(c.itensTxt)].filter(Boolean).join(' — ')), s.length > 0 && h('div', { class: 'tags' }, s), h('div', { class: 'l n' }, h('span', null, nomeU(c.tecnico) || 'Sem técnico'), c.total > 0 && h('span', { class: 'num' }, brl(c.total))));
}
function lista(l) {
  if (!l.length) return h('p', { class: 'vazio' }, 'Nenhuma OS com esses filtros.');
  return h('div', { class: 'tab' }, h('table', null, h('thead', null, h('tr', null, ['OS', 'Entrada', 'Cliente', 'Itens', 'Séries', 'Status', 'Técnico', 'Previsão'].map(t => h('th', null, t)), h('th', { class: 'd' }, 'Total'))),
    h('tbody', null, l.slice(0, 500).map(o => { const c = o.campos, e = etapa(o.stageId); return h('tr', { class: 'c', tabindex: 0, onclick: () => abrir(o.id), onkeydown: ev => { if (ev.key === 'Enter') abrir(o.id); } }, h('td', { class: 'num' }, c.numero || o.id), h('td', { class: 'num' }, dBR(c.entrada)), h('td', null, h('strong', null, c.clienteNome), h('div', { class: 'tags' }, selos(o))), h('td', null, c.veiculo && h('div', null, c.veiculo), `${c.qtdItens || 0} ${c.qtdItens === 1 ? 'item' : 'itens'}`), h('td', null, [...String(c.series).split('\n'), ...String(c.seriesVendidas).split('\n')].filter(Boolean).slice(0, 5).join(', ')), h('td', null, h('span', { class: 'st', cor: e.cor }, h('i'), e.nome)), h('td', null, nomeU(c.tecnico)), h('td', { class: 'num' }, dBR(c.previsao)), h('td', { class: 'd num' }, brl(c.total))); }))),
  l.length > 500 && h('p', { class: 'vazio' }, `Mostrando 500 de ${l.length}. Use os filtros para reduzir.`));
}
async function trocarStatus(id, stageId) {
  const e = etapa(stageId), envia = async motivo => { const r = await api('POST', `/api/os/${id}/status`, { stageId, motivo }); avisar(`OS ${r.campos.numero}: ${e.nome}`); if (r.aviso) avisar(r.aviso, true); return r; };
  if (e.papel !== 'cancelada') return envia();
  return new Promise(ok => { const t = h('textarea', { required: true }); let feito = false; const f = modal('Cancelar a OS', h('label', null, 'Motivo do cancelamento', t), fechar => h('button', { class: 'b p', type: 'button', onclick: ev => ocupado(ev.currentTarget, async () => { const r = await envia(t.value); feito = true; fechar(); ok(r); }) }, 'Cancelar OS')); const ob = new MutationObserver(() => { if (!t.isConnected) { ob.disconnect(); setTimeout(() => !feito && ok(null), 0); } }); ob.observe($('#camada'), { childList: true }); });
}
async function mover(o, st) { arrastando = false; const antes = o.stageId; o.stageId = st; pintar(); try { const r = await trocarStatus(o.id, st); if (!r) { o.stageId = antes; return pintar(); } Object.assign(o, { campos: { ...o.campos, ...r.campos }, movida: r.movida, stageId: r.stageId }); } catch (e) { o.stageId = antes; avisar(e.message, true); } if (!E) pintar(); }

/* ---------- editor ---------- */
const vazia = () => ({ id: 0, stageId: S.etapas.find(e => !e.fechada)?.id, contactId: 0, companyId: 0, assignedById: S.eu.id, arquivos: {}, historico: [], itens: [], servicos: [], pecas: [], vendas: [], campos: { prioridade: 'Normal', entrada: agora(), garantiaDias: 90, statusPgto: 'Pendente', formaPgto: '', origem: '' } });
function abrirNova() { E = { os: vazia(), sujo: false, chave: novoId(), aberta: {}, series: {} }; E.os.itens.push(linhaNova('itens')); editor(); scrollTo(0, 0); $('#tela').focus(); }
async function abrir(id) { const n = ++seq; try { const os = await api('GET', `/api/os/${id}`); if (n !== seq) return; E = { os, sujo: false, aberta: {}, series: {} }; history.replaceState(null, '', '#os-' + id); editor(); scrollTo(0, 0); $('#tela').focus(); os.itens.forEach(i => i.serie && verSerie(i.serie)); } catch (e) { avisar(e.message, true); } }
const linhaNova = k => ({ id: novoId().slice(0, 10), ...{ itens: { tipo: '', serie: '' }, servicos: { qtd: 1, valor: 0, tecnico: E?.os.campos.tecnico || 0 }, pecas: { qtd: 1, valor: 0, desconto: 0, tecnico: E?.os.campos.tecnico || 0 }, vendas: { qtd: 1, valor: 0, desconto: 0, condicao: 'Novo' } }[k] });
const sujar = () => { if (!E.sujo) { E.sujo = true; } totais(); };
function somar() { const o = E.os, s = (a, f) => cent(a.reduce((t, l) => t + f(l), 0)), b = l => cent(cent(l.qtd * l.valor || 0) - (Number(l.desconto) || 0)); const mao = s(o.servicos, l => cent((l.qtd || 0) * (l.valor || 0))), pecas = s(o.pecas, b), vendas = s(o.vendas, b), total = cent(mao + pecas + vendas + Number(o.campos.outros || 0) - Number(o.campos.desconto || 0)); return { mao, pecas, vendas, total, falta: cent(total - Number(o.campos.sinal || 0)) }; }
function totais() {
  const t = somar(), c = E.os.campos, l = (n, v, cl) => h('div', { class: cl }, h('span', null, n), h('b', { class: 'num' }, brl(v)));
  $('#totais')?.replaceChildren(l('Mão de obra', t.mao), l('Peças', t.pecas), l('Vendas', t.vendas), Number(c.outros) > 0 ? l('Deslocamento / outros', c.outros) : '', Number(c.desconto) > 0 ? l('Desconto', -c.desconto) : '', l('Total da OS', t.total, 't'), Number(c.sinal) > 0 ? l(c.statusPgto === 'Pago' ? 'Adiantamento' : 'Falta receber', c.statusPgto === 'Pago' ? c.sinal : t.falta) : '');
  if ($('#totmob')) $('#totmob').textContent = brl(t.total);
  document.querySelectorAll('[data-salvar]').forEach(b => { b.disabled = !!E.os.id && !E.sujo; });
}
/* campo ligado a obj[k] */
function fx(obj, k, rot, tipo, { w = '', op, dis, ph, dica, ao, vz = 'Selecione' } = {}) {
  let el; const v = obj[k] ?? '', muda = x => { obj[k] = x; el.classList.remove('ruim'); sujar(); ao?.(x, el); };
  if (tipo === 'chk') return h('label', { class: `chk f ${w}`, style: 'display:flex' }, el = h('input', { type: 'checkbox', checked: !!v, disabled: dis, onchange: e => muda(e.target.checked) }), rot);
  if (tipo === 'sel') { const o = op.map(x => Array.isArray(x) ? x : [x, x]); if (v !== '' && v !== 0 && !o.some(x => String(x[0]) === String(v))) o.push([v, typeof v === 'number' ? nomeU(v) : v]); el = h('select', { value: v === 0 ? '' : v, disabled: dis, onchange: e => muda(typeof o.find(x => String(x[0]) === e.target.value)?.[0] === 'number' ? +e.target.value : e.target.value) }, h('option', { value: '' }, vz), o.map(([a, b]) => h('option', { value: a }, b))); }
  else if (tipo === 'area') el = h('textarea', { value: v, disabled: dis, placeholder: ph, oninput: e => muda(e.target.value) });
  else { const din = tipo === 'din', nu = din || tipo === 'num'; el = h('input', { type: nu ? 'text' : tipo || 'text', inputmode: nu ? 'decimal' : null, value: din ? (Number(v) ? Number(v).toFixed(2).replace('.', ',') : '') : nu ? String(v).replace('.', ',') : v, disabled: dis, placeholder: ph || (din ? '0,00' : null), class: nu ? 'num' : null,
    oninput: e => muda(nu ? lerNum(e.target.value) : e.target.value), onblur: din ? e => { if (Number.isFinite(obj[k]) && e.target.value) e.target.value = Number(obj[k]).toFixed(2).replace('.', ','); } : null }); }
  el.dataset.campo = k;
  return h('label', { class: `f ${w}` }, h('span', null, rot), el, dica && h('small', null, dica));
}
function lerNum(s) { s = String(s).replace(/[R$\s]/g, ''); if (!s) return ''; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return /^\d+(\.\d*)?$/.test(s) ? Number(s) : s; }
const US = () => S.usuarios.map(u => [u.id, u.nome]);

function sugerir(rot, w, ph, buscar, escolher, { valor = '', dis, digitar, rodape } = {}) {
  let tm, n = 0; const ul = h('ul', { hidden: true });
  const inp = h('input', { type: 'text', value: valor, disabled: dis, placeholder: ph, autocomplete: 'off', oninput: () => { digitar?.(inp.value); clearTimeout(tm); const q = inp.value.trim(); if (q.length < 2) { ul.hidden = true; return; } tm = setTimeout(async () => { const k = ++n; ul.hidden = false; ul.replaceChildren(h('li', null, h('p', null, 'Buscando…'))); try { const r = await buscar(q); if (k !== n) return; ul.replaceChildren(...r.map(x => h('li', null, h('button', { type: 'button', onclick: () => { ul.hidden = true; escolher(x); } }, x.nome, h('small', null, x.sub || '')))), ...(r.length ? [] : [h('li', null, h('p', null, 'Nada encontrado no cadastro.'))]), ...(rodape ? [h('li', null, rodape(q, () => { ul.hidden = true; }))] : [])); } catch (e) { if (k === n) ul.replaceChildren(h('li', null, h('p', null, e.message))); } }, 300); }, onkeydown: e => { if (e.key === 'Escape') ul.hidden = true; if (e.key === 'ArrowDown' && !ul.hidden) { e.preventDefault(); ul.querySelector('button')?.focus(); } } });
  const cx = h('div', { class: `f sug ${w}`, onfocusout: e => { if (!cx.contains(e.relatedTarget)) setTimeout(() => { if (!cx.contains(document.activeElement)) ul.hidden = true; }, 150); } }, h('label', { class: 'f', style: 'grid-column:auto' }, h('span', null, rot), inp), ul); return cx;
}

function secao(id, t, ...f) { return h('section', { class: 'sec', id: 's-' + id }, h('header', null, h('h2', null, t), f[0]), f.slice(1)); }
function editor() {
  const o = E.os, c = o.campos, et = etapa(o.stageId), nova = !o.id, trav = et.papel === 'cancelada', no = a => trav || !pode(a);
  const secs = [['cliente', 'Cliente'], ['os', 'Dados da OS'], ['itens', 'Itens de entrada', o.itens.length], ['servicos', 'Mão de obra', o.servicos.length], ['pecas', 'Peças', o.pecas.length], ['vendas', 'Vendas', o.vendas.length], ['laudo', 'Laudo'], !nova && ['fotos', 'Fotos e documentos', Object.values(o.arquivos).reduce((t, a) => t + a.length, 0)], ['valores', 'Pagamento'], !nova && ['hist', 'Histórico']].filter(Boolean);
  const wa = String(c.telefone || '').replace(/\D/g, ''), waN = wa.length >= 12 ? wa : wa.length >= 10 ? '55' + wa : '';
  const statusOp = S.etapas.filter(e => e.papel !== 'cancelada' || pode('cancelar') || e.id === o.stageId);
  topo();
  $('#tela').replaceChildren(...[
    h('div', { class: 'barra' }, h('button', { class: 'b', type: 'button', onclick: () => sair(() => ir(tela === 'quadro' ? 'quadro' : 'lista')) }, 'Voltar'), h('h1', null, nova ? 'Nova OS' : `OS ${c.numero || o.id}`, !nova && c.clienteNome ? ` · ${c.clienteNome}` : ''), !nova && selos(o)),
    trav && h('p', { class: 'nota e' }, `OS cancelada. Motivo: ${c.motivoCancel || 'não informado'}`), !nova && S.eu.papel === 'leitura' && h('p', { class: 'nota i' }, 'Você está em modo de leitura. Peça ao administrador para definir seu perfil em Configurações.'),
    h('div', { class: 'ed' },
      h('nav', { class: 'nav', 'aria-label': 'Seções da OS' }, secs.map(([i, t, n], k) => h('a', { href: '#s-' + i, class: k ? '' : 'on', onclick: ev => { ev.preventDefault(); $('#s-' + i).scrollIntoView(); } }, t, h('span', { class: 'num', 'data-n': i }, n > 0 ? n : '')))),
      h('div', null, sCliente(no('cliente')), sDados(no('cabecalho')), h('div', { id: 'b-itens' }), h('div', { id: 'b-servicos' }), h('div', { id: 'b-pecas' }), h('div', { id: 'b-vendas' }), sLaudo(no('laudo')), !nova && h('div', { id: 'b-fotos' }), sValores(no), !nova && sHist()),
      h('aside', { class: 'lado' },
        h('div', { class: 'sec' }, nova ? h('span', { class: 'st', cor: et.cor }, h('i'), `Entra em “${et.nome}”`) : h('label', { class: 'f', style: 'grid-column:auto' }, h('span', null, 'Status'), h('select', { value: o.stageId, disabled: !pode('status') || trav && S.eu.papel !== 'admin', onchange: ev => status(ev.target) }, statusOp.map(e => h('option', { value: e.id }, e.nome)))), !nova && h('small', { style: 'color:var(--sub)' }, `Desde ${dhBR(c.statusDesde || o.movida)}`), h('div', { class: 'tot', id: 'totais' }), (nova || S.eu.papel !== 'leitura') && !trav && h('button', { class: 'b p', type: 'button', 'data-salvar': 1, 'data-t': 'Salvando…', onclick: ev => salvar(ev.currentTarget) }, nova ? 'Abrir OS' : 'Salvar')),
        !nova && h('div', { class: 'sec' }, pode('tarefa') && !trav && h('button', { class: 'b', type: 'button', onclick: () => tarefa() }, 'Criar tarefa para o técnico'),
          h('div', { class: 'duo' }, h('button', { class: 'b', type: 'button', onclick: () => imprimir('recibo') }, 'Recebimento'), h('button', { class: 'b', type: 'button', onclick: () => imprimir('orcamento') }, 'Orçamento'), h('button', { class: 'b', type: 'button', onclick: () => imprimir('laudo') }, 'Laudo'), waN ? h('a', { class: 'b', target: '_blank', rel: 'noopener', href: `https://wa.me/${waN}?text=${encodeURIComponent(msgWa(o, et))}` }, 'WhatsApp') : h('button', { class: 'b', disabled: true, title: 'Informe o telefone do cliente' }, 'WhatsApp')),
          h('a', { class: 'b', target: '_blank', rel: 'noopener', href: `https://${S.portal}/crm/type/${S.spa}/details/${o.id}/` }, 'Abrir no Bitrix'))),
      ),
    h('div', { class: 'salvar' }, h('b', { class: 'num', id: 'totmob' }), (nova || S.eu.papel !== 'leitura') && !trav && h('button', { class: 'b p', type: 'button', 'data-salvar': 1, 'data-t': 'Salvando…', onclick: ev => salvar(ev.currentTarget) }, nova ? 'Abrir OS' : 'Salvar'))].filter(Boolean));
  ['itens', 'servicos', 'pecas', 'vendas'].forEach(bloco); if (!nova) fotos(); totais(); espiar();
}
let obs; function espiar() { obs?.disconnect(); obs = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + x.target.id)); }), { rootMargin: '-90px 0px -65% 0px' }); document.querySelectorAll('.sec[id]').forEach(s => obs.observe(s)); }
const msgWa = (o, e) => `Olá! Aqui é da Quality Diesel. Sobre a OS ${o.campos.numero || o.id}${o.campos.veiculo ? ` (${o.campos.veiculo})` : ''}: ${e.papel === 'pronto' ? 'seu serviço está pronto para retirada.' : /autoriza/i.test(e.nome) && !/n[ãa]o/i.test(e.nome) && somar().total > 0 ? `o orçamento ficou em ${brl(somar().total)}. Podemos seguir com o serviço?` : `o status atual é "${e.nome}".`}`;
function status(sel) {
  const st = sel.value, volta = () => { sel.value = E.os.stageId; };
  const vai = async () => { sel.disabled = true; try { const r = await trocarStatus(E.os.id, st); if (!r) return volta(); E.os = r; E.sujo = false; dados = null; editor(); } catch (e) { volta(); avisar(e.message, true); } finally { sel.disabled = false; } };
  if (!E.sujo) return vai();
  // Salva antes de mudar o status, para não perder o que foi digitado.
  sel.disabled = true; gravar().then(ok => { if (ok) { return trocarStatus(E.os.id, st).then(r => { if (r) E.os = r; E.sujo = false; editor(); }); } volta(); sel.disabled = false; }).catch(e => { avisar(e.message, true); editor(); });
}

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
  const o = E.os, c = o.campos, lig = o.companyId || o.contactId, d = E.crm;
  const buscar = async q => (await api('GET', `/api/clientes?q=${encodeURIComponent(q)}`)).map(x => ({ ...x, sub: [x.tipo === 'company' ? 'Empresa' : 'Contato', x.telefone, x.email].filter(Boolean).join(' · ') }));
  const pe = (q, f) => h('button', { type: 'button', onclick: () => { f(); cadastrar(q, usarCliente); } }, `Cadastrar “${q}” no CRM`);
  const link = (t, id, n) => h('a', { target: '_blank', rel: 'noopener', href: `https://${S.portal}/crm/${t}/details/${id}/` }, n);
  // Dados do vínculo de uma OS já gravada chegam depois, sem travar a tela.
  if (lig && !d && !E.crmPedido) { const ed = E; E.crmPedido = true; api('GET', `/api/clientes/${o.companyId ? 'company' : 'contact'}/${o.companyId || o.contactId}`).then(r => { if (E !== ed) return; r.anteriores = r.anteriores.filter(a => a.id !== o.id); ed.crm = r; ed.pintarCrm(); }).catch(() => {}); }
  const pintarCrm = () => {
    const d = E.crm, cont = d?.contatos || [];
    cx.replaceChildren(...[
      !dis && !lig && sugerir('Buscar no CRM', 'w12', 'Nome, telefone, CPF/CNPJ ou e-mail', buscar, usarCliente, { rodape: pe }),
      lig && h('div', { class: 'crm' },
        h('div', null, o.companyId ? h('p', null, 'Empresa: ', link('company', o.companyId, d?.empresaNome || c.clienteNome)) : null, o.contactId ? h('p', null, 'Contato: ', link('contact', o.contactId, cont.find(x => x.id === o.contactId)?.nome || d?.contatoNome || (o.companyId ? 'abrir' : c.clienteNome))) : null),
        cont.length > 1 && !dis && h('label', { class: 'f' }, h('span', null, 'Quem trouxe / autoriza'), h('select', { value: o.contactId || '', onchange: e => { const x = cont.find(y => y.id === +e.target.value); o.contactId = x?.id || 0; if (x) { c.contatoResp = x.nome; if (x.telefone) c.telefone = x.telefone; if (x.email) c.email = x.email; } E.sujo = true; editor(); } }, h('option', { value: '' }, 'Selecione'), cont.map(x => h('option', { value: x.id }, x.nome)))),
        !dis && h('div', { class: 'tags' }, h('button', { class: 'b', type: 'button', onclick: () => usarCliente(o.companyId ? { tipo: 'company', id: o.companyId } : { tipo: 'contact', id: o.contactId }) }, 'Atualizar do CRM'), h('button', { class: 'b', type: 'button', onclick: () => { o.companyId = 0; o.contactId = 0; E.crm = null; E.semCrm = false; for (const k of ['clienteNome', ...DO_CRM]) c[k] = ''; E.sujo = true; editor(); document.querySelector('#s-cliente .sug input')?.focus(); } }, 'Trocar cliente'))),
      E.achou?.length > 0 && !lig && h('p', { class: 'nota i' }, 'Já existe no CRM: ', E.achou.slice(0, 4).map((x, i) => [i ? ', ' : '', h('button', { type: 'button', onclick: () => usarCliente(x) }, x.nome)]), '. Clique para usar.'),
      d?.anteriores?.length > 0 && h('p', { class: 'nota i' }, `${d.anteriores.length === 5 ? '5 ou mais' : d.anteriores.length} OS anterior(es) deste cliente: `, d.anteriores.map((a, i) => [i ? ', ' : '', h('button', { type: 'button', onclick: () => sair(() => abrir(a.id)) }, `OS ${a.numero} (${dBR(a.entrada)})`)]))].filter(Boolean));
  };
  const cx = h('div', { id: 'b-crm' }); E.pintarCrm = pintarCrm; pintarCrm();
  // Digitou telefone, documento ou e-mail completo: procura sozinho no CRM.
  const procurar = async (v, el) => {
    const ed = E, n = v.replace(/\D/g, ''); if (dis || o.companyId || o.contactId || !(n.length >= 10 || /\S+@\S+\.\S+/.test(v))) return;
    const r = await buscar(v).catch(() => []); if (E !== ed || o.companyId || o.contactId || el.value !== v) return;
    if (r.length === 1 && !c.clienteNome?.trim()) { avisar(`${r[0].nome} encontrado no CRM.`); return usarCliente(r[0]); }
    E.achou = r; pintarCrm();
  };
  const auto = (...a) => { const f = fx(...a); f.querySelector('input').addEventListener('change', e => procurar(e.target.value, e.target)); return f; };
  return secao('cliente', 'Cliente', h('span', { class: `tag ${lig ? 'o' : 'a'}` }, lig ? 'Vinculado ao CRM' : 'Sem vínculo com o CRM'), cx,
    h('div', { class: 'g' }, fx(c, 'clienteNome', 'Nome / Razão social', '', { dis, w: 'w8' }), auto(c, 'cpfCnpj', 'CPF/CNPJ', '', { dis, w: 'm12' }), auto(c, 'telefone', 'Telefone / WhatsApp', 'tel', { dis }), fx(c, 'telefone2', 'Telefone alternativo', 'tel', { dis }), auto(c, 'email', 'E-mail', 'email', { dis, w: 'm12' }),
      fx(c, 'endRua', 'Rua', '', { dis, w: 'w6 m12' }), fx(c, 'endNumero', 'Número', '', { dis, w: 'w2' }), fx(c, 'endBairro', 'Bairro', '', { dis }), fx(c, 'endCidade', 'Cidade', '', { dis, w: 'w6' }), fx(c, 'endUf', 'UF', '', { dis, w: 'w2' }), fx(c, 'endCep', 'CEP', '', { dis }),
      fx(c, 'contatoResp', 'Quem autoriza o serviço', '', { dis, w: 'w6' }), fx(c, 'origem', 'Origem do cliente', 'sel', { dis, op: S.listas.origem, w: 'w6' }), fx(c, 'obsCliente', 'Observações do cliente', 'area', { dis, w: 'w12', ph: 'Frota, condições especiais, histórico' }),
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
    fx(c, 'tecnico', 'Técnico responsável', 'sel', { dis, op: US(), w: 'w6' }), fx(o, 'assignedById', 'Responsável pelo atendimento', 'sel', { dis, op: US(), w: 'w6' }), fx(c, 'entrada', 'Entrada', 'datetime-local', { dis, w: 'm12' }), fx(c, 'previsao', 'Previsão de entrega', 'date', { dis }), fx(c, 'garantiaDias', 'Garantia (dias)', 'num', { dis, dica: c.garantiaAte ? `Vale até ${dBR(c.garantiaAte)}` : 'Conta a partir da entrega' }),
    o.id ? [fx(c, 'pronto', 'Pronto em', 'datetime-local', { dis, w: 'w6' }), fx(c, 'saida', 'Entregue em', 'datetime-local', { dis, w: 'w6' })] : null, fx(c, 'acessorios', 'Acessórios entregues', '', { dis, w: 'w12', ph: 'Caixa, chicote…' }), fx(c, 'obsGerais', 'Observações gerais', 'area', { dis, w: 'w6 m12' }), fx(c, 'obsInternas', 'Observações internas (o cliente não vê)', 'area', { dis, w: 'w6 m12' })));
}

const SERIAL = ['Bico injetor', 'Bomba injetora', 'Bomba de alta'];
const DEF = {
  itens: { t: 'Itens de entrada', add: 'Adicionar item', vazio: 'Um registro para cada peça que entrou, com sua série.', res: l => [h('b', null, l.tipo || 'Novo item'), [l.marca, l.modelo].filter(Boolean).join(' '), l.serie ? h('span', { class: 'tag' }, `Série ${l.serie}`) : l.semSerie ? h('span', { class: 'tag a' }, 'Sem série') : SERIAL.includes(l.tipo) && h('span', { class: 'tag e' }, 'Falta a série'), l.resultado && h('span', { class: `tag ${l.resultado === 'Reprovado' ? 'e' : 'o'}` }, l.resultado)] },
  servicos: { t: 'Serviços / mão de obra', add: 'Adicionar serviço', vazio: 'Nenhum serviço lançado.', res: l => [h('b', null, l.descricao || 'Novo serviço'), l.tipo, h('span', { class: 'num' }, brl((l.qtd || 0) * (l.valor || 0)))] },
  pecas: { t: 'Peças utilizadas no reparo', add: 'Adicionar peça', vazio: 'Nenhuma peça lançada.', res: l => [h('b', null, l.descricao || 'Nova peça'), l.codigo, h('span', { class: 'num' }, `${l.qtd || 0} × ${brl(l.valor)}`)] },
  vendas: { t: 'Vendas nesta OS', add: 'Adicionar venda', vazio: 'Nenhum produto vendido nesta OS.', res: l => [h('b', null, l.descricao || 'Novo produto'), l.serie && h('span', { class: 'tag' }, `Série ${l.serie}`), h('span', { class: 'num' }, `${l.qtd || 0} × ${brl(l.valor)}`)] },
};
function bloco(k) {
  const o = E.os, D = DEF[k], trav = etapa(o.stageId).papel === 'cancelada', edita = !trav && (pode(k) || k === 'itens' && pode('itensTecnico')), inclui = !trav && pode(k);
  const inc = copia => { const n = copia || linhaNova(k); o[k].push(n); E.aberta[n.id] = true; sujar(); bloco(k); const l = document.getElementById('l-' + n.id); l?.scrollIntoView({ block: 'nearest' }); l?.querySelector('select,input')?.focus({ preventScroll: true }); };
  $('#b-' + k).replaceChildren(secao(k, D.t, inclui && h('button', { class: 'b s', type: 'button', onclick: () => inc() }, D.add), !o[k].length && h('p', { style: 'color:var(--sub)' }, D.vazio), o[k].map((l, i) => {
    const ab = E.aberta[l.id] ?? (!o.id || !l.tipo && k === 'itens'), tit = h('button', { class: 'ab', type: 'button', 'aria-expanded': String(ab), onclick: () => { E.aberta[l.id] = !ab; bloco(k); } }, D.res(l));
    const upd = () => tit.replaceChildren(...D.res(l).flat().filter(Boolean));
    return h('div', { class: 'lin', id: 'l-' + l.id, oninput: () => setTimeout(upd), onchange: () => setTimeout(upd) }, h('header', null, h('span', { class: 'k num' }, i + 1), tit, inclui && k === 'itens' && h('button', { class: 'b s', type: 'button', title: 'Cria outro item igual, sem a série', onclick: () => inc({ ...l, id: novoId().slice(0, 10), serie: '', resultado: '', laudo: '', destino: '' }) }, 'Duplicar'), inclui && h('button', { class: 'b x s', type: 'button', onclick: () => { o[k] = o[k].filter(x => x !== l); sujar(); bloco(k); } }, 'Remover')), ab && h('div', { class: 'g' }, CAMPOSL[k](l, !edita, !inclui)));
  })));
  if (k === 'itens') o.itens.forEach(l => pintarSerie(l));
  const nn = document.querySelector(`[data-n=${k}]`); if (nn) { nn.textContent = o[k].length || ''; espiar(); }
}
const CAMPOSL = {
  itens: (l, dis, fixo) => [fx(l, 'tipo', 'Tipo do item', 'sel', { dis: fixo, op: S.listas.tipoItem, w: 'w3', ao: () => bloco('itens') }), fx(l, 'marca', 'Marca', '', { dis: fixo, w: 'w3', ph: 'Bosch, Delphi, Denso…' }), fx(l, 'modelo', 'Modelo / código', '', { dis: fixo, w: 'w3', ph: '0445 110 682' }), fx(l, 'ano', 'Ano de fabricação', '', { dis: fixo, w: 'w3' }),
    h('div', { class: 'f w6 m12' }, l.semSerie ? fx(l, 'semSerieMotivo', 'Por que está sem série visível?', '', { dis: fixo, w: 'w12', ph: 'Ex.: gravação apagada' }) : fx(l, 'serie', `Número de série${SERIAL.includes(l.tipo) ? ' (obrigatório)' : ''}`, '', { dis: fixo, w: 'w12', ao: v => { clearTimeout(E.ts); E.ts = setTimeout(() => verSerie(v), 500); } }), !fixo && fx(l, 'semSerie', 'Sem série visível', 'chk', { w: 'w12', ao: () => { l.serie = ''; bloco('itens'); } })), fx(l, 'descricao', 'Descrição', '', { dis: fixo, w: 'w6 m12', ph: 'Bico injetor common rail' }),
    h('div', { class: 'w12', 'data-serie': l.id }), fx(l, 'servico', 'Serviço solicitado', 'sel', { dis, op: S.listas.servicoItem }), fx(l, 'resultado', 'Resultado do teste', 'sel', { dis, op: S.listas.resultado }), fx(l, 'destino', 'Destino do item', 'sel', { dis, op: S.listas.destino }),
    fx(l, 'estado', 'Estado na entrada', 'area', { dis, w: 'w6 m12', ph: 'Avaria visível, lacre…' }), fx(l, 'laudo', 'Observação / laudo do item', 'area', { dis, w: 'w6 m12' }), fx(l, 'garantiaDias', 'Garantia do item (dias)', 'num', { dis: fixo, dica: 'Só se for diferente da geral' })],
  servicos: (l, dis) => [fx(l, 'descricao', 'Descrição do serviço', '', { dis, w: 'w8' }), fx(l, 'tipo', 'Tipo', 'sel', { dis, op: S.listas.servicoItem }), fx(l, 'itemId', 'Item vinculado', 'sel', { dis, w: 'w6', vz: 'OS toda', op: E.os.itens.map((x, i) => [x.id, `Item ${i + 1}: ${[x.tipo, x.serie].filter(Boolean).join(' ')}`]) }), fx(l, 'tecnico', 'Técnico que executou', 'sel', { dis, op: US(), w: 'w6' }), fx(l, 'inicio', 'Início', 'datetime-local', { dis }), fx(l, 'fim', 'Fim', 'datetime-local', { dis }), fx(l, 'qtd', 'Quantidade', 'num', { dis, w: 'w2' }), fx(l, 'valor', 'Valor unitário', 'din', { dis: dis || !pode('servicosValor'), w: 'w2' })],
  pecas: (l, dis) => [prod(l, 'pecas', 'Peça', dis), fx(l, 'codigo', 'Código', '', { dis, w: 'm12' }), fx(l, 'qtd', 'Quantidade', 'num', { dis, w: 'w3' }), fx(l, 'valor', 'Valor unitário', 'din', { dis, w: 'w3' }), fx(l, 'desconto', 'Desconto (R$)', 'din', { dis: dis || !pode('desconto'), w: 'w3' }), fx(l, 'tecnico', 'Técnico que aplicou', 'sel', { dis, op: US(), w: 'w3' }), !l.produtoId && fx(l, 'avulsaMotivo', 'Justificativa da peça fora do cadastro', '', { dis, w: 'w12' })],
  vendas: (l, dis) => [prod(l, 'vendas', 'Produto vendido', dis), fx(l, 'condicao', 'Condição', 'sel', { dis, op: S.listas.condicao, w: 'm12' }), fx(l, 'serie', 'Nº de série do produto vendido', '', { dis }), fx(l, 'qtd', 'Quantidade', 'num', { dis, w: 'w2' }), fx(l, 'valor', 'Valor unitário', 'din', { dis, w: 'w3' }), fx(l, 'desconto', 'Desconto (R$)', 'din', { dis: dis || !pode('desconto'), w: 'w3' }), fx(l, 'garantiaDias', 'Garantia da venda (dias)', 'num', { dis }), fx(l, 'casco', 'Casco do cliente retido', 'chk', { dis, ao: () => bloco('vendas') }), l.casco && fx(l, 'cascoSerie', 'Série do casco', '', { dis })],
};
function prod(l, k, rot, dis) { const s = sugerir(rot, 'w8', 'Buscar no cadastro de produtos', async q => (await api('GET', `/api/produtos?q=${encodeURIComponent(q)}`)).map(p => ({ ...p, sub: [p.codigo, brl(p.preco)].filter(Boolean).join(' · ') })), p => { l.produtoId = p.id; l.descricao = p.nome; l.valor = p.preco; if (k === 'pecas') l.codigo = p.codigo; sujar(); bloco(k); }, { valor: l.descricao || '', dis, digitar: v => { const tinha = l.produtoId; l.descricao = v; l.produtoId = 0; sujar(); if (tinha && k === 'pecas') { bloco(k); const i = document.querySelector(`#l-${l.id} .sug input`); i.focus(); i.setSelectionRange(v.length, v.length); } } }); s.querySelector('input').dataset.campo = 'descricao'; return s; }
async function verSerie(v) { const s = norm(v); if (s.length < 3 || !E) return; const ed = E; if (!(s in ed.series)) try { ed.series[s] = await api('GET', `/api/serie?s=${encodeURIComponent(v)}&menos=${ed.os.id}`); } catch { return; } if (E === ed) ed.os.itens.forEach(pintarSerie); }
function pintarSerie(l) {
  const cx = document.querySelector(`[data-serie="${l.id}"]`); if (!cx) return; const s = norm(l.serie), r = E.series[s], dup = s && E.os.itens.filter(x => norm(x.serie) === s).length > 1, hoje = agora().slice(0, 10);
  cx.replaceChildren(dup ? h('p', { class: 'nota e', style: 'margin:0' }, 'Esta série está repetida em outro item desta mesma OS.') : '', r?.length ? h('p', { class: 'nota', style: 'margin:0' }, 'Esta série já passou pela casa: ', r.slice(0, 5).map((a, i) => [i ? '; ' : '', h('button', { type: 'button', onclick: () => sair(() => abrir(a.id)) }, `OS ${a.numero}`), ` de ${a.cliente}, ${dBR(a.entrada)}${a.vendida ? ', vendida por nós' : ''}${a.garantiaAte ? a.garantiaAte >= hoje ? `, em garantia até ${dBR(a.garantiaAte)}` : ', garantia vencida' : ''}`])) : '');
}
function sLaudo(dis) { const c = E.os.campos; return secao('laudo', 'Laudo técnico', null, h('div', { class: 'g' }, fx(c, 'laudo', 'Laudo', 'area', { dis, w: 'w12' }), fx(c, 'valoresMedidos', 'Valores medidos / códigos de calibração', 'area', { dis, w: 'w6 m12' }), fx(c, 'recomendacao', 'Recomendação ao cliente', 'area', { dis, w: 'w6 m12', ph: 'Trocar, reparar, monitorar…' }))); }
function sValores(no) {
  const c = E.os.campos, pg = no('pagamento'), orc = no('orcamento');
  return secao('valores', 'Orçamento e pagamento', null, h('div', { class: 'g' }, fx(c, 'orcAprovado', 'Orçamento aprovado', 'chk', { dis: orc, ao: v => { if (v && !c.orcData) c.orcData = agora(); editor(); $('#s-valores').scrollIntoView(); } }), c.orcAprovado && [fx(c, 'orcPor', 'Quem aprovou', '', { dis: orc }), fx(c, 'orcData', 'Aprovado em', 'datetime-local', { dis: orc })]),
    h('div', { class: 'g', style: 'margin-top:12px' }, fx(c, 'outros', 'Deslocamento / outros', 'din', { dis: no('valores') }), fx(c, 'desconto', 'Desconto total', 'din', { dis: no('desconto'), dica: pode('desconto') ? '' : 'Só o administrador concede' }), fx(c, 'statusPgto', 'Status do pagamento', 'sel', { dis: pg, op: S.listas.statusPgto }), fx(c, 'formaPgto', 'Forma de pagamento', 'sel', { dis: pg, op: S.listas.formaPgto }), fx(c, 'sinal', 'Adiantamento / sinal', 'din', { dis: pg }), fx(c, 'sinalData', 'Data do adiantamento', 'date', { dis: pg })));
}
function sHist() { return secao('hist', 'Histórico de status', null, h('ol', { class: 'hist' }, [...E.os.historico].reverse().map(x => h('li', null, h('span', { class: 'num' }, dhBR(x.em)), h('div', null, h('b', null, S.etapas.find(e => e.id === x.para)?.nome || x.nome), ` por ${x.por}`))))); }
function fotos() {
  const o = E.os, trav = etapa(o.stageId).papel === 'cancelada', g = (k, t, perm) => h('div', { style: 'margin-bottom:16px' }, h('p', { style: 'font-weight:600;margin-bottom:7px' }, t), h('div', { class: 'fotos' }, (o.arquivos[k] || []).map((a, i) => { const u = `/api/os/${o.id}/arquivo/${k}/${a.id}`, img = h('img', { src: u, alt: `${t} ${i + 1}`, loading: 'lazy', onerror: () => img.replaceWith(`Documento ${i + 1}`) }); return h('a', { href: u, target: '_blank', rel: 'noopener' }, img); }), !trav && pode(perm) && h('label', null, 'Adicionar', h('input', { type: 'file', multiple: true, accept: 'image/*,application/pdf', 'aria-label': `Adicionar: ${t}`, onchange: ev => enviar(k, ev.target) })), (trav || !pode(perm)) && !(o.arquivos[k] || []).length && h('span', { style: 'color:var(--sub)' }, 'Nenhum arquivo')));
  $('#b-fotos').replaceChildren(secao('fotos', 'Fotos e documentos', null, g('fotosEntrada', 'Entrada', 'fotos'), g('fotosProcesso', 'Processo', 'fotos'), g('fotosEntrega', 'Entrega', 'fotos'), g('laudoArq', 'Teste de bancada', 'laudo'), g('autorizacaoArq', 'Autorização do cliente', 'fotos')));
}
async function reduzir(f) {
  if (!/^image\/(jpeg|png|webp)/.test(f.type)) return [f, f.name];
  try { const b = await createImageBitmap(f), e = Math.min(1, 1800 / Math.max(b.width, b.height)), cv = h('canvas'); cv.width = Math.round(b.width * e); cv.height = Math.round(b.height * e); cv.getContext('2d').drawImage(b, 0, 0, cv.width, cv.height); const n = await new Promise(r => cv.toBlob(r, 'image/jpeg', .85)); if (n && n.size < f.size) return [n, f.name.replace(/\.\w+$/, '') + '.jpg']; } catch { /* envia o original */ }
  return [f, f.name];
}
async function enviar(k, inp) {
  const ed = E, arqs = [...inp.files], rot = inp.parentElement; inp.disabled = true; let n = 0;
  // Um por vez: o Bitrix regrava o campo inteiro a cada anexo.
  for (const f of arqs) { rot.firstChild.textContent = `Enviando ${++n} de ${arqs.length}`; try { const [b, nome] = await reduzir(f); if (b.size > 10 * 1024 * 1024) throw new Error(`${f.name}: acima de 10 MB.`); const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error(`${f.name}: não foi possível ler.`)); r.readAsDataURL(b); }); const os = await api('POST', `/api/os/${ed.os.id}/arquivo/${k}`, { nome, base64: b64 }); ed.os.arquivos = os.arquivos; ed.os.versao = os.versao; } catch (e) { avisar(e.message, true); } }
  if (E === ed) fotos();
}

async function gravar() {
  const o = E.os, ed = E, falta = conferir(); if (falta) { avisar(falta, true); return false; }
  const b = { versao: o.versao, chave: ed.chave, campos: o.campos, itens: o.itens, servicos: o.servicos, pecas: o.pecas, vendas: o.vendas, assignedById: o.assignedById || 0, contactId: o.contactId, companyId: o.companyId, semCrm: !!E.semCrm };
  const r = o.id ? await api('PUT', `/api/os/${o.id}`, b) : await api('POST', '/api/os', b);
  if (r.aviso) avisar(r.aviso, /^OS salva/.test(r.aviso));
  dados = null; if (E === ed) { if (r.contactId !== o.contactId || r.companyId !== o.companyId) { ed.crm = null; ed.crmPedido = false; } ed.achou = null; ed.os = r; ed.sujo = false; } return true;
}
// Aponta o primeiro campo faltando, na tela, antes de enviar.
function conferir() {
  const o = E.os, marca = (k, l, campo, msg) => { if (l) { E.aberta[l.id] = true; bloco(k); } const el = document.querySelector(`${l ? '#l-' + l.id : '#s-' + k} [data-campo="${campo}"]`); el?.classList.add('ruim'); el?.focus(); el?.scrollIntoView({ block: 'center' }); return msg; };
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
  const folha = h('article', { class: 'folha' }, h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Quality Diesel'), T), h('div', { class: 'd' }, h('h1', null, `OS ${c.numero}`), dhBR(tipo === 'recibo' ? c.entrada : agora()))),
    h('h2', null, 'Cliente'), h('div', { class: 'ln' }, ln('Nome', c.clienteNome), ln('CPF/CNPJ', c.cpfCnpj), ln('Telefone', c.telefone), ln('E-mail', c.email), ln('Endereço', end), ln('Quem autoriza', c.contatoResp), ln('Veículo', c.veiculo), tipo !== 'laudo' && ln('Previsão', dBR(c.previsao))),
    o.itens.length > 0 && [h('h2', null, 'Itens recebidos'), tipo === 'laudo' ? tb(['#', 'Item', 'Modelo', 'Nº de série', 'Resultado', 'Observação'], o.itens.map((l, i) => [i + 1, [l.tipo, l.marca].filter(Boolean).join(' '), l.modelo, l.serie || 'Sem série visível', l.resultado, l.laudo])) : tb(['#', 'Item', 'Modelo', 'Nº de série', 'Serviço', 'Estado na entrada'], o.itens.map((l, i) => [i + 1, [l.tipo, l.marca, l.descricao].filter(Boolean).join(' '), l.modelo, l.serie || 'Sem série visível', l.servico, l.estado]))],
    tipo !== 'laudo' && bl('Defeito informado pelo cliente', c.defeito), tipo === 'recibo' && [bl('Acessórios entregues', c.acessorios), bl('Observações', c.obsGerais)],
    tipo === 'orcamento' && [o.servicos.length > 0 && [h('h2', null, 'Mão de obra'), tb(['Serviço', 'Qtd', 'Valor unit.', 'Total'], o.servicos.map(l => [l.descricao, String(l.qtd), brl(l.valor), vl(l)]))], o.pecas.length > 0 && [h('h2', null, 'Peças'), tb(['Peça', 'Código', 'Qtd', 'Valor unit.', 'Total'], o.pecas.map(l => [l.descricao, l.codigo, String(l.qtd), brl(l.valor), vl(l)]))], o.vendas.length > 0 && [h('h2', null, 'Produtos'), tb(['Produto', 'Condição', 'Nº de série', 'Qtd', 'Valor unit.', 'Total'], o.vendas.map(l => [l.descricao, l.condicao, l.serie, String(l.qtd), brl(l.valor), vl(l)]))], h('table', { style: 'margin-top:14px' }, h('tbody', null, [Number(c.outros) > 0 && ['Deslocamento / outros', c.outros], Number(c.desconto) > 0 && ['Desconto', -c.desconto], ['Total', t.total], Number(c.sinal) > 0 && ['Adiantamento', -c.sinal], Number(c.sinal) > 0 && ['Restante', t.falta]].filter(Boolean).map(([n, v]) => h('tr', null, h('td', null, h('b', null, n)), h('td', { class: 'd' }, h('b', null, brl(v))))))), ln('Garantia', c.garantiaDias ? `${c.garantiaDias} dias a partir da entrega` : '')],
    tipo === 'laudo' && [bl('Laudo', c.laudo), bl('Valores medidos', c.valoresMedidos), bl('Recomendação', c.recomendacao), ln('Técnico', nomeU(c.tecnico))],
    tipo !== 'laudo' && h('div', { class: 'ass' }, h('div', null, tipo === 'recibo' ? 'Assinatura do cliente' : 'Autorizo o serviço (cliente)'), h('div', null, 'Quality Diesel')));
  const f = modal(T, null, null, h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': T, style: 'width:min(820px,100%)' }, h('div', { class: 'acoesimp' }, h('button', { class: 'b', type: 'button', onclick: () => f() }, 'Fechar'), h('button', { class: 'b p', type: 'button', onclick: () => { const n = document.title; document.title = `${T} - OS ${c.numero}`; print(); document.title = n; } }, 'Imprimir ou salvar PDF')), folha));
}

/* ---------- relatórios e configurações ---------- */
async function relatorios() {
  const hoje = agora().slice(0, 10), p = relatorios.p ||= { de: hoje.slice(0, 8) + '01', ate: hoje }, n = ++seq;
  const barra = h('div', { class: 'barra' }, h('h1', null, 'Relatórios'), ...['de', 'ate'].map(k => h('input', { type: 'date', 'aria-label': k === 'de' ? 'Entrada de' : 'Entrada até', value: p[k], onchange: e => { if (e.target.value) { p[k] = e.target.value; relatorios(); } } })));
  $('#tela').replaceChildren(barra, h('p', { class: 'vazio' }, 'Calculando…'));
  try {
    const [r, l] = await Promise.all([api('GET', `/api/relatorios?de=${p.de}&ate=${p.ate}`), api('GET', '/api/os?q=')]); if (n !== seq || tela !== 'relatorios' || E) return;
    const em30 = new Date(Date.parse(hoje) + 30 * 864e5).toISOString().slice(0, 10), tb = (t, cab, ls, dir = 1) => h('section', { class: 'sec' }, h('h2', null, t), ls.length ? h('div', { style: 'overflow-x:auto' }, h('table', null, h('thead', null, h('tr', null, cab.map((x, i) => h('th', { class: i >= dir ? 'd' : '' }, x)))), h('tbody', null, ls.map(x => h('tr', null, x.map((y, i) => h('td', { class: i >= dir ? 'd num' : '' }, y))))))) : h('p', { style: 'color:var(--sub)' }, 'Nada no período.')), hr = v => v >= 48 ? `${(v / 24).toFixed(1).replace('.', ',')} dias` : `${v.toFixed(1).replace('.', ',')} h`, ab = o => h('button', { class: 'b s', type: 'button', onclick: () => abrir(o.id) }, `OS ${o.campos.numero || o.id}`);
    const pr = l.lista.filter(o => etapa(o.stageId).papel === 'pronto'), gv = l.lista.filter(o => o.campos.garantiaAte >= hoje && o.campos.garantiaAte <= em30);
    $('#tela').replaceChildren(barra, r.cortada ? h('p', { class: 'nota' }, 'Calculado sobre as 2.000 OS mais recentes.') : '', h('div', { class: 'rel' },
      tb('Produção por técnico', ['Técnico', 'Serviços', 'Horas', 'Valor'], r.tecnicos.sort((a, b) => b.valor - a.valor).map(t => [nomeU(t.id) || 'Sem técnico', String(t.servicos), t.horas.toFixed(1).replace('.', ','), brl(t.valor)])), tb('Tempo médio por etapa', ['Etapa', 'Passagens', 'Média'], r.tempo.map(t => [t.nome, String(t.n), hr(t.horas)])),
      tb('OS por status (hoje)', ['Status', 'OS', 'Valor'], S.etapas.map(e => [e, l.lista.filter(o => o.stageId === e.id)]).filter(x => x[1].length).map(([e, x]) => [h('span', { class: 'st', cor: e.cor }, h('i'), e.nome), String(x.length), brl(x.reduce((t, o) => t + o.campos.total, 0))])), tb('Vendas por produto', ['Produto', 'Séries', 'Qtd', 'Valor'], r.vendas.sort((a, b) => b.valor - a.valor).map(v => [v.nome, v.series.join(', '), String(v.qtd), brl(v.valor)]), 2),
      tb('Prontas não retiradas', ['OS', 'Cliente', 'Pronta há'], pr.map(o => [ab(o), o.campos.clienteNome, `${dias(o.campos.pronto || o.movida)} dias`]), 2), tb('Garantias vencendo em 30 dias', ['OS', 'Cliente', 'Vence em'], gv.map(o => [ab(o), o.campos.clienteNome, dBR(o.campos.garantiaAte)]), 2)));
  } catch (e) { if (n === seq) $('#tela').replaceChildren(barra, h('p', { class: 'vazio' }, e.message)); }
}
async function configurar() {
  $('#tela').replaceChildren(h('p', { class: 'vazio' }, 'Carregando…'));
  let c; try { c = await api('GET', '/api/config'); } catch (e) { return $('#tela').replaceChildren(h('p', { class: 'vazio' }, e.message)); }
  if (tela !== 'config' || E) return;
  let proxima = c.proximaOs;
  const plano = h('div'), sel = u => h('select', { 'aria-label': `Perfil de ${u.nome}`, value: c.perfis[u.id] || 'leitura', style: 'height:36px;border-radius:7px;border:1px solid #c8d3d9;background:#fff;padding:0 8px', onchange: e => { c.perfis[u.id] = e.target.value; } }, c.papeis.map(p => h('option', { value: p.id }, p.nome)));
  const mostra = (r, fez) => { const erros = r.plano.filter(p => p.ok === false); plano.replaceChildren(h('p', { class: `nota ${erros.length ? 'e' : 'i'}` }, !r.plano.length ? 'O SPA está completo: todos os campos e etapas existem.' : fez ? `${r.plano.length - erros.length} de ${r.plano.length} passos concluídos.` : `${r.plano.length} passos para preparar “${r.nome}”. Nada existente é apagado.`), r.sobras.length ? h('p', { class: 'nota' }, `Etapas que já existiam e continuam no funil: ${r.sobras.join(', ')}. Remova pelo Bitrix se não forem usadas.`) : '', h('ul', { style: 'max-height:260px;overflow:auto;padding-left:18px;margin:0' }, (erros.length ? erros : r.plano).map(p => h('li', null, p.txt, p.erro ? ` — ${p.erro}` : '')))); };
  const rodar = (b, aplicar) => ocupado(b, async () => { const r = await api('POST', '/api/setup', { aplicar }); mostra(r, aplicar); if (aplicar) S = await api('GET', '/api/inicio'); });
  $('#tela').replaceChildren(h('div', { class: 'barra' }, h('h1', null, 'Configurações'), h('button', { class: 'b p', type: 'button', 'data-t': 'Salvando…', onclick: ev => ocupado(ev.currentTarget, async () => { await api('PUT', '/api/config', { perfis: c.perfis, diasParada: Number(c.diasParada), alertaParada: c.alertaParada, tarefaPronto: c.tarefaPronto, ...(+c.proximaOs !== proxima ? { proximaOs: Number(c.proximaOs) } : {}) }); proxima = +c.proximaOs; S = await api('GET', '/api/inicio'); avisar('Configurações salvas.'); }) }, 'Salvar')),
    h('div', { class: 'rel' }, h('section', { class: 'sec' }, h('h2', null, 'Perfis da equipe'), h('p', { style: 'color:var(--sub);margin-bottom:8px' }, 'Administradores do Bitrix já entram como administradores aqui.'), h('table', null, h('tbody', null, S.usuarios.map(u => h('tr', null, h('td', null, u.nome), h('td', { class: 'd' }, sel(u))))))),
      h('div', null, h('section', { class: 'sec', style: 'margin-bottom:16px' }, h('h2', null, 'Avisos automáticos'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: c.alertaParada, onchange: e => { c.alertaParada = e.target.checked; } }), 'Avisar o responsável quando a OS ficar parada'), h('label', { class: 'f', style: 'max-width:210px' }, h('span', null, 'Dias sem mudar de status'), h('input', { type: 'number', min: 1, max: 90, value: c.diasParada, oninput: e => { c.diasParada = e.target.value; } })), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: c.tarefaPronto, onchange: e => { c.tarefaPronto = e.target.checked; } }), 'Criar tarefa “avisar cliente” quando a OS ficar pronta')),
        h('section', { class: 'sec', style: 'margin-bottom:16px' }, h('h2', null, 'Numeração'), h('label', { class: 'f', style: 'max-width:210px' }, h('span', null, 'Número da próxima OS'), h('input', { type: 'number', min: proxima, value: c.proximaOs, oninput: e => { c.proximaOs = e.target.value; } })), h('p', { style: 'color:var(--sub)' }, 'Aumente para continuar a sequência do sistema antigo. Não dá para voltar.')),
        h('section', { class: 'sec' }, h('h2', null, 'Status e campos no Bitrix'), h('p', { style: 'color:var(--sub);margin-bottom:12px' }, 'Para criar, renomear ou reordenar status, use as configurações do funil no Bitrix. O app acompanha.'), h('div', { class: 'tags', style: 'margin-bottom:12px' }, h('button', { class: 'b', type: 'button', onclick: ev => rodar(ev.currentTarget, false) }, 'Conferir SPA'), h('button', { class: 'b', type: 'button', 'data-t': 'Preparando…', onclick: ev => rodar(ev.currentTarget, true) }, 'Preparar SPA')), plano))));
}

(async () => {
  try { S = await api('GET', '/api/inicio'); } catch (e) { return $('#tela').replaceChildren(h('div', { class: 'vazio' }, h('p', null, e.message), h('button', { class: 'b', type: 'button', onclick: () => location.reload() }, 'Tentar de novo'))); }
  const m = location.hash.slice(1); if (S.faltam && pode('config')) return ir('config');
  if (/^os-\d+$/.test(m)) { topo(); return abrir(m.slice(3)); }
  ir(['lista', 'relatorios', 'config'].includes(m) && (m === 'lista' || pode(m)) ? m : 'quadro');
  setInterval(() => { if (!E && !arrastando && !document.hidden && ['quadro', 'lista'].includes(tela) && !$('#camada').childElementCount && !document.activeElement?.closest?.('.barra')) carregar(true); }, 60000);
})();
