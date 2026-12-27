'use strict';
// Cópia de segurança diária do banco (Portal e CRM): o arquivo inteiro em <pasta do banco>/copias/<prefixo>-AAAA-MM-DD.db, só as mais
// novas. A cópia nasce com outro nome, é conferida e só então vale. Banco em memória não tem o que copiar: null.
const fs = require('node:fs'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function criar(bd, caminho, prefixo) {
  const emArquivo = !!caminho && caminho !== ':memory:', pasta = emArquivo ? path.join(path.dirname(path.resolve(caminho)), 'copias') : '';
  const NOME = new RegExp(`^${prefixo}-(\\d{4}-\\d{2}-\\d{2})\\.db$`);
  function copias() {
    if (!emArquivo || !fs.existsSync(pasta)) return [];
    return fs.readdirSync(pasta).filter((n) => NOME.test(n)).sort().reverse().map((nome) => {
      const st = fs.statSync(path.join(pasta, nome));
      return { nome, dia: NOME.exec(nome)[1], tamanho: st.size, em: st.mtime.toISOString() };
    });
  }
  function copiar(dia, guardar = 7) {
    if (!emArquivo) return null;
    const nome = `${prefixo}-${dia}.db`, provisorio = path.join(pasta, 'em-andamento.tmp');
    if (!NOME.test(nome)) throw new Error('Cópia do banco: dia inválido.');
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    fs.rmSync(provisorio, { force: true });
    bd.prepare('VACUUM INTO ?').run(provisorio);
    fs.chmodSync(provisorio, 0o600);
    let ok = false;
    const c = new DatabaseSync(provisorio, { readOnly: true });
    try { ok = c.prepare('PRAGMA integrity_check').get().integrity_check === 'ok'; } finally { c.close(); }
    if (!ok) { fs.rmSync(provisorio, { force: true }); throw new Error('Cópia do banco: não passou na conferência.'); }
    fs.renameSync(provisorio, path.join(pasta, nome));
    for (const velha of copias().slice(guardar)) fs.rmSync(path.join(pasta, velha.nome), { force: true });
    return copias().find((x) => x.nome === nome);
  }
  // Só o nome que está na lista: texto do pedido nunca vira caminho.
  function ler(nome) {
    const c = copias().find((x) => x.nome === nome);
    return c ? { nome: c.nome, bytes: fs.readFileSync(path.join(pasta, c.nome)) } : null;
  }
  return { copiar, copias, ler };
}
module.exports = { criar };
