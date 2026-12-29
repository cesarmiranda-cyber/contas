'use strict';
// Ligação do CRM com o Portal do Parceiro: as rotas internas do Portal (/interno/*, portal/server.js), que só aceitam o
// segredo combinado. É o que deixa a diretoria liberar o acesso de uma parceira, gerar convite, bloquear e suspender sem
// usar o Bitrix24 para o login da parceira (o Portal tem login próprio: e-mail e senha).
//
const Acessos = require('../../lib/acessos-portal');
//   const P = require('./portal');                  // no domínio: D.portal
//   const cli = D.portal.cliente(ctx);              // o do Portal de verdade, ou o de mentira no modo de exemplo
//   await cli.chamar('/interno/usuarios', {}, { idempotente: true })
//   cli.link(token) → '<DX_PORTAL_URL>/#convite=<token>'   (o formato que portal/public/index.html abre)
//   D.portal.configurado() → boolean
//
// Configuração (variáveis de ambiente do servidor do CRM; o Portal tem o mesmo DX_INTERNO_TOKEN):
//   DX_PORTAL_URL      endereço do Portal, https (http só para 127.0.0.1/localhost, nos testes)
//   DX_INTERNO_TOKEN   o segredo, com 32 caracteres ou mais (menos que isso o Portal trata como "sem segredo")
// Sem as duas: Erro 503 "Ligação com o Portal não configurada." O segredo vai só no cabeçalho X-DX-Interno e nunca entra
// em registro, auditoria, erro ou resposta ao navegador.
//
// O servidor do Portal pode estar DORMINDO (hospedagem do Vibe): o primeiro pedido volta 502/503 do gateway, com uma página
// ou um JSON "waking"/BH_SERVER_WAKING, às vezes com Retry-After. Nesses casos o pedido não chegou ao Portal (nada foi
// gravado) e é repetido com espera, até `rede.totalMs` no total; depois, 503 "O Portal está acordando…". A queda de rede e o
// tempo esgotado só se repetem em operação idempotente (ler a lista, mudar uma situação): numa liberação ou num convite o
// pedido pode ter chegado, e repetir poderia gravar duas vezes. O total fica abaixo dos 30 s em que a casca desiste.
const crypto = require('node:crypto');
const { Erro } = require('./base');

const MIN_SEGREDO = 32;
const T = {
  semConfig: 'Ligação com o Portal não configurada.',
  acordando: 'O Portal está acordando, tente de novo em 1 minuto.',
  recusou: 'O Portal recusou a ligação do CRM. Confira DX_PORTAL_URL e DX_INTERNO_TOKEN (o mesmo segredo nos dois servidores).',
  fora: 'O Portal não respondeu. Tente de novo em instantes.',
  incerto: 'O Portal não respondeu a tempo. Atualize a lista antes de tentar de novo: o pedido pode ter sido gravado.',
  limite: 'O Portal recusou por excesso de tentativas. Tente de novo em 1 minuto.',
  resposta: 'O Portal respondeu algo que o CRM não entendeu. Tente de novo em instantes.',
};
// Por onde o CRM sai para o Portal; os testes trocam buscar, esperas e prazos (sem rede e sem esperar de verdade).
const rede = {
  buscar: (url, opcoes) => fetch(url, opcoes),
  dormir: (ms) => new Promise((ok) => setTimeout(ok, ms)),
  tempoMs: 15000,                              // cada pedido
  totalMs: 22000,                              // a soma das tentativas e esperas (a casca desiste aos 30 s)
  esperas: [1000, 2000, 3000, 4000, 5000],     // entre as tentativas; Retry-After maior vale, até 5 s
};
// Erro de conexão em que o pedido nem saiu: repetir é seguro mesmo numa gravação.
const ANTES_DE_ENVIAR = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'EHOSTUNREACH', 'ENETUNREACH']);
const ACORDANDO = /waking|BH_SERVER_WAKING|starting up|acordando/i;

function config() {
  const token = String(process.env.DX_INTERNO_TOKEN || '');
  let url = String(process.env.DX_PORTAL_URL || '').trim().replace(/\/+$/, '');
  if (!url || token.length < MIN_SEGREDO) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local)) || u.username || u.password || u.search || u.hash) return null;
  url = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  return { url, token };
}
const configurado = () => !!config();

const erroDe = (status, mensagem, detalhe) => Object.assign(new Erro(status, mensagem), detalhe ? { detalhe } : {});
const esperaDe = (r, i) => {
  const ra = r && r.headers && typeof r.headers.get === 'function' ? Number(r.headers.get('retry-after')) : NaN;
  const base = rede.esperas[Math.min(i, rede.esperas.length - 1)] || 1000;
  return Math.min(5000, Math.max(base, Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0));
};

// Um pedido ao Portal, com as novas tentativas descritas no topo. sinal: o do GET (desiste junto com quem pediu).
async function pedir(cfg, rota, corpo, { idempotente = false, sinal = null } = {}) {
  const inicio = Date.now();
  let viuAcordando = false, ultimo = 'fora';
  for (let i = 0; ; i++) {
    const resta = rede.totalMs - (Date.now() - inicio);
    let r = null, texto = '', falha = null;
    try {
      const sinais = [AbortSignal.timeout(Math.max(1000, Math.min(rede.tempoMs, resta)))];
      if (sinal) sinais.push(sinal);
      r = await rede.buscar(cfg.url + rota, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.any(sinais),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-DX-Interno': cfg.token },
        body: JSON.stringify(corpo || {}),
      });
      texto = String(await r.text()).slice(0, 2_000_000);
    } catch (e) {
      if (sinal && sinal.aborted) throw sinal.reason;
      falha = e;
    }
    let repetir = false;
    if (falha) {
      const codigo = falha.cause && falha.cause.code;
      const tempo = falha.name === 'TimeoutError' || falha.name === 'AbortError';
      ultimo = tempo ? 'incerto' : 'fora';
      // Sem resposta: só repete o que é seguro repetir. Na gravação que pode ter chegado, para aqui.
      if (!idempotente && !ANTES_DE_ENVIAR.has(codigo)) throw erroDe(tempo ? 504 : 502, tempo ? T.incerto : T.fora, `portal ${rota}: ${tempo ? 'tempo esgotado' : codigo || falha.name}`);
      repetir = true;
    } else {
      let d = null;
      try { d = JSON.parse(texto); } catch { d = null; }
      const doPortal = d && typeof d === 'object' && !Array.isArray(d) && typeof d.erro === 'string';
      if (r.status >= 200 && r.status < 300 && d && typeof d === 'object' && !ACORDANDO.test(d.error || '')) return d;
      if (doPortal) {
        // Chegou ao Portal e ele respondeu: nada de nova tentativa; a mensagem dele vai para a pessoa.
        if (r.status === 404 && d.erro === 'Endereço não encontrado.') throw erroDe(502, T.recusou, `portal ${rota}: 404`);
        if (r.status === 429) throw erroDe(503, T.limite, `portal ${rota}: 429`);
        if (r.status >= 400 && r.status < 500) throw new Erro(r.status, d.erro.slice(0, 300));
        throw erroDe(r.status === 503 ? 503 : 502, d.erro.slice(0, 300) || T.fora, `portal ${rota}: ${r.status}`);
      }
      if ([502, 503, 504].includes(r.status) || ACORDANDO.test(texto.slice(0, 4000))) {
        // O gateway respondeu no lugar do Portal (dormindo, acordando ou fora): o pedido não chegou a ele.
        viuAcordando = true; ultimo = 'acordando'; repetir = true;
      } else if (r.status >= 200 && r.status < 300) throw erroDe(502, T.resposta, `portal ${rota}: resposta sem JSON`);
      else throw erroDe(502, T.recusou, `portal ${rota}: HTTP ${r.status} sem JSON`);
    }
    const espera = esperaDe(r, i);
    if (!repetir || Date.now() - inicio + espera >= rede.totalMs) {
      if (viuAcordando || ultimo === 'acordando') throw erroDe(503, T.acordando, `portal ${rota}: acordando`);
      throw erroDe(ultimo === 'incerto' ? 504 : 502, ultimo === 'incerto' ? T.incerto : T.fora, `portal ${rota}: ${ultimo}`);
    }
    if (sinal) {
      await Promise.race([rede.dormir(espera), new Promise((_, nao) => { if (sinal.aborted) nao(sinal.reason); sinal.addEventListener('abort', () => nao(sinal.reason), { once: true }); })]);
    } else await rede.dormir(espera);
  }
}

// ---------- o Portal de mentira do modo de exemplo (em memória, sem rede) ----------
// Mesmas regras das rotas internas do Portal: empresa do tipo Parceiro no Bitrix24 (o de exemplo), e-mail único por empresa
// (a mesma pessoa pode ter conta em duas parceiras), empresa suspensa não ganha usuário nem convite, usuário bloqueado não ganha convite, convite novo invalida o anterior.
const DEMO_URL = 'https://portal-do-parceiro.exemplo.invalid';
const falsos = new WeakMap();
function falso(ctx) {
  let f = falsos.get(ctx.db);
  if (!f) { f = criarFalso(() => ctx.agora()); falsos.set(ctx.db, f); }
  return f;
}
function criarFalso(agora) {
  const parceiras = new Map(), usuarios = new Map(), convites = new Map();   // convites: usuarioId → { token, expira }
  const comunicados = [], leituras = [], extras = [];   // mural do exemplo; extras: eventos de auditoria do exemplo (remoções)
  let seq = 0, semeado = false, seqCom = 0;
  const emHoras = (h) => new Date(Date.parse(agora()) + h * 3600000).toISOString();
  const emailOk = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
  const novoConvite = (id) => { const token = crypto.randomBytes(32).toString('base64url'); convites.set(id, { token, expira: emHoras(72) }); return token; };
  // as mesmas validações de portal/server.js (nomeCompleto e emailDe)
  const nomeCompleto = (v) => {
    const n = String(v ?? '').replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (n.length < 3 || n.split(' ').length < 2) throw new Erro(400, 'Informe o nome completo (nome e sobrenome).');
    return n;
  };
  const emailDe = (v) => { const e = String(v || '').trim().toLowerCase(); if (!emailOk(e)) throw new Erro(400, 'E-mail inválido.'); return e; };
  const JA_EXISTE = 'Já existe um usuário com este e-mail nesta empresa.';
  function criarUsuario(empresaId, nome, email, extra = {}) {
    nome = nomeCompleto(nome); email = emailDe(email);
    if ([...usuarios.values()].some((u) => u.empresaId === empresaId && u.email === email)) throw new Erro(409, JA_EXISTE);
    const u = { id: ++seq, empresaId, nome, email, papel: 'admin', ativo: true, perfil: 'completo', areas: '', criadoEm: agora(), comSenha: false, ultimoAcesso: '', doisPassos: false, pedidoSenhaEm: '', ...extra };
    usuarios.set(u.id, u);
    return u;
  }
  // ---- perfis de acesso (as mesmas regras de portal/server.js) ----
  const criados = [];
  let seqPerfil = 0;
  const perfis = () => [...Acessos.PRONTOS, ...criados.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))];
  const acharPerfil = (id) => perfis().find((p) => p.id === String(id)) || null;
  function acessoDe(u) {
    if (u.papel === 'admin') return { perfil: 'admin', perfilNome: 'Administrador', areas: Acessos.TUDO };
    if (u.perfil === Acessos.PROPRIO) return { perfil: Acessos.PROPRIO, perfilNome: Acessos.NOME_PROPRIO, areas: Acessos.lerAreas(u.areas) };
    const p = acharPerfil(u.perfil);
    return p ? { perfil: p.id, perfilNome: p.nome, areas: p.areas } : { perfil: '', perfilNome: 'Sem perfil', areas: Acessos.NADA };
  }
  const areasDe = (v) => Acessos.conferirAreas(v, (st, m) => new Erro(st, m));
  function acessoPedido(c) {
    if (c.perfil === 'admin') return { papel: 'admin', perfil: 'completo', areas: '' };
    if (c.perfil === Acessos.PROPRIO) return { papel: 'usuario', perfil: c.perfil, areas: JSON.stringify(areasDe(c.areas)) };
    if (!acharPerfil(c.perfil)) throw new Erro(400, 'Escolha o perfil de acesso.');
    return { papel: 'usuario', perfil: String(c.perfil), areas: '' };
  }
  const administradores = (empresaId, menos) => [...usuarios.values()].filter((u) => u.empresaId === empresaId && u.papel === 'admin' && u.ativo && u.id !== menos).length;
  const usuario = (id) => { const u = usuarios.get(Number(id)); if (!u) throw new Erro(404, 'Usuário não encontrado no Portal.'); return u; };
  const pendente = (u) => { const c = convites.get(u.id); return c && c.expira > agora() ? c : null; };
  const SUSPENSA = 'O acesso desta empresa ao Portal está suspenso.';
  async function semear(ctx) {
    if (semeado) return;
    semeado = true;
    // As três primeiras parceiras do exemplo já têm gente no Portal: uma em dia, uma com convite esperando e uma suspensa.
    const lista = (await ctx.bx.empresas({ COMPANY_TYPE: require('../../bitrix/ids.json').tipoEmpresaParceira })).slice(0, 3);
    const pessoas = [['Renato Albuquerque', 'Camila Ferraz'], ['Joana Martins'], ['Sérgio Nunes']];
    lista.forEach((e, i) => {
      const dominio = `${String(e.nome).normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase().slice(0, 20) || `parceira${e.id}`}.exemplo`;
      parceiras.set(e.id, { empresaId: e.id, nome: e.nome, situacao: i === 2 ? 'suspensa' : 'ativa', criadaEm: emHoras(-24 * (40 - i * 10)), exigeDoisPassos: false });
      pessoas[i].forEach((nome, j) => {
        const email = `${nome.split(' ')[0].normalize('NFD').replace(/[^\p{L}]/gu, '').toLowerCase()}@${dominio}`;
        const u = criarUsuario(e.id, nome, email, { papel: j ? 'usuario' : 'admin', criadoEm: emHoras(-24 * (30 - i * 5 - j)) });
        if (i === 1) novoConvite(u.id);
        else { u.comSenha = true; u.ultimoAcesso = emHoras(-(3 + i * 20 + j * 7)); }
        // na primeira parceira: a administradora já usa a confirmação em dois passos e a colega pediu uma nova senha ("Esqueci minha senha")
        if (i === 0 && j === 0) u.doisPassos = true;
        if (i === 0 && j === 1) u.pedidoSenhaEm = emHoras(-5);
      });
    });
    // Um documento que a primeira parceira tirou do monitoramento e um comunicado já lido por uma pessoa dela.
    const primeira = lista[0];
    if (primeira) {
      const quem = [...usuarios.values()].find((u) => u.empresaId === primeira.id);
      extras.push({ quando: emHoras(-50), empresaId: primeira.id, quem: quem ? quem.nome : 'Parceira', acao: 'monitorado.removido', alvo: null,
        detalhe: JSON.stringify({ documento: '***.188.920-**', tipo: 'CPF', nome: 'Ex-sócio Paulo Lemos' }), ip: null });
      const c = { id: ++seqCom, chave: 'exemplo-boas-vindas', titulo: 'Novo prazo de resposta dos chamados', texto: 'A partir de segunda-feira, os chamados abertos até as 15h são respondidos no mesmo dia útil.\nDúvidas, abra um chamado.',
        alvo: 'todas', criadoEm: emHoras(-72), criadoPor: 'Diretoria (exemplo)', expiraEm: '', encerradoEm: '', encerradoPor: '' };
      comunicados.push(c);
      if (quem) leituras.push({ comunicadoId: c.id, usuarioId: quem.id, lidoEm: emHoras(-60) });
    }
  }
  const textoPuro = (v, min, max, rotulo) => {
    const t = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim();
    if (t.length < min) throw new Erro(400, `${rotulo}: escreva pelo menos ${min} caracteres.`);
    if (t.length > max) throw new Erro(400, `${rotulo}: no máximo ${max} caracteres.`);
    return t;
  };
  // A auditoria do Portal de exemplo: o que as parceiras do exemplo fizeram, tirado do Bitrix24 de exemplo (o envio de cada pedido
  // e defesa que veio do Portal, os chamados, a ciência e a entrega das diligências). Só no modo de exemplo: no real, quem
  // responde é o Portal de verdade, com o que foi feito nele.
  async function atividade(ctx) {
    const bx = ctx.bx, dx = bx.dx, dic = await bx.dic();
    const tese = (id) => ((dic.listas.TESE || []).find((i) => String(i.id) === String(id)) || {}).nome || '';
    const etapa = (funil, id) => ((dic.etapas[funil] || []).find((e) => e.id === id) || {}).nome || '';
    const iso = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) && t <= Date.parse(agora()) ? new Date(t).toISOString() : ''; };
    const quem = (v) => String(v || '').replace(/\s*<[^>]*>\s*$/, '').trim() || 'Parceira';
    const [casos, chamados, diligencias] = await Promise.all(['Indicações', 'Chamados', 'Diligências da parceira'].map((f) => bx.negocios(f, {}, { max: 3000, quieto: true })));
    const numeroDe = new Map(casos.map((d) => [Number(d.ID), d[dx('NUMERO')] || `#${d.ID}`]));
    const l = [];
    const ev = (d, quando, acao, por, numero) => { const q = iso(quando); if (q && Number(d.COMPANY_ID)) l.push({ quando: q, empresaId: Number(d.COMPANY_ID), quem: quem(por), acao, alvo: `negocio:${d.ID}`, detalhe: JSON.stringify({ numero: numero || d[dx('NUMERO')] || `#${d.ID}` }), ip: null }); };
    for (const d of casos) {
      if (!d[dx('ENVPOR')] || !Number(d.COMPANY_ID)) continue;
      const defesa = tese(d[dx('TESE')]) === 'Defesa da empresa';
      ev(d, d.DATE_CREATE, defesa ? 'defesa.criada' : 'indicacao.criada', d[dx('ENVPOR')]);
      if (d[dx('ENVEM')]) ev(d, d[dx('ENVEM')], defesa ? 'defesa.enviada' : 'indicacao.enviada', d[dx('ENVPOR')]);
    }
    for (const d of chamados) ev(d, d.DATE_CREATE, 'chamado.aberto', d[dx('ABERTOPOR')]);
    for (const d of diligencias) {
      const numero = numeroDe.get(Number(d[dx('CASO')])) || '';
      if (d[dx('CIENCIAEM')]) ev(d, d[dx('CIENCIAEM')], 'prazo.ciencia', d[dx('CIENCIAPOR')], numero);
      if (etapa('Diligências da parceira', d.STAGE_ID) === 'Com o advogado · validando') {
        ev(d, d[dx('RISCOEM')] || d.MOVED_TIME, d[dx('RISCOEM')] ? 'prazo.baixa-pedida' : 'prazo.entregue', d[dx('RISCOPOR')] || d[dx('CIENCIAPOR')], numero);
      }
    }
    l.push(...extras);
    l.sort((a, b) => b.quando.localeCompare(a.quando));
    return l.slice(0, 500).map((e, i) => ({ id: 500 - i, ...e }));
  }
  const rotas = {
    '/interno/usuarios': async (c) => {
      const id = Number(c.empresaId) || 0;
      return {
        parceiras: [...parceiras.values()].filter((p) => !id || p.empresaId === id).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((p) => ({ ...p })),
        usuarios: [...usuarios.values()].filter((u) => !id || u.empresaId === id).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.id - b.id)
          .map((u) => { const p = pendente(u); return { ...u, ...acessoDe(u), convitePendente: !!p, conviteValidoAte: p ? p.expira : '' }; }),
        perfis: perfis(),
      };
    },
    '/interno/parceira': async (c, ctx) => {
      const empresaId = Number(c.empresaId);
      const ja = parceiras.get(empresaId);
      if (ja && ja.situacao !== 'ativa') throw new Erro(409, `${SUSPENSA} Reative a empresa antes de liberar novos usuários.`);
      const e = await ctx.bx.empresa(empresaId);
      if (!e) throw new Erro(400, 'Esta empresa não existe no Bitrix24.');
      if (e.tipo !== require('../../bitrix/ids.json').tipoEmpresaParceira) throw new Erro(400, 'Esta empresa não é do tipo Parceiro no Bitrix24. Mude o tipo da empresa para Parceiro e tente de novo.');
      const acesso = acessoPedido({ perfil: c.perfil || 'admin', areas: c.areas });
      if (acesso.papel !== 'admin' && !administradores(empresaId, 0)) throw new Erro(409, 'Esta empresa ainda não tem administrador ativo no Portal: o primeiro acesso tem de ser de administrador.');
      const u = criarUsuario(empresaId, c.nome, c.email, acesso);
      if (!ja) parceiras.set(empresaId, { empresaId, nome: e.nome, situacao: 'ativa', criadaEm: agora(), exigeDoisPassos: false });
      const convite = novoConvite(u.id);
      return { id: u.id, convite, validoAte: convites.get(u.id).expira };
    },
    '/interno/convite': async (c) => {
      const u = usuario(c.usuarioId);
      if (parceiras.get(u.empresaId).situacao !== 'ativa') throw new Erro(409, `${SUSPENSA} Reative a empresa antes de gerar um convite.`);
      if (!u.ativo) throw new Erro(409, 'Este usuário está bloqueado. Reative o usuário antes de gerar um convite.');
      const convite = novoConvite(u.id);
      return { id: u.id, convite, validoAte: convites.get(u.id).expira };
    },
    '/interno/usuario/situacao': async (c) => {
      const u = usuario(c.usuarioId);
      if (c.acao !== 'bloquear' && c.acao !== 'reativar') throw new Erro(400, 'Ação inválida.');
      const ativo = c.acao === 'reativar';
      if (u.ativo === ativo) return { ok: true, mudou: false };
      u.ativo = ativo;
      if (!ativo) convites.delete(u.id);
      return { ok: true, mudou: true };
    },
    // ---- dois passos, nome e e-mail (as mesmas regras de portal/server.js) ----
    '/interno/empresa/dois-passos': async (c) => {
      const p = parceiras.get(Number(c.empresaId));
      if (typeof c.exigir !== 'boolean') throw new Erro(400, 'Informe se a empresa exige a confirmação em dois passos.');
      if (!p) throw new Erro(404, 'Esta empresa ainda não tem acesso ao Portal.');
      if (p.exigeDoisPassos === c.exigir) return { ok: true, mudou: false };
      p.exigeDoisPassos = c.exigir;
      return { ok: true, mudou: true };
    },
    '/interno/usuario/dois-passos': async (c) => {
      const u = usuario(c.usuarioId);
      if (!u.doisPassos) return { ok: true, mudou: false };
      u.doisPassos = false;
      return { ok: true, mudou: true };
    },
    '/interno/usuario/nome': async (c) => {
      const u = usuario(c.usuarioId), nome = nomeCompleto(c.nome);
      if (nome === u.nome) return { ok: true, mudou: false };
      u.nome = nome;
      return { ok: true, mudou: true };
    },
    '/interno/usuario/acesso': async (c) => {
      const u = usuario(c.usuarioId), a = acessoPedido(c);
      if (u.papel === a.papel && u.perfil === a.perfil && u.areas === a.areas) return { ok: true, mudou: false };
      if (u.papel === 'admin' && a.papel !== 'admin' && u.ativo && !administradores(u.empresaId, u.id)) throw new Erro(409, 'A empresa precisa de pelo menos um administrador ativo. Torne outra pessoa administradora antes.');
      Object.assign(u, a);
      const para = acessoDe(u);
      return { ok: true, mudou: true, perfil: para.perfil, perfilNome: para.perfilNome };
    },
    '/interno/perfil': async (c) => {
      const nome = textoPuro(c.nome, 3, 60, 'Nome do perfil'), descricao = textoPuro(c.descricao, 0, 200, 'Descrição'), areas = areasDe(c.areas), id = String(c.id || '');
      const atual = id ? criados.find((p) => p.id === id) : null, igual = (n) => n.toLocaleLowerCase('pt-BR') === nome.toLocaleLowerCase('pt-BR');
      if (id && !atual) throw new Erro(404, 'Este perfil não existe mais.');
      if (['Administrador', Acessos.NOME_PROPRIO].some(igual) || perfis().some((p) => p.id !== id && igual(p.nome))) throw new Erro(409, 'Já existe um perfil com este nome.');
      if (atual) { Object.assign(atual, { nome, descricao, areas }); return { ok: true, id, mudou: true }; }
      const p = { id: `d${++seqPerfil}`, nome, descricao, pronto: false, areas };
      criados.push(p);
      return { ok: true, id: p.id, mudou: true };
    },
    '/interno/perfil/apagar': async (c) => {
      const p = criados.find((x) => x.id === String(c.id || '')), n = p ? [...usuarios.values()].filter((u) => u.perfil === p.id).length : 0;
      if (!p) throw new Erro(404, 'Este perfil não existe mais.');
      if (n) throw new Erro(409, `Ainda há ${n === 1 ? '1 pessoa' : `${n} pessoas`} com este perfil no Portal. Troque o perfil delas antes de apagar.`);
      criados.splice(criados.indexOf(p), 1);
      return { ok: true, nome: p.nome };
    },
    '/interno/usuario/email': async (c) => {
      const u = usuario(c.usuarioId), email = emailDe(c.email);
      if (email === u.email) return { ok: true, mudou: false };
      if ([...usuarios.values()].some((x) => x.id !== u.id && x.empresaId === u.empresaId && x.email === email)) throw new Erro(409, JA_EXISTE);
      u.email = email;
      return { ok: true, mudou: true };
    },
    '/interno/auditoria': async (c, ctx) => {
      const id = Number(c.empresaId) || 0, acoes = Array.isArray(c.acoes) ? c.acoes : null;
      return (await atividade(ctx)).filter((e) => (!id || e.empresaId === id) && (!acoes || acoes.includes(e.acao)));
    },
    // ---- mural de comunicados (as mesmas regras de portal/server.js) ----
    '/interno/comunicado': async (c) => {
      const chave = String(c.chave || '');
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(chave)) throw new Erro(400, 'Chave do comunicado inválida.');
      const ja = comunicados.find((x) => x.chave === chave);
      if (ja) return { id: ja.id, criado: false };
      const titulo = textoPuro(String(c.titulo ?? '').replace(/\s+/g, ' '), 3, 120, 'Título'), texto = textoPuro(c.texto, 10, 4000, 'Texto');
      let alvo = 'todas';
      if (c.alvo !== 'todas') {
        const p = parceiras.get(Number(c.alvo));
        if (!p) throw new Erro(404, 'Esta empresa ainda não tem acesso ao Portal.');
        alvo = String(p.empresaId);
      }
      const x = { id: ++seqCom, chave, titulo, texto, alvo, criadoEm: agora(), criadoPor: String(c.criadoPor || 'CRM DEXSATA').slice(0, 120), expiraEm: String(c.expiraEm || ''), encerradoEm: '', encerradoPor: '' };
      comunicados.push(x);
      return { id: x.id, criado: true };
    },
    '/interno/comunicados': async (c) => {
      const empresaId = Number(c.empresaId) || 0, hoje = agora().slice(0, 10);
      const lista = comunicados.filter((x) => !empresaId || x.alvo === 'todas' || x.alvo === String(empresaId)).slice().reverse();
      return {
        comunicados: lista.map((x) => {
          const leitores = leituras.filter((l) => l.comunicadoId === x.id).map((l) => { const u = usuarios.get(l.usuarioId); return { usuarioId: u.id, nome: u.nome, empresaId: u.empresaId, empresa: (parceiras.get(u.empresaId) || {}).nome || '', lidoEm: l.lidoEm }; })
            .filter((l) => !empresaId || l.empresaId === empresaId);
          const destino = [...parceiras.values()].filter((p) => (x.alvo === 'todas' ? p.situacao === 'ativa' && (!empresaId || p.empresaId === empresaId) : String(p.empresaId) === x.alvo))
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
          return {
            id: x.id, titulo: x.titulo, texto: x.texto, alvo: x.alvo === 'todas' ? 'todas' : Number(x.alvo), alvoNome: x.alvo === 'todas' ? '' : (parceiras.get(Number(x.alvo)) || {}).nome || '',
            criadoEm: x.criadoEm, criadoPor: x.criadoPor, expiraEm: x.expiraEm, encerradoEm: x.encerradoEm, encerradoPor: x.encerradoPor,
            ativo: !x.encerradoEm && (!x.expiraEm || x.expiraEm >= hoje),
            porParceira: destino.map((p) => ({ empresaId: p.empresaId, nome: p.nome, pessoas: [...usuarios.values()].filter((u) => u.empresaId === p.empresaId && u.ativo).length, lidos: leitores.filter((l) => l.empresaId === p.empresaId).length })),
            leitores,
          };
        }),
      };
    },
    '/interno/comunicado/encerrar': async (c) => {
      const x = comunicados.find((y) => y.id === Number(c.id));
      if (!x) throw new Erro(404, 'Comunicado não encontrado no Portal.');
      if (x.encerradoEm) return { ok: true, mudou: false };
      x.encerradoEm = agora(); x.encerradoPor = String(c.por || 'CRM DEXSATA').slice(0, 120);
      return { ok: true, mudou: true };
    },
    '/interno/situacao': async (c) => {
      const p = parceiras.get(Number(c.empresaId));
      if (!p) throw new Erro(404, 'Esta empresa ainda não tem acesso ao Portal.');
      if (!['ativa', 'suspensa'].includes(c.situacao)) throw new Erro(400, 'Situação inválida.');
      if (p.situacao === c.situacao) return { ok: true, mudou: false };
      p.situacao = c.situacao;
      return { ok: true, mudou: true };
    },
  };
  return {
    async chamar(ctx, rota, corpo) {
      await semear(ctx);
      if (!rotas[rota]) throw new Erro(502, T.recusou);
      // a resposta sai como sairia pela rede: cópia, sem referência ao que está guardado aqui
      return JSON.parse(JSON.stringify(await rotas[rota](corpo || {}, ctx)));
    },
  };
}

// O cliente que a rota do módulo usa: o de mentira no modo de exemplo; senão, o Portal de verdade (ou 503 sem configuração).
function cliente(ctx) {
  if (ctx.u && ctx.u.demo) {
    const f = falso(ctx);
    return { exemplo: true, url: DEMO_URL, chamar: (rota, corpo) => f.chamar(ctx, rota, corpo), link: (token) => `${DEMO_URL}/#convite=${token}` };
  }
  const cfg = config();
  if (!cfg) throw new Erro(503, T.semConfig);
  return {
    exemplo: false, url: cfg.url,
    chamar: (rota, corpo, op = {}) => pedir(cfg, rota, corpo, { ...op, sinal: op.idempotente ? ctx.sinal : null }),
    link: (token) => {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) throw erroDe(502, T.resposta, 'portal: convite em formato inesperado');
      return `${cfg.url}/#convite=${token}`;
    },
  };
}

module.exports = { portal: { cliente, configurado, rede, TEXTOS: T, MIN_SEGREDO } };
