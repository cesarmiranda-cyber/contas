'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createBitrix } = require('./lib/bitrix');
const { createStore } = require('./lib/store');
const { createService } = require('./lib/service');
const { request } = require('./lib/http');
const R = require('./lib/rules');
const { createAcesso } = require('./lib/acesso');
const D = require('./lib/duplicados');
const P = require('./lib/preparar');

const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const store = createStore(DATA_DIR);
const bitrix = createBitrix(process.env.BITRIX_WEBHOOK || '');
const acesso = createAcesso({ apiKey: process.env.VIBE_APP_KEY, log: m => store.log('aviso', m) });
const svc = createService({ bitrix, store, acesso });
const EVENT_TOKEN = process.env.EVENT_TOKEN || '';

const zlib = require('zlib');
const send = (res, code, obj) => {
  const corpo = Buffer.from(JSON.stringify(obj)), h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (corpo.length > 1400 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) { const z = zlib.gzipSync(corpo, { level: 5 }); res.writeHead(code, { ...h, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': z.length }); return res.end(z); }
  res.writeHead(code, h); res.end(corpo);
};
const readBody = (req, limite = 1e6) => new Promise((ok, no) => {
  let b = '';
  req.on('data', c => { b += c; if (b.length > limite) { no(Object.assign(new Error('Arquivo grande demais: o total dos anexos não pode passar de 25 MB.'), { status: 413 })); req.destroy(); } });
  req.on('end', () => {
    try { ok(b ? ((req.headers['content-type'] || '').includes('json') ? JSON.parse(b) : Object.fromEntries(new URLSearchParams(b))) : {}); } catch (e) { no(e); }
  });
});
const exige = () => { if (!bitrix.enabled) throw Object.assign(new Error('Defina BITRIX_WEBHOOK (webhook de entrada do Bitrix24).'), { status: 503 }); };

// Usuário logado: gateway da Vibe injeta X-Vibe-Authorization (precisa da chave do app em VIBE_APP_KEY); senão, o seletor da tela (?uid).
async function quem(req, u) {
  const bearer = req.headers['x-vibe-authorization'];
  if (bearer && process.env.VIBE_APP_KEY) {
    try {
      const r = await request('https://vibecode.bitrix24.com/v1/me', { headers: { 'X-Api-Key': process.env.VIBE_APP_KEY, Authorization: bearer } });
      const id = r.json?.data?.currentUser?.bitrixUserId;
      if (id) return { uid: +id, verificado: true, bearer };
    } catch { /* cai no seletor */ }
  }
  const uid = +(u.searchParams.get('uid') || 0);
  return { uid: uid || null, verificado: false };
}

// Acesso: quem configura / quem vê o dashboard. Com listas definidas, exige identidade verificada pelo Bitrix (gateway).
const nega = (m, s = 403) => Object.assign(new Error(m), { status: s });
function exigeConfig(id) {
  if (!svc.acessoRestrito()) return;
  if (!id.verificado) throw nega('Abra o app pelo Bitrix24 para acessar as configurações.');
  if (!svc.podeConfigurar(id.uid)) throw nega('Você não tem acesso às configurações.');
}
function exigeDashboard(id) {
  if (!svc.acessoRestrito()) return;
  if (!id.verificado) throw nega('Abra o app pelo Bitrix24 para ver o dashboard.');
  if (!svc.podeDashboard(id.uid)) throw nega('Você não tem acesso ao dashboard.');
}
const store_historico_para = lista => { const ids = lista.split(',').map(Number); return store.historico.filter(h => ids.includes(+h.card)).slice(0, 10).map(h => [h.at, h.tipo || 'reprog', h.anterior, h.nova, h.autorNome]); };
const routes = {
  'GET /health': async () => ({ ok: true }),
  'GET /api/eu': async (_, __, id) => ({ ...id, admin: id.uid ? svc.isAdmin(id.uid) : false, nome: id.uid ? await svc.nomeUsuario(id.uid) : '', podeConfig: svc.acessoRestrito() ? !!(id.verificado && svc.podeConfigurar(id.uid)) : true, podeDashboard: svc.acessoRestrito() ? !!(id.verificado && svc.podeDashboard(id.uid)) : true, podeExcluir: !!(id.verificado && svc.podeExcluir(id.uid)) }),
  'GET /api/dashboard': async (_, __, id) => { exige(); exigeDashboard(id); return svc.dashboardDados({ uid: id.uid, bearer: id.bearer, forcar: _.searchParams.get('novo') === '1' }); },
  'GET /api/usuarios': async () => { exige(); return svc.usuarios(); },
  'GET /api/visitas': async (u, _, id) => {
    exige();
    const g = k => u.searchParams.get(k) || '';
    if (g('page')) return svc.listarVisitasPag({ uid: id.uid, bearer: id.bearer, escopo: g('escopo') || 'auto', page: +g('page'), size: +g('size') || 20, kanban: g('kanban') === '1', sup: g('sup'), q: g('q'), status: g('status') || 'abertas', per: g('per'), de: g('de'), ate: g('ate'), seg: g('seg'), tipo: g('tipo'), classe: g('classe'), resp: g('resp'), vend: g('vend'), ramo: g('ramo'), ord: g('ord') || 'data', dir: +g('dir') || 1, cardId: g('cardId'), soIds: g('soIds') === '1' }); return svc.listarVisitas({ uid: id.uid, escopo: u.searchParams.get('escopo') || 'auto', bearer: id.bearer, encerradas: u.searchParams.get('encerradas') === '1' }); },
  'GET /api/ver-como': async (u, __, id) => { exigeConfig(id); exige(); const alvo = +u.searchParams.get('usuario'); if (!alvo) throw Object.assign(new Error('Escolha um usuário.'), { status: 400 }); return svc.verComo(alvo); },
  'GET /api/excluidos': async (_, __, id) => { exigeConfig(id); exige(); return { excluidos: await svc.listarExcluidos() }; },
  'GET /api/departamentos': async (_, __, id) => { exigeConfig(id); exige(); return { departamentos: await svc.departamentos() }; },
  'GET /api/ramos': async (_, __, id) => { exigeConfig(id); exige(); return { ramos: await svc.listaRamos() }; },
  'GET /api/historico': async (_, __, id) => { let base = null; try { base = new URL(bitrix.base).origin; } catch { /* sem webhook */ } return { reprogramacoes: id.uid ? await svc.historicoVisivel(id.uid, id.bearer) : [], base }; },
  'GET /api/log': async (_, __, id) => (exigeConfig(id), { log: store.logs.slice(0, 200), bloqueios: store.bloqueios }),
  'GET /api/config': async (_, __, id) => (exigeConfig(id), { config: store.config, hoje: R.todayBR(), webhook: bitrix.enabled, ultimaVarredura: store.lastSweep }),
  'PUT /api/config': async (_, b, id) => {
    exigeConfig(id);
    const p = {};
    if (b.intervalos && typeof b.intervalos === 'object') {
      p.intervalos = {};
      for (const c of R.CARGOS) for (const k of R.CLASSES) { const n = +b.intervalos?.[c]?.[k]; if (Number.isInteger(n) && n > 0 && n < 1000) (p.intervalos[c] ||= {})[k] = n; }
    }
    if (Number.isInteger(+b.horaJob) && +b.horaJob >= 0 && +b.horaJob < 24) p.horaJob = +b.horaJob;
    for (const k of ['tarefaAtiva', 'atualizarProxima', 'hierarquiaAuto', 'respeitarBitrix', 'removerSemClasse']) if (typeof b[k] === 'boolean') p[k] = b[k];
    if (typeof b.ativo === 'boolean') p.ativo = b.ativo;
    if (Number.isFinite(+b.tarefaHorasUteis) && +b.tarefaHorasUteis > 0) p.tarefaHorasUteis = +b.tarefaHorasUteis;
    if (['secao', 'extra'].includes(b.motoresDatas)) p.motoresDatas = b.motoresDatas;
    if (b.alcadas && typeof b.alcadas === 'object') {
      p.alcadas = {};
      for (const [d, r] of Object.entries(b.alcadas)) {
        const o = {};
        for (const k of ['supervisor', 'coordenador', 'gerente', 'diretor']) if (+r?.[k] > 0) o[k] = +r[k];
        if (/^\d+$/.test(d) && Object.keys(o).length) p.alcadas[d] = o;
      }
    }
    if (b.tipoPorRamo && typeof b.tipoPorRamo === 'object') { p.tipoPorRamo = {}; for (const [k, t] of Object.entries(b.tipoPorRamo)) if (['Industrial', 'Marítimo', ''].includes(t) && /^[\w-]+$/.test(k)) p.tipoPorRamo[k] = t; }
    for (const k of ['acessoConfig', 'acessoDashboard', 'acessoExcluir']) if (Array.isArray(b[k])) p[k] = b[k].map(Number).filter(Boolean);
    if (p.acessoConfig && p.acessoConfig.length && id.uid && !p.acessoConfig.includes(+id.uid)) p.acessoConfig.push(+id.uid); // evita se trancar para fora
    if (['app', 'bitrix'].includes(b.visibilidade)) p.visibilidade = b.visibilidade;
    if (Array.isArray(b.motivosNaoRealizada)) p.motivosNaoRealizada = [...new Set(b.motivosNaoRealizada.map(x => String(x).trim()).filter(Boolean))].slice(0, 30);
    if (Array.isArray(b.cargosFila)) p.cargosFila = ['Vendedor', ...R.CARGOS.filter(c => c !== 'Vendedor' && b.cargosFila.includes(c))];
    for (const k of ['supervisoresDepts', 'supervisoresExtras']) if (Array.isArray(b[k])) p[k] = b[k].map(Number).filter(Boolean);
    if (Array.isArray(b.verTudo)) p.verTudo = b.verTudo.map(Number).filter(Boolean);
    if (Array.isArray(b.admins)) p.admins = b.admins.map(Number).filter(Boolean);
    if (b.mapaManual && typeof b.mapaManual === 'object') p.mapaManual = b.mapaManual;
    store.log('config', `Configuração alterada por ${id.uid || 'desconhecido'}`);
    const c = store.setConfig(p); await svc.campos(true).catch(() => {}); return c;
  },
  'GET /api/campos': async (u, _, id) => { exigeConfig(id); exige(); return svc.campos(u.searchParams.get('refresh') === '1'); },
  'GET /api/duplicados': async (_, __, id) => { exigeConfig(id); exige(); const a = await D.analisar(bitrix); return { ...a, plano: D.planejar(a) }; },
  'POST /api/preparar': async (_, __, id) => { exigeConfig(id); exige(); if ((store.config.admins || []).length && !svc.isAdmin(id.uid)) throw Object.assign(new Error('Apenas administradores.'), { status: 403 }); const r = await P.preparar(bitrix, svc); store.log('config', `Preparar Bitrix: ${[...r.feito, ...r.erros].join('; ') || 'nada a fazer'}`); return r; },
  // Assina os eventos de empresa/itens do Bitrix para a fila nascer na hora (a conferência a cada 30 s continua como reserva).
  'POST /api/eventos/ativar': async (_, __, id) => {
    exigeConfig(id);
    if (!process.env.SERVER_ID || !process.env.VIBE_APP_KEY) throw nega('Servidor sem SERVER_ID/VIBE_APP_KEY.', 500);
    if (!id.bearer) throw nega('Abra o app pelo Bitrix24 (não pelo link direto) para ativar os eventos.', 400);
    const caminho = '/events' + (EVENT_TOKEN ? `?token=${EVENT_TOKEN}` : '');
    const out = [];
    for (const ev of ['ONCRMCOMPANYADD', 'ONCRMCOMPANYUPDATE', 'ONCRMDYNAMICITEMADD', 'ONCRMDYNAMICITEMUPDATE']) {
      const r = await request(`https://vibecode.bitrix24.com/v1/infra/servers/${process.env.SERVER_ID}/event-subscriptions`, { method: 'POST', headers: { 'X-Api-Key': process.env.VIBE_APP_KEY, Authorization: id.bearer, 'Content-Type': 'application/json' }, body: JSON.stringify({ event: ev, appPath: caminho }) });
      out.push({ evento: ev, ok: r.ok, erro: r.ok ? undefined : (r.json?.error?.message || `HTTP ${r.status}`) });
    }
    store.log('config', `Eventos do Bitrix: ${out.map(o => `${o.evento}=${o.ok ? 'ok' : o.erro}`).join('; ')}`);
    return { eventos: out };
  },
  'POST /api/sincronizar': async (_, b, id) => { exigeConfig(id); exige(); return b.empresa ? svc.sincronizarEmpresa(+b.empresa, { forcar: !!b.forcar }) : svc.sincronizarTodas(); },
  'POST /api/job': async (_, b, id) => { exigeConfig(id); exige(); return svc.jobDiario({ forcar: !!b.forcar }); },
  'POST /api/varrer': async (_, __, id) => { exigeConfig(id); exige(); return svc.varrer(); },
  'POST /api/visitas/corrigir': async (_, b, id) => { exige(); return svc.corrigirVisita(+b.id, { uid: id.uid, dataHora: b.dataHora, motivo: b.motivo }); },
};
// Eventos do Bitrix24 (ONCRMCOMPANYADD/UPDATE, ONCRMDYNAMICITEMUPDATE...): disparam uma varredura imediata.
let agendada = null;
const acorda = () => { if (agendada) return; agendada = setTimeout(() => { agendada = null; svc.varrer().catch(e => store.log('erro', `varredura: ${e.message}`)); }, 1500); };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
// Transcrição de voz: o navegador manda o áudio gravado (base64); a Vibe transcreve (cobrança por duração do áudio).
const MIN_AUDIO = 800, MAX_AUDIO = 14e6;
async function transcrever(audio, mime) {
  if (!process.env.VIBE_APP_KEY) throw Object.assign(new Error('Servidor sem VIBE_APP_KEY.'), { status: 500 });
  const buf = Buffer.from(String(audio || ''), 'base64');
  if (buf.length < MIN_AUDIO) throw Object.assign(new Error('Áudio muito curto. Segure um pouco mais e fale perto do microfone.'), { status: 400 });
  if (buf.length > MAX_AUDIO) throw Object.assign(new Error('Áudio longo demais. Grave em partes de até 5 minutos.'), { status: 413 });
  const tipo = String(mime || 'audio/webm').split(';')[0].replace(/[^a-z0-9/+.-]/gi, '') || 'audio/webm';
  const ext = /mp4|m4a|aac/.test(tipo) ? 'm4a' : /ogg/.test(tipo) ? 'ogg' : /wav/.test(tipo) ? 'wav' : 'webm';
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: tipo }), `voz.${ext}`);
  fd.append('model', 'bitrix/bitrixgpt-6.0-transcribe');
  fd.append('language', 'pt');
  fd.append('response_format', 'json');
  const r = await fetch('https://vibecode.bitrix24.com/v1/ai/audio/transcriptions', { method: 'POST', headers: { 'X-Api-Key': process.env.VIBE_APP_KEY }, body: fd, signal: AbortSignal.timeout(90000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { store.log('erro', `Transcrição: ${r.status} ${JSON.stringify(j).slice(0, 200)}`); throw Object.assign(new Error(r.status === 402 ? 'Conta sem saldo para transcrição de voz.' : 'Não consegui transcrever agora. Tente de novo ou digite.'), { status: 502 }); }
  return { texto: String(j.text || '').trim() };
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const t0 = Date.now();
  res.on('finish', () => { const ms = Date.now() - t0; if (ms > 1500 && u.pathname.startsWith('/api/')) store.log('lento', `${req.method} ${u.pathname} levou ${(ms / 1000).toFixed(1)}s`); });
  try {
    if (u.pathname === '/events' && req.method === 'POST') {
      if (EVENT_TOKEN && u.searchParams.get('token') !== EVENT_TOKEN) return send(res, 403, { error: 'token inválido' });
      await readBody(req).catch(() => ({})); acorda(); return send(res, 200, { ok: true });
    }
    if (u.pathname === '/api/transcrever' && req.method === 'POST') {
      const id = await quem(req, u);
      if (!id.uid) throw nega('Entre pelo Bitrix24 para usar a transcrição de voz.');
      const b = await readBody(req, 18e6);
      return send(res, 200, await transcrever(b.audio, b.mime));
    }
    const key = `${req.method} ${u.pathname}`;
    if (routes[key]) {
      const id = await quem(req, u);
      const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {};
      return send(res, 200, await routes[key](u, body, id));
    }
    const mf = u.pathname.match(/^\/api\/cards\/(\d+)\/form$/);
    if (mf && req.method === 'GET') { exige(); const idf = await quem(req, u); if (!(await svc.podeVerCard(idf.bearer, +mf[1]))) throw nega('Você não tem permissão no Bitrix24 para ver este registro.'); return send(res, 200, await svc.camposVisita(+mf[1], { uid: idf.verificado ? idf.uid : null })); }
    const me = u.pathname.match(/^\/api\/cards\/(\d+)\/registros\/(\d+)\/(form|editar)$/);
    if (me) {
      exige(); const ide = await quem(req, u);
      if (!ide.verificado) throw nega('Abra o app pelo Bitrix24 para editar o registro.');
      if (me[3] === 'form' && req.method === 'GET') return send(res, 200, await svc.formEdicao(+me[1], +me[2], { uid: ide.uid, bearer: ide.bearer }));
      if (me[3] === 'editar' && req.method === 'POST') { const b = await readBody(req, 1e6); return send(res, 200, await svc.editarRegistro(+me[1], +me[2], { uid: ide.uid, bearer: ide.bearer, campos: b.campos, contatoId: b.contatoId, contatoIds: b.contatoIds, supervisorId: b.supervisorId })); }
    }
    const mr = u.pathname.match(/^\/api\/cards\/(\d+)\/registro$/);
    if (mr && req.method === 'GET') { exige(); const idr = await quem(req, u); return send(res, 200, await svc.registroVisita(+mr[1], { bearer: idr.bearer, uid: idr.verificado ? idr.uid : null })); }
    let m = u.pathname.match(/^\/api\/cards\/(\d+)\/(registrar|reprogramar|participantes|excluir|restaurar|proxima|nao-realizada|motivo)$/);
    if (m && req.method === 'POST') {
      exige();
      const id = await quem(req, u), b = await readBody(req, m[2] === 'registrar' ? 36e6 : 1e6);
      if (!(await svc.podeVerCard(id.bearer, +m[1]))) throw nega('Você não tem permissão no Bitrix24 para este registro.');
      const uid = id.verificado ? id.uid : +(b.uid || id.uid) || null;
      if (m[2] === 'excluir') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24 para excluir visitas.'); return send(res, 200, await svc.excluirCard(+m[1], { uid: id.uid, motivo: b.motivo, bearer: id.bearer, gerarProxima: b.gerarProxima !== false })); }
      if (m[2] === 'nao-realizada' || m[2] === 'motivo') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24.'); const f = m[2] === 'motivo' ? svc.informarMotivo : svc.marcarNaoRealizada; return send(res, 200, await f(+m[1], { uid: id.uid, motivo: b.motivo, detalhe: b.detalhe, bearer: id.bearer })); }
      if (m[2] === 'proxima') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24.'); return send(res, 200, await svc.gerarProximaDeExcluida(+m[1], { uid: id.uid })); }
      if (m[2] === 'restaurar') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24.'); return send(res, 200, await svc.restaurarCard(+m[1], { uid: id.uid })); }
      if (m[2] === 'participantes') return send(res, 200, await svc.definirParticipantes(+m[1], { ids: b.ids, uid, bearer: id.bearer }));
      return send(res, 200, m[2] === 'registrar' ? await svc.registrarVisita(+m[1], { ...b, uid }) : await svc.reprogramar(+m[1], { ...b, uid }));
    }
    if (req.method === 'GET') {
      const root = path.join(__dirname, 'public');
      const f = path.join(root, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
      if (f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); return fs.createReadStream(f).pipe(res); }
    }
    send(res, 404, { error: 'não encontrado' });
  } catch (e) {
    store.log('erro', `${req.method} ${u.pathname}: ${e.message}`);
    send(res, e.status && e.status < 500 ? e.status : 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`Registro de Visitas DLC em :${PORT} · Bitrix ${bitrix.enabled ? 'configurado' : 'SEM WEBHOOK (defina BITRIX_WEBHOOK)'}`);
  if (bitrix.enabled) setTimeout(() => svc.aquecer().catch(() => {}), 1000);
  if (bitrix.enabled) setInterval(() => svc.aquecer().catch(() => {}), 90e3).unref();   // mantém os caches quentes: ninguém espera o Bitrix ao abrir a tela   // servidor recém-iniciado: já deixa a fila em memória
  const tick = () => bitrix.enabled && svc.varrer().then(r => r && !r.pulado && !r.pausado && console.log('varredura', JSON.stringify(r))).catch(e => { store.log('erro', `varredura: ${e.message}`); console.error('varredura:', e.message); });
  if (process.env.ATIVAR === '1' && !store.config.ativo) { store.setConfig({ ativo: true }); store.log('config', 'App ativado'); console.log('app ativado'); }
  if (bitrix.enabled && process.env.SYNC_EMPRESA) setTimeout(() => svc.sincronizarEmpresa(+process.env.SYNC_EMPRESA, { forcar: true }).then(r => console.log('sync-empresa', JSON.stringify(r))).catch(e => console.error('sync-empresa:', e.message)), 6000);
  if (bitrix.enabled && process.env.DIAG_DEPTS) setTimeout(async () => {
    try {
      const deps = (await bitrix.call('department.get', {})).result || [];
      const us = (await bitrix.call('user.get', { filter: { ACTIVE: true } })).result || [];
      const nome = Object.fromEntries(us.map(u => [u.ID, `${u.NAME || ''} ${u.LAST_NAME || ''}`.trim()]));
      console.log('depts', JSON.stringify(deps.map(d => `${d.ID}|${d.NAME}|pai=${d.PARENT || '-'}|chefe=${d.UF_HEAD && d.UF_HEAD !== '0' ? d.UF_HEAD + ':' + (nome[d.UF_HEAD] || '?') : '-'}`)));
      const emp = (await bitrix.call('crm.company.get', { id: +process.env.DIAG_DEPTS })).result || {};
      const ids = Object.entries(emp).filter(([k, x]) => k.startsWith('UF_CRM') && /^\d+$/.test(String(Array.isArray(x) ? x[0] : x)) && nome[String(Array.isArray(x) ? x[0] : x)]).map(([k, x]) => `${k}=${Array.isArray(x) ? x[0] : x}:${nome[String(Array.isArray(x) ? x[0] : x)]}`);
      console.log('depts-empresa', JSON.stringify(ids));
      const vend = us.filter(u => ids.some(i => i.includes(`=${u.ID}:`)));
      console.log('depts-usuarios', JSON.stringify(vend.map(u => `${u.ID}:${u.NAME} ${u.LAST_NAME}|dept=${JSON.stringify(u.UF_DEPARTMENT)}|cargo=${u.WORK_POSITION || '-'}`)));
    } catch (e) { console.error('depts:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_TIPO) setTimeout(async () => {
    try {
      const f = (await bitrix.call('crm.company.fields')).result || {};
      const ach = Object.entries(f).filter(([k, x]) => { const lbl = JSON.stringify([x.formLabel, x.listLabel, x.title]).toLowerCase(); const its = JSON.stringify(x.items || []).toLowerCase(); return /industri|marit|mar[ií]tim|tipo|ramo|setor|segmento/.test(lbl) || /industri|marit/.test(its); })
        .map(([k, x]) => `${k}|${x.type}|${x.formLabel || x.title}|itens=${(x.items || []).slice(0, 12).map(i => i.VALUE || i.NAME || i.value).join('/')}`);
      console.log('tipo-campos', JSON.stringify(ach));
      for (const e of ['COMPANY_TYPE', 'INDUSTRY']) { const st = (await bitrix.call('crm.status.list', { filter: { ENTITY_ID: e } })).result || []; console.log('tipo-status-' + e, JSON.stringify(st.map(x => x.NAME))); }
    } catch (e) { console.error('tipo:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.SPA_DUPLICADOS) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const prot = Object.values(map.visita);
      const modo = process.env.SPA_DUPLICADOS;
      if (modo === 'apagar') console.log('spa-apagar', JSON.stringify(await D.apagarSpa(bitrix, 1032, DATA_DIR, prot)));
      else { const a = await D.analisarSpa(bitrix, 1032, prot); console.log('spa-analise', JSON.stringify({ itens: a.itens, grupos: a.grupos.map(g => `${g.titulo}: padrão ${g.padrao}(${g.usoPadrao}) outros ${g.usoOutros.map(([k, n]) => k + '(' + n + ')').join(',')}`) })); }
    } catch (e) { console.error('spa-duplicados:', e.message); }
  }, 3000);
  if (bitrix.enabled && process.env.DIAG_OPORT) setTimeout(async () => {
    try {
      const f = (await bitrix.call('crm.company.fields')).result || {};
      const ach = Object.entries(f).filter(([k, x]) => /oportun|mapeament|potencial|futur|atende|segmentos?\b/i.test(JSON.stringify([x.formLabel, x.listLabel, x.title]))).map(([k, x]) => `${k}|${x.type}|${x.formLabel || x.title}|mult=${x.isMultiple}|itens=${(x.items || []).map(i => i.VALUE).join('/')}`);
      console.log('oport-empresa', JSON.stringify(ach));
      const g = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
      console.log('oport-visita', JSON.stringify(Object.entries(g).filter(([k, x]) => /mapeament/i.test(x.title || '')).map(([k, x]) => `${k}|${x.type}|mult=${x.isMultiple}|itens=${(x.items || []).map(i => i.ID + ':' + i.VALUE).join('/')}`)));
    } catch (e) { console.error('oport:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.SYNC_RECENTES) setTimeout(() => svc.sincronizarTodas({ desde: new Date(Date.now() - (+process.env.SYNC_RECENTES) * 3600e3).toISOString() }).then(r => console.log('sync-recentes', JSON.stringify(r.map(e => ({ empresa: e.empresa, criados: (e.criados || []).length, atualizados: (e.atualizados || []).length, pendencias: e.pendencias, erro: e.erro }))))).catch(e => console.error('sync-recentes:', e.message)), 7000);
  if (bitrix.enabled && process.env.LIMPAR_ABERTAS_ATE) setTimeout(() => svc.limparAbertas({ ate: process.env.LIMPAR_ABERTAS_ATE, aplicar: process.env.LIMPAR_APLICAR === '1', gerarProxima: process.env.LIMPAR_SEM_PROXIMA !== '1' }).then(r => console.log('limpar-abertas', JSON.stringify(r))).catch(e => console.error('limpar-abertas:', e.message)), 4000);
  if (bitrix.enabled && process.env.NOVO_CICLO) setTimeout(() => svc.novoCiclo().then(r => console.log('novo-ciclo fim', r.fase)).catch(e => console.error('novo-ciclo:', e.message)), 4000);
  if (bitrix.enabled && process.env.DIAG_CAMPOS36) setTimeout(async () => { try { const f = (await bitrix.call('crm.item.fields', { entityTypeId: 1036 })).result?.fields || {}; console.log('diag36', JSON.stringify(Object.entries(f).filter(([k, d]) => /observ|assigned|created|accomp|users|resp/i.test(k + JSON.stringify(d.title || '')) ).map(([k, d]) => [k, d.type, d.isMultiple, d.title]))); } catch (e) { console.error('diag36:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.AJUSTAR_DATAS) setTimeout(async () => { try { const r = await svc.ajustarDatasIniciais({ aplicar: process.env.AJUSTAR_DATAS === 'aplicar' }); const j = JSON.stringify(r); for (let i = 0; i < j.length; i += 1500) console.log('ajuste-datas', j.slice(i, i + 1500)); } catch (e) { console.error('ajuste-datas:', e.message); } }, 4000);
  if (bitrix.enabled && process.env.DIAG_CLASSES) setTimeout(async () => { try {
    const { map, meta } = await svc.campos(true); const out = { fila: [map.fila.classe, (meta[map.fila.classe] || {}).itens], empresa: {} };
    for (const seg of Object.keys(map.empresa)) { const k = map.empresa[seg].classe; out.empresa[seg] = [k, (meta[k] || {}).itens, ((map.alt || {})[seg] || {}).classe]; }
    const j = JSON.stringify(out); for (let i = 0; i < j.length; i += 1500) console.log('diag-classes', j.slice(i, i + 1500));
  } catch (e) { console.error('diag-classes:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CONTATO) setTimeout(async () => { try {
    const f = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
    console.log('diag-contato campos', JSON.stringify(Object.entries(f).filter(([k, d]) => /contact|client|compan/i.test(k + (d.title || ''))).map(([k, d]) => [k, d.type, d.isMultiple])));
    const c = (await bitrix.call('crm.contact.list', { filter: { COMPANY_ID: +process.env.DIAG_CONTATO }, select: ['ID', 'NAME', 'LAST_NAME', 'POST', 'PHONE', 'EMAIL'] })).result || [];
    console.log('diag-contato lista', JSON.stringify(c.slice(0, 6)));
    const it = (await bitrix.call('crm.item.list', { entityTypeId: 1032, select: ['id', 'companyId', 'contactId', 'contactIds'], order: { id: 'desc' } })).result?.items || [];
    console.log('diag-contato visitas', JSON.stringify(it.slice(0, 3)));
  } catch (e) { console.error('diag-contato:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.CAMPO_LINHAS) setTimeout(async () => {          // "id:linhas,id:linhas": deixa o campo de texto do SPA 1032 com várias linhas no Bitrix
    for (const par of process.env.CAMPO_LINHAS.split(',')) {
      try {
        const [id, linhas] = par.split(':').map(Number);
        const lista = (await bitrix.call('userfieldconfig.list', { moduleId: 'crm', filter: { entityId: 'CRM_9' } })).result?.fields || [];
        const f = lista.find(x => +x.id === id);
        if (!f || f.userTypeId !== 'string') { console.log('campo-linhas', id, 'não é um campo de texto'); continue; }
        await bitrix.call('userfieldconfig.update', { moduleId: 'crm', id, field: { settings: { ...(f.settings || {}), ROWS: linhas } } });
        console.log('campo-linhas', id, 'ROWS', f.settings?.ROWS, '->', linhas);
      } catch (e) { console.error('campo-linhas:', e.message); }
    }
  }, 2500);
  if (bitrix.enabled && process.env.DIAG_POPULA) setTimeout(async () => { try {
    const lista = (await bitrix.call('userfieldconfig.list', { moduleId: 'crm', filter: { entityId: 'CRM_9' } })).result?.fields || [];
    console.log('diag-popula total', lista.length, JSON.stringify(lista.slice(0, 3).map(f => f.fieldName))); const alvo = lista.filter(f => /1777735855|1777735863/.test(String(f.fieldName)));
    console.log('diag-popula', JSON.stringify(alvo.map(f => ({ id: f.id, fieldName: f.fieldName, userTypeId: f.userTypeId, multiple: f.multiple, settings: f.settings, label: f.editFormLabel }))));
    const def = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
    console.log('diag-popula item', JSON.stringify(Object.entries(def).filter(([k, d]) => /popula|regime/i.test(d.title || '')).map(([k, d]) => [k, d.type, d.title])));
  } catch (e) { console.error('diag-popula:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CARDS) setTimeout(async () => { try {
    const { map } = await svc.campos();
    for (const id of process.env.DIAG_CARDS.split(',').map(Number)) { const it = (await bitrix.call('crm.item.get', { entityTypeId: 1036, id })).result?.item || {}; const d = await svc.dadosCard(it); console.log('diag-card', id, JSON.stringify({ stage: it.stageId, data: d.data, classe: d.classe, campoData: it[map.fila.data], closedate: it.closedate, criado: it.createdTime, atualizado: it.updatedTime })); }
    const h = store_historico_para(process.env.DIAG_CARDS); console.log('diag-card historico', JSON.stringify(h));
  } catch (e) { console.error('diag-card:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.GERAR_PROXIMA_EXCLUIDAS) setTimeout(async () => {      // uma vez: libera e gera a próxima das visitas já excluídas
    try {
      const uid = [...(store.config.acessoExcluir || []), ...(store.config.admins || [])][0];
      for (const x of await svc.listarExcluidos()) { const r = await svc.gerarProximaDeExcluida(x.card, { uid }); console.log('proxima-excluida', x.card, x.empresa, x.segmento, JSON.stringify(r.proxima)); }
    } catch (e) { console.error('proxima-excluida:', e.message); }
  }, 5000);
  if (bitrix.enabled && process.env.DIAG_E) setTimeout(async () => { try {
    const { map, meta } = await svc.campos(true); const out = [];
    for (const seg of Object.keys(map.empresa)) {
      const keys = [map.empresa[seg].classe, ...(((map.alt || {})[seg] || {}).classe || [])].filter(Boolean);
      for (const k of keys) { const it = ((meta[k] || {}).itens || []).find(i => /estrat/i.test(i.value)); if (!it) continue;
        const r = (await bitrix.call('crm.company.list', { filter: { [k]: it.id }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || [];
        for (const c of r) { const cards = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: +c.ID }, select: ['id', 'title', 'stageId', 'createdTime', 'updatedTime', map.fila.data, map.fila.classe].filter(Boolean) })).result?.items || []; out.push({ seg, campo: k, empresa: c.ID, titulo: c.TITLE, mod: c.DATE_MODIFY, cards: cards.filter(x => String(x.title).includes(seg)).map(x => [x.id, x.stageId, x[map.fila.data] || '', x[map.fila.classe] || '', x.createdTime]) }); }
      }
    }
    const j = JSON.stringify(out); for (let i = 0; i < j.length; i += 1500) console.log('diag-e', j.slice(i, i + 1500)); if (!out.length) console.log('diag-e vazio');
  } catch (e) { console.error('diag-e:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_SUP) setTimeout(async () => { try { const l = await svc.supervisoresDoBitrix(); console.log('diag-sup', l.length, JSON.stringify(l.slice(0, 40).map(x => [x.id, x.nome, x.departamentos.join('/')]))); } catch (e) { console.error('diag-sup:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_ENC) setTimeout(async () => { try {
    const { map } = await svc.campos(true);
    const cards = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { stageId: map.etapas.concluidas }, select: ['*', 'uf*'] })).result?.items || [];
    const regs = (await bitrix.call('crm.item.list', { entityTypeId: 1032, select: ['id', 'companyId', 'assignedById', 'createdBy', map.visita.filaId, map.visita.supervisor].filter(Boolean) })).result?.items || [];
    const porCard = new Map(regs.map(r => [String(r[map.visita.filaId]), r]));
    const out = [];
    for (const it of cards) { const c = await svc.dadosCard(it); const r = porCard.get(String(it.id)); out.push([it.id, c.empresa, c.segmento, c.data, it.updatedTime, r ? { visita: r.id, por: r.assignedById, sup: map.visita.supervisor ? r[map.visita.supervisor] : null } : 'SEM REGISTRO']); }
    const j = JSON.stringify({ encerrados: out.length, semRegistro: out.filter(x => x[5] === 'SEM REGISTRO').length, lista: out.slice(0, 30), podeEditarCfg: { admins: store.config.admins } }); for (let i = 0; i < j.length; i += 1500) console.log('diag-enc', j.slice(i, i + 1500));
  } catch (e) { console.error('diag-enc:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_SUPREG) setTimeout(async () => { try {
    const { map } = await svc.campos(true);
    const f = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
    console.log('diag-supreg mapa', JSON.stringify({ supervisor: map.visita.supervisor, filaId: map.visita.filaId, candidatos: Object.entries(f).filter(([k, d]) => /supervisor/i.test(d.title || '')).map(([k, d]) => [k, d.type, d.title]) }));
    const it = (await bitrix.call('crm.item.list', { entityTypeId: 1032, order: { id: 'desc' }, select: ['*', 'uf*'] })).result?.items || [];
    console.log('diag-supreg itens', JSON.stringify(it.slice(0, 8).map(x => ({ id: x.id, cr: x.createdTime, sup: map.visita.supervisor ? x[map.visita.supervisor] : '(sem mapa)', todos: Object.entries(x).filter(([k, v]) => /^ufCrm9_/.test(k) && /supervisor|1\d{12}/.test(k) && v && v !== 0).length }))));
  } catch (e) { console.error('diag-supreg:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_DASH) setTimeout(async () => { try {
    const d = await svc.dashboardDados({ uid: +process.env.DIAG_DASH, espera: 300000 });
    console.log('diag-dash', JSON.stringify({ visitas: (d.visitas || []).length, comSup: (d.visitas || []).filter(v => v.supervisor).length, amostra: (d.visitas || []).slice(0, 3).map(v => [v.id, v.dia, v.supervisor, v.supervisorNome, v.resp]), carregando: d.carregando || false, visao: d.visao }));
  } catch (e) { console.error('diag-dash:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_FORM) setTimeout(async () => { try {
    for (const et of [1032, 1036]) { const f = (await bitrix.call('crm.item.fields', { entityTypeId: et })).result?.fields || {}; console.log('diag-form', et, JSON.stringify(Object.entries(f).filter(([k]) => k.startsWith('ufCrm')).map(([k, d]) => [String(d.title || d.formLabel || k).trim(), d.type, d.isRequired ? 'obrig' : '', d.isMultiple ? 'multi' : '', (d.items || []).length ? (d.items || []).length + ' opções' : '']))); }
  } catch (e) { console.error('diag-form:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_DATAS) setTimeout(async () => { try {
    const abertos = await svc.cardsAbertos(); const por = {}, ex = [];
    const ids = [...new Set(abertos.map(it => +it.companyId).filter(Boolean))]; const emps = new Map(); let i = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (i < ids.length) { const id = ids[i++]; emps.set(id, await svc.lerEmpresa(id).catch(() => null)); } }));
    for (const it of abertos) { const t = String(it.title).split(' | '); const e = emps.get(+it.companyId), sg = e?.segs?.[t[1]] || {}; const d = (await svc.dadosCard(it)).data || '', k = `${sg.ultima ? 'COM' : 'SEM'}-ultima classe=${sg.classe || '?'} data=${d}`; por[k] = (por[k] || 0) + 1; if (sg.classe === 'E') ex.push([it.id, it.title, d, it.stageId, sg.classe, sg.ultima || null, sg.proxima || null]); }
    const j = JSON.stringify({ total: abertos.length, distribuicao: Object.entries(por).sort(), aggrekoMacae: ex }); for (let k = 0; k < j.length; k += 1500) console.log('diag-datas', j.slice(k, k + 1500));
  } catch (e) { console.error('diag-datas:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_CICLO) setTimeout(async () => { try { const r = await svc.previaNovoCiclo(); const j = JSON.stringify(r); for (let i = 0; i < j.length; i += 1500) console.log('previa-ciclo', j.slice(i, i + 1500)); } catch (e) { console.error('previa-ciclo:', e.message); } }, 3000);
  if (bitrix.enabled && process.env.DIAG_EMPRESA) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const nome = process.env.DIAG_EMPRESA;
      const emp = (await bitrix.call('crm.company.list', { filter: /^\d+$/.test(nome) ? { ID: nome } : { '%TITLE': nome }, select: ['ID', 'TITLE'] })).result || [];
      console.log('diag-empresas', JSON.stringify(emp));
      console.log('diag-etapas', JSON.stringify(((await bitrix.call('crm.status.list', { filter: { ENTITY_ID: `DYNAMIC_1036_STAGE_${map.categoriaFila}` } })).result || []).map(s => `${s.STATUS_ID}=${s.NAME}/${s.SEMANTICS || '-'}`)));
      for (const e of emp.slice(0, 3)) {
        const c = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: +e.ID }, select: ['*', 'uf*'] })).result?.items || [];
        console.log('diag-cards', e.ID, JSON.stringify(c.map(i => ({ id: i.id, t: i.title, st: i.stageId, d: i.closedate || i[map.fila.data], cr: i.createdTime, up: i.updatedTime }))));
        const v2 = (await bitrix.call('crm.item.list', { entityTypeId: 1032, filter: { companyId: +e.ID }, select: ['*', 'uf*'] })).result?.items || [];
        console.log('diag-visitas', e.ID, JSON.stringify(v2.map(i => ({ id: i.id, fila: i[map.visita.filaId], seg: i[map.visita.segmento], cr: i.createdTime, by: i.createdBy, resp: i.assignedById }))), 'campoFila=', map.visita.filaId);
      }
    } catch (e) { console.error('diag-empresa:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_CAMPO) setTimeout(async () => {
    try {
      const g = (await bitrix.call('crm.item.fields', { entityTypeId: 1032 })).result?.fields || {};
      const k = process.env.DIAG_CAMPO;
      console.log('diag-campo', k, JSON.stringify(g[k] || Object.entries(g).filter(([x, d]) => /anexo/i.test(JSON.stringify(d))).map(([x, d]) => [x, d])));
    } catch (e) { console.error('diag-campo:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_EMP_RAW) setTimeout(async () => {
    try {
      const id = +process.env.DIAG_EMP_RAW, { map, meta } = await svc.campos(true);
      const r = (await bitrix.call('crm.company.get', { id })).result || {};
      const out = {};
      for (const seg of Object.keys(map.empresa)) {
        out[seg] = {};
        for (const [campo, k] of Object.entries(map.empresa[seg])) for (const key of [k, ...(((map.alt || {})[seg] || {})[campo] || [])]) out[seg][`${campo}:${key}`] = r[key] === undefined ? '(sem)' : JSON.stringify(r[key]) + (meta[key]?.itens?.length ? ' => ' + JSON.stringify(meta[key].itens.map(i => i.id + '=' + i.value)) : '');
      }
      console.log('raw-empresa', id, JSON.stringify(out));
      console.log('raw-lida', JSON.stringify(await svc.sincronizarEmpresa(id)));
      const c = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: id }, select: ['id', 'title', 'stageId', 'closedate'] })).result?.items || [];
      console.log('raw-cards', JSON.stringify(c.map(i => [i.id, i.title, i.stageId, i.closedate])));
    } catch (e) { console.error('raw-empresa:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_VEND) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const [nome, ...resto] = process.env.DIAG_VEND.split(' ');
      const us = (await bitrix.call('user.get', { filter: { NAME: nome, LAST_NAME: resto.join(' ') } })).result || [];
      console.log('vend-usuarios', JSON.stringify(us.map(u => [u.ID, u.NAME, u.LAST_NAME])));
      for (const u of us.slice(0, 2)) {
        const achadas = new Set();
        for (const seg of Object.keys(map.empresa)) {
          const k = map.empresa[seg].vendedor, alt = ((map.alt || {})[seg] || {}).vendedor || [];
          for (const key of [k, ...alt]) { const r = (await bitrix.call('crm.company.list', { filter: { [key]: u.ID }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || []; r.forEach(c => achadas.add(`${c.ID}|${c.TITLE}|${c.DATE_MODIFY}`)); }
        }
        console.log('vend-empresas', u.ID, JSON.stringify([...achadas].slice(0, 40)));
      }
    } catch (e) { console.error('vend:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_PROX) setTimeout(async () => {
    try {
      const { map } = await svc.campos(true);
      const [mot, pec] = process.env.DIAG_PROX.split(',');
      const a = (await bitrix.call('crm.company.list', { filter: { [map.empresa['Motores'].proxima]: mot }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || [];
      const b = (await bitrix.call('crm.company.list', { filter: { [map.empresa['Peças'].proxima]: pec }, select: ['ID', 'TITLE', 'DATE_MODIFY'] })).result || [];
      const ids = a.map(x => x.ID).filter(x => b.some(y => y.ID === x));
      console.log('prox-empresas', JSON.stringify({ motores: a.map(x => x.ID + ':' + x.TITLE), pecas: b.map(x => x.ID + ':' + x.TITLE), ambas: ids }));
      for (const id of ids.slice(0, 3)) {
        const c = (await bitrix.call('crm.item.list', { entityTypeId: 1036, filter: { companyId: +id }, select: ['id', 'title', 'stageId', 'createdTime'] })).result?.items || [];
        console.log('prox-cards', id, JSON.stringify(c.map(i => [i.id, i.title.split(' | ').slice(1).join('|'), i.stageId, i.createdTime])));
        console.log('prox-sync', id, JSON.stringify(await svc.sincronizarEmpresa(+id)));
      }
    } catch (e) { console.error('prox:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.DIAG_FILTRO) setTimeout(async () => {
    try {
      const k = process.env.DIAG_FILTRO;
      for (const [nome, filtro] of [['!vazio', { ['!' + k]: '' }], ['>0', { ['>' + k]: 0 }], ['!=false', { ['!=' + k]: false }], ['!null', { ['!' + k]: false }]]) {
        try { const r = await bitrix.call('crm.company.list', { filter: filtro, select: ['ID'] }); console.log('filtro', nome, 'total=', r.total, 'pagina=', (r.result || []).length); }
        catch (e) { console.log('filtro', nome, 'ERRO', e.message); }
      }
    } catch (e) { console.error('filtro:', e.message); }
  }, 2000);
  if (bitrix.enabled && process.env.PREPARAR) setTimeout(() => P.preparar(bitrix, svc).then(r => { console.log('preparar', JSON.stringify(r)); store.log('config', `Preparar Bitrix: ${[...r.feito, ...r.erros].join('; ') || 'nada a fazer'}`); }).catch(e => console.error('preparar:', e.message)), 2000);
  if (bitrix.enabled && process.env.APAGAR_CAMPOS) setTimeout(() => D.apagar(bitrix, process.env.APAGAR_CAMPOS.split(',').map(Number).filter(Boolean), DATA_DIR).then(r => { console.log('campos-apagados', JSON.stringify(r)); store.log('config', `Campos duplicados apagados: ${(r.feitos || []).join('; ')}`); }).catch(e => console.error('campos-apagados:', e.message)), 3000);
  if (bitrix.enabled && process.env.ANALISE_DUPLICADOS) setTimeout(() => D.analisar(bitrix).then(a => { const p = D.planejar(a); console.log('duplicados', JSON.stringify({ empresas: a.empresas, apagar: p.apagar.map(c => `${c.id}:${c.campo}:${c.rotulo}`), manter: p.manter.map(c => `${c.id}:${c.campo}:${c.rotulo}:${c.comValor}`), conflitos: p.conflitos.map(g => g.campos.map(c => `${c.campo}=${c.comValor}`)) })); }).catch(e => console.error('duplicados:', e.message)), 3000);
  if (bitrix.enabled) setTimeout(() => svc.campos(true).then(d => console.log('campos', JSON.stringify({ faltando: d.faltando, ambiguos: d.ambiguos, fila: d.map.fila, visita: d.map.visita, etapas: d.map.etapas, cat: d.map.categoriaFila, tipo: d.map.tipoEmpresa, motores: d.map.empresa.Motores }))).catch(e => console.error('campos:', e.message)), 1000);
  setTimeout(tick, 5000);
  setInterval(tick, Math.max(30, store.config.sweepSegundos) * 1000);
});
