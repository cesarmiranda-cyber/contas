'use strict';
// Cliente genérico do Bitrix24 por webhook: é o `ctx.bx` do CRM (ARQUITETURA.md, seção 3).
// Só o servidor fala com o Bitrix24. O endereço do webhook é segredo: não sai em erro, em log nem em retorno;
// o detalhe de cada falha vai só para o console.error, já sem endereço.
const { AsyncLocalStorage } = require('node:async_hooks');
const IDS = require('../bitrix/ids.json');
const CAMPOS = require('../bitrix/campos.json');
const { Erro, dx, dinheiro, moeda, dia, nomeArquivo, FUNIS } = require('./dominio/base');

const CPF = IDS.camposReaproveitados.contatoCpf, CNPJ = IDS.camposReaproveitados.empresaCnpj;
const FORA = 'O Bitrix24 não respondeu. Tente de novo em instantes.';
const DESLIGADO = 'Bitrix24 não conectado.';
const SUMIU = 'Registro não encontrado.';
const DEZ_MIN = 600000, CINCO_MIN = 300000;
const PROFUNDIDADE = 12;                      // níveis de pasta que dentroDe sobe antes de desistir
const PADRAO = { tempoLimite: 20000, tempoArquivo: 60000, simultaneos: 2, esperas: [600, 1500, 4000], maxDownload: 50 * 1024 * 1024 };
// Falhas em que o pedido com certeza não chegou ao Bitrix24: repetir não duplica nada.
const NAO_SAIU = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
const CRIA = /(^|\.)(add|addsubfolder|uploadfile)$/;
const ARQUIVOS_DO_NEGOCIO = Object.entries(CAMPOS.negocio).filter(([, def]) => def.tipo === 'arquivo' && !def.varios).map(([codigo]) => dx(codigo));
const SEL_CONTATO = ['ID', 'NAME', 'LAST_NAME', 'PHONE', 'EMAIL', CPF, dx('LGPDEM')];
const SEL_EMPRESA = ['ID', 'TITLE', 'COMPANY_TYPE', CNPJ, ...Object.keys(CAMPOS.empresa).map(dx)];

const idDe = (v) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0; };
const digitos = (v) => String(v ?? '').replace(/\D/g, '');
const curto = (campo) => String(campo ?? '').replace(/^UF_CRM_DX_/, '');
const utc = (v) => { const t = Date.parse(v || ''); return Number.isNaN(t) ? '' : new Date(t).toISOString(); };
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const mostra = (v) => { let t; try { t = JSON.stringify(v); } catch { t = String(v); } return `${typeof v} ${String(t).slice(0, 40)}`; };
const congelar = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(congelar); } return o; };

// Mapa por id que aceita a chave como número ou como texto ("12" e 12 são o mesmo registro).
class MapaDeIds extends Map {
  get(id) { return super.get(Number(id)); }
  has(id) { return super.has(Number(id)); }
  set(id, v) { return super.set(Number(id), v); }
  delete(id) { return super.delete(Number(id)); }
}

// ---------- conversão de valores "humanos" para o formato de gravação do Bitrix24 ----------
// Instante com fuso explícito, ou "AAAA-MM-DDTHH:MM" sem fuso (lido como horário de Brasília). Sai sempre com -03:00.
function instante(v) {
  let t = NaN;
  if (v instanceof Date) t = v.getTime();
  else if (typeof v === 'string' && dia(v)) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) t = Date.parse(v);
    else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v)) t = Date.parse(`${v}${v.length === 16 ? ':00' : ''}-03:00`);
  }
  return Number.isNaN(t) ? null : `${new Date(t - 10800000).toISOString().slice(0, 19)}-03:00`;
}

function umValor(def, codigo, v, idDaLista) {
  const ruim = (espera) => new Error(`campos: ${codigo} (${def.tipo}) espera ${espera}; veio ${mostra(v)}.`);
  if (v === '' || v === null) return def.tipo === 'sim/não' ? '0' : '';
  switch (def.tipo) {
    case 'texto': case 'texto longo':
      if (typeof v === 'string') return v;
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      throw ruim('texto');
    case 'lista':
      if (typeof v !== 'string') throw ruim('o nome de um item da lista');
      return idDaLista(codigo, v);
    case 'dinheiro':
      try { return moeda(v); } catch { throw ruim('número'); }
    case 'inteiro': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d{1,15}$/.test(v) ? Number(v) : NaN;
      if (!Number.isSafeInteger(n)) throw ruim('número inteiro');
      return n;
    }
    case 'número': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
      if (!Number.isFinite(n)) throw ruim('número');
      return n;
    }
    case 'data':
      if (typeof v !== 'string' || v.length !== 10 || !dia(v)) throw ruim("data 'AAAA-MM-DD'");
      return v;
    case 'data e hora': {
      const quando = instante(v);
      if (!quando) throw ruim('instante ISO com fuso (ou AAAA-MM-DDTHH:MM, horário de Brasília)');
      return quando;
    }
    case 'sim/não':
      if (v === true || v === 1 || v === '1') return '1';
      if (v === false || v === 0 || v === '0') return '0';
      throw ruim('verdadeiro ou falso');
    case 'funcionário': {
      const id = idDe(v);
      if (!id) throw ruim('o id do usuário no Bitrix24');
      return String(id);
    }
    case 'arquivo': {
      const nome = objeto(v) && typeof v.nome === 'string' ? nomeArquivo(v.nome) : '';
      if (!nome || typeof v.base64 !== 'string' || !v.base64) throw ruim('{ nome, base64 }');
      return { fileData: [nome, v.base64] };
    }
    default: throw new Error(`campos: ${codigo} tem um tipo sem conversão (${def.tipo}).`);
  }
}

// Códigos curtos → campos UF_CRM_DX_* prontos para gravar. `idDaLista(codigo, nome)` resolve o item de lista (e lança se não existe).
// undefined não mexe no campo; '' e null limpam.
function converter(entidade, obj, idDaLista) {
  const defs = CAMPOS[entidade];
  if (!defs) throw new Error(`campos: entidade desconhecida (${mostra(entidade)}); use negocio, empresa ou contato.`);
  if (!objeto(obj)) throw new Error('campos: esperava um objeto { CÓDIGO: valor }.');
  const saida = {};
  for (const [codigo, v] of Object.entries(obj)) {
    const def = Object.hasOwn(defs, codigo) ? defs[codigo] : null;
    if (!def) throw new Error(`campos: código desconhecido "${codigo}" (${entidade}). Os códigos estão em bitrix/campos.json.`);
    if (v === undefined) continue;
    if (!def.varios) {
      if (Array.isArray(v)) throw new Error(`campos: ${codigo} aceita um valor só; veio uma lista.`);
      saida[dx(codigo)] = umValor(def, codigo, v, idDaLista);
    } else {
      if (v !== '' && v !== null && !Array.isArray(v)) throw new Error(`campos: ${codigo} aceita vários valores; passe uma lista.`);
      saida[dx(codigo)] = (v || []).filter((x) => x !== '' && x !== null && x !== undefined).map((x) => umValor(def, codigo, x, idDaLista));
    }
  }
  return saida;
}

// ---------- pedido em curso ----------
// O servidor roda cada pedido HTTP (e cada rotina) dentro de noPedido(sinal, fn). Tudo o que fn chamar no Bitrix24, em qualquer
// cliente, sabe de que pedido é: as chamadas de um pedido dividem uma raia (no máximo `simultaneos` dele na fila do cliente de
// cada vez, para uma tela que dispara dezenas de chamadas não passar na frente de quem chega depois) e, quando o sinal dispara
// (quem pediu foi embora, o prazo passou), o que ainda esperava vaga sai da fila, a chamada no ar é cancelada e nenhuma nova
// tentativa é feita — tudo recusa com o motivo do sinal (sinal.reason), sem nada no registro. sinal null: o pedido não desiste.
const pedidoEmCurso = new AsyncLocalStorage();
function noPedido(sinal, fn) {
  const pedido = { sinal: sinal || null, raias: new Map(), avisos: new Set() };
  if (pedido.sinal && !pedido.sinal.aborted) {
    // Um ouvinte só por pedido (e não um por chamada à espera), que avisa cada um que está esperando.
    pedido.sinal.addEventListener('abort', () => { for (const avisar of [...pedido.avisos]) avisar(); pedido.avisos.clear(); }, { once: true });
  }
  return pedidoEmCurso.run(pedido, () => Promise.resolve().then(fn));
}
const desistiu = (pedido) => !!(pedido && pedido.sinal && pedido.sinal.aborted);
// Chama `avisar` se o pedido desistir; devolve a função que tira o aviso. Quem chama confere antes se ele já desistiu.
function quandoDesistir(pedido, avisar) {
  if (!pedido || !pedido.sinal) return () => {};
  pedido.avisos.add(avisar);
  return () => { pedido.avisos.delete(avisar); };
}

// ---------- endereço do webhook ----------
function endereco(webhook) {
  const texto = String(webhook ?? '').trim();
  if (!texto) return null;
  let u = null;
  try { u = new URL(texto); } catch { /* cai na mensagem abaixo, sem repetir o valor */ }
  const m = u && u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && /^\/rest\/(\d+)\/([A-Za-z0-9_-]+)\/?$/.exec(u.pathname);
  if (!m) {
    console.error('Bitrix24: o endereço do webhook não tem o formato https://<portal>/rest/<usuário>/<chave>/ — o CRM segue sem conexão.');
    return null;
  }
  return { base: `${u.origin}/rest/${m[1]}/${m[2]}/`, host: u.host, chave: m[2] };
}

function criar(webhook, buscar = fetch, opcoes = {}) {
  if (typeof buscar !== 'function') throw new Error('Bitrix.criar: o segundo argumento é a função de rede (como o fetch).');
  const cfg = { ...PADRAO, agora: Date.now, ...opcoes };
  const ligacao = endereco(webhook);

  // Nenhum texto sai daqui com endereço: nem o do webhook, nem o de download (que também carrega a chave).
  const limpar = (texto) => {
    let t = String(texto ?? '').replace(/https?:\/\/[^\s"'<>)\]]+/gi, '[endereço]').replace(/\/rest\/\d+\/[A-Za-z0-9_-]+/g, '/rest/[oculto]');
    if (ligacao && ligacao.chave.length >= 8) t = t.split(ligacao.chave).join('[chave]');
    return t.replace(/\s+/g, ' ').trim().slice(0, 300);
  };
  const anotar = (oQue, detalhe) => console.error(`${new Date().toISOString()} Bitrix24 ${oQue}: ${limpar(detalhe)}`);

  // ---------- fila: no máximo `simultaneos` chamadas no ar por cliente; dentro de um pedido, no máximo `simultaneos` dele ----------
  // A vaga da raia do pedido vem antes da vaga da fila do cliente: na fila só estão, de cada pedido, as chamadas que a raia dele
  // deixou passar. Quem desiste enquanto espera sai da lista de espera (não ocupa a vez de ninguém).
  const geral = { ativos: 0, espera: [] };
  function vaga(fila, pedido) {
    if (fila.ativos < cfg.simultaneos) { fila.ativos++; return null; }
    if (desistiu(pedido)) return Promise.reject(pedido.sinal.reason);
    return new Promise((ok, falha) => {
      let tirar = () => {};
      const vez = () => { tirar(); ok(); };
      tirar = quandoDesistir(pedido, () => { const i = fila.espera.indexOf(vez); if (i >= 0) fila.espera.splice(i, 1); falha(pedido.sinal.reason); });
      fila.espera.push(vez);
    });
  }
  function devolver(fila) { const proximo = fila.espera.shift(); if (proximo) proximo(); else fila.ativos--; }
  function raiaDe(pedido) {
    let raia = pedido.raias.get(geral);
    if (!raia) { raia = { ativos: 0, espera: [] }; pedido.raias.set(geral, raia); }
    return raia;
  }
  async function naFila(fazer) {
    const pedido = pedidoEmCurso.getStore() || null;
    if (desistiu(pedido)) throw pedido.sinal.reason;
    const raia = pedido ? raiaDe(pedido) : null;
    if (raia) { const v = vaga(raia, pedido); if (v) await v; }
    try {
      const v = vaga(geral, pedido);
      if (v) await v;
      try {
        if (desistiu(pedido)) throw pedido.sinal.reason;
        return await fazer(pedido);
      } finally { devolver(geral); }
    } finally { if (raia) devolver(raia); }
  }
  const dormir = (ms, pedido) => new Promise((ok, falha) => {
    if (desistiu(pedido)) { falha(pedido.sinal.reason); return; }
    let tirar = () => {};
    const relogio = setTimeout(() => { tirar(); ok(); }, ms);
    tirar = quandoDesistir(pedido, () => { clearTimeout(relogio); falha(pedido.sinal.reason); });
  });

  // ---------- um pedido, com tempo limite ----------
  const TEMPO = Symbol('tempo esgotado'), DESISTIU = Symbol('quem pediu desistiu');
  function comLimite(fazer, ms, pedido) {
    const controle = new AbortController();
    let relogio, tirar = () => {};
    const estouro = new Promise((_, recusar) => {
      relogio = setTimeout(() => { controle.abort(); recusar(TEMPO); }, ms);
      tirar = quandoDesistir(pedido, () => { recusar(DESISTIU); controle.abort(); });
    });
    const trabalho = Promise.resolve().then(() => fazer(controle.signal));
    trabalho.catch(() => {});                 // se o tempo estourar antes, a recusa tardia do pedido não fica solta
    return Promise.race([trabalho, estouro]).finally(() => { clearTimeout(relogio); tirar(); });
  }
  // Devolve { resposta, corpo } ou { falha: { classe, codigo, descricao, status, naoSaiu } }. Só lança quando o pedido em curso
  // desiste: aí lança o motivo dele (não é falha do Bitrix24 e não vai para o registro).
  async function umPedido(url, opcoesRede, limite, bytes, pedido) {
    if (desistiu(pedido)) throw pedido.sinal.reason;
    let resposta, corpo;
    try {
      [resposta, corpo] = await comLimite(async (sinal) => {
        const r = await buscar(url, { ...opcoesRede, signal: sinal });
        return [r, bytes ? (r.ok ? Buffer.from(await r.arrayBuffer()) : null) : await r.json().catch(() => null)];
      }, limite, pedido);
    } catch (e) {
      if (e === DESISTIU) throw pedido.sinal.reason;
      if (e === TEMPO) return { falha: { classe: 'tempo', codigo: 'TEMPO_ESGOTADO', descricao: `sem resposta em ${limite} ms`, status: 0 } };
      const causa = e && e.cause ? e.cause : {};
      return { falha: { classe: 'rede', codigo: 'REDE', status: 0, naoSaiu: NAO_SAIU.has(causa.code),
        descricao: `${(e && e.name) || 'Erro'}: ${(e && e.message) || e} ${causa.code || ''} ${causa.message || ''}` } };
    }
    const status = Number(resposta.status) || 0;
    if (resposta.ok && (bytes ? corpo : objeto(corpo) && !('error' in corpo))) return { resposta, corpo };
    const codigo = objeto(corpo) && typeof corpo.error === 'string' && corpo.error ? corpo.error : `HTTP_${status}`;
    const descricao = objeto(corpo) && corpo.error_description != null ? String(corpo.error_description) : resposta.ok ? 'resposta sem JSON válido' : '';
    return { falha: { classe: codigo === 'QUERY_LIMIT_EXCEEDED' || status === 503 ? 'limite' : 'resposta', codigo, descricao, status } };
  }
  // Nova tentativa só quando não há risco de gravar duas vezes: limite de requisições, 503 e queda de rede
  // (em método que cria registro, queda de rede só se o pedido nem chegou a sair).
  const repetivel = (metodo, f) => f.classe === 'limite' || (f.classe === 'rede' && (f.naoSaiu || !CRIA.test(metodo)));
  // Quem pediu desistiu no meio da espera entre uma tentativa e outra: não tenta mais (dormir recusa com o motivo).
  async function comTentativas(metodo, umaVez, pedido) {
    for (let n = 0; ; n++) {
      const r = await umaVez();
      if (!r.falha || n >= cfg.esperas.length || !repetivel(metodo, r.falha)) return r;
      await dormir(cfg.esperas[n], pedido);
    }
  }
  // Chamada REST. Devolve { d } (o envelope: result, next, total) ou { falha }.
  function tentar(metodo, params = {}, limite = cfg.tempoLimite) {
    if (typeof metodo !== 'string' || !/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/i.test(metodo)) throw new Error('Bitrix24: nome de método inválido.');
    const corpo = JSON.stringify(params ?? {});
    const opcoesRede = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo, redirect: 'error' };
    return naFila(async (pedido) => {
      const r = await comTentativas(metodo, () => umPedido(ligacao.base + metodo, opcoesRede, limite, false, pedido), pedido);
      return r.falha ? r : { d: r.corpo };
    });
  }
  function recusa(metodo, f) {
    anotar(metodo, `${f.codigo}${f.status ? ` (HTTP ${f.status})` : ''} ${f.descricao}`);
    return Object.assign(new Erro(502, FORA), { codigo: f.codigo });
  }
  const naoExiste = (f) => f.classe === 'resposta' && f.codigo !== 'ERROR_METHOD_NOT_FOUND'
    && (/NOT_FOUND/.test(f.codigo) || /not found|could not find|does not exist|não encontrad/i.test(f.descricao));
  async function pedir(metodo, params, limite) {
    const r = await tentar(metodo, params, limite);
    if (r.falha) throw recusa(metodo, r.falha);
    return r.d;
  }
  // Operação sobre um registro: se o Bitrix24 diz que ele não existe, é 404 (e não "Bitrix24 fora do ar").
  async function noRegistro(metodo, params, limite) {
    const r = await tentar(metodo, params, limite);
    if (r.falha) throw naoExiste(r.falha) ? new Erro(404, SUMIU) : recusa(metodo, r.falha);
    return r.d.result;
  }
  const exigeId = (v) => { const id = idDe(v); if (!id) throw new Erro(404, SUMIU); return id; };

  const chamar = async (metodo, params) => (await pedir(metodo, params)).result;
  // quieto: o corte em max é o que o chamador quer (uma sonda que só pergunta "existe algum?") e não vai para o registro.
  async function todos(metodo, params = {}, max = 3000, quieto = false) {
    if (!Number.isInteger(max) || max < 1) throw new Error('todos: max inválido.');
    const itens = []; let inicio = 0;
    for (;;) {
      const d = await pedir(metodo, { ...params, start: inicio });
      const pagina = Array.isArray(d.result) ? d.result : objeto(d.result) ? Object.values(d.result).find(Array.isArray) || [] : [];
      itens.push(...pagina);
      const proximo = Number(d.next);
      const temMais = d.next != null && proximo > inicio && pagina.length > 0;
      if (itens.length >= max) {
        if (!quieto && (itens.length > max || temMais)) anotar(metodo, `a lista passou de ${max} itens e foi cortada`);
        return itens.slice(0, max);
      }
      if (!temMais) return itens;
      inicio = proximo;
    }
  }

  // ---------- o que muda pouco fica guardado por cliente (nunca em variável do módulo) ----------
  // A carga é de todos os que esperam por ela: roda como um pedido à parte (raia própria, sem desistência), e quem desiste
  // não a cancela para os outros.
  const guardados = [];
  function guardar(carregar, validade) {
    let valor, ate = 0, indo = null, versao = 0;
    const obter = () => {
      if (valor !== undefined && cfg.agora() < ate) return Promise.resolve(valor);
      if (!indo) {
        const v = versao;
        const p = noPedido(null, carregar).then((x) => { if (v === versao) { valor = x; ate = cfg.agora() + validade; } return x; });
        const soltar = () => { if (indo === p) indo = null; };
        p.then(soltar, soltar);
        indo = p;
      }
      return indo;
    };
    guardados.push(() => { versao++; valor = undefined; ate = 0; indo = null; });
    return obter;
  }
  const limparCache = () => { for (const limpa of guardados) limpa(); avulsos.clear(); };

  // ---------- dicionário: etapas dos 7 funis e listas dos campos de negócio e de empresa ----------
  const categoria = (funil) => { if (!Object.hasOwn(IDS.funis, funil)) throw new Error(`Funil desconhecido: "${funil}". Use um de: ${FUNIS.join(', ')}.`); return IDS.funis[funil]; };
  const tipoEtapa = (s) => { const t = s.SEMANTICS || (s.EXTRA || {}).SEMANTICS || ''; return t === 'S' || t === 'success' ? 'G' : t === 'F' || t === 'failure' ? 'P' : 'A'; };
  async function listasDe(entidade) {
    const listas = {};
    for (const f of await todos(`crm.${entidade}.userfield.list`, { filter: { USER_TYPE_ID: 'enumeration' }, order: { SORT: 'ASC' } })) {
      if (!String(f.FIELD_NAME).startsWith('UF_CRM_DX_')) continue;
      listas[curto(f.FIELD_NAME)] = [].concat(f.LIST || []).sort((a, b) => Number(a.SORT) - Number(b.SORT)).map((v) => ({ id: String(v.ID), nome: String(v.VALUE) }));
    }
    return listas;
  }
  const dic = guardar(async () => {
    const [porFunil, listas, listasEmpresa] = await Promise.all([
      Promise.all(FUNIS.map((funil) => todos('crm.status.list', { filter: { ENTITY_ID: `DEAL_STAGE_${IDS.funis[funil]}` }, order: { SORT: 'ASC' } }))),
      listasDe('deal'), listasDe('company'),
    ]);
    const etapas = {};
    FUNIS.forEach((funil, i) => { etapas[funil] = porFunil[i].sort((a, b) => Number(a.SORT) - Number(b.SORT)).map((s) => ({ id: String(s.STATUS_ID), nome: String(s.NAME), tipo: tipoEtapa(s) })); });
    return congelar({ etapas, listas, listasEmpresa });
  }, DEZ_MIN);

  async function etapa(funil, nome) {
    categoria(funil);
    const e = (await dic()).etapas[funil].find((x) => x.nome === nome);
    if (!e) throw new Error(`A etapa "${nome}" não existe no funil ${funil} do Bitrix24.`);
    return e.id;
  }
  async function nomeEtapa(funil, stageId) {
    categoria(funil);
    const e = (await dic()).etapas[funil].find((x) => x.id === stageId);
    return e ? { nome: e.nome, tipo: e.tipo } : { nome: String(stageId || ''), tipo: 'A' };
  }
  const itensDe = (m, campo) => { const c = curto(campo), l = m.listas[c] || m.listasEmpresa[c]; if (!l) throw new Error(`"${c}" não é um campo de lista no Bitrix24.`); return l; };
  async function lista(campo, nome) {
    const itens = itensDe(await dic(), campo), i = itens.find((x) => x.nome === nome);
    if (!i) throw new Error(`"${nome}" não está na lista ${curto(campo)} do Bitrix24 (valores: ${itens.map((x) => x.nome).join(', ')}).`);
    return i.id;
  }
  async function nomeLista(campo, id) {
    const itens = itensDe(await dic(), campo);
    return id === null || id === undefined || id === '' || id === false ? '' : (itens.find((x) => x.id === String(id)) || { nome: '' }).nome;
  }
  async function campos(obj, entidade = 'negocio') {
    const defs = CAMPOS[entidade] || {};
    const usaLista = objeto(obj) && Object.entries(obj).some(([c, v]) => Object.hasOwn(defs, c) && defs[c].tipo === 'lista' && (typeof v === 'string' ? v !== '' : Array.isArray(v) && v.length > 0));
    const m = usaLista ? await dic() : null;
    const origem = m && (entidade === 'empresa' ? m.listasEmpresa : m.listas);
    return converter(entidade, obj, (codigo, nome) => {
      const itens = origem && origem[codigo];
      if (!itens) throw new Error(`campos: a lista ${codigo} não existe no Bitrix24.`);
      const i = itens.find((x) => x.nome === nome);
      if (!i) throw new Error(`campos: "${String(nome).slice(0, 60)}" não está na lista ${codigo} (valores: ${itens.map((x) => x.nome).join(', ')}).`);
      return i.id;
    });
  }

  // ---------- filtros ----------
  // Armadilhas do Bitrix24, conferidas no portal, que num CRM onde o filtro separa o que cada um vê não podem passar caladas:
  //   - condição com valor "" ou ausente é IGNORADA e a lista vem inteira: aqui é erro de quem chamou ("campo vazio" é false ou null);
  //   - lista vazia também é ignorada: aqui "igual a nenhum" não devolve nada (sem chamar o Bitrix24) e "diferente de nenhum" sai do filtro;
  //   - campo de data e hora do projeto só entende a hora de quem chama (o usuário do webhook, em Brasília) escrita sem fuso;
  //     com fuso ("…Z", "…-03:00") não acha nada: aqui o instante é reescrito na hora de Brasília;
  //   - nos campos padrão de data e hora (DATE_CREATE…) é o contrário: o fuso escrito vale e a hora sem fuso NÃO é lida como a de
  //     Brasília: aqui dia e hora sem fuso ganham o fuso de Brasília ('2026-12-01' é a meia-noite de Brasília do dia 1º).
  // Nos dois casos um dia sozinho é o começo dele: "até o dia 10, inclusive" se escreve '<…': '2026-12-11'.
  const NEGA = /^(!|<>)/, COM_FUSO = /(Z|[+-]\d{2}:\d{2})$/;
  const INSTANTES_PADRAO = new Set(['DATE_CREATE', 'DATE_MODIFY', 'MOVED_TIME', 'LAST_ACTIVITY_TIME']);
  const semValor = (x) => x === undefined || x === null || x === '';
  function acertoDoCampo(entidade, chave) {
    const campo = chave.replace(/^[^A-Za-z]+/, ''), def = campo.startsWith('UF_CRM_DX_') ? CAMPOS[entidade][campo.slice(10)] : null;
    if (INSTANTES_PADRAO.has(campo)) return (v) => (typeof v === 'string' && v.length === 10 && dia(v) ? `${v}T00:00:00-03:00` : instante(v) || v);
    if (def && def.tipo === 'data e hora') return (v) => { const q = v instanceof Date || (typeof v === 'string' && v.length > 10 && COM_FUSO.test(v)) ? instante(v) : null; return q ? q.slice(0, 19) : v; };
    if (def && def.tipo === 'data') return (v) => (v instanceof Date ? dia(v) || v : v);
    return (v) => v;
  }
  // Devolve o filtro pronto para o Bitrix24, ou null quando já se sabe que nada casa.
  function filtroSeguro(filtro, nome, entidade) {
    if (!objeto(filtro)) throw new Error(`${nome}: o filtro é um objeto com campos brutos do Bitrix24.`);
    const saida = {};
    for (const [chave, bruto] of Object.entries(filtro)) {
      const acerta = acertoDoCampo(entidade, chave);
      if (Array.isArray(bruto)) {
        const l = bruto.filter((x) => !semValor(x)).map(acerta);
        if (l.length) saida[chave] = l;
        else if (!NEGA.test(chave)) return null;
        continue;
      }
      if (bruto === undefined || (bruto === '' && /^=?[A-Za-z]/.test(chave))) throw new Error(`${nome}: o filtro ${chave} veio sem valor (${bruto === '' ? '""' : 'undefined'}); o Bitrix24 ignoraria a condição e devolveria tudo. Para "campo vazio" use false.`);
      saida[chave] = acerta(bruto);
    }
    return saida;
  }

  // ---------- negócios ----------
  // select: só para consulta barata (a sonda "existe algum?", uma contagem): os campos brutos pedidos, mais ID, CATEGORY_ID e
  // STAGE_ID, que vêm sempre (é pelo CATEGORY_ID que o funil é conferido). Sem select vem tudo ('*' e 'UF_*'). Negócio com
  // select parcial não passa pelos mapeadores do domínio (D.caso, D.fatura…): os campos que faltam sairiam vazios, sem erro.
  const SEMPRE = ['ID', 'CATEGORY_ID', 'STAGE_ID'], CAMPO_BRUTO = /^(\*|UF_\*|[A-Z][A-Z0-9_]*)$/;
  function selecao(select) {
    if (select === undefined) return ['*', 'UF_*'];
    if (!Array.isArray(select) || select.some((c) => typeof c !== 'string' || !CAMPO_BRUTO.test(c))) {
      throw new Error(`negocios: select é uma lista de campos brutos do Bitrix24 (ID, TITLE, UF_CRM_DX_…); veio ${mostra(select)}.`);
    }
    return [...new Set([...SEMPRE, ...select])];
  }
  async function negocios(funil, filtro = {}, { ordem, max = 3000, quieto = false, select } = {}) {
    const cat = categoria(funil), seguro = filtroSeguro(filtro, 'negocios', 'negocio'), sel = selecao(select);
    if (!seguro) return [];
    const l = await todos('crm.deal.list', { filter: { ...seguro, CATEGORY_ID: cat }, select: sel, order: ordem || { ID: 'DESC' } }, max, quieto === true);
    return l.filter((d) => Number(d.CATEGORY_ID) === cat);
  }
  // Sem `funil`, vale qualquer um dos 7 funis do projeto — nunca um negócio de fora deles.
  async function negocio(id, funil) {
    const aceitos = funil === undefined ? Object.values(IDS.funis) : [].concat(funil).map(categoria);
    const d = await noRegistro('crm.deal.get', { id: exigeId(id) });
    if (!objeto(d) || !aceitos.includes(Number(d.CATEGORY_ID))) throw new Erro(404, SUMIU);
    return d;
  }
  const brutos = (c, nome) => { if (!objeto(c)) throw new Error(`${nome}: os campos são um objeto com nomes brutos do Bitrix24.`); return c; };
  async function criarNegocio(funil, etapaNome, c = {}) {
    const fields = { OPENED: 'Y', ...brutos(c, 'criarNegocio'), CATEGORY_ID: categoria(funil), STAGE_ID: await etapa(funil, etapaNome) };
    return Number((await pedir('crm.deal.add', { fields })).result);
  }
  // Campo de arquivo não se limpa com "": o Bitrix24 ignora o pedido e o arquivo fica (conferido no portal).
  // É preciso dizer qual arquivo sai — por isso, só nesse caso, lê o negócio antes de gravar.
  async function mudarNegocio(id, c) {
    const n = exigeId(id), fields = { ...brutos(c, 'mudarNegocio') };
    const aLimpar = ARQUIVOS_DO_NEGOCIO.filter((k) => fields[k] === '' || fields[k] === null);
    if (aLimpar.length) {
      const atual = await noRegistro('crm.deal.get', { id: n });
      for (const k of aLimpar) {
        const arquivo = objeto(atual) && objeto(atual[k]) ? idDe(atual[k].id) : 0;
        if (arquivo) fields[k] = { id: arquivo, remove: 'Y' }; else delete fields[k];
      }
    }
    if (Object.keys(fields).length) await noRegistro('crm.deal.update', { id: n, fields });
  }
  // Etapa de outro funil o Bitrix24 não recusa: responde que gravou, deixa o negócio na etapa em que estava e grava os
  // outros campos do pedido (conferido no portal). Por isso confere antes que o negócio é do funil pedido — se não for, 404 e nada é gravado.
  async function moverNegocio(id, funil, etapaNome, c = {}) {
    const fields = { ...brutos(c, 'moverNegocio'), STAGE_ID: await etapa(funil, etapaNome) };
    await negocio(id, funil);
    await mudarNegocio(id, fields);
  }
  const apagarNegocio = async (id) => { await noRegistro('crm.deal.delete', { id: exigeId(id) }); };

  // ---------- pessoas ----------
  const nomeDe = (u) => [u.NAME, u.LAST_NAME].map((p) => String(p || '').trim()).filter(Boolean).join(' ');
  const pessoas = guardar(async () => {
    const l = await todos('user.get', { FILTER: { ACTIVE: true }, sort: 'ID', order: 'ASC' });
    return l.filter((u) => u.ACTIVE === true || u.ACTIVE === 'Y' || u.ACTIVE === '1')
      .map((u) => ({ id: String(u.ID), nome: nomeDe(u) || String(u.EMAIL || '') || `Usuário ${u.ID}`, cargo: String(u.WORK_POSITION || ''), ativo: true }));
  }, CINCO_MIN);
  const usuarios = async () => (await pessoas()).map((u) => ({ ...u }));
  const avulsos = new Map();                  // quem não está entre os ativos (saiu do escritório): id → { nome, ate }
  async function nomeUsuario(id) {
    const n = idDe(id);
    if (!n) return '';
    const ativo = (await pessoas()).find((u) => u.id === String(n));
    if (ativo) return ativo.nome;
    const ja = avulsos.get(n);
    if (ja && cfg.agora() < ja.ate) return ja.nome;
    const u = [].concat((await pedir('user.get', { ID: n })).result || []).find((x) => Number(x.ID) === n);
    const nome = u ? nomeDe(u) : '';
    avulsos.set(n, { nome, ate: cfg.agora() + CINCO_MIN });
    return nome;
  }

  const primeiro = (multi) => { const v = [].concat(multi || []).find((x) => x && x.VALUE); return v ? String(v.VALUE) : ''; };
  const contatoDe = (c) => ({ id: Number(c.ID), nome: nomeDe(c), cpf: digitos(c[CPF]), telefone: primeiro(c.PHONE), email: primeiro(c.EMAIL), lgpdEm: c[dx('LGPDEM')] || '' });
  async function contatos(ids) {
    const mapa = new MapaDeIds(), pedidos = new Set([].concat(ids ?? []).map(idDe).filter(Boolean)), unicos = [...pedidos], lotes = [];
    for (let i = 0; i < unicos.length; i += 50) lotes.push(unicos.slice(i, i + 50));
    const paginas = await Promise.all(lotes.map((lote) => todos('crm.contact.list', { filter: { ID: lote }, select: SEL_CONTATO, order: { ID: 'ASC' } })));
    for (const c of paginas.flat()) if (pedidos.has(Number(c.ID))) mapa.set(c.ID, contatoDe(c));
    return mapa;
  }
  // Pelo documento do cliente: CPF (11 dígitos) ou CNPJ (14, o do cliente pessoa jurídica), que ficam no mesmo campo do contato.
  // Procura as duas grafias que o campo pode ter (só dígitos, ou com a pontuação de quem digitou no Bitrix24) e confere os
  // dígitos no que voltou. Sem documento completo não se procura nada: filtro vazio no Bitrix24 devolveria um contato qualquer.
  async function contatoPorDoc(doc) {
    const d = digitos(doc);
    const comPontos = d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
      : d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : '';
    if (!comPontos) return null;
    const l = await todos('crm.contact.list', { filter: { [CPF]: [d, comPontos] }, select: SEL_CONTATO, order: { ID: 'ASC' } }, 50);
    const c = l.find((x) => digitos(x[CPF]) === d);
    return c ? contatoDe(c) : null;
  }
  // Telefone e e-mail no formato que o Bitrix24 grava; num contato que já existe, o item entra como mais um (os que estão lá
  // ficam). Vazio não grava nada. O consentimento (LGPD) passa por campos(), com o acerto de fuso de lá: instante com fuso, ou
  // 'AAAA-MM-DDTHH:MM' de Brasília; valor que não é data e hora é erro de quem chamou.
  async function dadosDoContato({ telefone, email, lgpdEm }) {
    const fields = {};
    if (digitos(telefone)) fields.PHONE = [{ VALUE: digitos(telefone), VALUE_TYPE: 'MOBILE' }];
    if (String(email ?? '').trim()) fields.EMAIL = [{ VALUE: String(email).trim(), VALUE_TYPE: 'WORK' }];
    if (lgpdEm !== undefined) Object.assign(fields, await campos({ LGPDEM: lgpdEm }, 'contato'));
    return fields;
  }
  async function criarContato({ nome, cpf, telefone, email, lgpdEm } = {}) {
    const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
    if (!partes.length) throw new Erro(400, 'Informe o nome do cliente.');
    const fields = { NAME: partes[0], LAST_NAME: partes.slice(1).join(' '), OPENED: 'Y' };
    if (digitos(cpf)) fields[CPF] = digitos(cpf);
    // Contato novo: consentimento vazio é só "ainda não deu".
    Object.assign(fields, await dadosDoContato({ telefone, email, lgpdEm: lgpdEm === null || lgpdEm === '' ? undefined : lgpdEm }));
    return Number((await pedir('crm.contact.add', { fields })).result);
  }
  // Grava só o que vier, de { telefone, email, lgpdEm } (lgpdEm '' ou null apaga o consentimento). Sem nada a gravar, não pede
  // nada ao Bitrix24. Contato que não existe (ou id que não presta) é 404; chave fora dessas três é erro de quem chamou.
  const MUDAVEIS_DO_CONTATO = ['telefone', 'email', 'lgpdEm'];
  async function mudarContato(id, c) {
    const n = exigeId(id);
    if (!objeto(c)) throw new Error('mudarContato: os campos são um objeto { telefone, email, lgpdEm }.');
    const estranho = Object.keys(c).find((k) => !MUDAVEIS_DO_CONTATO.includes(k));
    if (estranho !== undefined) throw new Error(`mudarContato: campo desconhecido "${String(estranho).slice(0, 40)}" (aceitos: ${MUDAVEIS_DO_CONTATO.join(', ')}).`);
    const fields = await dadosDoContato(c);
    if (Object.keys(fields).length) await noRegistro('crm.contact.update', { id: n, fields });
  }

  const empresaDe = (m, d) => ({
    id: Number(d.ID), nome: d.TITLE || '', tipo: d.COMPANY_TYPE || '', codigo: d[dx('CODIGO')] || '', cnpj: digitos(d[CNPJ]),
    pacote: dinheiro(d[dx('PACOTE')]), diaVenc: Number(d[dx('DIAVENC')]) || 0, finEmail: d[dx('FINEMAIL')] || '', finWhats: d[dx('FINWHATS')] || '',
    sitPortal: ((m.listasEmpresa.SITPORTAL || []).find((x) => x.id === String(d[dx('SITPORTAL')] ?? '')) || { nome: '' }).nome,
    termosEm: d[dx('TERMOSEM')] || '', termosVenc: dia(d[dx('TERMOSVENC')]),
  });
  async function empresas(filtro = {}, { ordem, max = 3000 } = {}) {
    const seguro = filtroSeguro(filtro, 'empresas', 'empresa');
    if (!seguro) return [];
    const [m, l] = await Promise.all([dic(), todos('crm.company.list', { filter: seguro, select: SEL_EMPRESA, order: ordem || { TITLE: 'ASC' } }, max)]);
    return l.map((d) => empresaDe(m, d));
  }
  async function empresa(id) {
    const n = idDe(id);
    if (!n) return null;
    const r = await tentar('crm.company.get', { id: n });
    if (r.falha) { if (naoExiste(r.falha)) return null; throw recusa('crm.company.get', r.falha); }
    return objeto(r.d.result) ? empresaDe(await dic(), r.d.result) : null;
  }
  async function criarEmpresa({ nome, cnpj, tipo } = {}) {
    const titulo = String(nome ?? '').trim();
    if (!titulo) throw new Erro(400, 'Informe o nome da empresa.');
    const fields = { TITLE: titulo, COMPANY_TYPE: tipo || IDS.tipoEmpresaParceira, OPENED: 'Y' };
    if (digitos(cnpj)) fields[CNPJ] = digitos(cnpj);
    return Number((await pedir('crm.company.add', { fields })).result);
  }
  async function mudarEmpresa(id, c) {
    const n = exigeId(id);
    if (Object.keys(brutos(c, 'mudarEmpresa')).length) await noRegistro('crm.company.update', { id: n, fields: c });
  }

  // ---------- linha do tempo do negócio ----------
  async function comentarios(negocioId) {
    const l = await todos('crm.timeline.comment.list', { filter: { ENTITY_ID: exigeId(negocioId), ENTITY_TYPE: 'deal' }, select: ['ID', 'CREATED', 'COMMENT', 'AUTHOR_ID'], order: { ID: 'ASC' } });
    return l.map((c) => ({ id: Number(c.ID), quando: c.CREATED || '', autorId: String(c.AUTHOR_ID ?? ''), texto: String(c.COMMENT ?? '') }))
      .sort((a, b) => a.id - b.id);
  }
  async function comentar(negocioId, texto) {
    const t = String(texto ?? '').trim();
    if (!t) throw new Erro(400, 'Escreva a mensagem.');
    return Number((await pedir('crm.timeline.comment.add', { fields: { ENTITY_ID: exigeId(negocioId), ENTITY_TYPE: 'deal', COMMENT: t } })).result);
  }

  // ---------- Drive ----------
  const ehPasta = (f) => String(f.TYPE) === 'folder';
  const noLixo = (f) => Number(f.DELETED_TYPE) > 0;
  const itemDe = (f) => ({ id: Number(f.ID), nome: String(f.NAME || ''), tipo: ehPasta(f) ? 'pasta' : 'arquivo', tamanho: ehPasta(f) ? 0 : Number(f.SIZE) || 0, em: utc(f.CREATE_TIME), paiId: Number(f.PARENT_ID) || 0 });
  // Itens de uma pasta como o Bitrix24 devolve, página a página; 404 se a pasta não existe.
  async function filhosBrutos(id, filtro) {
    const itens = []; let inicio = 0;
    for (let pagina = 0; pagina < 200; pagina++) {     // 10 mil itens numa pasta só: bem além do que o CRM cria
      const r = await tentar('disk.folder.getchildren', { id, ...(filtro ? { filter: filtro } : {}), start: inicio });
      if (r.falha) throw naoExiste(r.falha) ? new Erro(404, SUMIU) : recusa('disk.folder.getchildren', r.falha);
      const l = Array.isArray(r.d.result) ? r.d.result : [];
      itens.push(...l);
      if (r.d.next == null || !(Number(r.d.next) > inicio) || !l.length) break;
      inicio = Number(r.d.next);
    }
    return itens;
  }
  const filhos = async (pastaId) => (await filhosBrutos(exigeId(pastaId))).filter((f) => !noLixo(f)).map(itemDe);
  async function pasta(id) {
    const n = idDe(id);
    if (!n) return null;
    const r = await tentar('disk.folder.get', { id: n });
    if (r.falha) { if (naoExiste(r.falha)) return null; throw recusa('disk.folder.get', r.falha); }
    const f = r.d.result;
    return objeto(f) && !noLixo(f) ? { id: Number(f.ID), nome: String(f.NAME || ''), paiId: Number(f.PARENT_ID) || 0 } : null;
  }
  // O filtro pelo nome poupa páginas; a conferência do nome, item a item, não depende de o Bitrix24 respeitar o filtro.
  const pastaComNome = async (pai, nome) => (await filhosBrutos(pai, { NAME: nome })).find((f) => f.NAME === nome && ehPasta(f) && !noLixo(f));
  async function subpasta(paiId, nome) {
    const pai = exigeId(paiId), limpo = nomeArquivo(nome);
    if (!limpo) throw new Erro(400, 'Nome de pasta inválido.');
    const ja = await pastaComNome(pai, limpo);
    if (ja) return Number(ja.ID);
    const r = await tentar('disk.folder.addsubfolder', { id: pai, data: { NAME: limpo } });
    if (!r.falha) return Number(r.d.result.ID);
    // dois pedidos ao mesmo tempo para a mesma pasta: um cria, o outro é recusado por nome repetido — então ela já existe
    const criada = r.falha.classe === 'resposta' ? await pastaComNome(pai, limpo) : null;
    if (criada) return Number(criada.ID);
    throw naoExiste(r.falha) ? new Erro(404, SUMIU) : recusa('disk.folder.addsubfolder', r.falha);
  }
  async function enviar(pastaId, nome, base64) {
    const id = exigeId(pastaId), limpo = nomeArquivo(nome);
    if (!limpo) throw new Erro(400, 'Nome de arquivo inválido.');
    if (typeof base64 !== 'string' || !base64) throw new Erro(400, 'O arquivo está vazio.');
    const f = await noRegistro('disk.folder.uploadfile', { id, data: { NAME: limpo }, fileContent: [limpo, base64], generateUniqueName: true }, cfg.tempoArquivo);
    return { id: Number(f.ID), nome: String(f.NAME || limpo), tamanho: Number(f.SIZE) || 0, em: utc(f.CREATE_TIME) || new Date(cfg.agora()).toISOString() };
  }
  // O arquivo sai pelo endereço que o Bitrix24 informa, mas só se for do próprio portal: resposta adulterada não leva o servidor a outro lugar.
  function noPortal(texto) {
    let u = null;
    try { u = new URL(String(texto || '')); } catch { return null; }
    return u.protocol === 'https:' && u.host === ligacao.host && !u.username && !u.password ? u.href : null;
  }
  async function baixar(arquivoId) {
    const f = await noRegistro('disk.file.get', { id: exigeId(arquivoId) });
    if (!objeto(f) || ehPasta(f) || noLixo(f)) throw new Erro(404, SUMIU);
    if (Number(f.SIZE) > cfg.maxDownload) throw new Erro(413, 'O arquivo é grande demais para baixar pelo CRM.');
    const url = noPortal(f.DOWNLOAD_URL);
    if (!url) throw recusa('download', { codigo: 'ENDERECO_RECUSADO', status: 0, descricao: 'o endereço de download não é do portal' });
    // redirect: 'error' — se o endereço mandasse para outro lugar, o servidor não vai atrás (o portal entrega o arquivo direto)
    const r = await naFila((pedido) => comTentativas('download', () => umPedido(url, { method: 'GET', redirect: 'error' }, cfg.tempoArquivo, true, pedido), pedido));
    if (r.falha) throw recusa('download', r.falha);
    if (r.corpo.length > cfg.maxDownload) throw new Erro(413, 'O arquivo é grande demais para baixar pelo CRM.');
    return { nome: String(f.NAME || `arquivo-${f.ID}`), bytes: r.corpo };
  }
  // Sobe pelos pais até achar a raiz. Qualquer dúvida (não existe, está no lixo, ciclo, fundo demais, Bitrix24 fora) é "não".
  async function dentroDe(id, raizId, tipo = 'arquivo') {
    const alvo = idDe(id), raiz = idDe(raizId);
    if (!alvo || !raiz || (tipo !== 'arquivo' && tipo !== 'pasta')) return false;
    try {
      const ler = async (metodo, n) => {
        const r = await tentar(metodo, { id: n });
        if (r.falha) { if (!naoExiste(r.falha)) recusa(metodo, r.falha); return null; }
        return objeto(r.d.result) && !noLixo(r.d.result) ? r.d.result : null;
      };
      const inicio = await ler(tipo === 'arquivo' ? 'disk.file.get' : 'disk.folder.get', alvo);
      if (!inicio || (tipo === 'arquivo') === ehPasta(inicio)) return false;
      let atual = tipo === 'arquivo' ? Number(inicio.PARENT_ID) || 0 : alvo, proximo = tipo === 'arquivo' ? null : inicio;
      const vistos = new Set();
      for (let nivel = 0; nivel < PROFUNDIDADE && atual && !vistos.has(atual); nivel++) {
        if (atual === raiz) return true;
        vistos.add(atual);
        const f = proximo || await ler('disk.folder.get', atual);
        proximo = null;
        if (!f) return false;
        atual = Number(f.PARENT_ID) || 0;
      }
      return false;
    } catch (e) {
      // Quem pediu desistiu: a recusa segue (não é "não está dentro", e não é falha do Bitrix24).
      const pedido = pedidoEmCurso.getStore();
      if (desistiu(pedido) && e === pedido.sinal.reason) throw e;
      anotar('dentroDe', (e && e.message) || e);
      return false;
    }
  }
  // Vai para a lixeira do Drive (dá para recuperar pelo Bitrix24), não some de vez.
  const apagarArquivo = async (id) => { await noRegistro('disk.file.markdeleted', { id: exigeId(id) }); };

  // ---------- tarefas (espelho dos prazos) ----------
  // Prazo só com o dia vale até as 18h de Brasília; com hora, vale o instante.
  function prazoDaTarefa(v) {
    if (v === '' || v === null) return '';
    const quando = typeof v === 'string' && v.length === 10 && dia(v) ? `${v}T18:00:00-03:00` : instante(v);
    if (!quando) throw new Error(`tarefa: prazo inválido (${mostra(v)}); use 'AAAA-MM-DD' ou um instante ISO.`);
    return quando;
  }
  // Chaves do contrato (titulo, descricao, responsavelId, prazo, negocioId) ou campos brutos da tarefa em maiúsculas (TITLE, DEADLINE…).
  function camposDaTarefa(c, nome) {
    if (!objeto(c)) throw new Error(`${nome}: esperava um objeto de campos.`);
    const f = {};
    for (const [k, v] of Object.entries(c)) {
      if (v === undefined) continue;
      if (k === 'titulo') { if (!String(v ?? '').trim()) throw new Error(`${nome}: título vazio.`); f.TITLE = String(v).trim().slice(0, 250); }
      else if (k === 'descricao') f.DESCRIPTION = String(v ?? '');
      else if (k === 'responsavelId') { if (!idDe(v)) throw new Error(`${nome}: responsavelId inválido (${mostra(v)}).`); f.RESPONSIBLE_ID = idDe(v); }
      else if (k === 'prazo') f.DEADLINE = prazoDaTarefa(v);
      else if (k === 'negocioId') { if (v !== '' && v !== null && !idDe(v)) throw new Error(`${nome}: negocioId inválido (${mostra(v)}).`); f.UF_CRM_TASK = idDe(v) ? [`D_${idDe(v)}`] : []; }
      else if (/^[A-Z][A-Z0-9_]*$/.test(k)) f[k] = v;
      else throw new Error(`${nome}: campo desconhecido "${k}".`);
    }
    return f;
  }
  async function criarTarefa(c) {
    const fields = camposDaTarefa(c, 'criarTarefa');
    if (!fields.TITLE || !fields.RESPONSIBLE_ID) throw new Error('criarTarefa: titulo e responsavelId são obrigatórios.');
    const r = (await pedir('tasks.task.add', { fields })).result;
    const id = idDe(objeto(r) && objeto(r.task) ? r.task.id : r);
    if (!id) throw recusa('tasks.task.add', { codigo: 'RESPOSTA_INESPERADA', status: 0, descricao: 'a tarefa foi pedida, mas a resposta veio sem id' });
    return id;
  }
  // O Bitrix24 recusa com o mesmo erro genérico a tarefa que não existe e a operação que não cabe no estado dela
  // (concluir a que já está concluída). Para saber qual foi, olha a tarefa: a que não existe responde a tasks.task.get
  // sem erro e sem tarefa (conferido no portal) → 404; a que já está como se queria → nada a fazer.
  async function naTarefa(metodo, params, jaFeito) {
    const r = await tentar(metodo, params);
    if (!r.falha) return;
    if (r.falha.classe !== 'resposta') throw recusa(metodo, r.falha);
    const ver = await tentar('tasks.task.get', { taskId: params.taskId, select: ['ID', 'STATUS'] });
    if (ver.falha) throw recusa(metodo, r.falha);
    const t = objeto(ver.d.result) && objeto(ver.d.result.task) ? ver.d.result.task : null;
    if (!t || idDe(t.id) !== params.taskId) throw new Erro(404, SUMIU);
    if (jaFeito && jaFeito(t)) return;
    throw recusa(metodo, r.falha);
  }
  async function mudarTarefa(id, c) {
    const taskId = exigeId(id), fields = camposDaTarefa(c, 'mudarTarefa');
    if (Object.keys(fields).length) await naTarefa('tasks.task.update', { taskId, fields });
  }
  const CONCLUIDA = '5';
  const concluirTarefa = async (id) => naTarefa('tasks.task.complete', { taskId: exigeId(id) }, (t) => String(t.status) === CONCLUIDA);
  const apagarTarefa = async (id) => naTarefa('tasks.task.delete', { taskId: exigeId(id) });

  const api = {
    conectado: !!ligacao, dx, limparCache,
    chamar, todos, dic, campos, etapa, nomeEtapa, lista, nomeLista,
    negocios, negocio, criarNegocio, mudarNegocio, moverNegocio, apagarNegocio,
    usuarios, nomeUsuario, contatos, contatoPorDoc, criarContato, mudarContato, empresas, empresa, criarEmpresa, mudarEmpresa,
    comentarios, comentar,
    filhos, subpasta, enviar, baixar, dentroDe, apagarArquivo, pasta,
    criarTarefa, mudarTarefa, concluirTarefa, apagarTarefa,
  };
  // Sem webhook o app sobe e mostra as telas; só o que depende do Bitrix24 responde 503.
  if (!ligacao) for (const nome of Object.keys(api)) if (typeof api[nome] === 'function' && nome !== 'dx' && nome !== 'limparCache') api[nome] = async () => { throw new Erro(503, DESLIGADO); };
  return api;
}

module.exports = { criar, Erro, converter, MapaDeIds, noPedido };
