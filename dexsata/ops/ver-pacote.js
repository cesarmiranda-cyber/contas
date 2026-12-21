'use strict';
// Sobe o pacote de publicação (crm-v2.tgz) como ele vai rodar no servidor — sem DX_DEV, sem a pasta de testes — e confere:
//   1) partida e /saude;  2) pedido sem identidade é recusado;  3) com os cabeçalhos do Gateway entra;
//   4) toda tela do menu abre sem erro de console (modo real e modo de exemplo) e sai a imagem de cada uma.
// Uso: node ver-pacote.js [--webhook real|nenhum] [--saida pasta] [--so real|exemplo] [--rotas a,b]
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const S = '/tmp/claude-0/s/111833730562/scratchpad';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const SAIDA = arg('saida', path.join(S, 'pacote-imagens'));
const WEBHOOK = arg('webhook', 'real');
const SO = arg('so', '');
const PORTA = Number(arg('porta', '3977'));

function pedir(caminho, cabecalhos = {}, metodo = 'GET', corpo) {
  return new Promise((ok, falha) => {
    const r = http.request({ host: '127.0.0.1', port: PORTA, path: caminho, method: metodo, headers: cabecalhos }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => ok({ status: res.statusCode, cabecalhos: res.headers, texto: Buffer.concat(partes).toString('utf8') }));
    });
    r.on('error', falha);
    if (corpo) r.write(corpo);
    r.end();
  });
}
const GATEWAY = { 'x-vibe-user-id': '1', 'x-vibe-user-name-encoded': encodeURIComponent('Lucas Rosa'), 'x-vibe-user-role': 'ADMIN' };

(async () => {
  const raiz = path.join(S, 'pacote-teste');
  const dados = path.join(S, 'pacote-dados');
  fs.rmSync(raiz, { recursive: true, force: true });
  fs.rmSync(dados, { recursive: true, force: true });
  fs.mkdirSync(raiz, { recursive: true });
  fs.mkdirSync(dados, { recursive: true });
  fs.mkdirSync(SAIDA, { recursive: true });
  execFileSync('tar', ['xzf', path.join(S, 'crm-v2.tgz'), '-C', raiz]);

  const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORTA), DX_DATA_DIR: dados, TZ: 'UTC' };
  if (WEBHOOK === 'real') {
    env.DX_BITRIX_WEBHOOK = fs.readFileSync(path.join(S, 'wh'), 'utf8').trim();
    Object.assign(env, { NODE_USE_ENV_PROXY: '1', NODE_EXTRA_CA_CERTS: '/root/.ccr/ca-bundle.crt' });
    for (const k of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy']) if (process.env[k]) env[k] = process.env[k];
  }
  const filho = spawn(process.execPath, [path.join(raiz, 'crm', 'server.js')], { env, cwd: '/', stdio: ['ignore', 'pipe', 'pipe'] });
  let registro = '';
  filho.stdout.on('data', (c) => { registro += c; });
  filho.stderr.on('data', (c) => { registro += c; });
  let saiu = null;
  filho.on('exit', (c) => { saiu = c; });

  const falhas = [];
  const confere = (ok, texto) => { if (!ok) falhas.push(texto); console.log(`${ok ? 'ok   ' : 'FALHA'} ${texto}`); };
  try {
    const t0 = Date.now();
    for (;;) {
      if (saiu !== null) throw new Error(`o servidor saiu na partida (código ${saiu}):\n${registro}`);
      try { const r = await pedir('/saude'); if (r.status === 200) break; } catch { /* ainda subindo */ }
      if (Date.now() - t0 > 15000) throw new Error(`o servidor não respondeu em 15 s:\n${registro}`);
      await new Promise((r) => setTimeout(r, 150));
    }
    console.log(`partida em ${Date.now() - t0} ms`);
    const saude = await pedir('/saude');
    confere(saude.status === 200, `/saude 200 → ${saude.texto.slice(0, 160)}`);
    const semId = await pedir('/api/eu');
    confere(semId.status === 401, `/api/eu sem identidade → ${semId.status}`);
    const visitante = await pedir('/api/eu', { 'x-vibe-user-id': 'net_abc' });
    confere(visitante.status === 403, `/api/eu visitante → ${visitante.status}`);
    const membro = await pedir('/api/eu', { 'x-vibe-user-id': '77', 'x-vibe-user-role': 'MEMBER' });
    confere(membro.status === 403, `/api/eu membro sem perfil → ${membro.status}`);
    const eu = await pedir('/api/eu', GATEWAY);
    confere(eu.status === 200, `/api/eu administrador → ${eu.status} ${eu.texto.slice(0, 200)}`);
    const pagina = await pedir('/', GATEWAY);
    confere(pagina.status === 200 && /\/telas\/[\w-]+\.js/.test(pagina.texto), `/ 200 com as telas (${new Set(pagina.texto.match(/\/telas\/[\w-]+\.js/g) || []).size}, sob demanda em data-telas)`);
    const demoSem = await pedir('/api/eu', { ...GATEWAY, 'x-dx-demo': '1' });
    confere(demoSem.status === 200 && /"demo":true/.test(demoSem.texto), `/api/eu em modo de exemplo → ${demoSem.status}`);
    const euObj = JSON.parse(eu.texto);
    const menu = (euObj.menu || []).flatMap((g) => (g.itens || [g])).filter((i) => i && i.rota);
    console.log('menu:', JSON.stringify(menu.map((i) => i.rota)));

    const { chromium } = require('playwright');
    const nav = await chromium.launch({ args: ['--no-proxy-server', '--lang=pt-BR'] });
    const rotasArg = arg('rotas', '');
    const PERSONA = arg('persona', '');
    const modos = [['real', ''], ['exemplo', '?demo=1' + (PERSONA ? '&persona=' + encodeURIComponent(PERSONA) : '')]].filter(([m]) => !SO || SO === m);
    for (const [modo, consulta] of modos) {
      const ctx = await nav.newContext({ viewport: { width: 1500, height: 950 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', extraHTTPHeaders: GATEWAY });
      const pg = await ctx.newPage();
      const erros = [];
      pg.on('console', (m) => { if (m.type() === 'error') erros.push(`console: ${m.text()}`); });
      pg.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`));
      pg.on('response', (r) => { if (r.status() >= 500) erros.push(`HTTP ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
      await pg.goto(`http://127.0.0.1:${PORTA}/${consulta}`);
      await pg.waitForFunction(() => document.body && document.body.dataset.pronto === '1', null, { timeout: 30000 });
      const itens = await pg.evaluate(() => [...document.querySelectorAll('nav#menu a[href^="#"]')].map((a) => ({ rota: a.getAttribute('href'), texto: a.textContent.trim().replace(/\s+/g, ' ') })));
      const rotas = rotasArg ? rotasArg.split(',').map((r) => ({ rota: `#${r}`, texto: r })) : itens;
      const breves = await pg.evaluate(() => [...document.querySelectorAll('nav#menu a.dx-mi-breve')].map((a) => a.getAttribute('href')));
      console.log(`\n== modo ${modo}${modo === 'exemplo' && PERSONA ? ' (persona ' + PERSONA + ')' : ''}: ${rotas.length} itens no menu · em breve: ${breves.join(' ') || 'nenhum'}`);
      for (const it of rotas) {
        const antes = erros.length;
        await pg.evaluate((h) => { const alvo = h.replace(/^#/, ''); document.body.dataset.pronto = '0'; if (location.hash.replace(/^#/, '') === alvo) window.DX.recarregar(); else location.hash = alvo; }, it.rota);
        const t1 = Date.now();
        const terminou = await pg.waitForFunction(() => document.body.dataset.pronto === '1', null, { timeout: 30000 }).then(() => true, () => false);
        if (!terminou) erros.push(`a tela ${it.rota} não terminou de desenhar em 30 s`);
        await pg.waitForTimeout(150);
        const levou = Date.now() - t1;
        const nome = it.rota.replace(/^#/, '').replace(/[^\w-]+/g, '_') || 'inicio';
        const titulo = await pg.evaluate(() => { const h = document.querySelector('main#tela h1, main#tela h2'); return h ? h.textContent.trim().replace(/\s+/g, ' ').slice(0, 80) : '(sem título)'; });
        const aviso = await pg.evaluate(() => { const e = document.querySelector('main#tela .dx-erro, main#tela [role="alert"]'); return e ? e.textContent.trim().replace(/\s+/g, ' ').slice(0, 160) : ''; });
        // imagem da tela inteira: cresce a janela até caber a rolagem interna
        const alto = await pg.evaluate(() => { const m = document.querySelector('main#tela'); return m ? Math.ceil(m.scrollHeight - m.clientHeight) : 0; });
        if (alto > 0) await pg.setViewportSize({ width: 1500, height: Math.min(950 + alto + 20, 6000) });
        await pg.waitForTimeout(120);
        await pg.screenshot({ path: path.join(SAIDA, `${modo}${modo === 'exemplo' && PERSONA ? '-' + PERSONA : ''}-${nome}.png`) });
        await pg.setViewportSize({ width: 1500, height: 950 });
        const novos = erros.slice(antes);
        confere(novos.length === 0, `${modo} ${it.rota} (${levou} ms) — "${titulo}"${aviso ? ` · aviso: ${aviso}` : ''}${novos.length ? ` · ERROS: ${novos.slice(0, 3).join(' | ')}` : ''}`);
      }
      await ctx.close();
    }
    await nav.close();
  } catch (e) {
    falhas.push(e.message);
    console.error('ERRO:', e.message);
  } finally {
    filho.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    const limpo = registro.replace(/(\/rest\/\d+\/)[A-Za-z0-9_-]{6,}/g, '$1[segredo]');
    console.log('\n--- registro do servidor ---\n' + limpo.split('\n').slice(0, 60).join('\n'));
    console.log(`\n${falhas.length ? `${falhas.length} FALHA(S)` : 'tudo certo'} · imagens em ${SAIDA}`);
    process.exit(falhas.length ? 1 : 0);
  }
})();
