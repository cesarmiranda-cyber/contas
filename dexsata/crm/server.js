'use strict';
// CRM DEXSATA — área de trabalho dos colaboradores (abre dentro do Bitrix24).
// Versão base: identidade pelo Bitrix24, perfis, auditoria, conferência da estrutura, CNPJ e CEP.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { PERFIS, INTERNOS, MODULOS, nivel, soDigitos, docValido } = require('../lib/regras');
const { comparar } = require('./estrutura');

const VERSAO = '0.1.0';
const PORTA = Number(process.env.PORT || 3000);
const DADOS = process.env.DX_DATA_DIR || '/opt/data/dexsata';
const VIBE = 'https://vibecode.bitrix24.com/v1';
const CHAVE = process.env.VIBE_APP_KEY || '';
const DEV = process.env.DX_DEV === '1';

// ---------- banco próprio (perfis e auditoria; os dados do negócio ficam no Bitrix24) ----------
fs.mkdirSync(DADOS, { recursive: true });
const db = new DatabaseSync(path.join(DADOS, 'crm.db'));
db.exec(`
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
`);
const agora = () => new Date().toISOString();
const auditar = (u, acao, alvo, detalhe) => db.prepare(
  'INSERT INTO auditoria (quando, quem_id, quem_nome, acao, alvo, detalhe) VALUES (?,?,?,?,?,?)',
).run(agora(), u.id, u.nome, acao, alvo || null, detalhe ? JSON.stringify(detalhe) : null);

// ---------- utilidades HTTP ----------
class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const json = (res, status, corpo) => {
  const b = JSON.stringify(corpo);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(b);
};
const lerCorpo = (req) => new Promise((ok, falha) => {
  let t = 0; const partes = [];
  req.on('data', (c) => { t += c.length; if (t > 262144) { falha(new Erro(413, 'Requisição grande demais.')); req.destroy(); } else partes.push(c); });
  req.on('end', () => { try { ok(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}); } catch { falha(new Erro(400, 'JSON inválido.')); } });
  req.on('error', falha);
});

// ---------- identidade: quem chega vem identificado pelo Gateway do Vibe ----------
function identificar(req) {
  const h = req.headers;
  let id = String(h['x-vibe-user-id'] || '');
  let nome = '';
  try { nome = decodeURIComponent(String(h['x-vibe-user-name-encoded'] || '')); } catch { nome = ''; }
  let admin = String(h['x-vibe-user-role'] || '') === 'ADMIN';
  if (DEV && !id) { id = '1'; nome = 'Desenvolvimento'; admin = true; }
  if (!/^\d+$/.test(id)) throw new Erro(401, 'Abra o CRM DEXSATA pelo menu do Bitrix24, com seu usuário da DEXSATA.');
  const c = db.prepare('SELECT perfil, ativo FROM colaboradores WHERE bitrix_id = ?').get(id);
  let perfil = c && c.ativo ? c.perfil : '';
  if (!perfil && admin) perfil = 'diretor';             // administrador do Bitrix24 entra como diretoria até definir os perfis
  return { id, nome: nome || `Usuário ${id}`, admin, perfil, sessao: String(h['x-vibe-authorization'] || '') };
}
const exigePerfil = (u) => { if (!u.perfil) throw new Erro(403, 'Seu usuário ainda não tem perfil no CRM DEXSATA. Peça à diretoria para liberar seu acesso.'); };
const exigeGestao = (u) => { exigePerfil(u); if (nivel(u.perfil, 'usuarios') !== 'total' && !u.admin) throw new Erro(403, 'Somente a diretoria gerencia usuários e auditoria.'); };

// ---------- Bitrix24 por meio da API do Vibe, sempre em nome do colaborador logado ----------
async function vibe(u, caminho, opcoes = {}) {
  if (!CHAVE) throw new Erro(503, 'A chave do aplicativo não está configurada no servidor.');
  if (!u.sessao) throw new Erro(401, 'Sessão do Bitrix24 ausente. Feche e abra o aplicativo de novo pelo menu do Bitrix24.');
  const r = await fetch(VIBE + caminho, {
    method: opcoes.metodo || 'GET',
    headers: { 'X-Api-Key': CHAVE, Authorization: u.sessao, 'Content-Type': 'application/json' },
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.success === false) {
    const e = d.error || {};
    throw new Erro(r.status === 401 ? 401 : 502, `Bitrix24 recusou a consulta (${e.code || r.status}): ${e.message || 'sem detalhe'}`);
  }
  return d;
}

async function externo(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
  if (r.status === 404) throw new Erro(404, 'Não encontrado na base consultada.');
  if (!r.ok) throw new Erro(502, 'O serviço de consulta não respondeu. Tente de novo em instantes.');
  return r.json();
}

// ---------- rotas ----------
const rotas = {
  'GET /api/eu': async (u) => ({
    versao: VERSAO, id: u.id, nome: u.nome, admin: u.admin, perfil: u.perfil, perfilNome: PERFIS[u.perfil] || '',
    modulos: Object.keys(MODULOS).filter((m) => nivel(u.perfil, m)).map((m) => ({ id: m, nome: MODULOS[m], nivel: nivel(u.perfil, m) })),
    gestao: !!u.perfil && (u.admin || nivel(u.perfil, 'usuarios') === 'total'),
  }),

  'GET /api/perfis': async (u) => { exigePerfil(u); return INTERNOS.map((p) => ({ id: p, nome: PERFIS[p] })); },

  'GET /api/colaboradores': async (u) => {
    exigeGestao(u);
    const locais = db.prepare('SELECT bitrix_id AS id, nome, perfil, ativo, criado_em AS criadoEm FROM colaboradores ORDER BY nome').all();
    let bitrix = [], aviso = '';
    try {
      const d = await vibe(u, '/users?limit=200');
      bitrix = (d.data || []).filter((x) => x.active !== false).map((x) => ({
        id: String(x.id), nome: [x.name, x.lastName].filter(Boolean).join(' ') || x.email || `Usuário ${x.id}`, cargo: x.workPosition || '',
      }));
    } catch (e) { aviso = e.message; }
    return { locais: locais.map((c) => ({ ...c, perfilNome: PERFIS[c.perfil] || c.perfil })), bitrix, aviso };
  },

  'POST /api/colaboradores': async (u, corpo) => {
    exigeGestao(u);
    const id = String(corpo.id || ''); const nome = String(corpo.nome || '').trim().slice(0, 120); const perfil = String(corpo.perfil || '');
    if (!/^\d+$/.test(id) || !nome) throw new Erro(400, 'Escolha o usuário do Bitrix24.');
    if (!INTERNOS.includes(perfil)) throw new Erro(400, 'Perfil inválido.');
    const antes = db.prepare('SELECT perfil, ativo FROM colaboradores WHERE bitrix_id = ?').get(id);
    db.prepare(`INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?,?,?,1,?,?)
      ON CONFLICT(bitrix_id) DO UPDATE SET nome = excluded.nome, perfil = excluded.perfil, ativo = 1, alterado_em = excluded.criado_em`)
      .run(id, nome, perfil, agora(), u.id);
    auditar(u, antes ? 'perfil.alterado' : 'perfil.concedido', `colaborador:${id}`, { nome, de: antes ? antes.perfil : null, para: perfil });
    return { ok: true };
  },

  'POST /api/colaboradores/bloquear': async (u, corpo) => {
    exigeGestao(u);
    const id = String(corpo.id || '');
    if (id === u.id) throw new Erro(400, 'Você não pode bloquear o próprio acesso.');
    const r = db.prepare('UPDATE colaboradores SET ativo = 0, alterado_em = ? WHERE bitrix_id = ?').run(agora(), id);
    if (!r.changes) throw new Erro(404, 'Colaborador não encontrado.');
    auditar(u, 'perfil.bloqueado', `colaborador:${id}`);
    return { ok: true };
  },

  'GET /api/estrutura': async (u) => {
    exigePerfil(u);
    const d = await vibe(u, '/deal-categories?limit=100');
    const existentes = (d.data || []).map((c) => ({ id: c.id, nome: c.name || c.title || c.NAME || '' }));
    return comparar(existentes);
  },

  'GET /api/auditoria': async (u) => {
    exigeGestao(u);
    return db.prepare('SELECT id, quando, quem_nome AS quem, acao, alvo, detalhe FROM auditoria ORDER BY id DESC LIMIT 300').all();
  },

  'GET /api/cnpj': async (u, _c, q) => {
    exigePerfil(u);
    const n = soDigitos(q.get('n') || '');
    if (n.length !== 14 || !docValido(n)) throw new Erro(400, 'CNPJ inválido.');
    const d = await externo(`https://brasilapi.com.br/api/cnpj/v1/${n}`);
    return {
      cnpj: n, razaoSocial: d.razao_social || '', fantasia: d.nome_fantasia || '', situacao: d.descricao_situacao_cadastral || '',
      abertura: d.data_inicio_atividade || '', atividade: d.cnae_fiscal_descricao || '', porte: d.porte || '',
      natureza: d.natureza_juridica || '', email: d.email || '', telefone: d.ddd_telefone_1 || '',
      endereco: { cep: d.cep || '', logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' '), numero: d.numero || '', complemento: d.complemento || '', bairro: d.bairro || '', cidade: d.municipio || '', uf: d.uf || '' },
      socios: (d.qsa || []).map((s) => ({ nome: s.nome_socio, qualificacao: s.qualificacao_socio })),
    };
  },

  'GET /api/cep': async (u, _c, q) => {
    exigePerfil(u);
    const n = soDigitos(q.get('n') || '');
    if (n.length !== 8) throw new Erro(400, 'CEP inválido.');
    const d = await externo(`https://brasilapi.com.br/api/cep/v1/${n}`);
    return { cep: n, logradouro: d.street || '', bairro: d.neighborhood || '', cidade: d.city || '', uf: d.state || '' };
  },
};

const PAGINA = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname === '/saude') return json(res, 200, { ok: true, versao: VERSAO });
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:",
      });
      return res.end(PAGINA);
    }
    const rota = rotas[`${req.method} ${url.pathname}`];
    if (!rota) throw new Erro(404, 'Endereço não encontrado.');
    const u = identificar(req);
    const corpo = req.method === 'POST' ? await lerCorpo(req) : {};
    return json(res, 200, await rota(u, corpo, url.searchParams));
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(new Date().toISOString(), req.method, url.pathname, e);
    return json(res, status, { erro: status === 500 ? 'Erro interno. Tente de novo.' : e.message });
  }
});

servidor.listen(PORTA, () => console.log(`CRM DEXSATA ${VERSAO} na porta ${PORTA}`));
process.on('SIGTERM', () => servidor.close(() => { db.close(); process.exit(0); }));
