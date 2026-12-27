'use strict';
// Tela "ajuda": os nomes de botões, abas e campos citados no passo a passo ([[Assim]]) existem de verdade nas telas, os tópicos
// cobrem todo o menu e cada guia só vai para perfil que abre a tela.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const TELAS = path.join(__dirname, '..', 'public', 'telas');
const base = fs.readFileSync(path.join(__dirname, '..', 'public', 'base.js'), 'utf8');
function topicos() {
  let achados = null;
  const DX = { H: () => '', ui: {}, css() {}, form() {}, acao() {}, tela: (n, o) => { achados = o.topicos; } };
  vm.runInNewContext(fs.readFileSync(path.join(TELAS, 'ajuda.js'), 'utf8'), { DX });
  return JSON.parse(JSON.stringify(achados));
}
const T = topicos();
const trechoMenu = base.slice(base.indexOf('const MENU = ['), base.indexOf('let eu = null;'));
const MENU = [...trechoMenu.matchAll(/rota: '([^']+)', rotulo: '([^']+)'/g)].map((m) => ({ rota: m[1], rotulo: m[2] }));
// Em que arquivo mora a tela de uma rota (#followup está em funil.js, #simulacao em ia.js).
const arquivos = fs.readdirSync(TELAS).filter((n) => n.endsWith('.js') && n !== 'ajuda.js');
const FONTE = Object.fromEntries(arquivos.map((n) => [n.slice(0, -3), fs.readFileSync(path.join(TELAS, n), 'utf8')]));
const arquivoDa = (rota) => Object.keys(FONTE).find((n) => new RegExp(`DX\\.tela\\('${rota}'`).test(FONTE[n]));

test('ajuda: todo item do menu tem o seu passo a passo', () => {
  assert.ok(MENU.length >= 18, 'o menu foi lido');
  const cobertas = new Set(T.map((t) => t.rota));
  assert.deepEqual(MENU.filter((m) => m.rota !== 'ajuda' && !cobertas.has(m.rota)).map((m) => m.rota), []);
  assert.deepEqual(T.filter((t) => t.rota && !MENU.some((m) => m.rota === t.rota)).map((t) => t.id), [], 'nenhum tópico aponta para tela que não existe');
  assert.equal(new Set(T.map((t) => t.id)).size, T.length, 'nenhum id repetido');
});

test('ajuda: cada nome entre [[ ]] existe na tela do tópico', () => {
  const faltam = [];
  for (const t of T) {
    const fontes = [t.rota && arquivoDa(t.rota), ...(t.usa || [])].filter(Boolean).map((n) => { assert.ok(FONTE[n], `${t.id}: ${n}`); return FONTE[n]; });
    if (!t.rota) fontes.push(base);
    for (const g of t.guias) for (const p of [...g.passos, g.obs || '']) {
      assert.equal((p.match(/\[\[/g) || []).length, (p.match(/\]\]/g) || []).length, `${t.id}: colchetes de "${p}"`);
      for (const [, nome] of p.matchAll(/\[\[([^\]]+)\]\]/g)) {
        if (MENU.some((m) => m.rotulo === nome)) continue;
        if (!fontes.some((f) => f.includes(nome))) faltam.push(`${t.id} · ${g.t}: ${nome}`);
      }
    }
  }
  assert.deepEqual(faltam, []);
});

test('ajuda: guias com título e passos, e só letras de perfil conhecidas', () => {
  for (const t of T) {
    assert.ok(t.titulo && t.resumo && t.grupo && t.guias.length, t.id);
    assert.match(t.quem || 'D', /^[DTAFVC]+$/);
    for (const g of t.guias) {
      assert.ok(g.t && g.passos.length && g.passos.every((p) => p.length > 10), `${t.id}: ${g.t}`);
      assert.match(g.quem || 'D', /^[DTAFVC]+$/, `${t.id}: ${g.t}`);
    }
  }
});
