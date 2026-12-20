'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const L = require('../lib/laudoPdf');
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', n));

test('laudo em português: leitor próprio (sem pdftotext) extrai lote, datas, CAS e composição', () => {
  const r = L.interpretar(L.viaProprio(fx('laudo-creatina.pdf')));
  assert.equal(r.lote, 'CR2410087'); assert.equal(r.fab, '2026-10-15'); assert.equal(r.val, '2028-10-31'); assert.equal(r.cas, '6020-87-7'); assert.match(r.fabricante, /Creapure/);
  assert.match(r.comp, /Sódio=2 mg/); assert.match(r.comp, /Proteínas=0 g/); assert.doesNotMatch(r.comp, /Umidade/);
});
test('laudo em inglês (fontes Identity-H): lote, datas, kJ→kcal, g→mg', () => {
  for (const texto of [L.viaProprio(fx('laudo-taurina.pdf')), L.textoDoPdf(fx('laudo-taurina.pdf'))]) {
    const r = L.interpretar(texto);
    assert.equal(r.lote, 'TA-77123'); assert.equal(r.fab, '2026-10-15'); assert.equal(r.val, '2029-10-31'); assert.match(r.comp, /kcal=380/); assert.match(r.comp, /Proteínas=85,2 g/); assert.match(r.comp, /Sódio=2 mg/);   // 0.002 g = 2 mg
  }
});
test('datas e associação do laudo à matéria-prima', () => {
  assert.equal(L.dataIso('15 de outubro de 2028'), '2028-10-15'); assert.equal(L.dataIso('Out/2028', true), '2028-10-31'); assert.equal(L.dataIso('15-Oct-2026'), '2026-10-15');
  const t = L.viaProprio(fx('laudo-creatina.pdf')), its = [{ materiaPrima: 'Taurina' }, { materiaPrima: 'Creatina monohidratada' }];
  assert.equal(L.casar(t, 'x.pdf', its).materiaPrima, 'Creatina monohidratada'); assert.equal(L.casar('texto sem nada', 'x.pdf', its), null);
  assert.throws(() => L.textoDoPdf(Buffer.from('não sou pdf')), /não é um PDF/);
});
