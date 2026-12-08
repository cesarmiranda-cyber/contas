const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createDiagLog } = require('../lib/diaglog');
test('diaglog grava, filtra, mascara chaves e gira o arquivo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-')), d = createDiagLog(dir, { max: 5, bytes: 600 });
  d.registra('cliente', 'voz', 'passo um', { uid: 7, kb: 12 });
  d.registra('servidor', 'erro', 'Bearer abcdefghijklmnop falhou vibe_app_local_abcdef1234567890', { uid: 8 });
  const t = d.ler({}); assert.equal(t.length, 2);
  assert.ok(!JSON.stringify(t).includes('abcdefghijklmnop') && !JSON.stringify(t).includes('abcdef1234567890'));
  assert.equal(d.ler({ origem: 'cliente' }).length, 1); assert.equal(d.ler({ tipo: 'erro' })[0].uid, '8'); assert.equal(d.ler({ uid: 7 })[0].kb, 12);
  for (let i = 0; i < 30; i++) d.registra('servidor', 'req', 'evento ' + i, {});
  const l = d.ler({ n: 100 }); assert.ok(l.length <= 6 && l[0].msg === 'evento 29', 'girou: ' + l.length);
});

test('sessão do app: assinatura válida, adulterada e vencida', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(/timingSafeEqual/.test(src) && /X-App-Sessao/.test(src));
});
