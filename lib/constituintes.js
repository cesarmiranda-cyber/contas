'use strict';
// Base de constituintes autorizados em suplementos (painel da Anvisa, IN 28/2018). Atualizada por scripts/anvisaBI.js.
const D = require('./dadosConstituintes.json');
const chave = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const VAZIO = /^(nao ha requisitos adicionais|nao foi aprovada alegacao.*|)$/;
const SEM_PREF = c => c.replace(/^((aminoacidos?|l|d|dl) )+/, '');
let idx = null;
function indice() { if (idx) return idx; idx = D.constituintes.map(c => ({ c, k: chave(c.nome), s: SEM_PREF(chave(c.nome)) })); return idx; }
const pub = (c, confianca) => ({ nome: c.nome, cas: c.cas, categoria: c.categoria, funcao: c.funcao, especificacoes: c.especificacoes, alegacoes: c.alegacoes, rotulagem: c.rotulagem, outras: c.outras, rotulagemExigida: !VAZIO.test(chave(c.rotulagem)), confianca });
// busca por texto: todas as palavras digitadas precisam aparecer no nome
function buscar(texto, max = 12) {
  const q = chave(texto); if (q.length < 3) return []; const ws = q.split(' ').filter(w => w.length > 1), qs = SEM_PREF(q);
  const r = [];
  for (const e of indice()) {
    let p = 0;
    if (e.k === q || e.s === qs) p = 100; else if (e.k.startsWith(q) || (qs.length >= 4 && e.s.startsWith(qs))) p = 70; else if (ws.length && ws.every(w => e.k.includes(w))) p = 40 - Math.min(20, e.k.length / 10);
    if (p) r.push({ p, e });
  }
  return r.sort((a, b) => b.p - a.p).slice(0, max).map(x => pub(x.e.c, x.p));
}
// melhor correspondência “segura” para um nome de matéria-prima/ativo (nome igual ou iniciando pelo texto); senão null
function melhor(texto) { const r = buscar(texto, 30); if (!r.length) return null; if (r[0].confianca >= 100) return r[0]; const f = r.filter(x => x.confianca >= 70); return f.length === 1 ? f[0] : null; }
module.exports = { buscar, melhor, total: () => D.constituintes.length, baixadoEm: D.baixadoEm, fonte: D.fonte };
