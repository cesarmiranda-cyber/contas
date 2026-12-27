'use strict';
// O servidor iniciado como em produção (node crm/server.js): sem DX_DEMO=1 não há dados de exemplo — nem chave na tela, nem no servidor.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function subir(t, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-prod-'));
  const { DX_BITRIX_WEBHOOK, DX_DEMO, DX_PORTAL_URL, ...limpo } = process.env;
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...limpo, PORT: '0', DX_DATA_DIR: dir, ...env } });
  t.after(() => { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  const porta = await new Promise((ok, nao) => {
    let s = '';
    p.stdout.on('data', (d) => { s += d; const m = /na porta (\d+)/.exec(s); if (m) ok(m[1]); });
    p.on('exit', () => nao(new Error('o servidor não subiu')));
  });
  const G = { 'x-vibe-user-id': '1', 'x-vibe-user-name-encoded': 'Diretora', 'x-vibe-user-role': 'ADMIN' };
  return (h) => fetch(`http://127.0.0.1:${porta}/api/eu`, { headers: { ...G, ...h } });
}

test('produção: sem DX_DEMO a chave de exemplo não aparece e o pedido de exemplo é recusado', async (t) => {
  const eu = await subir(t, {});
  const r = await eu({});
  assert.equal(r.status, 200);
  assert.equal((await r.json()).podeDemo, false);
  assert.equal((await eu({ 'x-dx-demo': '1' })).status, 503);
});
test('desenvolvimento: DX_DEMO=1 liga o modo de exemplo', async (t) => {
  assert.equal((await (await (await subir(t, { DX_DEMO: '1' }))({})).json()).podeDemo, true);
});
