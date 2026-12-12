'use strict';
// Portal do Parceiro DEXSATA — login próprio, uma empresa parceira por usuário, isolamento total entre parceiras.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { soDigitos, docValido } = require('../lib/regras');
const Bitrix = require('./bitrix');

const VERSAO = '0.1.0';
const TESES_COM_PROCEDIMENTO = ['Revisão de veículos', 'Revisão de empréstimos', 'Revisão de imóveis'];
const ACEITES = ['cliente_ciente', 'documentos_verdadeiros', 'lgpd', 'honorarios'];
const SESSAO_HORAS = 12, CONVITE_HORAS = 72, MAX_FALHAS = 5, BLOQUEIO_MIN = 15;

class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const agora = () => new Date().toISOString();
const emHoras = (h) => new Date(Date.now() + h * 3600000).toISOString();
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const senhaHash = (senha, sal = crypto.randomBytes(16).toString('hex')) => `${sal}:${crypto.scryptSync(senha, sal, 64).toString('hex')}`;
const senhaConfere = (senha, guardado) => {
  const [sal, h] = String(guardado || ':').split(':');
  if (!sal || !h) return false;
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(senha, sal, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const emailOk = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
const senhaForte = (s) => { if (typeof s !== 'string' || s.length < 10 || s.length > 200 || !/[a-zA-Z]/.test(s) || !/\d/.test(s)) throw new Erro(400, 'A senha precisa ter pelo menos 10 caracteres, com letras e números.'); };

function criarApp(opcoes = {}) {
  const arquivo = opcoes.banco || process.env.DX_DB || process.env.VIBE_DB_PATH || '/data/app.db';
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  const bx = opcoes.bitrix || Bitrix.criar(process.env.DX_BITRIX_WEBHOOK);
  const TOKEN_INTERNO = opcoes.tokenInterno || process.env.DX_INTERNO_TOKEN || '';
  const SEGURO = opcoes.cookieSeguro ?? process.env.DX_DEV !== '1';

  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS parceiras (empresa_id INTEGER PRIMARY KEY, nome TEXT NOT NULL, situacao TEXT NOT NULL DEFAULT 'ativa', criada_em TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT, empresa_id INTEGER NOT NULL REFERENCES parceiras(empresa_id), nome TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE, senha TEXT, papel TEXT NOT NULL DEFAULT 'usuario', ativo INTEGER NOT NULL DEFAULT 1,
      falhas INTEGER NOT NULL DEFAULT 0, bloqueado_ate TEXT, criado_em TEXT NOT NULL, criado_por TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS convites (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), expira_em TEXT NOT NULL, usado_em TEXT);
    CREATE TABLE IF NOT EXISTS sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id), expira_em TEXT NOT NULL, criada_em TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS aceites (id INTEGER PRIMARY KEY AUTOINCREMENT, empresa_id INTEGER NOT NULL, usuario_id INTEGER NOT NULL, negocio_id INTEGER NOT NULL, termo TEXT NOT NULL, quando TEXT NOT NULL, ip TEXT);
    CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, empresa_id INTEGER, usuario_id INTEGER, quem TEXT NOT NULL, acao TEXT NOT NULL, alvo TEXT, detalhe TEXT, ip TEXT);
    CREATE TRIGGER IF NOT EXISTS auditoria_sem_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
    CREATE TRIGGER IF NOT EXISTS auditoria_sem_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
    CREATE TRIGGER IF NOT EXISTS aceites_sem_update BEFORE UPDATE ON aceites BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
    CREATE TRIGGER IF NOT EXISTS aceites_sem_delete BEFORE DELETE ON aceites BEGIN SELECT RAISE(ABORT, 'somente inclusão'); END;
  `);
  const q = (sql) => db.prepare(sql);
  const auditar = (u, acao, alvo, detalhe, ip) => q('INSERT INTO auditoria (quando, empresa_id, usuario_id, quem, acao, alvo, detalhe, ip) VALUES (?,?,?,?,?,?,?,?)')
    .run(agora(), u.empresaId ?? null, u.id ?? null, u.nome || 'sistema', acao, alvo || null, detalhe ? JSON.stringify(detalhe) : null, ip || null);

  function novoConvite(usuarioId) {
    const token = crypto.randomBytes(32).toString('base64url');
    q('UPDATE convites SET usado_em = ? WHERE usuario_id = ? AND usado_em IS NULL').run(agora(), usuarioId);
    q('INSERT INTO convites (token, usuario_id, expira_em) VALUES (?,?,?)').run(hash(token), usuarioId, emHoras(CONVITE_HORAS));
    return token;
  }
  function criarUsuario(empresaId, nome, email, papel, autor) {
    nome = String(nome || '').trim().slice(0, 120); email = String(email || '').trim().toLowerCase();
    if (nome.length < 3) throw new Erro(400, 'Informe o nome completo.');
    if (!emailOk(email)) throw new Erro(400, 'E-mail inválido.');
    if (q('SELECT 1 FROM usuarios WHERE email = ?').get(email)) throw new Erro(409, 'Já existe um usuário com este e-mail.');
    const r = q('INSERT INTO usuarios (empresa_id, nome, email, papel, criado_em, criado_por) VALUES (?,?,?,?,?,?)').run(empresaId, nome, email, papel, agora(), autor);
    return { id: Number(r.lastInsertRowid), convite: novoConvite(Number(r.lastInsertRowid)) };
  }

  // ---------- sessão: a empresa do usuário vem SEMPRE daqui, nunca do navegador ----------
  function sessao(req) {
    const m = /(?:^|;\s*)dx_sessao=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || '');
    if (!m) throw new Erro(401, 'Entre com seu e-mail e senha.');
    const s = q(`SELECT s.token, s.expira_em, u.id, u.nome, u.email, u.papel, u.ativo, u.empresa_id AS empresaId, p.nome AS empresa, p.situacao
      FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id JOIN parceiras p ON p.empresa_id = u.empresa_id WHERE s.token = ?`).get(hash(m[1]));
    if (!s || s.expira_em < agora() || !s.ativo) throw new Erro(401, 'Sua sessão terminou. Entre de novo.');
    if (s.situacao !== 'ativa') throw new Erro(403, 'O acesso desta empresa ao portal está suspenso. Fale com a DEXSATA.');
    return { id: s.id, nome: s.nome, email: s.email, papel: s.papel, empresaId: s.empresaId, empresa: s.empresa, tokenHash: s.token };
  }
  const exigeAdmin = (u) => { if (u.papel !== 'admin') throw new Erro(403, 'Somente o administrador da sua empresa pode fazer isto.'); };
  const cookie = (valor, segundos) => `dx_sessao=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${segundos}${SEGURO ? '; Secure' : ''}`;

  // ---------- rotas públicas (sem sessão) ----------
  const publicas = {
    'POST /api/entrar': async (corpo, ctx) => {
      const email = String(corpo.email || '').trim().toLowerCase(); const senha = String(corpo.senha || '');
      const u = q('SELECT u.*, p.situacao FROM usuarios u JOIN parceiras p ON p.empresa_id = u.empresa_id WHERE u.email = ?').get(email);
      const falha = new Erro(401, 'E-mail ou senha incorretos.');
      if (!u) { senhaConfere(senha, 'aa:bb'); throw falha; }
      if (u.bloqueado_ate && u.bloqueado_ate > agora()) throw new Erro(429, `Muitas tentativas. Tente de novo em ${BLOQUEIO_MIN} minutos.`);
      if (!u.ativo || !u.senha || !senhaConfere(senha, u.senha)) {
        const falhas = u.falhas + 1;
        q('UPDATE usuarios SET falhas = ?, bloqueado_ate = ? WHERE id = ?').run(falhas >= MAX_FALHAS ? 0 : falhas, falhas >= MAX_FALHAS ? new Date(Date.now() + BLOQUEIO_MIN * 60000).toISOString() : null, u.id);
        auditar({ empresaId: u.empresa_id, id: u.id, nome: u.nome }, 'login.falha', null, null, ctx.ip);
        throw falha;
      }
      if (u.situacao !== 'ativa') throw new Erro(403, 'O acesso desta empresa ao portal está suspenso. Fale com a DEXSATA.');
      const token = crypto.randomBytes(32).toString('base64url');
      q('UPDATE usuarios SET falhas = 0, bloqueado_ate = NULL WHERE id = ?').run(u.id);
      q('DELETE FROM sessoes WHERE expira_em < ?').run(agora());
      q('INSERT INTO sessoes (token, usuario_id, expira_em, criada_em) VALUES (?,?,?,?)').run(hash(token), u.id, emHoras(SESSAO_HORAS), agora());
      auditar({ empresaId: u.empresa_id, id: u.id, nome: u.nome }, 'login.ok', null, null, ctx.ip);
      ctx.cookie = cookie(token, SESSAO_HORAS * 3600);
      return { ok: true };
    },
    'POST /api/convite': async (corpo, ctx) => {
      const c = q('SELECT c.token, c.usuario_id, c.expira_em, c.usado_em, u.nome, u.empresa_id FROM convites c JOIN usuarios u ON u.id = c.usuario_id WHERE c.token = ?').get(hash(String(corpo.token || '')));
      if (!c || c.usado_em || c.expira_em < agora()) throw new Erro(400, 'Este link não vale mais. Peça um novo ao administrador da sua empresa.');
      if (corpo.senha === undefined) return { nome: c.nome };
      senhaForte(corpo.senha);
      q('UPDATE usuarios SET senha = ?, falhas = 0, bloqueado_ate = NULL WHERE id = ?').run(senhaHash(corpo.senha), c.usuario_id);
      q('UPDATE convites SET usado_em = ? WHERE token = ?').run(agora(), c.token);
      q('DELETE FROM sessoes WHERE usuario_id = ?').run(c.usuario_id);
      auditar({ empresaId: c.empresa_id, id: c.usuario_id, nome: c.nome }, 'senha.definida', null, null, ctx.ip);
      return { ok: true };
    },
  };

  // ---------- rotas da parceira (com sessão) ----------
  const rotas = {
    'GET /api/eu': async (u) => ({ versao: VERSAO, nome: u.nome, email: u.email, empresa: u.empresa, admin: u.papel === 'admin' }),
    'POST /api/sair': async (u, _c, _q, ctx) => { q('DELETE FROM sessoes WHERE token = ?').run(u.tokenHash); ctx.cookie = cookie('', 0); return { ok: true }; },
    'POST /api/senha': async (u, corpo, _q, ctx) => {
      const atual = q('SELECT senha FROM usuarios WHERE id = ?').get(u.id);
      if (!senhaConfere(String(corpo.atual || ''), atual.senha)) throw new Erro(400, 'A senha atual não confere.');
      senhaForte(corpo.nova);
      q('UPDATE usuarios SET senha = ? WHERE id = ?').run(senhaHash(corpo.nova), u.id);
      q('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?').run(u.id, u.tokenHash);
      auditar(u, 'senha.trocada', null, null, ctx.ip);
      return { ok: true };
    },

    'GET /api/opcoes': async () => ({ ...(await bx.teses()), comProcedimento: TESES_COM_PROCEDIMENTO, aceites: ACEITES }),
    'GET /api/indicacoes': async (u) => bx.listar(u.empresaId, 'indicacoes'),
    'GET /api/indicacao': async (u, _c, qs) => bx.abrir(u.empresaId, 'indicacoes', qs.get('id')),
    'POST /api/indicacoes': async (u, corpo, _q, ctx) => {
      const op = await bx.teses();
      const d = {
        nome: String(corpo.nome || '').trim().replace(/\s+/g, ' ').slice(0, 120), cpf: soDigitos(corpo.cpf || ''), telefone: soDigitos(corpo.telefone || '').slice(0, 13),
        tese: String(corpo.tese || ''), procedimento: String(corpo.procedimento || ''), resumo: String(corpo.resumo || '').trim().slice(0, 4000), urgente: corpo.urgente === true,
      };
      if (d.nome.split(' ').length < 2) throw new Erro(400, 'Informe o nome completo do cliente.');
      if (d.cpf.length !== 11 || !docValido(d.cpf)) throw new Erro(400, 'CPF inválido.');
      if (d.telefone.length < 10) throw new Erro(400, 'Informe o WhatsApp do cliente com DDD.');
      if (!op.teses.includes(d.tese)) throw new Erro(400, 'Escolha a tese.');
      if (TESES_COM_PROCEDIMENTO.includes(d.tese)) { if (!op.procedimentos.includes(d.procedimento)) throw new Erro(400, 'Escolha o procedimento.'); } else d.procedimento = '';
      if (d.resumo.length < 20) throw new Erro(400, 'Descreva o caso em pelo menos 20 caracteres.');
      const r = await bx.criarIndicacao(u.empresaId, `${u.nome} <${u.email}>`, d);
      auditar(u, 'indicacao.criada', `negocio:${r.id}`, { numero: r.numero, tese: d.tese }, ctx.ip);
      return r;
    },
    'POST /api/indicacao/enviar': async (u, corpo, _q, ctx) => {
      const marcados = Array.isArray(corpo.aceites) ? corpo.aceites : [];
      if (!ACEITES.every((a) => marcados.includes(a))) throw new Erro(400, 'Marque os quatro termos de conformidade para enviar.');
      const item = await bx.abrir(u.empresaId, 'indicacoes', corpo.id);
      const quando = agora();
      await bx.enviarIndicacao(u.empresaId, item.id, quando);
      for (const a of ACEITES) q('INSERT INTO aceites (empresa_id, usuario_id, negocio_id, termo, quando, ip) VALUES (?,?,?,?,?,?)').run(u.empresaId, u.id, item.id, a, quando, ctx.ip);
      auditar(u, 'indicacao.enviada', `negocio:${item.id}`, { numero: item.numero }, ctx.ip);
      return { ok: true };
    },
    'GET /api/faturas': async (u) => bx.listar(u.empresaId, 'faturas'),
    'GET /api/fatura': async (u, _c, qs) => bx.abrir(u.empresaId, 'faturas', qs.get('id')),

    // equipe: o administrador só enxerga e altera usuários da PRÓPRIA empresa
    'GET /api/equipe': async (u) => { exigeAdmin(u); return q('SELECT id, nome, email, papel, ativo, senha IS NOT NULL AS comSenha, criado_em AS criadoEm FROM usuarios WHERE empresa_id = ? ORDER BY nome').all(u.empresaId); },
    'POST /api/equipe': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const r = criarUsuario(u.empresaId, corpo.nome, corpo.email, corpo.admin === true ? 'admin' : 'usuario', u.email);
      auditar(u, 'usuario.criado', `usuario:${r.id}`, { email: String(corpo.email).toLowerCase() }, ctx.ip);
      return r;
    },
    'POST /api/equipe/situacao': async (u, corpo, _q, ctx) => {
      exigeAdmin(u);
      const alvo = q('SELECT id, empresa_id FROM usuarios WHERE id = ?').get(Number(corpo.id) || 0);
      if (!alvo || alvo.empresa_id !== u.empresaId) throw new Erro(404, 'Usuário não encontrado.');
      if (alvo.id === u.id) throw new Erro(400, 'Você não pode alterar o próprio acesso.');
      const acao = String(corpo.acao || '');
      if (acao === 'bloquear') { q('UPDATE usuarios SET ativo = 0 WHERE id = ?').run(alvo.id); q('DELETE FROM sessoes WHERE usuario_id = ?').run(alvo.id); }
      else if (acao === 'reativar') q('UPDATE usuarios SET ativo = 1 WHERE id = ?').run(alvo.id);
      else if (acao === 'novo-link') { const convite = novoConvite(alvo.id); auditar(u, 'usuario.novo-link', `usuario:${alvo.id}`, null, ctx.ip); return { convite }; }
      else throw new Erro(400, 'Ação inválida.');
      auditar(u, `usuario.${acao}`, `usuario:${alvo.id}`, null, ctx.ip);
      return { ok: true };
    },
    'GET /api/atividade': async (u) => { exigeAdmin(u); return q('SELECT quando, quem, acao, alvo FROM auditoria WHERE empresa_id = ? ORDER BY id DESC LIMIT 200').all(u.empresaId); },
  };

  // ---------- rotas internas: só o CRM DEXSATA, pela API externa do Vibe, com o segredo combinado ----------
  const internas = {
    'POST /interno/parceira': async (corpo) => {
      const empresaId = Number(corpo.empresaId);
      if (!Number.isInteger(empresaId) || empresaId <= 0) throw new Erro(400, 'empresaId inválido.');
      let p = q('SELECT * FROM parceiras WHERE empresa_id = ?').get(empresaId);
      if (!p) {
        const e = await bx.empresa(empresaId);
        q('INSERT INTO parceiras (empresa_id, nome, criada_em) VALUES (?,?,?)').run(empresaId, e.nome || `Empresa ${empresaId}`, agora());
        auditar({ empresaId, nome: 'CRM DEXSATA' }, 'parceira.liberada', `empresa:${empresaId}`);
      }
      const r = criarUsuario(empresaId, corpo.nome, corpo.email, 'admin', 'CRM DEXSATA');
      auditar({ empresaId, nome: 'CRM DEXSATA' }, 'usuario.criado', `usuario:${r.id}`, { email: String(corpo.email).toLowerCase(), papel: 'admin' });
      return r;
    },
    'POST /interno/situacao': async (corpo) => {
      const situacao = String(corpo.situacao || '');
      if (!['ativa', 'suspensa', 'encerrada'].includes(situacao)) throw new Erro(400, 'Situação inválida.');
      const r = q('UPDATE parceiras SET situacao = ? WHERE empresa_id = ?').run(situacao, Number(corpo.empresaId) || 0);
      if (!r.changes) throw new Erro(404, 'Parceira não encontrada.');
      if (situacao !== 'ativa') q('DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE empresa_id = ?)').run(Number(corpo.empresaId));
      auditar({ empresaId: Number(corpo.empresaId), nome: 'CRM DEXSATA' }, `parceira.${situacao}`, `empresa:${corpo.empresaId}`);
      return { ok: true };
    },
    'POST /interno/auditoria': async (corpo) => q('SELECT id, quando, empresa_id AS empresaId, quem, acao, alvo, detalhe, ip FROM auditoria WHERE (? = 0 OR empresa_id = ?) ORDER BY id DESC LIMIT 500').all(Number(corpo.empresaId) || 0, Number(corpo.empresaId) || 0),
  };

  const PAGINA = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
  const json = (res, status, corpo, extra = {}) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }); res.end(JSON.stringify(corpo)); };
  const lerCorpo = (req) => new Promise((ok, falha) => {
    let t = 0; const partes = [];
    req.on('data', (c) => { t += c.length; if (t > 65536) { falha(new Erro(413, 'Requisição grande demais.')); req.destroy(); } else partes.push(c); });
    req.on('end', () => { try { ok(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}); } catch { falha(new Erro(400, 'JSON inválido.')); } });
    req.on('error', falha);
  });

  async function tratar(req, res) {
    const url = new URL(req.url, 'http://local');
    const chave = `${req.method} ${url.pathname}`;
    const ctx = { ip: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().slice(0, 60), cookie: null };
    try {
      if (url.pathname === '/saude') return json(res, 200, { ok: true, versao: VERSAO });
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" });
        return res.end(PAGINA);
      }
      let corpo = {};
      if (req.method === 'POST') {
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Erro(415, 'Formato não aceito.');
        corpo = await lerCorpo(req);
      }
      let resultado;
      if (internas[chave]) {
        const enviado = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, ''));
        const esperado = Buffer.from(TOKEN_INTERNO);
        if (!TOKEN_INTERNO || req.headers['x-vibe-caller-kind'] !== 'external-api' || enviado.length !== esperado.length || !crypto.timingSafeEqual(enviado, esperado)) throw new Erro(404, 'Endereço não encontrado.');
        resultado = await internas[chave](corpo);
      } else if (publicas[chave]) {
        if (req.headers['x-dx'] !== '1') throw new Erro(400, 'Requisição inválida.');
        resultado = await publicas[chave](corpo, ctx);
      } else if (rotas[chave]) {
        if (req.method === 'POST' && req.headers['x-dx'] !== '1') throw new Erro(400, 'Requisição inválida.');
        resultado = await rotas[chave](sessao(req), corpo, url.searchParams, ctx);
      } else throw new Erro(404, 'Endereço não encontrado.');
      return json(res, 200, resultado, ctx.cookie ? { 'Set-Cookie': ctx.cookie } : {});
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(agora(), chave, e.detalhe || e);
      return json(res, status, { erro: status === 500 ? 'Erro interno. Tente de novo.' : e.message });
    }
  }
  return { servidor: http.createServer(tratar), db };
}

if (require.main === module) {
  const { servidor, db } = criarApp();
  const porta = Number(process.env.PORT || 3000);
  servidor.listen(porta, () => console.log(`Portal do Parceiro ${VERSAO} na porta ${porta}`));
  process.on('SIGTERM', () => servidor.close(() => { db.close(); process.exit(0); }));
}
module.exports = { criarApp };
