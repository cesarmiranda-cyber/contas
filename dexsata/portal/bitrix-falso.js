'use strict';
// Bitrix24 de mentira, em memória, com a mesma interface do webhook. Só para testes e demonstração local.
const Bitrix = require('./bitrix');
const FUNIS = require('../bitrix/funis.json');
const IDS = require('../bitrix/ids.json');
const LISTAS = {
  TESE: ['Revisão de veículos', 'Revisão de empréstimos', 'Revisão de imóveis', 'Agronegócio', 'Exibição de documentos', 'Busca e apreensão', 'Defesa da empresa', 'Trabalhista', 'Outra'],
  ORIGEM: ['Indicação', 'Indicação incidental', 'Defesa captada', 'Defesa manual', 'Cadastro manual', 'Lead de tráfego'],
  FASE: ['Distribuído', 'Citação', 'Contestação e réplica', 'Instrução e provas', 'Julgado procedente', 'Julgado improcedente', 'Em recurso', 'Acordo homologado', 'Arquivado'],
  RESULTADO: ['Em curso', 'Com êxito', 'Sem êxito', 'Acordo', 'Sem resultado'], PROCED: ['Financiamento veicular', 'Financiamento imobiliário', 'Empréstimo', 'Outro'], ANURESP: ['Sem resposta', 'SIM', 'NÃO'],
  ORCSIT: ['Não se aplica', 'Aguardando', 'Enviado', 'Aprovado', 'Recusado'], CONTRA: ['CNPJ da empresa', 'Sócio'], CAPTFORMA: ['IA', 'Pedido manual'], CONCLUSAO: ['Entrega dos documentos', 'Pedido de baixa'],
  MOTBAIXA: ['Sem contato com o cliente final', 'Cliente não tem o documento', 'Outro'], DECISAO: ['Pendente', 'Validado', 'Recusado', 'Baixa aprovada'], DESTINO: ['Financeiro', 'Sistemas', 'Dúvida técnica'], FATTIPO: ['Pacote mensal', 'Orçamento', 'Parcela de acordo'],
};
const igual = (a, b) => Array.isArray(b) ? b.map(String).includes(String(a)) : String(a ?? '') === String(b ?? '');

// opcoes vão para o Bitrix.criar do Portal (ex.: esperas curtas nos testes).
function criar(opcoes = {}) {
  const negocios = new Map(), contatos = new Map(), empresas = new Map(), comentarios = [], pastas = new Map(), arquivos = new Map(); let seq = 100;
  const etapaId = (funil, nome) => { const f = FUNIS.find((x) => x.nome === funil); return `C${IDS.funis[funil]}:E${f.etapas.findIndex((e) => e.nome === nome)}`; };
  const lista = (campo, nome) => `${campo}-${LISTAS[campo].indexOf(nome)}`;
  const m = {
    'crm.status.list': (p) => { const cat = Number(p.filter.ENTITY_ID.split('_').pop()), nome = Object.keys(IDS.funis).find((k) => IDS.funis[k] === cat), f = FUNIS.find((x) => x.nome === nome); return { result: f.etapas.map((e, i) => ({ STATUS_ID: `C${cat}:E${i}`, NAME: e.nome, SEMANTICS: e.tipo === 'G' ? 'S' : e.tipo === 'P' ? 'F' : null })) }; },
    'crm.deal.userfield.list': () => ({ result: Object.entries(LISTAS).map(([k, v]) => ({ FIELD_NAME: `UF_CRM_DX_${k}`, LIST: v.map((x, i) => ({ ID: `${k}-${i}`, VALUE: x })) })) }),
    // Empresa que o teste não cadastrou existe como parceira (COMPANY_TYPE PARTNER); empresas.set(id, {…}) troca o tipo.
    'crm.company.get': (p) => ({ result: empresas.get(Number(p.id)) || { ID: p.id, TITLE: `Parceira ${p.id}`, COMPANY_TYPE: 'PARTNER' } }),
    'crm.company.update': (p) => { empresas.set(Number(p.id), { ID: p.id, TITLE: `Parceira ${p.id}`, COMPANY_TYPE: 'PARTNER', ...(empresas.get(Number(p.id)) || {}), ...p.fields }); return { result: true }; },
    'crm.deal.list': (p) => ({ result: [...negocios.values()].filter((d) => Object.entries(p.filter).every(([k, v]) => igual(d[k], v))).sort((a, b) => b.ID - a.ID) }),
    'crm.deal.get': (p) => { const d = negocios.get(Number(p.id)); return d ? { result: d } : { error: 'NOT_FOUND' }; },
    'crm.deal.add': (p) => { const id = ++seq; negocios.set(id, { ID: id, DATE_CREATE: new Date().toISOString(), ...p.fields }); return { result: id }; },
    'crm.deal.delete': (p) => (negocios.delete(Number(p.id)) ? { result: true } : { error: 'NOT_FOUND' }),
    'crm.deal.update': (p) => { Object.assign(negocios.get(Number(p.id)), p.fields); return { result: true }; },
    'crm.contact.list': (p) => ({ result: [...contatos.values()].filter((c) => Object.entries(p.filter).every(([k, v]) => igual(c[k], v))) }),
    'crm.contact.add': (p) => { const id = ++seq; contatos.set(id, { ID: id, ...p.fields }); return { result: id }; },
    // como no Bitrix24: telefone sem ID entra ao lado dos que já existem
    'crm.contact.update': (p) => { const c = contatos.get(Number(p.id)), { PHONE = [], ...f } = p.fields; Object.assign(c, f); if (PHONE.length) c.PHONE = [...(c.PHONE || []), ...PHONE]; return { result: true }; },
    'crm.contact.get': (p) => ({ result: contatos.get(Number(p.id)) }),
    'user.get': (p) => ({ result: [].concat(p.FILTER?.ID ?? p.ID ?? []).map((id) => ({ ID: String(id), NAME: 'Dra. Helena', LAST_NAME: 'Prado' })) }),
    'crm.timeline.comment.add': (p) => { const id = ++seq; comentarios.push({ ID: id, CREATED: new Date().toISOString(), AUTHOR_ID: 1, ...p.fields }); return { result: id }; },
    'crm.timeline.comment.list': (p) => ({ result: comentarios.filter((c) => Number(c.ENTITY_ID) === Number(p.filter.ENTITY_ID)) }),
    // só o que o Portal usa: comandos de leitura com filter[CAMPO]=valor
    batch: (p) => { const result = {}; for (const [k, c] of Object.entries(p.cmd)) { const [nome, qs] = c.split('?'), filter = {}; for (const [a, v] of new URLSearchParams(qs)) { const x = /^filter\[(\w+)\]$/.exec(a); if (x) filter[x[1]] = v; } result[k] = m[nome]({ filter }).result; } return { result: { result, result_error: {} } }; },
    'disk.folder.getchildren': (p) => ({ result: [...pastas.values(), ...arquivos.values()].filter((f) => f.PAI === Number(p.id) && (!p.filter || f.NAME === p.filter.NAME)) }),
    'disk.folder.addsubfolder': (p) => { if ([...pastas.values()].some((f) => f.PAI === Number(p.id) && f.NAME === p.data.NAME)) return { error: 'DISK_OBJ_22000', error_description: 'Já existe uma pasta com este nome.' }; const id = ++seq; pastas.set(id, { ID: id, NAME: p.data.NAME, TYPE: 'folder', PAI: Number(p.id) }); return { result: { ID: id } }; },
    'disk.folder.uploadfile': (p) => { const id = ++seq, bytes = Buffer.from(p.fileContent[1], 'base64'); arquivos.set(id, { ID: id, NAME: p.data.NAME, TYPE: 'file', SIZE: bytes.length, PAI: Number(p.id), bytes, DOWNLOAD_URL: `https://falso/baixar/${id}` }); return { result: arquivos.get(id) }; },
    'disk.file.get': (p) => { const f = arquivos.get(Number(p.id)); return f ? { result: f } : { error: 'NOT_FOUND' }; },
  };
  const buscar = async (url, o) => {
    if (url.includes('/baixar/')) { const f = arquivos.get(Number(url.split('/').pop())); return { ok: !!f, arrayBuffer: async () => f.bytes }; }
    const nome = url.split('/').pop(); if (!m[nome]) throw new Error(`método não simulado: ${nome}`);
    const r = m[nome](JSON.parse(o.body)); return { ok: !r.error, status: r.error ? 400 : 200, json: async () => r };
  };
  const novo = (funil, etapa, empresa, campos = {}) => { const id = ++seq; negocios.set(id, { ID: id, DATE_CREATE: new Date().toISOString(), CATEGORY_ID: IDS.funis[funil], STAGE_ID: etapaId(funil, etapa), COMPANY_ID: empresa, ...campos }); return id; };
  return { bx: Bitrix.criar('https://falso/rest/1/x/', buscar, opcoes), buscar, negocios, contatos, empresas, comentarios, arquivos, pastas, etapaId, lista, novo, seq: () => ++seq };
}
module.exports = { criar, LISTAS };
