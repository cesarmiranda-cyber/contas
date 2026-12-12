'use strict';
// Banco SQLite do app (node:sqlite, sem dependências). No Vibe o arquivo fica em VIBE_DB_PATH (/data/app.db),
// em modo WAL e com a conexão aberta durante toda a vida do processo, como a plataforma exige.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS parceiras (
  id INTEGER PRIMARY KEY, codigo TEXT UNIQUE, nome TEXT NOT NULL, cnpj TEXT, pacote_valor REAL DEFAULT 0,
  dia_vencimento INTEGER DEFAULT 10, fin_email TEXT, fin_whatsapp TEXT, status TEXT DEFAULT 'ativa',
  termos_em TEXT, termos_vencem TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT, perfil TEXT NOT NULL, parceira_id INTEGER REFERENCES parceiras(id),
  oab TEXT, ativo INTEGER DEFAULT 1, avisos TEXT DEFAULT '{}', criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS convites (
  codigo TEXT PRIMARY KEY, perfil TEXT NOT NULL, parceira_id INTEGER, nome TEXT, criado_por TEXT, criado TEXT NOT NULL,
  expira TEXT NOT NULL, usado_por TEXT, usado_em TEXT
);
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, doc TEXT NOT NULL UNIQUE, telefone TEXT, email TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS casos (
  id INTEGER PRIMARY KEY, numero TEXT UNIQUE, cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  parceira_id INTEGER REFERENCES parceiras(id), tese TEXT NOT NULL, origem TEXT NOT NULL, status TEXT NOT NULL,
  advogado_id TEXT, comercial_id TEXT, criado_por TEXT, procedimento TEXT, resumo TEXT, urgente INTEGER DEFAULT 0,
  processo_num TEXT, tribunal TEXT, reu TEXT, fase TEXT, fase_detalhe TEXT, situacao TEXT DEFAULT 'ativo', resultado TEXT,
  encerramento TEXT, orcamento_valor REAL, orcamento_status TEXT, caso_pai INTEGER, dados TEXT DEFAULT '{}',
  enviado_em TEXT, anuencia_em TEXT, anuencia_resp TEXT, ia_msg1_em TEXT, ia_humano TEXT, distribuido_em TEXT, aceite_em TEXT,
  protocolo_limite TEXT, protocolo_em TEXT, movimentado_em TEXT, criado TEXT NOT NULL, atualizado TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS casos_parceira ON casos(parceira_id, status);
CREATE INDEX IF NOT EXISTS casos_adv ON casos(advogado_id, status);
CREATE INDEX IF NOT EXISTS casos_cliente ON casos(cliente_id);

CREATE TABLE IF NOT EXISTS documentos (
  id INTEGER PRIMARY KEY, caso_id INTEGER REFERENCES casos(id), cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  item TEXT, nome TEXT NOT NULL, arquivo TEXT, tamanho INTEGER DEFAULT 0, mime TEXT, status TEXT NOT NULL,
  justificativa TEXT, categoria TEXT NOT NULL, ref_tipo TEXT, ref_id INTEGER, enviado_por TEXT, criado TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS docs_caso ON documentos(caso_id);
CREATE INDEX IF NOT EXISTS docs_cliente ON documentos(cliente_id);

CREATE TABLE IF NOT EXISTS aceites (
  id INTEGER PRIMARY KEY, caso_id INTEGER, parceira_id INTEGER, usuario_id TEXT NOT NULL, termo TEXT NOT NULL, ip TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prazos (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL REFERENCES casos(id), tipo TEXT NOT NULL, nivel TEXT DEFAULT 'N2',
  prioridade TEXT DEFAULT 'P2', advogado_id TEXT, inicio TEXT, data_interna TEXT, data_fatal TEXT, status TEXT NOT NULL,
  ciencia_em TEXT, cumprido_em TEXT, sem_protocolo TEXT, revisao TEXT, revisao_nota TEXT, reagendamentos INTEGER DEFAULT 0,
  publicacao_id INTEGER, auto INTEGER DEFAULT 0, criado_por TEXT, criado TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prazos_adv ON prazos(advogado_id, status);
CREATE TABLE IF NOT EXISTS prazos_parceira (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL REFERENCES casos(id), prazo_id INTEGER, titulo TEXT NOT NULL, pedido TEXT,
  itens TEXT DEFAULT '[]', vence TEXT NOT NULL, fatal TEXT, status TEXT NOT NULL, ciencia_em TEXT, ciencia_por TEXT,
  conclusao TEXT, motivo TEXT, tentativas TEXT DEFAULT '[]', info TEXT, termo_risco TEXT, decisao TEXT, decisao_nota TEXT,
  recusas INTEGER DEFAULT 0, mais_prazo TEXT, concluido_em TEXT, baixado_em TEXT, criado_por TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS publicacoes (
  id INTEGER PRIMARY KEY, fonte TEXT, data TEXT, processo_num TEXT, caso_id INTEGER, texto TEXT NOT NULL,
  sugestao TEXT DEFAULT '{}', status TEXT NOT NULL, prazo_id INTEGER, tratado_por TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS consultas (
  id INTEGER PRIMARY KEY, prazo_id INTEGER, caso_id INTEGER NOT NULL, autor_id TEXT NOT NULL, texto TEXT NOT NULL,
  resposta TEXT, respondido_por TEXT, respondido_em TEXT, status TEXT NOT NULL, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mensagens (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL, autor_id TEXT NOT NULL, autor_nome TEXT, lado TEXT NOT NULL,
  interno INTEGER DEFAULT 0, texto TEXT NOT NULL, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chamados (
  id INTEGER PRIMARY KEY, numero TEXT UNIQUE, parceira_id INTEGER NOT NULL, autor_id TEXT NOT NULL, destino TEXT NOT NULL,
  caso_id INTEGER, assunto TEXT NOT NULL, status TEXT NOT NULL, responsavel_id TEXT, respondido_em TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chamado_msgs (
  id INTEGER PRIMARY KEY, chamado_id INTEGER NOT NULL, autor_id TEXT NOT NULL, autor_nome TEXT, lado TEXT NOT NULL, texto TEXT NOT NULL, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS monitorados (
  id INTEGER PRIMARY KEY, parceira_id INTEGER NOT NULL, tipo TEXT NOT NULL, doc TEXT NOT NULL, nome TEXT, papel TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS achados (
  id INTEGER PRIMARY KEY, parceira_id INTEGER NOT NULL, monitorado_id INTEGER, contra TEXT, processo_num TEXT NOT NULL, autor TEXT,
  acao TEXT, vara TEXT, prazo_estimado TEXT, status TEXT NOT NULL, caso_id INTEGER, nota TEXT, captado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS faturas (
  id INTEGER PRIMARY KEY, parceira_id INTEGER NOT NULL, competencia TEXT NOT NULL, tipo TEXT NOT NULL, descricao TEXT NOT NULL,
  caso_id INTEGER, valor REAL NOT NULL, vencimento TEXT NOT NULL, status TEXT NOT NULL, pago_em TEXT, valor_pago REAL,
  asaas_id TEXT, link TEXT, lembretes TEXT DEFAULT '[]', criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lancamentos (
  id INTEGER PRIMARY KEY, data TEXT NOT NULL, tipo TEXT NOT NULL, categoria TEXT NOT NULL, descricao TEXT NOT NULL, favorecido TEXT,
  valor REAL NOT NULL, situacao TEXT NOT NULL, recorrencia TEXT, origem TEXT, origem_id INTEGER, criado_por TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS followups (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL, quando TEXT NOT NULL, oque TEXT NOT NULL, detalhe TEXT, responsavel TEXT,
  canal TEXT, auto INTEGER DEFAULT 0, status TEXT NOT NULL, feito_em TEXT, feito_por TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS acordos (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL, reclamada TEXT, valor_total REAL NOT NULL, n_parcelas INTEGER NOT NULL,
  pct_honorarios REAL NOT NULL, criado_por TEXT, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parcelas (
  id INTEGER PRIMARY KEY, acordo_id INTEGER NOT NULL REFERENCES acordos(id), n INTEGER NOT NULL, vencimento TEXT NOT NULL,
  valor REAL NOT NULL, status TEXT NOT NULL, recebido_em TEXT, repasse_em TEXT, repasse_doc INTEGER
);
CREATE TABLE IF NOT EXISTS ia_msgs (
  id INTEGER PRIMARY KEY, caso_id INTEGER NOT NULL, ia TEXT NOT NULL, de TEXT NOT NULL, texto TEXT NOT NULL, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agenda (
  id INTEGER PRIMARY KEY, usuario_id TEXT NOT NULL, data TEXT NOT NULL, hora TEXT, titulo TEXT NOT NULL, detalhe TEXT, tipo TEXT NOT NULL, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS avisos (
  id INTEGER PRIMARY KEY, autor_id TEXT, autor_nome TEXT, alvo TEXT, texto TEXT NOT NULL, ativo INTEGER DEFAULT 1, criado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS acervo (
  id INTEGER PRIMARY KEY, classe TEXT NOT NULL, titulo TEXT NOT NULL, tribunal TEXT, tese TEXT, peca TEXT, banco TEXT,
  relevancia TEXT, link TEXT, versao TEXT, usos INTEGER DEFAULT 0, atualizado_por TEXT, criado TEXT NOT NULL
);
-- Histórico e auditoria: só inserção. Os gatilhos abaixo impedem alterar ou apagar qualquer registro.
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY, caso_id INTEGER, cliente_id INTEGER, parceira_id INTEGER, usuario_id TEXT, usuario_nome TEXT,
  tipo TEXT NOT NULL, titulo TEXT NOT NULL, texto TEXT, visivel TEXT DEFAULT 'todos', ip TEXT, criado TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS eventos_caso ON eventos(caso_id, id);
CREATE TRIGGER IF NOT EXISTS eventos_sem_update BEFORE UPDATE ON eventos BEGIN SELECT RAISE(ABORT, 'O histórico não pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS eventos_sem_delete BEFORE DELETE ON eventos BEGIN SELECT RAISE(ABORT, 'O histórico não pode ser apagado'); END;
CREATE TRIGGER IF NOT EXISTS aceites_sem_update BEFORE UPDATE ON aceites BEGIN SELECT RAISE(ABORT, 'Aceites não podem ser alterados'); END;
CREATE TRIGGER IF NOT EXISTS aceites_sem_delete BEFORE DELETE ON aceites BEGIN SELECT RAISE(ABORT, 'Aceites não podem ser apagados'); END;
`;

function abrir(arquivo) {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  const cache = new Map();
  const st = sql => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const limpa = a => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? +v : v));
  const api = {
    raw: db,
    all: (sql, ...a) => st(sql).all(...limpa(a)),
    get: (sql, ...a) => st(sql).get(...limpa(a)),
    run: (sql, ...a) => st(sql).run(...limpa(a)),
    // INSERT a partir de um objeto; devolve o id.
    ins(tabela, obj) {
      const k = Object.keys(obj).filter(c => obj[c] !== undefined);
      const r = st(`INSERT INTO ${tabela} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...limpa(k.map(c => obj[c])));
      return Number(r.lastInsertRowid);
    },
    upd(tabela, id, obj) {
      const k = Object.keys(obj).filter(c => obj[c] !== undefined);
      if (!k.length) return;
      st(`UPDATE ${tabela} SET ${k.map(c => `${c}=?`).join(',')} WHERE id=?`).run(...limpa(k.map(c => obj[c])), id);
    },
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    cfg(k, padrao) { const r = st('SELECT v FROM config WHERE k=?').get(k); if (!r) return padrao; try { return JSON.parse(r.v); } catch { return padrao; } },
    setCfg(k, v) { st('INSERT INTO config (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)); },
    // Numeração sequencial por prefixo (SOL-2026-0001, CH-0001, PRC-0001).
    seq(nome) { const n = (api.cfg(`seq:${nome}`, 0) || 0) + 1; api.setCfg(`seq:${nome}`, n); return n; },
  };
  return api;
}
module.exports = { abrir };
