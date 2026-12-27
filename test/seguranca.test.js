'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), zlib = require('zlib'), { spawn } = require('child_process');
const { createAuth, hashSenha } = require('../lib/auth'), { lerZip, criarZip } = require('../lib/zip'), F = require('../lib/fin');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sg-')), SENHA = 'SenhaTeste123';
const novoAuth = async () => { const a = createAuth({ dir: tmp(), env: { ADMIN_USER: 'raiz', ADMIN_HASH: await hashSenha(SENHA) } }), r = await a.login({ usuario: 'raiz', senha: SENHA }); return { a, r }; };
const pede = (a, token, pathname = '/api/auth/me', method = 'GET') => a.porteiro({ method, pathname, headers: { authorization: `Bearer ${token}` } });

test('sair encerra a sessão e as renovações dela, sem derrubar outro aparelho', async () => {
  const { a, r } = await novoAuth(), outra = await a.login({ usuario: 'raiz', senha: SENHA }), g = pede(a, r.token), renovado = a.emiteToken(g.user, g.sid);
  a.encerrar(g.sid); assert.equal(pede(a, r.token).status, 401); assert.equal(pede(a, renovado).status, 401); assert.ok(pede(a, outra.token).user);
});
test('erros de senha de um estranho não trancam quem usa aparelho conhecido, que tem limite próprio', async () => {
  const { a, r } = await novoAuth(), erra = (extra, ip) => a.login({ usuario: 'raiz', senha: 'x', ...extra }, ip).catch(e => e.status); assert.ok(r.aparelho);
  for (let i = 0; i < 5; i++) assert.equal(await erra({}, 'a' + i), 401);
  assert.equal(await a.login({ usuario: 'raiz', senha: SENHA }, 'b').catch(e => e.status), 429); assert.equal(await a.login({ usuario: 'raiz', senha: SENHA, aparelho: r.aparelho + 'x' }, 'c').catch(e => e.status), 429);
  assert.ok((await a.login({ usuario: 'raiz', senha: SENHA, aparelho: r.aparelho }, 'd')).token);
  for (let i = 0; i < 5; i++) assert.equal(await erra({ aparelho: r.aparelho }, 'e' + i), 401); assert.equal(await erra({ aparelho: r.aparelho }, 'f'), 429);
});
test('cobrança no cartão exige a área Contas', async () => {
  const { a } = await novoAuth(), t = async (id, perfil, areas) => { a.liberarBitrix({ bitrixId: id, nome: 'Pessoa', perfil, areas }); return (await a.entrarBitrix({ id })).token; };
  const sem = await t('1', 'financeiro', ['rotulagem']), com = await t('2', 'financeiro', ['rotulagem', 'contas']), cons = await t('3', 'operacional', ['rotulagem', 'contas']);
  for (const [m, p] of [['POST', '/api/dem/rotulagem/negocios/R1/cobranca'], ['DELETE', '/api/dem/rotulagem/negocios/R1/cobranca'], ['GET', '/api/dem/empresas-fatura']]) { assert.equal(pede(a, sem, p, m).status, 403); assert.equal(pede(a, cons, p, m).status, 403); assert.ok(pede(a, com, p, m).user); }
  assert.ok(pede(a, sem, '/api/dem/rotulagem/negocios/R1').user);
});
test('ZIP: recusa arquivo que explode ao descompactar; CSV: texto não vira fórmula', () => {
  const c = zlib.deflateRawSync(Buffer.alloc(5e7)), lh = Buffer.alloc(31), cd = [], N = 200; lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(1, 26);
  for (let i = 0; i < N; i++) { const h = Buffer.alloc(47); h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(8, 10); h.writeUInt32LE(c.length, 20); h.writeUInt16LE(1, 28); cd.push(h); }
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(N, 10); e.writeUInt32LE(31 + c.length, 16);
  assert.throws(() => lerZip(Buffer.concat([lh, c, ...cd, e])), x => x.status === 400 && /grande demais/.test(x.message)); assert.equal(lerZip(criarZip([{ nome: 'a.xml', dados: Buffer.from('oi') }]))[0].dados.toString(), 'oi');
  assert.equal(F.csv({ colunas: ['a'], linhas: [['=1+1'], ['@x'], ['-1.234,56'], [-10.5], ['+5511']] }), "a\n'=1+1\n'@x\n-1.234,56\n-10,5\n+5511");
});
test('servidor: endereço malformado não derruba, limite resiste a X-Forwarded-For falso e dados ficam privados', async () => {
  const dir = tmp(), porta = 20000 + Math.floor(Math.random() * 20000); fs.writeFileSync(path.join(dir, 'financeiro.json'), '{}', { mode: 0o644 });
  const p = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { PATH: process.env.PATH, PORT: String(porta), DATA_DIR: dir, VIBE_API_KEY: 'x' }, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    await new Promise(r => p.stdout.once('data', r)); const cru = l => new Promise((r, n) => { const s = net.connect(porta, '127.0.0.1', () => s.write(`${l} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`)); let o = ''; s.on('data', d => o += d); s.on('end', () => r(o)); s.on('error', n); });
    assert.match(await cru('GET //'), /^HTTP\/1.1 400/); assert.match(await cru('GET http://['), /^HTTP\/1.1 400/); assert.match(await cru('GET /health'), /^HTTP\/1.1 200/);
    const st = []; for (let i = 0; i < 62; i++) st.push((await fetch(`http://127.0.0.1:${porta}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${i}, 7.7.7.7` }, body: '{"usuario":"n","senha":"x"}' })).status);
    assert.equal(st[59], 401); assert.equal(st[60], 429); for (const f of ['financeiro.json', 'state.json']) assert.equal(fs.statSync(path.join(dir, f)).mode & 0o077, 0);
  } finally { p.kill(); }
});
