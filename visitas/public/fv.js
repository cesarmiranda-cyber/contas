const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = iso => iso ? iso.split('-').reverse().join('/') : '—';
let eu = {}, aba = 'minhas', dados = null, users = [], foco = 'abertas';
const VD = { per: 'mes', de: '', ate: '' };   // filtro de data: '' (qualquer) | hoje | semana | mes (padrão: só o mês corrente) | custom
const clsNome = c => ({ E: 'Clientes Estratégicos' })[c] || c;
const F = { seg: '', ramo: '', tipo: '', classe: '', resp: '', vend: '', sup: '' };

async function api(path, opt = {}) {
  const leitura = !opt.method || opt.method === 'GET';
  let r, j;
  for (let t = 0; ; t++) {                              // leituras repetem sozinhas se a rede ou o gateway falhar (502/503/504)
    try { r = await fetch(path, { ...opt, headers: { 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined }); }
    catch (e) { if (leitura && t < 6) { if (t === 1) { const m = $('#main'); if (m && /Carregando/.test(m.textContent)) m.innerHTML = '<div class="vazio">Iniciando o servidor… aguarde alguns segundos.</div>'; } await new Promise(ok => setTimeout(ok, 2500)); continue; } throw new Error('Sem conexão com o servidor. Tente novamente.'); }
    if (leitura && [502, 503, 504].includes(r.status) && t < 6 && !/\/api\/fv\/dashboard/.test(path)) { await new Promise(ok => setTimeout(ok, 2500)); continue; }
    break;
  }
  j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.error === 'string' ? j.error : (j.error && (j.error.message || j.error.code)) || `Erro ${r.status}${r.status === 504 ? ' (o servidor demorou a responder)' : ''}`);
  return j;
}
// A identidade vem do gateway do Bitrix24 (cabeçalhos que o navegador não forja): não há seletor "Quem é você?".
async function init() {
  try { eu = await api('/api/fv/eu'); } catch (e) { $('#main').innerHTML = `<div class="vazio">${esc(e.message)}</div>`; return; }
  try { users = eu.webhook ? await api('/api/fv/usuarios') : []; } catch { users = []; }
  montaAbas(); carrega();
}
function montaAbas() {
  const abas = [['minhas', 'Registro de Visitas'], ['hist', 'Visita Alterada']];
  if (eu.podeDashboard !== false) abas.push(['dash', 'Dashboard']);
  if (eu.podeConfig) abas.push(['cfg', 'Configurações']);
  if (!abas.some(x => x[0] === aba)) aba = 'minhas';
  $('#tabs').innerHTML = abas.map(([k, t]) => `<button class="${aba === k ? 'on' : ''}" data-k="${k}">${t}</button>`).join('');
  $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => { aba = b.dataset.k; foco = 'abertas'; montaAbas(); carrega(); });
  if (eu.webhook && eu.acesso !== false && !$('#nv')) {
    const b = document.createElement('button'); b.id = 'nv'; b.className = 'btn pri'; b.style.marginLeft = 'auto'; b.textContent = '＋ Nova visita'; b.onclick = novaVisita;
    document.querySelector('.head .wrap').insertBefore(b, $('#tabs'));
  }
}
// Nova visita: registrar uma visita sem esperar o card da fila. Busca a empresa, escolhe segmento/cargo e abre o formulário de registro de sempre.
function novaVisita() {
  modal(`<div class="sh-h"><h3>Nova visita</h3><div class="hint" style="margin-top:4px">Busque a empresa, escolha o segmento e o cargo e registre a visita.</div></div>
    <div class="sh-b"><div class="fld wide" style="margin-top:12px"><label for="nvq">Empresa</label><input id="nvq" type="search" placeholder="Digite pelo menos 2 letras do nome…" autocomplete="off"></div>
    <div id="nvr" class="hint" style="margin-top:8px"></div><div class="err" id="er"></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Cancelar</button></div>`);
  const q = $('#nvq'), r = $('#nvr'); let t = null, seq = 0; q.focus();
  const escolhe = async (empresaId, segmento, cargo, btn) => {
    $('#er').classList.remove('on'); btn.disabled = true;
    try { const x = await api('/api/fv/nova-visita', { method: 'POST', body: { empresaId, segmento, cargo } }); registrar(x.cardId); }
    catch (e) { $('#er').textContent = e.message; $('#er').classList.add('on'); btn.disabled = false; }
  };
  q.oninput = () => {
    clearTimeout(t); const v = q.value.trim(), n = ++seq;
    if (v.length < 2) { r.innerHTML = ''; return; }
    r.textContent = 'Buscando…';
    t = setTimeout(async () => {
      try {
        const l = await api('/api/fv/empresas?q=' + encodeURIComponent(v)); if (n !== seq) return;
        r.innerHTML = l.length ? l.map(e => `<div class="rg" style="margin:8px 0"><div class="rg-h"><b>${esc(e.nome)}</b></div><div class="acts" style="margin-top:6px">${e.opcoes.map(o => `<button class="btn sm" data-e="${e.id}" data-s="${esc(o.segmento)}" data-c="${esc(o.cargo)}">${esc(o.segmento)} · ${esc(o.cargo)}</button>`).join('')}</div></div>`).join('')
          : 'Nenhuma empresa encontrada entre as suas. Só aparecem as empresas em que você é o responsável.';
        r.querySelectorAll('button[data-e]').forEach(b => b.onclick = () => escolhe(+b.dataset.e, b.dataset.s, b.dataset.c, b));
      } catch (e) { if (n === seq) r.textContent = e.message; }
    }, 300);
  };
}
let TELA = 0;                                           // a cada troca de tela: respostas atrasadas de uma tela já trocada são descartadas
async function carrega() {
  document.body.classList.add('wide');
  const t = ++TELA, m = $('#main');
  m.classList.remove('carregando');
  if (eu.acesso === false) { m.innerHTML = '<div class="vazio">Seu departamento não tem acesso ao Registro de Visitas. Peça a um administrador.</div>'; return; }
  if (!eu.webhook && aba !== 'cfg') { m.innerHTML = `<div class="vazio">O Bitrix24 ainda não está conectado ao app. ${eu.podeConfig ? 'Abra <b>Configurações</b> e informe o webhook de entrada.' : 'Peça a um administrador para concluir a configuração.'}</div>`; return; }
  m.innerHTML = '<div class="vazio">Carregando…</div>';
  try {
    if (aba === 'minhas') await carregaVisitas();
    else if (aba === 'hist') {
      const h = await api('/api/fv/historico'); let ids = [];
      try { ids = (await api('/api/fv/visitas?escopo=auto&page=1&size=1&status=abertas&soIds=1')).ids; } catch { /* sem a lista de abertas */ }
      if (t !== TELA) return;
      dados = { hoje: null, visitas: ids.map(id => ({ id, parcial: true })) }; hist(h);
    } else if (aba === 'dash') await dashboard();
    else cfg();
  } catch (e) { if (t === TELA) m.innerHTML = `<div class="vazio">${esc(e.message)}</div>`; }
}
// Configurações: o nosso painel de configuração (conexão com o Bitrix24, regras da fila, acessos, auditoria), em quadro embutido.
function cfg() { $('#main').innerHTML = '<iframe class="cfgf" src="/legado.html?so=cfg" title="Configurações"></iframe>'; }

const VP = (() => { try { return { view: 'cards', ord: 'data', dir: 1, ...JSON.parse(localStorage.getItem('fv.vp') || '{}') }; } catch { return { view: 'cards', ord: 'data', dir: 1 }; } })();
const salvaVP = () => { try { localStorage.setItem('fv.vp', JSON.stringify({ view: VP.view, ord: VP.ord, dir: VP.dir })); } catch {} };
try { Object.assign(F, JSON.parse(localStorage.getItem('fv.f') || '{}')); } catch {}
const salvaF = () => { try { localStorage.setItem('fv.f', JSON.stringify({ seg: F.seg, tipo: F.tipo, classe: F.classe })); } catch {} };
const VQ = { page: 1, size: 20 };
const KQ = { por: 30 };                     // visitas por coluna no Kanban
const consultaVisitas = (extra = {}) => new URLSearchParams(Object.entries({ escopo: 'auto', page: VQ.page, size: VP.view === 'kanban' ? KQ.por : VQ.size, kanban: VP.view === 'kanban' ? '1' : '', q: F.q || '', status: VP.view === 'kanban' && foco === 'abertas' ? 'todas' : foco, per: VD.per, de: VD.de, ate: VD.ate, seg: F.seg, ramo: F.ramo, tipo: F.tipo, classe: F.classe, resp: F.resp, vend: F.vend, sup: F.sup, ord: VP.ord, dir: VP.dir, ...extra }).filter(([, v]) => v !== '' && v != null)).toString();
let reqVisitas = 0;
async function carregaVisitas() {
  const n = ++reqVisitas;
  $('#main').classList.add('carregando');
  try { const r = await api('/api/fv/visitas?' + consultaVisitas()); if (n !== reqVisitas || aba !== 'minhas') return; dados = r; VQ.page = r.pagina; lista(); }
  catch (e) { if (n === reqVisitas && aba === 'minhas') $('#main').innerHTML = `<div class="vazio">${esc(e.message)}</div>`; }
  finally { if (aba === 'minhas') $('#main').classList.remove('carregando'); }
}
const refaz = (resetaPagina = true) => { if (resetaPagina) VQ.page = 1; return carregaVisitas(); };
let tDebounce = null;
function lista() {
  const v = dados.visitas, c = dados.counts, op = dados.opcoes, verEquipe = dados.visao !== 'minhas';
  const opt = (arr, cur) => arr.map(([a, b]) => `<option value="${esc(a)}" ${String(cur) === String(a) ? 'selected' : ''}>${esc(b)}</option>`).join('');
  const grupos = [['atrasada', 'Atrasadas'], ['dia', 'Hoje'], ['aguardando', 'Em aberto · próximas'], ['finalizado', 'Encerradas'], ['naorealizada', 'Não realizadas']];
  const corpo = !v.length ? '<div class="vazio">Nenhuma visita neste filtro.</div>' : VP.view === 'kanban' ? kanban(v, verEquipe) : (VP.view === 'tabela' && !CELULAR()) ? tabelaVisitas(v, verEquipe) : grupos.map(([k, t]) => {
    const g = v.filter(x => x.situacao === k);
    return g.length ? `<h2>${t} <em>${g.length}</em></h2><div class="list cards">${g.map(linha).join('')}</div>` : '';
  }).join('');
  const de = (dados.pagina - 1) * dados.tamanho + 1, ate = Math.min(dados.total, dados.pagina * dados.tamanho);
  const janela = (() => { const a = Math.max(1, dados.pagina - 2), b = Math.min(dados.paginas, a + 4); return Array.from({ length: b - a + 1 }, (_, i) => a + i); })();
  const filtrado = F.seg || F.ramo || F.tipo || F.classe || F.resp || F.vend || F.sup || foco !== 'abertas' || (VD.per && VD.per !== 'mes') || F.q;
  $('#main').innerHTML = `
    <div class="stats s5">
      <button class="stat ${foco === 'abertas' ? 'on' : ''}" data-f="abertas"><i>◷</i><div><b>${c.abertas}</b><span>Em aberto</span></div></button>
      <button class="stat red ${foco === 'atrasada' ? 'on' : ''}" data-f="atrasada"><i>!</i><div><b>${c.atrasada}</b><span>Atrasadas</span></div></button>
      <button class="stat amber ${foco === 'dia' ? 'on' : ''}" data-f="dia"><i>★</i><div><b>${c.dia}</b><span>Hoje</span></div></button>
      <button class="stat green ${foco === 'finalizado' ? 'on' : ''}" data-f="finalizado"><i>✓</i><div><b>${c.finalizado}</b><span>Encerradas</span></div></button>
      <button class="stat gray ${foco === 'naorealizada' ? 'on' : ''}" data-f="naorealizada"><i>✕</i><div><b>${c.naorealizada}</b><span>Não realizadas</span></div></button>
    </div>
    ${dados.ocultos && eu.podeConfig ? `<div class="info"><b>${dados.ocultos}</b> visita(s) não aparecem por falta de <b>Última visita</b> no cadastro da empresa. Preencha em Configurações → Cadastrar Última visita.</div>` : ''}
    ${verEquipe ? `<div class="info">${dados.visao === 'tudo' ? 'Você está vendo as visitas de <b>todos</b>.' : 'Você está vendo as visitas da <b>sua equipe</b>.'}${dados.bitrix ? ' Aplicadas também as suas permissões do Bitrix24.' : ''}</div>` : ''}
    <div class="filters ${FX.aberto ? 'open' : ''}">
      <input id="fq" type="search" placeholder="Buscar empresa…" value="${esc(F.q || '')}">
      <select id="fst" title="Status">${opt([['abertas', 'Status: Em aberto'], ['atrasada', 'Status: Atrasadas'], ['dia', 'Status: Hoje'], ['finalizado', 'Status: Encerradas'], ['naorealizada', 'Status: Não realizadas'], ['todas', 'Status: Todas']], foco)}</select>
      <select id="fdt" title="Data programada">${opt([['', 'Data: qualquer'], ['hoje', 'Data: hoje'], ['semana', 'Data: esta semana'], ['mes', 'Data: este mês'], ['proximos', 'Data: próximos meses'], ['custom', 'Data: personalizado']], VD.per)}</select>
      ${VD.per === 'custom' ? `<input id="fde" type="date" value="${VD.de}" title="De"><input id="fate" type="date" value="${VD.ate}" title="Até">` : ''}
      ${verEquipe ? `<select id="fr"><option value="">Todos os responsáveis</option>${opt(op.responsaveis.map(x => [x.id, x.nome]), F.resp)}</select>` : ''}
      ${(op.supervisores || []).length || F.sup ? `<select id="fsup" title="Visitas que o supervisor acompanhou"><option value="">Supervisor: todos</option><option value="todos" ${F.sup === 'todos' ? 'selected' : ''}>Com supervisor (qualquer)</option>${opt((op.supervisores || []).map(x => [x.id, x.nome]), F.sup)}</select>` : ''}
      <select id="fv"><option value="">Todos os vendedores</option>${opt(op.vendedores.map(x => [x.id, x.nome]), F.vend)}</select>
      ${op.ramos.length || F.ramo ? `<select id="fra" title="Segmento do cadastro da empresa"><option value="">Segmento da empresa: todos</option>${opt(op.ramos.map(x => [x.id, x.nome]), F.ramo)}</select>` : ''}
      <select id="fs" title="Linha de negócio"><option value="">Todas as linhas (Motores, Peças…)</option>${opt(op.segmentos.map(s => [s, s]), F.seg)}</select>
      ${(op.tipos || []).length || F.tipo ? `<select id="ft"><option value="">Industrial e marítimo</option>${opt([['industrial', 'Industrial'], ['marítimo', 'Marítimo']], F.tipo)}</select>` : ''}
      <select id="fc"><option value="">Todas as classes</option>${opt([['A', 'Classe A'], ['B', 'Classe B'], ['C', 'Classe C'], ['E', 'Clientes Estratégicos']], F.classe)}</select>
    </div>
    <div class="bar2"><button class="btn sm fxb" id="fxb">${FX.aberto ? 'Ocultar filtros' : 'Filtros'}${filtrado ? ' •' : ''}</button><span class="hint">${dados.total ? `${de}–${ate} de ${dados.total}` : '0'} visita(s)${filtrado ? ' · <a href="#" id="flimpa">limpar filtros</a>' : ''}</span>
      <div class="bar2r"><label class="sl2">Ordenar<select id="fo">${opt([['data', 'Situação e data'], ['prazo', 'Data programada'], ['empresa', 'Empresa'], ['segmento', 'Segmento'], ['cargo', 'Cargo'], ['classe', 'Classe'], ...(verEquipe ? [['responsavel', 'Responsável']] : [])], VP.ord)}</select></label>
        <div class="seg2"><button data-vw="cards" class="${VP.view === 'cards' ? 'on' : ''}" title="Cartões">▦ Cartões</button><button data-vw="tabela" class="${VP.view === 'tabela' ? 'on' : ''}" title="Tabela">☰ Tabela</button><button data-vw="kanban" class="${VP.view === 'kanban' ? 'on' : ''}" title="Kanban">▥ Kanban</button></div>
        <button class="btn sm" id="vcsv">Exportar CSV</button></div></div>
    ${corpo}
    ${dados.total > 0 && VP.view !== 'kanban' ? `<div class="pager"><div class="pg-i">Itens por página <select id="psz">${VP.view === 'kanban' ? opt([[50, '50'], [100, '100'], [200, '200']], Math.max(VQ.size, 50)) : opt([[10, '10'], [20, '20'], [50, '50'], [100, '100']], VQ.size)}</select></div>
      <div class="pg-b"><button data-p="1" ${dados.pagina <= 1 ? 'disabled' : ''} title="Primeira">«</button><button data-p="${dados.pagina - 1}" ${dados.pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button>
      ${janela.map(n => `<button data-p="${n}" class="${n === dados.pagina ? 'on' : ''}">${n}</button>`).join('')}
      <button data-p="${dados.pagina + 1}" ${dados.pagina >= dados.paginas ? 'disabled' : ''}>Próxima ›</button><button data-p="${dados.paginas}" ${dados.pagina >= dados.paginas ? 'disabled' : ''} title="Última">»</button></div></div>` : ''}`;
  $('#fxb').onclick = () => { FX.aberto = !FX.aberto; document.querySelector('.filters').classList.toggle('open', FX.aberto); $('#fxb').textContent = FX.aberto ? 'Ocultar filtros' : 'Filtros' + (filtrado ? ' •' : ''); };
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { foco = foco === b.dataset.f ? 'abertas' : b.dataset.f; refaz(); });
  const q = $('#fq'); q.oninput = () => { F.q = q.value; clearTimeout(tDebounce); tDebounce = setTimeout(async () => { const p = q.selectionStart; await refaz(); const n = $('#fq'); if (n) { n.focus(); n.setSelectionRange(p, p); } }, 350); };
  $('#fst').onchange = e => { foco = e.target.value; refaz(); };
  $('#fdt').onchange = e => { VD.per = e.target.value; if (VD.per === 'custom' && !VD.de) { VD.de = dados.hoje; VD.ate = dados.hoje; } refaz(); };
  if ($('#fde')) $('#fde').onchange = e => { VD.de = e.target.value; refaz(); };
  if ($('#fate')) $('#fate').onchange = e => { VD.ate = e.target.value; refaz(); };
  if ($('#fr')) $('#fr').onchange = e => { F.resp = e.target.value; refaz(); };
  $('#fv').onchange = e => { F.vend = e.target.value; refaz(); };
  if ($('#fsup')) $('#fsup').onchange = e => { F.sup = e.target.value; if (F.sup) { foco = 'finalizado'; Object.assign(VD, { per: '', de: '', ate: '' }); } refaz(); };
  if ($('#fra')) $('#fra').onchange = e => { F.ramo = e.target.value; refaz(); };
  $('#fs').onchange = e => { F.seg = e.target.value; salvaF(); refaz(); };
  if ($('#ft')) $('#ft').onchange = e => { F.tipo = e.target.value; salvaF(); refaz(); };
  $('#fc').onchange = e => { F.classe = e.target.value; salvaF(); refaz(); };
  $('#fo').onchange = e => { VP.ord = e.target.value; VP.dir = 1; salvaVP(); refaz(); };
  document.querySelectorAll('[data-vw]').forEach(b => b.onclick = () => { VP.view = b.dataset.vw; salvaVP(); lista(); });
  document.querySelectorAll('tr.gh').forEach(tr => tr.onclick = e => {
    if (e.target.closest('a')) return;
    const k = tr.dataset.gt, abrir = !GA.has(k); abrir ? GA.add(k) : GA.delete(k);
    tr.querySelector('.chev').textContent = abrir ? '▾' : '▸';
    const bt = tr.querySelector('[data-tg]'); if (bt) bt.textContent = abrir ? 'Recolher' : 'Ver visitas';
    document.querySelectorAll('tr.gc').forEach(r => { if (r.dataset.gc === k) r.hidden = !abrir; });
  });
  document.querySelectorAll('[data-oc]').forEach(th => th.onclick = () => { const o = th.dataset.oc; VP.dir = VP.ord === o ? -VP.dir : 1; VP.ord = o; salvaVP(); refaz(); });
  document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { VQ.page = +b.dataset.p; refaz(false); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('#psz') && ($('#psz').onchange = e => { VQ.size = +e.target.value; refaz(); });
  if ($('#flimpa')) $('#flimpa').onclick = e => { e.preventDefault(); Object.assign(F, { seg: '', ramo: '', tipo: '', classe: '', resp: '', vend: '', sup: '', q: '' }); foco = 'abertas'; Object.assign(VD, { per: 'mes', de: '', ate: '' }); salvaF(); refaz(); };
  $('#vcsv').onclick = async () => {
    const todas = (await api('/api/fv/visitas?' + consultaVisitas({ page: 1, size: 5000 }))).visitas;
    const q2 = x => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const csv = ['Empresa;Segmento;Cargo;Classe;Tipo;Responsável;Última visita;Programada;Situação;Dias', ...todas.map(c => [c.empresa, c.segmento, c.cargo, c.classe, c.tipoEmpresa, c.responsavelNome, fmt(c.ultima), fmt(c.data), c.situacao, c.dias].map(q2).join(';'))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })); a.download = 'registro-de-visitas.csv'; a.click();
  };
  document.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => registrar(+b.dataset.reg));
  document.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => reagendarVisita(+b.dataset.rep));
  document.querySelectorAll('[data-part]').forEach(b => b.onclick = e => { e.preventDefault(); participantes(+b.dataset.part); });
  document.querySelectorAll('[data-ver]').forEach(b => b.onclick = e => { e.stopPropagation(); verRegistro(+b.dataset.ver); });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); excluirCards([+b.dataset.del]); });
  document.querySelectorAll('[data-nrm]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); motivoNR([+b.dataset.nrm]); });
  document.querySelectorAll('[data-edc]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); editarCard(+b.dataset.edc); });
  if (VP.view === 'kanban') ligaKanban();
}

// ---- Kanban: colunas = situação da visita; cada empresa vira um cartão agrupado com as suas linhas ----
const KCOLS = [['atrasada', 'Atrasada', '#D93A3A'], ['dia', 'Dia da visita', '#F5A623'], ['aguardando', 'Aguardando visita', '#2066b0'], ['finalizado', 'Encerrado', '#16a34a'], ['naorealizada', 'Não realizada', '#94a3b8']];
const KABERTOS = new Set();                 // cartões de empresa expandidos
const prazoTxt = c => c.situacao === 'finalizado' ? `Encerrada${c.encerradoEm ? ' em ' + fmt(c.encerradoEm) : ''}` : c.situacao === 'naorealizada' ? 'Não realizada' : c.dias === null ? 'Sem data' : c.situacao === 'dia' ? 'Hoje' : c.dias < 0 ? `${-c.dias} dia(s) de atraso` : `em ${c.dias} dia(s)`;
function gruposKanban(v) {                   // { coluna: [ [visitas da mesma empresa] ] }
  const out = {};
  for (const [k] of KCOLS) {
    const mapa = new Map();
    for (const c of v.filter(x => x.situacao === k)) { const id = c.empresaId || `s${c.id}`; (mapa.get(id) || mapa.set(id, []).get(id)).push(c); }
    out[k] = [...mapa.values()];
  }
  return out;
}
function kanban(v, verEquipe) {
  if (!v.length) return '<div class="vazio">Nenhuma visita neste filtro.</div>';
  const g = gruposKanban(v);
  const cols = KCOLS.filter(([k]) => g[k].length || foco === 'abertas' || foco === 'todas' || foco === k);       // todas as colunas (inclusive Não realizada) ficam sempre visíveis
  return `<div class="kb">${cols.map(([k, t, cor]) => {
    const n = g[k].reduce((a, x) => a + x.length, 0), tot = (dados.colunas && dados.colunas[k]) ?? n;
    return `<section class="kcol" data-kcol="${k}" style="--kc:${cor}"><header><b>${t}</b><span class="kn" title="${g[k].length} empresa(s) nesta tela">${tot}</span></header>
      <div class="kbody">${g[k].map(grp => cartaoKanban(grp, k, verEquipe)).join('') || '<div class="kvazio">Solte aqui</div>'}${tot > n ? `<button class="btn sm" data-kmais="1">Mostrando ${n} de ${tot} · ver mais</button>` : ''}</div></section>`;
  }).join('')}</div><div class="hint" style="margin:8px 2px">Arraste um cartão: para <b>Encerrado</b> abre o registro da visita; para <b>Aguardando visita</b> abre a alteração de data; para <b>Não realizada</b> pede o motivo. As colunas Atrasada e Dia da visita seguem a data programada. Clique na empresa para abrir e editar o agrupamento.</div>`;
}
function cartaoKanban(grp, col, verEquipe) {
  const c0 = grp[0], key = `${col}|${c0.empresaId || c0.id}`, aberto = KABERTOS.has(key);
  const ids = grp.map(x => x.id), pior = grp.slice().sort((a, b) => (a.data || '9').localeCompare(b.data || '9'))[0];
  const linhas = [...new Set(grp.map(x => x.segmento))];
  const resp = [...new Set(grp.map(x => x.responsavelNome).filter(Boolean))];
  const abertas = col === 'atrasada' || col === 'dia' || col === 'aguardando';
  const linhaItem = x => `<div class="ki" draggable="true" data-kid="${x.id}" data-kcol="${col}"><span class="lin lin-${esc(R_norm(x.segmento))}">${esc(x.segmento)}</span><span class="kid" title="${esc(prazoTxt(x))}">${fmt(x.data)}</span>
      <span class="kia">${col === 'naorealizada' ? `<button class="btn sm ${x.motivoNR ? '' : 'pri'}" data-nrm="${x.id}" title="${esc(x.motivoNR || 'Motivo não informado')}">${x.motivoNR ? 'Motivo' : 'Informar motivo'}</button>` : ''}${eu.podeExcluir ? `<button class="btn sm danger" data-del="${x.id}" title="Excluir visita">🗑</button>` : ''}${col === 'finalizado' ? `<button class="btn sm pri" data-ver="${x.id}">Ver registro</button><button class="btn sm" data-edc="${x.id}" title="Editar o registro da visita">✎</button>` : ''}${abertas ? `<button class="btn sm pri" data-reg="${x.id}" title="Registrar visita">Registrar</button><button class="btn sm" data-rep="${x.id}" title="Alterar visita (nova data)">↻</button>` : ''}</span></div>`;
  return `<article class="kc ${col}" draggable="true" data-kkey="${esc(key)}" data-ids="${ids.join(',')}" data-kcol="${col}">
    <div class="kc-h"><a href="#" class="kc-n" data-kg="${esc(key)}" title="Abrir agrupamento">${esc(c0.empresa)}</a>${grp.length > 1 ? `<span class="kn2" title="${grp.length} visitas">${grp.length}</span>` : ''}</div>
    <div class="kc-m">${esc([c0.segmentoEmpresa, c0.tipoEmpresa].filter(Boolean).join(' · '))}</div>
    <div class="kc-l">${linhas.map(l => `<span class="lin lin-${esc(R_norm(l))}">${esc(l)}</span>`).join('')}</div>
    <div class="kc-d"><b>${fmt(pior.data)}</b><span class="kp">${prazoTxt(pior)}</span></div>
    ${verEquipe && resp.length ? `<div class="kc-r" title="${esc(resp.join(', '))}"><i>${esc(ini(resp[0]))}</i>${esc(resp[0])}${resp.length > 1 ? ` <em>+${resp.length - 1}</em>` : ''}</div>` : ''}
    <div class="kc-a"><button class="btn sm" data-kg="${esc(key)}">Abrir</button>${grp.length > 1 ? `<button class="btn sm" data-ktg="${esc(key)}">${aberto ? 'Recolher ▴' : 'Ver linhas ▾'}</button>` : abertas ? `<button class="btn sm pri" data-reg="${c0.id}">Registrar</button>` : col === 'finalizado' ? `<button class="btn sm pri" data-ver="${c0.id}">Ver registro</button><button class="btn sm" data-edc="${c0.id}" title="Editar o registro da visita">✎ Editar</button>` : col === 'naorealizada' ? `<button class="btn sm ${c0.motivoNR ? '' : 'pri'}" data-nrm="${c0.id}">${c0.motivoNR ? 'Motivo' : 'Informar motivo'}</button>` : ''}${eu.podeExcluir && grp.length === 1 ? `<button class="btn sm danger" data-del="${c0.id}" title="Excluir visita">🗑</button>` : ''}</div>
    ${grp.length > 1 ? `<div class="kc-i" ${aberto ? '' : 'hidden'}>${grp.map(linhaItem).join('')}</div>` : ''}</article>`;
}
function aviso(msg, erro) {
  let el = $('#kaviso'); if (!el) { el = document.createElement('div'); el.id = 'kaviso'; document.body.appendChild(el); }
  el.textContent = msg; el.className = 'on' + (erro ? ' erro' : ''); clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.className = ''; }, 5200);
}
function ligaKanban() {
  document.querySelectorAll('[data-kmais]').forEach(b => b.onclick = () => { KQ.por += 30; refaz(); });
  document.querySelectorAll('[data-ktg]').forEach(b => b.onclick = e => { e.stopPropagation(); const k = b.dataset.ktg, c = b.closest('.kc'), box = c.querySelector('.kc-i'); const abrir = !KABERTOS.has(k); abrir ? KABERTOS.add(k) : KABERTOS.delete(k); box.hidden = !abrir; b.textContent = abrir ? 'Recolher ▴' : 'Ver linhas ▾'; });
  document.querySelectorAll('[data-kg]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); abreGrupo(b.dataset.kg); });
  let arrastando = null;                                           // { ids: [..], col }
  document.querySelectorAll('.kc, .ki').forEach(el => {
    el.ondragstart = e => {
      e.stopPropagation();
      arrastando = el.classList.contains('ki') ? { ids: [+el.dataset.kid], col: el.dataset.kcol } : { ids: el.dataset.ids.split(',').map(Number), col: el.dataset.kcol };
      el.classList.add('arrasta'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', arrastando.ids.join(',')); } catch {}
      if (eu.podeExcluir) $('#lixeira').classList.add('on');
    };
    el.ondragend = () => { el.classList.remove('arrasta'); document.querySelectorAll('.kcol.alvo').forEach(c => c.classList.remove('alvo')); arrastando = null; const lx = $('#lixeira'); if (lx) lx.classList.remove('on', 'alvo'); };
  });
  if (eu.podeExcluir) {                                            // arrastar para a lixeira exclui (pede confirmação)
    let lx = $('#lixeira'); if (!lx) { lx = document.createElement('div'); lx.id = 'lixeira'; lx.textContent = '🗑 Solte aqui para excluir a visita'; document.body.appendChild(lx); }
    lx.ondragover = e => { if (!arrastando) return; e.preventDefault(); lx.classList.add('alvo'); };
    lx.ondragleave = () => lx.classList.remove('alvo');
    lx.ondrop = e => { e.preventDefault(); lx.classList.remove('on', 'alvo'); const ids = arrastando ? arrastando.ids : []; arrastando = null; if (ids.length) excluirCards(ids); };
  }
  document.querySelectorAll('.kcol').forEach(col => {
    col.ondragover = e => { if (!arrastando) return; e.preventDefault(); col.classList.add('alvo'); };
    col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('alvo'); };
    col.ondrop = e => { e.preventDefault(); col.classList.remove('alvo'); if (arrastando) moveKanban(arrastando.ids, arrastando.col, col.dataset.kcol); arrastando = null; };
  });
}
// Mover um cartão: Encerrado = registrar a visita; Aguardando = alterar a data; as demais colunas dependem da data.
function moveKanban(ids, de, para) {
  if (de === para) return;
  if (de === 'finalizado' || de === 'naorealizada') return aviso('Visitas encerradas ou não realizadas não podem ser movidas.', true);
  if (para === 'finalizado') return ids.length === 1 ? registrar(ids[0]) : abreGrupoIds(ids, 'Registre a visita de cada linha para encerrar o grupo.');
  if (para === 'aguardando') return ids.length === 1 ? reagendarVisita(ids[0]) : reagendarGrupo(ids);
  if (para === 'naorealizada') return motivoNR(ids, true);
  aviso(`A coluna "${para === 'dia' ? 'Dia da visita' : 'Atrasada'}" é definida pela data programada. Para mudar a data, solte em "Aguardando visita" (Alterar visita).`, true);
}
function abreGrupo(key) {
  const [col, emp] = key.split('|');
  const grp = dados.visitas.filter(x => String(x.empresaId || x.id) === emp);
  abreGrupoIds(grp.map(x => x.id), '');
}
function abreGrupoIds(ids, nota) {
  const grp = ids.map(achar).filter(Boolean); if (!grp.length) return;
  const c0 = grp[0], aberta = x => x.situacao === 'atrasada' || x.situacao === 'dia' || x.situacao === 'aguardando';
  const pl = { atrasada: ['#D93A3A', '#fff'], dia: ['#F5A623', '#2b1d00'], aguardando: ['#2066b0', '#fff'], finalizado: ['#16a34a', '#fff'], naorealizada: ['#94a3b8', '#fff'] };
  const eq = [['vendedor', 'Vendedor'], ['supervisor', 'Supervisor'], ['coordenador', 'Coordenador'], ['gerente', 'Gerente'], ['diretor', 'Diretor']].filter(([k]) => c0.equipe && c0.equipe[k]).map(([k, t]) => `<span class="tag" title="${t}">${t}: ${esc(c0.equipe[k])}</span>`).join(' ');
  const abertas = grp.filter(aberta);
  modal(`<div class="sh-h"><h3>${c0.urlEmpresa ? `<a href="${esc(c0.urlEmpresa)}" target="_top">${esc(c0.empresa)}</a>` : esc(c0.empresa)}</h3>
      <div class="chips">${c0.segmentoEmpresa ? `<span class="tag emp">${esc(c0.segmentoEmpresa)}</span>` : ''}${c0.tipoEmpresa ? `<span class="tag">${esc(c0.tipoEmpresa)}</span>` : ''}<span class="tag">${grp.length} visita(s)</span></div></div>
    <div class="sh-b">${nota ? `<div class="info">${esc(nota)}</div>` : ''}${eq ? `<div class="kg-eq">${eq}</div>` : ''}
      <div class="tw"><table><tr><th>Linha</th><th>Cargo</th><th>Classe</th><th>Responsável</th><th>Última visita</th><th>Programada</th><th>Prazo</th><th></th></tr>${grp.map(x => `<tr><td><span class="lin lin-${esc(R_norm(x.segmento))}">${esc(x.segmento)}</span></td><td>${esc(x.cargo)}</td><td>${esc(x.classe === 'E' ? 'Estratégico' : x.classe)}</td><td>${esc(x.responsavelNome)}</td><td>${x.ultima ? fmt(x.ultima) : '—'}</td><td>${fmt(x.data)}</td><td><span class="pl2" style="background:${pl[x.situacao][0]};color:${pl[x.situacao][1]}">${prazoTxt(x)}</span></td>
        <td style="white-space:nowrap">${x.situacao === 'naorealizada' ? `<button class="btn sm ${x.motivoNR ? '' : 'pri'}" data-nrm="${x.id}">${x.motivoNR ? 'Motivo' : 'Informar motivo'}</button> ` : ''}${eu.podeExcluir ? `<button class="btn sm danger" data-del="${x.id}" title="Excluir visita">🗑</button> ` : ''}${x.situacao === 'finalizado' ? `<button class="btn sm pri" data-ver="${x.id}">Ver registro</button> <button class="btn sm" data-edc="${x.id}">✎ Editar</button>` : ''}${aberta(x) ? `<button class="btn sm pri" data-greg="${x.id}">Registrar</button> <button class="btn sm" data-grep="${x.id}">Alterar</button> <button class="btn sm" data-gpart="${x.id}">Participantes</button>` : ''}${x.urlCard ? ` <a href="${esc(x.urlCard)}" target="_top" class="hint">card</a>` : ''}</td></tr>`).join('')}</table></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Fechar</button>${abertas.length > 1 ? '<button class="btn" id="gall">Alterar a data de todas</button>' : ''}</div>`);
  document.querySelectorAll('[data-greg]').forEach(b => b.onclick = () => registrar(+b.dataset.greg));
  document.querySelectorAll('[data-grep]').forEach(b => b.onclick = () => reagendarVisita(+b.dataset.grep));
  document.querySelectorAll('[data-gpart]').forEach(b => b.onclick = () => participantes(+b.dataset.gpart));
  document.querySelectorAll('#sheet [data-ver]').forEach(b => b.onclick = () => verRegistro(+b.dataset.ver));
  document.querySelectorAll('#sheet [data-del]').forEach(b => b.onclick = () => excluirCards([+b.dataset.del]));
  document.querySelectorAll('#sheet [data-nrm]').forEach(b => b.onclick = () => motivoNR([+b.dataset.nrm]));
  document.querySelectorAll('#sheet [data-edc]').forEach(b => b.onclick = () => editarCard(+b.dataset.edc));
  if ($('#gall')) $('#gall').onclick = () => reagendarGrupo(abertas.map(x => x.id));
}
// Alterar a data de várias visitas da mesma empresa de uma vez (mesmas regras: a partir de hoje, motivo obrigatório exceto classe E).
function reagendarGrupo(ids) {
  const grp = ids.map(achar).filter(Boolean); if (!grp.length) return;
  const hojeIso = (dados && dados.hoje) || new Date().toISOString().slice(0, 10), min = grp.map(x => x.altMin || hojeIso).sort().pop(), livre = grp.every(x => x.livre || x.classe === 'E');
  modal(`<div class="sh-h"><h3>Alterar visitas</h3><div class="chips"><span class="tag seg">${esc(grp[0].empresa)}</span>${grp.map(x => `<span class="tag">${esc(x.segmento)} · ${esc(x.cargo)}</span>`).join('')}</div></div>
    <div class="sh-b"><div class="info">A mesma data e o mesmo motivo valem para as ${grp.length} visitas. A data deve ser <b>de hoje em diante</b>${livre ? '; o motivo é opcional (classe E).' : ' e o <b>motivo</b> é obrigatório.'}</div>
    <div class="fld"><label>Nova data <i>*</i> <span class="hint">(a partir de ${fmt(min)})</span></label><input type="date" id="nd" min="${min}" value="${min}"></div>
    <div class="fld"><label>Motivo ${livre ? '<span class="hint">(opcional)</span>' : '<i>*</i>'}</label><textarea id="mo" placeholder="Por que as visitas mudam de data?"></textarea></div><div class="err" id="er"></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Cancelar</button><button class="btn pri" id="ok">Alterar visitas</button></div>`);
  $('#ok').onclick = async () => {
    $('#ok').disabled = true; $('#er').classList.remove('on');
    const falhas = [];
    for (const x of grp) { try { await api(`/api/fv/cards/${x.id}/reprogramar`, { method: 'POST', body: { nova: $('#nd').value, motivo: $('#mo').value } }); } catch (e) { falhas.push(`${x.segmento} · ${x.cargo}: ${e.message}`); } }
    if (!falhas.length) { fecha(true); carrega(); return; }
    $('#er').textContent = falhas.join(' | '); $('#er').classList.add('on'); $('#ok').disabled = false; carregaVisitas();
  };
}

// ---- Participantes: quem acompanha a visita (equipe do cadastro da empresa + extras adicionados aqui). Qualquer um registra, sem duplicar. ----
function participantes(id) {
  const c = achar(id); if (!c) return;
  let extras = (c.participantes || []).map(x => ({ id: x.id, nome: x.nome }));
  const nomeDe = uid => (users.find(u => +u.id === +uid) || {}).nome || `Usuário ${uid}`;
  const eq = [['vendedor', 'Vendedor'], ['supervisor', 'Supervisor'], ['coordenador', 'Coordenador'], ['gerente', 'Gerente'], ['diretor', 'Diretor']].filter(([k]) => c.equipe && c.equipe[k]);
  const desenha = () => {
    modal(`<div class="sh-h"><h3>Participantes da visita</h3><div class="chips"><span class="tag seg">${esc(c.empresa)}</span><span class="tag">${esc(c.segmento)}</span><span class="tag">Programada: ${fmt(c.data)}</span></div></div>
      <div class="sh-b"><div class="info">A visita é <b>uma só</b>: qualquer participante pode registrá-la e ela não é duplicada. Quem for adicionado aqui passa a <b>enxergar esta visita</b> na própria lista.</div>
        <h4 style="margin:12px 0 6px">Responsável pela visita</h4><div class="kg-eq">${eq.map(([k, t]) => `<span class="tag">${t}: ${esc(c.equipe[k])}</span>`).join('') || `<span class="hint">${esc(c.responsavelNome || 'Sem responsável')}</span>`}</div>
        <h4 style="margin:12px 0 6px">Adicionados nesta visita</h4>
        <div class="kg-eq">${extras.map(x => `<span class="tag">${esc(x.nome)} <a href="#" data-rm="${x.id}" title="Remover">✕</a></span>`).join('') || '<span class="hint">Ninguém adicionado.</span>'}</div>
        <div class="fld" style="margin-top:12px"><label>Adicionar pessoa</label><select id="pp"><option value="">Escolha…</option>${users.filter(u => !extras.some(x => +x.id === +u.id)).map(u => `<option value="${u.id}">${esc(u.nome)}</option>`).join('')}</select></div>
        <div class="err" id="er"></div></div>
      <div class="sh-f"><button class="btn" data-fecha="1">Fechar</button><button class="btn pri" id="ok">Salvar participantes</button></div>`);
    $('#pp').onchange = e => { if (e.target.value) { extras.push({ id: +e.target.value, nome: nomeDe(e.target.value) }); desenha(); } };
    document.querySelectorAll('[data-rm]').forEach(a => a.onclick = e => { e.preventDefault(); extras = extras.filter(x => +x.id !== +a.dataset.rm); desenha(); });
    $('#ok').onclick = async () => {
      $('#ok').disabled = true;
      try { await api(`/api/fv/cards/${id}/participantes`, { method: 'POST', body: { ids: extras.map(x => x.id) } }); fecha(true); carregaVisitas(); }
      catch (e) { $('#er').textContent = e.message; $('#er').classList.add('on'); $('#ok').disabled = false; }
    };
  };
  desenha();
}
const CELULAR = () => window.matchMedia('(max-width:700px)').matches;     // no celular a tabela não cabe: vira cartões
const FX = { aberto: false };                                              // filtros recolhidos no celular

// ---- Ver o registro: o que o consultor lançou na visita (campos, resultado, anexos) ----
async function verRegistro(id) {
  modal('<div class="sh-b"><div class="vazio">Carregando o registro…</div></div>');
  let r;
  try { r = await api(`/api/fv/cards/${id}/registro`); }
  catch (e) { modal(`<div class="sh-b"><div class="err on">${esc(e.message)}</div></div><div class="sh-f"><button class="btn" data-fecha="1">Fechar</button></div>`); return; }
  const c = r.card;
  const corpo = r.registros.length ? r.registros.map(g => `<div class="rg">
      <div class="rg-h"><b>${esc(g.titulo || 'Registro de visita')}</b><span class="hint">${g.quando ? esc(dhBR(g.quando)) : ''}${g.por ? ' · por ' + esc(g.por) : ''}</span>${g.urlRegistro ? ` <a href="${esc(g.urlRegistro)}" target="_top" class="hint">abrir no Bitrix</a>` : ''}${g.podeEditar ? ` <button class="btn sm" data-edr="${g.id}">✎ Editar registro</button>` : ''}</div>
      ${(g.contatos || []).length ? `<div class="rg-f"><label>${g.contatos.length > 1 ? 'Contatos da visita' : 'Contato da visita'}</label><div>${g.contatos.map(contatoTip).join('<br>')}</div></div>` : ''}
      ${g.supervisor ? `<div class="rg-f"><label>Supervisor que acompanhou</label><div>👔 <b>${esc(g.supervisor.nome)}</b></div></div>` : ''}
      ${(g.edicoes || []).length ? `<div class="rg-f"><label>Edições</label>${g.edicoes.map(e => `<div class="hint">Editado por <b>${esc(e.por)}</b> em ${esc(dhBR(e.at))}: ${esc((e.mudancas || []).map(m => m.campo).join(', '))}</div>`).join('')}</div>` : ''}
      ${g.campos.length ? g.campos.map(f => `<div class="rg-f ${f.destaque ? 'dest' : ''}"><label>${esc(f.titulo)}</label>${f.tipo === 'arquivo' ? `<div>${f.arquivos.map(a => a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">📎 ${esc(a.nome)}</a>` : `📎 ${esc(a.nome)}`).join('<br>')}</div>` : `<div class="rg-t">${esc(f.texto)}</div>`}</div>`).join('') : '<div class="hint">Nenhum campo preenchido neste registro.</div>'}
    </div>`).join('') : '<div class="info">Não encontrei um registro de visita ligado a este card. Se a visita foi lançada direto no Bitrix, abra o card para ver.</div>';
  modal(`<div class="sh-h"><h3>Registro da visita</h3><div class="chips"><span class="tag seg">${esc(c.empresa)}</span><span class="tag">${esc(c.segmento)}</span><span class="tag">${esc(c.cargo)}</span></div></div>
    <div class="sh-b">${corpo}${(r.contatosHistorico || []).length ? `<div class="rg"><div class="rg-h"><b>Contatos que já tiveram visita</b><span class="hint">do mais recente ao mais antigo</span></div>${r.contatosHistorico.map(c => `<div class="rg-f"><div>${contatoTip(c)} <span class="hint">· ${c.visitas} visita(s)${c.ultima ? ' · última em ' + esc(dhBR(c.ultima).slice(0, 10)) : ''}</span></div></div>`).join('')}</div>` : ''}</div><div class="sh-f"><button class="btn" data-fecha="1">Fechar</button></div>`);
  document.querySelectorAll('#sheet [data-edr]').forEach(b => b.onclick = () => registrar(id, +b.dataset.edr));
}
// Nome do contato com o telefone ao passar o mouse
const contatoTip = c => `<span class="tel" data-tip="${esc([c.telefones.join(' · ') || 'sem telefone', c.cargo].filter(Boolean).join(' — '))}">👤 <b>${esc(c.nome)}</b>${c.cargo ? ` <span class="hint">${esc(c.cargo)}</span>` : ''}</span>`;

// ---- Excluir visitas (só para quem tem permissão em Configurações → Acesso) ----
function excluirCards(ids) {
  const lista = ids.map(achar).filter(Boolean); if (!lista.length) return;
  modal(`<div class="sh-h"><h3>Excluir ${lista.length > 1 ? lista.length + ' visitas' : 'visita'}</h3></div>
    <div class="sh-b"><div class="info">A visita sai da fila e vai para a etapa <b>Removido</b> do Bitrix; as tarefas ligadas são encerradas. Com a opção abaixo marcada, a <b>próxima visita do ciclo</b> é criada na hora. Desmarcando, a empresa/linha fica <b>sem visita</b> até você restaurar em Configurações.</div>
      <div class="tw"><table><tr><th>Empresa</th><th>Linha</th><th>Cargo</th><th>Programada</th></tr>${lista.map(x => `<tr><td>${esc(x.empresa)}</td><td>${esc(x.segmento)}</td><td>${esc(x.cargo)}</td><td>${fmt(x.data)}</td></tr>`).join('')}</table></div>
      ${lista.some(x => x.situacao === 'finalizado') ? '<div class="err on">Atenção: há visita já encerrada (com registro). O registro da visita não é apagado, mas o card sai da fila.</div>' : ''}
      <label style="display:block;margin:10px 0"><input type="checkbox" id="dprox" checked style="width:auto"> <b>Gerar a próxima visita do ciclo</b> <span class="hint">(a data é a da visita, ou hoje se estiver atrasada, mais o intervalo da classe. O cadastro da empresa continua valendo.)</span></label>
      <div class="fld"><label>Motivo <span class="hint">(opcional)</span></label><textarea id="dmo" placeholder="Por que excluir?"></textarea></div><div class="err" id="er"></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Cancelar</button><button class="btn pri danger" id="ok">Excluir</button></div>`);
  $('#ok').onclick = async () => {
    $('#ok').disabled = true; $('#er').classList.remove('on');
    const falhas = [];
    const prox = $('#dprox').checked, semProx = [];
    for (const x of lista) { try { const r = await api(`/api/fv/cards/${x.id}/excluir`, { method: 'POST', body: { motivo: $('#dmo').value, gerarProxima: prox } }); if (prox && r.proxima && !r.proxima.criada) semProx.push(`${x.empresa} · ${x.segmento}: ${r.proxima.motivo}`); } catch (e) { falhas.push(`${x.empresa} · ${x.segmento}: ${e.message}`); } }
    if (!falhas.length) { fecha(true); aviso(`${lista.length > 1 ? lista.length + ' visitas excluídas' : 'Visita excluída'}${prox ? (semProx.length ? `. Próxima NÃO gerada: ${semProx.join(' | ')}` : ' e a próxima visita foi gerada') : ''}.`, !!semProx.length); carrega(); return; }
    $('#er').textContent = falhas.join(' | '); $('#er').classList.add('on'); $('#ok').disabled = false;
  };
}

// ---- Não realizada: motivo (lista + texto). `marcar` = marcar à mão uma visita em aberto; senão só informa/altera o motivo ----
function motivoNR(ids, marcar = false) {
  const lista = ids.map(achar).filter(Boolean); if (!lista.length) return;
  const motivos = (dados && dados.motivosNR) || [];
  const atual = !marcar && lista.length === 1 ? lista[0] : null;
  modal(`<div class="sh-h"><h3>${marcar ? 'Marcar como não realizada' : 'Motivo da visita não realizada'}</h3><div class="chips">${lista.map(x => `<span class="tag seg">${esc(x.empresa)} · ${esc(x.segmento)}</span>`).join('')}</div></div>
    <div class="sh-b">${marcar ? '<div class="info">A visita sai da fila como <b>não realizada</b>, a data não poderá mais ser alterada e a próxima visita do ciclo é criada. Informe o motivo.</div>' : ''}
      <div class="fld"><label>Motivo <i>*</i></label><select id="nr_m"><option value="">Escolha…</option>${motivos.map(m => `<option ${atual && atual.motivoNR === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
      <div class="fld"><label>Detalhes <span class="hint" id="nr_h">(opcional)</span></label><textarea id="nr_d" rows="4" placeholder="Conte o que aconteceu…">${esc(atual ? atual.detalheNR : '')}</textarea></div><div class="err" id="er"></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Cancelar</button><button class="btn pri" id="ok">${marcar ? 'Marcar como não realizada' : 'Salvar motivo'}</button></div>`);
  const dica = () => { $('#nr_h').textContent = /^outro/i.test($('#nr_m').value) ? '(obrigatório para "Outro")' : '(opcional)'; };
  $('#nr_m').onchange = dica; dica();
  $('#ok').onclick = async () => {
    $('#er').classList.remove('on');
    if (/^outro/i.test($('#nr_m').value) && !$('#nr_d').value.trim()) { $('#er').textContent = 'Para "Outro", descreva o motivo em Detalhes.'; $('#er').classList.add('on'); return; }
    $('#ok').disabled = true;
    const falhas = [];
    for (const x of lista) { try { await api(`/api/fv/cards/${x.id}/${marcar ? 'nao-realizada' : 'motivo'}`, { method: 'POST', body: { motivo: $('#nr_m').value, detalhe: $('#nr_d').value } }); } catch (e) { falhas.push(`${x.empresa} · ${x.segmento}: ${e.message}`); } }
    if (!falhas.length) { fecha(true); aviso(marcar ? 'Visita marcada como não realizada. A tarefa foi criada para o vendedor quando for o caso.' : 'Motivo salvo.'); carrega(); return; }
    $('#er').textContent = falhas.join(' | '); $('#er').classList.add('on'); $('#ok').disabled = false;
  };
}

// Editar direto do card encerrado: abre o formulário do registro de visita (se houver mais de um, o mais recente).
async function editarCard(id) {
  modal('<div class="sh-b"><div class="vazio">Abrindo o registro…</div></div>');
  try {
    const r = await api(`/api/fv/cards/${id}/registro`);
    const reg = r.registros[r.registros.length - 1];
    if (!reg) { modal(`<div class="sh-b"><div class="info">Esta visita não tem registro para editar.</div></div><div class="sh-f"><button class="btn" data-fecha="1">Fechar</button></div>`); return; }
    if (!reg.podeEditar) { modal(`<div class="sh-b"><div class="err on">Você não tem permissão para editar este registro. Podem editar: quem registrou a visita, o supervisor que a acompanhou, as pessoas do cadastro da empresa (vendedor, supervisor, coordenador, gerente, diretor) e quem vê tudo ou administra o app.</div></div><div class="sh-f"><button class="btn" data-fecha="1">Fechar</button></div>`); return; }
    registrar(id, reg.id);
  } catch (e) { modal(`<div class="sh-b"><div class="err on">${esc(e.message)}</div></div><div class="sh-f"><button class="btn" data-fecha="1">Fechar</button></div>`); }
}
const GA = new Set();                       // grupos de empresa expandidos na tabela
const R_norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, '');
function tabelaVisitas(v, verEquipe) {
  const cab = [['empresa', 'Empresa'], ['segmentoEmpresa', 'Segmento da empresa'], ['segmento', 'Linha'], ['cargo', 'Cargo'], ['classe', 'Classe'], ...(verEquipe ? [['responsavel', 'Responsável']] : []), ['ultima', 'Última visita'], ['data', 'Programada'], ['prazo', 'Prazo']];
  const pl = { atrasada: ['#D93A3A', '#fff'], dia: ['#F5A623', '#2b1d00'], aguardando: ['#2066b0', '#fff'], finalizado: ['#16a34a', '#fff'], naorealizada: ['#94a3b8', '#fff'] };
  const linhaTab = (c, filha) => {
    const q = c.situacao === 'finalizado' ? `Encerrada${c.encerradoEm ? ' em ' + fmt(c.encerradoEm) : ''}` : c.situacao === 'naorealizada' ? 'Não realizada' : c.dias === null ? 'Sem data' : c.situacao === 'dia' ? 'Hoje' : c.dias < 0 ? `${-c.dias} dia(s) de atraso` : `em ${c.dias} dia(s)`;
    return `<tr class="t-${c.situacao}${filha ? ' gc' : ''}"${filha ? ` data-gc="${filha}" ${GA.has(filha) ? '' : 'hidden'}` : ''}><td>${filha ? '<span class="hint">↳</span>' : `<b>${c.urlEmpresa ? `<a href="${esc(c.urlEmpresa)}" target="_top">${esc(c.empresa)}</a>` : esc(c.empresa)}</b>${c.tipoEmpresa ? `<div class="hint">${esc(c.tipoEmpresa)}</div>` : ''}`}</td><td>${filha ? '' : esc(c.segmentoEmpresa || '—')}</td><td><span class="lin lin-${esc(R_norm(c.segmento))}">${esc(c.segmento)}</span></td><td>${esc(c.cargo)}</td><td>${esc(c.classe === 'E' ? 'Estratégico' : c.classe)}</td>${verEquipe ? `<td>${esc(c.responsavelNome)}</td>` : ''}<td>${c.ultima ? fmt(c.ultima) : '—'}</td><td>${fmt(c.data)}</td><td><span class="pl2" style="background:${pl[c.situacao][0]};color:${pl[c.situacao][1]}">${q}</span></td><td style="white-space:nowrap">${c.situacao === 'finalizado' ? `<button class="btn sm pri" data-ver="${c.id}">Ver registro</button> <button class="btn sm" data-edc="${c.id}">✎ Editar</button>` : c.situacao === 'naorealizada' ? `<button class="btn sm ${c.motivoNR ? '' : 'pri'}" data-nrm="${c.id}" title="${esc(c.motivoNR ? c.motivoNR + (c.detalheNR ? ' — ' + c.detalheNR : '') : 'Motivo não informado')}">${c.motivoNR ? 'Motivo' : 'Informar motivo'}</button>` : `<button class="btn sm pri" data-reg="${c.id}">Registrar</button> <button class="btn sm" data-rep="${c.id}">Alterar visita</button>`}${eu.podeExcluir ? ` <button class="btn sm danger" data-del="${c.id}" title="Excluir visita">🗑</button>` : ''}</td></tr>`;
  };
  const grupos = [];                                                  // linhas seguidas da mesma empresa viram um grupo recolhível
  for (const c of v) { const g = grupos[grupos.length - 1]; if (g && c.empresaId && g[0].empresaId === c.empresaId) g.push(c); else grupos.push([c]); }
  const ordem = ['atrasada', 'dia', 'aguardando', 'naorealizada', 'finalizado'];
  const corpo = grupos.map(g => {
    if (g.length === 1) return linhaTab(g[0], null);
    const k = `${g[0].empresaId}-${g[0].id}`, aberto = GA.has(k), c0 = g[0];
    const pior = g.map(x => x.situacao).sort((a, b) => ordem.indexOf(a) - ordem.indexOf(b))[0];
    const datas = g.map(x => x.data).filter(Boolean).sort();
    const linhas = [...new Set(g.map(x => x.segmento))];
    const nAtr = g.filter(x => x.situacao === 'atrasada').length, nHoje = g.filter(x => x.situacao === 'dia').length;
    const resumo = [nAtr && `${nAtr} atrasada(s)`, nHoje && `${nHoje} para hoje`].filter(Boolean).join(' · ');
    const resp = [...new Set(g.map(x => x.responsavelNome).filter(Boolean))];
    const classes = [...new Set(g.map(x => x.classe).filter(Boolean))];
    const ult = g.map(x => x.ultima).filter(Boolean).sort().pop();
    const pill = nAtr ? [pl.atrasada, `${nAtr} atrasada(s)`] : nHoje ? [pl.dia, `${nHoje} para hoje`] : [pl[pior], `${g.length} visitas`];
    return `<tr class="gh t-${pior}" data-gt="${k}"><td><span class="chev">${aberto ? '▾' : '▸'}</span><b>${c0.urlEmpresa ? `<a href="${esc(c0.urlEmpresa)}" target="_top">${esc(c0.empresa)}</a>` : esc(c0.empresa)}</b>${c0.tipoEmpresa ? `<div class="hint" style="padding-left:22px">${esc(c0.tipoEmpresa)}</div>` : ''}</td><td>${esc(c0.segmentoEmpresa || '—')}</td><td>${linhas.map(l => `<span class="lin lin-${esc(R_norm(l))}">${esc(l)}</span>`).join(' ')}</td><td><span class="tag">${g.length} visitas</span></td><td>${esc(classes.join(', '))}</td>${verEquipe ? `<td>${resp.length > 1 ? `${esc(resp[0])} <span class="hint">+${resp.length - 1}</span>` : esc(resp[0] || '')}</td>` : ''}<td>${ult ? fmt(ult) : '—'}</td><td>${datas.length ? fmt(datas[0]) : '—'}</td><td><span class="pl2" style="background:${pill[0][0]};color:${pill[0][1]}">${pill[1]}</span></td><td style="white-space:nowrap"><button class="btn sm" data-tg="${k}">${aberto ? 'Recolher' : 'Ver visitas'}</button></td></tr>${g.map(x => linhaTab(x, k)).join('')}`;
  }).join('');
  return `<div class="tw tbv${v.some(c => c.segmentoEmpresa) ? '' : ' sem-ramo'}"><table><tr>${cab.map(([k, t]) => `<th data-oc="${k}" style="cursor:pointer">${t}${VP.ord === k ? (VP.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr>${corpo}</table></div>`;
}
const ini = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
function linha(c) {
  const q = c.situacao === 'finalizado' ? `Encerrada${c.encerradoEm ? ' em ' + fmt(c.encerradoEm) : ''}` : c.situacao === 'naorealizada' ? 'Não realizada' : c.dias === null ? 'Sem data' : c.situacao === 'dia' ? 'Hoje' : c.dias < 0 ? `${-c.dias} dia(s) de atraso` : `em ${c.dias} dia(s)`;
  const eq = [['vendedor', 'Vendedor'], ['supervisor', 'Supervisor'], ['coordenador', 'Coordenador'], ['gerente', 'Gerente'], ['diretor', 'Diretor']].filter(([k]) => c.equipe && c.equipe[k])
    .map(([k, t]) => `<span class="pp ${c.cargo.toLowerCase() === k ? 'me' : ''}" title="${t}"><i>${esc(ini(c.equipe[k]))}</i><span><small>${t}</small>${esc(c.equipe[k])}</span></span>`).join('');
  const extras = (c.participantes || []).map(x => `<span class="pp" title="Participante adicionado"><i>${esc(ini(x.nome))}</i><span><small>Participante</small>${esc(x.nome)}</span></span>`).join('');
  return `<div class="item ${c.situacao}">
    <div class="main">
      <div class="emp">${c.urlEmpresa ? `<a href="${esc(c.urlEmpresa)}" target="_top">${esc(c.empresa)}</a>` : esc(c.empresa)}</div>
      <div class="tags"><span class="tag seg">${esc(c.segmento)}</span>${c.situacao === 'naorealizada' ? (c.motivoNR ? `<span class="tag warn" title="${esc(c.detalheNR || '')}">Motivo: ${esc(c.motivoNR)}</span>` : '<span class="tag warn">Motivo não informado</span>') : ''}${c.supervisorNome ? `<span class="tag" title="Supervisor que acompanhou">👔 ${esc(c.supervisorNome)}</span>` : ''}<span class="tag">${esc(c.cargo)}</span>${c.classe ? `<span class="tag ${c.classe === 'E' ? 'warn' : ''}">${c.classe === 'E' ? esc(clsNome(c.classe)) : 'Classe ' + esc(c.classe)}</span>` : ''}${c.segmentoEmpresa ? `<span class="tag emp" title="Segmento da empresa">${esc(c.segmentoEmpresa)}</span>` : ''}${c.tipoEmpresa ? `<span class="tag">${esc(c.tipoEmpresa)}</span>` : ''}${c.reprogramacoes ? `<span class="tag warn">Alterada ${c.reprogramacoes}×</span>` : ''}</div>
      <div class="meta"><span>Última visita: <b>${c.ultima ? fmt(c.ultima) : 'nunca registrada'}</b>${c.diasDesdeUltima !== null && c.diasDesdeUltima !== undefined ? ` (há ${c.diasDesdeUltima} dias)` : ''}</span>${c.ciclo ? `<span>Ciclo: <b>a cada ${esc(c.ciclo)}</b></span>` : ''}${dados.visao !== 'minhas' ? `<span>Responsável: <b>${esc(c.responsavelNome)}</b></span>` : ''}</div>
      ${eq || extras ? `<div class="pessoas">${eq}${extras}</div>` : ''}
    </div>
    <div class="due"><small>Programada</small><b>${fmt(c.data)}</b><span>${q}</span></div>
    <div class="side">${c.situacao === 'finalizado' || c.situacao === 'naorealizada' ? `<div class="enc ${c.situacao}">${c.situacao === 'finalizado' ? '✓ Encerrada' : '✕ Não realizada'}${c.encerradoEm ? `<small>${fmt(c.encerradoEm)}</small>` : ''}</div>${c.situacao === 'finalizado' ? `<div class="acts"><button class="btn pri" data-ver="${c.id}">Ver registro</button><button class="btn" data-edc="${c.id}">✎ Editar</button></div>` : `<div class="acts"><button class="btn ${c.motivoNR ? '' : 'pri'}" data-nrm="${c.id}">${c.motivoNR ? 'Alterar motivo' : 'Informar motivo'}</button></div>`}` : `<div class="acts"><button class="btn pri" data-reg="${c.id}">Registrar visita</button><button class="btn" data-rep="${c.id}">Alterar visita</button></div>`}
      <div class="links">${eu.podeExcluir ? `<a href="#" class="danger" data-del="${c.id}">Excluir</a>` : ''}${c.situacao !== 'finalizado' && c.situacao !== 'naorealizada' ? `<a href="#" data-part="${c.id}">Participantes${(c.participantes || []).length ? ` (${c.participantes.length})` : ''}</a>` : ''}${c.urlEmpresa ? `<a href="${esc(c.urlEmpresa)}" target="_top">Abrir empresa</a>` : ''}${c.urlCard ? `<a href="${esc(c.urlCard)}" target="_top">Abrir card</a>` : ''}</div></div></div>`;
}
// Janela: clicar FORA dela não fecha (o que o usuário digitou não se perde). Fechar pelos botões pergunta antes se houver algo digitado.
let sujo = false;
const modal = html => { if (typeof paraVoz === 'function') paraVoz(); $('#sheet').innerHTML = html; delete $('#sheet').dataset.rasc; $('#m').classList.add('on'); sujo = false; if (typeof ligaVoz === 'function') ligaVoz(); };
const fecha = (forcar = false) => {
  if (!forcar && sujo && !confirm('Fechar sem salvar? O que você digitou será perdido.')) return false;
  paraVoz(); $('#m').classList.remove('on'); sujo = false; return true;
};
$('#sheet').addEventListener('input', () => { sujo = true; });
$('#sheet').addEventListener('change', () => { sujo = true; });
$('#m').onclick = e => {
  if (e.target.id !== 'm') return;
  if ($('#sheet').querySelector('textarea, input:not([type=hidden]), select')) return;      // formulário aberto: ignora o clique fora
  fecha();
};
window.addEventListener('beforeunload', e => { if (sujo && $('#m').classList.contains('on')) { e.preventDefault(); e.returnValue = ''; } });
const achar = id => dados.visitas.find(x => x.id === id);
const TZ = 'America/Sao_Paulo';                                   // tudo no app é horário de Brasília, seja qual for o fuso do navegador
const dhBR = v => new Date(v).toLocaleString('pt-BR', { timeZone: TZ });
const hmBR = v => new Date(v).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const localDT = iso => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(iso ? new Date(iso) : new Date()).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };

// ---- Registrar visita: formulário do nosso SPA 1032 (contrato /api/cards/:id/form e /registrar), no visual do modal de referência ----
const ANEXOS = [];                       // [{ nome, base64, tamanho }]
const MAX_ARQ = 10 * 1024 * 1024, MAX_TOTAL = 20 * 1024 * 1024, MAX_QTD = 10;
const kb = n => n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function desenhaAnexos() {
  const el = document.querySelector('#sheet .anx-l'); if (!el) return;
  el.innerHTML = ANEXOS.map((a, i) => `<div class="anx-i"><span>📄 ${esc(a.nome)} <small>${kb(a.tamanho)}</small></span><button type="button" data-rmx="${i}" title="Remover">✕</button></div>`).join('');
  el.querySelectorAll('[data-rmx]').forEach(b => b.onclick = () => { ANEXOS.splice(+b.dataset.rmx, 1); desenhaAnexos(); });
}
function ligaAnexos() {
  const inp = document.querySelector('#sheet .drop input[type=file]'); if (!inp) return;
  inp.onchange = async e => {
    const er = $('#er'); er.classList.remove('on');
    for (const f of [...e.target.files]) {
      const total = ANEXOS.reduce((a, x) => a + x.tamanho, 0);
      if (ANEXOS.length >= MAX_QTD) { er.textContent = `No máximo ${MAX_QTD} anexos.`; er.classList.add('on'); break; }
      if (f.size > MAX_ARQ) { er.textContent = `"${f.name}" passa de 10 MB. Anexe um arquivo menor.`; er.classList.add('on'); continue; }
      if (total + f.size > MAX_TOTAL) { er.textContent = 'O total dos anexos não pode passar de 20 MB.'; er.classList.add('on'); continue; }
      const base64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
      ANEXOS.push({ nome: f.name, base64, tamanho: f.size });
    }
    e.target.value = ''; desenhaAnexos();
  };
}
// ---- Ditado por voz: botão de microfone nos campos de texto (reconhecimento de fala do navegador, em português) ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let VOZ = null;                                         // { rec, ta, btn } do ditado em andamento
function paraVoz(msg) {
  if (!VOZ) return; const v = VOZ; VOZ = null;
  try { v.rec.onend = null; v.rec.stop(); } catch { /* já parado */ }
  v.btn.classList.remove('on'); v.btn.title = 'Ditar por voz'; if (msg) { const er = $('#er'); if (er) { er.textContent = msg; er.classList.add('on'); } }
}
function ligaVoz() {
  if (!SR) return;                                      // navegador sem reconhecimento de fala: os botões nem aparecem
  document.querySelectorAll('#sheet textarea').forEach(ta => {
    const lab = (ta.id && document.querySelector(`#sheet label[for="${ta.id}"]`)) || (ta.closest('.fld') && ta.closest('.fld').querySelector('label')); if (!lab || lab.querySelector('.mic')) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mic'; btn.title = 'Ditar por voz'; btn.textContent = '🎤'; lab.appendChild(btn);
    btn.onclick = () => {
      if (VOZ && VOZ.btn === btn) return paraVoz();
      paraVoz();
      const rec = new SR(); rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = false;
      const base = () => ta.value && !/\s$/.test(ta.value) ? ta.value + ' ' : ta.value;
      rec.onresult = e => {
        let novo = ''; for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) novo += e.results[i][0].transcript;
        novo = novo.trim(); if (!novo) return;
        ta.value = base() + (ta.value ? '' : novo.charAt(0).toUpperCase() + novo.slice(1)) + (ta.value ? novo : '');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      };
      rec.onerror = e => paraVoz(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'O microfone está bloqueado. Libere o microfone para este site nas permissões do navegador (e, dentro do Bitrix24, permita o uso do microfone).' : e.error === 'no-speech' || e.error === 'aborted' ? '' : 'Não consegui ouvir: ' + e.error);
      rec.onend = () => paraVoz();
      try { rec.start(); VOZ = { rec, ta, btn }; btn.classList.add('on'); btn.title = 'Parar o ditado'; ta.focus(); }
      catch { paraVoz('Não consegui iniciar o microfone.'); }
    };
  });
}
// Campo extra do SPA de registros (tipos simples), conforme o tipo.
function campoExtra(d, v) {
  const id = 'f_x_' + esc(d.key), rot = `<label for="${id}">${esc(d.label)}</label>`;
  if (d.type === 'enumeration') return `<div class="fld">${rot}<select id="${id}"><option value="">Selecione…</option>${d.opcoes.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
  if (d.type === 'boolean') return `<div class="fld">${rot}<select id="${id}"><option value="">Selecione…</option><option value="Y" ${v === 'Y' ? 'selected' : ''}>Sim</option><option value="N" ${v === 'N' ? 'selected' : ''}>Não</option></select></div>`;
  const tipo = { integer: 'number', double: 'number', date: 'date', datetime: 'datetime-local' }[d.type] || 'text';
  return `<div class="fld">${rot}<input id="${id}" type="${tipo}" ${d.type === 'double' ? 'step="any"' : ''} value="${esc(v)}" maxlength="2000"></div>`;
}
// `edit`: quando verdadeiro, edita o registro já lançado deste card (o mais recente).
async function registrar(id, edit = null) {
  ANEXOS.length = 0;
  modal('<div class="sh-b"><div class="vazio">Carregando formulário…</div></div>');
  let form, reg = null;
  try { form = await api(`/api/cards/${id}/form`); if (edit) reg = await api(`/api/cards/${id}/registro`); }
  catch (e) { modal(`<div class="sh-b"><div class="err on">${esc(e.message)}</div></div><div class="sh-f"><button class="btn" data-fecha="1">Fechar</button></div>`); return; }
  const c = form.card, o = form.opcoes, cp = form.campos, g = k => (reg && reg[k]) || '';
  const sel = (k, arr, v) => `<select id="f_${k}"><option value="">Selecione…</option>${arr.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  const T = (k, rot, rows = 3, req = false) => `<div class="fld wide"><label for="f_${k}">${rot}${req ? ' <i>*</i>' : ''}</label><textarea id="f_${k}" rows="${rows}" placeholder="Descreva aqui…">${esc(g(k))}</textarea></div>`;
  const ctSel = new Set((reg && reg.contatos) || []);
  const dh = String(g('dataHora') || `${form.hoje}T09:00`).slice(0, 16);
  const secoes = [
    ['Conversa com o cliente', T('interesses', 'Interesses') + T('fatos', 'Fatos e dados', 4, true) + T('valores', 'Valores') + T('sentimentos', 'Sentimentos do Cliente')],
    ['Equipamentos', (cp.populacao ? T('populacao', 'População de motores', 5) : '') + (o.regime.length ? `<div class="fld wide"><label for="f_regime">Regime de trabalho</label>${sel('regime', o.regime, g('regime'))}</div>` : cp.regime ? T('regime', 'Regime de trabalho dos motores', 2) : '')],
    ['Oportunidades e próximos passos', (o.oportunidades.length ? `<div class="fld wide"><label for="f_oportunidades">Mapeamento de oportunidades futuras</label>${sel('oportunidades', o.oportunidades, g('oportunidades'))}</div>` : '')
      + (o.acompanhamento.length ? `<div class="fld"><label for="f_acompanhamento">Acompanhamento</label>${sel('acompanhamento', o.acompanhamento, g('acompanhamento'))}</div>` : '') + (o.antecipada.length ? `<div class="fld"><label for="f_antecipada">Reunião antecipada?</label>${sel('antecipada', o.antecipada, g('antecipada'))}</div>` : '')],
    ['Outras informações', (cp.alcada ? `<div class="fld">${o.alcada.length ? `<label for="f_alcada">Alçada</label>${sel('alcada', o.alcada, g('alcada'))}` : `<label for="f_alcada">Alçada</label><input id="f_alcada" value="${esc(g('alcada'))}" maxlength="200">`}</div>` : '') + (form.extras || []).map(d => campoExtra(d, (reg && reg.extras && reg.extras[d.key]) || '')).join('')],
    ['Anexos', cp.anexos ? `<div class="fld wide"><label>Anexos <span class="hint">(até ${MAX_QTD}; 20 MB no total)</span></label><div class="anx"><label class="drop"><input type="file" multiple><span>📎 Anexar arquivos <small>(até 10 MB cada)</small></span></label><div class="anx-l"></div></div></div>` : ''],
    ['Resultado', T('resultado', 'Resultado / observações', 4)],
  ].filter(([, h]) => h);
  modal(`<div class="sh-h"><h3>${edit ? 'Editar registro da visita' : 'Registrar visita'}</h3><div class="chips"><span class="tag seg">${esc(c.empresa || c.titulo)}</span><span class="tag">${esc(c.segmento)}</span><span class="tag">${esc(c.cargo)}</span><span class="tag">Programada: ${fmt(c.data)}</span></div></div>
    <div class="sh-b">
      <div class="sec"><h4>Contatos da visita</h4>${(form.contatos || []).length ? `<div class="fld wide"><label>Com quem foi a visita? <span class="hint">(marque todas as pessoas que participaram)</span></label><div id="f_contatos" class="ck-list">${form.contatos.map(k => `<label class="ck"><input type="checkbox" value="${k.id}" ${ctSel.has(k.id) ? 'checked' : ''}><span><b>${esc(k.nome)}</b>${k.cargo ? ` <i>${esc(k.cargo)}</i>` : ''}<small>${esc(k.telefone || 'sem telefone')}</small></span></label>`).join('')}</div><div class="hint">${edit ? 'Contatos já gravados neste registro.' : 'Escolha entre os contatos cadastrados na empresa.'}</div></div>` : '<div class="hint">Nenhum contato cadastrado nesta empresa. Cadastre o contato no Bitrix para poder escolher aqui.</div>'}</div>
      ${cp.supervisor ? `<div class="sec"><h4>Gestão</h4><div class="fld wide"><label for="f_supervisor">Supervisor que acompanhou a visita</label><select id="f_supervisor"><option value="">— ninguém acompanhou —</option>${(form.supervisores || []).map(x => `<option value="${esc(x.id)}" ${String(g('supervisor')) === String(x.id) ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select><div class="hint">O supervisor escolhido fica registrado na visita e aparece no dashboard.</div></div></div>` : ''}
      <div class="sec"><div class="grid2"><div class="fld"><label for="f_dataHora">Data/Hora da visita <i>*</i></label><input id="f_dataHora" type="datetime-local" value="${esc(dh)}" max="${form.hoje}T23:59"></div></div></div>
      ${secoes.map(([n, h]) => `<div class="sec opc"><h4>${esc(n)}</h4><div class="grid2">${h}</div></div>`).join('')}
      <div class="err" id="er"></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Cancelar</button><button class="btn pri" id="ok">${edit ? 'Salvar alterações' : 'Salvar visita'}</button></div>`);
  ligaAnexos(); ligaVoz();
  // Registro rápido: esconde os blocos opcionais (os que não têm campo obrigatório) para registrar em poucos toques; um botão mostra tudo.
  if (!edit) {
    const opc = [...document.querySelectorAll('#sheet .sec.opc')].filter(el => !el.querySelector('i'));
    document.querySelectorAll('#sheet .sec.opc').forEach(el => { if (el.querySelector('i')) el.classList.remove('opc'); });
    if (opc.length) {
      let rapido; try { const v = localStorage.getItem('fv.rapido'); rapido = v === null ? window.innerWidth < 700 : v === '1'; } catch { rapido = window.innerWidth < 700; }
      const barra = document.createElement('div'); barra.className = 'rapidobar';
      const aplica = () => { document.querySelector('#sheet .sh-b').classList.toggle('rapido', rapido); barra.innerHTML = rapido ? `<span>⚡ Registro rápido: ${opc.length} bloco(s) opcionais escondidos</span> <a href="#">Mostrar todos os campos</a>` : '<span>Todos os campos à mostra</span> <a href="#">Registro rápido</a>'; barra.querySelector('a').onclick = e => { e.preventDefault(); rapido = !rapido; try { localStorage.setItem('fv.rapido', rapido ? '1' : '0'); } catch { /* sem armazenamento */ } aplica(); }; };
      document.querySelector('#sheet .sh-b').prepend(barra); aplica();
    }
  } else document.querySelectorAll('#sheet .sec.opc').forEach(el => el.classList.remove('opc'));
  // Rascunho: o que foi digitado fica guardado neste navegador até a visita ser salva (sobrevive a um fechamento acidental)
  const chaveRasc = edit ? `fv.rascE.${id}` : `fv.rasc.${id}`;
  const camposRasc = () => [...document.querySelectorAll('#sheet [id^="f_"]')].filter(el => /^(TEXTAREA|SELECT|INPUT)$/.test(el.tagName) && !['file', 'checkbox', 'radio', 'password'].includes(el.type) && el.id !== 'f_dataHora');
  try {
    const rasc = JSON.parse(localStorage.getItem(chaveRasc) || 'null');
    if (rasc) { let n = 0; for (const el of camposRasc()) if (rasc[el.id] && !el.value) { el.value = rasc[el.id]; n++; } if (n) { sujo = true; const av = document.createElement('div'); av.className = 'info'; av.textContent = 'Recuperei o que você já tinha digitado nesta visita.'; $('#sheet .sh-b').prepend(av); } }
  } catch { /* sem rascunho */ }
  $('#sheet').dataset.rasc = chaveRasc;
  $('#sheet').oninput = () => { if ($('#sheet').dataset.rasc !== chaveRasc) return; try { const o2 = {}; for (const el of camposRasc()) if (el.value) o2[el.id] = el.value; localStorage.setItem(chaveRasc, JSON.stringify(o2)); } catch { /* sem armazenamento */ } };
  document.querySelectorAll('#sheet textarea').forEach(t => { const ajusta = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 220) + 'px'; }; t.addEventListener('input', ajusta); ajusta(); });
  $('#ok').onclick = async () => {
    const v = k => (document.getElementById('f_' + k) || {}).value || '';
    const dataHora = v('dataHora'), er = $('#er');
    er.classList.remove('on');
    if (!dataHora) { er.textContent = 'Informe a data e a hora da visita.'; er.classList.add('on'); return; }
    if (!v('fatos').trim()) { er.textContent = 'Preencha "Fatos e dados".'; er.classList.add('on'); return; }
    $('#ok').disabled = true; if (ANEXOS.length) $('#ok').textContent = 'Enviando anexos…';
    const b = { dataHora, fatos: v('fatos'), interesses: v('interesses'), sentimentos: v('sentimentos'), valores: v('valores'), populacao: v('populacao'), regime: v('regime'), oportunidades: v('oportunidades'), antecipada: v('antecipada'), alcada: v('alcada'),
      acompanhamento: v('acompanhamento'), resultado: v('resultado'), supervisor: v('supervisor'), extras: Object.fromEntries((form.extras || []).map(d => [d.key, (document.getElementById('f_x_' + d.key) || {}).value ?? ''])),
      contatos: [...document.querySelectorAll('#f_contatos input:checked')].map(x => +x.value), anexos: ANEXOS.map(a => ({ nome: a.nome, base64: a.base64 })) };
    try {
      if (edit) {
        await api(`/api/registros/${reg.id}/editar`, { method: 'POST', body: b });
        try { localStorage.removeItem(chaveRasc); } catch { /* sem armazenamento */ }
        modal('<div class="sh-b"><div class="ok">Registro atualizado.</div></div><div class="sh-f"><button class="btn pri" id="vr">Ver o registro</button></div>');
        $('#vr').onclick = () => verRegistro(id);
        return;
      }
      const r = await api(`/api/cards/${id}/registrar`, { method: 'POST', body: b });
      try { localStorage.removeItem(chaveRasc); } catch { /* sem armazenamento */ }
      modal(`<div class="sh-b"><div class="ok">Visita registrada.${r.proximoCard ? ' A próxima visita do ciclo foi gerada.' : ''}</div>${(r.avisos || []).length ? `<div class="info">${r.avisos.map(esc).join('<br>')}</div>` : ''}</div><div class="sh-f"><button class="btn pri" data-fecha="carrega">Fechar</button></div>`);
    } catch (e) { er.textContent = e.message; er.classList.add('on'); $('#ok').disabled = false; $('#ok').textContent = edit ? 'Salvar alterações' : 'Salvar visita'; er.scrollIntoView({ block: 'nearest' }); }
  };
}
function reagendarVisita(id) {
  const c = achar(id); if (!c) return;
  const hojeIso = (dados && dados.hoje) || new Date().toISOString().slice(0, 10), livre = !!c.livre || c.classe === 'E', min = c.altMin || hojeIso;
  modal(`<div class="sh-h"><h3>Alterar visita</h3><div class="chips"><span class="tag seg">${esc(c.empresa)}</span><span class="tag">${esc(c.segmento)}</span><span class="tag">${esc(c.cargo)}</span></div></div>
    <div class="sh-b"><div class="hint" style="margin-top:12px">Data atual: <b>${fmt(c.data)}</b>.</div>
    ${livre ? '<div class="info"><b>Clientes Estratégicos (classe E)</b>: você pode escolher qualquer data a partir de hoje. O motivo é opcional.</div>' : '<div class="info">Escolha uma nova data <b>a partir de hoje</b>. O <b>motivo</b> da alteração é obrigatório e fica registrado no histórico (Visita Alterada).</div>'}
    <div class="fld"><label>Nova data <i>*</i> <span class="hint">(a partir de ${fmt(min)})</span></label><input type="date" id="nd" min="${min}" value="${c.data && c.data >= min ? c.data : min}"></div>
    <div class="fld"><label>Motivo ${livre ? '<span class="hint">(opcional)</span>' : '<i>*</i>'}</label><textarea id="mo" placeholder="Por que a visita muda de data?"></textarea></div><div class="err" id="er"></div></div>
    <div class="sh-f"><button class="btn" data-fecha="1">Cancelar</button><button class="btn pri" id="ok">Alterar visita</button></div>`);
  $('#ok').onclick = async () => {
    $('#ok').disabled = true; $('#er').classList.remove('on');
    try { await api(`/api/fv/cards/${id}/reprogramar`, { method: 'POST', body: { nova: $('#nd').value, motivo: $('#mo').value } }); fecha(true); carrega(); }
    catch (e) { $('#er').textContent = e.message; $('#er').classList.add('on'); $('#ok').disabled = false; }
  };
}

const mesDe = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
const mesNome = m => { const [y, n] = m.split('-'); return ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][+n - 1] + ' de ' + y; };
const HF = { mes: null, quem: '', seg: '', motivo: '' };
function hist(d) {
  const todos = d.reprogramacoes.filter(x => !x.tipo);
  const meses = [...new Set(todos.map(x => mesDe(x.at)))].sort().reverse();
  if (HF.mes === null) HF.mes = meses.includes(mesDe(new Date().toISOString())) ? mesDe(new Date().toISOString()) : (meses[0] || '');
  const h = todos.filter(x => (!HF.mes || mesDe(x.at) === HF.mes) && (!HF.quem || x.autorNome === HF.quem) && (!HF.seg || x.segmento === HF.seg) && (!HF.motivo || x.motivo.toLowerCase().includes(HF.motivo.toLowerCase())));
  const conta = (k) => { const o = {}; h.forEach(x => { o[x[k]] = (o[x[k]] || 0) + 1; }); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const porAutor = conta('autorNome'), porMotivo = conta('motivo'), porSeg = conta('segmento');
  const dias = x => Math.round((new Date(x.nova) - new Date(x.anterior)) / 864e5);
  const media = h.length ? Math.round(h.reduce((a, x) => a + dias(x), 0) / h.length) : 0;
  const quems = [...new Set(todos.map(x => x.autorNome))].sort(), segs = [...new Set(todos.map(x => x.segmento))].filter(Boolean).sort();
  const barras = (lista, chave) => { const max = lista[0]?.[1] || 1; return lista.slice(0, 8).map(([k, v]) => `<button class="bar ${HF[chave] === k ? 'on' : ''}" data-hf="${chave}" data-v="${esc(k)}"><span class="bl">${esc(k)}</span><span class="bt"><i style="width:${Math.max(6, v / max * 100)}%"></i></span><b>${v}</b></button>`).join('') || '<div class="hint">Sem dados no período.</div>'; };
  const opt = (arr, cur) => arr.map(x => `<option value="${esc(x)}" ${cur === x ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const abre = x => (dados && dados.visitas || []).some(v => v.id === x.card);
  const link = (x) => d.base ? `<div class="links" style="justify-content:flex-start;margin-top:4px">${x.empresaId ? `<a href="${d.base}/crm/company/details/${x.empresaId}/" target="_top">Abrir empresa</a>` : ''}<a href="${d.base}/crm/type/1036/details/${x.card}/" target="_top">Abrir card</a></div>` : '';
  $('#main').innerHTML = `
    <div class="filters hf"><select id="hm"><option value="">Todos os meses</option>${meses.map(m => `<option value="${m}" ${HF.mes === m ? 'selected' : ''}>${esc(mesNome(m))}</option>`).join('')}</select>
      <select id="hq"><option value="">Todos os vendedores</option>${opt(quems, HF.quem)}</select>
      <select id="hs"><option value="">Todos os segmentos</option>${opt(segs, HF.seg)}</select>
      <input id="hx" type="search" placeholder="Buscar no motivo…" value="${esc(HF.motivo)}">
      <button class="btn" id="hc">Exportar CSV</button></div>
    <div class="stats s4">
      <div class="stat blue"><i>↻</i><div><b>${h.length}</b><span>Visitas alteradas${HF.mes ? ' em ' + esc(mesNome(HF.mes)) : ''}</span></div></div>
      <div class="stat amber"><i>☺</i><div><b>${porAutor.length}</b><span>Vendedores</span></div></div>
      <div class="stat red"><i>⇥</i><div><b>${media > 0 ? '+' : ''}${media} dias</b><span>Adiamento médio</span></div></div>
      <div class="stat blue"><i>?</i><div><b style="font-size:15px;line-height:1.2">${esc(porMotivo[0]?.[0] || '—')}</b><span>Motivo mais comum</span></div></div></div>
    <div class="two"><div class="panel"><h2>Por vendedor</h2>${barras(porAutor, 'quem')}</div><div class="panel"><h2>Por motivo</h2>${barras(porMotivo, 'motivo')}</div></div>
    ${porSeg.length > 1 ? `<div class="panel" style="margin-top:12px"><h2>Por segmento</h2>${barras(porSeg, 'seg')}</div>` : ''}
    <h2>Histórico <em>${h.length}</em></h2>
    <div class="tw"><table><tr><th>Quando</th><th>Empresa</th><th>De → Para</th><th>Motivo</th><th>Quem</th><th>Ações</th></tr>${h.map(x => `<tr><td>${dhBR(x.at)}</td><td><b>${esc(x.empresa)}</b><div class="hint">${esc(x.segmento)} · ${esc(x.cargo)}</div>${link(x)}</td><td>${fmt(x.anterior)} → <b>${fmt(x.nova)}</b><div class="hint">${dias(x) > 0 ? '+' : ''}${dias(x)} dia(s)</div></td><td>${esc(x.motivo)}</td><td>${esc(x.autorNome)}</td><td style="white-space:nowrap">${abre(x) ? `<button class="btn sm pri" data-reg="${x.card}">Registrar visita</button> <button class="btn sm" data-rep="${x.card}">Alterar visita</button>` : '<span class="hint">Visita já realizada</span>'}</td></tr>`).join('') || '<tr><td colspan=6 class="hint">Nenhuma alteração neste filtro.</td></tr>'}</table></div>`;
  document.querySelectorAll('[data-reg]').forEach(b => b.onclick = () => registrar(+b.dataset.reg));
  document.querySelectorAll('[data-rep]').forEach(b => b.onclick = async () => { const id = +b.dataset.rep; const r = await api(`/api/fv/visitas?escopo=auto&page=1&size=1&status=abertas&cardId=${id}`); dados = { hoje: r.hoje, visitas: r.visitas }; reagendarVisita(id); });
  $('#hm').onchange = e => { HF.mes = e.target.value; hist(d); };
  $('#hq').onchange = e => { HF.quem = e.target.value; hist(d); };
  $('#hs').onchange = e => { HF.seg = e.target.value; hist(d); };
  const hx = $('#hx'); hx.oninput = () => { HF.motivo = hx.value; const p = hx.selectionStart; hist(d); const n = $('#hx'); n.focus(); n.setSelectionRange(p, p); };
  document.querySelectorAll('[data-hf]').forEach(b => b.onclick = () => { const k = b.dataset.hf; HF[k] = HF[k] === b.dataset.v ? '' : b.dataset.v; hist(d); });
  $('#hc').onclick = () => {
    const q = x => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const csv = ['Quando;Empresa;Segmento;Cargo;Data anterior;Nova data;Dias;Motivo;Quem', ...h.map(x => [dhBR(x.at), x.empresa, x.segmento, x.cargo, fmt(x.anterior), fmt(x.nova), dias(x), x.motivo, x.autorNome].map(q).join(';'))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })); a.download = `reprogramacoes-${HF.mes || 'todas'}.csv`; a.click();
  };
}
// ================= Dashboard (estilo Power BI, com filtro cruzado e detalhamento) =================
const PBI = ['#6366f1', '#14b8a6', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#64748b'];
const COR = { atrasada: '#ef4444', dia: '#f59e0b', aguardando: '#10b981', finalizado: '#64748b' , naorealizada: '#94a3b8' };
const SIT = { atrasada: 'Atrasada', dia: 'Hoje', aguardando: 'No prazo', finalizado: 'Finalizada', naorealizada: 'Não realizada' };
const DB = { dados: null, pag: 'fila', f: { meses: 6, seg: '', ramo: '', resp: '', tipo: '', classe: '', emp: '', vend: '', sup: '' }, sel: {}, tab: { col: null, dir: 1, q: '', pg: 0 } };
const nf = n => Number(n).toLocaleString('pt-BR');
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const SELNOME = { supa: 'Supervisor (acompanhou)', prz: 'Prazo', mesE: 'Mês da visita', mnr: 'Motivo', vnd: 'Vendedor', supn: 'Supervisor', sup: 'Supervisor', seg: 'Segmento', cargo: 'Cargo', situacao: 'Situação', resp: 'Responsável', classe: 'Classe', semana: 'Semana', aging: 'Atraso', mes: 'Mês', ant: 'Antecipada', prazo: 'Prazo', motivo: 'Motivo', quem: 'Vendedor' };
let dashTent = 0;
async function dashboard(novo = false) {
  const espera = msg => { $('#main').innerHTML = `<div class="vazio">${msg}</div>`; setTimeout(() => { if (aba === 'dash') dashboard().catch(e => { $('#main').innerHTML = `<div class="vazio">${esc(e.message)}</div>`; }); }, 3000); };
  let d;
  try { d = await api('/api/fv/dashboard' + (novo ? '?novo=1' : '')); } catch (e) {                  // o gateway cortou a espera: o servidor segue calculando, tenta de novo
    if (/gateway|demorou|timeout|504/i.test(e.message) && ++dashTent < 20) return espera('Preparando o dashboard… isso leva alguns segundos na primeira vez.');
    throw e;
  }
  if (d.carregando && ++dashTent < 40) return espera('Preparando o dashboard… isso leva alguns segundos na primeira vez.');
  if (aba !== 'dash') return;
  dashTent = 0; DB.dados = d; dashDesenha();
}
function mesesLista(n, hoje) {
  const [y, m] = hoje.split('-').map(Number), out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(y, m - 1 - i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
  return out;
}
const mesCurto = k => ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+k.slice(5) - 1] + '/' + k.slice(2, 4);
const contar = (arr, fn) => { const o = new Map(); arr.forEach(x => { const k = fn(x); if (k === '' || k == null) return; o.set(k, (o.get(k) || 0) + 1); }); return [...o.entries()].sort((a, b) => b[1] - a[1]); };
const AGING = [['1 a 7 dias', 1, 7], ['8 a 15 dias', 8, 15], ['16 a 30 dias', 16, 30], ['Mais de 30 dias', 31, 1e9]];

// --- seleção (filtro cruzado): clicar em qualquer barra/fatia/KPI filtra a página; clicar de novo limpa ---
const selOn = (keys, vals) => keys.every((k, i) => String(DB.sel[k]) === String(vals[i]));
const selAny = keys => keys.some(k => DB.sel[k] !== undefined);
function sa(keys, vals, extra = '') { // atributos de um elemento clicável
  const ks = [].concat(keys), vs = [].concat(vals), on = selOn(ks, vs), dim = selAny(ks) && !on;
  return `data-sel="${ks.join('|')}" data-val="${vs.map(v => esc(v)).join('|')}" class="clk ${extra} ${on ? 'on' : ''} ${dim ? 'dim' : ''}"`;
}
function clicou(el) {
  const ks = el.dataset.sel.split('|'), vs = el.dataset.val.split('|');
  if (selOn(ks, vs)) ks.forEach(k => delete DB.sel[k]); else ks.forEach((k, i) => { DB.sel[k] = vs[i]; });
  DB.tab.pg = 0; dashDesenha();
}

// --- filtros: slicers + seleção. 'ex' = dimensões ignoradas (o visual em que se clicou mostra todas as categorias, com destaque) ---
function dashFiltra(ex = []) {
  const d = DB.dados, f = DB.f, s = DB.sel, meses = mesesLista(f.meses, d.hoje), ini = meses[0] + '-01';
  const u = k => s[k] !== undefined && !ex.includes(k);
  const eq = (nome) => !f.emp || String(nome || '').toLowerCase().includes(f.emp.toLowerCase());
  const okR = r => !f.ramo || r.ramo === f.ramo;
  const okC = c => eq(c.empresa) && okR(c) && (!f.vend || c.vendedor === f.vend) && (!f.seg || c.segmento === f.seg) && (!f.resp || String(c.resp) === f.resp) && (!f.tipo || (c.tipo || '').toLowerCase() === f.tipo) && (!f.classe || c.classe === f.classe) && (!f.sup || c.supervisorNome === f.sup)
    && (!u('seg') || c.segmento === s.seg) && (!u('cargo') || c.cargo === s.cargo) && (!u('situacao') || c.situacao === s.situacao) && (!u('resp') || String(c.resp) === s.resp) && (!u('classe') || c.classe === s.classe)
    && (!u('supa') || (c.supAcomp || '(sem supervisor)') === s.supa) && (!u('prz') || (s.prz === 'fora' ? c.desvio > 0 : (c.desvio == null || c.desvio <= 0))) && (!u('mesE') || (c.visitaDia || c.encerradoEm || c.data || '').slice(0, 7) === s.mesE)
    && (!u('mnr') || (c.motivo || '(não informado)') === s.mnr) && (!u('vnd') || c.vendedor === s.vnd) && (!u('supn') || (c.supervisorNome || '(sem supervisor)') === s.supn)
    && (!u('semana') || (c.situacao !== 'atrasada' && c.situacao !== 'finalizado' && c.dias != null && Math.floor(c.dias / 7) === +s.semana))
    && (!u('aging') || (c.situacao === 'atrasada' && -c.dias >= AGING[+s.aging][1] && -c.dias <= AGING[+s.aging][2]));
  const cards = d.cards.filter(okC);
  const visitas = d.visitas.filter(v => eq(v.empresa) && okR(v) && (!f.vend || v.vendedor === f.vend) && (!f.sup || v.supervisorNome === f.sup) && (!f.seg || v.segmento === f.seg) && (!f.resp || String(v.resp) === f.resp) && v.dia && v.dia >= ini
    && (!u('seg') || v.segmento === s.seg) && (!u('cargo') || v.cargo === s.cargo) && (!u('resp') || String(v.resp) === s.resp) && (!u('mes') || v.dia.slice(0, 7) === s.mes)
    && (!u('sup') || (v.supervisorNome || '') === s.sup) && (!u('ant') || String(!!v.antecipada) === s.ant) && (!u('prazo') || (s.prazo === 'fora' ? v.desvio > 0 : (v.desvio === null || v.desvio <= 0))));
  const reprog = d.reprog.filter(r => eq(r.empresa) && okR(r) && (!f.vend || r.vendedor === f.vend) && (!f.seg || r.segmento === f.seg) && r.at.slice(0, 10) >= ini
    && (!u('seg') || r.segmento === s.seg) && (!u('mes') || r.at.slice(0, 7) === s.mes) && (!u('motivo') || r.motivo === s.motivo) && (!u('quem') || r.quem === s.quem));
  return { meses, cards, visitas, reprog, abertos: cards.filter(c => c.situacao !== 'finalizado' && c.situacao !== 'naorealizada') };
}

// --- componentes ---
const vz = (titulo, corpo, cls = '') => `<section class="vz ${cls}"><h3>${esc(titulo)}</h3>${corpo}</section>`;
function kpi(rot, val, sub, cor, keys, vals, delta, ic) {
  const dl = delta === undefined || delta === null ? '' : `<span class="dl ${delta > 0 ? 'up' : delta < 0 ? 'dn' : ''}">${delta > 0 ? '▲' : delta < 0 ? '▼' : '■'} ${Math.abs(delta)}%</span>`;
  return `<section ${keys ? sa(keys, vals, 'vz kp') : 'class="vz kp"'}>${ic ? `<span class="kic" style="background:${cor || '#6366f1'}1f;color:${cor || '#6366f1'}">${ic}</span>` : ''}<div class="kv" style="${cor ? `color:${cor}` : ''}">${val}${dl}</div><div class="kl">${esc(rot)}</div>${sub ? `<div class="ks">${sub}</div>` : ''}</section>`;
}
function hbar(dados, { cor = PBI[0], keys, f: fm = nf } = {}) { // dados: [rótulo, valor, cor?, valorSel?]
  if (!dados.length) return vazioViz();
  const m = Math.max(...dados.map(d => d[1]), 1);
  return `<div class="hb">${dados.map(([k, v, c, sv]) => `<div ${keys ? sa(keys, [sv ?? k]) : ''} title="${esc(k)}: ${fm(v)}"><div class="hr"><span class="hl">${esc(k)}</span><span class="ht"><i style="width:${v ? Math.max(2, v / m * 100) : 0}%;background:${c || cor}"></i></span><b class="${v ? '' : 'z'}">${fm(v)}</b></div></div>`).join('')}</div>`;
}
const vazioViz = (t = 'Sem dados para este filtro') => `<div class="vz-vazio"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#cbd5e1" stroke-width="1.6"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg><div>${t}</div></div>`;
function hstack(linhas, series, keyLinha) { // clicar no nome filtra a linha; clicar num trecho filtra linha + série
  if (!linhas.length) return vazioViz();
  const m = Math.max(...linhas.map(l => series.reduce((a, s) => a + (l.valores[s.k] || 0), 0)), 1);
  return `<div class="hb">${linhas.map(l => { const tot = series.reduce((a, s) => a + (l.valores[s.k] || 0), 0);
    return `<div class="hr"><span class="hl"><span ${sa([keyLinha], [l.rot])}>${esc(l.rot)}</span></span><span class="ht" style="background:transparent"><span class="stk" style="width:${Math.max(3, tot / m * 100)}%">${series.map(s => (l.valores[s.k] || 0) ? `<i ${sa([keyLinha, s.sel], [l.rot, s.k])} title="${esc(l.rot)} · ${esc(s.nome)}: ${l.valores[s.k]}" style="flex:${l.valores[s.k]};background:${s.cor};color:#fff">${l.valores[s.k]}</i>` : '').join('')}</span></span><b>${nf(tot)}</b></div>`; }).join('')}</div><div class="lg">${series.map(s => `<span ${sa([s.sel], [s.k])}><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>`;
}
function colunas(rotulos, valoresChave, series, selKey) { // empilhadas, com rótulos, linha de média e clique na coluna
  const W = 1000, H = 300, L = 38, B = 34, T = 22, n = rotulos.length;
  const tot = rotulos.map((_, i) => series.reduce((a, s) => a + (s.valores[i] || 0), 0)), m = Math.max(...tot, 1);
  if (!tot.some(Boolean)) return vazioViz();
  const passo = (W - L) / n, bw = Math.min(70, passo * .6);
  const yv = v => T + (H - T - B) * (1 - v / m);
  const passoTick = m <= 4 ? 1 : Math.ceil(m / 4);
  let g = '';
  for (let t = 0; t <= m; t += passoTick) g += `<line x1="${L}" x2="${W}" y1="${yv(t)}" y2="${yv(t)}" stroke="#eef1f6"/><text x="${L - 8}" y="${yv(t) + 4}" text-anchor="end" font-size="12" fill="#64748b">${t}</text>`;
  const media = tot.reduce((a, b) => a + b, 0) / n;
  rotulos.forEach((r, i) => {
    const x = L + passo * i + (passo - bw) / 2, key = valoresChave[i];
    let y0 = H - B;
    const on = DB.sel[selKey] !== undefined && String(DB.sel[selKey]) === String(key), dim = DB.sel[selKey] !== undefined && !on;
    g += `<g data-sel="${selKey}" data-val="${esc(key)}" class="clk ${on ? 'on' : ''} ${dim ? 'dim' : ''}"><rect x="${x - 6}" y="${T - 6}" width="${bw + 12}" height="${H - T - B + 6}" fill="transparent"/>`;
    series.forEach(s => { const v = s.valores[i] || 0, h = (H - T - B) * v / m; if (v) { g += `<rect x="${x}" y="${y0 - h}" width="${bw}" height="${h}" rx="2" fill="${s.cor}"><title>${esc(r)} · ${esc(s.nome)}: ${v}</title></rect>`; if (series.length > 1 && h > 18) g += `<text x="${x + bw / 2}" y="${y0 - h / 2 + 4}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#fff">${v}</text>`; } y0 -= h; });
    if (tot[i]) g += `<text x="${x + bw / 2}" y="${y0 - 6}" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">${tot[i]}</text>`;
    g += `<text x="${x + bw / 2}" y="${H - 11}" text-anchor="middle" font-size="12" fill="#64748b">${esc(r)}</text></g>`;
  });
  if (n > 2) g += `<line x1="${L}" x2="${W}" y1="${yv(media)}" y2="${yv(media)}" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W}" y="${yv(media) - 5}" text-anchor="end" font-size="11" fill="#ef4444">média ${media.toFixed(1).replace('.', ',')}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="col" role="img">${g}</svg>${series.length > 1 ? `<div class="lg">${series.map(s => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>` : ''}`;
}
function rosca(fatias, selKey) { // [{nome, valor, cor, val}]
  const total = fatias.reduce((a, f) => a + f.valor, 0);
  if (!total) return vazioViz();
  const R0 = 84, r0 = 54, c = 90; let ang = -Math.PI / 2, arcos = '';
  fatias.filter(f => f.valor).forEach(f => {
    const a = f.valor / total * Math.PI * 2, e = ang + Math.min(a, Math.PI * 2 - 1e-4), big = a > Math.PI ? 1 : 0, p = (r, t) => `${c + r * Math.cos(t)} ${c + r * Math.sin(t)}`;
    const at = selKey ? sa([selKey], [f.val ?? f.nome]) : '';
    arcos += f.valor === total ? `<circle ${at} cx="${c}" cy="${c}" r="${(R0 + r0) / 2}" fill="none" stroke="${f.cor}" stroke-width="${R0 - r0}"><title>${esc(f.nome)}: ${f.valor}</title></circle>` : `<path ${at} d="M${p(R0, ang)} A${R0} ${R0} 0 ${big} 1 ${p(R0, e)} L${p(r0, e)} A${r0} ${r0} 0 ${big} 0 ${p(r0, ang)} Z" fill="${f.cor}" stroke="#fff" stroke-width="1.5"><title>${esc(f.nome)}: ${f.valor} (${pct(f.valor, total)}%)</title></path>`;
    ang += a;
  });
  return `<div class="ro"><svg viewBox="0 0 180 180"><g>${arcos}</g><text x="${c}" y="${c + 4}" text-anchor="middle" font-size="30" font-weight="700" fill="#0f172a">${nf(total)}</text><text x="${c}" y="${c + 22}" text-anchor="middle" font-size="11" fill="#64748b">total</text></svg><div class="rl">${fatias.map(f => `<div ${selKey ? sa([selKey], [f.val ?? f.nome]) : ''}><i style="background:${f.cor}"></i><span>${esc(f.nome)}</span><b>${nf(f.valor)}</b><em>${pct(f.valor, total)}%</em></div>`).join('')}</div></div>`;
}
// matriz (mapa de calor) segmento x cargo: intensidade = proporção de atrasadas; clicar numa célula filtra segmento + cargo
function matriz(abertos, segs, cargos) {
  if (!segs.length) return vazioViz();
  const cel = (s, g) => { const l = abertos.filter(c => c.segmento === s && c.cargo === g), a = l.filter(c => c.situacao === 'atrasada').length, r = l.length ? a / l.length : 0;
    return `<td ${l.length ? sa(['seg', 'cargo'], [s, g]) : ''} style="background:${l.length ? `rgba(253,98,94,${(.08 + r * .8).toFixed(2)})` : '#f8fafc'};color:${r > .55 ? '#fff' : '#0f172a'}" title="${esc(s)} · ${esc(g)}: ${a} atrasada(s) de ${l.length}">${l.length ? `<b>${a}</b><small>/ ${l.length}</small>` : '<small>—</small>'}</td>`; };
  return `<div class="mx"><table><tr><th></th>${cargos.map(g => `<th>${esc(g)}</th>`).join('')}</tr>${segs.map(s => `<tr><th class="rw">${esc(s)}</th>${cargos.map(g => cel(s, g)).join('')}</tr>`).join('')}</table><div class="lg"><span><i style="background:rgba(253,98,94,.15)"></i>poucas atrasadas</span><span><i style="background:rgba(253,98,94,.9)"></i>muitas atrasadas</span><span class="hint">célula = atrasadas / total</span></div></div>`;
}

// --- tabela de detalhamento (drill-through): lista os registros por trás dos números, com busca, ordenação, CSV e links ---
function detalhe(linhas, cols, nomeArq) {
  const t = DB.tab, q = t.q.toLowerCase();
  let rows = linhas.filter(r => !q || cols.some(c => String(c.txt(r)).toLowerCase().includes(q)));
  if (t.col !== null) { const c = cols[t.col]; rows = [...rows].sort((a, b) => { const x = c.ord ? c.ord(a) : c.txt(a), y = c.ord ? c.ord(b) : c.txt(b); return (x > y ? 1 : x < y ? -1 : 0) * t.dir; }); }
  const PG = 12, pgs = Math.max(1, Math.ceil(rows.length / PG)); if (t.pg >= pgs) t.pg = pgs - 1;
  DB.exportar = () => { const q2 = x => `"${String(x ?? '').replace(/"/g, '""')}"`; const csv = [cols.map(c => c.h).join(';'), ...rows.map(r => cols.map(c => q2(c.txt(r))).join(';'))].join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })); a.download = nomeArq + '.csv'; a.click(); };
  const filtros = Object.entries(DB.sel).map(([k, v]) => `${SELNOME[k] || k}: ${selTxt(k, v)}`).join(' · ');
  return `<section class="vz det"><div class="det-h"><h3>Detalhamento <em>${nf(rows.length)} registro(s)</em>${filtros ? `<span class="hint"> — filtrado por ${esc(filtros)}</span>` : ''}</h3>
    <div class="det-t"><input id="dq" type="search" placeholder="Buscar nos registros…" value="${esc(t.q)}"><button class="mini" id="dx">Exportar CSV</button></div></div>
    <div class="tb"><table><tr>${cols.map((c, i) => `<th data-col="${i}" class="srt">${esc(c.h)}${t.col === i ? (t.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>${rows.slice(t.pg * PG, t.pg * PG + PG).map(r => `<tr>${cols.map(c => `<td>${c.html ? c.html(r) : esc(c.txt(r))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="vz-vazio">Nenhum registro neste filtro.</td></tr>`}</table></div>
    <div class="pgn"><button class="mini" data-pn="-1" ${t.pg <= 0 ? 'disabled' : ''}>‹ Anterior</button><span>Página ${t.pg + 1} de ${pgs}</span><button class="mini" data-pn="1" ${t.pg >= pgs - 1 ? 'disabled' : ''}>Próxima ›</button></div></section>`;
}
function selTxt(k, v) { if (k === 'situacao') return SIT[v] || v; if (k === 'semana') return +v === 0 ? 'esta semana' : `+${v} semana(s)`; if (k === 'aging') return AGING[+v][0]; if (k === 'mes') return mesCurto(v); if (k === 'ant') return v === 'true' ? 'Antecipadas' : 'Na data/depois'; if (k === 'prazo') return v === 'fora' ? 'Fora do prazo' : 'No prazo'; if (k === 'resp') { const x = DB.dados.cards.find(c => String(c.resp) === v) || DB.dados.visitas.find(c => String(c.resp) === v); return x ? x.respNome : v; } return v; }
const lk = (url, t) => url ? `<a href="${esc(url)}" target="_top">${esc(t)}</a>` : esc(t);
const urlE = id => id && DB.dados.base ? `${DB.dados.base}/crm/company/details/${id}/` : null;
const urlC = id => id && DB.dados.base ? `${DB.dados.base}/crm/type/1036/details/${id}/` : null;
const pill = (sit) => `<span class="pl" style="background:${COR[sit]};color:#fff">${SIT[sit]}</span>`;

function paginaFila() {
  const F = dashFiltra(), ab = F.abertos, atr = ab.filter(c => c.situacao === 'atrasada'), hoje = ab.filter(c => c.situacao === 'dia'), prox = ab.filter(c => c.situacao === 'aguardando');
  const p7 = prox.filter(c => c.dias != null && c.dias <= 7).length;
  const mediaAtr = atr.length ? Math.round(atr.reduce((a, c) => a - c.dias, 0) / atr.length) : 0;
  const ser = [{ k: 'atrasada', nome: 'Atrasada', cor: COR.atrasada, sel: 'situacao' }, { k: 'dia', nome: 'Hoje', cor: COR.dia, sel: 'situacao' }, { k: 'aguardando', nome: 'No prazo', cor: COR.aguardando, sel: 'situacao' }];
  const aoutros = ex => dashFiltra(ex).abertos;
  const linhas = (key, valores, getter) => { const base = aoutros([key, 'situacao']); return valores.map(v => ({ rot: v, valores: Object.fromEntries(ser.map(x => [x.k, base.filter(c => getter(c) === v && c.situacao === x.k).length])) })).filter(l => Object.values(l.valores).some(Boolean)); };
  const segs = [...new Set(DB.dados.cards.map(c => c.segmento))].filter(Boolean).sort();
  const respAtr = contar(aoutros(['resp']).filter(c => c.situacao === 'atrasada'), c => c.respNome).slice(0, 8).map(([n, v]) => [n, v, COR.atrasada, String((DB.dados.cards.find(c => c.respNome === n) || {}).resp)]);
  const semBase = aoutros(['semana']).filter(c => c.situacao !== 'atrasada'), rotS = Array.from({ length: 8 }, (_, i) => i === 0 ? 'Esta sem.' : `+${i} sem.`);
  const vencem = rotS.map((_, i) => semBase.filter(c => c.dias != null && Math.floor(c.dias / 7) === i).length);
  const agBase = aoutros(['aging', 'situacao']).filter(c => c.situacao === 'atrasada');
  const cl = aoutros(['classe']);
  const dets = [...F.cards].sort((a, b) => (a.situacao === 'atrasada' ? -1 : 0) - (b.situacao === 'atrasada' ? -1 : 0) || (a.dias ?? 9e9) - (b.dias ?? 9e9));
  const SO = { atrasada: 0, dia: 1, aguardando: 2, finalizado: 3, naorealizada: 4 };
  return `<div class="g5">${kpi('Visitas em aberto', nf(ab.length), 'fila total (clique para ver todas)', '#6366f1', ['situacao'], ['__todas'], null, '◷')}${kpi('Atrasadas', nf(atr.length), `${pct(atr.length, ab.length)}% da fila`, COR.atrasada, ['situacao'], ['atrasada'], null, '!')}${kpi('Visitas hoje', nf(hoje.length), '', '#d97706', ['situacao'], ['dia'], null, '★')}${kpi('Próximos 7 dias', nf(p7), `${nf(prox.length)} no prazo no total`, COR.aguardando, ['situacao'], ['aguardando'], null, '→')}${kpi('Não realizadas', nf(F.cards.filter(c => c.situacao === 'naorealizada').length), 'perdidas por não registrar no mês', '#64748b', ['situacao'], ['naorealizada'], null, '✕')}${kpi('Atraso médio', mediaAtr ? mediaAtr + (mediaAtr === 1 ? ' dia' : ' dias') : '—', atr.length ? `maior: ${Math.max(...atr.map(c => -c.dias))} ${Math.max(...atr.map(c => -c.dias)) === 1 ? 'dia' : 'dias'}` : 'nenhuma atrasada', mediaAtr ? COR.atrasada : '#64748b', null, null, null, '⏱')}</div>
   <div class="g3">${vz('Situação da fila', rosca([{ nome: 'Atrasadas', valor: aoutros(['situacao']).filter(c => c.situacao === 'atrasada').length, cor: COR.atrasada, val: 'atrasada' }, { nome: 'Hoje', valor: aoutros(['situacao']).filter(c => c.situacao === 'dia').length, cor: COR.dia, val: 'dia' }, { nome: 'No prazo', valor: aoutros(['situacao']).filter(c => c.situacao === 'aguardando').length, cor: COR.aguardando, val: 'aguardando' }], 'situacao'))}
     ${vz('Fila por segmento', hstack(linhas('seg', segs, c => c.segmento), ser, 'seg'))}
     ${vz('Fila por cargo', hstack(linhas('cargo', ['Vendedor', 'Supervisor', 'Coordenador', 'Gerente', 'Diretor'], c => c.cargo), ser, 'cargo'))}</div>
   <div class="g3">${vz('Vencimentos nas próximas 8 semanas', colunas(rotS, rotS.map((_, i) => i), [{ nome: 'Visitas', cor: PBI[0], valores: vencem }], 'semana'), 's2')}
     ${vz('Tempo de atraso', hbar(AGING.map(([r, a, b], i) => [r, agBase.filter(c => -c.dias >= a && -c.dias <= b).length, COR.atrasada, i]), { keys: ['aging'] }))}</div>
   <div class="g3">${vz('Mapa de atrasos: segmento × cargo', matriz(aoutros(['seg', 'cargo']), segs, ['Vendedor', 'Supervisor', 'Coordenador', 'Gerente', 'Diretor']), 's2')}
     ${vz('Atrasadas por responsável', hbar(respAtr, { keys: ['resp'] }))}</div>
   <div class="g3">${vz('Fila por classe', hbar(['A', 'B', 'C', 'E'].map((k, i) => [k === 'E' ? 'Estratégicos' : `Classe ${k}`, cl.filter(c => c.classe === k).length, PBI[i], k]), { keys: ['classe'] }))}
     ${DB.dados.cards.some(c => c.tipo) ? vz('Fila por tipo de empresa', rosca(contar(aoutros(['tipo']), c => c.tipo).map(([k, n], i) => ({ nome: k, valor: n, cor: PBI[i % PBI.length] })))) : ''}
     ${vz('Fila por responsável (todas)', hbar(contar(aoutros(['resp']), c => c.respNome).slice(0, 8).map(([n, v]) => [n, v, PBI[1], String((DB.dados.cards.find(c => c.respNome === n) || {}).resp)]), { keys: ['resp'] }))}</div>
   ${(() => { const ini = F.meses[0] + '-01', rem = (DB.dados.removidas || []).filter(r => r.at.slice(0, 10) >= ini && (!DB.f.seg || r.linha === DB.f.seg)).sort((a, b) => b.at.localeCompare(a.at)), man = rem.filter(r => r.tipo === 'manual').length, cls = rem.filter(r => r.tipo === 'classe').length;
     return rem.length || (DB.dados.removidas || []).length ? `<div class="g4">${kpi('Visitas removidas da fila', nf(rem.length), `últimos ${DB.f.meses} meses`, '#64748b', null, null, null, '🗑')}${kpi('Excluídas por um usuário', nf(man), 'com a lixeira ou o botão Excluir', COR.atrasada, null, null, null, '✕')}${kpi('Removidas por classe em branco', nf(cls), 'regra automática do cadastro', PBI[3], null, null, null, '⚙')}${kpi('Última remoção', rem[0] ? esc(dhBR(rem[0].at).slice(0, 10)) : '—', rem[0] ? esc(rem[0].empresa) : '', PBI[0])}</div>
   ${vz('Visitas removidas da fila (mais recentes)', `<div class="tw"><table><tr><th>Quando</th><th>Empresa</th><th>Linha</th><th>Como</th><th>Quem</th></tr>${[...rem].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15).map(r => `<tr><td>${esc(dhBR(r.at))}</td><td>${esc(r.empresa)}</td><td>${esc(r.linha)}</td><td>${r.tipo === 'manual' ? 'Excluída por usuário' : 'Classe em branco'}</td><td>${esc(r.por || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="hint">Nenhuma no período.</td></tr>'}</table></div>`)}` : ''; })()}
   ${detalhe(dets, [
    { h: 'Empresa', txt: r => r.empresa, html: r => lk(urlE(r.empresaId), r.empresa) }, { h: 'Segmento da empresa', txt: r => r.ramo || '' }, { h: 'Linha', txt: r => r.segmento }, { h: 'Cargo', txt: r => r.cargo }, { h: 'Classe', txt: r => r.classe },
    { h: 'Responsável', txt: r => r.respNome }, { h: 'Programada', txt: r => (r.data || '').split('-').reverse().join('/'), ord: r => r.data || '' },
    { h: 'Situação', txt: r => SIT[r.situacao], html: r => pill(r.situacao), ord: r => SO[r.situacao] },
    { h: 'Prazo', txt: r => r.situacao === 'finalizado' || r.situacao === 'naorealizada' ? '' : r.dias < 0 ? `${-r.dias} dia(s) de atraso` : r.dias === 0 ? 'Hoje' : `em ${r.dias} dia(s)`, ord: r => r.dias ?? 9e9 },
    { h: 'Card', txt: () => 'Abrir', html: r => lk(urlC(r.id), 'Abrir card') },
    { h: 'Ações', txt: () => '', html: r => r.situacao === 'naorealizada' ? '<span class="hint">Não realizada</span>' : r.situacao === 'finalizado' ? '<span class="hint">Realizada</span>' : `<button class="mini" data-reg="${r.id}">Registrar visita</button> <button class="mini" data-rep="${r.id}">Alterar visita</button>` }].filter(c => c.h !== 'Segmento da empresa' || DB.dados.cards.some(x => x.ramo)), 'fila-de-visitas')}`;
}
function paginaEnc() {
  const F = dashFiltra(), ini = F.meses[0] + '-01';
  const dia = c => c.visitaDia || c.encerradoEm || c.data || '';
  const periodo = ex => dashFiltra(ex).cards.filter(c => c.situacao === 'finalizado' && dia(c) >= ini);
  const enc = periodo(), n = enc.length;
  const dd = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  const fora = enc.filter(c => c.desvio > 0), ant = enc.filter(c => c.desvio < 0), noPrazo = n - fora.length;
  const mediaAtr = fora.length ? Math.round(fora.reduce((a, c) => a + c.desvio, 0) / fora.length) : 0;
  const comSup = enc.filter(c => c.supAcomp).length, comCont = enc.filter(c => (c.contatos || []).length).length, edit = enc.filter(c => c.editada).length;
  const esperas = enc.filter(c => c.criado && c.visitaDia).map(c => dd(c.criado, c.visitaDia)).filter(x => x >= 0);
  const espera = esperas.length ? Math.round(esperas.reduce((a, x) => a + x, 0) / esperas.length) : 0;
  const mesAtual = DB.dados.hoje.slice(0, 7), mm = F.meses;
  const nA = enc.filter(c => dia(c).slice(0, 7) === mesAtual).length;
  const porVend = contar(periodo(['vnd']), c => c.vendedor || '(sem vendedor)').slice(0, 12).map(([k, v]) => [k, v, PBI[0]]);
  const porSeg = contar(periodo(['seg']), c => c.segmento).map(([k, v], i) => [k, v, PBI[i % PBI.length]]);
  const porClasse = ['A', 'B', 'C', 'E'].map((k, i) => [k === 'E' ? 'Estratégicos' : `Classe ${k}`, periodo(['classe']).filter(c => c.classe === k).length, PBI[i], k]);
  const porSup = contar(periodo(['supa']), c => c.supAcomp || '(sem supervisor)').slice(0, 12).map(([k, v]) => [k, v, k === '(sem supervisor)' ? '#cbd5e1' : PBI[3]]);
  const cx = mm.map(m => periodo(['mesE']).filter(c => dia(c).slice(0, 7) === m));
  const det = [...enc].sort((a, b) => dia(b).localeCompare(dia(a)));
  return `${n === 0 ? '<div class="info" style="margin-bottom:10px">Nenhuma visita encerrada no período e nos filtros escolhidos.</div>' : ''}
   <div class="g5">${kpi('Visitas encerradas', nf(n), `últimos ${DB.f.meses} meses`, '#16a34a', null, null, null, '✓')}${kpi('No mês', nf(nA), 'encerradas neste mês', PBI[0], ['mesE'], [mesAtual], null, '▤')}${kpi('No prazo ou antecipadas', pct(noPrazo, n) + '%', `${nf(ant.length)} antecipada(s) · ${nf(noPrazo)} de ${nf(n)}`, pct(noPrazo, n) >= 80 ? '#16a34a' : pct(noPrazo, n) >= 50 ? '#F5A623' : '#D93A3A', ['prz'], ['no'], null, '◎')}${kpi('Atraso médio', mediaAtr ? mediaAtr + (mediaAtr === 1 ? ' dia' : ' dias') : '—', `${nf(fora.length)} fora do prazo`, COR.atrasada, ['prz'], ['fora'], null, '⏱')}${kpi('Espera até a visita', espera ? espera + ' dias' : '—', 'da criação do card até a visita', PBI[3], null, null, null, '⌛')}</div>
   <div class="g4">${kpi('Com supervisor', pct(comSup, n) + '%', `${nf(comSup)} acompanhadas`, PBI[2], null, null, null, '👔')}${kpi('Com contato informado', pct(comCont, n) + '%', `${nf(comCont)} de ${nf(n)}`, PBI[5], null, null, null, '☎')}${kpi('Com registro editado', nf(edit), 'tiveram correções', PBI[3], null, null, null, '✎')}${kpi('Vendedores', nf(new Set(enc.map(c => c.vendedor)).size), 'com visitas encerradas', '#64748b', null, null, null, '☺')}</div>
   <div class="g2w">${vz('Encerradas por mês (no prazo x fora do prazo)', colunas(mm.map(mesCurto), mm, [{ nome: 'No prazo / antecipadas', cor: PBI[0], valores: cx.map(a => a.filter(c => c.desvio == null || c.desvio <= 0).length) }, { nome: 'Fora do prazo', cor: COR.atrasada, valores: cx.map(a => a.filter(c => c.desvio > 0).length) }], 'mesE'))}
     ${vz('Prazo da visita', rosca([{ nome: 'Antecipadas', valor: ant.length, cor: PBI[0], val: 'no' }, { nome: 'No dia', valor: noPrazo - ant.length, cor: PBI[1], val: 'no' }, { nome: 'Fora do prazo', valor: fora.length, cor: COR.atrasada, val: 'fora' }], 'prz'))}</div>
   <div class="g3">${vz('Encerradas por vendedor', hbar(porVend, { keys: ['vnd'] }))}${vz('Por segmento', hbar(porSeg, { keys: ['seg'] }))}${vz('Por classe', hbar(porClasse, { keys: ['classe'] }))}</div>
   <div class="g2">${vz('Acompanhadas por supervisor', hbar(porSup, { keys: ['supa'] }))}${vz('Contatos mais visitados (encerradas)', hbar(contar(enc.flatMap(c => c.contatos || []), x => x).slice(0, 10).map(([k, v]) => [k, v, PBI[5]]), { cor: PBI[5] }))}</div>
   ${detalhe(det, [
    { h: 'Visita em', txt: r => dia(r).split('-').reverse().join('/'), ord: r => dia(r) }, { h: 'Empresa', txt: r => r.empresa || '—', html: r => lk(urlE(r.empresaId), r.empresa || '—') }, { h: 'Linha', txt: r => r.segmento },
    { h: 'Vendedor', txt: r => r.vendedor || '—' }, { h: 'Programada', txt: r => (r.data || '').split('-').reverse().join('/'), ord: r => r.data || '' },
    { h: 'Prazo', txt: r => r.desvio == null ? '—' : r.desvio < 0 ? `${-r.desvio} d antes` : r.desvio === 0 ? 'No dia' : `${r.desvio} d depois`, ord: r => r.desvio ?? 0, html: r => r.desvio == null ? '—' : r.desvio < 0 ? `<b style="color:#059669">${-r.desvio} d antes</b>` : r.desvio === 0 ? 'No dia' : `<b style="color:${COR.atrasada}">${r.desvio} d depois</b>` },
    { h: 'Supervisor', txt: r => r.supAcomp || '—' }, { h: 'Contatos', txt: r => (r.contatos || []).join(', ') || '—' },
    { h: 'Ações', txt: () => '', html: r => `<button class="btn sm" data-dver="${r.id}">Ver registro</button> <button class="btn sm" data-dedc="${r.id}">✎ Editar</button>${r.editada ? ' <span class="hint">editado</span>' : ''}` }], 'visitas-encerradas')}`;
}
function paginaReg() {
  const F = dashFiltra(), v = F.visitas;
  const ant = v.filter(x => x.antecipada).length, cd = v.filter(x => x.desvio !== null), np = cd.filter(x => x.desvio <= 0).length, atr = cd.filter(x => x.desvio > 0);
  const media = atr.length ? Math.round(atr.reduce((a, x) => a + x.desvio, 0) / atr.length) : 0;
  const mesAtual = DB.dados.hoje.slice(0, 7), mesAnt = (() => { const [y, m] = mesAtual.split('-').map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const nA = v.filter(x => x.dia.slice(0, 7) === mesAtual).length, nP = v.filter(x => x.dia.slice(0, 7) === mesAnt).length;
  const vendedores = new Set(v.map(x => x.resp)).size;
  const nReal = DB.dados.cards.filter(c => c.situacao === 'naorealizada').length;
  const vo = ex => dashFiltra(ex).visitas;
  const mm = F.meses, cx = mm.map(m => vo(['mes']).filter(x => x.dia.slice(0, 7) === m));
  const segs = contar(vo(['seg']), x => x.segmento).map(([k, n], i) => [k, n, PBI[i % PBI.length]]);
  const porVend = contar(vo(['resp']), x => x.respNome).slice(0, 10).map(([n, k]) => [n, k, PBI[0], String((DB.dados.visitas.find(x => x.respNome === n) || {}).resp)]);
  const antBase = vo(['ant']);
  const det = [...v].sort((a, b) => b.quando.localeCompare(a.quando));
  return `<div class="g5">${kpi('Visitas registradas', nf(v.length), `últimos ${DB.f.meses} meses`, '#6366f1', null, null, null, '✓')}${kpi('Visitas no mês', nf(nA), `mês anterior: ${nf(nP)}`, PBI[0], ['mes'], [mesAtual], nP ? Math.round((nA - nP) / nP * 100) : null, '▤')}${kpi('Visitas antecipadas', nf(ant), `${pct(ant, v.length)}% do total`, PBI[0], ['ant'], ['true'], null, '⚑')}${kpi('Visitas não realizadas', nf(nReal), 'perdidas por não registrar no mês', '#64748b', null, null, null, '✕')}${kpi('Cumprimento no prazo', cd.length ? pct(np, cd.length) + '%' : '—', 'realizadas até a data programada', PBI[0], ['prazo'], ['no'], null, '◎')}${kpi('Atraso médio', atr.length ? media + ' dias' : '—', `${nf(atr.length)} fora do prazo · ${nf(vendedores)} vendedor(es)`, atr.length ? COR.atrasada : '#64748b', ['prazo'], ['fora'], null, '⏱')}</div>
   <div class="g2w">${vz('Visitas por mês', colunas(mm.map(mesCurto), mm, [{ nome: 'No prazo / antecipadas', cor: PBI[0], valores: cx.map(a => a.filter(x => x.desvio === null || x.desvio <= 0).length) }, { nome: 'Fora do prazo', cor: COR.atrasada, valores: cx.map(a => a.filter(x => x.desvio > 0).length) }], 'mes'))}
     ${vz('Antecipada x programada', rosca([{ nome: 'Antecipadas', valor: antBase.filter(x => x.antecipada).length, cor: PBI[0], val: 'true' }, { nome: 'Na data / depois', valor: antBase.filter(x => !x.antecipada).length, cor: PBI[1], val: 'false' }], 'ant'))}</div>
   <div class="g3">${vz('Visitas por segmento', hbar(segs, { keys: ['seg'] }))}${vz('Visitas por vendedor', hbar(porVend, { keys: ['resp'] }))}${vz('Visitas por cargo', rosca(contar(vo(['cargo']), x => x.cargo).map(([k, n], i) => ({ nome: k, valor: n, cor: PBI[i % PBI.length] })), 'cargo'))}</div>
   <div class="g4">${kpi('Com contato informado', pct(v.filter(x => (x.contatos || []).length).length, v.length) + '%', `${nf(v.filter(x => (x.contatos || []).length).length)} de ${nf(v.length)} visitas`, PBI[0], null, null, null, '☎')}${kpi('Contatos visitados', nf(new Set(v.flatMap(x => x.contatoIds || [])).size), 'pessoas diferentes nos registros', PBI[2], null, null, null, '👤')}${kpi('Registros editados', nf(v.filter(x => x.editada).length), `${nf(v.reduce((a, x) => a + (x.editada || 0), 0))} edição(ões) no período`, PBI[3], null, null, null, '✎')}${kpi('Visitas com mais de 1 contato', nf(v.filter(x => (x.contatos || []).length > 1).length), 'reuniões com várias pessoas', '#64748b', null, null, null, '＋')}</div>
   <div class="g2">${vz('Contatos mais visitados', hbar(contar(vo(['cont']).flatMap(x => (x.contatos || []).map(n => ({ n, e: x.empresa }))), x => `${x.n} · ${x.e || ''}`).slice(0, 10).map(([k, n]) => [k, n, PBI[5]]), { cor: PBI[5] }))}${vz('Edições de registros por pessoa', hbar(contar((DB.dados.edicoes || []).filter(e => new Set(v.map(x => +x.id)).has(+e.visita)), e => e.por || '—').slice(0, 10).map(([k, n]) => [k, n, PBI[3]]), { cor: PBI[3] }))}</div>
   ${detalhe(det, [
    { h: 'Quando', txt: r => dhBR(r.quando), ord: r => r.quando }, { h: 'Empresa', txt: r => r.empresa || '—', html: r => lk(urlE(r.empresaId), r.empresa || '—') }, { h: 'Vendedor', txt: r => r.respNome }, { h: 'Supervisor', txt: r => r.supervisorNome || '—' }, { h: 'Contatos', txt: r => (r.contatos || []).join(', ') || '—' },
    { h: 'Segmento', txt: r => r.segmento }, { h: 'Cargo', txt: r => r.cargo || '—' }, { h: 'Programada', txt: r => (r.programada || '').split('-').reverse().join('/'), ord: r => r.programada || '' },
    { h: 'Prazo', txt: r => r.desvio === null ? '—' : r.desvio < 0 ? `${-r.desvio} dia(s) antes` : r.desvio === 0 ? 'No dia' : `${r.desvio} dia(s) depois`, ord: r => r.desvio ?? 0, html: r => r.desvio === null ? '—' : r.desvio < 0 ? `<b style="color:#059669">${-r.desvio} d antes</b>` : r.desvio === 0 ? 'No dia' : `<b style="color:${COR.atrasada}">${r.desvio} d depois</b>` },
    { h: 'Ações', txt: () => '', html: r => r.card ? `<button class="btn sm" data-dver="${r.card}">Ver</button> <button class="btn sm" data-dedc="${r.card}">✎ Editar</button>${r.editada ? ' <span class="hint">editado</span>' : ''}` : '' }], 'registro-de-visitas')}`;
}
function paginaSup() {
  const F = dashFiltra(), v = F.visitas, com = v.filter(x => x.supervisor);
  const sups = new Set(com.map(x => x.supervisorNome));
  const mesAtual = DB.dados.hoje.slice(0, 7), mesAnt = (() => { const [y, m] = mesAtual.split('-').map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const nA = com.filter(x => x.dia.slice(0, 7) === mesAtual).length, nP = com.filter(x => x.dia.slice(0, 7) === mesAnt).length;
  const vo = ex => dashFiltra(ex).visitas, mm = F.meses;
  const base = vo(['sup']);
  const porSup = contar(base.filter(x => x.supervisor), x => x.supervisorNome).slice(0, 12).map(([n, k]) => [n, k, PBI[0]]);
  const porVend = (() => { const m = new Map(); for (const x of base) { const g = m.get(x.respNome) || { t: 0, c: 0 }; g.t++; if (x.supervisor) g.c++; m.set(x.respNome, g); } return [...m.entries()].map(([n, g]) => [`${n} (${g.c}/${g.t})`, pct(g.c, g.t), PBI[2], n]).sort((a, b) => b[1] - a[1]).slice(0, 12); })();
  const porSeg = contar(base.filter(x => x.supervisor), x => x.segmento).map(([k, n], i) => [k, n, PBI[i % PBI.length]]);
  const det = [...com].sort((a, b) => b.quando.localeCompare(a.quando));
  const semCampo = !v.some(x => 'supervisor' in x);
  return `${com.length === 0 ? `<div class="info" style="margin-bottom:10px">Ainda não há visitas com supervisor no período. O vendedor escolhe o supervisor na seção <b>Gestão</b> ao registrar a visita.</div>` : ''}
   <div class="g5">${kpi('Visitas com supervisor', nf(com.length), `${pct(com.length, v.length)}% das ${nf(v.length)} visitas registradas`, '#6366f1', null, null, null, '👔')}${kpi('Supervisores participantes', nf(sups.size), `média de ${sups.size ? Math.round(com.length / sups.size * 10) / 10 : 0} visitas por supervisor`, PBI[0], null, null, null, '★')}${kpi('Visitas no mês', nf(nA), `mês anterior: ${nf(nP)}`, PBI[3], null, null, nP ? Math.round((nA - nP) / nP * 100) : null, '▤')}${kpi('Visitas sem supervisor', nf(v.length - com.length), 'só o vendedor foi', '#64748b', null, null, null, '○')}${kpi('Cobertura', pct(com.length, v.length) + '%', 'visitas acompanhadas por supervisor', PBI[2], null, null, null, '%')}</div>
   <div class="g2w">${vz('Participação de supervisores por mês', colunas(mm.map(mesCurto), mm, [{ nome: 'Com supervisor', cor: PBI[0], valores: mm.map(m => base.filter(x => x.supervisor && x.dia.slice(0, 7) === m).length) }, { nome: 'Sem supervisor', cor: '#cbd5e1', valores: mm.map(m => base.filter(x => !x.supervisor && x.dia.slice(0, 7) === m).length) }], 'mes'))}
     ${vz('Com x sem supervisor', rosca([{ nome: 'Com supervisor', valor: com.length, cor: PBI[0], val: '' }, { nome: 'Sem supervisor', valor: v.length - com.length, cor: '#cbd5e1', val: '' }]))}</div>
   <div class="g3">${vz('Visitas acompanhadas por supervisor', hbar(porSup, { keys: ['sup'] }))}${vz('Cobertura por vendedor (% com supervisor)', hbar(porVend, { cor: PBI[2], f: n => n + '%' }))}${vz('Por segmento (com supervisor)', hbar(porSeg, { keys: ['seg'] }))}</div>
   ${detalhe(det, [
    { h: 'Quando', txt: r => dhBR(r.quando), ord: r => r.quando }, { h: 'Empresa', txt: r => r.empresa || '—', html: r => lk(urlE(r.empresaId), r.empresa || '—') }, { h: 'Vendedor', txt: r => r.respNome },
    { h: 'Supervisor', txt: r => r.supervisorNome || '—' }, { h: 'Segmento', txt: r => r.segmento }, { h: 'Programada', txt: r => (r.programada || '').split('-').reverse().join('/'), ord: r => r.programada || '' },
    { h: 'Ações', txt: () => '', html: r => r.card ? `<button class="btn sm" data-dver="${r.card}">Ver registro</button>` : '' }], 'participacao-supervisores')}`;
}
function paginaNR() {
  const F = dashFiltra(), ini = F.meses[0] + '-01';
  const periodo = ex => dashFiltra(ex).cards.filter(c => (c.situacao === 'naorealizada' || c.situacao === 'finalizado') && c.data && c.data >= ini);
  const base = periodo(), nr = base.filter(c => c.situacao === 'naorealizada'), re = base.filter(c => c.situacao === 'finalizado');
  const comMotivo = nr.filter(c => c.motivo).length;
  const taxa = pct(re.length, re.length + nr.length);
  const vendNR = new Set(nr.map(c => c.vendedor)).size;
  const topMot = contar(nr, c => c.motivo || '(não informado)')[0];
  const porMotivo = contar(periodo(['mnr']).filter(c => c.situacao === 'naorealizada'), c => c.motivo || '(não informado)').map(([k, n], i) => [k, n, k === '(não informado)' ? '#cbd5e1' : PBI[i % PBI.length]]);
  const porSup = contar(periodo(['supn']).filter(c => c.situacao === 'naorealizada'), c => c.supervisorNome || '(sem supervisor)').slice(0, 12).map(([k, n]) => [k, n, PBI[3]]);
  const vend = (() => { const m = new Map(); for (const c of periodo(['vnd'])) { const g = m.get(c.vendedor || '(sem vendedor)') || { r: 0, n: 0 }; c.situacao === 'finalizado' ? g.r++ : g.n++; m.set(c.vendedor || '(sem vendedor)', g); } return [...m.entries()].map(([n, g]) => ({ n, g, t: pct(g.r, g.r + g.n) })).sort((a, b) => a.t - b.t || b.g.n - a.g.n); })();
  const cor = t => t >= 80 ? '#16a34a' : t >= 50 ? '#F5A623' : '#D93A3A';
  const porVend = vend.slice(0, 15).map(x => [`${x.n} (${x.g.r} feitas / ${x.g.n} não)`, x.t, cor(x.t), x.n]);
  const mm = F.meses, bm = periodo([]);
  const det = [...nr].sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const semCampo = nr.length && comMotivo === 0;
  return `${semCampo ? '<div class="info" style="margin-bottom:10px">Nenhuma visita não realizada tem motivo informado ainda. O vendedor recebe uma tarefa para informar; também dá para informar na tela principal (filtro Não realizadas).</div>' : ''}
   <div class="g5">${kpi('Não realizadas', nf(nr.length), `últimos ${DB.f.meses} meses`, '#64748b', null, null, null, '✕')}${kpi('Taxa de registro', taxa + '%', `${nf(re.length)} registradas / ${nf(re.length + nr.length)} no período`, cor(taxa), null, null, null, '✓')}${kpi('Com motivo informado', pct(comMotivo, nr.length) + '%', `${nf(comMotivo)} de ${nf(nr.length)}`, comMotivo === nr.length ? '#16a34a' : '#F5A623', null, null, null, '✎')}${kpi('Vendedores com não realizadas', nf(vendNR), `${nf(vend.filter(x => x.t >= 80).length)} com taxa de 80% ou mais`, PBI[2], null, null, null, '☺')}${kpi('Motivo mais comum', topMot ? `<span style="font-size:15px;line-height:1.25;display:block">${esc(topMot[0])}</span>` : '—', topMot ? `${nf(topMot[1])} visita(s)` : '', PBI[3], null, null, null, '?')}</div>
   <div class="g2w">${vz('Realizadas x não realizadas por mês', colunas(mm.map(mesCurto), mm, [{ nome: 'Registradas', cor: PBI[0], valores: mm.map(m => bm.filter(c => c.situacao === 'finalizado' && c.data.slice(0, 7) === m).length) }, { nome: 'Não realizadas', cor: COR.atrasada, valores: mm.map(m => bm.filter(c => c.situacao === 'naorealizada' && c.data.slice(0, 7) === m).length) }], 'mes'))}
     ${vz('Motivos', hbar(porMotivo, { keys: ['mnr'] }))}</div>
   <div class="g2">${vz('Está registrando? Taxa de registro por vendedor (verde ≥ 80%, amarelo ≥ 50%, vermelho abaixo)', hbar(porVend, { keys: ['vnd'], f: n => n + '%' }))}${vz('Não realizadas por supervisor', hbar(porSup, { keys: ['supn'] }))}</div>
   ${detalhe(det, [
    { h: 'Vendedor', txt: r => r.vendedor || '—' }, { h: 'Supervisor', txt: r => r.supervisorNome || '—' }, { h: 'Data da visita', txt: r => (r.data || '').split('-').reverse().join('/'), ord: r => r.data || '' },
    { h: 'Empresa', txt: r => r.empresa || '—', html: r => lk(urlE(r.empresaId), r.empresa || '—') }, { h: 'Linha', txt: r => r.segmento }, { h: 'Motivo', txt: r => r.motivo || '(não informado)', html: r => r.motivo ? esc(r.motivo) : '<b style="color:#D93A3A">(não informado)</b>' },
    { h: 'Detalhe', txt: r => r.detalhe || '' }, { h: 'Card', txt: () => '', html: r => DB.dados.base ? lk(`${DB.dados.base}/crm/type/1036/details/${r.id}/`, 'Abrir card') : '' }], 'visitas-nao-realizadas')}`;
}
function paginaRep() {
  const F = dashFiltra(), r = F.reprog, mediaD = r.length ? Math.round(r.reduce((a, x) => a + x.dias, 0) / r.length) : 0;
  const ro = ex => dashFiltra(ex).reprog, mm = F.meses;
  const det = [...r].sort((a, b) => b.at.localeCompare(a.at));
  return `<div class="g4">${kpi('Visitas alteradas', nf(r.length), `últimos ${DB.f.meses} meses`, '#0f172a')}${kpi('Vendedores que alteraramam', nf(new Set(r.map(x => x.quem)).size), '', PBI[0])}${kpi('Adiamento médio', (mediaD > 0 ? '+' : '') + mediaD + ' dias', '', COR.atrasada)}${kpi('Motivo mais comum', esc(contar(r, x => x.motivo)[0]?.[0] || '—'), '', PBI[3])}</div>
   <div class="g2w">${vz('Visitas alteradas por mês', colunas(mm.map(mesCurto), mm, [{ nome: 'Visitas alteradas', cor: PBI[3], valores: mm.map(m => ro(['mes']).filter(x => x.at.slice(0, 7) === m).length) }], 'mes'))}${vz('Por segmento', rosca(contar(ro(['seg']), x => x.segmento).map(([k, n], i) => ({ nome: k, valor: n, cor: PBI[i % PBI.length] })), 'seg'))}</div>
   <div class="g2">${vz('Por motivo', hbar(contar(ro(['motivo']), x => x.motivo).slice(0, 8), { cor: PBI[3], keys: ['motivo'] }))}${vz('Por vendedor', hbar(contar(ro(['quem']), x => x.quem).slice(0, 8), { cor: PBI[1], keys: ['quem'] }))}</div>
   ${detalhe(det, [{ h: 'Quando', txt: x => dhBR(x.at), ord: x => x.at }, { h: 'Empresa', txt: x => x.empresa || '—', html: x => lk(urlE(x.empresaId), x.empresa || '—') }, { h: 'Segmento', txt: x => x.segmento }, { h: 'Cargo', txt: x => x.cargo },
    { h: 'Adiado', txt: x => `${x.dias > 0 ? '+' : ''}${x.dias} dia(s)`, ord: x => x.dias }, { h: 'Motivo', txt: x => x.motivo }, { h: 'Quem', txt: x => x.quem }, { h: 'Card', txt: () => 'Abrir', html: x => lk(urlC(x.card), 'Abrir card') }], 'reprogramacoes')}`;
}
function dashDesenha() {
  const d = DB.dados, f = DB.f;
  if (DB.sel.situacao === '__todas') delete DB.sel.situacao;
  const sel = (id, rot, opcoes, cur) => `<label class="sl"><span>${rot}</span><select id="${id}">${opcoes.map(([v, t]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const segs = [...new Set(d.cards.map(c => c.segmento))].filter(Boolean).sort();
  const resps = [...new Map([...d.cards.map(c => [String(c.resp), c.respNome]), ...d.visitas.map(v => [String(v.resp), v.respNome])]).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const temTipo = d.cards.some(c => c.tipo);
  const supsNomes = [...new Set([...d.cards.map(c => c.supervisorNome), ...d.visitas.map(v => v.supervisorNome)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const vends = [...new Set([...d.cards.map(c => c.vendedor), ...d.visitas.map(v => v.vendedor), ...d.reprog.map(r => r.vendedor)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const ramos = [...new Set([...d.cards.map(c => c.ramo), ...d.visitas.map(v => v.ramo), ...d.reprog.map(r => r.ramo)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const empresas = [...new Set([...d.cards.map(c => c.empresa), ...d.visitas.map(v => v.empresa)].filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 800);
  const pagina = { fila: paginaFila, enc: paginaEnc, reg: paginaReg, rep: paginaRep, sup: paginaSup, nr: paginaNR }[DB.pag]();
  const chips = Object.entries(DB.sel).map(([k, v]) => `<span class="chip" data-rm="${k}">${esc(SELNOME[k] || k)}: <b>${esc(selTxt(k, v))}</b> ✕</span>`).join('');
  document.body.classList.add('wide');
  const scrollY = window.scrollY;
  $('#main').innerHTML = `<div class="pbi">
    <div class="pbi-top"><div class="pbi-t"><b>Indicadores de visitas</b><span>${d.visao === 'tudo' ? 'Todos os responsáveis' : 'Sua equipe'} · atualizado ${hmBR(d.geradoEm)} · <a href="#" id="s_r2">atualizar</a></span></div>
      <div class="pbi-s">${sel('s_m', 'Período', [[3, 'Últimos 3 meses'], [6, 'Últimos 6 meses'], [12, 'Últimos 12 meses']], f.meses)}<label class="sl"><span>Empresa</span><input id="s_e" list="dl_emp" placeholder="Buscar empresa…" value="${esc(f.emp)}"><datalist id="dl_emp">${empresas.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>${sel('s_v', 'Vendedor', [['', 'Todos'], ...vends.map(x => [x, x])], f.vend)}${ramos.length ? sel('s_ra', 'Segmento da empresa', [['', 'Todos'], ...ramos.map(x => [x, x])], f.ramo) : ''}${sel('s_s', 'Linha', [['', 'Todas'], ...segs.map(x => [x, x])], f.seg)}${supsNomes.length ? sel('s_su', 'Supervisor', [['', 'Todos'], ...supsNomes.map(x => [x, x])], f.sup) : ''}${resps.length > 1 ? sel('s_r', 'Responsável', [['', 'Todos'], ...resps], f.resp) : ''}${temTipo ? sel('s_t', 'Tipo', [['', 'Todos'], ['industrial', 'Industrial'], ['marítimo', 'Marítimo']], f.tipo) : ''}${sel('s_c', 'Classe', [['', 'Todas'], ['A', 'A'], ['B', 'B'], ['C', 'C'], ['E', 'Estratégicos']], f.classe)}<button class="sl-x" id="s_x">Limpar tudo</button></div></div>
    <div class="pbi-pg">${[['fila', 'Fila de visitas'], ['enc', 'Encerradas'], ['reg', 'Registro de visitas'], ['rep', 'Visitas alteradas'], ['sup', 'Supervisores'], ['nr', 'Não realizadas']].map(([k, t]) => `<button class="${DB.pag === k ? 'on' : ''}" data-pg="${k}">${t}</button>`).join('')}</div>
    ${chips ? `<div class="chips-bar"><span>Filtros aplicados:</span>${chips}</div>` : '<div class="chips-bar dica">Dica: clique em qualquer barra, fatia, coluna ou indicador para filtrar a página e ver os registros abaixo.</div>'}
    <div class="pbi-cv">${pagina}</div>
</div>`;
  const lig = (id, k, num) => { const e = $('#' + id); if (e) e.onchange = () => { f[k] = num ? +e.value : e.value; DB.tab.pg = 0; dashDesenha(); }; };
  lig('s_m', 'meses', true); lig('s_v', 'vend'); if ($('#s_ra')) lig('s_ra', 'ramo'); lig('s_s', 'seg'); lig('s_r', 'resp'); lig('s_t', 'tipo'); lig('s_c', 'classe'); if ($('#s_su')) lig('s_su', 'sup');
  const se = $('#s_e'); if (se) se.oninput = () => { f.emp = se.value; DB.tab.pg = 0; const p = se.selectionStart; dashDesenha(); const n = $('#s_e'); n.focus(); n.setSelectionRange(p, p); };
  $('#s_x').onclick = () => { Object.assign(f, { meses: 6, seg: '', ramo: '', resp: '', tipo: '', classe: '', emp: '', vend: '', sup: '' }); DB.sel = {}; DB.tab = { col: null, dir: 1, q: '', pg: 0 }; dashDesenha(); };
  $('#s_r2').onclick = async e => { e.preventDefault(); aviso('Atualizando os dados do dashboard…'); await dashboard(true); };
  document.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { DB.pag = b.dataset.pg; DB.sel = {}; DB.tab = { col: null, dir: 1, q: '', pg: 0 }; dashDesenha(); });
  document.querySelectorAll('[data-rm]').forEach(c => c.onclick = () => { delete DB.sel[c.dataset.rm]; DB.tab.pg = 0; dashDesenha(); });
  document.querySelectorAll('.pbi [data-sel]').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); clicou(el); }));
  document.querySelectorAll('.srt').forEach(th => th.onclick = () => { const i = +th.dataset.col; DB.tab.dir = DB.tab.col === i ? -DB.tab.dir : 1; DB.tab.col = i; dashDesenha(); });
  const dq = $('#dq'); if (dq) dq.oninput = () => { DB.tab.q = dq.value; DB.tab.pg = 0; const p = dq.selectionStart; dashDesenha(); const n = $('#dq'); n.focus(); n.setSelectionRange(p, p); };
  const dx = $('#dx'); if (dx) dx.onclick = () => DB.exportar();
  document.querySelectorAll('[data-pn]').forEach(b => b.onclick = () => { DB.tab.pg += +b.dataset.pn; dashDesenha(); });
  dados = { hoje: DB.dados.hoje, visitas: DB.dados.cards.filter(c => c.situacao !== 'finalizado' && c.situacao !== 'naorealizada') };
  document.querySelectorAll('.pbi [data-reg]').forEach(b => b.onclick = () => registrar(+b.dataset.reg));
  document.querySelectorAll('.pbi [data-dver]').forEach(b => b.onclick = () => verRegistro(+b.dataset.dver));
  document.querySelectorAll('.pbi [data-dedc]').forEach(b => b.onclick = () => editarCard(+b.dataset.dedc));
  document.querySelectorAll('.pbi [data-rep]').forEach(b => b.onclick = () => reagendarVisita(+b.dataset.rep));
  window.scrollTo(0, scrollY);
}

// Botões "Fechar"/"Cancelar" das janelas (a CSP do app não permite onclick dentro do HTML).
document.addEventListener('click', e => {
  const b = e.target.closest('[data-fecha]'); if (!b) return;
  if (b.dataset.fecha === 'carrega') { fecha(true); carrega(); } else fecha();
});
init();
