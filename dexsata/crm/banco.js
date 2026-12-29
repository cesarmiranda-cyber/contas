'use strict';
// Banco SQLite do CRM DEXSATA (node:sqlite, sem dependências): esquema completo da seção 6 do contrato e ajudantes.
// O arquivo de produção (/opt/data/dexsata/crm.db) nasceu na v0.1.0, com colaboradores e auditoria já preenchidos:
// aqui só se acrescenta (tabela, coluna, índice, gatilho). Nada é recriado nem apagado.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// colaboradores (mais atua_advogado) e auditoria: mesmas colunas da v0.1.0 (o CREATE não toca na tabela que já existe).
// NOT NULL só onde vazio nunca faz sentido: o SQLite não deixa tirar essa restrição depois sem refazer a tabela.
const TABELAS = `
CREATE TABLE IF NOT EXISTS colaboradores (
  bitrix_id TEXT PRIMARY KEY, nome TEXT NOT NULL, perfil TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL, criado_por TEXT NOT NULL, alterado_em TEXT, atua_advogado INTEGER NOT NULL DEFAULT 0,
  perfil_acesso TEXT NOT NULL DEFAULT '', ajustes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS perfis_acesso (
  id TEXT PRIMARY KEY NOT NULL, nome TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '', base TEXT NOT NULL, telas TEXT NOT NULL DEFAULT '{}',
  criado_em TEXT NOT NULL, criado_por TEXT NOT NULL, alterado_em TEXT
);
CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, quem_id TEXT NOT NULL, quem_nome TEXT NOT NULL,
  acao TEXT NOT NULL, alvo TEXT, detalhe TEXT
);
CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY NOT NULL, v TEXT);
CREATE TABLE IF NOT EXISTS prazos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER, funil TEXT, cliente TEXT, processo TEXT, parceira TEXT, tese TEXT,
  tipo TEXT, nivel TEXT, prioridade TEXT, auto INTEGER NOT NULL DEFAULT 0, advogado_id TEXT, advogado_nome TEXT,
  inicio TEXT, data_interna TEXT, data_fatal TEXT, status TEXT NOT NULL DEFAULT 'aberto',
  ciencia_em TEXT, cumprido_em TEXT, protocolo_arquivo INTEGER, protocolo_nome TEXT, sem_protocolo TEXT,
  revisao TEXT NOT NULL DEFAULT '', revisao_arquivo INTEGER, revisao_nome TEXT, revisao_nota TEXT, revisao_em TEXT, revisao_por TEXT,
  reagendamentos INTEGER NOT NULL DEFAULT 0, publicacao_id INTEGER, tarefa_id INTEGER, minutos INTEGER, criado_por TEXT, criado_em TEXT
);
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER, prazo_id INTEGER, quando TEXT NOT NULL, quem_id TEXT, quem_nome TEXT,
  tipo TEXT, titulo TEXT, texto TEXT
);
CREATE TABLE IF NOT EXISTS consultas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, prazo_id INTEGER, caso_id INTEGER, autor_id TEXT, autor_nome TEXT, assunto TEXT,
  status TEXT NOT NULL DEFAULT 'aguardando', criado_em TEXT, fechado_em TEXT
);
CREATE TABLE IF NOT EXISTS consulta_msgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, consulta_id INTEGER NOT NULL REFERENCES consultas(id), autor_id TEXT, autor_nome TEXT,
  texto TEXT, quando TEXT
);
CREATE TABLE IF NOT EXISTS avisos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, autor_id TEXT, autor_nome TEXT, alvo TEXT, texto TEXT, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT
);
CREATE TABLE IF NOT EXISTS agenda (
  id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id TEXT, data TEXT, hora TEXT, titulo TEXT, detalhe TEXT, tipo TEXT,
  duracao_min INTEGER, caso_id INTEGER, criado_em TEXT
);
CREATE TABLE IF NOT EXISTS followups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER, cliente TEXT, quando TEXT, oque TEXT, detalhe TEXT,
  responsavel_id TEXT, responsavel_nome TEXT, canal TEXT, auto INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'aberto', feito_em TEXT, feito_por TEXT, criado_em TEXT, tarefa_id INTEGER, tarefa_sinal TEXT
);
CREATE TABLE IF NOT EXISTS providencias (chave TEXT PRIMARY KEY NOT NULL, feito_em TEXT, feito_por_id TEXT, feito_por_nome TEXT, nota TEXT);
CREATE TABLE IF NOT EXISTS tempos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id TEXT, data TEXT, categoria TEXT, prazo_id INTEGER, minutos INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS anexos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, negocio_id INTEGER, arquivo_id INTEGER, nome TEXT, tamanho INTEGER,
  criado_em TEXT, criado_por TEXT
);
CREATE TABLE IF NOT EXISTS ia_conversas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER, ia TEXT, cliente TEXT, telefone TEXT, estado TEXT NOT NULL DEFAULT 'ativa',
  aguarda_desde TEXT, assumida_por_id TEXT, assumida_por_nome TEXT, assumida_em TEXT, atualizado_em TEXT
);
CREATE TABLE IF NOT EXISTS ia_mensagens (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id INTEGER NOT NULL REFERENCES ia_conversas(id), de TEXT, texto TEXT, quando TEXT
);
`;

// Os gatilhos da auditoria têm os nomes da v0.1.0, para o banco de produção não ficar com dois pares.
const INDICES_E_GATILHOS = `
CREATE TABLE IF NOT EXISTS recusas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER NOT NULL, numero TEXT, cliente TEXT, empresa_id INTEGER, empresa TEXT, valor INTEGER,
  recusado_em TEXT NOT NULL, motivo TEXT NOT NULL, detalhe TEXT, followup_id INTEGER, responsavel_id TEXT, responsavel_nome TEXT,
  situacao TEXT NOT NULL DEFAULT 'aberta', decidido_em TEXT, decidido_por_id TEXT, decidido_por_nome TEXT, nota TEXT, criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prazos_advogado ON prazos(advogado_id, status, data_interna);
CREATE INDEX IF NOT EXISTS prazos_caso ON prazos(caso_id);
CREATE INDEX IF NOT EXISTS eventos_caso ON eventos(caso_id);
CREATE INDEX IF NOT EXISTS eventos_prazo ON eventos(prazo_id);
CREATE INDEX IF NOT EXISTS consultas_status ON consultas(status);
CREATE INDEX IF NOT EXISTS consultas_prazo ON consultas(prazo_id);
CREATE INDEX IF NOT EXISTS consulta_msgs_consulta ON consulta_msgs(consulta_id);
CREATE INDEX IF NOT EXISTS agenda_usuario ON agenda(usuario_id, data);
CREATE INDEX IF NOT EXISTS followups_status ON followups(status, quando);
CREATE INDEX IF NOT EXISTS followups_caso ON followups(caso_id);
CREATE INDEX IF NOT EXISTS auditoria_alvo ON auditoria(alvo, acao);
CREATE INDEX IF NOT EXISTS tempos_usuario ON tempos(usuario_id, data);
CREATE INDEX IF NOT EXISTS anexos_negocio ON anexos(negocio_id);
CREATE INDEX IF NOT EXISTS ia_mensagens_conversa ON ia_mensagens(conversa_id);
CREATE INDEX IF NOT EXISTS tempos_prazo ON tempos(prazo_id);
CREATE INDEX IF NOT EXISTS auditoria_quando ON auditoria(quando);
CREATE INDEX IF NOT EXISTS prazos_publicacao ON prazos(publicacao_id);
CREATE INDEX IF NOT EXISTS followups_responsavel ON followups(responsavel_id, quando);
CREATE INDEX IF NOT EXISTS recusas_situacao ON recusas(situacao, recusado_em);
CREATE UNIQUE INDEX IF NOT EXISTS recusas_caso_em ON recusas(caso_id, recusado_em);
CREATE TRIGGER IF NOT EXISTS auditoria_sem_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria é somente inclusão'); END;
CREATE TRIGGER IF NOT EXISTS auditoria_sem_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria é somente inclusão'); END;
CREATE TRIGGER IF NOT EXISTS eventos_sem_update BEFORE UPDATE ON eventos BEGIN SELECT RAISE(ABORT, 'eventos é somente inclusão'); END;
CREATE TRIGGER IF NOT EXISTS eventos_sem_delete BEFORE DELETE ON eventos BEGIN SELECT RAISE(ABORT, 'eventos é somente inclusão'); END;
`;

const NOME = /^[a-z][a-z0-9_]*$/;
const SO_DADOS = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'WITH']);

// Índice do primeiro caractere de sql, a partir de i, que não é espaço nem comentário (nem ";", quando pedido).
function pular(sql, i, pontoVirgula) {
  for (;;) {
    const c = sql[i];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f' || (pontoVirgula && c === ';')) i++;
    else if (c === '-' && sql[i + 1] === '-') { const fim = sql.indexOf('\n', i); if (fim < 0) return sql.length; i = fim + 1; }
    else if (c === '/' && sql[i + 1] === '*') { const fim = sql.indexOf('*/', i + 2); if (fim < 0) return sql.length; i = fim + 2; }
    else return i;
  }
}

// Cria o que falta. Coluna nova numa tabela que já existe entra por ALTER TABLE, comparando o banco com o esquema acima:
// assim um arquivo antigo nunca fica para trás e nada depende de alguém lembrar de escrever a migração.
function atualizar(bd) {
  const modelo = new DatabaseSync(':memory:');
  try {
    bd.exec('BEGIN IMMEDIATE');
    bd.exec(TABELAS);
    modelo.exec(TABELAS);
    const colunas = (b, tabela) => b.prepare('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?)').all(tabela);
    for (const { name: tabela } of modelo.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
      const tem = new Set(colunas(bd, tabela).map((c) => c.name));
      const referencias = new Map(modelo.prepare('SELECT "from", "table", "to" FROM pragma_foreign_key_list(?)').all(tabela).map((r) => [r.from, r]));
      for (const c of colunas(modelo, tabela)) {
        if (tem.has(c.name)) continue;
        if (c.pk || (c.notnull && c.dflt_value === null)) throw new Error(`Banco: ${tabela}.${c.name} não pode ser acrescentada a um banco que já existe (coluna nova tem de aceitar vazio ou ter valor padrão).`);
        const r = referencias.get(c.name);
        bd.exec(`ALTER TABLE "${tabela}" ADD COLUMN "${c.name}" ${c.type}${c.notnull ? ' NOT NULL' : ''}${c.dflt_value === null ? '' : ` DEFAULT ${c.dflt_value}`}${r ? ` REFERENCES "${r.table}"("${r.to}")` : ''}`);
      }
    }
    bd.exec(INDICES_E_GATILHOS);
    bd.exec('COMMIT');
  } catch (e) {
    if (bd.isTransaction !== false) bd.exec('ROLLBACK');
    throw e;
  } finally {
    modelo.close();
  }
}

const objetoSimples = (v) => v !== null && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));

// O node:sqlite grava todo número do JavaScript como real: 905 numa coluna de texto vira '905.0' e a busca por '905' não acha.
// Inteiro vai como inteiro. Data, objeto, NaN e undefined seriam gravados como vazio sem aviso: aqui são erro de quem chamou.
function valor(v, onde) {
  if (v === null || typeof v === 'string' || typeof v === 'bigint' || v instanceof Uint8Array) return v;
  if (typeof v === 'boolean') return v ? 1n : 0n;
  if (typeof v === 'number' && Number.isFinite(v)) return Number.isSafeInteger(v) ? BigInt(v) : v;
  const tipo = v === undefined ? 'undefined' : typeof v === 'number' ? String(v) : v instanceof Date ? 'Date' : Array.isArray(v) ? 'array' : typeof v;
  throw new TypeError(`Banco: o valor de ${onde} (${tipo}) não pode ser gravado; converta para texto ou número.`);
}
// Como no node:sqlite: um objeto simples no primeiro lugar são parâmetros com nome ($nome); o resto vai na ordem dos "?".
const parametros = (a) => a.map((v, i) => (i === 0 && objetoSimples(v)
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x, /^[$:@]/.test(k) ? k : `$${k}`)]))
  : valor(v, `parâmetro ${i + 1}`)));
const linha = (l) => (l === undefined ? undefined : { ...l });

// O banco guarda dados de clientes (CPF, contratos, valores): só o usuário do app lê e grava. Pasta criada aqui nasce 700;
// pasta que já existia fica como está (pode ser de outros, como /tmp). O arquivo nasce 600 antes de o SQLite abrir (o -wal e o
// -shm nascem com as permissões dele) e, se já existia aberto para todos (o da v0.1.0), é fechado na abertura, com o -wal e o -shm.
function soDoDono(arquivo) {
  try {
    const st = fs.statSync(arquivo);
    if (st.isFile() && (st.mode & 0o777) !== 0o600) fs.chmodSync(arquivo, 0o600);
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(`${new Date().toISOString()} Banco: não consegui deixar ${path.basename(arquivo)} só para o dono (${e.code || e.message}).`);
  }
}
function prepararArquivo(caminho) {
  fs.mkdirSync(path.dirname(path.resolve(caminho)), { recursive: true, mode: 0o700 });
  // 'wx': só cria se não existe. Abrir e fechar o arquivo de um banco já em uso derrubaria as travas do SQLite neste processo.
  try { fs.closeSync(fs.openSync(caminho, 'wx', 0o600)); } catch (e) { if (e.code !== 'EEXIST') throw e; }
}

function abrir(caminho) {
  if (typeof caminho !== 'string' || !caminho) throw new TypeError('Banco.abrir: informe o caminho do arquivo ou ":memory:".');
  const emArquivo = caminho !== ':memory:';
  if (emArquivo) prepararArquivo(caminho);
  const bd = new DatabaseSync(caminho);
  try {
    // recursive_triggers: sem ele, INSERT OR REPLACE apaga a linha antiga sem disparar o gatilho que protege auditoria e eventos.
    bd.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');
    if (emArquivo) bd.exec('PRAGMA journal_mode = WAL;');
    atualizar(bd);
    if (emArquivo) for (const fim of ['', '-wal', '-shm']) soDoDono(`${caminho}${fim}`);
  } catch (e) {
    bd.close();
    throw e;
  }

  let aberto = true, nivel = 0;
  const esquemas = new Map();

  // Tabela e colunas de verdade (PRAGMA table_info), lidas uma vez por tabela. É contra isto que ins e upd conferem os nomes.
  function esquemaDe(tabela) {
    if (typeof tabela !== 'string' || !NOME.test(tabela) || tabela.startsWith('sqlite_')) throw new Error(`Banco: nome de tabela inválido (${String(tabela).slice(0, 40)}).`);
    let e = esquemas.get(tabela);
    if (!e) {
      const colunas = bd.prepare('SELECT name, type, pk FROM pragma_table_info(?)').all(tabela);
      if (!colunas.length || !bd.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela)) throw new Error(`Banco: a tabela ${tabela} não existe.`);
      const chaves = colunas.filter((c) => c.pk);
      if (chaves.length !== 1) throw new Error(`Banco: a tabela ${tabela} não tem chave simples.`);
      e = { colunas: new Set(colunas.map((c) => c.name)), chave: chaves[0].name, chaveInteira: chaves[0].type.toUpperCase() === 'INTEGER' };
      esquemas.set(tabela, e);
    }
    return e;
  }
  // Pares [coluna, valor] de um objeto; undefined é "não informado" e fica de fora. Coluna que não existe é erro, nunca vira SQL.
  function campos(tabela, e, obj) {
    if (!objetoSimples(obj)) throw new TypeError(`Banco: os campos de ${tabela} têm de vir num objeto.`);
    const pares = [];
    for (const [coluna, v] of Object.entries(obj)) {
      if (!e.colunas.has(coluna)) throw new Error(`Banco: a tabela ${tabela} não tem a coluna ${JSON.stringify(coluna).slice(0, 60)}.`);
      if (v !== undefined) pares.push([coluna, valor(v, `${tabela}.${coluna}`)]);
    }
    return pares;
  }

  // Módulo só lê e grava dados: o esquema é deste arquivo, transação é só pelo tx, e PRAGMA/ATTACH/DROP não passam
  // (um DROP TRIGGER desfaria a proteção do histórico). Uma instrução por chamada: o SQLite ignoraria o resto calado.
  function preparar(sql) {
    const inicio = typeof sql === 'string' ? pular(sql, 0, false) : 0;
    const palavra = typeof sql === 'string' ? (/^[A-Za-z]+/.exec(sql.slice(inicio, inicio + 12)) || [''])[0].toUpperCase() : '';
    if (!SO_DADOS.has(palavra)) throw new Error('Banco: all, get e run só aceitam SELECT, INSERT, UPDATE e DELETE.');
    const s = bd.prepare(sql);
    const fonte = s.sourceSQL;
    if (typeof fonte === 'string' && sql.startsWith(fonte) && pular(sql, fonte.length, true) < sql.length) throw new Error('Banco: uma instrução por chamada.');
    return s;
  }
  const all = (sql, ...a) => preparar(sql).all(...parametros(a)).map(linha);
  const get = (sql, ...a) => linha(preparar(sql).get(...parametros(a)));
  function run(sql, ...a) {
    const r = preparar(sql).run(...parametros(a));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  function ins(tabela, obj) {
    const e = esquemaDe(tabela), pares = campos(tabela, e, obj);
    if (!pares.length) throw new Error(`Banco: ins em ${tabela} sem nenhum campo.`);
    const chave = pares.find(([c]) => c === e.chave);
    if (!e.chaveInteira && (!chave || chave[1] === null || chave[1] === '')) throw new Error(`Banco: ins em ${tabela} exige a chave (${e.chave}).`);
    const r = bd.prepare(`INSERT INTO "${tabela}" (${pares.map(([c]) => `"${c}"`).join(', ')}) VALUES (${pares.map(() => '?').join(', ')})`).run(...pares.map(([, v]) => v));
    if (e.chaveInteira) return Number(r.lastInsertRowid);
    return typeof chave[1] === 'bigint' ? String(chave[1]) : chave[1];       // a chave como ficou gravada (905 → '905')
  }
  // Devolve 1 se a linha existe (e ficou com os valores pedidos) ou 0 se não há linha com essa chave.
  function upd(tabela, id, obj) {
    const e = esquemaDe(tabela), pares = campos(tabela, e, obj);
    if (id === null || id === undefined || id === '') throw new TypeError(`Banco: upd em ${tabela} sem a chave da linha.`);
    if (pares.some(([c]) => c === e.chave)) throw new Error(`Banco: upd não troca a chave (${tabela}.${e.chave}).`);
    const chave = valor(id, `${tabela}.${e.chave}`);
    if (!pares.length) return bd.prepare(`SELECT 1 AS ok FROM "${tabela}" WHERE "${e.chave}" = ?`).get(chave) ? 1 : 0;
    const r = bd.prepare(`UPDATE "${tabela}" SET ${pares.map(([c]) => `"${c}" = ?`).join(', ')} WHERE "${e.chave}" = ?`).run(...pares.map(([, v]) => v), chave);
    return Number(r.changes);
  }

  function desfazer(ponto) {
    if (bd.isTransaction === false) return;      // erro grave: o SQLite já desfez tudo sozinho
    bd.exec(ponto ? `ROLLBACK TO ${ponto}; RELEASE ${ponto}` : 'ROLLBACK');
  }
  // Tudo ou nada. tx dentro de tx vira SAVEPOINT: o de dentro falha sozinho se quem chamou tratar o erro.
  // A função é síncrona de propósito: a conexão é uma só, e o que outro pedido gravasse durante um await entraria
  // (e cairia) na mesma transação. Leia do Bitrix24 antes; grave dentro do tx.
  function tx(fn) {
    if (typeof fn !== 'function') throw new TypeError('Banco: tx espera uma função.');
    const meu = nivel, ponto = meu ? `dx_${meu}` : '';
    bd.exec(ponto ? `SAVEPOINT ${ponto}` : 'BEGIN IMMEDIATE');
    nivel = meu + 1;
    try {
      const r = fn();
      if (r && typeof r.then === 'function') {
        r.then(null, () => {});                  // a recusa abaixo já é o erro; a promessa abandonada não pode derrubar o processo
        throw new TypeError('Banco: tx não aceita função assíncrona (await dentro da transação).');
      }
      bd.exec(ponto ? `RELEASE ${ponto}` : 'COMMIT');
      nivel = meu;
      return r;
    } catch (e) {
      nivel = meu;
      try { desfazer(ponto); } catch (falha) { falha.cause = e; throw falha; }
      throw e;
    }
  }

  // Cópia de segurança do arquivo (lib/copia.js): quem copia é a rotina perfis.copia, uma vez por dia.
  const { copiar, copias, ler: lerCopia } = require('../lib/copia').criar(bd, caminho, 'crm');

  function fechar() {
    if (!aberto) return;
    aberto = false;
    bd.close();
  }

  return { all, get, run, ins, upd, tx, copiar, copias, lerCopia, fechar };
}

module.exports = { abrir };
