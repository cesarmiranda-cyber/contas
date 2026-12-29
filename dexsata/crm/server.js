'use strict';
// CRM DEXSATA — núcleo HTTP da área de trabalho dos colaboradores (abre dentro do Bitrix24).
// Identidade pelo Gateway do Vibe, permissão conferida em toda rota, modo de exemplo isolado do Bitrix24 e do banco reais,
// rotas, selos e rotinas dos módulos, estáticos por lista branca e cabeçalhos de segurança em toda resposta.
// Contrato: crm/ARQUITETURA.md, seção 2.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const R = require('../lib/regras');
const { enderecoDe } = require('../lib/origem');
const { buscar } = require('../lib/rede');
const Banco = require('./banco');
const Bitrix = require('./bitrix');
// Cada pedido (e cada rotina) roda como um pedido do cliente do Bitrix24: raia própria na fila e desistência (crm/bitrix.js).
// Cliente que não traz noPedido (uma cópia de teste, por exemplo): roda a função e pronto.
const noPedido = typeof Bitrix.noPedido === 'function' ? Bitrix.noPedido : (sinal, fn) => Promise.resolve().then(fn);
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const VERSAO = '0.2.0';
const CORPO_PADRAO = 262144, CORPO_TETO = 32 * 1024 * 1024;
// Moldura (frame-ancestors) por endereço exato, nunca curinga: o portal da DEXSATA e o invólucro do Vibe, que embrulha o app
// quando a altura automática está ligada. Com "*.bitrix24.com.br" o portal de qualquer empresa e, com "*.bitrix24.com",
// qualquer app do Vibe poderia emoldurar o CRM e roubar cliques de quem está logado.
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; "
  + "object-src 'none'; base-uri 'none'; form-action 'self'; " + 'frame-ancestors https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com';
const SEGURANCA = Object.freeze({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP });
const Acessos = require('./dominio/acessos');
const INICIO = { diretor: '#executiva', coord_tecnico: '#publicacoes', coord_adm: '#anuencias', financeiro: '#faturas', advogado: '#prazos', comercial: '#followup' };
const ACOES = ['ver', 'editar', 'total'];
const RESERVADOS = ['eu', 'selos', 'demo'];                   // /api/eu, /api/selos e /api/demo/… são do núcleo
const NOME_MODULO = /^[a-z0-9][a-z0-9_-]*$/, NOME_ROTINA = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/, CAMINHO = /^\/api(?:\/[a-z0-9_-]+)+$/;
// Id de usuário do Bitrix24. O "0" fica de fora: é o id da Automação (rotinas), que ninguém pode assumir.
const ID_USUARIO = /^[1-9]\d{0,14}$/;
const SISTEMA = Object.freeze({ id: '0', nome: 'Automação', admin: false, perfil: 'diretor', perfilReal: 'diretor', demo: false, como: false, persona: '', sistema: true });
const ESTATICOS = { 'base.css': 'text/css; charset=utf-8', 'base.js': 'text/javascript; charset=utf-8', 'icone.svg': 'image/svg+xml' };
// Anexo só sai com tipo desta lista; qualquer outro vira octet-stream (nada de HTML ou SVG servido pelo endereço do CRM).
const TIPOS_ANEXO = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', doc: 'application/msword', xls: 'application/vnd.ms-excel',
  csv: 'text/csv; charset=utf-8', txt: 'text/plain; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', zip: 'application/zip',
  ics: 'text/calendar; charset=utf-8',        // agenda (.ics): com esse tipo o celular e o Outlook abrem direto no calendário
};
const T = {
  generico: 'Não foi possível concluir. Tente de novo.',
  semIdentidade: 'Abra o CRM DEXSATA pelo menu do Bitrix24, com seu usuário da DEXSATA.',
  visitante: 'O CRM DEXSATA é só para colaboradores com usuário no Bitrix24 da DEXSATA.',
  bloqueado: 'Seu acesso ao CRM DEXSATA está bloqueado. Fale com a diretoria.',
  semPerfil: 'Seu usuário ainda não tem perfil no CRM DEXSATA. Peça à diretoria para liberar seu acesso.',
  semAcesso: 'Seu perfil não tem acesso a esta função.',
  soConsulta: 'O seu acesso a esta tela é só de consulta. Para mudar algo, fale com a diretoria.',
  soGestao: 'Somente a diretoria tem acesso a esta função.',
  naoExiste: 'Endereço não encontrado.',
  semExemplo: 'Dados de exemplo indisponíveis.',
  grande: 'O envio passa do tamanho permitido.',
  demorou: 'O Bitrix24 está demorando. Tente de novo em instantes.',
  interrompido: 'O pedido foi interrompido.',
};
// Prazo de um GET, do começo da função do módulo até a resposta: o que a casca espera como JSON (Accept: application/json) e o
// resto (download, que a casca pede com Accept */*). A casca desiste em 30 s e em 120 s: o servidor responde antes, com a mensagem.
const PRAZO_GET = { json: 25000, arquivo: 110000 };

class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const objetoSimples = (v) => v !== null && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const mostra = (v) => (typeof v === 'string' ? `"${v.slice(0, 80)}"` : typeof v);
const umaLinha = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// O console nunca recebe segredo: endereço de webhook e valor de chave do ambiente são trocados antes de imprimir.
function semSegredo(texto) {
  let t = texto.replace(/(\/rest\/\d+\/)[A-Za-z0-9_-]{6,}/g, '$1[segredo]');
  for (const [nome, v] of Object.entries(process.env)) {
    if (v && v.length >= 8 && /WEBHOOK|TOKEN|KEY|SECRET|SENHA|PASSWORD/i.test(nome)) t = t.split(v).join('[segredo]');
  }
  return t;
}
function registrar(...partes) {
  console.error(semSegredo(partes.map((p) => (typeof p === 'string' ? p : util.inspect(p, { depth: 4, breakLength: 160 }))).join(' ')));
}

// ---------- resposta ----------
function enviar(res, status, cabecalhos, corpo) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...SEGURANCA, ...cabecalhos, 'Content-Length': Buffer.byteLength(corpo) });
  res.end(corpo);
}
function json(res, status, dados, extra) {
  const texto = JSON.stringify(dados);
  enviar(res, status, { 'Content-Type': 'application/json; charset=utf-8', ...extra }, texto === undefined ? 'null' : texto);
}
// Nome que vai no Content-Disposition: sem controle, sem separador de pasta, sem inversão de sentido de leitura, sem ponto nas pontas.
function nomeDeArquivo(nome) {
  const limpo = String(nome ?? '').toWellFormed().normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
  const letras = [...limpo], ponto = limpo.lastIndexOf('.');
  if (letras.length <= 150) return limpo || 'arquivo';
  const ext = ponto > 0 && limpo.length - ponto <= 10 ? limpo.slice(ponto) : '';       // nome longo: corta o meio e guarda a extensão
  return letras.slice(0, 150 - [...ext].length).join('').trim() + ext;
}
function tipoDeAnexo(tipo, nome) {
  const pedido = typeof tipo === 'string' ? tipo.split(';')[0].trim().toLowerCase() : '';
  const porTipo = pedido && Object.values(TIPOS_ANEXO).find((t) => t.split(';')[0] === pedido);
  return porTipo || TIPOS_ANEXO[(/\.([a-z0-9]+)$/i.exec(nome) || ['', ''])[1].toLowerCase()] || 'application/octet-stream';
}
// Anexo: bytes (Buffer ou Uint8Array) ou partes (lista deles, mandados um atrás do outro sem juntar — D.zipPartes).
const ehBytes = (b) => b instanceof Uint8Array;
const ehAnexo = (r) => r !== null && typeof r === 'object' && r.arquivo !== null && typeof r.arquivo === 'object'
  && (ehBytes(r.arquivo.bytes) || (Array.isArray(r.arquivo.partes) && r.arquivo.partes.every(ehBytes)));
const comoBuffer = (b) => (Buffer.isBuffer(b) ? b : Buffer.from(b.buffer, b.byteOffset, b.byteLength));
function anexo(res, a) {
  const nome = nomeDeArquivo(a.nome);
  const ascii = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const utf8 = encodeURIComponent(nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const cab = { 'Content-Type': tipoDeAnexo(a.tipo, nome), 'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}` };
  if (ehBytes(a.bytes)) return enviar(res, 200, cab, comoBuffer(a.bytes));
  if (res.headersSent || res.destroyed) return undefined;
  const partes = a.partes.map(comoBuffer);
  res.writeHead(200, { ...SEGURANCA, ...cab, 'Content-Length': partes.reduce((n, b) => n + b.length, 0) });
  for (const b of partes) if (b.length) res.write(b);
  return res.end();
}

// ---------- corpo do POST ----------
// Acima do limite o resto é lido e descartado, para a resposta ser um 413 limpo; só um exagero (4x) derruba a conexão.
function lerCorpo(req, limite) {
  return new Promise((ok, falha) => {
    const exagero = () => Object.assign(new Erro(413, T.grande), { cortar: true });
    const interrompido = () => falha(new Erro(400, 'O envio foi interrompido.'));
    if (req.destroyed) return interrompido();    // quem enviava desistiu antes de a leitura começar: nenhum evento viria mais
    if (Number(req.headers['content-length']) > limite * 4) return falha(exagero());
    let total = 0, partes = [];
    req.on('data', (parte) => {
      total += parte.length;
      if (total > limite * 4) { partes = []; req.pause(); falha(exagero()); } else if (total > limite) partes = []; else partes.push(parte);
    });
    req.on('end', () => (total > limite ? falha(new Erro(413, T.grande)) : ok(Buffer.concat(partes))));
    req.on('error', interrompido);
    req.on('close', interrompido);
  });
}
function objetoDoCorpo(bytes) {
  if (!bytes.length) return {};
  let v;
  try {
    // "__proto__" vindo de fora não entra: um Object.assign com o corpo trocaria o protótipo do objeto de destino.
    v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), (chave, x) => (chave === '__proto__' ? undefined : x));
  } catch {
    throw new Erro(400, 'JSON inválido.');
  }
  if (!objetoSimples(v)) throw new Erro(400, 'O envio tem de ser um objeto JSON.');
  return v;
}

// ---------- o app ----------
// opcoes: { banco, bitrix, demo, relogio, dev, modulosExtras } (seção 2 do contrato) e, só para os testes,
// pastas: { publico, modulos, demo }, temporizador: { setInterval, clearInterval }, esperaMs (quanto /api/eu espera o Bitrix24),
// prazoMs: { json, arquivo } (prazo do GET) e rotinas: false (as rotinas ficam registradas, mas só rodam quando pedidas por rodarRotina).
function criarApp(opcoes = {}) {
  if (opcoes.demo !== undefined && opcoes.demo !== false && !(objetoSimples(opcoes.demo) && typeof opcoes.demo.criar === 'function')) {
    throw new Error('criarApp: demo é false ou { criar }.');
  }
  if (opcoes.rotinas !== undefined && typeof opcoes.rotinas !== 'boolean') throw new Error('criarApp: rotinas é true ou false.');
  const rotinasSozinhas = opcoes.rotinas !== false;
  const relogio = opcoes.relogio || (() => new Date());
  const DEV = opcoes.dev === undefined ? process.env.DX_DEV === '1' : opcoes.dev === true;
  const relogioDeParede = opcoes.temporizador || { setInterval, clearInterval };
  const ESPERA = Number.isFinite(opcoes.esperaMs) ? opcoes.esperaMs : 3500;
  const prazoDe = (k) => { const v = opcoes.prazoMs && opcoes.prazoMs[k]; return Number.isFinite(v) && v > 0 ? v : PRAZO_GET[k]; };
  const PRAZO = { json: prazoDe('json'), arquivo: prazoDe('arquivo') };
  const pastas = opcoes.pastas || {};
  const PUBLICO = pastas.publico || path.join(__dirname, 'public');
  const MODULOS = pastas.modulos || path.join(__dirname, 'modulos');
  const ARQUIVO_DEMO = pastas.demo || path.join(__dirname, 'demo.js');
  const demoLigado = opcoes.demo !== false;
  const agoraISO = () => relogio().toISOString();
  const bancoDeFora = opcoes.banco !== null && typeof opcoes.banco === 'object';
  const db = bancoDeFora ? opcoes.banco : Banco.abrir(opcoes.banco || path.join(process.env.DX_DATA_DIR || '/opt/data/dexsata', 'crm.db'));

  const rotas = new Map(), selos = [], rotinas = [], modulos = new Set(), bastidores = new WeakMap();
  let bx, servidor, guardado = null, registrando = true, fechado = false, encerramento = null, acordou = false;
  let exemplo = null, fabricando = null;

  // ---------- registro (só na partida; erro aqui derruba a partida: melhor não subir do que subir com rota sem regra) ----------
  const recusa = (texto) => new Error(`Registro de rotas: ${texto}`);

  function regraDe(regra, onde, acaoPadrao, comCorpo) {
    if (!objetoSimples(regra)) throw recusa(`${onde} — falta a regra de acesso (2º argumento).`);
    const formas = ['modulo', 'perfis', 'livre', 'gestao'].filter((k) => Object.hasOwn(regra, k));
    if (formas.length !== 1) throw recusa(`${onde} — a regra de acesso tem de ter exatamente uma forma: modulo, perfis, livre ou gestao.`);
    const forma = formas[0], r = {};
    const aceitas = forma === 'modulo' ? ['modulo', 'acao', 'corpoMax'] : [forma, 'corpoMax'];
    const estranha = Object.keys(regra).find((k) => !aceitas.includes(k));
    if (estranha !== undefined) throw recusa(`${onde} — ${mostra(estranha)} não cabe numa regra de acesso com "${forma}".`);
    if (forma === 'modulo') {
      r.modulo = regra.modulo;
      r.acao = regra.acao === undefined ? acaoPadrao : regra.acao;
      if (typeof r.modulo !== 'string' || !Object.hasOwn(R.MODULOS, r.modulo)) throw recusa(`${onde} — módulo de permissão desconhecido: ${mostra(r.modulo)} (existem: ${Object.keys(R.MODULOS).join(', ')}).`);
      if (!ACOES.includes(r.acao)) throw recusa(`${onde} — ação desconhecida: ${mostra(r.acao)} (existem: ${ACOES.join(', ')}).`);
    } else if (forma === 'perfis') {
      if (!Array.isArray(regra.perfis) || !regra.perfis.length) throw recusa(`${onde} — perfis tem de ser uma lista com pelo menos um perfil.`);
      const ruim = regra.perfis.findIndex((p) => !R.INTERNOS.includes(p));
      if (ruim >= 0) throw recusa(`${onde} — perfil desconhecido: ${mostra(regra.perfis[ruim])} (existem: ${R.INTERNOS.join(', ')}).`);
      r.perfis = Object.freeze([...new Set(regra.perfis)]);
    } else {
      if (regra[forma] !== true) throw recusa(`${onde} — "${forma}" tem de ser true.`);
      r[forma] = true;
    }
    let corpoMax = CORPO_PADRAO;
    if (regra.corpoMax !== undefined) {
      if (!comCorpo) throw recusa(`${onde} — corpoMax só vale em rota POST.`);
      if (!Number.isInteger(regra.corpoMax) || regra.corpoMax < 1 || regra.corpoMax > CORPO_TETO) throw recusa(`${onde} — corpoMax tem de ser um inteiro de 1 a ${CORPO_TETO} bytes.`);
      corpoMax = regra.corpoMax;
    }
    return { regra: Object.freeze(r), corpoMax };
  }

  // O que cada módulo recebe para se registrar. De propósito não leva banco nem Bitrix24: esses só chegam pelo ctx,
  // que é onde o modo de exemplo troca um e outro.
  function registrador(modulo) {
    const dono = modulo ? `Módulo ${modulo}` : 'Núcleo';
    const naPartida = (onde) => { if (!registrando) throw recusa(`${onde} — o registro só acontece na partida.`); };
    const rota = (metodo) => (caminho, regra, fn) => {
      const onde = `${dono}: ${metodo} ${mostra(caminho)}`;
      naPartida(onde);
      if (typeof caminho !== 'string' || !CAMINHO.test(caminho)) throw recusa(`${onde} — caminho inválido: /api/<módulo>/<nome>, só com letras minúsculas, números, "-" e "_".`);
      if (modulo && !caminho.startsWith(`/api/${modulo}/`)) throw recusa(`${onde} — este módulo só registra caminhos que começam com /api/${modulo}/.`);
      if (rotas.has(`${metodo} ${caminho}`)) throw recusa(`${onde} — caminho repetido.`);
      // A regra é conferida antes da função: quem esquece a regra passa a função no lugar dela, e é isso que a mensagem tem de dizer.
      const conferida = regraDe(regra, onde, metodo === 'GET' ? 'ver' : 'editar', metodo === 'POST');
      if (typeof fn !== 'function') throw recusa(`${onde} — falta a função que atende a rota (3º argumento).`);
      rotas.set(`${metodo} ${caminho}`, { metodo, caminho, modulo: modulo || '', fn, ...conferida });
    };
    return Object.freeze({
      get: rota('GET'),
      post: rota('POST'),
      selo(nome, regra, fn) {
        const onde = `${dono}: selo ${mostra(nome)}`;
        naPartida(onde);
        if (typeof nome !== 'string' || !NOME_MODULO.test(nome)) throw recusa(`${onde} — nome inválido (só letras minúsculas, números, "-" e "_").`);
        if (selos.some((s) => s.nome === nome)) throw recusa(`${onde} — selo repetido.`);
        const conferida = regraDe(regra, onde, 'ver', false).regra;
        if (typeof fn !== 'function') throw recusa(`${onde} — falta a função que conta o selo (3º argumento).`);
        selos.push({ nome, fn, regra: conferida });
      },
      rotina(nome, config, fn) {
        const onde = `${dono}: rotina ${mostra(nome)}`;
        naPartida(onde);
        if (typeof nome !== 'string' || !NOME_ROTINA.test(nome)) throw recusa(`${onde} — nome inválido (use modulo.nome, em minúsculas).`);
        if (rotinas.some((r) => r.nome === nome)) throw recusa(`${onde} — rotina repetida.`);
        if (!objetoSimples(config) || Object.keys(config).some((k) => k !== 'cadaMin') || typeof config.cadaMin !== 'number' || !(config.cadaMin >= 1 && config.cadaMin <= 10080)) {
          throw recusa(`${onde} — informe { cadaMin }, de 1 a 10080 minutos.`);
        }
        if (typeof fn !== 'function') throw recusa(`${onde} — falta a função da rotina (3º argumento).`);
        rotinas.push({ nome, cadaMin: config.cadaMin, fn, emCurso: null, temporizador: null });
      },
    });
  }

  function instalar(nome, montar, origem) {
    if (typeof nome !== 'string' || !NOME_MODULO.test(nome)) throw recusa(`${origem} — nome de módulo inválido (só letras minúsculas, números, "-" e "_").`);
    if (RESERVADOS.includes(nome)) throw recusa(`${origem} — o nome "${nome}" é do núcleo (/api/${nome}).`);
    if (modulos.has(nome)) throw recusa(`${origem} — já existe um módulo "${nome}".`);
    if (typeof montar !== 'function') throw recusa(`${origem} — o módulo tem de exportar uma função (app) => { … }.`);
    modulos.add(nome);
    let retorno;
    try {
      retorno = montar(registrador(nome));
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Registro de rotas: ')) throw e;
      throw new Error(`Registro de rotas: ${origem} falhou ao se registrar — ${(e && e.message) || e}`, { cause: e });
    }
    if (retorno && typeof retorno.then === 'function') {
      retorno.then(null, () => {});              // a recusa abaixo já é o erro
      throw recusa(`${origem} — o registro tem de ser síncrono (a função exportada não pode ser async).`);
    }
  }

  function carregarModulos() {
    let itens = [];
    try { itens = fs.readdirSync(MODULOS, { withFileTypes: true }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const nome of itens.filter((d) => d.name.endsWith('.js') && !d.isDirectory()).map((d) => d.name.slice(0, -3)).sort()) {
      const origem = `modulos/${nome.slice(0, 60)}.js`;
      if (!NOME_MODULO.test(nome)) throw recusa(`${origem} — nome de módulo inválido (só letras minúsculas, números, "-" e "_").`);
      let montar;
      try { montar = require(path.join(MODULOS, `${nome}.js`)); } catch (e) { throw new Error(`Registro de rotas: ${origem} não carregou — ${e.message}`, { cause: e }); }
      instalar(nome, montar, origem);
    }
    const extras = opcoes.modulosExtras || {};
    if (!objetoSimples(extras)) throw recusa('modulosExtras tem de ser um objeto { nome: (app) => { … } }.');
    for (const [nome, montar] of Object.entries(extras)) instalar(nome, montar, `modulosExtras.${nome.slice(0, 40)}`);
  }

  // ---------- identidade ----------
  // Os cabeçalhos x-vibe-* são postos pelo Gateway do Vibe (quem chega de fora não consegue forjar).
  function identificar(req) {
    const h = req.headers;
    let id = String(h['x-vibe-user-id'] || ''), nome = '', admin = String(h['x-vibe-user-role'] || '') === 'ADMIN';
    try { nome = decodeURIComponent(String(h['x-vibe-user-name-encoded'] || '')); } catch { nome = ''; }
    // Identidade fixa de desenvolvimento: só quando o pedido não passou pelo Gateway (nenhum cabeçalho x-vibe-*).
    if (DEV && !Object.keys(h).some((k) => k.startsWith('x-vibe-'))) { id = '1'; nome = 'Desenvolvimento'; admin = true; }
    if (!id) throw new Erro(401, T.semIdentidade);
    if (!ID_USUARIO.test(id)) throw new Erro(403, T.visitante);        // net_…, share:…, vibe:… = visitante sem usuário no Bitrix24
    const c = db.get('SELECT nome, perfil, ativo, perfil_acesso, ajustes FROM colaboradores WHERE bitrix_id = ?', id);
    if (c && !c.ativo) throw new Erro(403, T.bloqueado);
    // Linha que diz que a pessoa é de fora do escritório (perfil de parceira): não entra, nem com o papel de administrador do Bitrix24.
    if (c && Object.hasOwn(R.PERFIS, c.perfil) && !R.INTERNOS.includes(c.perfil)) throw new Erro(403, T.semPerfil);
    let perfil = c && R.INTERNOS.includes(c.perfil) ? c.perfil : '';
    // Administrador do Bitrix24 sem perfil no CRM (sem linha, ou com um perfil que o CRM não conhece) entra como diretoria.
    // Vale sempre, não só enquanto a diretoria não cadastra os perfis (ARQUITETURA.md, seção 2).
    if (!perfil && admin) perfil = 'diretor';
    if (!perfil) throw new Erro(403, T.semPerfil);
    return Object.freeze({ id, nome: umaLinha(nome, 120) || umaLinha(c && c.nome, 120) || `Usuário ${id}`, admin, perfil, acesso: c && c.perfil === perfil ? Acessos.daPessoa(db, c) : Acessos.resolver(Acessos.perfil(db, perfil)) });
  }
  const ehGestao = (real) => real.perfil === 'diretor' || real.admin;

  // Ver como outro perfil, modo de exemplo e persona: só para quem é diretor de verdade. Para os demais os cabeçalhos
  // não existem (não é erro e nada muda). Valor que não vale (perfil ou persona desconhecidos) também é ignorado.
  // u.acesso (o acesso em vigor) é coisa do núcleo: não aparece quando o ctx.u é listado ou copiado.
  const comAcesso = (u, acesso) => Object.freeze(Object.defineProperty(u, 'acesso', { value: acesso }));
  async function sessaoDe(req, real) {
    const h = req.headers, diretor = real.perfil === 'diretor';
    const u = { id: real.id, nome: real.nome, admin: real.admin, perfil: real.perfil, perfilReal: real.perfil, demo: false, como: false, persona: '' };
    let inst = null, acesso = real.acesso;
    if (diretor && h['x-dx-demo'] === '1') {
      inst = await pegarExemplo();
      u.demo = true;
      const p = inst.personas.get(String(h['x-dx-persona'] || ''));
      if (p) { Object.assign(u, { id: p.id, nome: p.nome, admin: false, perfil: p.perfil, persona: p.id }); acesso = Acessos.resolver(Acessos.perfil(inst.db, p.perfil)); }
    }
    const como = String(h['x-dx-como'] || '');
    if (diretor && !u.persona && como !== real.perfil) {
      const p = como ? Acessos.perfil(inst ? inst.db : db, como) : null;                // um dos perfis do escritório ou um criado pela diretoria
      if (p) { Object.assign(u, { perfil: p.base, como: true }); acesso = Acessos.resolver(p); }
    }
    return { u: comAcesso(u, acesso), inst };
  }

  // gestao olha sempre quem a pessoa é de verdade (quem está "vendo como advogado" tem de conseguir sair desse modo);
  // as outras formas obedecem o perfil em uso.
  // Quem a pessoa é na tela de uma rota (dominio/acessos.js): a tela personalizada troca o perfil que vale ali; tela fechada
  // devolve null. Fora das telas personalizadas é a própria pessoa, sem cópia.
  function naTela(u, tela) {
    const t = tela && u.acesso && u.acesso.telas[tela];
    if (!t) return u;
    return t.como ? comAcesso({ ...u, perfil: t.como, soVer: t.soVer }, u.acesso) : null;
  }
  function permite(regra, u, real) {
    if (regra.gestao) return ehGestao(real);
    if (regra.livre) return !!u.perfil;
    if (regra.perfis) return regra.perfis.includes(u.perfil);
    return R.pode(u.perfil, regra.modulo, regra.acao);
  }

  // sinal: o AbortSignal do GET (vigiar), que dispara quando quem pediu foi embora (motivo: Erro 499) ou o prazo passou (Erro 503);
  // null no POST e nas rotinas, que não desistem.
  function criarCtx({ u, real, bx: cliente, db: banco, q, corpo, ip, sinal = null }) {
    const visao = u.persona ? { persona: u.persona, nome: u.nome, perfil: u.perfil } : u.como ? { perfil: u.acesso ? u.acesso.id : u.perfil } : null;
    const conhecido = (m) => { if (typeof m !== 'string' || !Object.hasOwn(R.MODULOS, m)) throw new Error(`ctx: módulo de permissão desconhecido (${mostra(m)}).`); };
    const nivel = (m) => { conhecido(m); return R.nivel(u.perfil, m); };
    return {
      u, q, corpo, ip, bx: cliente, db: banco, sinal,
      nivel,
      proprios: (m) => nivel(m) === 'proprios',
      exige(m, acao = 'ver') {
        conhecido(m);
        if (!ACOES.includes(acao)) throw new Error(`ctx.exige: ação desconhecida (${mostra(acao)}).`);
        if (!R.pode(u.perfil, m, acao)) throw new Erro(403, T.semAcesso);
      },
      // Quem fica na auditoria é a pessoa real da sessão; se ela estava vendo como outro perfil ou persona, isso vai no detalhe.
      auditar(acao, alvo, detalhe) {
        if (typeof acao !== 'string' || !acao.trim()) throw new Error('ctx.auditar: informe a ação.');
        let d = detalhe === undefined ? null : detalhe;
        if (visao) d = objetoSimples(d) ? { ...d, vendoComo: visao } : d === null ? { vendoComo: visao } : { valor: d, vendoComo: visao };
        let texto = d === null ? null : JSON.stringify(d);
        if (texto && texto.length > 20000) texto = JSON.stringify({ cortado: true, inicio: texto.slice(0, 4000) });
        return banco.ins('auditoria', { quando: agoraISO(), quem_id: real.id, quem_nome: real.nome, acao: acao.trim().slice(0, 120), alvo: alvo === undefined || alvo === null ? null : String(alvo).slice(0, 200), detalhe: texto === undefined ? null : texto });
      },
      agora: agoraISO,
      hoje: () => R.hojeBR(relogio()),
    };
  }

  // ---------- modo de exemplo ----------
  // A fábrica devolve um Bitrix24 de mentira e um banco em memória. Roda uma vez por dia de Brasília (as datas do exemplo
  // são relativas a hoje); pedidos simultâneos esperam a mesma criação; falha não fica guardada.
  function fabrica() {
    if (!demoLigado) throw new Erro(503, T.semExemplo);
    if (opcoes.demo) return opcoes.demo.criar;
    let modulo;
    // crm/demo.js só é carregado quando alguém liga o modo de exemplo: o CRM sobe e trabalha sem ele.
    try { modulo = require(ARQUIVO_DEMO); } catch (e) { registrar(agoraISO(), 'dados de exemplo: demo.js não carregou —', e.code === 'MODULE_NOT_FOUND' ? e.message.split('\n')[0] : e); throw new Erro(503, T.semExemplo); }
    if (!modulo || typeof modulo.criar !== 'function') { registrar(agoraISO(), 'dados de exemplo: demo.js não exporta criar().'); throw new Erro(503, T.semExemplo); }
    return modulo.criar;
  }
  function personasDe(m) {
    if (!m || typeof m !== 'object' || !m.bx || !m.db || typeof m.db.ins !== 'function' || !Array.isArray(m.personas)) throw new Error('a fábrica não devolveu { bx, db, personas }.');
    const mapa = new Map();
    for (const p of m.personas) {
      const id = p && (typeof p.id === 'string' || typeof p.id === 'number') ? String(p.id) : '';
      if (!ID_USUARIO.test(id) || !R.INTERNOS.includes(p.perfil) || typeof p.nome !== 'string' || !p.nome.trim()) throw new Error(`persona inválida nos dados de exemplo (${id || 'sem id'}).`);
      mapa.set(id, Object.freeze({ id, nome: p.nome.trim(), perfil: p.perfil }));
    }
    return mapa;
  }
  function fecharExemplo(inst) {
    if (inst.fechada) return;
    inst.fechada = true;
    try { if (typeof inst.db.fechar === 'function') inst.db.fechar(); } catch (e) { registrar(agoraISO(), 'dados de exemplo: o banco não fechou —', e); }
  }
  // A instância trocada (virada do dia, restaurar) só fecha quando o último pedido que a usava termina.
  function aposentar(inst) { if (inst) { inst.aposentada = true; if (!inst.usos) fecharExemplo(inst); } }
  function soltar(inst) { if (inst) { inst.usos--; if (inst.aposentada && !inst.usos) fecharExemplo(inst); } }
  function fabricar(dia) {
    if (fabricando && fabricando.dia === dia) return fabricando.promessa;
    const promessa = (async () => {
      const criar = fabrica();
      let nova;
      try {
        const m = await criar({ relogio });
        nova = { dia, bx: m && m.bx, db: m && m.db, personas: personasDe(m), usos: 0, aposentada: false, fechada: false };
      } catch (e) {
        registrar(agoraISO(), 'dados de exemplo: a criação falhou —', e);
        throw new Erro(503, T.semExemplo);
      }
      if (fechado) { fecharExemplo(nova); throw new Erro(503, T.semExemplo); }
      aposentar(exemplo);
      exemplo = nova;
      return nova;
    })();
    const meu = { dia, promessa };
    const livre = () => { if (fabricando === meu) fabricando = null; };
    fabricando = meu;
    promessa.then(livre, livre);
    return promessa;
  }
  async function pegarExemplo() {
    for (;;) {
      if (fechado) throw new Erro(503, T.semExemplo);
      const dia = R.hojeBR(relogio());
      const inst = exemplo && exemplo.dia === dia ? exemplo : await fabricar(dia);
      // Entre ficar pronta e chegar aqui ela pode ter sido trocada por outra: nesse caso, pega a atual.
      if (!inst.aposentada) { inst.usos++; return inst; }
    }
  }

  // ---------- Bitrix24 visto por /api/eu ----------
  // Consulta que nunca falha nem segura a resposta: uma por vez, resultado guardado, e quem espera desiste em ESPERA ms
  // (a consulta continua por baixo e o resultado serve aos próximos).
  function sonda(nome, consultar, validadeMs) {
    let valor = false, ate = 0, emCurso = null, desde = 0, falhando = false;
    return () => {
      if (relogio().getTime() < ate) return Promise.resolve(valor);
      if (!emCurso) {
        desde = Date.now();
        // Fora do pedido que a disparou: quem desiste de /api/eu não cancela a consulta que serve aos próximos.
        emCurso = noPedido(null, consultar).then(
          (v) => { valor = v === true; ate = relogio().getTime() + validadeMs; falhando = false; },
          (e) => {
            valor = false; ate = relogio().getTime() + 30000;
            if (!falhando) registrar(agoraISO(), `${nome}:`, (e && (e.detalhe || e.message)) || e);     // uma linha por queda, não por pedido
            falhando = true;
          },
        ).then(() => { emCurso = null; return valor; });
      }
      const resta = ESPERA - (Date.now() - desde);
      if (resta <= 0) return Promise.resolve(false);
      const andamento = emCurso;
      return new Promise((ok) => {
        const prazo = setTimeout(() => ok(false), resta);
        andamento.then((v) => { clearTimeout(prazo); ok(v); });
      });
    };
  }
  const sondaBitrix = sonda('Bitrix24 sem resposta', async () => {
    if (!bx || typeof bx.dic !== 'function') return false;
    // Dentro de bx.juntos as 9 listas do dicionário (etapas dos 7 funis e as listas dos campos) saem num batch só.
    if (typeof bx.juntos === 'function') await bx.juntos(() => bx.dic()); else await bx.dic();
    return true;
  }, 60000);
  // Só pergunta se existe algum: um negócio de cada funil, só com o ID (o cliente junta CATEGORY_ID e STAGE_ID), em vez de
  // uma página de negócios completos. Os dois funis ao mesmo tempo, num batch só (bx.juntos), e não um depois do outro.
  const sondaVazio = sonda('Bitrix24 sem resposta (contagem de casos)', async () => {
    if (!bx || typeof bx.negocios !== 'function') return false;
    const ler = () => Promise.all(['Indicações', 'Trabalhista'].map((funil) => bx.negocios(funil, {}, { max: 1, quieto: true, select: ['ID'] })));
    const listas = typeof bx.juntos === 'function' ? await bx.juntos(ler) : await ler();
    return !listas.some((l) => l.length);
  }, 300000);

  // ---------- rotas do próprio núcleo ----------
  // As telas personalizadas, para a casca: { rota: { perfil, niveis, soVer } }, ou { rota: null } na tela fechada. No resto vale o perfil.
  const telasDe = (u) => Object.fromEntries(Object.entries(u.acesso.telas).map(([tela, t]) => [tela, t.como ? {
    perfil: t.como, soVer: t.soVer, niveis: Object.fromEntries(Object.keys(R.MODULOS).map((m) => [m, R.nivel(t.como, m) && (t.soVer ? 'ver' : R.nivel(t.como, m))])),
  } : null]));
  function inicioDe(u) {
    const inicial = INICIO[u.perfil];
    if (Acessos.abre(u.acesso, inicial.slice(1))) return inicial;
    const outra = Acessos.TELAS.find((t) => Acessos.abre(u.acesso, t.id));
    return outra ? `#${outra.id}` : '#ajuda';
  }
  function rotasDoNucleo() {
    const app = registrador('');
    app.get('/api/eu', { livre: true }, async (ctx) => {
      const { real, inst } = bastidores.get(ctx), u = ctx.u;
      const [bitrix, vazio] = u.demo ? [true, false] : await Promise.all([sondaBitrix(), sondaVazio()]);
      return {
        versao: VERSAO, id: u.id, nome: u.nome, admin: u.admin, perfil: u.perfil, perfilNome: u.acesso.nome, perfilReal: u.perfilReal, perfilAcesso: u.acesso.id,
        telas: telasDe(u),
        niveis: Object.fromEntries(Object.keys(R.MODULOS).map((m) => [m, R.nivel(u.perfil, m)])),
        gestao: ehGestao(real), podeDemo: real.perfil === 'diretor' && demoLigado,
        demo: u.demo, como: u.como, persona: u.persona,
        personas: inst ? [...inst.personas.values()].map((p) => ({ id: p.id, nome: p.nome, perfil: p.perfil, perfilNome: R.PERFIS[p.perfil] })) : [],
        perfis: Acessos.perfis(ctx.db).map((p) => ({ id: p.id, nome: p.nome })),
        inicio: inicioDe(u), vazio,
        conexoes: { bitrix, whatsapp: false, asaas: false, diarios: false, agenda: false, ia: false },
      };
    });
    app.get('/api/selos', { livre: true }, async (ctx) => {
      const { real, sinal } = bastidores.get(ctx);
      const contagens = () => Promise.all(selos.map(async (s) => {
        const u = naTela(ctx.u, s.nome);
        if (!u || !permite(s.regra, u, real)) return [s.nome, 0];
        try {
          const n = await s.fn(u === ctx.u ? ctx : criarCtx({ u, real, bx: ctx.bx, db: ctx.db, q: ctx.q, corpo: ctx.corpo, ip: ctx.ip, sinal: ctx.sinal }));
          s.fora = false;
          return [s.nome, typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.trunc(n) : 0];
        } catch (e) {
          // O prazo deste pedido passou ou quem pediu foi embora (o motivo do próprio sinal): não é queda do Bitrix24. O 503 já
          // tem a linha dele no registro e quem foi embora não tem nenhuma.
          if (sinal && sinal.aborted && e === sinal.reason) return [s.nome, 0];
          // Recusa de acesso lá dentro (4xx) é resposta esperada. Bitrix24 fora ou não conectado (502/503) vira uma linha por
          // queda, não por consulta (os selos são pedidos de tempos em tempos por toda tela aberta). O resto é defeito: sempre.
          const st = e && e.status;
          if (st === 502 || st === 503) {
            if (!s.fora) registrar(agoraISO(), `selo ${s.nome}: Bitrix24 sem resposta —`, String((e && (e.detalhe || e.message)) || e));
            s.fora = true;
          } else if (!(st >= 400 && st < 500)) registrar(agoraISO(), `selo ${s.nome}:`, (e && e.detalhe) || e);
          return [s.nome, 0];
        }
      }));
      // as contagens de todos os módulos numa ida só ao Bitrix24
      return Object.fromEntries(await (ctx.bx && typeof ctx.bx.juntos === 'function' ? ctx.bx.juntos(contagens) : contagens()));
    });
    app.post('/api/demo/restaurar', { gestao: true }, async (ctx) => {
      if (!ctx.u.demo) throw new Erro(409, 'Os dados de exemplo só são refeitos dentro do modo de exemplo.');
      await fabricar(R.hojeBR(relogio()));
      return { ok: true };
    });
  }

  // ---------- rotinas ----------
  const ctxSistema = () => criarCtx({ u: SISTEMA, real: SISTEMA, bx, db, q: new URLSearchParams(), corpo: {}, ip: '' });
  // Uma execução por vez de cada rotina: quem pede enquanto ela roda recebe a mesma promessa.
  function rodar(r) {
    // Como um pedido à parte (raia própria na fila do Bitrix24, sem desistência): a rotina não passa na frente de quem está usando.
    if (!r.emCurso) r.emCurso = noPedido(null, () => r.fn(ctxSistema())).finally(() => { r.emCurso = null; });
    return r.emCurso;
  }
  // O que a rotina não conseguiu fazer item a item (falhas: [{ casoId…, erro }]) vai para o registro: uma linha por motivo.
  const anotarFalhas = (r, feito) => {
    const falhas = feito && Array.isArray(feito.falhas) ? feito.falhas : [], porErro = new Map();
    for (const f of falhas) { const erro = String((f && f.erro) || 'falha sem descrição').slice(0, 200); porErro.set(erro, (porErro.get(erro) || 0) + 1); }
    for (const [erro, n] of porErro) registrar(agoraISO(), `rotina ${r.nome}: ${n} ${n === 1 ? 'item não foi feito' : 'itens não foram feitos'} —`, erro);
  };
  const disparar = (r) => rodar(r).then((feito) => anotarFalhas(r, feito), (e) => registrar(agoraISO(), `rotina ${r.nome}:`, e));
  function armarRotinas() {
    if (!rotinasSozinhas) return;
    for (const r of rotinas) {
      r.temporizador = relogioDeParede.setInterval(() => { if (!fechado && !r.emCurso) disparar(r); }, r.cadaMin * 60000);
      if (r.temporizador && typeof r.temporizador.unref === 'function') r.temporizador.unref();
    }
  }
  // Primeira rodada: logo depois do primeiro pedido identificado, quando a resposta dele já saiu, uma rotina de cada vez.
  function acordar(res) {
    if (acordou || !rotinasSozinhas || !rotinas.length) return;
    acordou = true;
    res.once('close', async () => { for (const r of rotinas) { if (fechado) return; await disparar(r); } });
  }

  // ---------- estáticos ----------
  // O que pode ser servido sai da lista do disco; texto do pedido nunca vira caminho de arquivo.
  // Cada arquivo leva a versão do conteúdo (os 12 primeiros dígitos do sha256): a casca (index.html) chama base.js, base.css,
  // icone.svg e as telas por "/x.js?v=<versão>", e esse endereço é guardado pelo navegador por um ano (immutable) — mudou o
  // arquivo, muda o endereço. Sem a versão (ou com outra) vale no-cache: o navegador confere a cada vez (ETag → 304).
  // A casca é no-store, sempre. gzip e brotli são calculados aqui, na partida, e escolhidos pelo Accept-Encoding.
  const versaoDe = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  // Em desenvolvimento a pasta é relida a cada pedido; a compressão (brotli 11 de ~600 KB leva mais de 1 s e trava o laço) só
  // é refeita para o arquivo que mudou: a forma comprimida fica guardada pela versão do conteúdo.
  const jaComprimidos = new Map();
  function comprimido(tipo, bytes) {
    const versao = versaoDe(bytes), chave = `${tipo}|${versao}`;
    const pronto = jaComprimidos.get(chave);
    if (pronto) return pronto;
    const e = { tipo, bytes, versao };
    const gz = zlib.gzipSync(bytes, { level: 9 });
    const br = zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
    if (gz.length < bytes.length) e.gzip = gz;
    if (br.length < bytes.length) e.br = br;
    if (jaComprimidos.size > 200) jaComprimidos.clear();
    jaComprimidos.set(chave, e);
    return e;
  }
  function lerPublico() {
    const mapa = new Map(), telas = [];
    const listar = (pasta) => { try { return fs.readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return []; throw e; } };
    const raiz = listar(PUBLICO);
    for (const [nome, tipo] of Object.entries(ESTATICOS)) if (raiz.includes(nome)) mapa.set(`/${nome}`, comprimido(tipo, fs.readFileSync(path.join(PUBLICO, nome))));
    for (const arquivo of listar(path.join(PUBLICO, 'telas'))) {
      const m = /^([a-z0-9_-]+)\.js$/.exec(arquivo);
      if (m) telas.push(m[1]);
    }
    telas.sort();
    const rotasDe = {};                          // arquivo → rotas que ele registra com DX.tela('rota', …)
    for (const nome of telas) {
      const bytes = fs.readFileSync(path.join(PUBLICO, 'telas', `${nome}.js`));
      mapa.set(`/telas/${nome}.js`, comprimido(ESTATICOS['base.js'], bytes));
      rotasDe[nome] = [...new Set([...bytes.toString('utf8').matchAll(/\bDX\.tela\(\s*['"]([a-z][a-z0-9-]*)['"]/g)].map((m) => m[1]))];
    }
    if (raiz.includes('index.html')) {
      const comVersao = (caminho) => `${caminho}?v=${mapa.get(caminho).versao}`;
      let pagina = fs.readFileSync(path.join(PUBLICO, 'index.html'), 'utf8');
      // Telas sob demanda: o <script> do base.js leva a lista "rota:arquivo" (data-telas) e a casca baixa só o arquivo da tela
      // aberta (os outros, quando a pessoa vai a eles). Arquivo sem DX.tela('rota') reconhecível, ou casca sem o base.js, vai
      // por <script> no lugar de <!--TELAS-->, como antes.
      const sobDemanda = mapa.has('/base.js') && pagina.includes('"/base.js"');
      const lista = sobDemanda ? telas.flatMap((n) => rotasDe[n].map((r) => `${r}:${comVersao(`/telas/${n}.js`)}`)) : [];
      const marcas = telas.filter((n) => !sobDemanda || !rotasDe[n].length).map((n) => `<script src="${comVersao(`/telas/${n}.js`)}"></script>`).join('\n');
      pagina = pagina.replace('<!--TELAS-->', () => marcas);
      // as referências da casca aos estáticos da raiz ganham a versão (só o atributo exato: "/base.js", "/base.css", "/icone.svg")
      for (const nome of Object.keys(ESTATICOS)) if (mapa.has(`/${nome}`)) pagina = pagina.split(`"/${nome}"`).join(`"${comVersao(`/${nome}`)}"${nome === 'base.js' && lista.length ? ` data-telas="${lista.join(' ')}"` : ''}`);
      const casca = { ...comprimido('text/html; charset=utf-8', Buffer.from(pagina, 'utf8')), casca: true };
      mapa.set('/', casca);
      mapa.set('/index.html', casca);            // a v0.1.0 abria nos dois endereços; quem tem o antigo guardado continua entrando
    }
    return mapa;
  }
  // brotli, gzip ou nada, pelo Accept-Encoding (q=0 recusa a codificação).
  function codificacao(aceita, arquivo) {
    const pedidas = new Map(String(aceita || '').toLowerCase().split(',').map((p) => {
      const [nome, ...params] = p.trim().split(';');
      const q = params.map((x) => /^\s*q=([\d.]+)\s*$/.exec(x)).find(Boolean);
      return [nome.trim(), q ? Number(q[1]) : 1];
    }));
    const quer = (nome) => (pedidas.has(nome) ? pedidas.get(nome) > 0 : pedidas.has('*') && pedidas.get('*') > 0);
    if (arquivo.br && quer('br')) return 'br';
    if (arquivo.gzip && quer('gzip')) return 'gzip';
    return '';
  }
  function estatico(req, res, arquivo, consulta) {
    const versao = new URLSearchParams(consulta).get('v');
    const cache = arquivo.casca ? 'no-store' : versao === arquivo.versao ? 'public, max-age=31536000, immutable' : 'no-cache';
    const etiqueta = `"${arquivo.versao}"`, cab = { 'Content-Type': arquivo.tipo, 'Cache-Control': cache, Vary: 'Accept-Encoding' };
    if (!arquivo.casca) {
      cab.ETag = etiqueta;
      if (String(req.headers['if-none-match'] || '').split(',').map((x) => x.trim().replace(/^W\//, '')).includes(etiqueta)) {
        if (res.headersSent || res.destroyed) return undefined;
        res.writeHead(304, { ...SEGURANCA, ...cab });
        return res.end();
      }
    }
    const cod = codificacao(req.headers['accept-encoding'], arquivo);
    if (cod) cab['Content-Encoding'] = cod;
    return enviar(res, 200, cab, cod ? arquivo[cod] : arquivo.bytes);
  }
  const publico = () => (DEV ? lerPublico() : guardado);

  // ---------- prazo e desistência do GET ----------
  // GET só lê: se quem pediu foi embora (aba fechada, tela trocada, a casca desistiu) ou o prazo passou, o que ele ainda
  // esperava na fila do Bitrix24 sai dela e a chamada no ar é cancelada (crm/bitrix.js, noPedido). Prazo passado responde 503
  // com a mensagem; quem foi embora não recebe nada. POST nunca é cortado: gravação pela metade é pior que gravação lenta.
  function vigiar(req, res) {
    const controle = new AbortController();
    const desistir = (motivo) => { if (!controle.signal.aborted) controle.abort(motivo); };
    const ms = /application\/json/i.test(String(req.headers.accept || '')) ? PRAZO.json : PRAZO.arquivo;
    const relogio = setTimeout(() => desistir(new Erro(503, T.demorou)), ms), ate = Date.now() + ms;
    const foiEmbora = () => { if (!res.writableEnded) desistir(new Erro(499, T.interrompido)); };
    res.once('close', foiEmbora);
    if (res.destroyed || req.socket.destroyed) foiEmbora();       // foi embora antes de a vigia começar: o close já passou
    return {
      sinal: controle.signal, ate,
      // O resultado do trabalho ou, se o sinal disparar antes, a recusa com o motivo (sem esperar o trabalho terminar).
      ate(trabalho) {
        if (controle.signal.aborted) return Promise.reject(controle.signal.reason);
        return new Promise((ok, falha) => {
          const parar = () => falha(controle.signal.reason);
          controle.signal.addEventListener('abort', parar, { once: true });
          const fim = () => controle.signal.removeEventListener('abort', parar);
          trabalho.then((v) => { fim(); ok(v); }, (e) => { fim(); falha(e); });
        });
      },
      fim() { clearTimeout(relogio); res.removeListener('close', foiEmbora); },
    };
  }

  // ---------- pedido ----------
  // Ordem: identidade (401/403) → a rota existe (404) → regra de acesso (403) → corpo → função do módulo.
  async function api(req, res, metodo, caminho, consulta) {
    const real = identificar(req);
    acordar(res);
    const { u: pessoa, inst } = await sessaoDe(req, real), u = naTela(pessoa, Acessos.telaDaRota(caminho));
    let trabalho = null, terminou = false, vigia = null;
    try {
      const rota = rotas.get(`${metodo} ${caminho}`);
      if (!rota) throw new Erro(404, T.naoExiste);
      if (!u) throw new Erro(403, T.semAcesso);
      if (u.soVer && metodo === 'POST') throw new Erro(403, T.soConsulta);
      if (!permite(rota.regra, u, real)) throw new Erro(403, rota.regra.gestao ? T.soGestao : T.semAcesso);
      let corpo = {};
      if (metodo === 'POST') {
        if (req.headers['x-dx'] !== '1') throw new Erro(403, 'Requisição recusada.');
        if (String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') throw new Erro(415, 'Formato não aceito: o envio tem de ser JSON.');
        corpo = objetoDoCorpo(await lerCorpo(req, rota.corpoMax));
      }
      const ip = enderecoDe(req);
      // No modo de exemplo, Bitrix24 e banco são os da fábrica: nada do que o módulo faz chega aos reais.
      vigia = metodo === 'GET' ? vigiar(req, res) : null;
      const ctx = criarCtx({ u, real, bx: inst ? inst.bx : bx, db: inst ? inst.db : db, q: new URLSearchParams(consulta), corpo, ip, sinal: vigia && vigia.sinal });
      bastidores.set(ctx, { real, inst, sinal: ctx.sinal });
      // O prazo do GET vai junto: a chamada ao Bitrix24 não espera além dele e a leitura que esgotou o tempo é repetida enquanto ele dura.
      trabalho = noPedido(vigia && vigia.sinal, () => rota.fn(ctx), vigia ? { ate: vigia.ate } : {});
      trabalho.then(() => { terminou = true; }, () => { terminou = true; });
      const r = await (vigia ? vigia.ate(trabalho) : trabalho);
      // Função que termina sem devolver nada fez o que tinha de fazer: a resposta é um objeto vazio (a casca trata "null" como erro).
      // Todo arquivo que sai do CRM (documento de cliente, planilha, cópia do banco) fica na auditoria: quem, o quê e de qual registro.
      if (ehAnexo(r)) ctx.auditar('arquivo.baixado', caminho.slice(5), { arquivo: nomeDeArquivo(r.arquivo.nome), ...Object.fromEntries([...ctx.q].slice(0, 8).map(([k, v]) => [k.slice(0, 40), v.slice(0, 80)])) });
      if (ehAnexo(r)) anexo(res, r.arquivo); else json(res, 200, r === undefined ? {} : r);
    } finally {
      if (vigia) vigia.fim();
      // O exemplo só é solto quando a função do módulo terminou de vez: depois do prazo ela ainda pode estar usando o banco dele.
      if (!trabalho || terminou) soltar(inst); else trabalho.then(() => soltar(inst), () => soltar(inst));
    }
  }

  function falhar(res, metodo, caminho, e) {
    const status = e && Number.isInteger(e.status) && e.status >= 400 && e.status <= 599 && typeof e.message === 'string' ? e.status : 0;
    // O registro leva método, caminho e o erro; nunca cabeçalho, consulta ou corpo do pedido.
    if (!status) registrar(agoraISO(), metodo, caminho.slice(0, 120), e);
    else if (status >= 500) registrar(agoraISO(), metodo, caminho.slice(0, 120), String(status), e.detalhe || e.message);
    json(res, status || 500, { erro: (status && e.message) || T.generico }, e && e.cortar ? { Connection: 'close' } : undefined);
  }

  const aquecer = () => { if (!opcoes.bitrix && bx && typeof bx.aquecer === 'function') Promise.resolve(bx.aquecer()).catch(() => {}); };   // só adianta: a falha aparece a quem pedir
  async function tratar(req, res) {
    const metodo = req.method, bruto = req.url || '', corte = bruto.indexOf('?');
    // Caminho comparado como chegou: sem decodificar, sem tirar barra, sem resolver "..".
    const caminho = corte < 0 ? bruto : bruto.slice(0, corte);
    try {
      // /saude responde a qualquer método, como na v0.1.0 e no Portal: é por ele que a hospedagem confere se o app está de pé.
      if (caminho === '/saude') return json(res, 200, { ok: true, versao: VERSAO });
      if (metodo !== 'GET' && metodo !== 'POST') return json(res, 405, { erro: 'Método não aceito.' }, { Allow: 'GET, POST' });
      if (caminho.startsWith('/api/')) return await api(req, res, metodo, caminho, corte < 0 ? '' : bruto.slice(corte + 1));
      const arquivo = metodo === 'GET' ? publico().get(caminho) : undefined;
      if (!arquivo) return json(res, 404, { erro: T.naoExiste });
      if (caminho === '/') aquecer();            // enquanto o navegador monta a página, a ligação com o Bitrix24 já fica pronta
      return estatico(req, res, arquivo, corte < 0 ? '' : bruto.slice(corte + 1));
    } catch (e) {
      return falhar(res, metodo, caminho, e);
    }
  }

  // Pedido que o Node recusa antes de chegar aqui (linha malformada, cabeçalho grande demais, tempo esgotado):
  // a resposta sai na mão, com os mesmos cabeçalhos de segurança.
  function recusarNoSoquete(erro, soquete) {
    if (erro.code === 'ECONNRESET' || !soquete.writable) return soquete.destroy();
    const status = erro.code === 'HPE_HEADER_OVERFLOW' ? 431 : erro.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? 408 : 400;
    const corpo = JSON.stringify({ erro: status === 408 ? 'O pedido demorou demais para chegar.' : 'Pedido inválido.' });
    const linhas = [`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}`, ...Object.entries(SEGURANCA).map(([k, v]) => `${k}: ${v}`),
      'Content-Type: application/json; charset=utf-8', `Content-Length: ${Buffer.byteLength(corpo)}`, 'Connection: close', '', corpo];
    return soquete.end(linhas.join('\r\n'));
  }

  // Para os temporizadores, deixa terminar o que está no meio (pedidos e rotinas, com limite) e fecha os bancos.
  function fechar() {
    if (encerramento) return encerramento;
    fechado = true;
    for (const r of rotinas) if (r.temporizador) relogioDeParede.clearInterval(r.temporizador);
    encerramento = (async () => {
      if (servidor.listening) {
        await new Promise((ok) => {
          const pressa = setTimeout(() => servidor.closeAllConnections(), 8000);
          servidor.close(() => { clearTimeout(pressa); ok(); });
          servidor.closeIdleConnections();
        });
      }
      const pendentes = rotinas.map((r) => r.emCurso).filter(Boolean);
      if (pendentes.length) {
        await new Promise((ok) => {
          const limite = setTimeout(ok, 5000);
          Promise.allSettled(pendentes).then(() => { clearTimeout(limite); ok(); });
        });
      }
      if (exemplo) fecharExemplo(exemplo);
      db.fechar();
    })();
    return encerramento;
  }

  try {
    bx = opcoes.bitrix || Bitrix.criar(process.env.DX_BITRIX_WEBHOOK, buscar);
    rotasDoNucleo();
    carregarModulos();
    registrando = false;
    if (!DEV) guardado = lerPublico();
  } catch (e) {
    if (!bancoDeFora) db.fechar();
    throw e;
  }

  servidor = http.createServer((req, res) => {
    tratar(req, res).catch((e) => { registrar(agoraISO(), 'falha ao responder:', e); res.destroy(); });
  });
  servidor.headersTimeout = 20000;               // cabeçalhos têm de chegar em 20 s
  servidor.requestTimeout = 300000;              // e o pedido inteiro em 5 min (arquivo de ~14 MB, em conexão lenta, leva uns 2)
  servidor.on('clientError', recusarNoSoquete);
  servidor.on('checkExpectation', (req, res) => json(res, 417, { erro: 'Pedido inválido.' }));
  armarRotinas();

  const achar = (nome) => { const r = rotinas.find((x) => x.nome === nome); if (!r) throw new Error(`Rotina desconhecida: ${mostra(nome)}.`); return r; };
  return {
    servidor, db, fechar, aquecer,
    // Para os testes: roda uma rotina agora e devolve a promessa dela (erro incluído).
    rodarRotina: (nome) => rodar(achar(nome)),
    rotas: Object.freeze([...rotas.values()].map((r) => Object.freeze({ metodo: r.metodo, caminho: r.caminho, modulo: r.modulo, regra: r.regra, corpoMax: r.corpoMax }))),
    selos: Object.freeze(selos.map((s) => s.nome)),
    rotinas: Object.freeze(rotinas.map((r) => Object.freeze({ nome: r.nome, cadaMin: r.cadaMin }))),
  };
}

// Antes da partida, não no fim do arquivo: os módulos fazem require('../server') para usar o Erro e, quando este arquivo
// é o programa principal, são carregados dentro do bloco abaixo — com a exportação no fim, receberiam um objeto vazio.
module.exports = { criarApp, Erro, VERSAO };

if (require.main === module) {
  const porta = process.env.PORT === undefined || process.env.PORT === '' ? 3000 : Number(process.env.PORT);
  if (!Number.isInteger(porta) || porta < 0 || porta > 65535) {
    console.error('CRM DEXSATA: PORT inválida.');
    process.exit(1);
  }
  // O modo de exemplo é só de desenvolvimento e dos testes (DX_DEMO=1): em produção a chave não aparece e o servidor o recusa.
  const app = criarApp(process.env.DX_DEMO === '1' ? {} : { demo: false });
  // Promessa esquecida num módulo não derruba o servidor de todo mundo: fica no registro.
  process.on('unhandledRejection', (e) => registrar(new Date().toISOString(), 'promessa sem tratamento:', e));
  app.servidor.on('error', (e) => { registrar('CRM DEXSATA: o servidor não subiu —', e.message); process.exit(1); });
  app.servidor.listen(porta, () => {
    console.log(`CRM DEXSATA ${VERSAO} na porta ${app.servidor.address().port}`);
    app.aquecer();
    if (process.env.DX_DEV === '1') console.log('Modo de desenvolvimento (DX_DEV=1): identidade fixa de administrador para pedido que não vem do Gateway.');
  });
  let saindo = false;
  const encerrar = () => {
    if (saindo) return;
    saindo = true;
    app.fechar().then(() => process.exit(0), (e) => { registrar('CRM DEXSATA: falha ao encerrar —', e); process.exit(1); });
  };
  process.on('SIGTERM', encerrar);
  process.on('SIGINT', encerrar);
}
