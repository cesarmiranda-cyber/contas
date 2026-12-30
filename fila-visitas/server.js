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
const { createCnpj } = require('./lib/cnpj');
const P = require('./lib/preparar');

const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const store = createStore(DATA_DIR);
const diag = require('./lib/diaglog').createDiagLog(DATA_DIR);
let cnpjSvc = null;                              // criado depois do bitrix
if (!process.env.NODE_TEST_CONTEXT) process.on('exit', () => diag.flush());
const bitrix = createBitrix(process.env.BITRIX_WEBHOOK || '');
const acesso = createAcesso({ apiKey: process.env.VIBE_APP_KEY, log: m => store.log('aviso', m) });
const svc = createService({ bitrix, store, acesso });
const EVENT_TOKEN = process.env.EVENT_TOKEN || '';

const zlib = require('zlib');
const send = (res, code, obj) => {
  const corpo = Buffer.from(JSON.stringify(obj)), h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (res.req && res.req.__sess) h['X-App-Sessao'] = res.req.__sess;
  if (corpo.length > 1400 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) { const z = zlib.gzipSync(corpo, { level: 5 }); res.writeHead(code, { ...h, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': z.length }); return res.end(z); }
  res.writeHead(code, h); res.end(corpo);
};
const readBody = (req, limite = 1e6) => new Promise((ok, no) => {
  let b = '';
  req.on('data', c => { b += c; req.__bytesRecebidos = (req.__bytesRecebidos || 0) + c.length; if (b.length > limite) { no(Object.assign(new Error('Arquivo grande demais: o total dos anexos não pode passar de 25 MB.'), { status: 413 })); req.destroy(); } });
  req.on('end', () => {
    try { ok(b ? ((req.headers['content-type'] || '').includes('json') ? JSON.parse(b) : Object.fromEntries(new URLSearchParams(b))) : {}); } catch (e) { no(e); }
  });
});
const exige = () => { if (!bitrix.enabled) throw Object.assign(new Error('Defina BITRIX_WEBHOOK (webhook de entrada do Bitrix24).'), { status: 503 }); };

// Usuário logado: gateway da Vibe injeta X-Vibe-Authorization (precisa da chave do app em VIBE_APP_KEY); senão, o seletor da tela (?uid).
const nega = (m, s = 403) => Object.assign(new Error(m), { status: s });
// Sessão própria do app: depois que a Vibe confirma quem é a pessoa, o servidor entrega um token assinado (24 h). Ele vale mesmo se o token do Bitrix expirar no meio do uso.
const crypto = require('crypto');
const SEGREDO = (() => { const f = path.join(DATA_DIR, 'segredo-sessao'); try { const v = fs.readFileSync(f, 'utf8').trim(); if (v.length >= 32) return v; } catch {} const v = crypto.randomBytes(32).toString('hex'); try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(f, v, { mode: 0o600 }); } catch {} return v; })();
const VALE_SESSAO_APP = 24 * 3600e3;
const assina = p => crypto.createHmac('sha256', SEGREDO).update(p).digest('base64url');
const emiteSessao = uid => { const p = `${uid}.${Date.now() + VALE_SESSAO_APP}`; return `${p}.${assina(p)}`; };
const leSessao = t => { const m = /^(\d+)\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(t || '')); if (!m) return null; const p = `${m[1]}.${m[2]}`, a = Buffer.from(assina(p)), b = Buffer.from(m[3]); if (a.length !== b.length || !crypto.timingSafeEqual(a, b) || +m[2] < Date.now()) return null; return +m[1]; };
const GRACA_SESSAO = 12 * 3600e3;               // se a Vibe recusar um token que já foi conferido (expirou no meio do uso), vale a identidade conferida por até 12 h
const sessoes = new Map();
// A identidade conferida sobrevive a reinícios do servidor (só o hash do token vai ao disco).
const ARQ_SESSOES = path.join(DATA_DIR, 'sessoes.json'); let tSes = null;
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(ARQ_SESSOES, 'utf8')))) if (Date.now() - v.em < GRACA_SESSAO) sessoes.set(k, v); } catch {}
const guardaSessoes = () => { clearTimeout(tSes); tSes = setTimeout(() => { try { fs.writeFileSync(ARQ_SESSOES, JSON.stringify(Object.fromEntries(sessoes)), { mode: 0o600 }); } catch {} }, 2000); };                      // bearer -> { uid, em }: a identidade é conferida na Vibe no máximo a cada 5 min por sessão
async function quem(req, u) {
  const bearer = req.headers['x-vibe-authorization'];
  const doApp = leSessao(req.headers['x-app-sessao']);
  if (doApp) { req.__sess = emiteSessao(doApp); return { uid: doApp, verificado: true, bearer: bearer || null }; }   // já conferido pela Vibe nesta sessão
  if (bearer && process.env.VIBE_APP_KEY) {
    const chave = require('crypto').createHash('sha256').update(String(bearer)).digest('hex').slice(0, 32), c = sessoes.get(chave);
    if (c && Date.now() - c.em < 300e3) return { uid: c.uid, verificado: true, bearer };
    let r;
    try { r = await request('https://vibecode.bitrix24.com/v1/me', { headers: { 'X-Api-Key': process.env.VIBE_APP_KEY, Authorization: bearer }, timeout: 15000 }); }
    catch { r = null; }
    const id = r?.json?.data?.currentUser?.bitrixUserId;
    if (id) { req.__sess = emiteSessao(+id); sessoes.set(chave, { uid: +id, em: Date.now() }); guardaSessoes(); if (sessoes.size > 500) for (const [k, v] of sessoes) if (Date.now() - v.em > GRACA_SESSAO) sessoes.delete(k); return { uid: +id, verificado: true, bearer }; }
    if (c && Date.now() - c.em < GRACA_SESSAO) return { uid: c.uid, verificado: true, bearer };   // a Vibe oscilou ou o token expirou: vale a identidade já conferida
    store.log('erro', `Sessão: a Vibe respondeu ${r ? r.status : 'sem resposta'} ao conferir o token em ${u.pathname}`);
    diag.registra('servidor', 'sessao', `a Vibe respondeu ${r ? r.status : 'sem resposta'} ao conferir o token`, { rota: u.pathname, corpo: r && (r.json ? JSON.stringify(r.json) : String(r.text || '')).slice(0, 200), temSessaoApp: req.headers['x-app-sessao'] ? 1 : 0 });
    // Havia uma sessão, mas não deu para confirmar quem é: nunca aceita o ?uid= da URL (qualquer um se passaria por outro).
    throw nega(r && r.status >= 400 && r.status < 500 ? 'Sessão inválida. Abra o app pelo Bitrix24 novamente.' : 'Não consegui confirmar o seu usuário agora. Tente de novo em alguns segundos.', r && r.status >= 400 && r.status < 500 ? 401 : 503);
  }
  const uid = +(u.searchParams.get('uid') || 0);
  return { uid: uid || null, verificado: false };
}

// Acesso: quem configura / quem vê o dashboard. Com listas definidas, exige identidade verificada pelo Bitrix (gateway).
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
  'GET /api/pendencias': async (_, __, id) => { exigeDashboard(id); return { pendencias: svc.listarPendencias() }; },
  'GET /api/backups': async (_, __, id) => (exigeConfig(id), { backups: store.listaBackups() }),
  'POST /api/avisos/testar': async (_, __, id) => { exigeConfig(id); exige(); return svc.avisosDoDia({ forcar: true }); },
  'GET /api/diag': async (u, __, id) => (exigeConfig(id), { eventos: diag.ler({ n: Math.min(+u.searchParams.get('n') || 300, 1500), origem: u.searchParams.get('origem') || '', tipo: u.searchParams.get('tipo') || '', uid: u.searchParams.get('uid') || '', q: u.searchParams.get('q') || '' }) }),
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
    for (const k of ['tarefaAtiva', 'atualizarProxima', 'hierarquiaAuto', 'respeitarBitrix', 'removerSemClasse', 'feriadosMoveis', 'avisosAtivo']) if (typeof b[k] === 'boolean') p[k] = b[k];
    if (typeof b.linkApp === 'string') p.linkApp = /^https:\/\/[^\s]+$/.test(b.linkApp.trim()) ? b.linkApp.trim().slice(0, 300) : '';
    if (Array.isArray(b.feriadosExtras)) p.feriadosExtras = b.feriadosExtras.map(x => String(x).trim()).filter(x => /^(\d{4}-)?\d{2}-\d{2}$/.test(x)).slice(0, 200);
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
    const c = store.setConfig(p); R.setFeriados({ moveis: c.feriadosMoveis, extras: c.feriadosExtras }); await svc.campos(true).catch(() => {}); return c;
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
  const ext = /mp4|m4a|aac/.test(tipo) ? 'm4a' : /ogg/.test(tipo) ? 'ogg' : /wav/.test(tipo) ? 'wav' : /3gp/.test(tipo) ? '3gp' : /amr/.test(tipo) ? 'amr' : /mpeg|mp3/.test(tipo) ? 'mp3' : 'webm';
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
  if (u.pathname.startsWith('/api/') && u.pathname !== '/api/log-cliente') {
    const info = () => ({ rota: `${req.method} ${u.pathname}`, ms: Date.now() - t0, uid: req.__uid || u.searchParams.get('uid') || '', bytes: +req.headers['content-length'] || 0, ua: String(req.headers['user-agent'] || '').slice(0, 120), rec: req.__bytesRecebidos || 0 });
    res.on('finish', () => { const ms = Date.now() - t0, voz = u.pathname === '/api/transcrever'; if (res.statusCode >= 400 || ms > 1500 || voz) diag.registra('servidor', res.statusCode >= 400 ? 'erro' : voz ? 'voz' : 'lento', `${res.statusCode}${req.__erro ? ' ' + req.__erro : ''}`, { ...info(), status: res.statusCode }); });
    res.on('close', () => { if (!res.writableFinished) diag.registra('servidor', 'rede', 'conexão encerrada antes da resposta (cliente, celular ou gateway cortou)', { ...info() }); });
  }
  try {
    if (u.pathname === '/events' && req.method === 'POST') {
      if (EVENT_TOKEN && u.searchParams.get('token') !== EVENT_TOKEN) return send(res, 403, { error: 'token inválido' });
      await readBody(req).catch(() => ({})); acorda(); return send(res, 200, { ok: true });
    }
    if (u.pathname === '/api/log-cliente' && req.method === 'POST') {          // eventos que o navegador/celular relata (erros, passos da voz, falhas de rede)
      const b = await readBody(req, 20e3), ev = Array.isArray(b.eventos) ? b.eventos.slice(0, 20) : [];
      const id = await quem(req, u).catch(() => ({})), ua = String(req.headers['user-agent'] || '').slice(0, 120), agora = Date.now();
      if (agora - (global.__lcJanela || 0) > 60e3) { global.__lcJanela = agora; global.__lcN = 0; }
      if ((global.__lcN += ev.length) > 300) return send(res, 429, { error: 'muitos eventos' });
      for (const e of ev) diag.registra('cliente', String(e.tipo || 'js').replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'js', e.msg, { ...(e.dados && typeof e.dados === 'object' ? e.dados : {}), uid: id.uid || '', ua, ok: id.verificado ? 1 : 0 });
      return send(res, 200, { ok: true });
    }
    if (u.pathname === '/api/transcrever' && req.method === 'POST') {
      const id = await quem(req, u); req.__uid = id.uid;
      if (!id.uid) throw nega('Entre pelo Bitrix24 para usar a transcrição de voz.');
      const t1 = Date.now(); let b;
      try { b = await readBody(req, 18e6); } catch (e) { store.log('erro', `Voz: corpo inválido (${e.message}) após ${Date.now() - t1}ms, tamanho informado ${req.headers['content-length'] || '?'}`); throw e; }
      try { const r = await transcrever(b.audio, b.mime); store.log('info', `Voz: ${Math.round(String(b.audio || '').length * 0.75 / 1024)}KB ${b.mime || ''} → ${r.texto.length} letras em ${Date.now() - t1}ms`); return send(res, 200, r); }
      catch (e) { store.log('erro', `Voz: ${Math.round(String(b.audio || '').length * 0.75 / 1024)}KB falhou: ${e.message}`); throw e; }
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
      if (me[3] === 'editar' && req.method === 'POST') { const b = await readBody(req, 1e6); return send(res, 200, await svc.editarRegistro(+me[1], +me[2], { uid: ide.uid, bearer: ide.bearer, campos: b.campos, contatoId: b.contatoId, contatoIds: b.contatoIds, supervisorId: b.supervisorId, participantes: b.participantes })); }
    }
    const mr = u.pathname.match(/^\/api\/cards\/(\d+)\/registro$/);
    if (mr && req.method === 'GET') { exige(); const idr = await quem(req, u); return send(res, 200, await svc.registroVisita(+mr[1], { bearer: idr.bearer, uid: idr.verificado ? idr.uid : null })); }
    const mc = u.pathname.match(/^\/api\/cards\/(\d+)\/cnpj(\/salvar)?$/);       // consulta de CNPJ na Receita e atualização do cadastro da empresa
    if (mc && (mc[2] ? req.method === 'POST' : req.method === 'GET')) {
      exige(); const idc = await quem(req, u);
      if (!idc.verificado) throw nega('Abra o app pelo Bitrix24 para consultar o CNPJ.');
      if (!(await svc.podeVerCard(idc.bearer, +mc[1]))) throw nega('Você não tem permissão no Bitrix24 para este registro.');
      const empresaId = (store.card(+mc[1]) || {}).empresaId || (await svc.lerCard(+mc[1]) || {}).empresaId;
      if (!empresaId) throw nega('Este registro não tem empresa vinculada.');
      cnpjSvc ||= createCnpj({ bitrix, store });
      if (!mc[2]) return send(res, 200, await cnpjSvc.comparar(empresaId, u.searchParams.get('cnpj') || ''));
      const bc = await readBody(req, 20e3);
      return send(res, 200, await cnpjSvc.salvar(empresaId, bc.cnpj, bc.campos, idc.uid));
    }
    let m = u.pathname.match(/^\/api\/cards\/(\d+)\/(registrar|reprogramar|participantes|excluir|restaurar|proxima|nao-realizada|motivo|contatos)$/);
    if (m && req.method === 'POST') {
      exige();
      const id = await quem(req, u), b = await readBody(req, m[2] === 'registrar' ? 36e6 : 1e6);
      if (!(await svc.podeVerCard(id.bearer, +m[1]))) throw nega('Você não tem permissão no Bitrix24 para este registro.');
      const uid = id.verificado ? id.uid : +(b.uid || id.uid) || null;
      if (m[2] === 'excluir') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24 para excluir visitas.'); return send(res, 200, await svc.excluirCard(+m[1], { uid: id.uid, motivo: b.motivo, bearer: id.bearer, gerarProxima: b.gerarProxima !== false })); }
      if (m[2] === 'nao-realizada' || m[2] === 'motivo') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24.'); const f = m[2] === 'motivo' ? svc.informarMotivo : svc.marcarNaoRealizada; return send(res, 200, await f(+m[1], { uid: id.uid, motivo: b.motivo, detalhe: b.detalhe, bearer: id.bearer })); }
      if (m[2] === 'proxima') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24.'); return send(res, 200, await svc.gerarProximaDeExcluida(+m[1], { uid: id.uid })); }
      if (m[2] === 'restaurar') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24.'); return send(res, 200, await svc.restaurarCard(+m[1], { uid: id.uid })); }
      if (m[2] === 'contatos') { if (!id.verificado) throw nega('Abra o app pelo Bitrix24 para cadastrar contatos.'); return send(res, 200, await svc.criarContato(+m[1], { uid: id.uid, bearer: id.bearer, nome: b.nome, sobrenome: b.sobrenome, cargo: b.cargo, telefone: b.telefone, email: b.email })); }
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
    req.__erro = String(e.message).slice(0, 200);
    store.log('erro', `${req.method} ${u.pathname}: ${e.message}`);
    send(res, e.status && e.status < 500 ? e.status : 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`Registro de Visitas DLC em :${PORT} · Bitrix ${bitrix.enabled ? 'configurado' : 'SEM WEBHOOK (defina BITRIX_WEBHOOK)'}`);
  if (bitrix.enabled) setTimeout(() => svc.aquecer().catch(() => {}), 1000);
  if (bitrix.enabled) setInterval(() => svc.aquecer().catch(() => {}), 90e3).unref();   // mantém os caches quentes: ninguém espera o Bitrix ao abrir a tela   // servidor recém-iniciado: já deixa a fila em memória
  R.setFeriados({ moveis: store.config.feriadosMoveis, extras: store.config.feriadosExtras });
  // Migração única: o log estava cheio de "pendência" repetida. Passa a última de cada empresa para a lista de pendências e limpa o log.
  if (!store.job('pendenciasMigradas')) {
    const pend = { ...(store.job('pendencias') || {}) };
    for (const x of [...store.logs].reverse()) if (x.tipo === 'pendencia' && x.empresa) { const m = String(x.msg).match(/^Empresa (.*?): (.*)$/s); if (m) pend[x.empresa] = { id: +x.empresa, nome: m[1], itens: m[2].split('; '), desde: x.at, em: x.at }; }
    store.setJob('pendencias', pend);
    const n = store.filtrarLogs(x => x.tipo !== 'pendencia'); store.setJob('pendenciasMigradas', true);
    store.log('config', `Log limpo: ${n} avisos repetidos de pendência saíram do log (${Object.keys(pend).length} empresas com pendência na lista própria)`);
  }
  const backup = () => { const r = store.backupDiario(R.todayBR(), 14); if (r && r.erro) store.log('erro', `Backup do estado: ${r.erro}`); else if (r) store.log('backup', `Backup diário do estado criado: ${r}`); };
  backup(); setInterval(backup, 30 * 60e3).unref();
  const avisar = () => bitrix.enabled && svc.avisosDoDia().then(r => r && typeof r === 'object' && !r.pulado && console.log('avisos', JSON.stringify(r))).catch(e => store.log('erro', `avisos: ${e.message}`));
  const tick = () => bitrix.enabled && svc.varrer().then(r => r && !r.pulado && !r.pausado && console.log('varredura', JSON.stringify(r))).catch(e => { store.log('erro', `varredura: ${e.message}`); console.error('varredura:', e.message); });
  if (process.env.ATIVAR === '1' && !store.config.ativo) { store.setConfig({ ativo: true }); store.log('config', 'App ativado'); console.log('app ativado'); }
  if (bitrix.enabled && Object.keys(process.env).some(k => /^(DIAG_|SPA_DUPLICADOS$)/.test(k))) require('./lib/diag')({ bitrix, svc, store, DATA_DIR, D });
  if (bitrix.enabled && process.env.SYNC_EMPRESA) setTimeout(() => svc.sincronizarEmpresa(+process.env.SYNC_EMPRESA, { forcar: true }).then(r => console.log('sync-empresa', JSON.stringify(r))).catch(e => console.error('sync-empresa:', e.message)), 6000);
  if (bitrix.enabled && process.env.SYNC_RECENTES) setTimeout(() => svc.sincronizarTodas({ desde: new Date(Date.now() - (+process.env.SYNC_RECENTES) * 3600e3).toISOString() }).then(r => console.log('sync-recentes', JSON.stringify(r.map(e => ({ empresa: e.empresa, criados: (e.criados || []).length, atualizados: (e.atualizados || []).length, pendencias: e.pendencias, erro: e.erro }))))).catch(e => console.error('sync-recentes:', e.message)), 7000);
  if (process.env.CONFIG_AJUSTE) {                 // ajuste pontual de acesso/visibilidade feito na publicação (só estas chaves); tire a variável depois para não reaplicar
    try {
      const p = JSON.parse(process.env.CONFIG_AJUSTE), ok = ['admins', 'acessoConfig', 'acessoDashboard', 'verTudo', 'acessoExcluir', 'visibilidade', 'respeitarBitrix', 'hierarquiaAuto'], z = {};
      for (const k of ok) if (k in p) z[k] = p[k];
      if (Object.keys(z).length) { store.setConfig(z); store.log('config', `Ajuste de acesso na publicação: ${JSON.stringify(z)}`); console.log('config-ajuste', JSON.stringify(z)); }
    } catch (e) { console.error('CONFIG_AJUSTE inválido:', e.message); }
  }
  if (bitrix.enabled && process.env.LIMPAR_ABERTAS_ATE) setTimeout(() => svc.limparAbertas({ ate: process.env.LIMPAR_ABERTAS_ATE, aplicar: process.env.LIMPAR_APLICAR === '1', gerarProxima: process.env.LIMPAR_SEM_PROXIMA !== '1' }).then(r => console.log('limpar-abertas', JSON.stringify(r))).catch(e => console.error('limpar-abertas:', e.message)), 4000);
  if (bitrix.enabled && process.env.NOVO_CICLO) setTimeout(() => svc.novoCiclo().then(r => console.log('novo-ciclo fim', r.fase)).catch(e => console.error('novo-ciclo:', e.message)), 4000);
  if (bitrix.enabled && process.env.AJUSTAR_DATAS) setTimeout(async () => { try { const r = await svc.ajustarDatasIniciais({ aplicar: process.env.AJUSTAR_DATAS === 'aplicar' }); const j = JSON.stringify(r); for (let i = 0; i < j.length; i += 1500) console.log('ajuste-datas', j.slice(i, i + 1500)); } catch (e) { console.error('ajuste-datas:', e.message); } }, 4000);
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
  if (bitrix.enabled && process.env.GERAR_PROXIMA_EXCLUIDAS) setTimeout(async () => {      // uma vez: libera e gera a próxima das visitas já excluídas
    try {
      const uid = [...(store.config.acessoExcluir || []), ...(store.config.admins || [])][0];
      for (const x of await svc.listarExcluidos()) { const r = await svc.gerarProximaDeExcluida(x.card, { uid }); console.log('proxima-excluida', x.card, x.empresa, x.segmento, JSON.stringify(r.proxima)); }
    } catch (e) { console.error('proxima-excluida:', e.message); }
  }, 5000);
  if (bitrix.enabled && process.env.PREPARAR) setTimeout(() => P.preparar(bitrix, svc).then(r => { console.log('preparar', JSON.stringify(r)); store.log('config', `Preparar Bitrix: ${[...r.feito, ...r.erros].join('; ') || 'nada a fazer'}`); }).catch(e => console.error('preparar:', e.message)), 2000);
  if (bitrix.enabled && process.env.APAGAR_CAMPOS) setTimeout(() => D.apagar(bitrix, process.env.APAGAR_CAMPOS.split(',').map(Number).filter(Boolean), DATA_DIR).then(r => { console.log('campos-apagados', JSON.stringify(r)); store.log('config', `Campos duplicados apagados: ${(r.feitos || []).join('; ')}`); }).catch(e => console.error('campos-apagados:', e.message)), 3000);
  if (bitrix.enabled && process.env.ANALISE_DUPLICADOS) setTimeout(() => D.analisar(bitrix).then(a => { const p = D.planejar(a); console.log('duplicados', JSON.stringify({ empresas: a.empresas, apagar: p.apagar.map(c => `${c.id}:${c.campo}:${c.rotulo}`), manter: p.manter.map(c => `${c.id}:${c.campo}:${c.rotulo}:${c.comValor}`), conflitos: p.conflitos.map(g => g.campos.map(c => `${c.campo}=${c.comValor}`)) })); }).catch(e => console.error('duplicados:', e.message)), 3000);
  if (bitrix.enabled) setTimeout(() => svc.campos(true).then(d => console.log('campos', JSON.stringify({ faltando: d.faltando, ambiguos: d.ambiguos, fila: d.map.fila, visita: d.map.visita, etapas: d.map.etapas, cat: d.map.categoriaFila, tipo: d.map.tipoEmpresa, motores: d.map.empresa.Motores }))).catch(e => console.error('campos:', e.message)), 1000);
  setTimeout(tick, 5000);
  setInterval(tick, Math.max(30, store.config.sweepSegundos) * 1000);
  setInterval(avisar, 5 * 60e3).unref(); setTimeout(avisar, 20e3).unref();
});
