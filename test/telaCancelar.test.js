'use strict';
// Cancelar fecha a janela e não pode enviar o formulário (um botão sem type="button" dentro do form envia).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
test('nenhum botão Cancelar/Voltar/Fechar envia formulário', () => {
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'public')).filter(x => x.endsWith('.html'))) for (const m of fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').matchAll(/<button([^>]*)value="cancel"([^>]*)>/g)) assert.match(m[1] + m[2], /type="button"/, `${f}: ${m[0]}`);
});
