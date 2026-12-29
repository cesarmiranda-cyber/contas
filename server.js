'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createBitrix } = require('./lib/bitrix');
const { createAsaas } = require('./lib/asaas');
const { createStore } = require('./lib/store');
const { createService } = require('./lib/service');
const { createSecrets } = require('./lib/secrets');
const { createSettingsApi } = require('./lib/settingsApi');
const R = require('./lib/rules');
const { createFinStore } = require('./lib/finStore');
const { createEmpresas } = require('./lib/empresas');
const { createAsaasRouter } = require('./lib/asaasRouter');
const { createFinApi } = require('./lib/finApi');
const { createAuth } = require('./lib/auth');

// .env opcional (a plataforma de deploy já injeta as variáveis no processo).
try {
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch { /* sem .env */ }

process.umask(0o077);   // tudo o que o app gravar fica legível só para ele
const PORT = +process.env.PORT || 3000;
const SYNC_MIN = +process.env.SYNC_MINUTES || 10;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
try { for (const f of fs.readdirSync(DATA_DIR)) if (/\.json$/.test(f)) fs.chmodSync(path.join(DATA_DIR, f), 0o600); } catch { /* primeiro uso */ }
const store = createStore(DATA_DIR);
const auth = createAuth({ dir: DATA_DIR, log: (t, m) => store.log(t, m) });
const secrets = createSecrets(DATA_DIR);
const bitrix = createBitrix('');
const asaasBase = createAsaas({});
const fin = createFinStore(DATA_DIR);
const empresas = createEmpresas({ fin, secrets, bitrix, createAsaas });
// Multiempresa: cada empresa pode ter a própria chave do Asaas; quem não tem usa a conta padrão.
const asaas = createAsaasRouter({ base: asaasBase, clientFor: id => empresas.clientFor(id), idsComChave: () => empresas.comChave() });
const svc = createService({ bitrix, asaas, store, empresas });
const { createBkApi } = require('./lib/bkApi');
const { createCronApi } = require('./lib/cronApi');
const { createBxEmpresas } = require('./lib/bxEmpresas');
const { createBxFunil } = require('./lib/bxFunil');
const { createCarteiraApi } = require('./lib/carteiraApi');
const { createDemandasApi } = require('./lib/demandasApi');
const { createBancoInter } = require('./lib/bancoInter');
const { createAutentique } = require('./lib/autentique');
const { createIntegracoesApi } = require('./lib/integracoesApi');
const inter = createBancoInter({ secrets }), autentique = createAutentique({ secrets }), ia = require('./lib/iaVibe').createIaVibe({ secrets }), integ = createIntegracoesApi({ secrets, inter, autentique, ia, store });
const finApi = createFinApi({ fin, empresas, svc, bitrix, asaas, store, dataDir: DATA_DIR, inter, ia });
const { createBitrixLogin } = require('./lib/bitrixLogin');
const bxLogin = createBitrixLogin({ bitrix, secrets, auth, log: (t, m) => store.log(t, m) });
const bx = createBxEmpresas({ bitrix }), funil = createBxFunil({ bitrix }), cnpjApi = require('./lib/cnpj').createCnpj();
const cronApi = createCronApi({ bitrix, bx, funil, cnpjApi, store, dir: DATA_DIR, seedFile: path.join(__dirname, 'seed', 'cron-outubro.json'), confSeedFile: path.join(__dirname, 'seed', 'cron-conferencia.json'), ia, gestores: () => (demApi.dados().config.gestorIds || []) });
const carApi = createCarteiraApi({ bitrix, bx, funil, cnpjApi, store, dir: DATA_DIR, areasDe: u => auth.areasDe(u), autentique, ia, visitasDe: () => cronApi.sinais(), atrasosDe: () => finApi.atrasosPorEmpresa(), excluir: id => bkApi.empresaIds().has(String(id)), avisaContrato: (...a) => finApi.avisaContrato(...a) });
const bkApiRef = {};
const demApi = createDemandasApi({ bitrix, bx, funil, fin, ia, bk: { unidades: () => (bkApiRef.v ? bkApiRef.v.unidades() : []) }, store, dir: DATA_DIR, cnpjApi });
const bkApi = createBkApi({ fin, empresas, bitrix, bx, funil, cnpjApi, store, ia, dir: DATA_DIR, seedFile: path.join(__dirname, 'seed', 'bk-unidades.json') });
bkApiRef.v = bkApi;
const settings = createSettingsApi({ secrets, asaas: asaasBase, bitrix, store, svc });
settings.apply(); // credenciais do painel (se houver) ou das variáveis de ambiente

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const readBody = (req, limit = 1e6) => new Promise((ok, no) => {
  let b = '';
  req.on('data', c => { b += c; if (b.length > limit) { const e = new Error('Corpo da requisição grande demais.'); e.status = 413; no(e); req.destroy(); } });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { const e = new Error('Corpo da requisição não é um JSON válido.'); e.status = 400; no(e); } });
});

const routes = {
  ...settings.routes,
  'GET /health': async () => ({ ok: true }),
  'POST /api/sync-empresas': async () => empresas.sincronizarCampo(),
  'GET /api/state': async (u) => {
    if (!bitrix.enabled) { const e = new Error('Bitrix24 não configurado'); e.status = 503; throw e; }
    const q = u.searchParams;
    const { deals, kpis, escopo } = await svc.estado({ deal: q.get('deal'), company: q.get('company'), contact: q.get('contact') });
    return {
      config: store.config, asaas: { enabled: asaas.enabled, env: asaas.env }, escopo,
      kpis, deals, lastSync: store.lastSync, lastQuick: store.lastQuick, logs: escopo ? store.logs.filter(l => l.deal && deals.some(d => d.id === l.deal)).slice(0, 50) : store.logs.slice(0, 50),
      hoje: R.todayBR(),
      listas: { categorias: Object.values((await svc.loadEnums()).categoria), planos: Object.values((await svc.loadEnums()).plano), licenca: R.CATEGORIA_LICENCA },
    };
  },
  'POST /api/sync': async () => svc.sync({ trigger: 'manual' }),
  // Painel financeiro: geral, ou só do cliente quando vem ?deal= / ?company= / ?contact= (resolvido no servidor).
  'GET /api/dashboard': async (u) => {
    if (!bitrix.enabled) { const e = new Error('Bitrix24 não configurado'); e.status = 503; throw e; }
    const q = u.searchParams;
    return svc.painel({ deal: q.get('deal'), company: q.get('company'), contact: q.get('contact') });   // { escopo, dashes: { 3, 6, 12 } }
  },
  'PUT /api/config': async (_, body) => {
    const p = {};
    if (typeof body.autoCreate === 'boolean') p.autoCreate = body.autoCreate;
    if (typeof body.reguaAtiva === 'boolean') p.reguaAtiva = body.reguaAtiva;
    if (Array.isArray(body.reguaOffsets)) p.reguaOffsets = body.reguaOffsets.map(Number).filter(Number.isInteger).slice(0, 12);
    if (typeof body.importAuto === 'boolean') p.importAuto = body.importAuto;
    if (body.importDias !== undefined && !isNaN(+body.importDias)) p.importDias = Math.max(1, Math.min(730, +body.importDias));
    for (const k of ['diasProximo', 'multaPct', 'jurosMensalPct', 'alertaAtrasoDias']) if (body[k] !== undefined && !isNaN(+body[k])) p[k] = +body[k];
    svc.invalidate();
    return store.setConfig(p);
  },
  'POST /api/gerar': async (_, body) => svc.gerar({ ...body, extra: await svc.camposEmpresa(body.empresaId) }),
  'POST /api/cobrar': async (_, body) => svc.cobrar.nova(body),
  'GET /api/links': async () => store.links.map(l => ({ ...l, empresa: (l.empresaId && empresas.get(l.empresaId)?.nome) || '' })),
  'GET /api/assinaturas': async (u) => svc.cobrar.assinaturas({ status: ['ACTIVE', 'INACTIVE', 'EXPIRED'].includes(u.searchParams.get('status')) ? u.searchParams.get('status') : undefined }),
  'GET /api/carteiras': async () => store.wallets,
  'POST /api/carteiras': async (_, b) => {
    const nome = String(b.nome || '').trim(), walletId = String(b.walletId || '').trim();
    const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
    if (nome.length < 2 || nome.length > 60) throw bad('Informe um nome de 2 a 60 caracteres.');
    if (/[=;%]/.test(nome)) throw bad('O nome não pode ter os caracteres = ; %');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(walletId)) throw bad('walletId inválido: use o ID da carteira do Asaas do recebedor (formato 00000000-0000-0000-0000-000000000000).');
    if (store.wallets.some(w => w.nome.toLowerCase() === nome.toLowerCase() && w.walletId !== walletId)) throw bad('Já existe uma carteira com esse nome.');
    store.log('config', `Carteira de split cadastrada: ${nome}`);
    return store.addWallet({ nome, walletId });
  },
  'POST /api/importar': async (_, body) => svc.importar({ dias: body.dias, dryRun: !!body.dryRun }),
  'GET /api/clientes': async (u) => svc.findCustomers(u.searchParams.get('q') || ''),
};
const dealRoutes = {
  charge: async c => { await svc.createCharge(c); svc.invalidate(); return { ok: true }; },
  remind: async c => {
    if (!c.venc) throw new Error('Sem vencimento');
    const d = R.dayDiff(R.todayBR(), c.venc);
    await svc.triggerReminder(c, store.config.reguaOffsets.filter(o => o <= d).pop() ?? 0, { manual: true });
    svc.invalidate(); return { ok: true };
  },
  cancel: async c => { await svc.cancel(c); return { ok: true }; },
  gerar: async c => svc.expandNow(c),
  detalhe: async c => svc.detalhe(c),
  receber: async (c, body) => svc.receberDinheiro(c, body),
  estornar: async (c, body) => svc.estornar(c, body),
  editar: async (c, body) => svc.editar(c, body),
  categoria: async (c, body) => { await svc.classify(c, String(body.categoria || ''), String(body.plano || '')); return { ok: true }; },
  doc: async (c, body) => { await svc.setDoc(c.id, body.doc); return { ok: true }; },
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
// Segurança: o app só aceita pedidos do próprio site (barra CSRF) e só pode ser embutido no Bitrix24.
const FRAME = ["'self'", ...['com', 'com.br', 'eu', 'es', 'de', 'fr', 'it', 'pl', 'in', 'ru', 'ua', 'co.uk', 'com.tr', 'vn', 'id', 'kz', 'by', 'uk', 'jp', 'cn'].map(t => `https://*.bitrix24.${t}`)].join(' ');
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': `default-src 'self'; script-src 'self' 'unsafe-inline' https://api.bitrix24.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors ${FRAME}`,
};
// Segundo limite de tentativas, pelo último salto da conexão (que o visitante não consegue falsificar no X-Forwarded-For). Folgado porque a equipe pode compartilhar o mesmo salto.
const ENTRADAS = ['/api/auth/login', '/auth/bitrix/codigo', '/auth/bitrix/codigo/confirmar'], tentativas = new Map(), MAX_SALTO = 60;
const saltoDe = req => String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress || '?';
const recentes = k => { const t = Date.now(), l = (tentativas.get(k) || []).filter(x => t - x < 5 * 60000); if (l.length) tentativas.set(k, l); else tentativas.delete(k); return l; };
const server = http.createServer(async (req, res) => {
  let u; try { u = new URL(req.url, 'http://x'); } catch { req.resume(); return send(res, 400, { error: 'Endereço inválido.' }); }
  for (const [k, v] of Object.entries(SEC)) res.setHeader(k, v);
  try {
    if (req.method === 'POST' && ENTRADAS.includes(u.pathname) && recentes(saltoDe(req)).length >= MAX_SALTO) { req.resume(); return send(res, 429, { error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' }); }
    // Login com Bitrix24 (rotas públicas: a validação é feita no próprio portal Bitrix24).
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() === 'http' ? 'http' : 'https', origem = `${proto}://${req.headers.host}`;
    const paraApp = (r, extra = '') => { res.writeHead(303, { Location: `${extra}#bx=${r.token}`, 'Cache-Control': 'no-store' }); res.end(); };
    const volta = (msg) => { res.writeHead(303, { Location: '/?bxerro=' + encodeURIComponent(String(msg).slice(0, 200)), 'Cache-Control': 'no-store' }); res.end(); };
    if (req.method === 'POST' && u.pathname === '/entrada/email') {   // automação (ex.: Google Apps Script) envia o e-mail já lido; autenticada por token, sem senha de e-mail no sistema
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Envie JSON.' });
      if (process.env.VIBE_GATEWAY_TRUST === '1' && req.headers['x-vibe-caller-kind'] !== 'external-api') return send(res, 403, { error: 'Use o endereço da API externa do aplicativo (Vibe+).' });
      return send(res, 200, await demApi.entradaEmail(await readBody(req, demApi.tokenEntradaOk(String(req.headers['x-entrada-token'] || '')) ? 25e6 : 300000), String(req.headers['x-entrada-token'] || '')));
    }
    if (req.method === 'POST' && u.pathname === '/entrada/formulario') {   // formulário do site (ou Google Forms via Apps Script) envia as respostas; autenticado por token
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Envie JSON.' });
      if (process.env.VIBE_GATEWAY_TRUST === '1' && req.headers['x-vibe-caller-kind'] !== 'external-api') return send(res, 403, { error: 'Use o endereço da API externa do aplicativo (Vibe+).' });
      return send(res, 200, await demApi.entradaFormulario(await readBody(req, 300000), String(req.headers['x-entrada-token'] || '')));
    }
    if (req.method === 'GET' && u.pathname === '/auth/bitrix/gateway') {   // Vibe+: usuário identificado pelo Gateway da plataforma
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?', h = req.headers;
      let nome = ''; try { nome = decodeURIComponent(String(h['x-vibe-user-name-encoded'] || '')); } catch { nome = ''; }
      res.setHeader('Cache-Control', 'no-store');
      return send(res, 200, await bxLogin.porGateway({ id: h['x-vibe-user-id'], nome, requestId: h['x-vibe-request-id'] }, ip, process.env.VIBE_GATEWAY_TRUST === '1'));
    }
    if (req.method === 'POST' && u.pathname === '/auth/bitrix/sdk') {   // entrada automática dentro do Bitrix24 (aplicativo local): o token vem do BX24.getAuth()
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Envie JSON.' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?', b = await readBody(req, 5000);
      return send(res, 200, await bxLogin.porSdk({ AUTH_ID: b.AUTH_ID, DOMAIN: b.DOMAIN }, ip));
    }
    if (u.pathname === '/instalar' && ['GET', 'POST'].includes(req.method)) {   // página de instalação do aplicativo local no Bitrix24
      req.resume(); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('<!doctype html><meta charset="utf-8"><title>Nutrimix</title><body style="font-family:Arial,sans-serif;padding:24px"><p>Instalando o Nutrimix…</p><script src="https://api.bitrix24.com/api/v1/"></script><script>BX24.init(function(){BX24.installFinish();document.body.innerHTML="<p>Nutrimix instalado. Abra o aplicativo pelo menu do Bitrix24.</p>";});</script></body>');
    }
    if (req.method === 'POST' && u.pathname === '/auth/bitrix/codigo') {
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Envie JSON.' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?', b = await readBody(req, 5000);
      return send(res, 200, await bxLogin.pedirCodigo(b.email, ip));
    }
    if (req.method === 'POST' && u.pathname === '/auth/bitrix/codigo/confirmar') {
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Envie JSON.' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?', b = await readBody(req, 5000);
      return send(res, 200, await bxLogin.confirmarCodigo(b.email, b.codigo, ip));
    }
    if (req.method === 'GET' && u.pathname === '/auth/opcoes') return send(res, 200, { bitrix: bxLogin.oauthPronto() });
    if (req.method === 'GET' && u.pathname === '/auth/bitrix/start') { try { res.writeHead(302, { Location: bxLogin.inicio(`${origem}/auth/bitrix/callback`), 'Cache-Control': 'no-store' }); return res.end(); } catch (e) { return volta(e.message); } }
    if (req.method === 'GET' && u.pathname === '/auth/bitrix/callback') { try { return paraApp(await bxLogin.retorno({ code: u.searchParams.get('code'), state: u.searchParams.get('state') }), '/'); } catch (e) { return volta(e.message); } }
    if (req.method === 'POST' && ['/', '/index.html', '/financeiro.html', '/processos.html', '/bk.html', '/cronograma.html', '/clientes.html', '/demandas.html'].includes(u.pathname) && /^application\/x-www-form-urlencoded/i.test(req.headers['content-type'] || '')) {   // o Bitrix24 abre o app com POST
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 20000) return volta('Pedido grande demais.'); }
      const f = Object.fromEntries(new URLSearchParams(raw));
      try { const alvo = u.pathname === '/' || u.pathname === '/index.html' ? (/[?&](deal|company|contact)=/.test(req.url) ? '/financeiro.html' : '/') : u.pathname; return paraApp(await bxLogin.porPlacement(f), alvo + u.search); } catch (e) { return volta(e.message); }
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const site = req.headers['sec-fetch-site'];
      if (site && !['same-origin', 'same-site', 'none'].includes(site)) return send(res, 403, { error: 'Pedido de outro site bloqueado.' });
      if (['POST', 'PUT', 'PATCH'].includes(req.method) && !/^application\/json\b/i.test(req.headers['content-type'] || '') && Number(req.headers['content-length'] || 0) > 0) return send(res, 415, { error: 'Envie o corpo como application/json.' });
    }
    // Controle de acesso: toda a API exige login (só /health e o próprio login são públicos).
    if (u.pathname.startsWith('/api/')) {
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
      if (u.pathname === '/api/auth/login' && req.method === 'POST') return send(res, 200, await auth.login(await readBody(req, 10000), ip));
      const g = auth.porteiro({ method: req.method, pathname: u.pathname, headers: req.headers });
      if (!g.user) return send(res, g.status, g.body);
      if (g.renova) res.setHeader('X-Auth-Token', g.renova);
      req.user = g.user;
      if (u.pathname.startsWith('/api/auth/')) {
        const k = `${req.method} ${u.pathname}`, m = u.pathname.match(/^\/api\/auth\/usuarios\/([\w-]+)$/);
        if (k === 'GET /api/auth/me') return send(res, 200, { usuario: auth.publico(g.user), perfis: auth.PERFIS, areas: auth.AREAS });
        if (k === 'POST /api/auth/logout') { auth.encerrar(g.sid); res.removeHeader('X-Auth-Token'); store.log('acesso', `Saída de ${g.user.usuario}`); return send(res, 200, { ok: true }); }
        if (k === 'POST /api/auth/trocar-senha') return send(res, 200, await auth.trocarSenha(g.user, await readBody(req, 10000)));
        if (k === 'GET /api/auth/bitrix/usuarios') return send(res, 200, await bxLogin.usuariosBitrix());
        if (k === 'POST /api/auth/bitrix/liberar') return send(res, 200, auth.liberarBitrix(await readBody(req, 10000)));
        if (k === 'GET /api/auth/bitrix/config') return send(res, 200, bxLogin.config());
        if (k === 'PUT /api/auth/bitrix/config') return send(res, 200, bxLogin.salvaConfig(await readBody(req, 10000)));
        if (k === 'GET /api/auth/usuarios') return send(res, 200, auth.listar());
        if (k === 'POST /api/auth/usuarios') return send(res, 200, await auth.criar(await readBody(req, 10000)));
        if (m && req.method === 'PUT') return send(res, 200, await auth.atualizar(m[1], await readBody(req, 10000), g.user));
        return send(res, 404, { error: 'não encontrado' });
      }
    }
    if (u.pathname.startsWith('/api/fin/')) {
      const r = await finApi.handle(req.method, u.pathname, u, () => readBody(req, u.pathname === '/api/fin/anexos' ? 12e6 : u.pathname === '/api/fin/conciliacao/importar' ? 3e6 : u.pathname === '/api/fin/ia/documento' ? 25e6 : 1e6));
      if (!r) return send(res, 404, { error: 'não encontrado' });
      if (r.json && r.json.__file) {   // anexo: sempre como download, tipo fixo pela extensão (nunca executa no navegador)
        res.writeHead(200, { 'Content-Type': r.json.__file.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.json.__file.nome)}`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store' });
        return res.end(r.json.__file.dados);
      }
      if (r.json && r.json.__csv !== undefined) {
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.json.nome}"` });
        return res.end('\ufeff' + r.json.__csv);
      }
      return send(res, 200, r.json);
    }
    if (u.pathname.startsWith('/api/bk/')) {
      const r = await bkApi.handle(req.method, u.pathname, u, () => readBody(req, u.pathname === '/api/bk/importar' ? 3e6 : /^\/api\/bk\/kanban\/(\d+\/documentos\/anexar|modelos)$/.test(u.pathname) ? 14e6 : u.pathname === '/api/bk/ia/documento' ? 25e6 : 1e6), req.user);
      return r ? send(res, 200, r.json) : send(res, 404, { error: 'não encontrado' });
    }
    if (u.pathname.startsWith('/api/settings/integracoes')) return send(res, 200, await integ.handle(req.method, u.pathname, () => readBody(req, 100000)));
    if (u.pathname.startsWith('/api/dem/')) {
      const r = await demApi.handle(req.method, u.pathname, u, () => readBody(req, /\/ficha-comercial$/.test(u.pathname) ? 30e6 : /\/(laudos|laudos\/ia|ia\/rotulo|ia\/formula|ia\/ler-pedido|ia\/ler-doc|arquivo|ia\/manual|ia\/manual-ler|ia\/manual\/conferir)$/.test(u.pathname) ? 25e6 : 1e6), req.user);
      return r ? send(res, 200, r.json) : send(res, 404, { error: 'não encontrado' });
    }
    if (u.pathname.startsWith('/api/car/')) {
      const r = await carApi.handle(req.method, u.pathname, u, () => readBody(req, /\/assinaturas$/.test(u.pathname) ? 16e6 : /\/ia\/contrato$/.test(u.pathname) ? 25e6 : 1e6), req.user);
      if (!r) return send(res, 404, { error: 'não encontrado' });
      if (r.json && r.json.__csv !== undefined) { res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.json.nome}"` }); return res.end('\ufeff' + r.json.__csv); }
      return send(res, 200, r.json);
    }
    if (u.pathname.startsWith('/api/cron/')) {
      const r = await cronApi.handle(req.method, u.pathname, u, () => readBody(req, /^\/api\/cron\/visitas\/[\w-]+\/(ia\/relatorio|registrar)$/.test(u.pathname) ? 25e6 : 1e6), req.user);
      return r ? send(res, 200, r.json) : send(res, 404, { error: 'não encontrado' });
    }
    const key = `${req.method} ${u.pathname}`;
    if (req.method === 'DELETE' && routes[key]) return send(res, 200, await routes[key](u, {}));
    if (routes[key]) return send(res, 200, await routes[key](u, ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {}));
    const m = u.pathname.match(/^\/api\/deals\/(\d+)\/(charge|remind|cancel|doc|categoria|gerar|editar|detalhe|receber|estornar)$/);
    if (m && req.method === 'POST') {
      const c = await svc.byId(m[1]);
      if (!c) return send(res, 404, { error: 'Deal não encontrada no funil 90' });
      const body = await readBody(req);
      return send(res, 200, await asaas.as(c.empresa, () => dealRoutes[m[2]](c, body)));   // conta Asaas da empresa do card
    }
    const m2 = u.pathname.match(/^\/api\/(assinaturas|links|carteiras)\/([\w.-]+)$/);
    if (m2 && (req.method === 'PUT' || req.method === 'DELETE')) {
      const [, kind, id] = m2;
      if (kind === 'assinaturas') return send(res, 200, req.method === 'PUT' ? await svc.cobrar.editarAssinatura(id, await readBody(req)) : await svc.cobrar.cancelarAssinatura(id));
      if (kind === 'links' && req.method === 'DELETE') return send(res, 200, await svc.cobrar.removerLink(id));
      if (kind === 'carteiras' && req.method === 'DELETE') { store.log('config', `Carteira de split removida: ${id}`); return send(res, 200, store.removeWallet(id)); }
    }
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html') && /[?&](deal|company|contact)=/.test(req.url)) {   // links antigos da aba dentro da deal
      res.writeHead(302, { Location: '/financeiro.html' + u.search }); return res.end();
    }
    if (req.method === 'GET') {
      const f = path.join(__dirname, 'public', u.pathname === '/' || u.pathname === '/index.html' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
      if (f.startsWith(path.join(__dirname, 'public') + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        return fs.createReadStream(f).pipe(res);
      }
    }
    send(res, 404, { error: 'não encontrado' });
  } catch (e) {
    if (e.status === 401 && ENTRADAS.includes(u.pathname)) { const k = saltoDe(req); tentativas.set(k, [...recentes(k), Date.now()]); }
    store.log('erro', `${req.method} ${u.pathname}: ${e.message}`);
    if (res.headersSent) { res.destroy(); return; }
    send(res, e.status && e.status < 500 ? e.status : 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`Nutrimix em :${PORT} · Asaas ${asaas.enabled ? asaas.env : 'DESLIGADO (configure em Configurações)'} · sync a cada ${SYNC_MIN} min`);
  setTimeout(() => svc.sync().then(r => console.log('sync inicial', JSON.stringify(r))).catch(e => console.error(e)), 5000);
  setInterval(() => svc.sync().catch(e => console.error('sync', e.message)), SYNC_MIN * 60 * 1000);
  // Contratos (funil 15): avisa o responsável nos marcos de vencimento, 1x por hora (cada marco só uma vez por contrato).
  const avisar = () => bitrix.enabled && finApi.avisarContratos().then(r => r.enviados.length && console.log('avisos de contrato', r.enviados.length)).catch(e => console.error('avisos', e.message));
  setTimeout(avisar, 30000); setInterval(avisar, 3600 * 1000);
  // Sincronização com o Bitrix24 (empresas, contatos, usuários, funis e etapas): 1 min após subir e depois de hora em hora. Idempotente.
  const sincBitrix = async () => { try { const n = cronApi.gerarAdiante({ semanas: 4 }); if (n) console.log('visitas geradas pelas recorrências', n); } catch (e) { console.error('recorrências do cronograma', e.message); }
    if (!bitrix.enabled) return; try { const r = await cronApi.reconciliar({ simular: false }); console.log('sync cronograma', JSON.stringify({ ...r, itens: undefined })); } catch (e) { console.error('sync cronograma', e.message); }
    try { const r = await carApi.sincronizar(); console.log('sync carteira', JSON.stringify(r)); const a = await carApi.avisar(); if (a.enviados.length) console.log('avisos de contrato (carteira)', a.enviados.length); } catch (e) { console.error('sync carteira', e.message); }
    try { const r = await carApi.atualizarAssinaturas(); if (r.atualizadas) console.log('assinaturas atualizadas', r.atualizadas); } catch (e) { console.error('assinaturas', e.message); }
    try { const a = await demApi.avisar(); if (a.enviados.length) console.log('avisos de prazo (processos)', a.enviados.length); } catch (e) { console.error('avisos processos', e.message); }
    try { if (demApi.dados().config.importarFormularios !== false) { const r = await demApi.sincronizarServicos({ simular: false }), f = r.importar; if (f.criados.length || f.erros.length || r.espelho.refeitos || r.espelho.erros.length || r.automatico.length) console.log('sincronia Bitrix24 ⇄ app', JSON.stringify({ criados: f.criados.length, semClassificar: f.semClassificar.length, refeitos: r.espelho.refeitos, automaticos: r.automatico.length, erros: [...f.erros, ...r.espelho.erros].slice(0, 3) })); } } catch (e) { console.error('formulários do Bitrix24', e.message); }
    try { if (demApi.dados().config.fechamentoAuto) { const f = await demApi.fechamento({ simular: false }); if (f.criados.length || f.erros.length) console.log('fechamento comercial', JSON.stringify({ criados: f.criados.length, semClassificar: f.semClassificar.length, erros: f.erros.slice(0, 3) })); } } catch (e) { console.error('fechamento comercial', e.message); }
    try { const r = await bkApi.sincronizarSolicitacoes(); if (r && (r.unidades || r.negocios)) console.log('sync solicitações BK', JSON.stringify(r)); } catch (e) { console.error('sync solicitações BK', e.message); }
    try { const a = await bkApi.avisarSolicitacoes(); if (a.enviados.length) console.log('avisos das solicitações BK', a.enviados.length); const n = await bkApi.retomarJobs(); if (n) console.log('anexos retomados', n); } catch (e) { console.error('avisos solicitações BK', e.message); }
    try { const r = await bkApi.sincronizarFunil({ simular: false }); console.log('sync BK', JSON.stringify({ ...r, itens: undefined })); } catch (e) { console.error('sync BK', e.message); } };
  setTimeout(sincBitrix, 60000); setInterval(sincBitrix, 3600 * 1000);
  const avisarBk = () => bitrix.enabled && bkApi.avisar().then(r => r.enviados.length && console.log('avisos BK', r.enviados.length)).catch(e => console.error('avisos BK', e.message));
  setTimeout(avisarBk, 45000); setInterval(avisarBk, 3600 * 1000);
  // Cronograma: agenda do dia (7h), visitas sem registro (17h30) e resumo da semana; cada aviso sai uma vez só.
  const avisarCron = () => cronApi.avisar().then(r => { if (r.enviados.length || r.erros.length) console.log('avisos do cronograma', r.enviados.length, r.erros.slice(0, 3).join('; ')); }).catch(e => console.error('avisos do cronograma', e.message));
  setTimeout(avisarCron, 90000); setInterval(avisarCron, 5 * 60 * 1000);
  const recorr = () => { try { const n = finApi.gerarRecorrenciasAgora(); if (n) console.log('recorrências geradas', n); } catch (e) { console.error('recorrências', e.message); } };
  setTimeout(recorr, 12000); setInterval(recorr, 3600 * 1000);
  const folha = () => { try { finApi.folhaAuto(); } catch (e) { console.error('folha', e.message); } };
  setTimeout(folha, 10000); setInterval(folha, 3600 * 1000);
  const QUICK_MIN = +process.env.QUICK_MINUTES || 2;
  setInterval(() => svc.quick().catch(e => console.error('quick', e.message)), QUICK_MIN * 60 * 1000);
});
