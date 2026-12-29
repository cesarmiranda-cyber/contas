'use strict';
// Portal do Parceiro DEXSATA — login próprio, uma empresa parceira por conta (o mesmo e-mail pode ter conta em mais de uma: e-mail único por empresa), isolamento total entre parceiras.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');
const R = require('../lib/regras');
const { enderecoDe } = require('../lib/origem');
const { soDigitos, docValido } = R;
const Bitrix = require('./bitrix');
const TOTP = require('./totp');
const Acessos = require('../lib/acessos-portal');
const QR = require('./qr');
const IDS = require('../bitrix/ids.json');

const VERSAO = '0.5.0';
const ACEITES = ['cliente_ciente', 'sem_promessa', 'sem_vantagem', 'sem_valores'];
const AVISOS_PADRAO = { prazoNovo: true, prazoVencendo: true, orcamento: true, faseProcessual: true, fatura: true, resposta: true, anuencia: true };
const MAX_PDF = 10 * 1024 * 1024;
const SESSAO_HORAS = 12, CONVITE_HORAS = 72, MAX_FALHAS = 5, BLOQUEIO_MIN = 15;
// Entrada em etapas (escolher a empresa, digitar o código do app): o passo intermediário vale 10 minutos.
const ENTRADA_MIN = 10, CODIGOS_RECUPERACAO = 8;
// "Esqueci minha senha": por endereço de origem, até 10 pedidos a cada 15 minutos (passou disso, 429); por e-mail, até 3 por hora
// (passou disso, a resposta é a mesma e nada novo é registrado: quem pede não descobre nada).
const ESQUECI = { ipMax: 10, ipJanelaMs: 15 * 60000, emailMax: 3, emailJanelaMs: 3600000 };
const RESPOSTA_ESQUECI = 'Se o e-mail estiver cadastrado, o administrador da sua empresa e a DEXSATA foram avisados e vão te mandar um novo link.';
// Rotas internas (/interno/*): só com o segredo combinado com o CRM. Segredo vazio ou com menos de 32 caracteres = as rotas
// não existem. Por endereço de origem, no máximo 20 tentativas recusadas por minuto; passou disso, 429 até a janela virar.
// Entrada: por endereço de origem, até 20 erros (senha, código ou link inválido) a cada 15 minutos; passou disso, 429. Pega quem testa
// a mesma senha em muitos e-mails, o que o bloqueio por e-mail não pega.
const ENTRAR_IP = { max: 20, janelaMs: 15 * 60000 };
const INTERNO_MIN = 32, INTERNO_MAX_FALHAS = 20, INTERNO_JANELA_MS = 60000;

class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const agora = () => new Date().toISOString();
const emHoras = (h) => new Date(Date.now() + h * 3600000).toISOString();
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
// Senha: scrypt com o custo recomendado pela OWASP (N=2^15, r=8, p=3), guardada como "s2:sal:resumo". O formato antigo ("sal:resumo",
// custo menor) continua valendo e é trocado pelo novo na primeira entrada certa. Conta síncrona de propósito: entre conferir o
// bloqueio e contar o erro nada mais roda, então pedidos simultâneos não furam o limite de tentativas.
const CUSTO = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const senhaHash = (senha, sal = crypto.randomBytes(16).toString('hex')) => `s2:${sal}:${crypto.scryptSync(senha, sal, 64, CUSTO).toString('hex')}`;
const SENHA_NENHUMA = `s2:aa:${'00'.repeat(64)}`;      // e-mail que não existe ou conta sem senha: gasta o mesmo tempo e nunca confere
const senhaConfere = (senha, guardado) => {
  const nova = String(guardado || '').startsWith('s2:'), [sal, h] = String(guardado || ':').slice(nova ? 3 : 0).split(':');
  if (!sal || !h) return false;
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(senha.slice(0, 200), sal, 64, nova ? CUSTO : undefined);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const emailOk = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
const texto = (v, min, max, msg) => { const t = String(v ?? '').trim().slice(0, max); if (t.length < min) throw new Erro(400, msg || 'Preencha os campos obrigatórios.'); return t; };
// WhatsApp do cliente com DDD (com ou sem o 55 na frente); guardado só com os 10 ou 11 dígitos.
function telefoneDe(v) {
  let d = soDigitos(v || ''); if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (!/^[1-9][1-9](9\d{8}|[2-8]\d{7})$/.test(d) || /^..(\d)\1+$/.test(d)) throw new Erro(400, 'Confira o WhatsApp do cliente, com DDD. Exemplo: (51) 99876-5432.');
  return d;
}
function pdf(corpo) {
  const nome = String(corpo.nome || '').trim().slice(-100), b64 = String(corpo.conteudo || '');
  if (!/\.pdf$/i.test(nome)) throw new Erro(400, 'Envie o documento em PDF.');
  if (!/^[A-Za-z0-9+/]+=*$/.test(b64.slice(0, 2000)) || !Buffer.from(b64.slice(0, 8), 'base64').toString('latin1').startsWith('%PDF-')) throw new Erro(400, 'O arquivo não é um PDF válido.');
  if (b64.length * 0.75 > MAX_PDF) throw new Erro(413, 'O PDF passa de 10 MB.');
  return { nome, base64: b64 };
}
// Texto puro dos comunicados: sem caracteres de controle (só a quebra de linha e a tabulação ficam) nem marcas de direção do texto.
// Nunca vira HTML: a tela escreve como texto.
const textoPuro = (v, min, max, rotulo, linha) => {
  let t = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
  if (linha) t = t.replace(/[\n\t]+/g, ' ');
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length < min) throw new Erro(400, `${rotulo}: escreva pelo menos ${min} caracteres.`);
  if (t.length > max) throw new Erro(400, `${rotulo}: no máximo ${max} caracteres.`);
  return t;
};
const COMUNICADO = { titulo: 120, texto: 4000 };
const senhaForte = (s) => { if (typeof s !== 'string' || s.length < 10 || s.length > 200 || !/[a-zA-Z]/.test(s) || !/\d/.test(s)) throw new Erro(400, 'A senha precisa ter pelo menos 10 caracteres, com letras e números.');
  // tirando os pedaços que todo mundo usa, tem de sobrar senha: "Dexsata2026" e "senha12345" não passam
  const resto = s.toLowerCase().replace(/dexsata|parceir[oa]|portal|bitrix|senha|password|mudar|trocar|admin|brasil|qwerty|asdfgh|abcdef|abc|0?123456789?0?|12345|1234|123|(?:19|20)\d\d/g, '').replace(/(.)\1+/g, '$1');
  if (resto.length < 5) throw new Erro(400, 'Esta senha é fácil de adivinhar. Evite sequências, anos e palavras como "senha" ou "dexsata".');
};

// Tabela de usuários. O e-mail é único POR EMPRESA (a mesma pessoa pode estar em mais de uma parceira, uma conta em cada).
// totp_segredo: a chave do app autenticador, cifrada (AES-256-GCM, chave do Portal); totp_pendente: a chave mostrada no QR e
// ainda não confirmada; totp_passo: o último passo de 30 s aceito (o mesmo código não vale duas vezes).
const tabelaUsuarios = (nome) => `CREATE TABLE IF NOT EXISTS ${nome} (
      id INTEGER PRIMARY KEY AUTOINCREMENT, empresa_id INTEGER NOT NULL REFERENCES parceiras(empresa_id), nome TEXT NOT NULL,
      email TEXT NOT NULL, senha TEXT, papel TEXT NOT NULL DEFAULT 'usuario', ativo INTEGER NOT NULL DEFAULT 1,
      falhas INTEGER NOT NULL DEFAULT 0, bloqueado_ate TEXT, criado_em TEXT NOT NULL, criado_por TEXT NOT NULL,
      totp_segredo TEXT, totp_pendente TEXT, totp_ativo_em TEXT, totp_passo INTEGER NOT NULL DEFAULT -1,
      perfil TEXT NOT NULL DEFAULT 'completo', areas TEXT NOT NULL DEFAULT ''
    )`;
const COLUNAS_USUARIOS = ['id', 'empresa_id', 'nome', 'email', 'senha', 'papel', 'ativo', 'falhas', 'bloqueado_ate', 'criado_em', 'criado_por', 'totp_segredo', 'totp_pendente', 'totp_ativo_em', 'totp_passo', 'perfil', 'areas'];
// Migração do banco das versões até 0.3.4 (idempotente: roda a cada subida e só mexe no que falta):
// 1. colunas novas (parceiras.exige_dois_passos; usuarios.totp_*) por ALTER TABLE ADD COLUMN;
// 2. usuarios.email deixa de ser UNIQUE sozinho: o SQLite não tira restrição de coluna, então a tabela é recriada (o roteiro de
//    12 passos da documentação do SQLite) com as mesmas linhas e os mesmos ids, tudo numa transação, com as chaves estrangeiras
//    desligadas só durante a troca e conferidas (foreign_key_check) antes de gravar; o contador do AUTOINCREMENT é preservado;
// 3. os índices: único por (empresa_id, email) e um comum por email (a entrada procura todas as contas do e-mail).
function migrar(db) {
  const colunas = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  if (!colunas('parceiras').includes('exige_dois_passos')) db.exec('ALTER TABLE parceiras ADD COLUMN exige_dois_passos INTEGER NOT NULL DEFAULT 0');
  const tem = colunas('usuarios');
  for (const [c, def] of [['totp_segredo', 'TEXT'], ['totp_pendente', 'TEXT'], ['totp_ativo_em', 'TEXT'], ['totp_passo', 'INTEGER NOT NULL DEFAULT -1'],
    // perfil de acesso (lib/acessos-portal.js): quem já existia continua com o acesso completo
    ['perfil', "TEXT NOT NULL DEFAULT 'completo'"], ['areas', "TEXT NOT NULL DEFAULT ''"]]) if (!tem.includes(c)) db.exec(`ALTER TABLE usuarios ADD COLUMN ${c} ${def}`);
  const soEmail = db.prepare('PRAGMA index_list(usuarios)').all().some((i) => i.unique && db.prepare(`PRAGMA index_info("${String(i.name).replace(/"/g, '""')}")`).all().map((c) => c.name).join(',') === 'email');
  if (soEmail) {
    const seq = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'usuarios'").get();
    const antes = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n;
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec('DROP TABLE IF EXISTS usuarios_migracao');
        db.exec(tabelaUsuarios('usuarios_migracao'));
        db.exec(`INSERT INTO usuarios_migracao (${COLUNAS_USUARIOS.join(', ')}) SELECT ${COLUNAS_USUARIOS.join(', ')} FROM usuarios`);
        db.exec('DROP TABLE usuarios');
        db.exec('ALTER TABLE usuarios_migracao RENAME TO usuarios');
        if (seq) db.prepare("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'usuarios'").run(seq.seq);
        if (db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n !== antes) throw new Error('migração: o número de usuários mudou');
        const quebradas = db.prepare('PRAGMA foreign_key_check').all();
        if (quebradas.length) throw new Error(`migração: ${quebradas.length} referência(s) quebrada(s)`);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    } finally { db.exec('PRAGMA foreign_keys = ON'); }
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS usuarios_empresa_email ON usuarios (empresa_id, email);
    CREATE INDEX IF NOT EXISTS usuarios_email ON usuarios (email);`);
}

// Nome da pessoa: o mesmo critério do cadastro (até 120 caracteres, sem caracteres de controle), com nome e sobrenome.
function nomeCompleto(v) {
  const n = String(v ?? '').replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (n.length < 3 || n.split(' ').length < 2) throw new Erro(400, 'Informe o nome completo (nome e sobrenome).');
  return n;
}
const emailDe = (v) => { const e = String(v || '').trim().toLowerCase(); if (!emailOk(e)) throw new Erro(400, 'E-mail inválido.'); return e; };

function criarApp(opcoes = {}) {
  const arquivo = opcoes.banco || process.env.DX_DB || process.env.VIBE_DB_PATH || '/data/app.db';
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  // o banco (e-mails, resumos de senha, aceites) é só do usuário do serviço
  const soDoDono = () => { if (arquivo !== ':memory:') for (const fim of ['', '-wal', '-shm']) try { fs.chmodSync(`${arquivo}${fim}`, 0o600); } catch { /* ainda não existe */ } };
  soDoDono();
  const bx = opcoes.bitrix || Bitrix.criar(process.env.DX_BITRIX_WEBHOOK, require('../lib/rede').buscar);
  const aquecer = () => { if (!opcoes.bitrix) bx.aquecer(); };
  const TOKEN_INTERNO = String(opcoes.tokenInterno || process.env.DX_INTERNO_TOKEN || '');
  // O segredo é comparado pelo resumo SHA-256 (mesmo tamanho dos dois lados) em tempo constante: nem o conteúdo nem o tamanho vazam.
  const RESUMO_INTERNO = TOKEN_INTERNO.length >= INTERNO_MIN ? crypto.createHash('sha256').update(TOKEN_INTERNO).digest() : null;
  const LIMITE_INTERNO = { max: INTERNO_MAX_FALHAS, janelaMs: INTERNO_JANELA_MS, ...(opcoes.limiteInterno || {}) };
  const SEGURO = opcoes.cookieSeguro ?? process.env.DX_DEV !== '1';
  // O Portal divide o domínio com outros aplicativos (…vibecode.bitrix24.com). Com o prefixo __Host- o navegador só aceita
  // este cookie se ele vier deste endereço exato: outro endereço do mesmo domínio não consegue plantar uma sessão aqui.
  const NOME_COOKIE = SEGURO ? '__Host-dx_sessao' : 'dx_sessao';
  const LER_COOKIE = new RegExp(`(?:^|;\\s*)${NOME_COOKIE}=([A-Za-z0-9_-]{20,})`);

  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS parceiras (empresa_id INTEGER PRIMARY KEY, nome TEXT NOT NULL, situacao TEXT NOT NULL DEFAULT 'ativa', criada_em TEXT NOT NULL,
      exige_dois_passos INTEGER NOT NULL DEFAULT 0);
    ${tabelaUsuarios('usuarios')};
    CREATE TABLE IF NOT EXISTS convites (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), expira_em TEXT NOT NULL, usado_em TEXT);
    CREATE TABLE IF NOT EXISTS sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), expira_em TEXT NOT NULL, criada_em TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS aceites (id INTEGER PRIMARY KEY AUTOINCREMENT, empresa_id INTEGER NOT NULL, usuario_id INTEGER NOT NULL, negocio_id INTEGER NOT NULL, termo TEXT NOT NULL, quando TEXT NOT NULL, ip TEXT);
    CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, empresa_id INTEGER, usuario_id INTEGER, quem TEXT NOT NULL, acao TEXT NOT NULL, alvo TEXT, detalhe TEXT, ip TEXT);
    CREATE TABLE IF NOT EXISTS perfis_acesso (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '', areas TEXT NOT NULL, criado_em TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS avisos (usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id), prefs TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS comunicados (
      id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT UNIQUE, titulo TEXT NOT NULL, texto TEXT NOT NULL, alvo TEXT NOT NULL,
      criado_em TEXT NOT NULL, criado_por TEXT NOT NULL, expira_em TEXT, encerrado_em TEXT, encerrado_por TEXT
    );
    CREATE TABLE IF NOT EXISTS leituras (
      comunicado_id INTEGER NOT NULL REFERENCES comunicados(id), usuario_id INTEGER NOT NULL REFERENCES usuarios(id), lido_em TEXT NOT NULL,
      PRIMARY KEY (comunicado_id, usuario_id)
    );
    -- O que cada pessoa já viu ao abrir um caso ou chamado (última mensagem, etapa e fase): os alertas do painel saem depois disso.
    CREATE TABLE IF NOT EXISTS vistos (
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id), negocio_id INTEGER NOT NULL, msg INTEGER NOT NULL DEFAULT 0, etapa TEXT NOT NULL DEFAULT '', fase TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (usuario_id, negocio_id)
    );
    -- "Esqueci minha senha": um pedido aberto por pessoa até a senha ser redefinida (resolvido_em).
    CREATE TABLE IF NOT EXISTS pedidos_senha (
      id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), pedido_em TEXT NOT NULL, ip TEXT,
      resolvido_em TEXT, resolvido_como TEXT
    );
    -- Códigos de recuperação da confirmação em dois passos: só o resumo (SHA-256) fica guardado; cada um vale uma vez.
    CREATE TABLE IF NOT EXISTS recuperacao (usuario_id INTEGER NOT NULL REFERENCES usuarios(id), resumo TEXT NOT NULL, usado_em TEXT, PRIMARY KEY (usuario_id, resumo));
    -- Entrada em etapas: a senha já conferiu e falta escolher a empresa (contas) ou digitar o código (usuario_id).
    CREATE TABLE IF NOT EXISTS entradas (token TEXT PRIMARY KEY, email TEXT NOT NULL, contas TEXT NOT NULL, usuario_id INTEGER, sessao_antiga TEXT, expira_em TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS auditoria_empresa ON auditoria (empresa_id, id);
    CREATE INDEX IF NOT EXISTS pedidos_senha_usuario ON pedidos_senha (usuario_id, resolvido_em);
    CREATE INDEX IF NOT EXISTS comunicados_alvo ON comunicados (alvo, id);
    CREATE TRIGGER IF NOT EXISTS auditoria_sem_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
    CREATE TRIGGER IF NOT EXISTS auditoria_sem_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
    CREATE TRIGGER IF NOT EXISTS aceites_sem_update BEFORE UPDATE ON aceites BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
    CREATE TRIGGER IF NOT EXISTS aceites_sem_delete BEFORE DELETE ON aceites BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
  `);
  migrar(db); soDoDono();
  const q = (sql) => db.prepare(sql);
  // Grava tudo ou nada (a parceira nova não fica sem o usuário quando o e-mail é recusado; a senha nova e o pedido resolvido juntos).
  const emTransacao = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const auditar = (u, acao, alvo, detalhe, ip) => q('INSERT INTO auditoria (quando, empresa_id, usuario_id, quem, acao, alvo, detalhe, ip) VALUES (?,?,?,?,?,?,?,?)')
    .run(agora(), u.empresaId ?? null, u.id ?? null, u.nome || 'sistema', acao, alvo || null, detalhe ? JSON.stringify(detalhe) : null, ip || null);

  function novoConvite(usuarioId) {
    const token = crypto.randomBytes(32).toString('base64url');
    q('UPDATE convites SET usado_em = ? WHERE usuario_id = ? AND usado_em IS NULL').run(agora(), usuarioId);
    q('INSERT INTO convites (token, usuario_id, expira_em) VALUES (?,?,?)').run(hash(token), usuarioId, emHoras(CONVITE_HORAS));
    return token;
  }
  // O e-mail é único só dentro da empresa: a mesma pessoa pode ter uma conta em cada parceira.
  // ---------- perfis de acesso (lib/acessos-portal.js) ----------
  const perfilCriado = (l) => ({ id: `d${l.id}`, nome: l.nome, descricao: l.descricao, pronto: false, areas: Acessos.lerAreas(l.areas) });
  const perfisDeAcesso = () => [...Acessos.PRONTOS, ...q('SELECT id, nome, descricao, areas FROM perfis_acesso ORDER BY nome COLLATE NOCASE, id').all().map(perfilCriado)];
  function perfilDeAcesso(id) {
    const m = /^d([1-9]\d{0,8})$/.exec(String(id));
    if (!m) return Acessos.doPronto(id) || null;
    const l = q('SELECT id, nome, descricao, areas FROM perfis_acesso WHERE id = ?').get(Number(m[1]));
    return l ? perfilCriado(l) : null;
  }
  // { perfil, perfilNome, areas } de um usuário. O administrador tem tudo; perfil que não existe mais fica sem acesso às áreas.
  function acessoDe(u) {
    if (u.papel === 'admin') return { perfil: 'admin', perfilNome: 'Administrador', areas: Acessos.TUDO };
    if (u.perfil === Acessos.PROPRIO) return { perfil: Acessos.PROPRIO, perfilNome: Acessos.NOME_PROPRIO, areas: Acessos.lerAreas(u.areas) };
    const p = perfilDeAcesso(u.perfil);
    return p ? { perfil: p.id, perfilNome: p.nome, areas: p.areas } : { perfil: '', perfilNome: 'Sem perfil', areas: Acessos.NADA };
  }
  // O acesso pedido numa tela: 'admin', um perfil que existe, ou 'proprio' com as áreas. Devolve o que se grava em usuarios.
  function acessoPedido(corpo) {
    const perfil = String(corpo.perfil || '');
    if (perfil === 'admin') return { papel: 'admin', perfil: 'completo', areas: '' };
    if (perfil === Acessos.PROPRIO) return { papel: 'usuario', perfil, areas: JSON.stringify(Acessos.conferirAreas(corpo.areas, (st, m) => new Erro(st, m))) };
    if (!perfilDeAcesso(perfil)) throw new Erro(400, 'Escolha o perfil de acesso.');
    return { papel: 'usuario', perfil, areas: '' };
  }
  const administradores = (empresaId, menos) => q("SELECT COUNT(*) AS n FROM usuarios WHERE empresa_id = ? AND papel = 'admin' AND ativo = 1 AND id <> ?").get(empresaId, menos).n;
  // Muda o perfil de acesso de alguém (o administrador da parceira, em Equipe, ou a DEXSATA, pelo CRM). Vale no próximo clique da pessoa.
  function mudarAcesso(alvo, corpo, autor, ctx) {
    const a = acessoPedido(corpo), antes = q('SELECT papel, perfil, areas, ativo FROM usuarios WHERE id = ?').get(alvo.id);
    if (antes.papel === a.papel && antes.perfil === a.perfil && antes.areas === a.areas) return { ok: true, mudou: false };
    if (antes.papel === 'admin' && a.papel !== 'admin' && antes.ativo && !administradores(alvo.empresa_id, alvo.id)) throw new Erro(409, 'A empresa precisa de pelo menos um administrador ativo. Torne outra pessoa administradora antes.');
    q('UPDATE usuarios SET papel = ?, perfil = ?, areas = ? WHERE id = ?').run(a.papel, a.perfil, a.areas, alvo.id);
    const de = acessoDe(antes), para = acessoDe(a);
    auditar(autor, 'usuario.acesso', `usuario:${alvo.id}`, { de: de.perfilNome, para: para.perfilNome, areas: para.areas }, ctx.ip);
    return { ok: true, mudou: true, perfil: para.perfil, perfilNome: para.perfilNome };
  }

  function criarUsuario(empresaId, nome, email, acesso, autor) {
    nome = nomeCompleto(nome); email = emailDe(email);
    if (q('SELECT 1 FROM usuarios WHERE empresa_id = ? AND email = ?').get(empresaId, email)) throw new Erro(409, 'Já existe um usuário com este e-mail nesta empresa.');
    const r = q('INSERT INTO usuarios (empresa_id, nome, email, papel, perfil, areas, criado_em, criado_por) VALUES (?,?,?,?,?,?,?,?)').run(empresaId, nome, email, acesso.papel, acesso.perfil, acesso.areas, agora(), autor);
    return { id: Number(r.lastInsertRowid), convite: novoConvite(Number(r.lastInsertRowid)) };
  }

  // ---------- chave do Portal: cifra a chave do app autenticador de cada pessoa ----------
  // DX_PORTAL_CHAVE (32+ caracteres) quando existe; sem ela, derivada do DX_INTERNO_TOKEN (HKDF-SHA256, rótulo próprio: a chave
  // não é o segredo das rotas internas). Sem nenhuma das duas, a confirmação em dois passos não pode ser ligada (503 ao ativar).
  // Trocar a chave (ou o DX_INTERNO_TOKEN sem DX_PORTAL_CHAVE) torna ilegíveis as chaves já guardadas: quem tinha os dois passos
  // ligados entra com um código de recuperação ou pede a redefinição (admin da parceira ou DEXSATA). Ver crm/ARQUITETURA.md.
  const CHAVE = (() => {
    const propria = String(opcoes.chavePortal || process.env.DX_PORTAL_CHAVE || '');
    const base = propria.length >= 32 ? propria : TOKEN_INTERNO.length >= INTERNO_MIN ? TOKEN_INTERNO : '';
    return base ? Buffer.from(crypto.hkdfSync('sha256', base, 'dexsata-portal', 'segredo-dois-passos-v1', 32)) : null;
  })();
  // AES-256-GCM, com o id da pessoa como dado associado: a chave cifrada de uma conta não serve copiada para outra.
  function cifrar(buf, usuarioId) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', CHAVE, iv);
    c.setAAD(Buffer.from(`usuario:${usuarioId}`));
    const ct = Buffer.concat([c.update(buf), c.final()]);
    return `v1.${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')}`;
  }
  function decifrar(texto, usuarioId) {
    if (!CHAVE || !/^v1\./.test(String(texto || ''))) return null;
    try {
      const b = Buffer.from(String(texto).slice(3), 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', CHAVE, b.subarray(0, 12));
      d.setAAD(Buffer.from(`usuario:${usuarioId}`)); d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]);
    } catch { return null; }
  }
  // Códigos de recuperação: 10 letras/algarismos sem os que se confundem (0/o, 1/l/i), mostrados como xxxxx-xxxxx.
  const ALFA_REC = 'abcdefghjkmnpqrstuvwxyz23456789';
  const resumoRec = (usuarioId, codigo) => hash(`${usuarioId}:${String(codigo || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`);
  function novosCodigos(usuarioId) {
    q('DELETE FROM recuperacao WHERE usuario_id = ?').run(usuarioId);
    const l = [];
    for (let i = 0; i < CODIGOS_RECUPERACAO; i++) {
      let c = ''; for (const b of crypto.randomBytes(10)) c += ALFA_REC[b % ALFA_REC.length];
      c = `${c.slice(0, 5)}-${c.slice(5)}`; l.push(c);
      q('INSERT INTO recuperacao (usuario_id, resumo) VALUES (?,?)').run(usuarioId, resumoRec(usuarioId, c));
    }
    return l;
  }
  const codigosRestantes = (usuarioId) => q('SELECT COUNT(*) AS n FROM recuperacao WHERE usuario_id = ? AND usado_em IS NULL').get(usuarioId).n;
  // O código digitado: 6 dígitos do app (passo de 30 s, ±1, nunca um passo já usado) ou um código de recuperação (uso único).
  // → 'app' | 'recuperacao' | null
  function conferirCodigo(conta, codigo) {
    const t = String(codigo || '').trim();
    if (/^\d{3}\s?\d{3}$/.test(t)) {
      const segredo = decifrar(conta.totp_segredo, conta.id);
      if (!segredo) return null;
      const passo = TOTP.conferir(segredo, t, { ultimoPasso: conta.totp_passo });
      if (passo === null) return null;
      // só grava se ninguém usou este passo no meio tempo (dois pedidos com o mesmo código ao mesmo tempo: um vale)
      return q('UPDATE usuarios SET totp_passo = ? WHERE id = ? AND totp_passo < ?').run(passo, conta.id, passo).changes ? 'app' : null;
    }
    if (t.replace(/[^A-Za-z0-9]/g, '').length !== 10) return null;
    const r = q('UPDATE recuperacao SET usado_em = ? WHERE usuario_id = ? AND resumo = ? AND usado_em IS NULL').run(agora(), conta.id, resumoRec(conta.id, t));
    return r.changes ? 'recuperacao' : null;
  }
  // Tira os dois passos da conta (a pessoa, o administrador da parceira ou a DEXSATA). Se a empresa exige, ela reativa ao entrar.
  function semDoisPassos(usuarioId) {
    q('UPDATE usuarios SET totp_segredo = NULL, totp_pendente = NULL, totp_ativo_em = NULL, totp_passo = -1 WHERE id = ?').run(usuarioId);
    q('DELETE FROM recuperacao WHERE usuario_id = ?').run(usuarioId);
  }

  // ---------- sessão: a empresa do usuário vem SEMPRE daqui (da conta escolhida na entrada), nunca do navegador ----------
  function sessao(req) {
    const m = LER_COOKIE.exec(req.headers.cookie || '');
    if (!m) throw new Erro(401, 'Entre com seu e-mail e senha.');
    const s = q(`SELECT s.token, s.expira_em, u.id, u.nome, u.email, u.papel, u.ativo, u.perfil, u.areas, u.empresa_id AS empresaId, u.totp_segredo IS NOT NULL AS totp,
        p.nome AS empresa, p.situacao, p.exige_dois_passos AS exige
      FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id JOIN parceiras p ON p.empresa_id = u.empresa_id WHERE s.token = ?`).get(hash(m[1]));
    if (!s || s.expira_em < agora() || !s.ativo) throw new Erro(401, 'Sua sessão terminou. Entre de novo.');
    if (s.situacao !== 'ativa') throw new Erro(403, 'O acesso desta empresa ao portal está suspenso. Fale com a DEXSATA.');
    return { id: s.id, nome: s.nome, email: s.email, papel: s.papel, ...acessoDe(s), empresaId: s.empresaId, empresa: s.empresa, tokenHash: s.token, totp: !!s.totp, exige: !!s.exige };
  }
  const MODELO_DE_ACESSO = Acessos.AREAS.map((a) => ({ id: a.id, nome: a.nome, niveis: Acessos.niveisDa(a).map((n) => ({ id: n, nome: n === 'total' ? a.total : Acessos.NIVEIS.find((x) => x.id === n).nome })) }));
  const exigeAdmin = (u) => { if (u.papel !== 'admin') throw new Erro(403, 'Somente o administrador da sua empresa pode fazer isto.'); };
  const SEM_AREA = 'O seu perfil não tem acesso a esta área. Fale com o administrador da sua empresa.', SO_CONSULTA = 'O seu perfil só consulta esta área. Fale com o administrador da sua empresa.';
  function exigeArea(u, area, minimo) {
    const n = u.areas[area];
    if (n === 'nao') throw new Erro(403, SEM_AREA);
    if (!Acessos.alcanca(n, minimo)) throw new Erro(403, SO_CONSULTA);
  }
  // Um caso é de "Indicações" ou de "Defesas" conforme a tese dele. Só pergunta ao Bitrix24 quando os dois níveis são diferentes.
  async function exigeCaso(u, id, minimo) {
    if (u.areas.indicacoes === u.areas.defesas) return exigeArea(u, 'indicacoes', minimo);
    if (u.areas.indicacoes === 'nao' && u.areas.defesas === 'nao') return exigeArea(u, 'indicacoes', minimo);
    return exigeArea(u, (await bx.resumoCaso(u.empresaId, id)).defesa ? 'defesas' : 'indicacoes', minimo);
  }
  // A área de cada rota: [área, nível mínimo]; 'caso' olha a tese do caso pedido; null = não é de uma área (conta, equipe, ou a rota
  // filtra o que devolve). Rota sem linha aqui derruba a partida: ninguém cria rota nova sem dizer quem entra.
  const caso = (minimo) => ['caso', minimo];
  const AREA_DA_ROTA = {
    'GET /api/eu': null, 'POST /api/sair': null, 'POST /api/senha': null, 'POST /api/conta/nome': null, 'POST /api/dois-passos/iniciar': null, 'POST /api/dois-passos/ativar': null,
    'POST /api/dois-passos/desativar': null, 'POST /api/trocar-empresa': null, 'GET /api/opcoes': null, 'GET /api/avisos': null, 'POST /api/avisos': null, 'POST /api/caso/lido': null,
    'GET /api/equipe': null, 'GET /api/equipe/perfis': null, 'POST /api/equipe': null, 'POST /api/equipe/situacao': null, 'POST /api/equipe/nome': null, 'POST /api/equipe/email': null, 'POST /api/equipe/acesso': null, 'GET /api/atividade': null,
    'GET /api/casos': null, 'GET /api/novidades': null,
    'GET /api/caso': caso('ver'), 'GET /api/caso/documento': caso('ver'), 'POST /api/caso/rascunho': caso('total'), 'POST /api/caso/anexar': caso('total'), 'POST /api/caso/nao-se-aplica': caso('total'),
    'POST /api/indicacao/enviar': caso('total'), 'POST /api/caso/acao': caso('total'), 'POST /api/caso/observacao': caso('total'),
    'GET /api/cpf': ['indicacoes', 'total'], 'POST /api/indicacoes': ['indicacoes', 'total'],
    'POST /api/defesas': ['defesas', 'total'], 'POST /api/defesas/corrigir': ['defesas', 'total'], 'GET /api/monitorados': ['defesas', 'ver'], 'POST /api/monitorados': ['defesas', 'total'], 'POST /api/monitorados/remover': ['defesas', 'total'],
    'GET /api/prazos': ['prazos', 'ver'], 'GET /api/prazo': ['prazos', 'ver'], 'GET /api/prazo/arquivo': ['prazos', 'ver'], 'POST /api/prazo/ciencia': ['prazos', 'total'], 'POST /api/prazo/movimento': ['prazos', 'total'],
    'POST /api/prazo/anexar': ['prazos', 'total'], 'POST /api/prazo/entregar': ['prazos', 'total'], 'POST /api/prazo/baixa': ['prazos', 'total'], 'POST /api/prazo/mais-prazo': ['prazos', 'total'],
    'GET /api/faturas': ['faturas', 'ver'],
    'GET /api/chamados': ['suporte', 'ver'], 'GET /api/chamado': ['suporte', 'ver'], 'POST /api/chamados': ['suporte', 'total'], 'POST /api/chamado/responder': ['suporte', 'total'], 'GET /api/materiais': ['suporte', 'ver'], 'GET /api/material': ['suporte', 'ver'],
    'GET /api/comunicados': ['comunicados', 'ver'], 'POST /api/comunicados/lido': ['comunicados', 'ver'],
  };
  async function conferirArea(u, chave, corpo, qs) {
    const regra = AREA_DA_ROTA[chave];
    if (!regra || u.papel === 'admin') return;
    if (regra[0] === 'caso') await exigeCaso(u, chave.startsWith('GET ') ? qs.get('id') : corpo.id, regra[1]); else exigeArea(u, ...regra);
  }
  const casosDe = async (u) => (await bx.casos(u.empresaId)).filter((c) => u.areas[c.defesa ? 'defesas' : 'indicacoes'] !== 'nao');
  const cookie = (valor, segundos) => `${NOME_COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${segundos}${SEGURO ? '; Secure' : ''}`;

  // ---------- entrada: e-mail + senha → (empresa) → (código do app) → sessão ----------
  // O bloqueio é por e-mail: 5 erros seguidos (senha ou código, em qualquer conta do e-mail) bloqueiam todas por 15 minutos.
  const MSG_BLOQUEIO = `Muitas tentativas. Tente de novo em ${BLOQUEIO_MIN} minutos.`;
  const contasDoEmail = (email) => q(`SELECT u.*, p.situacao, p.nome AS empresa, p.exige_dois_passos AS exige FROM usuarios u JOIN parceiras p ON p.empresa_id = u.empresa_id
    WHERE u.email = ? ORDER BY p.nome, u.id`).all(email);
  const contaPorId = (id) => q('SELECT u.*, p.situacao, p.nome AS empresa, p.exige_dois_passos AS exige FROM usuarios u JOIN parceiras p ON p.empresa_id = u.empresa_id WHERE u.id = ?').get(id);
  const bloqueado = (email) => !!q('SELECT 1 FROM usuarios WHERE email = ? AND bloqueado_ate > ?').get(email, agora());
  const quemE = (c) => ({ empresaId: c.empresa_id, id: c.id, nome: c.nome });
  // Um erro a mais no e-mail; true quando bloqueou agora.
  function errou(email, contas, acao, ip) {
    const falhas = Math.max(0, ...contas.map((c) => c.falhas)) + 1, bloqueia = falhas >= MAX_FALHAS;
    q('UPDATE usuarios SET falhas = ?, bloqueado_ate = ? WHERE email = ?').run(bloqueia ? 0 : falhas, bloqueia ? new Date(Date.now() + BLOQUEIO_MIN * 60000).toISOString() : null, email);
    for (const c of contas) auditar(quemE(c), acao, null, bloqueia ? { bloqueado: true } : null, ip);
    return bloqueia;
  }
  function abrirSessao(conta, ctx, extra = {}) {
    const token = crypto.randomBytes(32).toString('base64url');
    q('UPDATE usuarios SET falhas = 0, bloqueado_ate = NULL WHERE email = ?').run(conta.email);
    q('DELETE FROM sessoes WHERE expira_em < ?').run(agora());
    q('INSERT INTO sessoes (token, usuario_id, expira_em, criada_em) VALUES (?,?,?,?)').run(hash(token), conta.id, emHoras(SESSAO_HORAS), agora());
    auditar(quemE(conta), 'login.ok', null, extra.detalhe || null, ctx.ip);
    ctx.cookie = cookie(token, SESSAO_HORAS * 3600);
    return { ok: true, ...(extra.resposta || {}) };
  }
  function novaEntrada(email, contas, usuarioId, sessaoAntiga) {
    q('DELETE FROM entradas WHERE expira_em < ?').run(agora());
    const token = crypto.randomBytes(32).toString('base64url');
    q('INSERT INTO entradas (token, email, contas, usuario_id, sessao_antiga, expira_em) VALUES (?,?,?,?,?,?)')
      .run(hash(token), email, JSON.stringify(contas), usuarioId ?? null, sessaoAntiga || null, new Date(Date.now() + ENTRADA_MIN * 60000).toISOString());
    return token;
  }
  function lerEntrada(token) {
    const e = q('SELECT * FROM entradas WHERE token = ?').get(hash(String(token || '')));
    // 400 (e não 401): a tela de quem já está dentro (trocar de empresa) não confunde com sessão encerrada
    if (!e || e.expira_em < agora()) throw new Erro(400, 'O tempo para concluir a entrada acabou. Entre de novo com seu e-mail e senha.');
    return { ...e, contas: JSON.parse(e.contas) };
  }
  // A conta já escolhida (senha certa): com o app ligado, pede o código; sem, abre a sessão.
  function seguirConta(conta, ctx, { entrada, sessaoAntiga } = {}) {
    if (conta.totp_segredo) {
      if (entrada) q('UPDATE entradas SET usuario_id = ? WHERE token = ?').run(conta.id, hash(entrada));
      const token = entrada || novaEntrada(conta.email, [conta.id], conta.id, sessaoAntiga);
      return { etapa: 'codigo', entrada: token, empresa: conta.empresa };
    }
    if (entrada) q('DELETE FROM entradas WHERE token = ?').run(hash(entrada));
    if (sessaoAntiga) q('DELETE FROM sessoes WHERE token = ?').run(sessaoAntiga);
    return abrirSessao(conta, ctx);
  }
  const contaUtil = (c) => c && c.ativo && c.senha && c.situacao === 'ativa';

  // ---------- "esqueci minha senha" (sem e-mail: avisa o administrador da parceira e a DEXSATA) ----------
  const janelas = { ip: new Map(), email: new Map() };
  function contar(mapa, chave, janelaMs) {
    const agoraMs = Date.now();
    if (mapa.size >= 5000) for (const [k, v] of mapa) if (agoraMs - v.inicio >= janelaMs) mapa.delete(k);
    let j = mapa.get(chave);
    if (!j || agoraMs - j.inicio >= janelaMs) { j = { inicio: agoraMs, n: 0 }; mapa.set(chave, j); }
    j.n++;
    return j.n;
  }
  // PONTO DE EXTENSÃO — envio do link de redefinição direto para a pessoa. Hoje não há serviço de e-mail: a função não faz nada
  // e devolve false (o pedido fica para o administrador da parceira, em Equipe, e para a DEXSATA, em Acesso ao Portal).
  // Quando houver serviço de e-mail, passe opcoes.correio = async ({ para, nome, empresa, link, validoAte }) => {…} (ou ligue
  // aqui o serviço escolhido): esta função gera o convite de redefinição (72 h, uso único) e o entrega; o pedido continua
  // aberto até a senha ser redefinida, como hoje. O endereço público do Portal vem de DX_PORTAL_URL_PUBLICA (ou opcoes.urlPublica).
  async function enviarLinkPorEmail(conta) {
    const correio = opcoes.correio;
    const url = String(opcoes.urlPublica || process.env.DX_PORTAL_URL_PUBLICA || '').replace(/\/+$/, '');
    if (typeof correio !== 'function' || !url) return false;
    const token = novoConvite(conta.id);
    await correio({ para: conta.email, nome: conta.nome, empresa: conta.empresa, link: `${url}/#convite=${token}`, validoAte: q('SELECT expira_em FROM convites WHERE token = ?').get(hash(token)).expira_em });
    auditar(quemE(conta), 'senha.link-enviado', `usuario:${conta.id}`, null, null);
    return true;
  }

  // Erros de entrada por endereço de origem e, para e-mail que não existe, o mesmo bloqueio de 5 erros de quem existe: a resposta é
  // igual nos dois casos e ninguém descobre quais e-mails têm conta.
  const errosIp = new Map(), errosSemConta = new Map();
  const ipPreso = (ctx) => { const j = errosIp.get(ctx.ip || '?'); if (j && Date.now() - j.inicio < ENTRAR_IP.janelaMs && j.n >= ENTRAR_IP.max) throw new Erro(429, 'Muitas tentativas deste endereço. Tente de novo em 15 minutos.'); };
  const erroDoIp = (ctx) => contar(errosIp, ctx.ip || '?', ENTRAR_IP.janelaMs);
  function semConta(email) {
    const chave = email.slice(0, 260), j = errosSemConta.get(chave);
    if (j && j.ate > Date.now()) throw new Erro(429, MSG_BLOQUEIO);
    if (errosSemConta.size >= 5000) errosSemConta.delete(errosSemConta.keys().next().value);
    const n = ((j && j.n) || 0) + 1;
    errosSemConta.set(chave, n >= MAX_FALHAS ? { n: 0, ate: Date.now() + BLOQUEIO_MIN * 60000 } : { n, ate: 0 });
  }

  // ---------- rotas públicas (sem sessão) ----------
  const publicas = {
    'POST /api/entrar': async (corpo, ctx) => {
      const email = String(corpo.email || '').trim().toLowerCase(); const senha = String(corpo.senha || '');
      ipPreso(ctx);
      const contas = contasDoEmail(email);
      const falha = new Erro(401, 'E-mail ou senha incorretos.');
      if (!contas.length) { erroDoIp(ctx); semConta(email); senhaConfere(senha, SENHA_NENHUMA); throw falha; }
      if (bloqueado(email)) throw new Erro(429, MSG_BLOQUEIO);
      // a senha é conferida em cada conta do e-mail: valem só as contas em que ela confere
      const certas = contas.filter((c) => c.ativo && c.senha && senhaConfere(senha, c.senha));
      if (!certas.length) {
        if (!contas.some((c) => c.ativo && c.senha)) senhaConfere(senha, SENHA_NENHUMA);
        erroDoIp(ctx); errou(email, contas, 'login.falha', ctx.ip); throw falha;
      }
      for (const c of certas) if (!c.senha.startsWith('s2:')) q('UPDATE usuarios SET senha = ? WHERE id = ? AND senha = ?').run(senhaHash(senha), c.id, c.senha);
      const ativas = certas.filter((c) => c.situacao === 'ativa');
      if (!ativas.length) throw new Erro(403, 'O acesso desta empresa ao portal está suspenso. Fale com a DEXSATA.');
      if (ativas.length > 1) {
        const entrada = novaEntrada(email, ativas.map((c) => c.id), null, null);
        return { etapa: 'empresa', entrada, empresas: ativas.map((c) => ({ conta: c.id, empresa: c.empresa })) };
      }
      return seguirConta(ativas[0], ctx);
    },
    // Mais de uma empresa com essa senha: a pessoa escolhe uma (só entre as da lista da etapa anterior).
    'POST /api/entrar/empresa': async (corpo, ctx) => {
      const e = lerEntrada(corpo.entrada), id = Number(corpo.conta);
      if (e.usuario_id || !e.contas.includes(id)) throw new Erro(400, 'Escolha uma das empresas da lista.');
      if (bloqueado(e.email)) { q('DELETE FROM entradas WHERE token = ?').run(hash(corpo.entrada)); throw new Erro(429, MSG_BLOQUEIO); }
      const c = contaPorId(id);
      if (!contaUtil(c) || c.email !== e.email) throw new Erro(403, 'O acesso desta conta ao portal não está disponível. Fale com a DEXSATA.');
      return seguirConta(c, ctx, { entrada: String(corpo.entrada) });
    },
    // O código do app (ou um código de recuperação). Erro soma no bloqueio do e-mail.
    'POST /api/entrar/codigo': async (corpo, ctx) => {
      ipPreso(ctx);
      const e = lerEntrada(corpo.entrada);
      if (!e.usuario_id) throw new Erro(400, 'Escolha a empresa primeiro.');
      const fim = () => q('DELETE FROM entradas WHERE token = ?').run(hash(corpo.entrada));
      if (bloqueado(e.email)) { fim(); throw new Erro(429, MSG_BLOQUEIO); }
      const c = contaPorId(e.usuario_id);
      if (!contaUtil(c) || c.email !== e.email) { fim(); throw new Erro(403, 'O acesso desta conta ao portal não está disponível. Fale com a DEXSATA.'); }
      if (!c.totp_segredo) { fim(); return seguirConta(c, ctx, { sessaoAntiga: e.sessao_antiga }); }   // os dois passos foram tirados no meio
      const como = conferirCodigo(c, corpo.codigo);
      if (!como) {
        erroDoIp(ctx);
        if (errou(e.email, contasDoEmail(e.email), 'dois-passos.falha', ctx.ip)) { fim(); throw new Erro(429, MSG_BLOQUEIO); }
        throw new Erro(400, 'Código incorreto. Confira o código de 6 dígitos no app autenticador (ou use um código de recuperação).');
      }
      fim();
      if (e.sessao_antiga) q('DELETE FROM sessoes WHERE token = ?').run(e.sessao_antiga);
      if (como === 'recuperacao') {
        const restam = codigosRestantes(c.id);
        auditar(quemE(c), 'dois-passos.recuperacao-usada', null, { restam }, ctx.ip);
        return abrirSessao(c, ctx, { detalhe: { recuperacao: true }, resposta: { recuperacao: true, codigosRestantes: restam } });
      }
      return abrirSessao(c, ctx);
    },
    'POST /api/convite': async (corpo, ctx) => {
      ipPreso(ctx);
      const c = q('SELECT c.token, c.usuario_id, c.expira_em, c.usado_em, u.nome, u.email, u.empresa_id, u.senha IS NOT NULL AS comSenha FROM convites c JOIN usuarios u ON u.id = c.usuario_id WHERE c.token = ?').get(hash(String(corpo.token || '')));
      if (!c || c.usado_em || c.expira_em < agora()) erroDoIp(ctx);
      if (!c || c.usado_em || c.expira_em < agora()) throw new Erro(400, 'Este link não vale mais. Peça um novo ao administrador da sua empresa.');
      // quem já tinha senha recebeu um link de redefinição: a tela diz "Crie uma nova senha"
      if (corpo.senha === undefined) return { nome: c.nome, redefinicao: !!c.comSenha };
      senhaForte(corpo.senha);
      emTransacao(() => {
        q('UPDATE usuarios SET senha = ? WHERE id = ?').run(senhaHash(corpo.senha), c.usuario_id);
        q('UPDATE usuarios SET falhas = 0, bloqueado_ate = NULL WHERE email = ?').run(c.email);
        q('UPDATE convites SET usado_em = ? WHERE token = ?').run(agora(), c.token);
        q('DELETE FROM sessoes WHERE usuario_id = ?').run(c.usuario_id);
        q('DELETE FROM entradas WHERE usuario_id = ?').run(c.usuario_id);
        const pedidos = q("UPDATE pedidos_senha SET resolvido_em = ?, resolvido_como = 'senha.redefinida' WHERE usuario_id = ? AND resolvido_em IS NULL").run(agora(), c.usuario_id).changes;
        auditar({ empresaId: c.empresa_id, id: c.usuario_id, nome: c.nome }, c.comSenha ? 'senha.redefinida' : 'senha.definida', null, pedidos ? { pedidoResolvido: true } : null, ctx.ip);
      });
      return { ok: true };
    },
    // Sempre a mesma resposta, exista ou não o e-mail. Registra um pedido aberto para cada conta ativa do e-mail.
    'POST /api/senha/esqueci': async (corpo, ctx) => {
      if (contar(janelas.ip, ctx.ip || '?', ESQUECI.ipJanelaMs) > ESQUECI.ipMax) throw new Erro(429, 'Muitos pedidos deste endereço. Tente de novo mais tarde.');
      const email = String(corpo.email || '').trim().toLowerCase().slice(0, 260);
      const resposta = { ok: true, mensagem: RESPOSTA_ESQUECI };
      if (!emailOk(email) || contar(janelas.email, email, ESQUECI.emailJanelaMs) > ESQUECI.emailMax) return resposta;
      for (const c of contasDoEmail(email).filter((x) => x.ativo && x.situacao === 'ativa')) {
        if (q('SELECT 1 FROM pedidos_senha WHERE usuario_id = ? AND resolvido_em IS NULL').get(c.id)) continue;
        q('INSERT INTO pedidos_senha (usuario_id, pedido_em, ip) VALUES (?,?,?)').run(c.id, agora(), ctx.ip || null);
        auditar(quemE(c), 'senha.pedida', `usuario:${c.id}`, null, ctx.ip);
        try { await enviarLinkPorEmail(c); } catch (e) { console.error(agora(), 'envio do link de redefinição falhou', e && e.message); }
      }
      return resposta;
    },
  };
  // ---------- envio repetido: a tela manda uma chave por formulário; a mesma chave em até 10 minutos devolve o mesmo resultado ----------
  // (clique duplo, ou nova tentativa depois de a resposta se perder no caminho, não cria um segundo negócio). Falha não é lembrada.
  const enviados = new Map();
  function umaVez(u, rota, chave, fn) {
    chave = typeof chave === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(chave) ? `${u.id}|${rota}|${chave}` : '';
    if (!chave) return fn();
    const agoraMs = Date.now();
    for (const [k, v] of enviados) if (agoraMs - v.em > 600000) enviados.delete(k);
    const ja = enviados.get(chave);
    if (ja) return ja.p;
    const e = { em: agoraMs, p: fn() };
    e.p.catch(() => { if (enviados.get(chave) === e) enviados.delete(chave); });
    enviados.set(chave, e);
    return e.p;
  }

  // O colega da mesma empresa da sessão (outra empresa: 404, como se não existisse). proprio: a própria pessoa também vale.
  function colegaDe(u, id, proprio) {
    const alvo = q('SELECT id, empresa_id, nome, email FROM usuarios WHERE id = ?').get(Number(id) || 0);
    if (!alvo || alvo.empresa_id !== u.empresaId) throw new Erro(404, 'Usuário não encontrado.');
    if (!proprio && alvo.id === u.id) throw new Erro(400, 'Você não pode alterar o próprio acesso.');
    return alvo;
  }
  // Trocar o e-mail (login) de uma conta: único na empresa; derruba as sessões e as entradas em andamento da conta.
  function trocarEmail(alvo, novo, quem, ctx) {
    const email = emailDe(novo);
    if (email === alvo.email) return { ok: true, mudou: false };
    return emTransacao(() => {
      if (q('SELECT 1 FROM usuarios WHERE empresa_id = ? AND email = ? AND id <> ?').get(alvo.empresa_id, email, alvo.id)) throw new Erro(409, 'Já existe um usuário com este e-mail nesta empresa.');
      q('UPDATE usuarios SET email = ?, falhas = 0, bloqueado_ate = NULL WHERE id = ?').run(email, alvo.id);
      q('DELETE FROM sessoes WHERE usuario_id = ?').run(alvo.id);
      q('DELETE FROM entradas WHERE email = ?').run(alvo.email);
      // o link de senha que foi para o e-mail antigo deixa de valer: quem o recebeu não entra na conta
      const link = q('UPDATE convites SET usado_em = ? WHERE usuario_id = ? AND usado_em IS NULL AND expira_em > ?').run(agora(), alvo.id, agora()).changes > 0;
      auditar(quem, 'usuario.email', `usuario:${alvo.id}`, { de: alvo.email, para: email }, ctx.ip);
      return { ok: true, mudou: true, ...(link ? { linkCancelado: true } : {}) };
    });
  }

  // ---------- rotas da parceira (com sessão) ----------
  // ---- novidades do painel ----
  const avisosDe = (u) => ({ ...AVISOS_PADRAO, ...JSON.parse(q('SELECT prefs FROM avisos WHERE usuario_id = ?').get(u.id)?.prefs || '{}') });
  // Abrir o caso ou o chamado marca o que ESTA pessoa viu. Só roda depois de o Bitrix24 confirmar que o negócio é da empresa dela.
  const viu = (u, id, msgs, etapa = '', fase = '') => q(`INSERT INTO vistos (usuario_id, negocio_id, msg, etapa, fase) VALUES (?,?,?,?,?)
    ON CONFLICT(usuario_id, negocio_id) DO UPDATE SET msg = max(msg, excluded.msg), etapa = excluded.etapa, fase = excluded.fase`)
    .run(u.id, id, msgs.reduce((n, m) => Math.max(n, m.id || 0), 0), etapa, fase);
  // As conversas da empresa são lidas no máximo uma vez por minuto; quem chega durante a leitura espera a mesma.
  const respostas = Object.create(null);
  const respostasDe = (empresaId) => {
    const g = respostas[empresaId];
    if (g && Date.now() - g.em < 60000) return g.p;
    const e = respostas[empresaId] = { em: Date.now(), p: bx.ultimasRespostas(empresaId) };
    e.p.catch(() => { if (respostas[empresaId] === e) delete respostas[empresaId]; });
    return e.p;
  };

  // ---- dados da defesa e da indicação, iguais ao criar e ao corrigir ----
  function defesaDe(corpo) {
    const d = { processo: texto(corpo.processo, 0, 40), tribunal: texto(corpo.tribunal, 3, 160, 'Informe o tribunal e a vara.'), autor: texto(corpo.autor, 3, 160, 'Informe o autor da ação.'), tipoAcao: texto(corpo.tipoAcao, 3, 160, 'Informe o tipo de ação.'),
      ar: String(corpo.ar || ''), audienciaEm: '', resumo: texto(corpo.resumo, 0, 4000), contra: corpo.contra === 'Sócio' ? 'Sócio' : 'CNPJ da empresa' };
    if (soDigitos(d.processo).length !== 20) throw new Erro(400, 'O número do processo (CNJ) tem 20 dígitos.');
    if (d.ar && (!/^\d{4}-\d{2}-\d{2}$/.test(d.ar) || Number.isNaN(Date.parse(d.ar)) || d.ar > Bitrix.hojeBR())) throw new Erro(400, 'Data de recebimento do AR inválida.');
    if (corpo.audiencia === true) {   // hora de Brasília
      const a = String(corpo.audienciaEm || '');
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(a) || Number.isNaN(Date.parse(a))) throw new Erro(400, 'Informe o dia e a hora da audiência.');
      d.audienciaEm = `${a}:00-03:00`;
    }
    return d;
  }
  const nomeDoCliente = (v) => { const n = texto(v, 0, 120).replace(/\s+/g, ' '); if (n.split(' ').length < 2) throw new Erro(400, 'Informe o nome completo do cliente.'); return n; };
  const cpfDe = (v) => { const c = soDigitos(v || ''); if (c.length !== 11 || !docValido(c)) throw new Erro(400, 'CPF inválido.'); return c; };
  async function servicoDe(corpo) {
    const op = await bx.opcoes(), d = { tese: String(corpo.tese || ''), procedimento: String(corpo.procedimento || ''), resumo: texto(corpo.resumo, 0, 4000), urgente: corpo.urgente === true };
    if (!op.teses.includes(d.tese)) throw new Erro(400, 'Escolha o serviço.');
    if (op.comProcedimento.includes(d.tese)) { if (!op.procedimentos.includes(d.procedimento)) throw new Erro(400, 'Escolha o procedimento.'); } else d.procedimento = '';
    return d;
  }

  const rotas = {
    'GET /api/eu': async (u) => {
      let e = {}; try { e = await bx.empresa(u.empresaId); } catch { /* o portal abre mesmo se o Bitrix24 estiver fora */ }
      // as outras empresas em que o mesmo e-mail tem conta ativa (para "Trocar de empresa"): só o nome da empresa
      const outras = q(`SELECT u.id AS conta, p.nome AS empresa FROM usuarios u JOIN parceiras p ON p.empresa_id = u.empresa_id
        WHERE u.email = ? AND u.id <> ? AND u.ativo = 1 AND u.senha IS NOT NULL AND p.situacao = 'ativa' ORDER BY p.nome`).all(u.email, u.id);
      return { versao: VERSAO, nome: u.nome, email: u.email, avisos: avisosDe(u), empresa: e.nome || u.empresa, codigo: e.codigo || '', admin: u.papel === 'admin', perfil: u.perfil, perfilNome: u.perfilNome, areas: u.areas,
        doisPassos: { ativo: u.totp, exigido: u.exige, disponivel: !!CHAVE, codigosRestantes: u.totp ? codigosRestantes(u.id) : 0 }, outrasEmpresas: outras };
    },
    'POST /api/sair': async (u, _c, _q, ctx) => { q('DELETE FROM sessoes WHERE token = ?').run(u.tokenHash); ctx.cookie = cookie('', 0); return { ok: true }; },
    'POST /api/senha': async (u, corpo, _q, ctx) => {
      const atual = q('SELECT senha FROM usuarios WHERE id = ?').get(u.id);
      if (bloqueado(u.email)) throw new Erro(429, MSG_BLOQUEIO);
      if (!senhaConfere(String(corpo.atual || ''), atual.senha)) {
        if (errou(u.email, contasDoEmail(u.email), 'senha.falha', ctx.ip)) throw new Erro(429, MSG_BLOQUEIO);
        throw new Erro(400, 'A senha atual não confere.');
      }
      senhaForte(corpo.nova);
      q('UPDATE usuarios SET senha = ? WHERE id = ?').run(senhaHash(corpo.nova), u.id);
      q('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?').run(u.id, u.tokenHash);
      q("UPDATE pedidos_senha SET resolvido_em = ?, resolvido_como = 'senha.trocada' WHERE usuario_id = ? AND resolvido_em IS NULL").run(agora(), u.id);
      auditar(u, 'senha.trocada', null, null, ctx.ip);
      return { ok: true };
    },
    'POST /api/conta/nome': async (u, corpo, _q, ctx) => {
      const nome = nomeCompleto(corpo.nome);
      if (nome === u.nome) return { ok: true, nome, mudou: false };
      q('UPDATE usuarios SET nome = ? WHERE id = ?').run(nome, u.id);
      auditar({ ...u, nome }, 'conta.nome', `usuario:${u.id}`, { de: u.nome, para: nome }, ctx.ip);
      return { ok: true, nome, mudou: true };
    },
    // ---- confirmação em dois passos (app autenticador) ----
    // 1. iniciar: uma chave nova (ainda não vale) e o QR code; 2. ativar: o código do app confirma, a chave passa a valer e saem
    // os 8 códigos de recuperação (só desta vez); desativar: senha + código (do app ou de recuperação).
    'POST /api/dois-passos/iniciar': async (u) => {
      if (!CHAVE) throw new Erro(503, 'A confirmação em dois passos ainda não está disponível neste Portal. Fale com a DEXSATA.');
      if (u.totp) throw new Erro(409, 'A confirmação em dois passos já está ativa.');
      const segredo = TOTP.novoSegredo(), uri = TOTP.uri({ segredo, conta: `${u.email} (${u.empresa})`, emissor: 'DEXSATA' });
      q('UPDATE usuarios SET totp_pendente = ? WHERE id = ?').run(cifrar(segredo, u.id), u.id);
      return { chave: TOTP.agrupada(segredo), uri, qr: QR.dataUri(uri) };
    },
    'POST /api/dois-passos/ativar': async (u, corpo, _q, ctx) => {
      if (u.totp) throw new Erro(409, 'A confirmação em dois passos já está ativa.');
      const linha = q('SELECT totp_pendente FROM usuarios WHERE id = ?').get(u.id), segredo = decifrar(linha.totp_pendente, u.id);
      if (!segredo) throw new Erro(400, 'Comece de novo: toque em "Ativar confirmação em dois passos".');
      const passo = TOTP.conferir(segredo, corpo.codigo);
      if (passo === null) throw new Erro(400, 'Código incorreto. Confira o código de 6 dígitos no app e tente de novo (o celular precisa estar com a hora certa).');
      const codigos = emTransacao(() => {
        q('UPDATE usuarios SET totp_segredo = totp_pendente, totp_pendente = NULL, totp_ativo_em = ?, totp_passo = ? WHERE id = ?').run(agora(), passo, u.id);
        q('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?').run(u.id, u.tokenHash);
        auditar(u, 'dois-passos.ativado', `usuario:${u.id}`, null, ctx.ip);
        return novosCodigos(u.id);
      });
      return { ok: true, codigos };
    },
    'POST /api/dois-passos/desativar': async (u, corpo, _q, ctx) => {
      if (!u.totp) throw new Erro(409, 'A confirmação em dois passos não está ativa.');
      if (bloqueado(u.email)) throw new Erro(429, MSG_BLOQUEIO);
      const c = contaPorId(u.id);
      if (!senhaConfere(String(corpo.senha || ''), c.senha) || !conferirCodigo(c, corpo.codigo)) {
        if (errou(u.email, contasDoEmail(u.email), 'dois-passos.falha', ctx.ip)) throw new Erro(429, MSG_BLOQUEIO);
        throw new Erro(400, 'Senha ou código incorretos.');
      }
      semDoisPassos(u.id);
      auditar(u, 'dois-passos.desativado', `usuario:${u.id}`, null, ctx.ip);
      return { ok: true, exigido: u.exige };
    },
    // Trocar de empresa (mesmo e-mail com conta em outra parceira): pede SEMPRE a senha daquela conta (e o código do app, se ela
    // tiver), mesmo que a senha seja igual — a sessão aberta prova só a conta atual, nunca a outra. A sessão atual sai no fim.
    'POST /api/trocar-empresa': async (u, corpo, _q, ctx) => {
      const c = contaPorId(Number(corpo.conta) || 0);
      if (!c || c.email !== u.email || c.id === u.id || !contaUtil(c)) throw new Erro(404, 'Empresa não encontrada.');
      if (bloqueado(u.email)) throw new Erro(429, MSG_BLOQUEIO);
      if (!senhaConfere(String(corpo.senha || ''), c.senha)) {
        if (errou(u.email, contasDoEmail(u.email), 'login.falha', ctx.ip)) throw new Erro(429, MSG_BLOQUEIO);
        throw new Erro(400, `Senha incorreta para ${c.empresa}.`);
      }
      auditar(u, 'login.troca-empresa', `usuario:${c.id}`, { para: c.empresa }, ctx.ip);
      return seguirConta(c, ctx, { sessaoAntiga: u.tokenHash });
    },

    'GET /api/opcoes': async () => ({ ...(await bx.opcoes()), aceites: ACEITES }),
    'GET /api/casos': async (u) => casosDe(u),
    'GET /api/caso': async (u, _c, qs) => { const c = await bx.caso(u.empresaId, qs.get('id')); viu(u, c.id, [], c.etapa, `${c.fase}|${c.faseEm}`); return u.areas.prazos === 'nao' ? { ...c, prazos: [] } : c; },
    // A mensagem do caso só conta como vista na aba Observações. Só altera a linha da própria pessoa, que nasce ao abrir o caso.
    'POST /api/caso/lido': async (u, corpo) => { const n = Number(corpo.msg); if (Number.isSafeInteger(n) && n > 0) q('UPDATE vistos SET msg = max(msg, ?) WHERE usuario_id = ? AND negocio_id = ?').run(n, u.id, Number(corpo.id) || 0); return { ok: true }; },
    // Novidades do painel: respostas da DEXSATA ainda não vistas (últimos 30 dias) e o que esta pessoa já viu de cada caso.
    'GET /api/novidades': async (u) => {
      const vistos = Object.fromEntries(q('SELECT negocio_id AS id, msg, etapa, fase FROM vistos WHERE usuario_id = ?').all(u.id).map(({ id, ...v }) => [id, v]));
      const semCasos = u.areas.indicacoes === 'nao' || u.areas.defesas === 'nao', meus = semCasos ? new Set((await casosDe(u)).map((c) => c.id)) : null;
      const daArea = (r) => (r.tipo === 'chamado' ? u.areas.suporte !== 'nao' : r.tipo === 'prazo' ? u.areas.prazos !== 'nao' : !meus || meus.has(r.id));
      const l = (await respostasDe(u.empresaId)).filter(daArea), limite = Date.now() - 30 * 86400000;
      return { respostas: l.filter((r) => r.msg > (vistos[r.id]?.msg || 0) && !(Date.parse(r.quando) < limite)).map(({ msg, ...r }) => r), vistos };
    },
    'GET /api/cpf': async (u, _c, qs) => {
      const cpf = soDigitos(qs.get('n') || '');
      if (cpf.length !== 11 || !docValido(cpf)) throw new Erro(400, 'CPF inválido.');
      return bx.cpfNaCarteira(u.empresaId, cpf);
    },
    'POST /api/indicacoes': async (u, corpo, _q, ctx) => umaVez(u, 'indicacoes', corpo.chave, async () => {
      const d = { ...(await servicoDe(corpo)), casoOrigem: 0 };
      if (corpo.casoOrigem) {   // indicação incidental: o cliente vem de um caso da própria parceira
        const origem = await bx.caso(u.empresaId, corpo.casoOrigem);
        if (origem.defesa || !origem.cliente) throw new Erro(400, 'Escolha um cliente da sua carteira.');
        d.casoOrigem = origem.id; d.nome = origem.cliente;
        if (d.resumo.length < 20) throw new Erro(400, 'Descreva o novo pedido em pelo menos 20 caracteres.');
      } else {
        d.nome = nomeDoCliente(corpo.nome); d.cpf = cpfDe(corpo.cpf); d.telefone = telefoneDe(corpo.telefone);
      }
      const r = await bx.criarIndicacao(u.empresaId, `${u.nome} <${u.email}>`, d);
      auditar(u, d.casoOrigem ? 'indicacao.incidental.criada' : 'indicacao.criada', `negocio:${r.id}`, { numero: r.numero, tese: d.tese }, ctx.ip);
      return r;
    }),
    'POST /api/caso/rascunho': async (u, corpo, _q, ctx) => {
      // CPF e WhatsApp em branco: ficam os já informados. Sem o serviço, muda só o resumo e a urgência.
      const d = corpo.tese ? { ...(await servicoDe(corpo)), nome: corpo.nome ? nomeDoCliente(corpo.nome) : '', cpf: corpo.cpf ? cpfDe(corpo.cpf) : '', telefone: corpo.telefone ? telefoneDe(corpo.telefone) : '' }
        : { resumo: texto(corpo.resumo, 0, 4000), urgente: corpo.urgente === true };
      const r = await bx.editarRascunho(u.empresaId, corpo.id, d, u.nome);
      auditar(u, 'rascunho.corrigido', `negocio:${Number(corpo.id)}`, null, ctx.ip);
      return { ok: true, ...r };
    },
    'POST /api/caso/anexar': async (u, corpo, _q, ctx) => {
      const a = pdf(corpo);
      const checklist = await bx.anexar(u.empresaId, corpo.id, String(corpo.item || ''), a.nome, a.base64);
      auditar(u, 'documento.anexado', `negocio:${Number(corpo.id)}`, { item: String(corpo.item), arquivo: a.nome }, ctx.ip);
      return { checklist };
    },
    'POST /api/caso/nao-se-aplica': async (u, corpo, _q, ctx) => {
      const desfazer = corpo.desfazer === true, j = desfazer ? null : texto(corpo.justificativa, 10, 500, 'Explique em pelo menos 10 caracteres por que o documento não se aplica.');
      const checklist = await bx.naoSeAplica(u.empresaId, corpo.id, String(corpo.item || ''), j, corpo.n);
      auditar(u, desfazer ? 'documento.reaberto' : 'documento.nao-se-aplica', `negocio:${Number(corpo.id)}`, { item: String(corpo.item) }, ctx.ip);
      return { checklist };
    },
    'GET /api/caso/documento': async (u, _c, qs, ctx) => {
      const arquivo = await bx.baixarDocumento(u.empresaId, qs.get('id'), String(qs.get('item') || ''), qs.get('n'));
      auditar(u, 'documento.baixado', `negocio:${Number(qs.get('id'))}`, { arquivo: arquivo.nome }, ctx.ip); return { arquivo };
    },
    'POST /api/indicacao/enviar': async (u, corpo, _q, ctx) => {
      const item = await bx.resumoCaso(u.empresaId, corpo.id);
      const marcados = Array.isArray(corpo.aceites) ? corpo.aceites : [];
      if (!item.defesa && !ACEITES.every((a) => marcados.includes(a))) throw new Erro(400, 'Marque os quatro aceites obrigatórios para enviar.');
      const quando = agora();
      await bx.enviarIndicacao(u.empresaId, item.id, quando);
      if (!item.defesa) for (const a of ACEITES) q('INSERT INTO aceites (empresa_id, usuario_id, negocio_id, termo, quando, ip) VALUES (?,?,?,?,?,?)').run(u.empresaId, u.id, item.id, a, quando, ctx.ip);
      auditar(u, item.defesa ? 'defesa.enviada' : 'indicacao.enviada', `negocio:${item.id}`, { numero: item.numero }, ctx.ip);
      return { ok: true };
    },
    'POST /api/defesas': async (u, corpo, _q, ctx) => umaVez(u, 'defesas', corpo.chave, async () => {
      const d = defesaDe(corpo), r = await bx.criarDefesa(u.empresaId, `${u.nome} <${u.email}>`, d);
      auditar(u, 'defesa.criada', `negocio:${r.id}`, { numero: r.numero, processo: d.processo }, ctx.ip);
      return r;
    }),
    'POST /api/defesas/corrigir': async (u, corpo, _q, ctx) => {
      await bx.corrigirDefesa(u.empresaId, corpo.id, defesaDe(corpo));
      auditar(u, 'rascunho.corrigido', `negocio:${Number(corpo.id)}`, null, ctx.ip);
      return { ok: true };
    },
    'POST /api/caso/acao': async (u, corpo, _q, ctx) => {
      const acao = String(corpo.acao || '');
      // Recusar o orçamento exige o motivo (com o texto, quando é "Outro"): vai ao Bitrix24 e o comercial da DEXSATA tenta recuperar.
      let recusa = null;
      if (acao === 'recusar-orcamento') {
        const motivo = String(corpo.motivo || '');
        if (!Bitrix.MOTIVOS_RECUSA.includes(motivo)) throw new Erro(400, 'Escolha o motivo da recusa.');
        const detalhe = textoPuro(corpo.detalhe, motivo === 'Outro' ? 5 : 0, 300, motivo === 'Outro' ? 'Conte o motivo da recusa' : 'Detalhe', true);
        recusa = { motivo, detalhe, autor: u.nome };
      }
      const r = await bx.acaoCaso(u.empresaId, corpo.id, acao, agora(), recusa ? { recusa } : {});
      auditar(u, `caso.${acao}`, `negocio:${Number(corpo.id)}`, { numero: r.numero, etapa: r.etapa, ...(recusa ? { motivo: recusa.motivo } : {}) }, ctx.ip);
      return { ok: true, etapa: r.etapa };
    },
    'POST /api/caso/observacao': async (u, corpo, _q, ctx) => umaVez(u, 'observacao', corpo.chave, async () => {
      const observacoes = await bx.observar(u.empresaId, corpo.id, u.nome, texto(corpo.texto, 2, 2000, 'Escreva a mensagem.'));
      auditar(u, 'caso.observacao', `negocio:${Number(corpo.id)}`, null, ctx.ip);
      delete respostas[u.empresaId]; return { observacoes };
    }),

    'GET /api/monitorados': async (u) => { const e = await bx.empresa(u.empresaId); return { cnpj: e.cnpj, itens: e.monitorados }; },
    'POST /api/monitorados': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const documento = soDigitos(corpo.documento || ''), nome = texto(corpo.nome, 3, 120, 'Informe o nome.').replace(/\|/g, ' '), papel = texto(corpo.papel, 0, 40).replace(/\|/g, ' ') || 'Sócio';
      if (![11, 14].includes(documento.length) || !docValido(documento)) throw new Erro(400, 'CPF ou CNPJ inválido.');
      await bx.incluirMonitorado(u.empresaId, { tipo: documento.length === 11 ? 'CPF' : 'CNPJ', documento, nome, papel });
      auditar(u, 'monitorado.incluido', null, { documento: `…${documento.slice(-4)}` }, ctx.ip);
      return { ok: true };
    },
    // Só o administrador da empresa remove; sai da empresa da sessão (o documento de outra empresa não é achado: 404).
    'POST /api/monitorados/remover': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const pedido = String(corpo.documento || '').trim(), ref = /^[0-9a-f]{16}$/.test(pedido) ? pedido : soDigitos(pedido);
      if (!(ref.length === 16 || ref.length === 11 || ref.length === 14)) throw new Erro(400, 'Documento inválido.');
      const r = await bx.removerMonitorado(u.empresaId, ref);
      auditar(u, 'monitorado.removido', null, { documento: R.mascara(r.documento), tipo: r.tipo === 'CNPJ' || r.documento.length === 14 ? 'CNPJ' : 'CPF', nome: String(r.nome || '').slice(0, 120) }, ctx.ip);
      return { ok: true };
    },

    // Comunicados da DEXSATA para a empresa da sessão (os para todas e os só para ela). naoLidos: os em vigor que esta pessoa
    // ainda não marcou; anteriores: o resto (lidos, encerrados ou vencidos), do mais novo ao mais antigo.
    'GET /api/comunicados': async (u) => {
      const hoje = Bitrix.hojeBR();
      const l = q(`SELECT c.id, c.titulo, c.texto, c.criado_em AS criadoEm, c.expira_em AS expiraEm, c.encerrado_em AS encerradoEm, l.lido_em AS lidoEm
        FROM comunicados c LEFT JOIN leituras l ON l.comunicado_id = c.id AND l.usuario_id = ?
        WHERE c.alvo = 'todas' OR c.alvo = ? ORDER BY c.id DESC LIMIT 100`).all(u.id, String(u.empresaId))
        .map((c) => ({ id: c.id, titulo: c.titulo, texto: c.texto, criadoEm: c.criadoEm, expiraEm: c.expiraEm || '', lidoEm: c.lidoEm || '', ativo: !c.encerradoEm && (!c.expiraEm || c.expiraEm >= hoje) }));
      return { naoLidos: l.filter((c) => c.ativo && !c.lidoEm), anteriores: l.filter((c) => !c.ativo || c.lidoEm).slice(0, 50) };
    },
    'POST /api/comunicados/lido': async (u, corpo, _q, ctx) => {
      const c = q("SELECT id FROM comunicados WHERE id = ? AND (alvo = 'todas' OR alvo = ?)").get(Number(corpo.id) || 0, String(u.empresaId));
      if (!c) throw new Erro(404, 'Comunicado não encontrado.');
      const r = q('INSERT OR IGNORE INTO leituras (comunicado_id, usuario_id, lido_em) VALUES (?,?,?)').run(c.id, u.id, agora());
      if (r.changes) auditar(u, 'comunicado.lido', `comunicado:${c.id}`, null, ctx.ip);
      return { ok: true };
    },

    'GET /api/prazos': async (u) => bx.prazos(u.empresaId),
    'POST /api/prazo/ciencia': async (u, corpo, _q, ctx) => { await bx.ciencia(u.empresaId, corpo.id, u.nome, agora()); auditar(u, 'prazo.ciencia', `negocio:${Number(corpo.id)}`, null, ctx.ip); return { ok: true }; },
    'GET /api/prazo': async (u, _c, qs) => { const mensagens = await bx.conversaPrazo(u.empresaId, qs.get('id')); viu(u, Number(qs.get('id')), mensagens); return { mensagens }; },
    'GET /api/prazo/arquivo': async (u, _c, qs, ctx) => {
      const arquivo = await bx.baixarDoPrazo(u.empresaId, qs.get('id'), qs.get('n'));
      auditar(u, 'documento.baixado', `negocio:${Number(qs.get('id'))}`, { arquivo: arquivo.nome }, ctx.ip); return { arquivo };
    },
    'POST /api/prazo/movimento': async (u, corpo, _q, ctx) => umaVez(u, 'movimento', corpo.chave, async () => {
      const mensagens = await bx.movimentar(u.empresaId, corpo.id, u.nome, texto(corpo.texto, 5, 2000, 'Escreva pelo menos 5 caracteres.'));
      auditar(u, 'prazo.movimento', `negocio:${Number(corpo.id)}`, null, ctx.ip); delete respostas[u.empresaId]; return { mensagens };
    }),
    'POST /api/prazo/anexar': async (u, corpo, _q, ctx) => { const a = pdf(corpo); await bx.anexarPrazo(u.empresaId, corpo.id, Number(corpo.n) || 0, a.nome, a.base64); auditar(u, 'prazo.anexo', `negocio:${Number(corpo.id)}`, { arquivo: a.nome }, ctx.ip); return { ok: true }; },
    'POST /api/prazo/entregar': async (u, corpo, _q, ctx) => { await bx.entregar(u.empresaId, corpo.id, u.nome, texto(corpo.texto, 0, 4000)); auditar(u, 'prazo.entregue', `negocio:${Number(corpo.id)}`, null, ctx.ip); delete respostas[u.empresaId]; return { ok: true }; },
    'POST /api/prazo/baixa': async (u, corpo, _q, ctx) => {
      const op = await bx.opcoes();
      if (!op.motivosBaixa.includes(corpo.motivo)) throw new Erro(400, 'Escolha o motivo da baixa.');
      const tentativas = (Array.isArray(corpo.tentativas) ? corpo.tentativas : []).slice(0, 20).map((t) => ({ data: String(t.data || ''), meio: texto(t.meio, 0, 40), resultado: texto(t.resultado, 0, 200) }));
      const completa = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t.data) && !Number.isNaN(Date.parse(t.data)) && t.data <= Bitrix.hojeBR() && t.meio.length >= 2 && t.resultado.length >= 3;
      if (tentativas.filter(completa).length < 3) throw new Erro(400, 'Registre pelo menos 3 tentativas de contato completas (data, meio e resultado).');
      const falha = tentativas.findIndex((t) => !completa(t));
      if (falha >= 0) throw new Erro(400, `Complete a tentativa ${falha + 1} (data até hoje, meio e resultado) ou apague a linha.`);
      if (corpo.termoRisco !== true) throw new Erro(400, 'O termo de ciência de risco é obrigatório para pedir a baixa.');
      const quando = agora();
      await bx.pedirBaixa(u.empresaId, corpo.id, `${u.nome} <${u.email}>`, quando, { motivo: corpo.motivo, tentativas, informacoes: texto(corpo.informacoes, 20, 4000, 'Descreva a situação em pelo menos 20 caracteres.') });
      q('INSERT INTO aceites (empresa_id, usuario_id, negocio_id, termo, quando, ip) VALUES (?,?,?,?,?,?)').run(u.empresaId, u.id, Number(corpo.id), 'termo_risco_baixa', quando, ctx.ip);
      auditar(u, 'prazo.baixa-pedida', `negocio:${Number(corpo.id)}`, { motivo: corpo.motivo }, ctx.ip);
      return { ok: true };
    },
    'POST /api/prazo/mais-prazo': async (u, corpo, _q, ctx) => { await bx.maisPrazo(u.empresaId, corpo.id, u.nome, texto(corpo.texto, 10, 180, 'Explique o pedido em pelo menos 10 caracteres.')); auditar(u, 'prazo.mais-prazo', `negocio:${Number(corpo.id)}`, null, ctx.ip); return { ok: true }; },

    'GET /api/faturas': async (u) => bx.faturas(u.empresaId),

    'GET /api/chamados': async (u) => bx.chamados(u.empresaId),
    'POST /api/chamados': async (u, corpo, _q, ctx) => umaVez(u, 'chamados', corpo.chave, async () => {
      const op = await bx.opcoes();
      if (!op.destinos.includes(corpo.destino)) throw new Erro(400, 'Escolha o tipo de chamado.');
      const r = await bx.abrirChamado(u.empresaId, u.nome, { destino: corpo.destino, casoId: Number(corpo.casoId) || 0, assunto: texto(corpo.assunto, 5, 160, 'Informe o assunto.'), mensagem: texto(corpo.mensagem, 10, 4000, 'Descreva o chamado em pelo menos 10 caracteres.') });
      auditar(u, 'chamado.aberto', `negocio:${r.id}`, { numero: r.numero }, ctx.ip);
      return r;
    }),
    'GET /api/chamado': async (u, _c, qs) => { const mensagens = await bx.conversaChamado(u.empresaId, qs.get('id')); viu(u, Number(qs.get('id')), mensagens); return { mensagens }; },
    'POST /api/chamado/responder': async (u, corpo, _q, ctx) => umaVez(u, 'responder', corpo.chave, async () => { const mensagens = await bx.responderChamado(u.empresaId, corpo.id, u.nome, texto(corpo.texto, 2, 4000, 'Escreva a mensagem.')); auditar(u, 'chamado.mensagem', `negocio:${Number(corpo.id)}`, null, ctx.ip); delete respostas[u.empresaId]; return { mensagens }; }),

    'GET /api/materiais': async () => bx.materiais(),
    'GET /api/material': async (_u, _c, qs) => ({ arquivo: await bx.baixarMaterial(qs.get('id')) }),

    'GET /api/avisos': async (u) => avisosDe(u),
    'POST /api/avisos': async (u, corpo) => {
      const p = {}; for (const k of Object.keys(AVISOS_PADRAO)) p[k] = corpo[k] === true;
      q('INSERT INTO avisos (usuario_id, prefs) VALUES (?,?) ON CONFLICT(usuario_id) DO UPDATE SET prefs = excluded.prefs').run(u.id, JSON.stringify(p));
      return p;
    },

    // equipe: o administrador só enxerga e altera usuários da PRÓPRIA empresa
    'GET /api/equipe': async (u) => {
      exigeAdmin(u);
      return q(`SELECT u.id, u.nome, u.email, u.papel, u.perfil, u.areas, u.ativo, u.senha IS NOT NULL AS comSenha, u.criado_em AS criadoEm, u.totp_segredo IS NOT NULL AS doisPassos,
          (SELECT MAX(s.pedido_em) FROM pedidos_senha s WHERE s.usuario_id = u.id AND s.resolvido_em IS NULL) AS pedidoSenhaEm
        FROM usuarios u WHERE u.empresa_id = ? ORDER BY u.nome`).all(u.empresaId).map((x) => ({ ...x, ...acessoDe(x), doisPassos: !!x.doisPassos, eu: x.id === u.id, pedidoSenhaEm: x.pedidoSenhaEm || '' }));
    },
    'POST /api/equipe': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const r = criarUsuario(u.empresaId, corpo.nome, corpo.email, acessoPedido({ perfil: corpo.perfil || (corpo.admin === true ? 'admin' : 'completo'), areas: corpo.areas }), u.email);
      auditar(u, 'usuario.criado', `usuario:${r.id}`, { email: String(corpo.email).toLowerCase() }, ctx.ip);
      return r;
    },
    'POST /api/equipe/situacao': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const alvo = colegaDe(u, corpo.id, false);
      const acao = String(corpo.acao || '');
      if (acao === 'bloquear') {
        q('UPDATE usuarios SET ativo = 0 WHERE id = ?').run(alvo.id); q('DELETE FROM sessoes WHERE usuario_id = ?').run(alvo.id); q('DELETE FROM entradas WHERE usuario_id = ?').run(alvo.id);
        q('UPDATE convites SET usado_em = ? WHERE usuario_id = ? AND usado_em IS NULL').run(agora(), alvo.id);
      }
      else if (acao === 'reativar') q('UPDATE usuarios SET ativo = 1 WHERE id = ?').run(alvo.id);
      else if (acao === 'novo-link') {
        const convite = novoConvite(alvo.id), pedido = !!q('SELECT 1 FROM pedidos_senha WHERE usuario_id = ? AND resolvido_em IS NULL').get(alvo.id);
        auditar(u, 'usuario.novo-link', `usuario:${alvo.id}`, pedido ? { pedidoSenha: true } : null, ctx.ip);
        return { convite };
      } else if (acao === 'desativar-dois-passos') {
        // a pessoa perdeu o celular: tira os dois passos e derruba as sessões; se a empresa exige, ela reativa ao entrar
        semDoisPassos(alvo.id); q('DELETE FROM sessoes WHERE usuario_id = ?').run(alvo.id);
        auditar(u, 'usuario.dois-passos-desativado', `usuario:${alvo.id}`, null, ctx.ip);
        return { ok: true };
      } else throw new Erro(400, 'Ação inválida.');
      auditar(u, `usuario.${acao}`, `usuario:${alvo.id}`, null, ctx.ip);
      return { ok: true };
    },
    'POST /api/equipe/nome': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const alvo = colegaDe(u, corpo.id, true), nome = nomeCompleto(corpo.nome);
      if (nome === alvo.nome) return { ok: true, mudou: false };
      q('UPDATE usuarios SET nome = ? WHERE id = ?').run(nome, alvo.id);
      auditar(u, 'usuario.nome', `usuario:${alvo.id}`, { de: alvo.nome, para: nome }, ctx.ip);
      return { ok: true, mudou: true };
    },
    'POST /api/equipe/email': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const alvo = colegaDe(u, corpo.id, false);
      return trocarEmail(alvo, corpo.email, u, ctx);
    },
    'GET /api/equipe/perfis': async (u) => { exigeAdmin(u); return { perfis: perfisDeAcesso(), modelo: MODELO_DE_ACESSO }; },
    // O perfil de acesso de um colega (o próprio administrador não muda o seu: outro administrador ou a DEXSATA muda).
    'POST /api/equipe/acesso': async (u, corpo, _q, ctx) => { exigeAdmin(u); return mudarAcesso(colegaDe(u, corpo.id, false), corpo, u, ctx); },
    'GET /api/atividade': async (u) => { exigeAdmin(u); return q('SELECT quando, quem, acao, alvo FROM auditoria WHERE empresa_id = ? ORDER BY id DESC LIMIT 200').all(u.empresaId); },
  };

  for (const chave of Object.keys(rotas)) if (!Object.hasOwn(AREA_DA_ROTA, chave)) throw new Error(`Rota sem área de acesso: ${chave}`);

  // ---------- rotas internas: só o CRM DEXSATA, com o segredo combinado (DX_INTERNO_TOKEN nos dois servidores) ----------
  // O segredo vem no cabeçalho X-DX-Interno (o que o CRM usa) ou como "Authorization: Bearer" (o canal "external API" do Vibe).
  // Qualquer falha (sem segredo, segredo errado, segredo do servidor vazio ou curto, rota que não existe) responde 404, igual a um
  // endereço que não existe. Nada aqui devolve senha, resumo de senha ou código de convite guardado (só o convite novo, uma vez).
  const CRM = { nome: 'CRM DEXSATA' };
  const idPositivo = (v, rotulo) => { const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) throw new Erro(400, `${rotulo} inválido.`); return n; };
  const usuarioDoCrm = (id) => {
    const u = q('SELECT u.id, u.nome, u.email, u.ativo, u.empresa_id, p.situacao FROM usuarios u JOIN parceiras p ON p.empresa_id = u.empresa_id WHERE u.id = ?').get(id);
    if (!u) throw new Erro(404, 'Usuário não encontrado no Portal.');
    return u;
  };
  const internas = {
    'POST /interno/parceira': async (corpo, ctx) => {
      const empresaId = idPositivo(corpo.empresaId, 'empresaId');
      const ja = q('SELECT situacao FROM parceiras WHERE empresa_id = ?').get(empresaId);
      if (ja && ja.situacao !== 'ativa') throw new Erro(409, 'O acesso desta empresa ao Portal está suspenso. Reative a empresa antes de liberar novos usuários.');
      let e;
      try { e = await bx.empresa(empresaId); } catch (erro) { if (erro.naoExiste) throw new Erro(400, 'Esta empresa não existe no Bitrix24.'); throw erro; }
      // Só empresa do tipo Parceiro entra no Portal: o tipo é o do Bitrix24 agora, não o que o CRM achava antes.
      if (e.tipo !== IDS.tipoEmpresaParceira) throw new Erro(400, 'Esta empresa não é do tipo Parceiro no Bitrix24. Mude o tipo da empresa para Parceiro e tente de novo.');
      const acesso = acessoPedido({ perfil: corpo.perfil || 'admin', areas: corpo.areas });
      return emTransacao(() => {
        const p = q('SELECT situacao FROM parceiras WHERE empresa_id = ?').get(empresaId);
        if (p && p.situacao !== 'ativa') throw new Erro(409, 'O acesso desta empresa ao Portal está suspenso. Reative a empresa antes de liberar novos usuários.');
        if (!p) q('INSERT INTO parceiras (empresa_id, nome, criada_em) VALUES (?,?,?)').run(empresaId, e.nome || `Empresa ${empresaId}`, agora());
        if (acesso.papel !== 'admin' && !administradores(empresaId, 0)) throw new Erro(409, 'Esta empresa ainda não tem administrador ativo no Portal: o primeiro acesso tem de ser de administrador.');
        const r = criarUsuario(empresaId, corpo.nome, corpo.email, acesso, CRM.nome);
        if (!p) auditar({ empresaId, ...CRM }, 'parceira.liberada', `empresa:${empresaId}`, null, ctx.ip);
        auditar({ empresaId, ...CRM }, 'usuario.criado', `usuario:${r.id}`, { email: String(corpo.email).trim().toLowerCase(), papel: acesso.papel, perfil: acessoDe(acesso).perfilNome }, ctx.ip);
        return { ...r, validoAte: q('SELECT expira_em FROM convites WHERE token = ?').get(hash(r.convite)).expira_em };
      });
    },
    'POST /interno/situacao': async (corpo, ctx) => {
      const situacao = String(corpo.situacao || '');
      if (!['ativa', 'suspensa', 'encerrada'].includes(situacao)) throw new Erro(400, 'Situação inválida.');
      const empresaId = idPositivo(corpo.empresaId, 'empresaId');
      const antes = q('SELECT situacao FROM parceiras WHERE empresa_id = ?').get(empresaId);
      if (!antes) throw new Erro(404, 'Esta empresa ainda não tem acesso ao Portal.');
      if (antes.situacao === situacao) return { ok: true, mudou: false };
      q('UPDATE parceiras SET situacao = ? WHERE empresa_id = ?').run(situacao, empresaId);
      if (situacao !== 'ativa') q('DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE empresa_id = ?)').run(empresaId);
      auditar({ empresaId, ...CRM }, `parceira.${situacao}`, `empresa:${empresaId}`, { de: antes.situacao }, ctx.ip);
      return { ok: true, mudou: true };
    },
    // acoes (opcional): só estas ações (ex.: ['monitorado.removido'] para o histórico de remoções do CRM), até 20 nomes.
    'POST /interno/auditoria': async (corpo) => {
      const acoes = Array.isArray(corpo.acoes) ? corpo.acoes.filter((x) => typeof x === 'string' && /^[a-z.-]{3,60}$/.test(x)).slice(0, 20) : [];
      if (Array.isArray(corpo.acoes) && !acoes.length) return [];
      return q(`SELECT id, quando, empresa_id AS empresaId, quem, acao, alvo, detalhe, ip FROM auditoria WHERE (? = 0 OR empresa_id = ?)${acoes.length ? ` AND acao IN (${acoes.map(() => '?').join(', ')})` : ''} ORDER BY id DESC LIMIT 500`)
        .all(Number(corpo.empresaId) || 0, Number(corpo.empresaId) || 0, ...acoes);
    },
    // Quem tem acesso: as empresas liberadas e os usuários delas. Sem senha, sem resumo, sem código de convite.
    'POST /interno/usuarios': async (corpo) => {
      const empresaId = corpo.empresaId === undefined || corpo.empresaId === null || corpo.empresaId === '' ? 0 : idPositivo(corpo.empresaId, 'empresaId');
      const parceiras = q('SELECT empresa_id AS empresaId, nome, situacao, criada_em AS criadaEm, exige_dois_passos AS exige FROM parceiras WHERE (? = 0 OR empresa_id = ?) ORDER BY nome').all(empresaId, empresaId);
      const agoraIso = agora();
      const usuarios = q(`SELECT u.id, u.empresa_id AS empresaId, u.nome, u.email, u.papel, u.perfil, u.areas, u.ativo, u.criado_em AS criadoEm, u.senha IS NOT NULL AS comSenha,
          u.totp_segredo IS NOT NULL AS doisPassos,
          (SELECT MAX(a.quando) FROM auditoria a WHERE a.usuario_id = u.id AND a.acao = 'login.ok') AS ultimoAcesso,
          (SELECT MAX(c.expira_em) FROM convites c WHERE c.usuario_id = u.id AND c.usado_em IS NULL AND c.expira_em > ?) AS conviteAte,
          (SELECT MAX(s.pedido_em) FROM pedidos_senha s WHERE s.usuario_id = u.id AND s.resolvido_em IS NULL) AS pedidoSenhaEm
        FROM usuarios u WHERE (? = 0 OR u.empresa_id = ?) ORDER BY u.nome, u.id`).all(agoraIso, empresaId, empresaId)
        .map((u) => ({ id: u.id, empresaId: u.empresaId, nome: u.nome, email: u.email, papel: u.papel, ...acessoDe(u), ativo: !!u.ativo, criadoEm: u.criadoEm, comSenha: !!u.comSenha,
          ultimoAcesso: u.ultimoAcesso || '', convitePendente: !!u.conviteAte, conviteValidoAte: u.conviteAte || '', doisPassos: !!u.doisPassos, pedidoSenhaEm: u.pedidoSenhaEm || '' }));
      return { parceiras: parceiras.map((p) => ({ empresaId: p.empresaId, nome: p.nome, situacao: p.situacao, criadaEm: p.criadaEm, exigeDoisPassos: !!p.exige })), usuarios, perfis: perfisDeAcesso() };
    },
    // ---- comunicados às parceiras (mural) ----
    // Criar: a chave (do CRM) faz o pedido repetido devolver o mesmo comunicado, sem criar outro (o CRM pode repetir com segurança).
    'POST /interno/comunicado': async (corpo, ctx) => {
      const chave = String(corpo.chave || '');
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(chave)) throw new Erro(400, 'Chave do comunicado inválida.');
      const ja = q('SELECT id FROM comunicados WHERE chave = ?').get(chave);
      if (ja) return { id: ja.id, criado: false };
      const titulo = textoPuro(corpo.titulo, 3, COMUNICADO.titulo, 'Título', true), texto = textoPuro(corpo.texto, 10, COMUNICADO.texto, 'Texto');
      let alvo = 'todas';
      if (corpo.alvo !== 'todas') {
        const empresaId = idPositivo(corpo.alvo, 'Parceira');
        if (!q('SELECT 1 FROM parceiras WHERE empresa_id = ?').get(empresaId)) throw new Erro(404, 'Esta empresa ainda não tem acesso ao Portal.');
        alvo = String(empresaId);
      }
      const hoje = Bitrix.hojeBR();
      let expira = null;
      if (corpo.expiraEm) {
        expira = String(corpo.expiraEm);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expira) || Number.isNaN(Date.parse(expira)) || expira < hoje || expira > `${Number(hoje.slice(0, 4)) + 1}${hoje.slice(4)}`) throw new Erro(400, 'Válido até: escolha uma data de hoje até um ano à frente.');
      }
      const por = textoPuro(corpo.criadoPor, 0, 120, 'Autor', true) || CRM.nome;
      return emTransacao(() => {
        const r = q('INSERT INTO comunicados (chave, titulo, texto, alvo, criado_em, criado_por, expira_em) VALUES (?,?,?,?,?,?,?)').run(chave, titulo, texto, alvo, agora(), por, expira);
        const id = Number(r.lastInsertRowid);
        auditar({ empresaId: alvo === 'todas' ? null : Number(alvo), ...CRM }, 'comunicado.criado', `comunicado:${id}`, { titulo, alvo, por }, ctx.ip);
        return { id, criado: true };
      });
    },
    // Lista com as leituras: por parceira (pessoas ativas e quantas leram) e cada leitor (nome, empresa, quando). Sem e-mail.
    'POST /interno/comunicados': async (corpo) => {
      const empresaId = corpo.empresaId ? idPositivo(corpo.empresaId, 'empresaId') : 0, hoje = Bitrix.hojeBR();
      const parceiras = q('SELECT empresa_id AS empresaId, nome, situacao FROM parceiras ORDER BY nome').all();
      const ativos = q('SELECT empresa_id AS empresaId, COUNT(*) AS n FROM usuarios WHERE ativo = 1 GROUP BY empresa_id').all();
      const pessoas = new Map(ativos.map((a) => [a.empresaId, a.n])), nomeDe = new Map(parceiras.map((p) => [p.empresaId, p.nome]));
      const lista = q(`SELECT id, titulo, texto, alvo, criado_em AS criadoEm, criado_por AS criadoPor, expira_em AS expiraEm, encerrado_em AS encerradoEm, encerrado_por AS encerradoPor
        FROM comunicados WHERE (? = 0 OR alvo = 'todas' OR alvo = ?) ORDER BY id DESC LIMIT 200`).all(empresaId, String(empresaId));
      const comunicados = lista.map((c) => {
        const leitores = q(`SELECT l.usuario_id AS usuarioId, l.lido_em AS lidoEm, u.nome, u.empresa_id AS empresaId FROM leituras l JOIN usuarios u ON u.id = l.usuario_id
          WHERE l.comunicado_id = ? ORDER BY l.lido_em`).all(c.id).filter((x) => !empresaId || x.empresaId === empresaId);
        const destino = c.alvo === 'todas' ? parceiras.filter((p) => p.situacao === 'ativa' && (!empresaId || p.empresaId === empresaId)) : parceiras.filter((p) => String(p.empresaId) === c.alvo);
        const porParceira = destino.map((p) => ({ empresaId: p.empresaId, nome: p.nome, pessoas: pessoas.get(p.empresaId) || 0, lidos: leitores.filter((x) => x.empresaId === p.empresaId).length }));
        return {
          id: c.id, titulo: c.titulo, texto: c.texto, alvo: c.alvo === 'todas' ? 'todas' : Number(c.alvo), alvoNome: c.alvo === 'todas' ? '' : nomeDe.get(Number(c.alvo)) || '',
          criadoEm: c.criadoEm, criadoPor: c.criadoPor, expiraEm: c.expiraEm || '', encerradoEm: c.encerradoEm || '', encerradoPor: c.encerradoPor || '',
          ativo: !c.encerradoEm && (!c.expiraEm || c.expiraEm >= hoje), porParceira,
          leitores: leitores.map((x) => ({ usuarioId: x.usuarioId, nome: x.nome, empresaId: x.empresaId, empresa: nomeDe.get(x.empresaId) || '', lidoEm: x.lidoEm })),
        };
      });
      return { comunicados };
    },
    // Encerrar tira o comunicado do mural das parceiras (fica nos anteriores). Repetir não muda nada.
    'POST /interno/comunicado/encerrar': async (corpo, ctx) => {
      const c = q('SELECT id, alvo, encerrado_em FROM comunicados WHERE id = ?').get(idPositivo(corpo.id, 'Comunicado'));
      if (!c) throw new Erro(404, 'Comunicado não encontrado no Portal.');
      if (c.encerrado_em) return { ok: true, mudou: false };
      const por = textoPuro(corpo.por, 0, 120, 'Autor', true) || CRM.nome;
      q('UPDATE comunicados SET encerrado_em = ?, encerrado_por = ? WHERE id = ?').run(agora(), por, c.id);
      auditar({ empresaId: c.alvo === 'todas' ? null : Number(c.alvo), ...CRM }, 'comunicado.encerrado', `comunicado:${c.id}`, { por }, ctx.ip);
      return { ok: true, mudou: true };
    },
    // Novo link de criação de senha: o anterior deixa de valer. Só para usuário ativo de empresa ativa.
    'POST /interno/convite': async (corpo, ctx) => {
      const u = usuarioDoCrm(idPositivo(corpo.usuarioId, 'usuarioId'));
      if (u.situacao !== 'ativa') throw new Erro(409, 'O acesso desta empresa ao Portal está suspenso. Reative a empresa antes de gerar um convite.');
      if (!u.ativo) throw new Erro(409, 'Este usuário está bloqueado. Reative o usuário antes de gerar um convite.');
      const convite = novoConvite(u.id);
      auditar({ empresaId: u.empresa_id, ...CRM }, 'usuario.novo-link', `usuario:${u.id}`, null, ctx.ip);
      return { id: u.id, convite, validoAte: q('SELECT expira_em FROM convites WHERE token = ?').get(hash(convite)).expira_em };
    },
    // Bloquear derruba as sessões abertas e invalida o convite pendente; reativar não cria senha nem convite.
    'POST /interno/usuario/situacao': async (corpo, ctx) => {
      const u = usuarioDoCrm(idPositivo(corpo.usuarioId, 'usuarioId'));
      const acao = String(corpo.acao || '');
      if (acao !== 'bloquear' && acao !== 'reativar') throw new Erro(400, 'Ação inválida.');
      const ativo = acao === 'reativar' ? 1 : 0;
      if (u.ativo === ativo) return { ok: true, mudou: false };
      emTransacao(() => {
        q('UPDATE usuarios SET ativo = ? WHERE id = ?').run(ativo, u.id);
        if (!ativo) {
          q('DELETE FROM sessoes WHERE usuario_id = ?').run(u.id);
          q('UPDATE convites SET usado_em = ? WHERE usuario_id = ? AND usado_em IS NULL').run(agora(), u.id);
        }
        auditar({ empresaId: u.empresa_id, ...CRM }, `usuario.${acao}`, `usuario:${u.id}`, null, ctx.ip);
      });
      return { ok: true, mudou: true };
    },
    // Exigir (ou deixar de exigir) a confirmação em dois passos de todos da empresa. Quem não tem é levado a ativar ao entrar
    // (e, já dentro, no próximo pedido: as rotas da parceira respondem 403 com ativarDoisPassos até ativar).
    'POST /interno/empresa/dois-passos': async (corpo, ctx) => {
      const empresaId = idPositivo(corpo.empresaId, 'empresaId');
      if (typeof corpo.exigir !== 'boolean') throw new Erro(400, 'Informe se a empresa exige a confirmação em dois passos.');
      const p = q('SELECT exige_dois_passos FROM parceiras WHERE empresa_id = ?').get(empresaId);
      if (!p) throw new Erro(404, 'Esta empresa ainda não tem acesso ao Portal.');
      if (!!p.exige_dois_passos === corpo.exigir) return { ok: true, mudou: false };
      if (corpo.exigir && !CHAVE) throw new Erro(409, 'O Portal está sem chave para a confirmação em dois passos (DX_PORTAL_CHAVE ou DX_INTERNO_TOKEN).');
      q('UPDATE parceiras SET exige_dois_passos = ? WHERE empresa_id = ?').run(corpo.exigir ? 1 : 0, empresaId);
      auditar({ empresaId, ...CRM }, corpo.exigir ? 'parceira.dois-passos-exigido' : 'parceira.dois-passos-dispensado', `empresa:${empresaId}`, null, ctx.ip);
      return { ok: true, mudou: true };
    },
    // Tirar os dois passos de alguém (perdeu o celular): derruba as sessões; se a empresa exige, a pessoa reativa ao entrar.
    'POST /interno/usuario/dois-passos': async (corpo, ctx) => {
      const u = usuarioDoCrm(idPositivo(corpo.usuarioId, 'usuarioId'));
      if (!q('SELECT totp_segredo IS NOT NULL AS ativo FROM usuarios WHERE id = ?').get(u.id).ativo) return { ok: true, mudou: false };
      emTransacao(() => {
        semDoisPassos(u.id); q('DELETE FROM sessoes WHERE usuario_id = ?').run(u.id); q('DELETE FROM entradas WHERE usuario_id = ?').run(u.id);
        auditar({ empresaId: u.empresa_id, ...CRM }, 'usuario.dois-passos-desativado', `usuario:${u.id}`, null, ctx.ip);
      });
      return { ok: true, mudou: true };
    },
    'POST /interno/usuario/nome': async (corpo, ctx) => {
      const u = usuarioDoCrm(idPositivo(corpo.usuarioId, 'usuarioId')), nome = nomeCompleto(corpo.nome);
      if (nome === u.nome) return { ok: true, mudou: false };
      q('UPDATE usuarios SET nome = ? WHERE id = ?').run(nome, u.id);
      auditar({ empresaId: u.empresa_id, ...CRM }, 'usuario.nome', `usuario:${u.id}`, { de: u.nome, para: nome }, ctx.ip);
      return { ok: true, mudou: true };
    },
    // ---- perfis de acesso: o de um usuário, e os criados pela DEXSATA (aparecem para todas as parceiras) ----
    'POST /interno/usuario/acesso': async (corpo, ctx) => {
      const u = usuarioDoCrm(idPositivo(corpo.usuarioId, 'usuarioId'));
      return mudarAcesso(u, corpo, { empresaId: u.empresa_id, ...CRM }, ctx);
    },
    'POST /interno/perfil': async (corpo) => {
      const nome = textoPuro(corpo.nome, 3, 60, 'Nome do perfil', true), descricao = textoPuro(corpo.descricao, 0, 200, 'Descrição', true);
      const areas = JSON.stringify(Acessos.conferirAreas(corpo.areas, (st, m) => new Erro(st, m))), id = String(corpo.id || '');
      const atual = id ? perfilDeAcesso(id) : null;
      if (id && (!atual || atual.pronto)) throw new Erro(404, 'Este perfil não existe mais.');
      const igual = (n) => n.toLocaleLowerCase('pt-BR') === nome.toLocaleLowerCase('pt-BR');
      if (['Administrador', Acessos.NOME_PROPRIO].some(igual) || perfisDeAcesso().some((p) => p.id !== id && igual(p.nome))) throw new Erro(409, 'Já existe um perfil com este nome.');
      if (!id) return { ok: true, id: `d${q('INSERT INTO perfis_acesso (nome, descricao, areas, criado_em) VALUES (?,?,?,?)').run(nome, descricao, areas, agora()).lastInsertRowid}`, mudou: true };
      const mudou = atual.nome !== nome || atual.descricao !== descricao || JSON.stringify(atual.areas) !== areas;
      if (mudou) q('UPDATE perfis_acesso SET nome = ?, descricao = ?, areas = ? WHERE id = ?').run(nome, descricao, areas, Number(id.slice(1)));
      return { ok: true, id, mudou };
    },
    'POST /interno/perfil/apagar': async (corpo) => {
      const p = perfilDeAcesso(String(corpo.id || ''));
      if (!p || p.pronto) throw new Erro(404, 'Este perfil não existe mais.');
      const n = q('SELECT COUNT(*) AS n FROM usuarios WHERE perfil = ?').get(p.id).n;
      if (n) throw new Erro(409, `Ainda há ${n === 1 ? '1 pessoa' : `${n} pessoas`} com este perfil no Portal. Troque o perfil delas antes de apagar.`);
      q('DELETE FROM perfis_acesso WHERE id = ?').run(Number(p.id.slice(1)));
      return { ok: true, nome: p.nome };
    },
    'POST /interno/usuario/email': async (corpo, ctx) => {
      const u = usuarioDoCrm(idPositivo(corpo.usuarioId, 'usuarioId'));
      return trocarEmail({ id: u.id, empresa_id: u.empresa_id, email: u.email }, corpo.email, { empresaId: u.empresa_id, ...CRM }, ctx);
    },
  };
  // Tentativas recusadas por endereço de origem, numa janela de um minuto. A tabela não cresce sem fim: as janelas vencidas saem.
  const recusasInternas = new Map();
  function janelaInterna(ip) {
    const agoraMs = Date.now();
    let j = recusasInternas.get(ip);
    if (!j || agoraMs - j.inicio >= LIMITE_INTERNO.janelaMs) {
      if (recusasInternas.size >= 5000) for (const [k, v] of recusasInternas) if (agoraMs - v.inicio >= LIMITE_INTERNO.janelaMs) recusasInternas.delete(k);
      j = { inicio: agoraMs, falhas: 0 };
      recusasInternas.set(ip, j);
    }
    return j;
  }
  function segredoInterno(req) {
    if (!RESUMO_INTERNO) return false;
    const proprio = req.headers['x-dx-interno'], auth = String(req.headers.authorization || '');
    const enviado = typeof proprio === 'string' && proprio ? proprio : auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!enviado || enviado.length > 1024) return false;
    return crypto.timingSafeEqual(crypto.createHash('sha256').update(enviado).digest(), RESUMO_INTERNO);
  }
  // Antes de ler o corpo: quem não tem o segredo não manda nem 64 KB. A recusa vai à auditoria (a primeira da janela e a que
  // passa do limite, para um ataque não encher a tabela), com o endereço de origem e o caminho.
  function porteiroInterno(req, url, chave, ctx) {
    const j = janelaInterna(ctx.ip || '?');
    if (j.falhas >= LIMITE_INTERNO.max) throw new Erro(429, 'Muitas tentativas. Tente de novo em instantes.');
    if (internas[chave] && segredoInterno(req)) return;
    j.falhas++;
    if (j.falhas === 1 || j.falhas === LIMITE_INTERNO.max) {
      auditar({ nome: 'desconhecido' }, j.falhas === 1 ? 'interno.recusado' : 'interno.limite', url.pathname.slice(0, 80), { metodo: String(req.method).slice(0, 10) }, ctx.ip);
    }
    throw new Erro(404, 'Endereço não encontrado.');
  }

  // A página vai comprimida (brotli ou gzip, feitos uma vez ao subir) e com ETag: na reabertura o navegador só confere (304)
  // e não baixa de novo. "no-cache" = sempre confere com o servidor, então uma versão nova do portal chega na hora.
  // As linhas que são só comentário ficam no arquivo e não viajam pela rede.
  const PAGINA = Buffer.from(fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8').replace(/^[ \t]*\/\/.*\n/gm, ''));
  // Só roda o <script> que está na página, reconhecido pelo resumo do conteúdo: um texto que virasse HTML por defeito não executa nada.
  // A moldura é por endereço exato: com curinga, o aplicativo ou o portal Bitrix24 de qualquer empresa poderia embrulhar este.
  const ROTEIROS = [...PAGINA.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`).join(' ') || "'none'";
  const FECHADO = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" };
  const PAGINA_BR = zlib.brotliCompressSync(PAGINA, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: PAGINA.length } });
  const PAGINA_GZ = zlib.gzipSync(PAGINA, { level: 9 });
  const PAGINA_ETAG = `"${crypto.createHash('sha256').update(PAGINA).digest('base64url').slice(0, 22)}"`;
  const CABECALHOS_PAGINA = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: PAGINA_ETAG, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'self'; style-src 'self' 'unsafe-inline'; script-src ${ROTEIROS}; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com` };
  const aceita = (req, tipo) => String(req.headers['accept-encoding'] || '').toLowerCase().split(',').some((p) => { const [nome, ...par] = p.split(';').map((x) => x.trim()); const q = par.find((x) => x.startsWith('q=')); return nome === tipo && (!q || Number(q.slice(2)) > 0); });
  function pagina(req, res) {
    aquecer();                                   // enquanto o navegador monta a página, a ligação com o Bitrix24 já fica pronta
    const etags = String(req.headers['if-none-match'] || '').split(',').map((e) => e.trim().replace(/^W\//, ''));
    if (etags.includes(PAGINA_ETAG)) { res.writeHead(304, CABECALHOS_PAGINA); return res.end(); }
    const [corpo, codif] = aceita(req, 'br') ? [PAGINA_BR, 'br'] : aceita(req, 'gzip') ? [PAGINA_GZ, 'gzip'] : [PAGINA, null];
    res.writeHead(200, { ...CABECALHOS_PAGINA, 'Content-Length': corpo.length, ...(codif ? { 'Content-Encoding': codif } : {}) });
    return res.end(req.method === 'HEAD' ? undefined : corpo);
  }
  // JSON acima de 1 KB vai comprimido quando o navegador aceita (a lista de casos encolhe para ~1/6 no 4G).
  const json = (res, status, corpo, extra = {}) => {
    let bytes = Buffer.from(JSON.stringify(corpo)), codif = null;
    const req = res.req;
    if (bytes.length > 1024 && req) {
      if (aceita(req, 'br')) { bytes = zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } }); codif = 'br'; }
      else if (aceita(req, 'gzip')) { bytes = zlib.gzipSync(bytes, { level: 6 }); codif = 'gzip'; }
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...FECHADO, Vary: 'Accept-Encoding', 'Content-Length': bytes.length, ...(codif ? { 'Content-Encoding': codif } : {}), ...extra });
    res.end(bytes);
  };
  const lerCorpo = (req, limite) => new Promise((ok, falha) => {
    let t = 0, fim = false; const partes = [];
    // Uma resposta só; o que foi lido é solto em qualquer saída (inclusive quando quem enviava desiste no meio).
    const acabar = (e, v) => { if (fim) return; fim = true; partes.length = 0; if (e) falha(e); else ok(v); };
    // Acima do limite o resto é descartado e a resposta é um 413 limpo; só um exagero (4x) derruba a conexão.
    req.on('data', (c) => { if (fim) return; t += c.length; if (t > limite * 4) { acabar(new Erro(413, 'Arquivo grande demais.')); req.destroy(); } else if (t <= limite) partes.push(c); else partes.length = 0; });
    req.on('end', () => {
      if (fim) return;
      if (t > limite) return acabar(new Erro(413, limite > 65536 ? 'O PDF passa de 10 MB.' : 'Requisição grande demais.'));
      let v; try { v = partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}; } catch { return acabar(new Erro(400, 'JSON inválido.')); }
      acabar(null, v);
    });
    req.on('aborted', () => acabar(new Erro(400, 'O envio foi interrompido.')));
    req.on('close', () => acabar(new Erro(400, 'O envio foi interrompido.')));
    req.on('error', (e) => acabar(Object.assign(new Erro(400, 'O envio foi interrompido.'), { detalhe: e })));
  });

  const LIVRES_SEM_DOIS_PASSOS = new Set(['GET /api/eu', 'POST /api/sair', 'POST /api/dois-passos/iniciar', 'POST /api/dois-passos/ativar', 'POST /api/trocar-empresa', 'POST /api/senha']);
  async function tratar(req, res) {
    let url, chave = `${req.method} ?`;
    const ctx = { ip: enderecoDe(req), cookie: null };
    try {
      try { url = new URL(req.url, 'http://local'); } catch { throw new Erro(400, 'Endereço inválido.'); }
      chave = `${req.method} ${url.pathname}`;
      if (url.pathname === '/saude') return json(res, 200, { ok: true, versao: VERSAO });
      if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname === '/index.html')) return pagina(req, res);
      const interna = url.pathname.startsWith('/interno/');
      if (interna) porteiroInterno(req, url, chave, ctx);
      let corpo = {};
      if (req.method === 'POST') {
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Erro(415, 'Formato não aceito.');
        corpo = await lerCorpo(req, /\/anexar$/.test(url.pathname) ? MAX_PDF * 1.4 + 4096 : 65536);
      }
      let resultado;
      if (interna) {
        resultado = await internas[chave](corpo, ctx);
      } else if (publicas[chave]) {
        if (req.headers['x-dx'] !== '1') throw new Erro(400, 'Requisição inválida.');
        resultado = await publicas[chave](corpo, ctx);
      } else if (rotas[chave]) {
        if (req.method === 'POST' && req.headers['x-dx'] !== '1') throw new Erro(400, 'Requisição inválida.');
        const u = sessao(req);
        // empresa que exige os dois passos e pessoa sem eles: só o necessário para ativar (ou sair, ou trocar de empresa)
        if (u.exige && !u.totp && !LIVRES_SEM_DOIS_PASSOS.has(chave)) throw Object.assign(new Erro(403, 'Sua empresa exige a confirmação em dois passos. Ative-a para continuar.'), { extra: { ativarDoisPassos: true } });
        await conferirArea(u, chave, corpo, url.searchParams);
        resultado = await rotas[chave](u, corpo, url.searchParams, ctx);
      } else throw new Erro(404, 'Endereço não encontrado.');
      if (resultado && resultado.arquivo) {
        const a = resultado.arquivo, nome = String(a.nome || 'arquivo').replace(/[^\w .()-]/g, '_');
        res.writeHead(200, { 'Content-Type': /\.pdf$/i.test(nome) ? 'application/pdf' : 'application/octet-stream', 'Content-Disposition': `attachment; filename="${nome}"`, 'Content-Length': a.bytes.length, 'Cache-Control': 'no-store', ...FECHADO });
        return res.end(a.bytes);
      }
      return json(res, 200, resultado, ctx.cookie ? { 'Set-Cookie': ctx.cookie } : {});
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(agora(), chave, e.detalhe || e);
      return json(res, status, { erro: status === 500 ? 'Erro interno. Tente de novo.' : e.message, ...(status < 500 && e.extra ? e.extra : {}) });
    }
  }
  // Nenhuma falha de um pedido derruba o servidor de todas as parceiras: sem resposta ainda, vai um 500 limpo.
  const servidor = http.createServer((req, res) => tratar(req, res).catch((e) => {
    console.error(agora(), 'falha sem tratamento no pedido', req.method, String(req.url).slice(0, 200), e);
    try { if (!res.headersSent) json(res, 500, { erro: 'Erro interno. Tente de novo.' }); else res.destroy(); } catch { res.destroy(); }
  }));
  return { servidor, db, aquecer, copia: require('../lib/copia').criar(db, arquivo, 'portal') };
}

if (require.main === module) {
  // Promessa esquecida ou exceção solta ficam no registro e não derrubam o servidor de todas as parceiras.
  process.on('unhandledRejection', (e) => console.error(agora(), 'promessa sem tratamento:', e));
  process.on('uncaughtException', (e) => console.error(agora(), 'exceção sem tratamento:', e));
  const { servidor, db, copia, aquecer } = criarApp();
  // Cópia de segurança dos acessos e aceites: uma por dia, as 7 últimas, em <pasta do banco>/copias. Confere ao acordar e de hora em hora.
  const copiarHoje = () => { try { const dia = Bitrix.hojeBR(); if (!copia.copias().some((c) => c.dia === dia)) copia.copiar(dia); } catch (e) { console.error(agora(), 'cópia do banco:', e.message); } };
  copiarHoje();
  setInterval(copiarHoje, 3600000).unref();
  const porta = Number(process.env.PORT || 3000);
  servidor.listen(porta, () => { console.log(`Portal do Parceiro ${VERSAO} na porta ${porta}`); aquecer(); });
  process.on('SIGTERM', () => servidor.close(() => { db.close(); process.exit(0); }));
}
module.exports = { criarApp };
