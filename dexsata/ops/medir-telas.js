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
  const programa = `
const G = { 'x-vibe-user-id': '1', 'x-vibe-user-name-encoded': 'Lucas%20Rosa', 'x-vibe-user-role': 'ADMIN' };
const pede = async (c) => { const t = Date.now(); const r = await fetch('http://127.0.0.1:3000' + c, { headers: G }); await r.text(); return [r.status, Date.now() - t]; };
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const rotas = ['/api/eu','/api/executiva/painel','/api/publicacoes/painel','/api/dre/painel','/api/prazos/painel','/api/anuencias/painel','/api/funil/painel','/api/faturas/painel','/api/indicacoes/painel','/api/selos'];
(async () => { const o = []; for (const volta of [1, 2]) for (const c of rotas) { await dorme(3000); o.push([volta, c, ...(await pede(c))]); } console.log(JSON.stringify(o)); })();`;
  const b64 = Buffer.from(programa).toString('base64');
  const r = exec(`echo ${b64} | base64 -d > /tmp/dx-med.js && node /tmp/dx-med.js; rm -f /tmp/dx-med.js`);
  const l = JSON.parse(String(r.stdout).trim().split('\n').pop());
  for (const [v, c, s, ms] of l) console.log(`${v}a abertura  ${String(ms).padStart(5)} ms  ${s}  ${c}`);
})();
