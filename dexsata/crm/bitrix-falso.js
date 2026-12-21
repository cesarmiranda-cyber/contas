'use strict';
// Bitrix24 de mentira, em memória, no nível dos métodos REST: o cliente verdadeiro (crm/bitrix.js) roda por cima dele.
// Serve aos testes e ao modo de exemplo. O que importa é devolver cada dado no formato do Bitrix24 de verdade
// (ids em texto, listas pelo id do item, datas no fuso do portal…): crm/testes/real.js confere isso contra o portal.
// Onde o Bitrix24 de verdade engole um erro calado, este aqui recusa — teste com filtro errado tem de quebrar:
//   - campo desconhecido num filtro ou numa gravação (o de verdade ignora);
//   - filtro com lista vazia ou com "" (o de verdade ignora a condição e devolve TUDO; "campo vazio" é false);
//   - faixa (> < >= <=) em campo de dinheiro do projeto (o de verdade compara como texto);
//   - valor com fuso ("…Z", "…-03:00") no filtro de um campo de data e hora do projeto (o de verdade não acha nada:
//     ali a hora se escreve sem fuso, no horário de quem chama — Brasília);
//   - dia ou hora SEM fuso no filtro de um campo padrão de data e hora, como DATE_CREATE (o de verdade não lê como hora de
//     Brasília: ali o instante se escreve com o fuso). bx.negocios() e bx.empresas() já acertam os dois casos sozinhos;
//   - "" ou null num campo de arquivo em crm.deal.update (o de verdade ignora e o arquivo fica; tira-se com { id, remove: 'Y' });
//   - etapa de outro funil e troca de funil em crm.deal.update (o de verdade responde que gravou, deixa etapa e funil como
//     estavam e grava os outros campos do pedido). bx.moverNegocio() confere o funil antes de gravar.
const Bitrix = require('./bitrix');
const IDS = require('../bitrix/ids.json');
const ETAPAS = require('../bitrix/etapas.json');
const CAMPOS = require('../bitrix/campos.json');
const { dx, dia, FUNIS } = require('./dominio/base');

const BASE = 'https://falso.invalid/rest/1/x/';
const LEITURA = /^(download|batch|server\.time|user\.(get|current))$|\.(list|get|getchildren|fields)$/;
const PAGINA = 50;
const FUSO = 10800000;                         // o portal responde em +03:00
const CPF = IDS.camposReaproveitados.contatoCpf, CNPJ = IDS.camposReaproveitados.empresaCnpj;

class Recusa extends Error { constructor(descricao, codigo = '', status = 400) { super(descricao); this.codigo = codigo; this.status = status; } }
const naoAchado = () => new Recusa('Not found');
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const vazio = (v) => v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && v.length === 0);
const fuso3 = (ms) => `${new Date(ms + FUSO).toISOString().slice(0, 19)}+03:00`;
// Instante escrito sem fuso (ou só o dia) vale no horário de quem chama — o usuário do webhook, em Brasília —, como no Bitrix24:
// "2026-12-11" num filtro é a meia-noite de Brasília, não a do portal (conferido no portal).
const TEM_FUSO = /(Z|[+-]\d{2}:?\d{2})$/;
function instanteDe(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  const s = String(v ?? '').trim().replace(' ', 'T');
  if (!dia(s)) return null;
  const t = Date.parse(s.length === 10 ? `${s}T00:00:00-03:00` : TEM_FUSO.test(s) ? s : `${s}-03:00`);
  return Number.isNaN(t) ? null : t;
}

// ---------- catálogo: campos UF_ de cada entidade, com ids de lista estáveis entre execuções ----------
const DESLOCAMENTO = { negocio: 0, empresa: 20000, contato: 30000 };
const UF = {};
for (const [entidade, defs] of Object.entries(CAMPOS)) {
  UF[entidade] = new Map();
  Object.entries(defs).forEach(([codigo, def], i) => {
    const itens = (def.lista || []).map((nome, j) => ({ id: String(DESLOCAMENTO[entidade] + (i + 1) * 100 + j + 1), nome }));
    UF[entidade].set(dx(codigo), { nome: dx(codigo), codigo, tipo: def.tipo, varios: !!def.varios, rotulo: def.rotulo, itens, ids: new Set(itens.map((x) => x.id)), id: String(DESLOCAMENTO[entidade] + i + 1) });
  });
}
UF.contato.set(CPF, { nome: CPF, codigo: CPF, tipo: 'texto', varios: false, rotulo: 'CPF', itens: [], ids: new Set(), id: '39001' });
UF.empresa.set(CNPJ, { nome: CNPJ, codigo: CNPJ, tipo: 'texto', varios: false, rotulo: 'CNPJ', itens: [], ids: new Set(), id: '29001' });
const TIPO_REST = { texto: 'string', 'texto longo': 'string', lista: 'enumeration', dinheiro: 'money', inteiro: 'integer', 'número': 'double', data: 'date', 'data e hora': 'datetime', 'sim/não': 'boolean', 'funcionário': 'employee', arquivo: 'file' };
// SETTINGS de cada tipo em crm.*.userfield.list, como estão nos campos do projeto no portal.
const CONFIGURACAO = {
  texto: () => ({ SIZE: 20, ROWS: 1, REGEXP: '', MIN_LENGTH: 0, MAX_LENGTH: 0, DEFAULT_VALUE: '' }),
  'texto longo': () => ({ SIZE: 20, ROWS: 5, REGEXP: '', MIN_LENGTH: 0, MAX_LENGTH: 0, DEFAULT_VALUE: '' }),
  lista: () => ({ DISPLAY: 'LIST', LIST_HEIGHT: 1, CAPTION_NO_VALUE: '', SHOW_NO_VALUE: 'Y' }),
  dinheiro: () => ({ DEFAULT_VALUE: '', DEFAULT_CURRENCY: 'BRL' }),
  inteiro: () => ({ SIZE: 20, MIN_VALUE: 0, MAX_VALUE: 0, DEFAULT_VALUE: null }),
  'número': () => ({ PRECISION: 2, SIZE: 20, MIN_VALUE: 0, MAX_VALUE: 0, DEFAULT_VALUE: null }),
  data: () => ({ DEFAULT_VALUE: { TYPE: 'NONE', VALUE: '' } }),
  'data e hora': () => ({ DEFAULT_VALUE: { TYPE: 'NONE', VALUE: '' }, USE_SECOND: 'Y', USE_TIMEZONE: 'N' }),
  'sim/não': () => ({ DEFAULT_VALUE: 0, DISPLAY: 'CHECKBOX', LABEL: ['', ''], LABEL_CHECKBOX: '' }),
  'funcionário': () => ({ DEFAULT_VALUE: [] }),
  arquivo: () => ({ SIZE: 20, LIST_WIDTH: 0, LIST_HEIGHT: 0, MAX_SHOW_SIZE: 0, MAX_ALLOWED_SIZE: 0, EXTENSIONS: [], TARGET_BLANK: 'Y', DEFAULT_VIEW: null }),
};
// Como cada tipo se compara em filtro e ordenação.
const COMPARA = { texto: 'texto', 'texto longo': 'texto', lista: 'num', dinheiro: 'dinheiro', inteiro: 'num', 'número': 'num', data: 'data', 'data e hora': 'momento', 'sim/não': 'bool', 'funcionário': 'num', arquivo: 'texto' };

// ---------- etapas reais do portal (bitrix/etapas.json) ----------
const ETAPA = new Map();                      // STAGE_ID → { funil, cat, nome, tipo, ordem }
for (const funil of FUNIS) ETAPAS[funil].forEach((e, i) => ETAPA.set(e.id, { funil, cat: IDS.funis[funil], nome: e.nome, tipo: e.tipo, ordem: i }));
const SEMANTICA = { A: 'P', G: 'S', P: 'F' };
// No portal, as etapas deste funil guardam o nome com que nasceram (NAME_INIT); nos outros, só as três etapas de sistema.
const COM_NOME_DE_ORIGEM = new Set(['Publicações']);

// ---------- campos padrão: [como compara, valor de um registro recém-criado] ----------
const PADRAO = {
  negocio: {
    ID: ['num'], TITLE: ['texto', ''], TYPE_ID: ['texto', 'SALE'], STAGE_ID: ['texto'], PREVIOUS_STAGE_ID: ['texto', ''], PROBABILITY: ['num', null], CURRENCY_ID: ['texto', 'BRL'], OPPORTUNITY: ['num', '0.00'],
    IS_MANUAL_OPPORTUNITY: ['sn', 'N'], TAX_VALUE: ['num', '0.00'], LEAD_ID: ['num', null], COMPANY_ID: ['num', null], CONTACT_ID: ['num', null], MYCOMPANY_ID: ['num', '1'], QUOTE_ID: ['num', null],
    BEGINDATE: ['data'], CLOSEDATE: ['data'], ASSIGNED_BY_ID: ['num'], CREATED_BY_ID: ['num'], MODIFY_BY_ID: ['num'], DATE_CREATE: ['instante'], DATE_MODIFY: ['instante'],
    OPENED: ['sn', 'N'], CLOSED: ['sn', 'N'], COMMENTS: ['texto', null], ADDITIONAL_INFO: ['texto', null], LOCATION_ID: ['num', null], CATEGORY_ID: ['num'], STAGE_SEMANTIC_ID: ['texto'],
    IS_NEW: ['sn', 'Y'], IS_RECURRING: ['sn', 'N'], IS_RETURN_CUSTOMER: ['sn', 'N'], IS_REPEATED_APPROACH: ['sn', 'N'], SOURCE_ID: ['texto', ''], SOURCE_DESCRIPTION: ['texto', null],
    ORIGINATOR_ID: ['texto', null], ORIGIN_ID: ['texto', null], MOVED_BY_ID: ['num'], MOVED_TIME: ['instante'], LAST_ACTIVITY_TIME: ['instante'],
    UTM_SOURCE: ['texto', null], UTM_MEDIUM: ['texto', null], UTM_CAMPAIGN: ['texto', null], UTM_CONTENT: ['texto', null], UTM_TERM: ['texto', null], LAST_COMMUNICATION_TIME: ['instante', null],
    LAST_ACTIVITY_BY: ['num'],
  },
  contato: {
    ID: ['num'], POST: ['texto', null], COMMENTS: ['texto', null], HONORIFIC: ['texto', null], NAME: ['texto', ''], SECOND_NAME: ['texto', null], LAST_NAME: ['texto', null], PHOTO: ['texto', null],
    LEAD_ID: ['num', null], TYPE_ID: ['texto', 'CLIENT'], SOURCE_ID: ['texto', 'ADVERTISING'], SOURCE_DESCRIPTION: ['texto', null], COMPANY_ID: ['num', null], BIRTHDATE: ['data', ''], EXPORT: ['sn', 'Y'],
    HAS_PHONE: ['sn', 'N'], HAS_EMAIL: ['sn', 'N'], HAS_IMOL: ['sn', 'N'], DATE_CREATE: ['instante'], DATE_MODIFY: ['instante'], ASSIGNED_BY_ID: ['num'], CREATED_BY_ID: ['num'], MODIFY_BY_ID: ['num'],
    OPENED: ['sn', 'N'], ORIGINATOR_ID: ['texto', null], ORIGIN_ID: ['texto', null], ORIGIN_VERSION: ['texto', null],
    ADDRESS: ['texto', null], ADDRESS_2: ['texto', null], ADDRESS_CITY: ['texto', null], ADDRESS_POSTAL_CODE: ['texto', null], ADDRESS_REGION: ['texto', null], ADDRESS_PROVINCE: ['texto', null],
    ADDRESS_COUNTRY: ['texto', null], ADDRESS_LOC_ADDR_ID: ['num', null], UTM_SOURCE: ['texto', null], UTM_MEDIUM: ['texto', null], UTM_CAMPAIGN: ['texto', null], UTM_CONTENT: ['texto', null], UTM_TERM: ['texto', null],
    LAST_COMMUNICATION_TIME: ['instante', null], LAST_ACTIVITY_BY: ['num'], LAST_ACTIVITY_TIME: ['instante'],
  },
  empresa: {
    ID: ['num'], COMPANY_TYPE: ['texto', 'CUSTOMER'], TITLE: ['texto', ''], LOGO: ['texto', null], LEAD_ID: ['num', null], HAS_PHONE: ['sn', 'N'], HAS_EMAIL: ['sn', 'N'], HAS_IMOL: ['sn', 'N'],
    ASSIGNED_BY_ID: ['num'], CREATED_BY_ID: ['num'], MODIFY_BY_ID: ['num'], BANKING_DETAILS: ['texto', null], INDUSTRY: ['texto', null], REVENUE: ['num', '0.00'], CURRENCY_ID: ['texto', 'BRL'],
    EMPLOYEES: ['texto', 'EMPLOYEES_1'], COMMENTS: ['texto', null], DATE_CREATE: ['instante'], DATE_MODIFY: ['instante'], OPENED: ['sn', 'N'], IS_MY_COMPANY: ['sn', 'N'],
    ORIGINATOR_ID: ['texto', null], ORIGIN_ID: ['texto', null], ORIGIN_VERSION: ['texto', null],
    ADDRESS: ['texto', null], ADDRESS_2: ['texto', null], ADDRESS_CITY: ['texto', null], ADDRESS_POSTAL_CODE: ['texto', null], ADDRESS_REGION: ['texto', null], ADDRESS_PROVINCE: ['texto', null],
    ADDRESS_COUNTRY: ['texto', null], ADDRESS_COUNTRY_CODE: ['texto', null], ADDRESS_LOC_ADDR_ID: ['num', null], ADDRESS_LEGAL: ['texto', null], REG_ADDRESS: ['texto', null], REG_ADDRESS_2: ['texto', null],
    REG_ADDRESS_CITY: ['texto', null], REG_ADDRESS_POSTAL_CODE: ['texto', null], REG_ADDRESS_REGION: ['texto', null], REG_ADDRESS_PROVINCE: ['texto', null], REG_ADDRESS_COUNTRY: ['texto', null],
    REG_ADDRESS_COUNTRY_CODE: ['texto', null], REG_ADDRESS_LOC_ADDR_ID: ['num', null], UTM_SOURCE: ['texto', null], UTM_MEDIUM: ['texto', null], UTM_CAMPAIGN: ['texto', null], UTM_CONTENT: ['texto', null],
    UTM_TERM: ['texto', null], LAST_ACTIVITY_BY: ['num'], LAST_ACTIVITY_TIME: ['instante'], LAST_COMMUNICATION_TIME: ['instante', null],
  },
};
// Na listagem o valor do negócio vem com oito casas ("1234.50000000"); em crm.deal.get, com duas.
const OITO_CASAS = new Set(['OPPORTUNITY', 'TAX_VALUE']);
// O que a REST deixa gravar nos campos padrão (o resto é calculado pelo Bitrix24 e a gravação é ignorada, como lá).
const GRAVAVEL = {
  negocio: new Set(['TITLE', 'TYPE_ID', 'STAGE_ID', 'PROBABILITY', 'CURRENCY_ID', 'OPPORTUNITY', 'IS_MANUAL_OPPORTUNITY', 'TAX_VALUE', 'COMPANY_ID', 'CONTACT_ID', 'BEGINDATE', 'CLOSEDATE', 'ASSIGNED_BY_ID', 'OPENED',
    'COMMENTS', 'ADDITIONAL_INFO', 'SOURCE_ID', 'SOURCE_DESCRIPTION', 'ORIGINATOR_ID', 'ORIGIN_ID', 'UTM_SOURCE', 'UTM_MEDIUM', 'UTM_CAMPAIGN', 'UTM_CONTENT', 'UTM_TERM']),
  contato: new Set(['NAME', 'SECOND_NAME', 'LAST_NAME', 'HONORIFIC', 'POST', 'COMMENTS', 'TYPE_ID', 'SOURCE_ID', 'SOURCE_DESCRIPTION', 'COMPANY_ID', 'BIRTHDATE', 'EXPORT', 'ASSIGNED_BY_ID', 'OPENED', 'ORIGINATOR_ID', 'ORIGIN_ID',
    'ADDRESS', 'ADDRESS_2', 'ADDRESS_CITY', 'ADDRESS_POSTAL_CODE', 'ADDRESS_REGION', 'ADDRESS_PROVINCE', 'ADDRESS_COUNTRY', 'UTM_SOURCE', 'UTM_MEDIUM', 'UTM_CAMPAIGN', 'UTM_CONTENT', 'UTM_TERM']),
  empresa: new Set(['TITLE', 'COMPANY_TYPE', 'INDUSTRY', 'EMPLOYEES', 'REVENUE', 'CURRENCY_ID', 'COMMENTS', 'BANKING_DETAILS', 'ASSIGNED_BY_ID', 'OPENED', 'IS_MY_COMPANY', 'ORIGINATOR_ID', 'ORIGIN_ID',
    'ADDRESS', 'ADDRESS_2', 'ADDRESS_CITY', 'ADDRESS_POSTAL_CODE', 'ADDRESS_REGION', 'ADDRESS_PROVINCE', 'ADDRESS_COUNTRY', 'UTM_SOURCE', 'UTM_MEDIUM', 'UTM_CAMPAIGN', 'UTM_CONTENT', 'UTM_TERM']),
};
const MULTI = ['PHONE', 'EMAIL', 'WEB', 'IM', 'LINK'];
for (const [entidade, defs] of Object.entries(CAMPOS)) for (const codigo of Object.keys(defs)) if (Object.hasOwn(PADRAO[entidade], codigo)) throw new Error(`bitrix-falso: o código ${codigo} de ${entidade} colide com um campo padrão.`);

// ---------- valor de um campo UF_ como o Bitrix24 devolve ----------
// O registro guarda o formato de crm.*.get: campo sem valor é "" (sim/não é "0"; arquivo sem valor nem aparece);
// vários valores: lista vazia — só a lista de itens nunca gravada é false. Em crm.*.list o campo vazio destes tipos vem null:
const NULO_NA_LISTAGEM = new Set(['texto', 'texto longo', 'lista', 'dinheiro', 'inteiro', 'número', 'funcionário']);
const ufInicial = (c) => (c.varios ? (c.tipo === 'lista' ? false : []) : c.tipo === 'sim/não' ? '0' : '');
function ufUm(c, v, novoAnexo) {
  const ruim = () => new Recusa(`${c.nome}: valor inválido para o tipo ${TIPO_REST[c.tipo]}`);
  switch (c.tipo) {
    case 'texto': case 'texto longo':
      if (objeto(v) || Array.isArray(v)) throw ruim();
      return String(v);
    case 'lista': { const id = String(v); if (!c.ids.has(id)) throw new Recusa(`${c.nome}: o item ${id.slice(0, 40)} não existe na lista`); return id; }
    case 'dinheiro': { const m = /^(-?\d+(?:\.\d+)?)(?:\|([A-Z]{3}))?$/.exec(String(v).trim()); if (!m) throw ruim(); return `${Number(m[1])}|${m[2] || 'BRL'}`; }
    case 'inteiro': { const n = Number(v); if (typeof v === 'boolean' || !Number.isFinite(n)) throw ruim(); return String(Math.trunc(n)); }
    case 'número': { const n = Number(v); if (typeof v === 'boolean' || !Number.isFinite(n)) throw ruim(); return String(n); }
    case 'data': { const d = dia(String(v)); if (!d) throw ruim(); return `${d}T03:00:00+03:00`; }
    case 'data e hora': { const t = instanteDe(v); if (t === null) throw ruim(); return fuso3(t); }
    case 'sim/não': return v === true || v === 1 || v === '1' || v === 'Y' ? '1' : '0';
    case 'funcionário': { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw ruim(); return String(n); }
    case 'arquivo': {
      if (!objeto(v) || !Array.isArray(v.fileData) || typeof v.fileData[1] !== 'string' || !v.fileData[1]) throw ruim();
      const id = novoAnexo();
      return { id, showUrl: `/bitrix/components/bitrix/crm.deal.show/show_file.php?fileId=${id}`, downloadUrl: `/bitrix/components/bitrix/crm.deal.show/show_file.php?fileId=${id}&download=Y` };
    }
    default: throw ruim();
  }
}
// Campo de arquivo: { fileData: [nome, base64] } põe ou troca; { id, remove: 'Y' } tira o arquivo desse id; "" e null não mexem.
// Devolve FICA quando o valor guardado não muda e undefined quando o arquivo sai (a chave some do registro).
const FICA = Symbol('o campo fica como está');
function ufArquivo(c, v, atual, novoAnexo, criando) {
  if (objeto(v) && 'fileData' in v) return ufUm(c, v, novoAnexo);
  if (objeto(v) && String(v.remove).toUpperCase() === 'Y') return atual && Number(v.id) === Number(atual.id) ? undefined : FICA;
  if (vazio(v) && criando) return FICA;
  if (vazio(v)) throw new Recusa(`${c.nome}: "" não limpa campo de arquivo (o Bitrix24 ignora e o arquivo fica); mande { id, remove: 'Y' }`, 'FALSO_ARQUIVO_NAO_LIMPA');
  throw new Recusa(`${c.nome}: valor inválido para o tipo file`);
}
function ufGuardar(c, v, novoAnexo, atual, criando) {
  if (c.tipo === 'arquivo' && !c.varios) return ufArquivo(c, v, atual, novoAnexo, criando);
  if (c.varios) {
    const l = (Array.isArray(v) ? v : vazio(v) ? [] : [v]).filter((x) => !vazio(x)).map((x) => ufUm(c, x, novoAnexo));
    return c.tipo === 'lista' ? l.map(Number) : l;          // lista de vários itens volta com os ids em número
  }
  if (Array.isArray(v)) throw new Recusa(`${c.nome}: o campo aceita um valor só`);
  if (vazio(v)) return ufInicial(c);
  return ufUm(c, v, novoAnexo);
}

// ---------- filtro, ordem e seleção das listagens ----------
const OPERADORES = ['>=', '<=', '!=', '<>', '!%', '=%', '!@', '=', '!', '>', '<', '%', '@'];
const FAIXA = new Set(['>', '>=', '<', '<=']);
const verdadeiro = (v) => v === true || v === 1 || v === '1' || v === 'Y';
const numero = (v) => { const n = Number(String(v).split('|')[0]); return Number.isNaN(n) ? null : n; };
// Valor posto em forma comparável; null = sem valor.
function chaveDe(tipo, v) {
  if (tipo === 'bool' || tipo === 'sn') return verdadeiro(v) ? 1 : 0;
  if (vazio(v)) return null;
  if (tipo === 'num' || tipo === 'dinheiro') return numero(v);
  if (tipo === 'data') return dia(String(v)) || null;
  if (tipo === 'instante' || tipo === 'momento') return instanteDe(v);
  return String(v).toLowerCase();
}
function criterios(filtro, tipoDe) {
  if (filtro === undefined || filtro === null) return [];
  if (!objeto(filtro)) throw new Recusa('Parameter "filter" must be array.');
  return Object.entries(filtro).map(([chave, valor]) => {
    const op = OPERADORES.find((o) => chave.startsWith(o)) || '', campo = chave.slice(op.length), tipo = tipoDe(campo);
    if (!tipo) throw new Recusa(`filtro com campo desconhecido: ${chave.slice(0, 60)}`, 'FALSO_CAMPO_DESCONHECIDO');
    // Nos casos abaixo o Bitrix24 de verdade responde sem erro, mas com a lista errada (conferido no portal).
    if (Array.isArray(valor) && !valor.length) throw new Recusa(`filtro ${chave.slice(0, 60)} com lista vazia: o Bitrix24 ignora a condição e devolve tudo`, 'FALSO_FILTRO_VAZIO');
    if (valor === '' && (op === '' || op === '=')) throw new Recusa(`filtro ${chave.slice(0, 60)} com "": o Bitrix24 ignora a condição e devolve tudo; para campo vazio use false`, 'FALSO_FILTRO_VAZIO');
    if (tipo === 'momento' && [].concat(valor).some((x) => x instanceof Date || (typeof x === 'string' && x.trim().length > 10 && TEM_FUSO.test(x.trim())))) throw new Recusa(`filtro ${chave.slice(0, 60)}: valor com fuso em campo de data e hora do projeto — o Bitrix24 não acha nada; escreva a hora de Brasília sem fuso (AAAA-MM-DDTHH:MM:SS)`, 'FALSO_FILTRO_FUSO');
    if (tipo === 'instante' && [].concat(valor).some((x) => typeof x === 'string' && !!dia(x.trim()) && !(x.trim().length > 10 && TEM_FUSO.test(x.trim())))) throw new Recusa(`filtro ${chave.slice(0, 60)}: dia ou hora sem fuso em campo padrão de data e hora — o Bitrix24 não lê como hora de Brasília; escreva o instante com fuso (AAAA-MM-DDTHH:MM:SS-03:00) ou filtre por bx.negocios()/bx.empresas(), que acertam sozinhos`, 'FALSO_FILTRO_SEM_FUSO');
    if (tipo === 'dinheiro' && FAIXA.has(op)) throw new Recusa(`filtro ${chave.slice(0, 60)}: o Bitrix24 compara campo de dinheiro como texto; filtre o valor no código`, 'FALSO_FILTRO_DINHEIRO');
    return { campo, op, tipo, valor };
  });
}
function compara(tipo, guardado, c) {
  const a = chaveDe(tipo, guardado), ehId = tipo === 'num' && /_ID$/.test(c.campo);   // negócio sem contato casa com CONTACT_ID: 0
  const semValor = a === null || (ehId && a === 0);
  const igual = (v) => { const b = chaveDe(tipo, v); return b === null || (ehId && b === 0) ? semValor : a === b; };
  const algumIgual = () => (Array.isArray(c.valor) ? c.valor.some(igual) : igual(c.valor));
  const contem = () => a !== null && String(guardado).toLowerCase().includes(String(c.valor).toLowerCase());
  switch (c.op) {
    case '': case '=': case '@': return algumIgual();
    case '!': case '!=': case '<>': case '!@': return !algumIgual();
    case '%': return contem();
    case '!%': return !contem();
    case '=%': return a !== null && new RegExp(`^${String(c.valor).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 'i').test(String(guardado));
    default: {
      const b = chaveDe(tipo, c.valor);
      if (a === null || b === null) return false;
      return c.op === '>' ? a > b : c.op === '>=' ? a >= b : c.op === '<' ? a < b : a <= b;
    }
  }
}
// Campo com vários valores casa se algum valor casa (e a negação, se nenhum casa).
function casa(registro, c) {
  const v = registro[c.campo];
  if (!Array.isArray(v) || !v.length) return compara(c.tipo, Array.isArray(v) ? null : v, c);
  const nega = c.op.startsWith('!') || c.op === '<>';
  return nega ? v.every((x) => compara(c.tipo, x, c)) : v.some((x) => compara(c.tipo, x, c));
}
function ordenar(l, ordem, tipoDe) {
  const chaves = objeto(ordem) ? Object.entries(ordem).filter(([campo]) => tipoDe(campo)) : [];
  if (!chaves.length) chaves.push(['ID', 'ASC']);
  const regras = chaves.map(([campo, sentido]) => ({ campo, tipo: tipoDe(campo), fator: String(sentido).toUpperCase() === 'DESC' ? -1 : 1 }));
  return l.sort((x, y) => {
    for (const r of regras) {
      const a = chaveDe(r.tipo, Array.isArray(x[r.campo]) ? x[r.campo][0] : x[r.campo]), b = chaveDe(r.tipo, Array.isArray(y[r.campo]) ? y[r.campo][0] : y[r.campo]);
      if (a === b) continue;
      if (a === null) return -r.fator;
      if (b === null) return r.fator;
      return (a < b ? -1 : 1) * r.fator;
    }
    return Number(x.ID) - Number(y.ID);
  });
}
// A consulta de um comando do batch (filter[>=DATE_CREATE]=…&select[0]=ID), lida como o PHP do Bitrix24 lê: tudo vira texto;
// chaves 0, 1, 2… seguidas viram lista.
function lerConsulta(texto) {
  const raiz = {};
  for (const par of String(texto || '').split('&')) {
    if (!par) continue;
    const i = par.indexOf('='), chave = decodeURIComponent((i < 0 ? par : par.slice(0, i)).replace(/\+/g, ' ')), valor = i < 0 ? '' : decodeURIComponent(par.slice(i + 1).replace(/\+/g, ' '));
    const m = /^([^[\]]+)((?:\[[^\]]*\])*)$/.exec(chave);
    if (!m) throw new Recusa(`batch: parâmetro mal escrito (${chave.slice(0, 60)})`);
    const caminho = [m[1], ...[...m[2].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1])];
    let o = raiz;
    caminho.forEach((k, j) => {
      if (j === caminho.length - 1) { o[k] = valor; return; }
      if (!objeto(o[k])) o[k] = {};
      o = o[k];
    });
  }
  const listas = (v) => {
    if (!objeto(v)) return v;
    const chaves = Object.keys(v);
    for (const k of chaves) v[k] = listas(v[k]);
    return chaves.length && chaves.every((k, i) => k === String(i)) ? chaves.map((k) => v[k]) : v;
  };
  return listas(raiz);
}
function paginar(l, inicio, projetar) {
  const semTotal = Number(inicio) === -1, de = semTotal ? 0 : Math.max(0, Math.trunc(Number(inicio)) || 0);
  const r = { result: l.slice(de, de + PAGINA).map(projetar) };
  if (!semTotal) { if (de + PAGINA < l.length) r.next = de + PAGINA; r.total = l.length; }
  return r;
}

function criar({ relogio = () => new Date() } = {}) {
  const agoraMs = () => relogio().getTime();
  const agora = () => fuso3(agoraMs());
  const hojeUf = () => `${agora().slice(0, 10)}T03:00:00+03:00`;
  const WEBHOOK = '1';                          // o usuário dono do webhook de mentira
  const seq = { negocio: 1000, empresa: 500, contato: 20000, comentario: 30000, disco: 40000, tarefa: 50000, anexo: 60000, multi: 70000, etapa: 800 };
  const novoAnexo = () => ++seq.anexo;

  const usuarios = new Bitrix.MapaDeIds(), negocios = new Bitrix.MapaDeIds(), contatos = new Bitrix.MapaDeIds(), empresas = new Bitrix.MapaDeIds();
  const comentarios = new Bitrix.MapaDeIds(), pastas = new Bitrix.MapaDeIds(), arquivos = new Bitrix.MapaDeIds(), tarefas = new Bitrix.MapaDeIds();
  const lixo = new Bitrix.MapaDeIds();            // arquivos e pastas na lixeira do Drive
  const chamadas = [], falhas = [];
  let mexidas = 0;                              // mudanças (pela rede ou pelos ajudantes): o cliente descarta o que guardou (bx.gravacoes)
  const TABELA = { negocio: negocios, contato: contatos, empresa: empresas };

  const tipoDe = (entidade) => (campo) => (Object.hasOwn(PADRAO[entidade], campo) ? PADRAO[entidade][campo][0] : UF[entidade].has(campo) ? COMPARA[UF[entidade].get(campo).tipo] : null);
  const idDaLista = (entidade) => (codigo, nome) => {
    const i = UF[entidade].get(dx(codigo)).itens.find((x) => x.nome === nome);
    if (!i) throw new Error(`falso: "${nome}" não está na lista ${codigo}.`);
    return i.id;
  };

  // ---------- registros do CRM (negócio, contato, empresa) ----------
  function novoRegistro(entidade) {
    const id = ++seq[entidade], quando = agora(), r = { ID: String(id) };
    for (const [campo, [, inicial]] of Object.entries(PADRAO[entidade])) if (campo !== 'ID') r[campo] = inicial === undefined ? null : inicial;
    Object.assign(r, { DATE_CREATE: quando, DATE_MODIFY: quando, ASSIGNED_BY_ID: WEBHOOK, CREATED_BY_ID: WEBHOOK, MODIFY_BY_ID: WEBHOOK, LAST_ACTIVITY_TIME: quando, LAST_ACTIVITY_BY: WEBHOOK });
    for (const c of UF[entidade].values()) if (c.tipo !== 'arquivo' || c.varios) r[c.nome] = ufInicial(c);
    return r;
  }
  function padraoGuardar(entidade, campo, v) {
    const tipo = PADRAO[entidade][campo][0];
    if (tipo === 'num') {
      if (vazio(v) || (/_ID$/.test(campo) && Number(v) === 0)) return PADRAO[entidade][campo][1] ?? null;     // sem empresa, sem contato: null
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Recusa(`${campo}: valor inválido`);
      return campo === 'OPPORTUNITY' || campo === 'TAX_VALUE' || campo === 'REVENUE' ? n.toFixed(2) : String(Math.trunc(n));
    }
    if (tipo === 'sn') return v === true || v === 1 || v === '1' || v === 'Y' ? 'Y' : 'N';
    if (tipo === 'data') { if (vazio(v)) return ''; const d = dia(String(v)); if (!d) throw new Recusa(`${campo}: data inválida`); return `${d}T03:00:00+03:00`; }
    if (tipo === 'instante') { if (vazio(v)) return null; const t = instanteDe(v); if (t === null) throw new Recusa(`${campo}: data inválida`); return fuso3(t); }
    return vazio(v) ? PADRAO[entidade][campo][1] ?? null : String(v);
  }
  // `livre`: gravação pelos ajudantes de teste (f.novo, f.contato…), que podem acertar também os campos calculados (DATE_CREATE…).
  function gravar(entidade, r, fields, livre, criando) {
    if (!objeto(fields)) throw new Recusa('Parameter "fields" must be array.');
    for (const [campo, v] of Object.entries(fields)) {
      if (v === undefined || campo === 'ID') continue;
      if (UF[entidade].has(campo)) { const valor = ufGuardar(UF[entidade].get(campo), v, novoAnexo, r[campo], criando); if (valor === undefined) delete r[campo]; else if (valor !== FICA) r[campo] = valor; }
      else if (entidade !== 'negocio' && MULTI.includes(campo)) multi(r, campo, v);
      else if (!Object.hasOwn(PADRAO[entidade], campo)) {
        if (campo === 'CONTACT_IDS' && entidade === 'negocio') r.CONTACT_ID = padraoGuardar(entidade, 'CONTACT_ID', [].concat(v)[0]);
        else throw new Recusa(`gravação com campo desconhecido: ${campo.slice(0, 60)}`, 'FALSO_CAMPO_DESCONHECIDO');
      } else if (livre || GRAVAVEL[entidade].has(campo)) r[campo] = padraoGuardar(entidade, campo, v);
    }
  }
  function multi(r, campo, v) {
    const atuais = Array.isArray(r[campo]) ? r[campo] : [];
    for (const item of [].concat(v || [])) {
      if (!objeto(item)) continue;
      const ja = item.ID ? atuais.find((x) => x.ID === String(item.ID)) : null;
      if (ja && (item.DELETE === 'Y' || vazio(item.VALUE))) atuais.splice(atuais.indexOf(ja), 1);
      else if (ja) Object.assign(ja, { VALUE: String(item.VALUE), VALUE_TYPE: item.VALUE_TYPE || ja.VALUE_TYPE });
      else if (!vazio(item.VALUE)) atuais.push({ ID: String(++seq.multi), VALUE_TYPE: String(item.VALUE_TYPE || 'WORK'), VALUE: String(item.VALUE), TYPE_ID: campo });
    }
    if (atuais.length) r[campo] = atuais; else delete r[campo];
    if (campo === 'PHONE') r.HAS_PHONE = atuais.length ? 'Y' : 'N';
    if (campo === 'EMAIL') r.HAS_EMAIL = atuais.length ? 'Y' : 'N';
  }
  // A etapa manda em STAGE_SEMANTIC_ID e CLOSED, como no Bitrix24.
  function porEtapa(d, anterior) {
    const e = ETAPA.get(d.STAGE_ID);
    if (!e || e.cat !== Number(d.CATEGORY_ID)) throw new Recusa(`STAGE_ID ${String(d.STAGE_ID).slice(0, 40)} não é uma etapa do funil ${d.CATEGORY_ID}`, 'FALSO_ETAPA_DE_OUTRO_FUNIL');
    const ganhouAgora = e.tipo === 'G' && d.STAGE_SEMANTIC_ID !== SEMANTICA.G;
    d.STAGE_SEMANTIC_ID = SEMANTICA[e.tipo];
    d.CLOSED = e.tipo === 'A' ? 'N' : 'Y';
    if (anterior !== undefined && anterior !== d.STAGE_ID) { d.PREVIOUS_STAGE_ID = anterior; d.MOVED_TIME = agora(); d.MOVED_BY_ID = WEBHOOK; d.IS_NEW = 'N'; if (e.tipo !== 'A') d.CLOSEDATE = hojeUf(); }
    // "Cliente que volta": o Bitrix24 marca o negócio de quem já tem outro negócio ganho — ao gravar o negócio e, nos outros
    // negócios do mesmo cliente, no instante em que um deles é ganho (conferido no portal).
    const outros = doMesmoCliente(d);
    d.IS_RETURN_CUSTOMER = outros.some((o) => o.STAGE_SEMANTIC_ID === SEMANTICA.G) ? 'Y' : 'N';
    if (ganhouAgora) for (const o of outros) o.IS_RETURN_CUSTOMER = 'Y';
  }
  // Os outros negócios do mesmo cliente: a empresa, se o negócio tem uma; senão, o contato.
  function doMesmoCliente(d) {
    const empresa = Number(d.COMPANY_ID) || 0, contato = Number(d.CONTACT_ID) || 0, l = [];
    if (empresa || contato) for (const o of negocios.values()) if (o !== d && (empresa ? Number(o.COMPANY_ID) === empresa : Number(o.CONTACT_ID) === contato)) l.push(o);
    return l;
  }
  function criarNegocio(fields, livre) {
    if (!objeto(fields)) throw new Recusa('Parameter "fields" must be array.');
    const cat = Number(fields.CATEGORY_ID);
    if (!Object.values(IDS.funis).includes(cat)) throw new Recusa(`CATEGORY_ID ${String(fields.CATEGORY_ID).slice(0, 20)} não é um funil do projeto`, 'FALSO_FUNIL_DESCONHECIDO');
    const d = novoRegistro('negocio');
    Object.assign(d, { CATEGORY_ID: String(cat), STAGE_ID: ETAPAS[FUNIS.find((f) => IDS.funis[f] === cat)][0].id, BEGINDATE: hojeUf(), CLOSEDATE: `${fuso3(agoraMs() + 7 * 86400000).slice(0, 10)}T03:00:00+03:00`, MOVED_BY_ID: WEBHOOK, MOVED_TIME: d.DATE_CREATE });
    const { CATEGORY_ID: _c, ...resto } = fields;
    gravar('negocio', d, resto, livre, true);
    porEtapa(d);
    if (livre && !fields.DATE_MODIFY && fields.DATE_CREATE) d.DATE_MODIFY = d.DATE_CREATE;
    if (livre && !fields.MOVED_TIME && fields.DATE_CREATE) d.MOVED_TIME = d.DATE_CREATE;
    negocios.set(d.ID, d);
    return Number(d.ID);
  }
  function mudarRegistro(entidade, id, fields) {
    const r = TABELA[entidade].get(id);
    if (!r) throw naoAchado();
    const copia = structuredClone(r), etapaAntes = r.STAGE_ID;
    if (objeto(fields) && 'CATEGORY_ID' in fields && entidade === 'negocio' && Number(fields.CATEGORY_ID) !== Number(r.CATEGORY_ID)) throw new Recusa('crm.deal.update não muda o negócio de funil', 'FALSO_MUDANCA_DE_FUNIL');
    const { CATEGORY_ID: _c, ...resto } = objeto(fields) ? fields : {};
    try {
      gravar(entidade, r, objeto(fields) ? resto : fields, false, false);
      if (entidade === 'negocio') porEtapa(r, etapaAntes);
    } catch (e) { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, copia); throw e; }
    Object.assign(r, { DATE_MODIFY: agora(), MODIFY_BY_ID: WEBHOOK });
    return true;
  }
  function listar(entidade, p) {
    const tipo = tipoDe(entidade), crit = criterios(p.filter, tipo), l = [];
    for (const r of TABELA[entidade].values()) if (crit.every((c) => casa(r, c))) l.push(r);
    ordenar(l, p.order, tipo);
    const sel = Array.isArray(p.select) && p.select.length ? new Set(p.select) : null, tudo = !sel || sel.has('*'), ufs = !!sel && sel.has('UF_*');
    // Sem select vêm os campos padrão; UF_ só com "UF_*" ou pelo nome; telefone e e-mail só pelo nome. O ID vem sempre.
    return paginar(l, p.start, (r) => {
      const o = {};
      for (const k of Object.keys(PADRAO[entidade])) if (k === 'ID' || tudo || sel.has(k)) o[k] = entidade === 'negocio' && OITO_CASAS.has(k) ? Number(r[k]).toFixed(8) : r[k];
      for (const c of UF[entidade].values()) {
        if (!ufs && !(sel && sel.has(c.nome))) continue;
        const v = r[c.nome];
        o[c.nome] = v === undefined ? null : v === '' && NULO_NA_LISTAGEM.has(c.tipo) ? null : v;
      }
      for (const k of MULTI) if (sel && sel.has(k) && r[k] !== undefined) o[k] = r[k];
      return o;
    });
  }
  const crm = (entidade, nome) => ({
    [`crm.${nome}.list`]: (p) => listar(entidade, p),
    [`crm.${nome}.get`]: (p) => { const r = TABELA[entidade].get(p.id ?? p.ID); if (!r) throw naoAchado(); return { result: r }; },
    [`crm.${nome}.update`]: (p) => ({ result: mudarRegistro(entidade, p.id ?? p.ID, p.fields) }),
    [`crm.${nome}.delete`]: (p) => { if (!TABELA[entidade].delete(p.id ?? p.ID)) throw naoAchado(); if (entidade === 'negocio') for (const [id, c] of comentarios) if (Number(c.ENTITY_ID) === Number(p.id ?? p.ID)) comentarios.delete(id); return { result: true }; },
    [`crm.${nome}.userfield.list`]: (p) => {
      const tipo = objeto(p.filter) ? p.filter.USER_TYPE_ID : undefined;
      const l = [...UF[entidade].values()].filter((c) => !tipo || TIPO_REST[c.tipo] === tipo).map((c) => ({
        ID: c.id, ENTITY_ID: `CRM_${nome.toUpperCase()}`, FIELD_NAME: c.nome, USER_TYPE_ID: TIPO_REST[c.tipo], XML_ID: c.codigo.startsWith('UF_') ? null : `DX_${c.codigo}`, SORT: '100', MULTIPLE: c.varios ? 'Y' : 'N',
        MANDATORY: 'N', SHOW_FILTER: 'N', SHOW_IN_LIST: 'Y', EDIT_IN_LIST: 'Y', IS_SEARCHABLE: 'N', SETTINGS: CONFIGURACAO[c.tipo](),
        ...(c.tipo === 'lista' ? { LIST: c.itens.map((x, j) => ({ ID: x.id, SORT: String((j + 1) * 10), VALUE: x.nome, DEF: 'N', XML_ID: `DX_${c.codigo}_${j + 1}` })) } : {}),
      }));
      return { result: l, total: l.length };          // este método devolve todos de uma vez, sem páginas
    },
  });
  function criarSimples(entidade, fields, livre) {
    const r = novoRegistro(entidade);
    gravar(entidade, r, fields, livre, true);
    TABELA[entidade].set(r.ID, r);
    return Number(r.ID);
  }

  // ---------- usuários ----------
  function usuario({ id, nome, cargo = '', ativo = true, email } = {}) {
    mexidas++;
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) throw new Error('falso: f.usuario precisa de um id numérico.');
    const [primeiro, ...resto] = String(nome || `Usuário ${n}`).trim().split(/\s+/);
    // Como no Bitrix24: nome do meio e cargo vazios nem aparecem na resposta.
    usuarios.set(n, { ID: String(n), XML_ID: String(90000000 + n), ACTIVE: !!ativo, NAME: primeiro, LAST_NAME: resto.join(' '), EMAIL: email || `usuario${n}@falso.invalid`, LAST_LOGIN: agora(), DATE_REGISTER: hojeUf(),
      TIME_ZONE: 'America/Sao_Paulo', IS_ONLINE: 'N', TIMESTAMP_X: {}, LAST_ACTIVITY_DATE: {}, PERSONAL_GENDER: '', PERSONAL_BIRTHDAY: '', ...(String(cargo || '').trim() ? { WORK_POSITION: String(cargo).trim() } : {}),
      UF_EMPLOYMENT_DATE: '', UF_DEPARTMENT: [1], USER_TYPE: 'employee' });
    bx.limparCache();                           // o cliente guarda a lista de usuários por 5 min; quem acabou de entrar tem de aparecer
    return n;
  }
  const TIPO_USUARIO = (campo) => (campo === 'ID' ? 'num' : campo === 'ACTIVE' ? 'bool' : ['NAME', 'LAST_NAME', 'SECOND_NAME', 'EMAIL', 'WORK_POSITION', 'USER_TYPE'].includes(campo) ? 'texto' : null);
  function usuariosGet(p) {
    const filtro = { ...(objeto(p.FILTER) ? p.FILTER : {}), ...(objeto(p.filter) ? p.filter : {}) };
    for (const k of ['ID', 'ACTIVE', 'NAME', 'LAST_NAME', 'EMAIL', 'WORK_POSITION', 'USER_TYPE']) if (k in p) filtro[k] = p[k];
    const crit = criterios(filtro, TIPO_USUARIO), l = [...usuarios.values()].filter((u) => crit.every((c) => casa(u, c)));
    const campo = TIPO_USUARIO(String(p.sort || p.SORT || 'ID')) ? String(p.sort || p.SORT || 'ID') : 'ID';
    ordenar(l, { [campo]: p.order || p.ORDER || 'ASC' }, TIPO_USUARIO);
    return l.length ? paginar(l, p.start, (u) => u) : { result: [] };      // sem ninguém, a resposta vem sem total
  }

  // ---------- Drive ----------
  // Guardado como o Bitrix24 devolve em get/getchildren: tudo em texto. A ordem das chaves é a de lá.
  const RAIZ = IDS.drive.armazenamento;         // a pasta-raiz do armazenamento: a mãe da pasta DEXSATA
  const discoBase = (id, nome, pai, tipo, quando, meio) => ({ ID: String(id), NAME: nome, CODE: null, STORAGE_ID: String(IDS.drive.armazenamento), TYPE: tipo, ...(tipo === 'folder' ? { REAL_OBJECT_ID: String(id) } : {}),
    PARENT_ID: pai === null ? null : String(pai), DELETED_TYPE: '0', ...meio, CREATE_TIME: quando, UPDATE_TIME: quando, DELETE_TIME: null, CREATED_BY: pai === null ? null : WEBHOOK, UPDATED_BY: pai === null ? null : WEBHOOK, DELETED_BY: '0' });
  function porPasta(id, nome, pai, quando = agora()) {
    const f = { ...discoBase(id, nome, pai, 'folder', quando), DETAIL_URL: `https://falso.invalid/docs/path/${encodeURIComponent(nome)}/` };
    pastas.set(id, f);
    return f;
  }
  porPasta(RAIZ, 'Drive da empresa', null);
  porPasta(IDS.drive.DEXSATA, 'DEXSATA', RAIZ);
  for (const nome of ['Clientes', 'Acervo', 'Materiais do portal']) porPasta(IDS.drive[nome], nome, IDS.drive.DEXSATA);
  for (const nome of ['Jurisprudências', 'Modelos de peça']) porPasta(IDS.drive[nome], nome, IDS.drive.Acervo);
  function irmaos(pai) {
    const n = Number(pai), l = [];
    for (const f of pastas.values()) if (Number(f.PARENT_ID) === n) l.push(f);
    for (const f of arquivos.values()) if (Number(f.PARENT_ID) === n) l.push(f);
    return l;
  }
  const semDisco = (id) => new Recusa(`Could not find entity with id '${String(id).slice(0, 20)}'.`, 'ERROR_NOT_FOUND');
  const exigePasta = (id) => { const f = pastas.get(id); if (!f) throw semDisco(id); return f; };
  // Quem está na lixeira ainda responde a get (com DELETED_TYPE "3").
  const noLixo = (id, tipo) => { const f = lixo.get(id); return f && f.TYPE === tipo ? f : null; };
  const exigeArquivo = (id) => { const f = arquivos.get(id) || noLixo(id, 'file'); if (!f) throw semDisco(id); return f; };
  // Na resposta de quem acabou de criar, os ids vêm em número e o "apagado" vem 0 e null; lido depois, vem tudo em texto.
  const recemCriado = (f) => ({ ...f, ID: Number(f.ID), ...(f.TYPE === 'folder' ? { REAL_OBJECT_ID: Number(f.REAL_OBJECT_ID) } : { GLOBAL_CONTENT_VERSION: Number(f.GLOBAL_CONTENT_VERSION), FILE_ID: Number(f.FILE_ID) }), DELETED_TYPE: 0, DELETED_BY: null });
  function nomeUnico(pai, nome) {
    const usados = new Set(irmaos(pai).map((f) => f.NAME));
    if (!usados.has(nome)) return nome;
    const ponto = nome.lastIndexOf('.'), raiz = ponto > 0 ? nome.slice(0, ponto) : nome, ext = ponto > 0 ? nome.slice(ponto) : '';
    for (let n = 1; ; n++) if (!usados.has(`${raiz} (${n})${ext}`)) return `${raiz} (${n})${ext}`;
  }
  function novaPasta(paiId, nome, quando) {
    const pai = exigePasta(paiId), limpo = String(nome ?? '').trim();
    if (!limpo) throw new Recusa('Required parameter NAME is not set', 'ERROR_ARGUMENT');
    if (irmaos(pai.ID).some((f) => f.NAME === limpo)) throw new Recusa('Já existe uma pasta com este nome. (DISK_OBJ_22000).', 'DISK_OBJ_22000');
    return porPasta(++seq.disco, limpo, Number(pai.ID), quando);
  }
  function novoArquivo(pastaId, nome, bytes, { em, unico = true } = {}) {
    const pai = exigePasta(pastaId), limpo = String(nome ?? '').trim();
    if (!limpo) throw new Recusa('Required parameter NAME is not set', 'ERROR_ARGUMENT');
    if (!unico && irmaos(pai.ID).some((f) => f.NAME === limpo)) throw new Recusa('File with such name already exists', 'DISK_OBJ_22000');
    const id = ++seq.disco, quando = em ? fuso3(instanteDe(em) ?? agoraMs()) : agora();
    const f = { ...discoBase(id, nomeUnico(pai.ID, limpo), Number(pai.ID), 'file', quando, { GLOBAL_CONTENT_VERSION: '1', FILE_ID: String(id + 100000), SIZE: String(bytes.length) }),
      DOWNLOAD_URL: `${BASE}download/?token=disk%7C${id}`, DETAIL_URL: `https://falso.invalid/docs/file/${id}/` };
    Object.defineProperty(f, 'bytes', { value: bytes, enumerable: false, writable: true });   // o conteúdo fica à mão dos testes, fora do JSON
    arquivos.set(id, f);
    return f;
  }
  function paraOLixo(f) {
    (f.TYPE === 'file' ? arquivos : pastas).delete(f.ID);
    Object.assign(f, { DELETED_TYPE: '3', DELETE_TIME: agora(), DELETED_BY: WEBHOOK });
    lixo.set(f.ID, f);
    if (f.TYPE === 'folder') for (const filho of irmaos(f.ID)) paraOLixo(filho);
  }
  // Mandar para a lixeira o que já está lá dá certo de novo; só na primeira vez o DELETED_TYPE da resposta vem em número.
  function marcarApagado(f) {
    if (f.DELETED_TYPE !== '0') return f;
    paraOLixo(f);
    return { ...f, DELETED_TYPE: 3 };
  }
  function apagarArvore(id) {
    for (const filho of irmaos(id)) { if (filho.TYPE === 'folder') apagarArvore(filho.ID); else arquivos.delete(filho.ID); }
    for (const [lid, l] of lixo) if (Number(l.PARENT_ID) === Number(id)) lixo.delete(lid);
    pastas.delete(id);
  }
  const TIPO_DISCO = (campo) => (['NAME', 'TYPE', 'CODE'].includes(campo) ? 'texto' : ['ID', 'PARENT_ID', 'STORAGE_ID', 'SIZE', 'CREATED_BY'].includes(campo) ? 'num' : ['CREATE_TIME', 'UPDATE_TIME'].includes(campo) ? 'instante' : null);

  // ---------- tarefas ----------
  // As tarefas respondem no fuso de quem chama (o usuário do webhook, em Brasília), não no do portal como o CRM.
  const fusoBr = (ms) => `${new Date(ms - FUSO).toISOString().slice(0, 19)}-03:00`;
  const agoraBr = () => fusoBr(agoraMs());
  const pessoaDaTarefa = (id) => { const u = usuarios.get(id); return { id: String(id), name: u ? [u.NAME, u.LAST_NAME].filter(Boolean).join(' ') : '', link: `/company/personal/user/${id}/`, icon: '/bitrix/images/tasks/default_avatar.png', workPosition: (u && u.WORK_POSITION) || null }; };
  const acoesDaTarefa = (t) => { const aberta = t.status !== '5'; return { accept: false, decline: false, complete: aberta, approve: false, disapprove: false, start: aberta, pause: false, delegate: aberta, remove: true, edit: true, defer: aberta, renew: !aberta, create: true,
    changeDeadline: true, checklistAddItems: true, addFavorite: true, deleteFavorite: false, rate: true, take: false, 'edit.originator': false, 'checklist.reorder': true, 'elapsedtime.add': true, 'dayplan.timer.toggle': false, 'edit.plan': true,
    'checklist.add': true, 'favorite.add': true, 'favorite.delete': false }; };
  const arvoreVazia = () => ({ nodeId: 0, fields: { id: null, copiedId: null, entityId: null, userId: Number(WEBHOOK), createdBy: null, parentId: null, title: '', sortIndex: null, displaySortIndex: '', isComplete: false, isImportant: false, completedCount: 0, members: [], attachments: [], nodeId: null }, action: [], descendants: [] });
  function tarefaNova(id) {
    const quando = agoraBr();
    return { id: String(id), parentId: null, title: '', description: '', mark: null, priority: '1', multitask: 'N', notViewed: 'N', replicate: 'N', stageId: '0', sprintId: null, backlogId: null, createdBy: WEBHOOK, createdDate: quando, responsibleId: '',
      changedBy: WEBHOOK, changedDate: quando, statusChangedBy: null, closedBy: null, closedDate: null, activityDate: quando, dateStart: null, deadline: null, startDatePlan: null, endDatePlan: null,
      guid: `{00000000-0000-4000-8000-${String(id).padStart(12, '0')}}`, xmlId: null, commentsCount: null, serviceCommentsCount: null, allowChangeDeadline: 'N', allowTimeTracking: 'N', taskControl: 'N', addInReport: 'N', forkedByTemplateId: null,
      timeEstimate: '0', timeSpentInLogs: null, matchWorkTime: 'N', forumTopicId: null, forumId: null, siteId: 's1', subordinate: 'N', exchangeModified: null, exchangeId: null, outlookVersion: '1', viewedDate: null, sorting: null, durationFact: null,
      isMuted: 'N', isPinned: 'N', isPinnedInGroup: 'N', flowId: null, chatId: id + 100000, descriptionInBbcode: 'Y', status: '2', statusChangedDate: quando, durationPlan: null, durationType: 'days', favorite: 'N', groupId: '0', auditors: [], accomplices: [],
      checklist: [], group: [], creator: null, responsible: null, accomplicesData: [], auditorsData: [], newCommentsCount: 0, action: null, checkListTree: arvoreVazia(), checkListCanAdd: true, ufCrmTask: [] };
  }
  // As recusas de tarefa vêm todas com HTTP 400 e código "0" (apagar a que não existe: "1048582"); o texto é o do portal.
  const NAO_PERMITIDA = 'Esta atividade não é permitida.';
  const exigeTarefa = (id, descricao = NAO_PERMITIDA, codigo = '0') => { const t = tarefas.get(id); if (!t) throw new Recusa(descricao, codigo); return t; };
  const GRAVA_TAREFA = { TITLE: 'title', DESCRIPTION: 'description', RESPONSIBLE_ID: 'responsibleId', DEADLINE: 'deadline', UF_CRM_TASK: 'ufCrmTask', PRIORITY: 'priority', GROUP_ID: 'groupId', CREATED_BY: 'createdBy', ALLOW_CHANGE_DEADLINE: 'allowChangeDeadline', TASK_CONTROL: 'taskControl', START_DATE_PLAN: 'startDatePlan', END_DATE_PLAN: 'endDatePlan', ACCOMPLICES: 'accomplices', AUDITORS: 'auditors', TAGS: 'tags', PARENT_ID: 'parentId' };
  const chaveDaTarefa = (k) => GRAVA_TAREFA[k] || GRAVA_TAREFA[String(k).replace(/[A-Z]/g, (m) => `_${m}`).toUpperCase()] || null;
  function gravarTarefa(t, fields) {
    if (!objeto(fields)) throw new Recusa('Parameter "fields" must be array.');
    for (const [k, v] of Object.entries(fields)) {
      const chave = chaveDaTarefa(k);
      if (!chave) throw new Recusa(`tarefa com campo desconhecido: ${k.slice(0, 60)}`, 'FALSO_CAMPO_DESCONHECIDO');
      if (chave === 'deadline' || chave === 'startDatePlan' || chave === 'endDatePlan') { const ms = vazio(v) ? null : instanteDe(v); if (!vazio(v) && ms === null) throw new Recusa(`${k}: data inválida`); t[chave] = ms === null ? null : fusoBr(ms); }
      else if (chave === 'ufCrmTask' || chave === 'accomplices' || chave === 'auditors' || chave === 'tags') t[chave] = [].concat(v || []).filter((x) => !vazio(x)).map(String);
      else if (chave === 'responsibleId' || chave === 'createdBy' || chave === 'groupId' || chave === 'priority' || chave === 'parentId') { const n = Number(v); if (!Number.isInteger(n) || n < 0) throw new Recusa(`${k}: valor inválido`); t[chave] = String(n); }
      else t[chave] = String(v ?? '');
    }
    if (!String(t.title || '').trim()) throw new Recusa('Task title is not specified', 'ERROR_CORE');
    if (!Number(t.responsibleId)) throw new Recusa('Responsible person is not specified', 'ERROR_CORE');
    t.changedDate = agoraBr(); t.changedBy = WEBHOOK; t.activityDate = t.changedDate;
  }
  const mexida = (t) => { t.outlookVersion = String(Number(t.outlookVersion) + 1); };
  // Resposta de add, update, complete e de get sem select: a tarefa inteira, mas sem os campos UF_.
  function tarefaInteira(t) {
    const { ufCrmTask: _uf, tags: _tags, ...resto } = t;
    return { ...resto, creator: pessoaDaTarefa(t.createdBy), responsible: pessoaDaTarefa(t.responsibleId), action: acoesDaTarefa(t) };
  }
  // Com select vem só o que foi pedido, mais um punhado de chaves que o Bitrix24 manda sempre (na listagem, só `group`).
  function tarefaEscolhida(t, select, naLista) {
    const pedidas = new Set(['id', ...select.map((k) => (/^UF_/i.test(k) ? k.toLowerCase().replace(/_([a-z])/g, (_, l) => l.toUpperCase()) : chaveDaTarefa(k) || String(k).toLowerCase().replace(/_([a-z])/g, (_, l) => l.toUpperCase())))]);
    const ufs = select.some((k) => /^UF_/i.test(k)), inteira = tarefaInteira(t), o = {};
    for (const k of Object.keys(inteira)) if (pedidas.has(k) && !['creator', 'responsible', 'action', 'group', 'favorite', 'descriptionInBbcode'].includes(k)) o[k] = inteira[k];
    if (ufs) Object.assign(o, { ...(pedidas.has('ufCrmTask') || pedidas.has('uf*') ? { ufCrmTask: t.ufCrmTask } : {}), ufTaskWebdavFiles: null, ufMailMessage: null });
    if (pedidas.has('description')) o.descriptionInBbcode = t.descriptionInBbcode;
    if (!naLista) o.favorite = t.favorite;
    o.group = t.group;
    if (pedidas.has('createdBy')) o.creator = inteira.creator;
    if (pedidas.has('responsibleId')) o.responsible = inteira.responsible;
    if (!naLista) o.action = inteira.action;
    return o;
  }
  const verTarefa = (t, select, naLista) => (Array.isArray(select) && select.length && !select.includes('*') ? tarefaEscolhida(t, select, naLista) : tarefaInteira(t));
  const TIPO_TAREFA = (campo) => ({ ID: 'num', TITLE: 'texto', RESPONSIBLE_ID: 'num', CREATED_BY: 'num', STATUS: 'num', REAL_STATUS: 'num', DEADLINE: 'instante', CREATED_DATE: 'instante', UF_CRM_TASK: 'texto', GROUP_ID: 'num' }[campo] || null);
  const CHAVE_TAREFA = { ID: 'id', TITLE: 'title', RESPONSIBLE_ID: 'responsibleId', CREATED_BY: 'createdBy', STATUS: 'status', REAL_STATUS: 'status', DEADLINE: 'deadline', CREATED_DATE: 'createdDate', UF_CRM_TASK: 'ufCrmTask', GROUP_ID: 'groupId' };

  // ---------- os métodos REST ----------
  const metodos = {
    'server.time': () => ({ result: agora() }),
    'user.current': () => ({ result: usuarios.get(WEBHOOK) || { ID: WEBHOOK, ACTIVE: true, NAME: 'Webhook', LAST_NAME: '', WORK_POSITION: '', USER_TYPE: 'employee' } }),
    'user.get': usuariosGet,
    'crm.status.list': (p) => {
      const entidades = [].concat((objeto(p.filter) && p.filter.ENTITY_ID) || FUNIS.map((f) => `DEAL_STAGE_${IDS.funis[f]}`));
      const l = [];
      for (const funil of FUNIS) {
        if (!entidades.includes(`DEAL_STAGE_${IDS.funis[funil]}`)) continue;
        ETAPAS[funil].forEach((e, i) => l.push({ ID: String(seq.etapa + IDS.funis[funil] * 100 + i), ENTITY_ID: `DEAL_STAGE_${IDS.funis[funil]}`, STATUS_ID: e.id, NAME: e.nome, NAME_INIT: COM_NOME_DE_ORIGEM.has(funil) || /:(NEW|WON|LOSE)$/.test(e.id) ? e.nome : '', SORT: String((i + 1) * 10 + (e.tipo === 'A' ? 0 : 1000)),
          SYSTEM: /:(NEW|WON|LOSE)$/.test(e.id) ? 'Y' : 'N', COLOR: e.tipo === 'A' ? '#39A8EF' : e.tipo === 'G' ? '#7BD500' : '#FF5752', SEMANTICS: e.tipo === 'G' ? 'S' : e.tipo === 'P' ? 'F' : null, CATEGORY_ID: String(IDS.funis[funil]), DESCRIPTION: '',
          EXTRA: { SEMANTICS: e.tipo === 'G' ? 'success' : e.tipo === 'P' ? 'failure' : 'process', COLOR: e.tipo === 'A' ? '#39A8EF' : e.tipo === 'G' ? '#7BD500' : '#FF5752' } }));
      }
      return { result: l, total: l.length };
    },
    ...crm('negocio', 'deal'), ...crm('contato', 'contact'), ...crm('empresa', 'company'),
    'crm.deal.add': (p) => ({ result: criarNegocio(p.fields, false) }),
    'crm.contact.add': (p) => ({ result: criarSimples('contato', p.fields, false) }),
    'crm.company.add': (p) => ({ result: criarSimples('empresa', p.fields, false) }),

    'crm.timeline.comment.add': (p) => {
      const c = objeto(p.fields) ? p.fields : {};
      if (String(c.ENTITY_TYPE || '').toLowerCase() !== 'deal' || !negocios.has(c.ENTITY_ID)) throw new Recusa('Access denied.', 'ACCESS_DENIED');
      if (vazio(c.COMMENT) || !String(c.COMMENT).trim()) throw new Recusa('Empty comment message.');
      return { result: novoComentario(c.ENTITY_ID, String(c.COMMENT), { autorId: c.AUTHOR_ID }) };
    },
    'crm.timeline.comment.list': (p) => {
      const tipo = (campo) => ({ ID: 'num', ENTITY_ID: 'num', ENTITY_TYPE: 'texto', AUTHOR_ID: 'num', CREATED: 'instante', COMMENT: 'texto' }[campo] || null);
      const crit = criterios(p.filter, tipo);
      if (!crit.some((c) => c.campo === 'ENTITY_ID') || !crit.some((c) => c.campo === 'ENTITY_TYPE')) throw new Recusa('Owner is not defined.');
      const l = ordenar([...comentarios.values()].filter((c) => crit.every((x) => casa(c, x))), p.order, tipo);
      const sel = Array.isArray(p.select) && p.select.length ? new Set(p.select) : null;
      return paginar(l, p.start, (c) => (sel ? Object.fromEntries(Object.entries(c).filter(([k]) => k === 'ID' || sel.has(k))) : c));
    },
    'crm.timeline.comment.delete': (p) => { if (!comentarios.delete(p.id ?? p.ID)) throw naoAchado(); return { result: true }; },

    'disk.folder.get': (p) => ({ result: pastas.get(p.id) || noLixo(p.id, 'folder') || exigePasta(p.id) }),
    'disk.folder.getchildren': (p) => {
      exigePasta(p.id);
      const crit = criterios(p.filter, TIPO_DISCO);
      return paginar(ordenar(irmaos(p.id).filter((f) => crit.every((c) => casa(f, c))), p.order, TIPO_DISCO), p.start, (f) => f);
    },
    'disk.folder.addsubfolder': (p) => ({ result: recemCriado(novaPasta(p.id, objeto(p.data) ? p.data.NAME : '')) }),
    'disk.folder.uploadfile': (p) => {
      if (!Array.isArray(p.fileContent) || typeof p.fileContent[1] !== 'string') throw new Recusa('falso: disk.folder.uploadfile só com fileContent [nome, base64]', 'FALSO_SEM_CONTEUDO');
      return { result: recemCriado(novoArquivo(p.id, (objeto(p.data) && p.data.NAME) || p.fileContent[0], Buffer.from(p.fileContent[1], 'base64'), { unico: p.generateUniqueName === true || p.generateUniqueName === 'Y' || p.generateUniqueName === 1 })) };
    },
    'disk.folder.markdeleted': (p) => ({ result: marcarApagado(pastas.get(p.id) || noLixo(p.id, 'folder') || exigePasta(p.id)) }),
    'disk.folder.deletetree': (p) => { exigePasta(p.id); apagarArvore(p.id); return { result: true }; },
    'disk.file.get': (p) => ({ result: exigeArquivo(p.id) }),
    'disk.file.markdeleted': (p) => ({ result: marcarApagado(exigeArquivo(p.id)) }),
    'disk.file.delete': (p) => { exigeArquivo(p.id); arquivos.delete(p.id); lixo.delete(p.id); return { result: true }; },

    'tasks.task.add': (p) => {
      const id = ++seq.tarefa, t = tarefaNova(id);
      gravarTarefa(t, p.fields);
      tarefas.set(id, t);
      return { result: { task: tarefaInteira(t) } };
    },
    // A tarefa que não existe (ou foi apagada) não dá erro em get: o resultado vem como lista vazia.
    'tasks.task.get': (p) => { const t = tarefas.get(p.taskId ?? p.id); return { result: t ? { task: verTarefa(t, p.select) } : [] }; },
    'tasks.task.update': (p) => {
      const t = exigeTarefa(p.taskId ?? p.id), copia = structuredClone(t);
      try { gravarTarefa(t, p.fields); } catch (e) { for (const k of Object.keys(t)) delete t[k]; Object.assign(t, copia); throw e; }
      mexida(t);
      return { result: { task: tarefaInteira(t) } };
    },
    'tasks.task.complete': (p) => {
      const t = exigeTarefa(p.taskId ?? p.id, 'Action unavailable');
      if (t.status === '5') throw new Recusa(NAO_PERMITIDA, '0');          // concluir a que já está concluída é recusado
      const quando = agoraBr();
      Object.assign(t, { status: '5', statusChangedBy: WEBHOOK, statusChangedDate: quando, closedBy: WEBHOOK, closedDate: quando, changedBy: WEBHOOK, changedDate: quando, activityDate: quando });
      mexida(t);
      return { result: { task: tarefaInteira(t) } };
    },
    'tasks.task.renew': (p) => {
      const t = exigeTarefa(p.taskId ?? p.id, 'Action unavailable');
      if (t.status !== '5') throw new Recusa(NAO_PERMITIDA, '0');
      const quando = agoraBr();
      Object.assign(t, { status: '2', statusChangedBy: WEBHOOK, statusChangedDate: quando, closedBy: null, closedDate: null, changedBy: WEBHOOK, changedDate: quando, activityDate: quando });
      mexida(t);
      return { result: { task: tarefaInteira(t) } };
    },
    'tasks.task.delete': (p) => { exigeTarefa(p.taskId ?? p.id, 'Não é possível excluir a tarefa porque o acesso foi negado', '1048582'); tarefas.delete(p.taskId ?? p.id); return { result: { task: true } }; },
    // Um pedido com vários comandos (as páginas que faltam de uma lista, em crm/bitrix.js todos()). Cada comando é
    // 'método?consulta'; o resultado de cada um vai por chave, e o erro de um não derruba os outros (halt 0).
    batch: (p) => {
      if (!objeto(p.cmd) || !Object.keys(p.cmd).length) throw new Recusa('batch: cmd vazio');
      if (Object.keys(p.cmd).length > 50) throw new Recusa('Max batch length exceeded', 'ERROR_BATCH_LENGTH_EXCEEDED');
      const r = { result: {}, result_error: {}, result_total: {}, result_next: {}, result_time: {} };
      for (const [k, cmd] of Object.entries(p.cmd)) {
        const texto = String(cmd), corte = texto.indexOf('?'), nome = corte < 0 ? texto : texto.slice(0, corte);
        if (!Object.hasOwn(metodos, nome) || nome === 'batch') { r.result_error[k] = { error: 'ERROR_METHOD_NOT_FOUND', error_description: 'Method not found!' }; continue; }
        const falha = falhaPedida(nome);
        if (falha) { r.result_error[k] = falha === 'limite' ? { error: 'QUERY_LIMIT_EXCEEDED', error_description: 'Too many requests' } : { error: 'INTERNAL_SERVER_ERROR', error_description: 'Internal server error' }; continue; }
        try {
          const um = metodos[nome](lerConsulta(corte < 0 ? '' : texto.slice(corte + 1)));
          r.result[k] = um.result;
          if (um.total !== undefined) r.result_total[k] = um.total;
          if (um.next !== undefined) r.result_next[k] = um.next;
        } catch (e) {
          if (!(e instanceof Recusa)) throw e;
          r.result_error[k] = { error: e.codigo || 'ERROR', error_description: e.message };
        }
      }
      return { result: r };
    },
    'tasks.task.list': (p) => {
      const crit = criterios(p.filter, TIPO_TAREFA).map((c) => ({ ...c, campo: CHAVE_TAREFA[c.campo] }));
      const l = [...tarefas.values()].filter((t) => crit.every((c) => casa(t, c))).sort((a, b) => Number(a.id) - Number(b.id));
      const r = paginar(l, p.start, (t) => verTarefa(t, p.select, true));
      return { ...r, result: { tasks: r.result } };
    },
  };

  function novoComentario(negocioId, texto, { autorId, quando } = {}) {
    if (!negocios.has(negocioId)) throw new Error(`falso: comentário em negócio que não existe (${negocioId}).`);
    const id = ++seq.comentario;
    comentarios.set(id, { ID: String(id), ENTITY_ID: Number(negocioId), ENTITY_TYPE: 'deal', CREATED: quando ? fuso3(instanteDe(quando) ?? agoraMs()) : agora(), COMMENT: String(texto), AUTHOR_ID: String(autorId || WEBHOOK) });
    return id;
  }

  // ---------- a "rede": entra no lugar do fetch ----------
  const resposta = (status, corpo) => {
    const texto = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(texto), text: async () => texto, arrayBuffer: async () => { const b = Buffer.from(texto); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } };
  };
  const envelope = (r) => { const t = agoraMs() / 1000, quando = agora(); return { ...r, time: { start: t, finish: t, duration: 0, processing: 0, date_start: quando, date_finish: quando, operating_reset_at: Math.trunc(t) + 600, operating: 0 } }; };
  const erro = (status, codigo, descricao) => resposta(status, { error: codigo, error_description: descricao });
  // No registro dos pedidos, conteúdo de arquivo vira só o tamanho: o modo de exemplo fica dias no ar.
  const resumir = (v) => (typeof v === 'string' ? (v.length > 4096 ? `${v.slice(0, 64)}…(${v.length} caracteres)` : v) : Array.isArray(v) ? v.map(resumir) : objeto(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resumir(x)])) : v);
  function anotar(metodo, params) {
    const c = { metodo, params };
    chamadas.push(c);
    if (chamadas.length > 20000) chamadas.splice(0, 10000);
    return c;
  }
  function falhaPedida(metodo) {
    const f = falhas.find((x) => x.restam > 0 && (x.alvo instanceof RegExp ? x.alvo.test(metodo) : x.alvo === metodo));
    if (f) f.restam--;
    return f ? f.tipo : null;
  }
  async function buscar(url, o = {}) {
    const u = new URL(String(url)), baixa = /\/download\/$/.test(u.pathname);
    const m = /^\/rest\/\d+\/[^/]+\/([^/]+?)(?:\.json)?\/?$/.exec(u.pathname);
    const metodo = baixa ? 'download' : m ? m[1] : '';
    let params = {};
    if (!baixa && o.body) { try { params = JSON.parse(o.body); } catch { return erro(400, 'ERROR_JSON', 'falso: o corpo do pedido não é JSON'); } }
    if (baixa) params = { id: Number(String(u.searchParams.get('token') || '').split('|')[1]) || 0 };
    const c = anotar(metodo, resumir(params));
    if (!LEITURA.test(metodo)) mexidas++;
    const falha = falhaPedida(metodo);
    if (falha) {
      c.falha = falha;
      if (falha === 'rede') throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });
      if (falha === 'lento') return new Promise((_, recusar) => { if (o.signal) o.signal.addEventListener('abort', () => recusar(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })), { once: true }); });
      if (falha === 'limite') return erro(503, 'QUERY_LIMIT_EXCEEDED', 'Too many requests');
      if (falha === '503') return resposta(503, '<html><body>Service Unavailable</body></html>');
      return erro(500, 'INTERNAL_SERVER_ERROR', 'Internal server error');
    }
    if (baixa) {
      const f = arquivos.get(params.id);
      if (!f) return erro(404, 'ERROR_NOT_FOUND', 'File not found');
      return { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token'); }, text: async () => f.bytes.toString('latin1'), arrayBuffer: async () => { const b = Buffer.from(f.bytes); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } };
    }
    if (!Object.hasOwn(metodos, metodo)) return erro(404, 'ERROR_METHOD_NOT_FOUND', 'Method not found!');
    try {
      return resposta(200, envelope(metodos[metodo](objeto(params) ? params : {})));
    } catch (e) {
      if (e instanceof Recusa) return erro(e.status, e.codigo, e.message);
      return erro(500, 'FALSO_DEFEITO', `defeito no Bitrix24 de mentira em ${metodo}: ${(e && e.stack) || e}`.slice(0, 600));
    }
  }

  // ---------- ajudantes de teste e do modo de exemplo ----------
  const AMIGAVEL = {
    empresa: { nome: 'TITLE', tipo: 'COMPANY_TYPE', cnpj: CNPJ, codigo: 'CODIGO', sitPortal: 'SITPORTAL', pacote: 'PACOTE', diaVenc: 'DIAVENC', finEmail: 'FINEMAIL', finWhats: 'FINWHATS', termosEm: 'TERMOSEM', termosVenc: 'TERMOSVENC', monitorados: 'DOCSMONIT', asaasCli: 'ASAASCLI' },
    contato: { nome: null, cpf: CPF, telefone: null, email: null, lgpdEm: 'LGPDEM', pastaId: 'PASTA', whatsOk: 'WHATSOK', banco: 'BANCO' },
  };
  // Separa o que veio em campos padrão, UF_ já no formato de gravação e códigos curtos com valor "humano".
  function repartir(entidade, campos, nomeDoAjudante) {
    const padrao = {}, curtos = {};
    for (const [k, v] of Object.entries(campos || {})) {
      if (v === undefined) continue;
      const alvo = AMIGAVEL[entidade] && Object.hasOwn(AMIGAVEL[entidade], k) ? AMIGAVEL[entidade][k] : k;
      if (alvo === null) continue;                                         // tratado por quem chamou (nome, telefone, e-mail do contato)
      if (Object.hasOwn(CAMPOS[entidade], alvo)) curtos[alvo] = v;
      else if (UF[entidade].has(alvo) || Object.hasOwn(PADRAO[entidade], alvo) || (entidade !== 'negocio' && MULTI.includes(alvo))) padrao[alvo] = alvo === CPF || alvo === CNPJ ? String(v ?? '').replace(/\D/g, '') : v;
      else throw new Error(`falso: campo desconhecido em ${nomeDoAjudante}: "${k}".`);
    }
    return { ...padrao, ...Bitrix.converter(entidade, curtos, idDaLista(entidade)) };
  }
  const semRecusa = (fazer) => { try { return fazer(); } catch (e) { if (e instanceof Recusa) throw new Error(`falso: ${e.message}`); throw e; } };
  function novo(funil, etapaNome, campos = {}) {
    mexidas++;
    if (!Object.hasOwn(IDS.funis, funil)) throw new Error(`falso: funil desconhecido "${funil}".`);
    const e = ETAPAS[funil].find((x) => x.nome === etapaNome);
    if (!e) throw new Error(`falso: a etapa "${etapaNome}" não existe no funil ${funil}.`);
    return semRecusa(() => criarNegocio({ OPENED: 'Y', ...repartir('negocio', campos, 'f.novo'), CATEGORY_ID: IDS.funis[funil], STAGE_ID: e.id }, true));
  }
  function empresa(campos = {}) {
    mexidas++;
    if (!String(campos.nome ?? campos.TITLE ?? '').trim()) throw new Error('falso: f.empresa precisa de nome.');
    return semRecusa(() => criarSimples('empresa', { OPENED: 'Y', COMPANY_TYPE: IDS.tipoEmpresaParceira, ...repartir('empresa', campos, 'f.empresa') }, true));
  }
  function contato(campos = {}) {
    mexidas++;
    const partes = String(campos.nome ?? '').trim().split(/\s+/).filter(Boolean);
    if (!partes.length && !campos.NAME) throw new Error('falso: f.contato precisa de nome.');
    const fields = { OPENED: 'Y', ...(partes.length ? { NAME: partes[0], LAST_NAME: partes.slice(1).join(' ') } : {}), ...repartir('contato', campos, 'f.contato') };
    if (campos.telefone) fields.PHONE = [{ VALUE: String(campos.telefone).replace(/\D/g, ''), VALUE_TYPE: 'MOBILE' }];
    if (campos.email) fields.EMAIL = [{ VALUE: String(campos.email), VALUE_TYPE: 'WORK' }];
    return semRecusa(() => criarSimples('contato', fields, true));
  }
  const pasta = (paiId, nome) => semRecusa(() => { mexidas++; const ja = irmaos(exigePasta(paiId).ID).find((f) => f.TYPE === 'folder' && f.NAME === String(nome).trim()); return Number((ja || novaPasta(paiId, nome)).ID); });
  const arquivo = (pastaId, nome, conteudo = '', { em } = {}) => semRecusa(() => (mexidas++, Number(novoArquivo(pastaId, nome, Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(String(conteudo)), { em }).ID)));
  const comentario = (negocioId, texto, o) => { mexidas++; return novoComentario(negocioId, texto, o); };
  function falhar(metodoOuRegex, vezes = 1, tipo = 'erro') {
    if (!['erro', 'limite', '503', 'rede', 'lento'].includes(tipo)) throw new Error(`falso: tipo de falha desconhecido "${tipo}".`);
    if (!(metodoOuRegex instanceof RegExp) && typeof metodoOuRegex !== 'string') throw new Error('falso: f.falhar espera o nome do método ou uma expressão regular.');
    falhas.push({ alvo: metodoOuRegex, restam: Math.max(0, Math.trunc(Number(vezes)) || 0), tipo });
  }
  const etapa = (funil, nome) => { const e = (ETAPAS[funil] || []).find((x) => x.nome === nome); if (!e) throw new Error(`falso: a etapa "${nome}" não existe no funil ${funil}.`); return e.id; };
  const lista = (campo, nome) => idDaLista(Object.hasOwn(CAMPOS.negocio, campo) ? 'negocio' : 'empresa')(campo, nome);

  // Sem limitador de taxa: este Bitrix24 é memória, não rede. mudancas: o que os ajudantes (novo, arquivo…) mexem por fora do
  // cliente também invalida o que ele guarda.
  const bx = Bitrix.criar(BASE, buscar, { agora: agoraMs, ritmo: 0, mudancas: () => mexidas });
  // comandos(desde): os pedidos de f.chamadas a partir de `desde`, com os comandos de cada batch abertos um a um (as listas que
  // bx.juntos e as páginas seguintes de todos() mandam juntas): { metodo, params (como o Bitrix24 lê a consulta: tudo texto),
  // lote: true }. Para o teste que confere o que foi lido, e não em quantos pedidos.
  const comandos = (desde = 0) => chamadas.slice(desde).flatMap((c) => (c.metodo !== 'batch' ? [c]
    : Object.values(objeto(c.params) && objeto(c.params.cmd) ? c.params.cmd : {}).map((x) => {
      const t = String(x), i = t.indexOf('?');
      return { metodo: i < 0 ? t : t.slice(0, i), params: lerConsulta(i < 0 ? '' : t.slice(i + 1)), lote: true };
    })));
  // mexeu(): o teste que muda um registro direto na memória (f.negocios.get(id)…) avisa, para o que o CRM guardou valer de novo.
  const mexeu = () => { mexidas++; };
  return { buscar, bx, usuario, empresa, contato, novo, pasta, arquivo, comentario, falhar, etapa, lista, mexeu, comandos,
    negocios, contatos, empresas, pastas, arquivos, tarefas, comentarios, usuarios, chamadas };
}

module.exports = { criar, BASE };
