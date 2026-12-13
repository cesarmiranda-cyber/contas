'use strict';
// Confere o CRM publicado, por dentro do servidor (o endereço público só responde a quem está logado no Bitrix24).
// Monta a lista de rotas de leitura a partir do código local, manda um pequeno programa para rodar NO servidor (via /exec)
// que chama localhost:3000 com os cabeçalhos que o Gateway do Vibe põe, e mostra o resultado.
// Uso: node conferir-producao.js            (modo real + modo de exemplo)
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const S = '/tmp/claude-0/s/111833730562/scratchpad';
const SID = '20dbb492-d50f-4001-87cc-0b887a95f460';
const RAIZ = '/home/user/contas/dexsata';

async function rotasLocais() {
  const Apoio = require(path.join(RAIZ, 'crm/testes/apoio'));
  const t = await Apoio.montar();
  const rotas = t.app.rotas.filter((r) => r.metodo === 'GET' && !r.caminho.includes(':')).map((r) => r.caminho);
  await t.fechar();
  return rotas;
}

function exec(comando) {
  const corpo = path.join(S, 'exec_body.json');
  fs.writeFileSync(corpo, JSON.stringify({ command: comando }), { mode: 0o600 });
  try {
    const saida = execFileSync('curl', ['-sS', '-m', '170', '-X', 'POST', `https://vibecode.bitrix24.com/v1/infra/servers/${SID}/exec`, '-H', `@${path.join(S, 'k_crm')}`, '-H', 'Content-Type: application/json', '-d', `@${corpo}`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    let d; try { d = JSON.parse(saida); } catch { return { erro: saida.slice(0, 500) }; }
    return d.data || d;
  } finally { fs.rmSync(corpo, { force: true }); }
}

(async () => {
  const rotas = await rotasLocais();
  const programa = `
const rotas = ${JSON.stringify(rotas)};
const G = { 'x-vibe-user-id': '1', 'x-vibe-user-name-encoded': 'Lucas%20Rosa', 'x-vibe-user-role': 'ADMIN' };
const pede = async (c, h) => { const t = Date.now(); try { const r = await fetch('http://127.0.0.1:3000' + c, { headers: h }); const x = await r.text(); return [r.status, x.length, Date.now() - t, r.status >= 400 ? x.slice(0, 140) : '']; } catch (e) { return ['ERRO', 0, Date.now() - t, String(e.message).slice(0, 140)]; } };
(async () => {
  const o = [];
  o.push(['/saude', '-', ...(await pede('/saude', {}))]);
  o.push(['/api/eu', 'sem identidade', ...(await pede('/api/eu', {}))]);
  o.push(['/api/eu', 'visitante', ...(await pede('/api/eu', { 'x-vibe-user-id': 'net_x' }))]);
  o.push(['/api/eu', 'membro sem perfil', ...(await pede('/api/eu', { 'x-vibe-user-id': '77', 'x-vibe-user-role': 'MEMBER' }))]);
  o.push(['/', 'página', ...(await pede('/', G))]);
  for (const [modo, h] of [['real', G], ['exemplo', { ...G, 'x-dx-demo': '1' }]]) for (const c of rotas) o.push([c, modo, ...(await pede(c, h))]);
  console.log(JSON.stringify(o));
})();`;
  const b64 = Buffer.from(programa).toString('base64');
  const r = exec(`echo ${b64} | base64 -d > /tmp/dx-conf.js && node /tmp/dx-conf.js; rm -f /tmp/dx-conf.js`);
  if (r.erro || r.stdout === undefined) { console.log('falha no /exec:', JSON.stringify(r).slice(0, 800)); process.exit(1); }
  let linhas;
  try { linhas = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { console.log('saída inesperada:', String(r.stdout).slice(0, 1500), String(r.stderr || '').slice(0, 800)); process.exit(1); }
  let ruins = 0;
  for (const [c, modo, status, tam, ms, erro] of linhas) {
    const esperado = modo === 'sem identidade' ? status === 401 : modo === 'visitante' || modo === 'membro sem perfil' ? status === 403 : status === 200 || status === 400 || status === 404;
    const grave = status === 'ERRO' || status >= 500 || !esperado;
    if (grave) ruins++;
    console.log(`${grave ? 'FALHA' : 'ok   '} ${String(status).padEnd(4)} ${String(tam).padStart(7)} B ${String(ms).padStart(5)} ms  ${modo.padEnd(17)} ${c}${erro ? `  → ${erro}` : ''}`);
  }
  console.log(`\n${linhas.length} pedidos · ${ruins} com problema`);
  const reg = exec('journalctl -u app -n 40 --no-pager 2>/dev/null | tail -40 | cut -c1-300');
  console.log('\n--- registro do serviço (últimas linhas) ---\n' + String(reg.stdout || reg.erro || '').replace(/(\/rest\/\d+\/)[A-Za-z0-9_-]{6,}/g, '$1[segredo]'));
  process.exit(ruins ? 1 : 0);
})();
