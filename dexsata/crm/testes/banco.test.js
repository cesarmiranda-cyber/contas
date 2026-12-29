'use strict';
// Testes do banco do CRM (crm/banco.js): esquema da seção 6, compatibilidade com o arquivo da v0.1.0,
// histórico que só aceita inclusão, conferência de nomes em ins/upd, transações e ajustes da conexão.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const Banco = require('../banco');

const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-banco-'));
after(() => fs.rmSync(PASTA, { recursive: true, force: true }));
let serie = 0;
const arquivoNovo = () => path.join(PASTA, `b${++serie}.db`);

// Seção 6 do contrato, escrita aqui de novo de propósito: se o esquema do banco.js mudar sem o contrato, o teste acusa.
const ESQUEMA = {
  colaboradores: ['bitrix_id', 'nome', 'perfil', 'ativo', 'criado_em', 'criado_por', 'alterado_em', 'atua_advogado', 'perfil_acesso', 'ajustes'],
  perfis_acesso: ['id', 'nome', 'descricao', 'base', 'telas', 'criado_em', 'criado_por', 'alterado_em'],
  auditoria: ['id', 'quando', 'quem_id', 'quem_nome', 'acao', 'alvo', 'detalhe'],
  config: ['k', 'v'],
  prazos: ['id', 'caso_id', 'funil', 'cliente', 'processo', 'parceira', 'tese', 'tipo', 'nivel', 'prioridade', 'auto', 'advogado_id', 'advogado_nome',
    'inicio', 'data_interna', 'data_fatal', 'status', 'ciencia_em', 'cumprido_em', 'protocolo_arquivo', 'protocolo_nome', 'sem_protocolo',
    'revisao', 'revisao_arquivo', 'revisao_nome', 'revisao_nota', 'revisao_em', 'revisao_por',
    'reagendamentos', 'publicacao_id', 'tarefa_id', 'minutos', 'criado_por', 'criado_em'],
  eventos: ['id', 'caso_id', 'prazo_id', 'quando', 'quem_id', 'quem_nome', 'tipo', 'titulo', 'texto'],
  consultas: ['id', 'prazo_id', 'caso_id', 'autor_id', 'autor_nome', 'assunto', 'status', 'criado_em', 'fechado_em'],
  consulta_msgs: ['id', 'consulta_id', 'autor_id', 'autor_nome', 'texto', 'quando'],
  avisos: ['id', 'autor_id', 'autor_nome', 'alvo', 'texto', 'ativo', 'criado_em'],
  agenda: ['id', 'usuario_id', 'data', 'hora', 'titulo', 'detalhe', 'tipo', 'duracao_min', 'caso_id', 'criado_em'],
  followups: ['id', 'caso_id', 'cliente', 'quando', 'oque', 'detalhe', 'responsavel_id', 'responsavel_nome', 'canal', 'auto', 'status', 'feito_em', 'feito_por', 'criado_em', 'tarefa_id', 'tarefa_sinal'],
  providencias: ['chave', 'feito_em', 'feito_por_id', 'feito_por_nome', 'nota'],
  tempos: ['id', 'usuario_id', 'data', 'categoria', 'prazo_id', 'minutos'],
  anexos: ['id', 'tipo', 'negocio_id', 'arquivo_id', 'nome', 'tamanho', 'criado_em', 'criado_por'],
  ia_conversas: ['id', 'caso_id', 'ia', 'cliente', 'telefone', 'estado', 'aguarda_desde', 'assumida_por_id', 'assumida_por_nome', 'assumida_em', 'atualizado_em'],
  ia_mensagens: ['id', 'conversa_id', 'de', 'texto', 'quando'],
  recusas: ['id', 'caso_id', 'numero', 'cliente', 'empresa_id', 'empresa', 'valor', 'recusado_em', 'motivo', 'detalhe', 'followup_id', 'responsavel_id', 'responsavel_nome',
    'situacao', 'decidido_em', 'decidido_por_id', 'decidido_por_nome', 'nota', 'criado_em'],
};
// Colunas que o contrato marca como INT (e as chaves "id").
const INTEIRAS = {
  colaboradores: ['ativo', 'atua_advogado'],
  auditoria: ['id'],
  prazos: ['id', 'caso_id', 'auto', 'protocolo_arquivo', 'revisao_arquivo', 'reagendamentos', 'publicacao_id', 'tarefa_id', 'minutos'],
  eventos: ['id', 'caso_id', 'prazo_id'],
  consultas: ['id', 'prazo_id', 'caso_id'],
  consulta_msgs: ['id', 'consulta_id'],
  avisos: ['id', 'ativo'],
  agenda: ['id', 'duracao_min', 'caso_id'],
  followups: ['id', 'caso_id', 'auto', 'tarefa_id'],
  tempos: ['id', 'prazo_id', 'minutos'],
  anexos: ['id', 'negocio_id', 'arquivo_id', 'tamanho'],
  ia_conversas: ['id', 'caso_id'],
  ia_mensagens: ['id', 'conversa_id'],
  recusas: ['id', 'caso_id', 'empresa_id', 'valor', 'followup_id'],
};

// O esquema que a v0.1.0 cria em produção, copiado de crm/server.js daquela versão.
const ESQUEMA_V010 = `
  PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS colaboradores (
    bitrix_id TEXT PRIMARY KEY, nome TEXT NOT NULL, perfil TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1,
    criado_em TEXT NOT NULL, criado_por TEXT NOT NULL, alterado_em TEXT
  );
  CREATE TABLE IF NOT EXISTS auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, quem_id TEXT NOT NULL, quem_nome TEXT NOT NULL,
    acao TEXT NOT NULL, alvo TEXT, detalhe TEXT
  );
  CREATE TRIGGER IF NOT EXISTS auditoria_sem_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria é somente inclusão'); END;
  CREATE TRIGGER IF NOT EXISTS auditoria_sem_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'auditoria é somente inclusão'); END;
`;

const tabelasDe = (db) => db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((l) => l.name);
const colunasDe = (db, tabela) => db.all('SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(?)', tabela);
const indiceDe = (db, nome) => db.all('SELECT name FROM pragma_index_info(?) ORDER BY seqno', nome).map((l) => l.name);
// Leitura direta do arquivo, sem passar pelo banco.js (para conferir o que ficou gravado de verdade).
function cru(arquivo, fn) {
  const bd = new DatabaseSync(arquivo);
  try { return fn(bd); } finally { bd.close(); }
}
const linhas = (bd, sql) => bd.prepare(sql).all().map((l) => ({ ...l }));
function comBanco(fn) {
  const db = Banco.abrir(':memory:');
  try { return fn(db); } finally { db.fechar(); }
}

// ---------- esquema ----------

test('esquema: todas as tabelas e colunas da seção 6, na ordem do contrato', () => comBanco((db) => {
  assert.deepEqual(tabelasDe(db), Object.keys(ESQUEMA).sort());
  for (const [tabela, esperadas] of Object.entries(ESQUEMA)) {
    assert.deepEqual(colunasDe(db, tabela).map((c) => c.name), esperadas, `colunas de ${tabela}`);
  }
}));

test('esquema: tipos — INT onde o contrato diz INT, texto no resto (ids de usuário são texto)', () => comBanco((db) => {
  for (const tabela of Object.keys(ESQUEMA)) {
    for (const c of colunasDe(db, tabela)) {
      const esperado = (INTEIRAS[tabela] || []).includes(c.name) ? 'INTEGER' : 'TEXT';
      assert.equal(c.type, esperado, `${tabela}.${c.name}`);
    }
  }
}));

test('esquema: chaves — texto em colaboradores, config e providencias; id que cresce sozinho nas outras', () => comBanco((db) => {
  const chaves = { colaboradores: 'bitrix_id', config: 'k', providencias: 'chave' };
  for (const tabela of Object.keys(ESQUEMA)) {
    const pk = colunasDe(db, tabela).filter((c) => c.pk);
    assert.deepEqual(pk.map((c) => c.name), [chaves[tabela] || 'id'], `chave de ${tabela}`);
  }
  // AUTOINCREMENT: id de linha apagada não volta a ser usado (o histórico e os links não trocam de dono).
  const a = db.ins('avisos', { texto: 'um' });
  db.run('DELETE FROM avisos WHERE id = ?', a);
  assert.equal(db.ins('avisos', { texto: 'dois' }), a + 1);
}));

test('esquema: valores padrão dos campos de situação', () => comBanco((db) => {
  const p = db.get('SELECT * FROM prazos WHERE id = ?', db.ins('prazos', { cliente: 'Fulano' }));
  assert.deepEqual([p.status, p.revisao, p.auto, p.reagendamentos, p.minutos, p.funil], ['aberto', '', 0, 0, null, null]);
  assert.equal(db.get('SELECT status FROM consultas WHERE id = ?', db.ins('consultas', { assunto: 'x' })).status, 'aguardando');
  assert.equal(db.get('SELECT ativo FROM avisos WHERE id = ?', db.ins('avisos', { texto: 'x' })).ativo, 1);
  const f = db.get('SELECT status, auto FROM followups WHERE id = ?', db.ins('followups', { cliente: 'x' }));
  assert.deepEqual(f, { status: 'aberto', auto: 0 });
  assert.equal(db.get('SELECT minutos FROM tempos WHERE id = ?', db.ins('tempos', { usuario_id: '905' })).minutos, 0);
  assert.equal(db.get('SELECT estado FROM ia_conversas WHERE id = ?', db.ins('ia_conversas', { cliente: 'x' })).estado, 'ativa');
  db.ins('colaboradores', { bitrix_id: '77', nome: 'N', perfil: 'advogado', criado_em: 'a', criado_por: '1' });
  assert.equal(db.get('SELECT ativo FROM colaboradores WHERE bitrix_id = ?', '77').ativo, 1);
}));

test('esquema: índices pedidos para as listas', () => comBanco((db) => {
  const esperados = {
    prazos_advogado: ['advogado_id', 'status', 'data_interna'],
    prazos_caso: ['caso_id'],
    eventos_caso: ['caso_id'],
    followups_status: ['status', 'quando'],
    consultas_status: ['status'],
    tempos_usuario: ['usuario_id', 'data'],
    ia_mensagens_conversa: ['conversa_id'],
  };
  for (const [nome, colunas] of Object.entries(esperados)) assert.deepEqual(indiceDe(db, nome), colunas, nome);
}));

// Os follow-ups são lidos por caso (funil, trabalhista, rotina de follow-ups: D.followups.listar com casoId): índice em caso_id.
test('esquema: followups(caso_id) tem índice, e a leitura por caso usa ele', () => {
  comBanco((db) => {
    const lista = db.all("SELECT name FROM pragma_index_list('followups') ORDER BY name").map((l) => l.name);
    assert.ok(lista.includes('followups_caso'), lista.join(', '));
    assert.deepEqual(indiceDe(db, 'followups_caso'), ['caso_id']);
  });
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  const plano = cru(arquivo, (bd) => linhas(bd, 'EXPLAIN QUERY PLAN SELECT id FROM followups WHERE caso_id = 1003 ORDER BY quando, id'));
  assert.match(plano.map((l) => l.detail).join(' | '), /USING (COVERING )?INDEX followups_caso/);
});

test('migração: banco antigo, sem o índice de followups(caso_id), abre, ganha o índice e guarda os follow-ups', () => {
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  cru(arquivo, (bd) => {
    bd.exec('DROP INDEX IF EXISTS followups_caso');                 // como ficou o arquivo antes deste índice existir
    const ins = bd.prepare("INSERT INTO followups (caso_id, cliente, quando, oque, responsavel_id, status, criado_em) VALUES (?, ?, ?, 'Ligar', '906', 'aberto', ?)");
    ins.run(1003, 'Carla M. Ribeiro', '2026-12-15', '2026-12-14T12:00:00.000Z');
    ins.run(1004, 'Rui T. Campos', '2026-12-16', '2026-12-14T12:00:00.000Z');
  });
  assert.deepEqual(cru(arquivo, (bd) => linhas(bd, "SELECT name FROM pragma_index_list('followups') WHERE name = 'followups_caso'")), [], 'o arquivo antigo não tinha o índice');
  const db = Banco.abrir(arquivo);
  try {
    assert.deepEqual(indiceDe(db, 'followups_caso'), ['caso_id']);
    assert.deepEqual(db.all('SELECT caso_id, cliente FROM followups ORDER BY id'), [{ caso_id: 1003, cliente: 'Carla M. Ribeiro' }, { caso_id: 1004, cliente: 'Rui T. Campos' }]);
  } finally {
    db.fechar();
  }
  assert.deepEqual(cru(arquivo, (bd) => linhas(bd, "SELECT name FROM pragma_index_list('followups') WHERE name = 'followups_caso'")), [{ name: 'followups_caso' }], 'o índice ficou no arquivo');
});

// A auditoria é lida por alvo (histórico do caso, chamados, mensagem repetida em #anuencias e #ia, avisos à advogada em
// acordos), às vezes com a ação junto: índice em (alvo, acao).
test('esquema: auditoria(alvo, acao) tem índice, e a leitura por alvo (com ou sem a ação) usa ele', () => {
  comBanco((db) => assert.deepEqual(indiceDe(db, 'auditoria_alvo'), ['alvo', 'acao']));
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  for (const sql of [
    "SELECT acao, quem_nome, detalhe FROM auditoria WHERE alvo = 'caso:1003' ORDER BY id",
    "SELECT detalhe FROM auditoria WHERE acao = 'anuencias.cobrarComercial' AND alvo = 'followup:7' ORDER BY id DESC LIMIT 1",
    "SELECT alvo, MAX(quando) AS quando FROM auditoria WHERE acao IN ('acordos.avisar', 'acordos.lembrar') AND alvo IN ('fatura:1', 'fatura:2') GROUP BY alvo",
  ]) {
    const plano = cru(arquivo, (bd) => linhas(bd, 'EXPLAIN QUERY PLAN ' + sql));
    assert.match(plano.map((l) => l.detail).join(' | '), /USING (COVERING )?INDEX auditoria_alvo/, sql);
  }
});

test('migração: banco antigo, sem o índice da auditoria, abre, ganha o índice e guarda as linhas', () => {
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  cru(arquivo, (bd) => {
    bd.exec('DROP INDEX IF EXISTS auditoria_alvo');                 // como ficou o arquivo antes deste índice existir
    bd.prepare("INSERT INTO auditoria (quando, quem_id, quem_nome, acao, alvo, detalhe) VALUES ('2026-12-14T12:00:00.000Z', '901', 'Diretoria', 'perfis.mudar', 'colaborador:905', '{}')").run();
  });
  const temIndice = () => cru(arquivo, (bd) => linhas(bd, "SELECT name FROM pragma_index_list('auditoria') WHERE name = 'auditoria_alvo'"));
  assert.deepEqual(temIndice(), [], 'o arquivo antigo não tinha o índice');
  const db = Banco.abrir(arquivo);
  try {
    assert.deepEqual(indiceDe(db, 'auditoria_alvo'), ['alvo', 'acao']);
    assert.deepEqual(db.all("SELECT acao, alvo FROM auditoria WHERE alvo = 'colaborador:905'"), [{ acao: 'perfis.mudar', alvo: 'colaborador:905' }]);
  } finally {
    db.fechar();
  }
  assert.deepEqual(temIndice(), [{ name: 'auditoria_alvo' }], 'o índice ficou no arquivo');
});

// B1: o tempo lançado por prazo (índice de produtividade), a auditoria por período, o prazo de uma publicação e os follow-ups
// de quem é responsável deixam de varrer a tabela inteira.
const NOVOS = {
  tempos_prazo: ['tempos', ['prazo_id'], "SELECT COALESCE(SUM(minutos), 0) FROM tempos WHERE prazo_id = 7 AND categoria = 'peca'"],
  auditoria_quando: ['auditoria', ['quando'], "SELECT id, quando FROM auditoria WHERE quando >= '2026-12-01' ORDER BY quando DESC, id DESC LIMIT 50"],
  prazos_publicacao: ['prazos', ['publicacao_id'], "SELECT id FROM prazos WHERE publicacao_id = 1 AND status <> 'cancelado' ORDER BY id LIMIT 1"],
  followups_responsavel: ['followups', ['responsavel_id', 'quando'], "SELECT * FROM followups WHERE responsavel_id = '906' ORDER BY quando, id LIMIT 5000"],
};
test('esquema: tempos(prazo_id), auditoria(quando), prazos(publicacao_id) e followups(responsavel_id) têm índice, e as leituras usam ele', () => {
  comBanco((db) => { for (const [nome, [, colunas]] of Object.entries(NOVOS)) assert.deepEqual(indiceDe(db, nome), colunas, nome); });
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  for (const [nome, [, , sql]] of Object.entries(NOVOS)) {
    const plano = cru(arquivo, (bd) => linhas(bd, 'EXPLAIN QUERY PLAN ' + sql)).map((l) => l.detail).join(' | ');
    assert.match(plano, new RegExp(`INDEX ${nome}\\b`), `${sql} → ${plano}`);
    assert.doesNotMatch(plano, /TEMP B-TREE FOR ORDER BY/, `${sql} → ${plano}`);
  }
});

test('migração: banco antigo, sem os quatro índices novos, abre, ganha os índices e guarda as linhas', () => {
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  cru(arquivo, (bd) => {
    for (const nome of Object.keys(NOVOS)) bd.exec(`DROP INDEX IF EXISTS ${nome}`);       // como ficou o arquivo antes destes índices
    bd.prepare("INSERT INTO auditoria (quando, quem_id, quem_nome, acao, alvo, detalhe) VALUES ('2026-12-14T12:00:00.000Z', '901', 'Diretoria', 'perfis.mudar', 'colaborador:905', '{}')").run();
    bd.prepare("INSERT INTO followups (caso_id, cliente, quando, oque, responsavel_id, status, criado_em) VALUES (1003, 'Carla M. Ribeiro', '2026-12-15', 'Ligar', '906', 'aberto', '2026-12-14T12:00:00.000Z')").run();
  });
  const indices = () => cru(arquivo, (bd) => linhas(bd, `SELECT name FROM sqlite_master WHERE type = 'index' AND name IN (${Object.keys(NOVOS).map((n) => `'${n}'`).join(', ')}) ORDER BY name`)).map((l) => l.name);
  assert.deepEqual(indices(), [], 'o arquivo antigo não tinha os índices');
  const db = Banco.abrir(arquivo);
  try {
    for (const [nome, [, colunas]] of Object.entries(NOVOS)) assert.deepEqual(indiceDe(db, nome), colunas, nome);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM auditoria').n, 1);
    assert.deepEqual(db.all("SELECT cliente FROM followups WHERE responsavel_id = '906'"), [{ cliente: 'Carla M. Ribeiro' }]);
  } finally {
    db.fechar();
  }
  assert.deepEqual(indices(), Object.keys(NOVOS).sort(), 'os índices ficaram no arquivo');
});

test('esquema: a lista de "meus prazos" usa o índice, não varre a tabela', () => {
  const arquivo = arquivoNovo();
  Banco.abrir(arquivo).fechar();
  const plano = cru(arquivo, (bd) => linhas(bd, "EXPLAIN QUERY PLAN SELECT id FROM prazos WHERE advogado_id = '905' AND status = 'aberto' ORDER BY data_interna"));
  assert.match(plano.map((l) => l.detail).join(' | '), /USING (COVERING )?INDEX prazos_advogado/);
});

// ---------- compatibilidade com a v0.1.0 ----------

function criarV010(arquivo) {
  cru(arquivo, (bd) => {
    bd.exec(ESQUEMA_V010);
    const col = bd.prepare('INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por, alterado_em) VALUES (?,?,?,?,?,?,?)');
    col.run('1', 'Diretoria DEXSATA', 'diretor', 1, '2026-11-20T13:00:00.000Z', '1', null);
    col.run('14', 'Dra. Beatriz Lopes', 'advogado', 1, '2026-11-21T09:30:00.000Z', '1', '2026-12-01T10:00:00.000Z');
    col.run('27', 'Ex-colaborador', 'comercial', 0, '2026-11-22T09:30:00.000Z', '1', '2026-12-02T18:45:00.000Z');
    const aud = bd.prepare('INSERT INTO auditoria (quando, quem_id, quem_nome, acao, alvo, detalhe) VALUES (?,?,?,?,?,?)');
    aud.run('2026-11-21T09:30:00.000Z', '1', 'Diretoria DEXSATA', 'perfil.concedido', 'colaborador:14', JSON.stringify({ nome: 'Dra. Beatriz Lopes', de: null, para: 'advogado' }));
    aud.run('2026-11-22T09:30:00.000Z', '1', 'Diretoria DEXSATA', 'perfil.concedido', 'colaborador:27', JSON.stringify({ nome: 'Ex-colaborador', de: null, para: 'comercial' }));
    aud.run('2026-12-02T18:45:00.000Z', '1', 'Diretoria DEXSATA', 'perfil.bloqueado', 'colaborador:27', null);
  });
}
const retrato = (arquivo) => cru(arquivo, (bd) => ({
  colaboradores: linhas(bd, 'SELECT * FROM colaboradores ORDER BY bitrix_id'),
  auditoria: linhas(bd, 'SELECT * FROM auditoria ORDER BY id'),
  colunasColaboradores: linhas(bd, "SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info('colaboradores')"),
  colunasAuditoria: linhas(bd, "SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info('auditoria')"),
  sqlDasTabelas: linhas(bd, "SELECT name, sql FROM sqlite_master WHERE name IN ('colaboradores', 'auditoria') ORDER BY name"),
}));

test('v0.1.0: o arquivo de produção abre sem perder nada e ganha as tabelas novas', () => {
  const arquivo = arquivoNovo();
  criarV010(arquivo);
  const antes = retrato(arquivo);
  assert.equal(antes.colaboradores.length, 3);
  assert.equal(antes.auditoria.length, 3);

  const db = Banco.abrir(arquivo);
  try {
    assert.deepEqual(tabelasDe(db), Object.keys(ESQUEMA).sort(), 'tabelas novas criadas');
    assert.deepEqual(db.all('SELECT * FROM colaboradores ORDER BY bitrix_id'), antes.colaboradores.map((c) => ({ ...c, atua_advogado: 0, perfil_acesso: '', ajustes: '' })), 'ninguém vira advogado sozinho');
    assert.deepEqual(db.all('SELECT * FROM auditoria ORDER BY id'), antes.auditoria);
    assert.deepEqual(colunasDe(db, 'colaboradores').slice(0, -3), antes.colunasColaboradores, 'colaboradores só ganhou colunas no fim');
    assert.deepEqual(colunasDe(db, 'colaboradores').slice(-3).map((c) => c.name), ['atua_advogado', 'perfil_acesso', 'ajustes']);
    assert.deepEqual(colunasDe(db, 'auditoria'), antes.colunasAuditoria, 'auditoria não mudou de forma');
    // A numeração da auditoria continua de onde parou.
    const id = db.ins('auditoria', { quando: '2026-12-12T12:00:00.000Z', quem_id: '1', quem_nome: 'Diretoria DEXSATA', acao: 'teste.migracao' });
    assert.equal(id, 4);
    // O colaborador bloqueado continua bloqueado e o cadastro antigo continua sendo alterável pelos ajudantes.
    assert.equal(db.get('SELECT ativo FROM colaboradores WHERE bitrix_id = ?', '27').ativo, 0);
    assert.equal(db.upd('colaboradores', '14', { perfil: 'coord_tecnico', alterado_em: '2026-12-12T12:00:00.000Z' }), 1);
    // Um par de gatilhos só (os nomes são os da v0.1.0) e a proteção continua valendo.
    const gatilhos = db.all("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'auditoria' ORDER BY name").map((l) => l.name);
    assert.deepEqual(gatilhos, ['auditoria_sem_delete', 'auditoria_sem_update']);
    assert.throws(() => db.run('DELETE FROM auditoria WHERE id = 1'), /somente inclusão/);
    assert.throws(() => db.run("UPDATE auditoria SET acao = 'x' WHERE id = 1"), /somente inclusão/);
    assert.equal(db.get('SELECT * FROM pragma_journal_mode').journal_mode, 'wal');
  } finally {
    db.fechar();
  }

  // No arquivo, a auditoria é a mesma de antes e colaboradores só ganhou a coluna (nada foi recriado).
  const depois = retrato(arquivo), semColuna = (x) => JSON.stringify(x).replace(/, \\?"atua_advogado\\?" INTEGER NOT NULL DEFAULT 0/, '').replace(/, \\?"(perfil_acesso|ajustes)\\?" TEXT NOT NULL DEFAULT ''/g, '');
  assert.equal(semColuna(depois.sqlDasTabelas), semColuna(antes.sqlDasTabelas));
  assert.deepEqual(depois.auditoria.slice(0, 3), antes.auditoria);
});

test('v0.1.0: abrir de novo não muda nada (a atualização do esquema é repetível)', () => {
  const arquivo = arquivoNovo();
  criarV010(arquivo);
  Banco.abrir(arquivo).fechar();
  const primeira = cru(arquivo, (bd) => linhas(bd, 'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name'));
  const dados = retrato(arquivo);
  Banco.abrir(arquivo).fechar();
  Banco.abrir(arquivo).fechar();
  assert.deepEqual(cru(arquivo, (bd) => linhas(bd, 'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name')), primeira);
  assert.deepEqual(retrato(arquivo), dados);
});

test('v0.1.0: a versão antiga ainda consegue ler e gravar no arquivo já atualizado (volta atrás possível)', () => {
  const arquivo = arquivoNovo();
  criarV010(arquivo);
  Banco.abrir(arquivo).fechar();
  cru(arquivo, (bd) => {
    bd.exec(ESQUEMA_V010);                       // o que a v0.1.0 roda ao subir
    bd.prepare('INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?,?,?,1,?,?) ON CONFLICT(bitrix_id) DO UPDATE SET nome = excluded.nome, perfil = excluded.perfil, ativo = 1, alterado_em = excluded.criado_em')
      .run('14', 'Dra. Beatriz Lopes', 'financeiro', '2026-12-12T15:00:00.000Z', '1');
    bd.prepare('INSERT INTO auditoria (quando, quem_id, quem_nome, acao, alvo, detalhe) VALUES (?,?,?,?,?,?)').run('2026-12-12T15:00:00.000Z', '1', 'Diretoria DEXSATA', 'perfil.alterado', 'colaborador:14', null);
    assert.equal(bd.prepare("SELECT perfil FROM colaboradores WHERE bitrix_id = '14'").get().perfil, 'financeiro');
    assert.equal(bd.prepare('SELECT COUNT(*) AS n FROM auditoria').get().n, 4);
  });
});

test('migração aditiva: tabela antiga com menos colunas ganha as que faltam, com o padrão, e guarda as linhas', () => {
  const arquivo = arquivoNovo();
  cru(arquivo, (bd) => {
    bd.exec(`CREATE TABLE prazos (id INTEGER PRIMARY KEY AUTOINCREMENT, caso_id INTEGER, cliente TEXT, status TEXT NOT NULL DEFAULT 'aberto');
      CREATE TABLE ia_mensagens (id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id INTEGER NOT NULL, de TEXT);
      INSERT INTO prazos (caso_id, cliente, status) VALUES (7, 'Cliente antigo', 'cumprido');
      INSERT INTO ia_mensagens (conversa_id, de) VALUES (1, 'cliente');`);
  });
  const db = Banco.abrir(arquivo);
  try {
    assert.deepEqual(colunasDe(db, 'prazos').map((c) => c.name).sort(), [...ESQUEMA.prazos].sort());
    assert.deepEqual(colunasDe(db, 'ia_mensagens').map((c) => c.name).sort(), [...ESQUEMA.ia_mensagens].sort());
    const p = db.get('SELECT * FROM prazos WHERE id = 1');
    assert.deepEqual([p.caso_id, p.cliente, p.status, p.revisao, p.auto, p.reagendamentos, p.funil, p.minutos], [7, 'Cliente antigo', 'cumprido', '', 0, 0, null, null]);
    assert.deepEqual(db.get('SELECT * FROM ia_mensagens WHERE id = 1'), { id: 1, conversa_id: 1, de: 'cliente', texto: null, quando: null });
    assert.equal(db.upd('prazos', 1, { revisao: 'enviada', advogado_id: 905 }), 1);
    assert.equal(db.get('SELECT advogado_id FROM prazos WHERE id = 1').advogado_id, '905');
  } finally {
    db.fechar();
  }
});

test('migração aditiva: coluna obrigatória sem padrão não entra em tabela que já existe — erro claro e nada pela metade', () => {
  const arquivo = arquivoNovo();
  cru(arquivo, (bd) => bd.exec("CREATE TABLE consulta_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, texto TEXT); INSERT INTO consulta_msgs (texto) VALUES ('antiga');"));
  assert.throws(() => Banco.abrir(arquivo), /consulta_msgs\.consulta_id não pode ser acrescentada/);
  cru(arquivo, (bd) => {
    assert.deepEqual(linhas(bd, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"), [{ name: 'consulta_msgs' }], 'nenhuma tabela nova ficou para trás');
    assert.deepEqual(linhas(bd, 'SELECT * FROM consulta_msgs'), [{ id: 1, texto: 'antiga' }]);
  });
});

// ---------- histórico só aceita inclusão ----------

for (const tabela of ['auditoria', 'eventos']) {
  const nova = (db, n) => (tabela === 'auditoria'
    ? db.ins('auditoria', { quando: `2026-12-12T10:0${n}:00.000Z`, quem_id: '901', quem_nome: 'Diretoria', acao: `acao.${n}`, alvo: 'x', detalhe: null })
    : db.ins('eventos', { caso_id: 10, prazo_id: n, quando: `2026-12-12T10:0${n}:00.000Z`, quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'nota', titulo: `t${n}`, texto: 'x' }));
  const campo = tabela === 'auditoria' ? 'acao' : 'titulo';

  test(`${tabela}: só inclusão — UPDATE e DELETE são recusados, por qualquer caminho`, () => comBanco((db) => {
    const a = nova(db, 1), b = nova(db, 2);
    assert.deepEqual([a, b], [1, 2]);
    const antes = db.all(`SELECT * FROM ${tabela} ORDER BY id`);
    const recusa = new RegExp(`${tabela} é somente inclusão`);
    const tentativas = [
      () => db.run(`UPDATE ${tabela} SET ${campo} = 'trocado' WHERE id = ?`, a),
      () => db.run(`UPDATE ${tabela} SET ${campo} = 'trocado'`),
      () => db.run(`DELETE FROM ${tabela} WHERE id = ?`, a),
      () => db.run(`DELETE FROM ${tabela}`),
      () => db.upd(tabela, a, { [campo]: 'trocado' }),
      // Caminhos que trocam ou apagam a linha sem escrever UPDATE nem DELETE:
      () => db.run(`INSERT OR REPLACE INTO ${tabela} (id, quando, ${campo}${tabela === 'auditoria' ? ', quem_id, quem_nome' : ''}) VALUES (?, 'q', 'trocado'${tabela === 'auditoria' ? ", '1', 'n'" : ''})`, a),
      () => db.run(`REPLACE INTO ${tabela} (id, quando, ${campo}${tabela === 'auditoria' ? ', quem_id, quem_nome' : ''}) VALUES (?, 'q', 'trocado'${tabela === 'auditoria' ? ", '1', 'n'" : ''})`, a),
      () => db.run(`INSERT INTO ${tabela} (id, quando, ${campo}${tabela === 'auditoria' ? ', quem_id, quem_nome' : ''}) VALUES (?, 'q', 'trocado'${tabela === 'auditoria' ? ", '1', 'n'" : ''}) ON CONFLICT(id) DO UPDATE SET ${campo} = excluded.${campo}`, a),
      () => db.run(`UPDATE OR REPLACE ${tabela} SET id = ? WHERE id = ?`, a, b),
      () => db.tx(() => { db.run(`DELETE FROM ${tabela} WHERE id = ?`, b); }),
    ];
    for (const [i, tentar] of tentativas.entries()) assert.throws(tentar, recusa, `tentativa ${i + 1}`);
    assert.deepEqual(db.all(`SELECT * FROM ${tabela} ORDER BY id`), antes, 'nenhuma linha mudou');
    assert.equal(nova(db, 3), 3, 'incluir continua funcionando');
    assert.equal(db.get(`SELECT COUNT(*) AS n FROM ${tabela}`).n, 3);
  }));

  test(`${tabela}: os gatilhos existem com BEFORE UPDATE e BEFORE DELETE`, () => comBanco((db) => {
    const g = db.all("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? ORDER BY name", tabela);
    assert.deepEqual(g.map((x) => x.name), [`${tabela}_sem_delete`, `${tabela}_sem_update`]);
    assert.match(g[0].sql, /BEFORE DELETE ON .*RAISE\(ABORT/);
    assert.match(g[1].sql, /BEFORE UPDATE ON .*RAISE\(ABORT/);
  }));
}

test('histórico: a recusa do gatilho dentro de uma transação desfaz a transação inteira', () => comBanco((db) => {
  db.ins('eventos', { caso_id: 1, quando: 'q', titulo: 'original' });
  assert.throws(() => db.tx(() => {
    db.ins('prazos', { cliente: 'não pode ficar' });
    db.run("UPDATE eventos SET titulo = 'trocado' WHERE id = 1");
  }), /somente inclusão/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM prazos').n, 0);
  assert.equal(db.get('SELECT titulo FROM eventos WHERE id = 1').titulo, 'original');
}));

test('histórico: all/get/run não deixam derrubar os gatilhos nem mexer no esquema', () => comBanco((db) => {
  const proibidas = [
    'DROP TRIGGER auditoria_sem_delete', 'DROP TRIGGER IF EXISTS eventos_sem_update', 'DROP TABLE auditoria', 'ALTER TABLE auditoria RENAME TO a2',
    'CREATE TABLE x (a)', 'CREATE TRIGGER t BEFORE INSERT ON prazos BEGIN SELECT 1; END', 'PRAGMA recursive_triggers = OFF', 'PRAGMA foreign_keys = OFF',
    'PRAGMA writable_schema = ON', "ATTACH DATABASE ':memory:' AS outro", 'VACUUM', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT s', 'REINDEX', 'ANALYZE',
    '  -- comentário\n DROP TABLE prazos', '/* a */ PRAGMA foreign_keys = OFF', '', '   ', ';', 'EXPLAIN SELECT 1',
  ];
  for (const sql of proibidas) {
    for (const f of [db.run, db.all, db.get]) assert.throws(() => f(sql), /só aceitam SELECT, INSERT, UPDATE e DELETE/, sql);
  }
  for (const naoTexto of [null, undefined, 12, {}, ['SELECT 1']]) assert.throws(() => db.run(naoTexto), /só aceitam SELECT/);
  assert.equal(db.get('SELECT * FROM pragma_recursive_triggers').recursive_triggers, 1);
  assert.equal(db.get('SELECT * FROM pragma_foreign_keys').foreign_keys, 1);
  assert.deepEqual(tabelasDe(db), Object.keys(ESQUEMA).sort());
}));

test('all/get/run: uma instrução por chamada (a segunda seria ignorada calada pelo SQLite)', () => comBanco((db) => {
  db.ins('config', { k: 'a', v: '1' });
  const duplas = [
    "SELECT 1; DELETE FROM config", "UPDATE config SET v = '2'; DROP TABLE config", "SELECT 1;\n-- fim\nSELECT 2",
    "INSERT INTO config (k, v) VALUES ('b', '1'); INSERT INTO config (k, v) VALUES ('c', '1')",
  ];
  for (const sql of duplas) assert.throws(() => db.run(sql), /uma instrução por chamada/, sql);
  assert.deepEqual(db.all('SELECT * FROM config'), [{ k: 'a', v: '1' }], 'nem a primeira metade rodou');
  // Ponto e vírgula, espaço e comentário depois da instrução não são uma segunda instrução.
  assert.deepEqual(db.get('SELECT v FROM config WHERE k = ?; -- só isso\n  /* fim */ ;', 'a'), { v: '1' });
  assert.deepEqual(db.get("/* começo */ -- e mais\n SELECT ';' AS p"), { p: ';' });
  assert.deepEqual(db.all('WITH t(n) AS (VALUES (1), (2)) SELECT n FROM t ORDER BY n'), [{ n: 1 }, { n: 2 }]);
}));

// ---------- all / get / run ----------

test('all/get/run: formas de devolver', () => comBanco((db) => {
  const r = db.run('INSERT INTO config (k, v) VALUES (?, ?)', 'a', '1');
  assert.deepEqual(r, { changes: 1, lastInsertRowid: 1 });
  assert.equal(typeof r.changes, 'number');
  assert.deepEqual(db.run("UPDATE config SET v = '2' WHERE k = ?", 'não existe'), { changes: 0, lastInsertRowid: 1 });
  assert.equal(db.get('SELECT * FROM config WHERE k = ?', 'não existe'), undefined);
  assert.deepEqual(db.all('SELECT * FROM config WHERE k = ?', 'não existe'), []);
  const l = db.get('SELECT * FROM config WHERE k = ?', 'a');
  assert.deepEqual(l, { k: 'a', v: '1' });
  // Linha é objeto comum: serve em deepEqual, em JSON e em espalhamento sem surpresa.
  assert.equal(Object.getPrototypeOf(l), Object.prototype);
  assert.equal(Object.getPrototypeOf(db.all('SELECT * FROM config')[0]), Object.prototype);
  // Parâmetros com nome, como no node:sqlite.
  assert.deepEqual(db.get('SELECT v FROM config WHERE k = $k', { $k: 'a' }), { v: '1' });
  assert.deepEqual(db.get('SELECT v FROM config WHERE k = $k', { k: 'a' }), { v: '1' });
}));

test('valores: número inteiro entra como inteiro (905 em coluna de texto fica "905", não "905.0")', () => comBanco((db) => {
  const id = db.ins('prazos', { advogado_id: 905, caso_id: 12, minutos: 90, cliente: 'Fulano' });
  const p = db.get('SELECT advogado_id, caso_id, minutos FROM prazos WHERE id = ?', id);
  assert.deepEqual(p, { advogado_id: '905', caso_id: 12, minutos: 90 });
  // A busca acha, venha o id como número ou como texto.
  assert.equal(db.get('SELECT id FROM prazos WHERE advogado_id = ?', 905).id, id);
  assert.equal(db.get('SELECT id FROM prazos WHERE advogado_id = ?', '905').id, id);
  assert.equal(db.get('SELECT id FROM prazos WHERE id = ?', String(id)).id, id);
  assert.equal(db.get("SELECT 'colaborador:' || ? AS alvo", 905).alvo, 'colaborador:905');
  db.run('UPDATE prazos SET advogado_id = ? WHERE id = ?', 907, id);
  assert.equal(db.get('SELECT advogado_id FROM prazos WHERE id = ?', id).advogado_id, '907');
  db.upd('prazos', id, { advogado_id: 908 });
  assert.equal(db.get('SELECT advogado_id FROM prazos WHERE id = ?', id).advogado_id, '908');
  // Número com casas continua número com casas; inteiro grande cabe.
  assert.equal(db.get('SELECT ? AS v', 1.5).v, 1.5);
  assert.equal(db.get('SELECT ? AS v', 14500000).v, 14500000);
  assert.equal(db.get('SELECT ? AS v', 10n).v, 10);
  assert.equal(db.get('SELECT typeof(?) AS t', 3).t, 'integer');
  assert.equal(db.get('SELECT typeof(?) AS t', 3.25).t, 'real');
}));

test('valores: sim/não vira 1/0; undefined em ins/upd é "não informado"; o resto que não é texto nem número é erro', () => comBanco((db) => {
  const id = db.ins('avisos', { texto: 'x', ativo: false, alvo: undefined });
  assert.deepEqual(db.get('SELECT ativo, alvo FROM avisos WHERE id = ?', id), { ativo: 0, alvo: null });
  db.upd('avisos', id, { ativo: true, texto: undefined });
  assert.deepEqual(db.get('SELECT ativo, texto FROM avisos WHERE id = ?', id), { ativo: 1, texto: 'x' });
  assert.equal(db.get('SELECT ? AS v', true).v, 1);
  assert.equal(db.get('SELECT ? AS v', null).v, null);
  assert.deepEqual([...db.get('SELECT ? AS v', new Uint8Array([1, 2, 3])).v], [1, 2, 3]);

  // Estes o node:sqlite gravaria como vazio (ou recusaria com mensagem técnica): aqui o erro diz o que fazer.
  const ruins = [new Date('2026-12-12T00:00:00Z'), NaN, Infinity, -Infinity, [1], { a: 1 }, () => 1, Symbol('x'), undefined];
  for (const v of ruins) {
    assert.throws(() => db.run('INSERT INTO config (k, v) VALUES (?, ?)', 'k', v), /não pode ser gravado; converta para texto ou número/);
    assert.throws(() => db.get('SELECT ? AS a, ? AS v', 'x', v), /parâmetro 2 .*não pode ser gravado/);
  }
  // Objeto simples no primeiro lugar são parâmetros com nome (como no node:sqlite): nome que a consulta não tem é erro, não vazio.
  assert.throws(() => db.get('SELECT ? AS v', { a: 1 }), /Unknown named parameter/);
  for (const v of ruins.slice(0, -1)) {
    assert.throws(() => db.ins('config', { k: 'k', v }), /config\.v .*não pode ser gravado/);
    assert.throws(() => db.upd('avisos', id, { texto: v }), /avisos\.texto .*não pode ser gravado/);
  }
  assert.throws(() => db.get('SELECT $a AS v', { $a: new Date() }), /o valor de \$a \(Date\) não pode ser gravado/);
  assert.throws(() => db.get('SELECT $a AS v', { a: [1] }), /o valor de \$a \(array\) não pode ser gravado/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM config').n, 0);
}));

// ---------- ins / upd ----------

test('ins: devolve o id novo; em tabela de chave de texto, devolve a chave (que é obrigatória)', () => comBanco((db) => {
  assert.equal(db.ins('prazos', { cliente: 'A' }), 1);
  assert.equal(db.ins('prazos', { cliente: 'B' }), 2);
  assert.equal(db.ins('eventos', { quando: 'q', titulo: 't' }), 1);
  assert.equal(db.ins('prazos', { id: 50, cliente: 'C' }), 50);
  assert.equal(db.ins('prazos', { cliente: 'D' }), 51);
  assert.equal(db.ins('config', { k: 'prazo.dias', v: '5' }), 'prazo.dias');
  assert.equal(db.ins('providencias', { chave: 'anuencia:12:2026-12-12', nota: 'ok' }), 'anuencia:12:2026-12-12');
  assert.equal(db.ins('colaboradores', { bitrix_id: 905, nome: 'Dra. Beatriz Lopes', perfil: 'advogado', criado_em: 'q', criado_por: '901' }), '905');
  assert.equal(db.get('SELECT nome FROM colaboradores WHERE bitrix_id = ?', '905').nome, 'Dra. Beatriz Lopes');

  assert.throws(() => db.ins('config', { v: 'sem chave' }), /exige a chave \(k\)/);
  assert.throws(() => db.ins('config', { k: '', v: 'x' }), /exige a chave \(k\)/);
  assert.throws(() => db.ins('config', { k: null, v: 'x' }), /exige a chave \(k\)/);
  assert.throws(() => db.ins('providencias', { nota: 'x' }), /exige a chave \(chave\)/);
  assert.throws(() => db.ins('prazos', {}), /sem nenhum campo/);
  assert.throws(() => db.ins('prazos', { cliente: undefined }), /sem nenhum campo/);
  assert.throws(() => db.ins('config', { k: 'prazo.dias', v: '6' }), /UNIQUE|constraint/i, 'chave repetida não vira troca calada');
  assert.equal(db.get('SELECT v FROM config WHERE k = ?', 'prazo.dias').v, '5');
  for (const naoObjeto of [null, undefined, 'cliente', 5, ['cliente'], new Map([['cliente', 'x']])]) {
    assert.throws(() => db.ins('prazos', naoObjeto), /têm de vir num objeto/);
  }
}));

test('upd: muda só o pedido, devolve 1 (linha existe) ou 0, e não troca a chave', () => comBanco((db) => {
  const a = db.ins('prazos', { cliente: 'A', processo: '123', status: 'aberto' });
  const b = db.ins('prazos', { cliente: 'B', processo: '456' });
  assert.equal(db.upd('prazos', a, { status: 'cumprido', cumprido_em: '2026-12-12T10:00:00.000Z' }), 1);
  assert.deepEqual(db.get('SELECT cliente, processo, status, cumprido_em FROM prazos WHERE id = ?', a), { cliente: 'A', processo: '123', status: 'cumprido', cumprido_em: '2026-12-12T10:00:00.000Z' });
  assert.deepEqual(db.get('SELECT cliente, status, cumprido_em FROM prazos WHERE id = ?', b), { cliente: 'B', status: 'aberto', cumprido_em: null }, 'a outra linha não mudou');
  assert.equal(db.upd('prazos', 9999, { status: 'cumprido' }), 0);
  assert.equal(db.upd('prazos', String(a), { nivel: 'alto' }), 1, 'id que veio como texto (da consulta do pedido) serve');
  assert.equal(db.upd('prazos', a, { protocolo_nome: null }), 1, 'null grava vazio');
  assert.equal(db.upd('prazos', a, {}), 1, 'sem campos: diz só se a linha existe');
  assert.equal(db.upd('prazos', 9999, {}), 0);
  assert.equal(db.upd('prazos', a, { cliente: undefined }), 1);
  assert.equal(db.get('SELECT cliente FROM prazos WHERE id = ?', a).cliente, 'A');

  db.ins('config', { k: 'a', v: '1' });
  assert.equal(db.upd('config', 'a', { v: '2' }), 1);
  assert.equal(db.get('SELECT v FROM config WHERE k = ?', 'a').v, '2');
  assert.equal(db.upd('config', 'b', { v: '2' }), 0);

  assert.throws(() => db.upd('prazos', a, { id: 77 }), /não troca a chave \(prazos\.id\)/);
  assert.throws(() => db.upd('config', 'a', { k: 'z' }), /não troca a chave \(config\.k\)/);
  for (const semChave of [null, undefined, '']) assert.throws(() => db.upd('prazos', semChave, { cliente: 'x' }), /sem a chave da linha/);
  for (const chaveRuim of [{ id: 1 }, [1], NaN]) assert.throws(() => db.upd('prazos', chaveRuim, { cliente: 'x' }), /não pode ser gravado/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM prazos').n, 2);
}));

test('ins/upd: tabela que não existe ou nome que não é nome de tabela — recusa antes de virar SQL', () => comBanco((db) => {
  const a = db.ins('prazos', { cliente: 'A' });
  const inexistentes = ['clientes', 'prazo', 'usuarios', 'x'];
  for (const t of inexistentes) {
    assert.throws(() => db.ins(t, { nome: 'x' }), /a tabela \w+ não existe/, t);
    assert.throws(() => db.upd(t, 1, { nome: 'x' }), /a tabela \w+ não existe/, t);
  }
  const invalidos = [
    'prazos; DROP TABLE prazos', 'prazos--', 'prazos" (cliente) VALUES (\'x\'); --', '"prazos"', 'prazos x', 'main.prazos', 'Prazos', 'PRAZOS',
    'sqlite_master', 'sqlite_sequence', 'sqlite_schema', '', ' ', 'prazos\n', '1prazos', 'prazos\u0000', 'prazós', null, undefined, 5, {}, ['prazos'],
  ];
  for (const t of invalidos) {
    assert.throws(() => db.ins(t, { cliente: 'x' }), /nome de tabela inválido/, String(t));
    assert.throws(() => db.upd(t, a, { cliente: 'x' }), /nome de tabela inválido/, String(t));
  }
  // Visão e índice não são tabela.
  assert.throws(() => db.ins('prazos_caso', { caso_id: 1 }), /não existe/);
  assert.deepEqual(db.all('SELECT id, cliente FROM prazos'), [{ id: a, cliente: 'A' }]);
  assert.deepEqual(tabelasDe(db), Object.keys(ESQUEMA).sort());
}));

test('ins/upd: coluna que não existe nunca entra no SQL', () => comBanco((db) => {
  const a = db.ins('prazos', { cliente: 'A', status: 'aberto' });
  const colunas = [
    'nao_existe', 'Cliente', 'CLIENTE', 'cliente ', ' cliente', 'cliente"', '"cliente"', 'cliente = \'x\', status', 'status = \'cumprido\' --',
    'cliente) VALUES (\'x\'); DROP TABLE prazos; --', 'cliente\u0000', 'rowid', '_rowid_', 'oid', '*', '', 'id; DELETE FROM prazos', 'prazos.cliente', '__proto__x',
  ];
  for (const c of colunas) {
    assert.throws(() => db.ins('prazos', { [c]: 'x' }), /não tem a coluna/, JSON.stringify(c));
    assert.throws(() => db.upd('prazos', a, { [c]: 'x' }), /não tem a coluna/, JSON.stringify(c));
    // Mesmo acompanhada de coluna boa, e mesmo com valor undefined: o nome errado é erro de quem chamou.
    assert.throws(() => db.ins('prazos', { cliente: 'B', [c]: undefined }), /não tem a coluna/, JSON.stringify(c));
    assert.throws(() => db.upd('prazos', a, { status: 'cumprido', [c]: 'x' }), /não tem a coluna/, JSON.stringify(c));
  }
  // Coluna de outra tabela também não serve.
  assert.throws(() => db.ins('prazos', { titulo: 'x' }), /a tabela prazos não tem a coluna "titulo"/);
  assert.throws(() => db.upd('eventos', 1, { cliente: 'x' }), /a tabela eventos não tem a coluna "cliente"/);
  assert.deepEqual(db.all('SELECT id, cliente, status FROM prazos'), [{ id: a, cliente: 'A', status: 'aberto' }]);
  assert.deepEqual(tabelasDe(db), Object.keys(ESQUEMA).sort());
}));

test('ins/upd: texto perigoso como VALOR é só texto', () => comBanco((db) => {
  const maldoso = "x'); DROP TABLE prazos; --";
  const id = db.ins('prazos', { cliente: maldoso, processo: '"; DELETE FROM prazos; --' });
  assert.equal(db.get('SELECT cliente FROM prazos WHERE id = ?', id).cliente, maldoso);
  db.upd('prazos', id, { cliente: `${maldoso} 2` });
  assert.equal(db.get('SELECT cliente FROM prazos WHERE id = ?', id).cliente, `${maldoso} 2`);
  assert.equal(db.upd('prazos', '1 OR 1=1', { cliente: 'x' }), 0, 'a chave também é só valor');
  assert.equal(db.get('SELECT cliente FROM prazos WHERE id = ?', id).cliente, `${maldoso} 2`);
}));

test('gravar por cima (parâmetros, providências): INSERT … ON CONFLICT e REPLACE funcionam nas tabelas que não são histórico', () => comBanco((db) => {
  const guardar = (k, v) => db.run('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v);
  assert.deepEqual(guardar('prazo.dias', '5'), { changes: 1, lastInsertRowid: 1 });
  guardar('prazo.dias', '7');
  guardar('multa', '2');
  assert.deepEqual(db.all('SELECT k, v FROM config ORDER BY k'), [{ k: 'multa', v: '2' }, { k: 'prazo.dias', v: '7' }]);
  db.run('INSERT OR REPLACE INTO providencias (chave, nota) VALUES (?, ?)', 'anuencia:1', 'primeira');
  db.run('REPLACE INTO providencias (chave, nota) VALUES (?, ?)', 'anuencia:1', 'segunda');
  assert.deepEqual(db.all('SELECT chave, nota FROM providencias'), [{ chave: 'anuencia:1', nota: 'segunda' }]);
  assert.equal(db.run('DELETE FROM providencias WHERE chave = ?', 'anuencia:1').changes, 1);
}));

// ---------- transações ----------

test('tx: confirma tudo e devolve o que a função devolveu', () => comBanco((db) => {
  const r = db.tx(() => {
    const id = db.ins('prazos', { cliente: 'A' });
    db.ins('eventos', { prazo_id: id, quando: 'q', titulo: 'criado' });
    return { id };
  });
  assert.deepEqual(r, { id: 1 });
  assert.equal(db.get('SELECT COUNT(*) AS n FROM prazos').n, 1);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM eventos').n, 1);
  assert.equal(db.tx(() => undefined), undefined);
  assert.equal(db.tx(() => 0), 0);
}));

test('tx: erro no meio desfaz tudo e o erro original chega a quem chamou', () => comBanco((db) => {
  db.ins('config', { k: 'antes', v: '1' });
  const erro = new Error('falhou no meio');
  assert.throws(() => db.tx(() => {
    db.ins('prazos', { cliente: 'A' });
    db.ins('eventos', { quando: 'q', titulo: 'x' });
    db.upd('config', 'antes', { v: '2' });
    throw erro;
  }), (e) => e === erro);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM prazos').n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM eventos').n, 0);
  assert.equal(db.get('SELECT v FROM config WHERE k = ?', 'antes').v, '1');
  // Erro do próprio banco (chave repetida) também desfaz o que veio antes dele.
  assert.throws(() => db.tx(() => { db.ins('prazos', { cliente: 'B' }); db.ins('config', { k: 'antes', v: '9' }); }), /UNIQUE|constraint/i);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM prazos').n, 0);
  // E o banco segue utilizável: a próxima transação funciona.
  assert.equal(db.tx(() => db.ins('prazos', { cliente: 'C' })), 1);
  assert.equal(db.get('SELECT cliente FROM prazos').cliente, 'C');
}));

test('tx dentro de tx: o de dentro falha sozinho quando quem chamou trata o erro', () => comBanco((db) => {
  db.tx(() => {
    db.ins('config', { k: 'fora', v: '1' });
    assert.throws(() => db.tx(() => {
      db.ins('config', { k: 'dentro', v: '1' });
      throw new Error('só o de dentro');
    }), /só o de dentro/);
    db.ins('config', { k: 'depois', v: '1' });
  });
  assert.deepEqual(db.all('SELECT k FROM config ORDER BY k').map((l) => l.k), ['depois', 'fora']);
}));

test('tx dentro de tx: o de fora falhando leva junto o de dentro que já tinha dado certo', () => comBanco((db) => {
  assert.throws(() => db.tx(() => {
    db.ins('config', { k: 'fora', v: '1' });
    assert.equal(db.tx(() => db.ins('config', { k: 'dentro', v: '1' })), 'dentro');
    throw new Error('o de fora');
  }), /o de fora/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM config').n, 0);
}));

test('tx dentro de tx: três níveis, irmãos em sequência e erro que atravessa todos', () => comBanco((db) => {
  db.tx(() => {
    db.ins('config', { k: 'n1', v: '1' });
    db.tx(() => {
      db.ins('config', { k: 'n2', v: '1' });
      assert.throws(() => db.tx(() => { db.ins('config', { k: 'n3-falha', v: '1' }); throw new Error('n3'); }), /n3/);
      db.tx(() => { db.ins('config', { k: 'n3-ok', v: '1' }); });
    });
    assert.throws(() => db.tx(() => { db.ins('config', { k: 'irmao-falha', v: '1' }); throw new Error('irmão'); }), /irmão/);
    db.tx(() => { db.ins('config', { k: 'irmao-ok', v: '1' }); });
  });
  assert.deepEqual(db.all('SELECT k FROM config ORDER BY k').map((l) => l.k), ['irmao-ok', 'n1', 'n2', 'n3-ok']);

  assert.throws(() => db.tx(() => {
    db.ins('config', { k: 'a1', v: '1' });
    db.tx(() => { db.ins('config', { k: 'a2', v: '1' }); db.tx(() => { db.ins('config', { k: 'a3', v: '1' }); throw new Error('lá do fundo'); }); });
  }), /lá do fundo/);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM config WHERE k LIKE 'a%'").n, 0);
  // Depois de tudo isso, tx simples e tx aninhado continuam funcionando.
  db.tx(() => { db.tx(() => { db.ins('config', { k: 'final', v: '1' }); }); });
  assert.equal(db.get("SELECT COUNT(*) AS n FROM config WHERE k = 'final'").n, 1);
}));

test('tx: função assíncrona é recusada e o que ela já tinha gravado é desfeito', async () => {
  const db = Banco.abrir(':memory:');
  try {
    assert.throws(() => db.tx(async () => { db.ins('config', { k: 'a', v: '1' }); }), /não aceita função assíncrona/);
    assert.throws(() => db.tx(() => Promise.reject(new Error('rejeitada'))), /não aceita função assíncrona/);
    assert.throws(() => db.tx(() => { db.ins('config', { k: 'b', v: '1' }); db.tx(async () => { db.ins('config', { k: 'c', v: '1' }); }); }), /não aceita função assíncrona/);
    await new Promise((ok) => setImmediate(ok));                // a promessa abandonada não pode virar rejeição sem tratamento
    assert.equal(db.get('SELECT COUNT(*) AS n FROM config').n, 0);
    assert.equal(db.tx(() => db.ins('config', { k: 'd', v: '1' })), 'd');
    for (const naoFuncao of [null, undefined, 'x', {}]) assert.throws(() => db.tx(naoFuncao), /tx espera uma função/);
  } finally {
    db.fechar();
  }
});

test('tx: BEGIN IMMEDIATE — a trava de escrita é tomada na entrada, antes da primeira gravação', () => {
  const arquivo = arquivoNovo();
  const db = Banco.abrir(arquivo);
  const outra = new DatabaseSync(arquivo);
  try {
    outra.exec('PRAGMA busy_timeout = 0');
    db.tx(() => {
      // Ainda não gravei nada e a outra conexão já não consegue começar a escrever: ninguém passa na frente no meio da transação.
      assert.throws(() => outra.exec('BEGIN IMMEDIATE'), /locked|busy/i);
      assert.equal(outra.prepare('SELECT COUNT(*) AS n FROM config').get().n, 0, 'leitura continua livre (WAL)');
      db.ins('config', { k: 'a', v: '1' });
      assert.equal(outra.prepare('SELECT COUNT(*) AS n FROM config').get().n, 0, 'e só enxerga o que foi confirmado');
    });
    assert.equal(outra.prepare('SELECT COUNT(*) AS n FROM config').get().n, 1);
    outra.exec('BEGIN IMMEDIATE; COMMIT');                      // trava liberada
  } finally {
    outra.close();
    db.fechar();
  }
});

// ---------- conexão ----------

test('conexão em arquivo: WAL, chaves estrangeiras ligadas, espera de trava e gatilhos recursivos', () => {
  const arquivo = arquivoNovo();
  const db = Banco.abrir(arquivo);
  try {
    assert.equal(db.get('SELECT * FROM pragma_journal_mode').journal_mode, 'wal');
    assert.equal(db.get('SELECT * FROM pragma_foreign_keys').foreign_keys, 1);
    assert.equal(db.get('SELECT * FROM pragma_busy_timeout').timeout, 5000);
    assert.equal(db.get('SELECT * FROM pragma_recursive_triggers').recursive_triggers, 1);
    db.ins('config', { k: 'a', v: '1' });
  } finally {
    db.fechar();
  }
  const de_novo = Banco.abrir(arquivo);
  try {
    assert.deepEqual(de_novo.all('SELECT * FROM config'), [{ k: 'a', v: '1' }], 'o que foi gravado está no arquivo');
    assert.equal(de_novo.get('SELECT * FROM pragma_journal_mode').journal_mode, 'wal');
  } finally {
    de_novo.fechar();
  }
});

test('conexão em memória: mesmos ajustes, e cada abertura é um banco separado', () => {
  const a = Banco.abrir(':memory:'), b = Banco.abrir(':memory:');
  try {
    assert.equal(a.get('SELECT * FROM pragma_foreign_keys').foreign_keys, 1);
    assert.equal(a.get('SELECT * FROM pragma_recursive_triggers').recursive_triggers, 1);
    assert.equal(a.get('SELECT * FROM pragma_busy_timeout').timeout, 5000);
    a.ins('config', { k: 'só no a', v: '1' });
    assert.equal(b.get('SELECT COUNT(*) AS n FROM config').n, 0);
  } finally {
    a.fechar();
    b.fechar();
  }
});

test('chaves estrangeiras: mensagem sem consulta e mensagem de IA sem conversa não entram', () => comBanco((db) => {
  assert.throws(() => db.ins('consulta_msgs', { consulta_id: 999, texto: 'órfã' }), /FOREIGN KEY/i);
  assert.throws(() => db.ins('ia_mensagens', { conversa_id: 999, de: 'cliente', texto: 'órfã' }), /FOREIGN KEY/i);
  assert.throws(() => db.ins('consulta_msgs', { texto: 'sem consulta' }), /NOT NULL/i);
  const c = db.ins('consultas', { assunto: 'Dúvida' });
  assert.equal(db.ins('consulta_msgs', { consulta_id: c, texto: 'ok' }), 1);
  assert.throws(() => db.run('DELETE FROM consultas WHERE id = ?', c), /FOREIGN KEY/i, 'consulta com mensagens não some');
  const conversa = db.ins('ia_conversas', { cliente: 'Fulano', ia: 'caroline' });
  assert.equal(db.ins('ia_mensagens', { conversa_id: conversa, de: 'ia', texto: 'Olá' }), 1);
}));

test('abrir: cria a pasta que faltar; caminho inválido e arquivo que não é banco são erro', () => {
  const fundo = path.join(PASTA, 'nova', 'pasta', 'crm.db');
  const db = Banco.abrir(fundo);
  db.fechar();
  assert.ok(fs.statSync(fundo).isFile());
  for (const ruim of ['', null, undefined, 5, {}, ['a']]) assert.throws(() => Banco.abrir(ruim), /informe o caminho do arquivo/);
  const lixo = path.join(PASTA, 'lixo.db');
  fs.writeFileSync(lixo, 'isto não é um banco SQLite, é só um texto qualquer com mais de cem bytes para o cabeçalho ser lido inteiro e recusado.'.repeat(3));
  assert.throws(() => Banco.abrir(lixo), /not a database|file is not a database/i);
  assert.equal(fs.readFileSync(lixo, 'utf8').startsWith('isto não é um banco'), true, 'o arquivo estranho não foi sobrescrito');
});

// O banco guarda CPF, contratos e valores de clientes: só o usuário do app lê. Com a máscara comum de servidor (022), sem o
// ajuste tudo nasceria legível por qualquer usuário da máquina (pasta 755, arquivos 644).
test('permissões: pasta nova 700; banco, -wal e -shm 600 — também no arquivo que já existia aberto para todos; pasta que já existia fica como está', () => {
  const modo = (p) => (fs.statSync(p).mode & 0o777).toString(8);
  const mascara = process.umask(0o022);
  try {
    const raiz = path.join(PASTA, 'permissoes'), pasta = path.join(raiz, 'dexsata'), arquivo = path.join(pasta, 'crm.db');
    const db = Banco.abrir(arquivo);
    try {
      db.ins('config', { k: 'a', v: '1' });            // com a conexão aberta e uma gravação feita, o -wal e o -shm existem
      assert.equal(modo(raiz), '700', 'pasta criada pelo CRM');
      assert.equal(modo(pasta), '700', 'pasta criada pelo CRM');
      for (const p of [arquivo, `${arquivo}-wal`, `${arquivo}-shm`]) assert.equal(modo(p), '600', path.basename(p));
    } finally {
      db.fechar();
    }

    // Arquivo que já existia (como o da v0.1.0), aberto para todos e em uso por outra conexão: fecha na abertura, sem perder nada.
    const aberta = path.join(PASTA, 'aberta');
    fs.mkdirSync(aberta, { mode: 0o755 });
    fs.chmodSync(aberta, 0o755);
    const velho = path.join(aberta, 'crm.db');
    const outra = new DatabaseSync(velho);
    try {
      outra.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES ('antes');");
      for (const p of [velho, `${velho}-wal`, `${velho}-shm`]) assert.equal(modo(p), '644', `${path.basename(p)} antes`);
      const db2 = Banco.abrir(velho);
      try {
        for (const p of [velho, `${velho}-wal`, `${velho}-shm`]) assert.equal(modo(p), '600', `${path.basename(p)} depois`);
        assert.equal(db2.get('SELECT x FROM t').x, 'antes');
        db2.ins('config', { k: 'b', v: '2' });
        assert.equal(outra.prepare("SELECT v FROM config WHERE k = 'b'").get().v, '2', 'a outra conexão continua funcionando');
      } finally {
        db2.fechar();
      }
    } finally {
      outra.close();
    }
    assert.equal(modo(aberta), '755', 'pasta que já existia não é mexida (pode ser de outros, como /tmp)');
  } finally {
    process.umask(mascara);
  }
});

test('duas conexões no mesmo arquivo enxergam as gravações uma da outra', () => {
  const arquivo = arquivoNovo();
  const a = Banco.abrir(arquivo), b = Banco.abrir(arquivo);
  try {
    const id = a.ins('prazos', { cliente: 'gravado pela conexão a', advogado_id: 905 });
    assert.equal(b.get('SELECT cliente FROM prazos WHERE id = ?', id).cliente, 'gravado pela conexão a');
    assert.equal(b.upd('prazos', id, { status: 'cumprido' }), 1);
    assert.equal(a.get('SELECT status FROM prazos WHERE id = ?', id).status, 'cumprido');
  } finally {
    a.fechar();
    b.fechar();
  }
});

test('fechar: pode ser chamado duas vezes; depois de fechado, usar é erro (não trava nem corrompe)', () => {
  const db = Banco.abrir(':memory:');
  db.ins('config', { k: 'a', v: '1' });
  db.fechar();
  db.fechar();
  assert.throws(() => db.get('SELECT 1 AS um'), /not open|closed/i);
  assert.throws(() => db.ins('config', { k: 'b', v: '1' }), /not open|closed/i);
  assert.throws(() => db.tx(() => 1), /not open|closed/i);
});
