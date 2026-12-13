'use strict';
// CRM DEXSATA — módulo "acervo": #acervo/<classe>, o acervo de jurisprudências (PDF) e de modelos de peça (Word).
// O acervo é a pasta Acervo do Drive do Bitrix24, com uma subpasta por tese (a categoria). Quem tem o módulo "acervo" lista
// e baixa; quem o edita (diretoria e coordenação técnica) também envia e apaga. Tudo passa por D.acervo.
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro } = D;

const CLASSES = {
  jurisprudencias: { nome: 'Jurisprudências', formato: 'PDF' },
  modelos: { nome: 'Modelos de peça', formato: 'Word (.docx)' },
};
const COM_ARQUIVO = 14_500_000;
const MOSTRAR = 500;
// Na consulta, "-" escolhe os arquivos soltos na raiz da pasta, fora de uma subpasta de tese.
const RAIZ = '-';

function classeDe(v) {
  if (typeof v !== 'string' || !Object.hasOwn(CLASSES, v)) throw new Erro(400, 'Acervo: escolha jurisprudências ou modelos.');
  return v;
}
function idDe(v, rotulo) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
const CONTROLE = /[\u0000-\u001F\u007F]/g;
function linhaDe(v, rotulo, max) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new Erro(400, `${rotulo}: texto inválido.`);
  const t = v.replace(CONTROLE, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > max) throw new Erro(400, `${rotulo}: no máximo ${max} caracteres.`);
  return t;
}
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const palavras = (t) => norm(t).split(/[^a-z0-9%]+/).filter((p) => p.length >= 2);
const TESES = Object.values(R.TESES).map((t) => t.nome);

async function listar(ctx) {
  const classe = classeDe(ctx.q.get('classe') || 'jurisprudencias');
  const busca = linhaDe(ctx.q.get('busca'), 'Busca', 80), categoria = linhaDe(ctx.q.get('categoria'), 'Tese', 80);
  const todos = await D.acervo.listar(ctx, CLASSES[classe].nome);
  const conta = new Map();
  for (const a of todos) conta.set(a.categoria, (conta.get(a.categoria) || 0) + 1);
  const categorias = [...conta].map(([nome, n]) => ({ id: nome || RAIZ, nome: nome || 'Sem tese', n })).sort((a, b) => (a.id === RAIZ) - (b.id === RAIZ) || a.nome.localeCompare(b.nome));
  const termos = palavras(busca);
  const achados = todos.filter((a) => (!categoria || (categoria === RAIZ ? !a.categoria : a.categoria === categoria))
    && termos.every((p) => norm(`${a.nome} ${a.categoria}`).includes(p)));
  achados.sort((a, b) => String(b.em || '').localeCompare(String(a.em || '')) || a.nome.localeCompare(b.nome));
  const podeEditar = R.pode(ctx.u.perfil, 'acervo', 'editar');
  return {
    classe, nome: CLASSES[classe].nome, formato: CLASSES[classe].formato, total: todos.length, categorias, busca, categoria,
    encontrados: achados.length, itens: achados.slice(0, MOSTRAR), limite: MOSTRAR,
    podeEditar, categoriasDeEnvio: podeEditar ? [...new Set([...TESES, ...categorias.filter((c) => c.id !== RAIZ).map((c) => c.nome)])] : [],
  };
}

module.exports = (app) => {
  // Lista uma classe do acervo, com busca e filtro por tese. Só lê.
  app.get('/api/acervo/listar', { modulo: 'acervo' }, listar);

  app.get('/api/acervo/baixar', { modulo: 'acervo' }, async (ctx) => {
    const classe = classeDe(ctx.q.get('classe'));
    return { arquivo: await D.acervo.baixar(ctx, CLASSES[classe].nome, idDe(ctx.q.get('arquivo'), 'Arquivo')) };
  });

  // Envio: jurisprudência em PDF, modelo em Word, sempre na subpasta de uma tese (as do CRM ou as que já existem no acervo).
  app.post('/api/acervo/enviar', { modulo: 'acervo', acao: 'editar', corpoMax: COM_ARQUIVO }, async (ctx) => {
    const c = ctx.corpo, classe = classeDe(c.classe), nome = CLASSES[classe].nome;
    const categoria = linhaDe(c.categoria, 'Tese', 80);
    if (!c.arquivo || typeof c.arquivo !== 'object' || typeof c.arquivo.nome !== 'string' || typeof c.arquivo.base64 !== 'string') throw new Erro(400, 'Arquivo: anexe o arquivo.');
    if (!TESES.includes(categoria)) {
      const existentes = new Set((await D.acervo.listar(ctx, nome)).map((a) => a.categoria).filter(Boolean));
      if (!existentes.has(categoria)) throw new Erro(400, 'Tese: escolha uma das opções.');
    }
    const f = await D.acervo.enviar(ctx, nome, categoria, c.arquivo.nome, c.arquivo.base64);
    return { ok: true, arquivo: f };
  });

  app.post('/api/acervo/apagar', { modulo: 'acervo', acao: 'editar' }, async (ctx) => {
    const classe = classeDe(ctx.corpo.classe);
    const r = await D.acervo.apagar(ctx, CLASSES[classe].nome, idDe(ctx.corpo.arquivo, 'Arquivo'));
    return { ok: true, nome: r.nome };
  });
};
