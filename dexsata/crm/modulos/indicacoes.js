'use strict';
// CRM DEXSATA — módulo "indicacoes": #indicacoes (Funil de indicações). Contrato: crm/ARQUITETURA.md.
// A visão inteira do que o Portal do Parceiro grava no Bitrix24, no padrão visual do Funil trabalhista (colunas por etapa,
// cartões, indicadores no topo), em três abas:
//   casos        funil Indicações (17): indicações, defesas e rascunhos da parceira, e o cadastro manual — TODAS as etapas,
//                na ordem do Bitrix24; as encerradas (menos "Cliente respondeu NÃO", que fica pendente) vêm recolhidas, com a contagem.
//   chamados     funil Chamados (25): o que a parceira abre no Portal ("Chamados").
//   diligencias  funil Diligências da parceira (23): o que a DEXSATA pede e a parceira responde no Portal ("Prazos e diligências").
//   monitorados  documentos que cada parceira monitora (campo da empresa DOCSMONIT, que ela inclui no Portal: "Documentos monitorados")
//                e as defesas captadas ligadas a cada um (casos do funil 17 com DOCMONIT). Documento sempre mascarado (R.mascara).
// Só leitura: nenhuma etapa anda daqui. Cada cartão leva aos atalhos da tela que age naquela etapa (Anuências, Publicações,
// Pasta do cliente…), onde as regras de cada ação são conferidas.
//
// Quem vê: diretoria, coordenação técnica e coordenação administrativa — os perfis que alcançam o funil Indicações inteiro
// (módulo `indicacoes` em `total` ou `ver`) e os chamados de todas as parceiras (D.chamados). O advogado (`proprios`) já vê os
// casos dele em Pastas e Prazos; o comercial não alcança o funil Indicações (regra do domínio: `leads` sim, `indicacoes` não).
// A rota recusa quem está fora da lista; o filtro de dono não se aplica a nenhum dos três (nenhum é `proprios`).
//
// GET /api/indicacoes/painel?aba=casos|chamados|diligencias|monitorados&parceira=<id>&periodo=30|90|365|tudo&busca=<texto>
//   → { aba, abas: [{ id, rotulo, selo }], periodo, parceira, busca, parceiras: [{ id, nome }], indicadores: [{ id, rotulo, valor, sub, tom }],
//       colunas: [{ etapa, tipo, recolhida, total, cartoes: [cartão], foraDaLista }], cortado, corte, hoje,
//       monitorados (só na aba monitorados; colunas vem []): { limite: 20, parceiras: [parceira monitorada] } }
//   parceira monitorada: { id, nome, total (itens válidos), invalidos, captadas (no período), itens: [{ tipo: 'CPF'|'CNPJ', documento (mascarado),
//     nome, papel, captadas: { total, casos: [{ id, numero, autor, etapa, criadoEm }] } }], semVinculo: { total, casos } }
//   (semVinculo: defesas captadas da parceira cujo DOCMONIT não corresponde a nenhum documento da lista de hoje)
//   cartão de caso: { id, numero, cliente, cpfMascarado, empresaId, empresa, tipo, defesa, autor, responsavel, desde, criadoEm, etapa,
//     origem: 'portal' | 'manual' | 'captada', origemNome, enviadoPor, urgente, alerta, docs: { total, resolvidos }, bitrix }
//   cartão de chamado: { id, numero, assunto, cliente, numeroCaso, casoId, empresaId, empresa, tipo (destino), responsavel, desde, criadoEm,
//     etapa, origem: 'portal', abertoPor, urgente, alerta, bitrix }
//   cartão de diligência: { id, numero (do caso), titulo, cliente, numeroCaso, casoId, empresaId, empresa, tipo: 'Diligência',
//     responsavel, desde, criadoEm, etapa, origem: 'crm', vence, urgente, alerta, maisPrazo, bitrix }
// GET /api/indicacoes/caso?id=        → { caso, procedimento, casoOrigem, aceitesEm, captacao, checklist, arquivos, historico,
//                                          diligencias, chamados, proximo, atalhos, bitrix }
// GET /api/indicacoes/chamado?id=     → { chamado, conversa, atalhos, bitrix }
// GET /api/indicacoes/diligencia?id=  → { diligencia, conversa, atalhos, bitrix }
// GET /api/indicacoes/arquivo?id=&arquivo=   arquivo da pasta do caso (só o que está debaixo dela: D.arquivos.baixar)
const IDS = require('../../bitrix/ids.json');
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro } = D;

const MODULO = 'indicacoes';
const QUEM = { perfis: ['diretor', 'coord_tecnico', 'coord_adm'] };
const FUNIS = { casos: 'Indicações', chamados: 'Chamados', diligencias: 'Diligências da parceira' };
const ABAS = [
  { id: 'casos', rotulo: 'Indicações e defesas' },
  { id: 'chamados', rotulo: 'Chamados das parceiras' },
  { id: 'diligencias', rotulo: 'Diligências da parceira' },
  { id: 'monitorados', rotulo: 'Documentos monitorados' },
];
const ABAS_IDS = ABAS.map((a) => a.id);
const LIMITE_MONIT = 20;       // o Portal aceita até 20 documentos por parceira (portal/bitrix.js incluirMonitorado)
const MAX_CASOS_DOC = 10;      // defesas listadas em cada documento (a contagem é a de todas)
const PERIODOS = { 30: 30, 90: 90, 365: 365, tudo: 0 };
// "Cliente respondeu NÃO" é de perda no Bitrix24, mas não encerra o pedido (página 24 do layout): fica aberta, como as em andamento.
const NAO = 'Cliente respondeu NÃO', RASCUNHO = 'Rascunho', ANUENCIA = 'Aguardando anuência do cliente';
const PRECIFICACAO = ['Aguardando precificação', 'Orçamento para aprovar'];
// Origem do caso (lista ORIGEM): o que o Portal grava, o que o CRM cadastra e o que a captação traz.
const ORIGEM_PORTAL = ['Indicação', 'Indicação incidental', 'Defesa manual'];
const ORIGEM_MANUAL = ['Cadastro manual', 'Lead de tráfego'];
const CORTE = 3000;            // teto de cada leitura (o Bitrix24 devolve do mais novo ao mais antigo)
const MAX_FINAIS = 12;         // cartões de cada etapa encerrada (a contagem é a de todos)
const MAX_BUSCA = 300;         // encerrados que a busca alcança
const MAX_CARTOES = 80;        // cartões de cada coluna aberta (a contagem é a de todos)
const HORA = 3600000;
const BITRIX = (id) => `https://${IDS.portal}/crm/deal/details/${Number(id)}/`;

// ---------- entrada do navegador ----------
function idDe(v, rotulo = 'Identificador') {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
const vazio = (v) => v === null || v === undefined || v === '';
function filtrosDe(ctx) {
  const q = ctx.q;
  const aba = vazio(q.get('aba')) ? 'casos' : q.get('aba');
  if (!ABAS_IDS.includes(aba)) throw new Erro(400, 'Aba: escolha uma das opções.');
  const periodo = vazio(q.get('periodo')) ? 'tudo' : q.get('periodo');
  if (!Object.hasOwn(PERIODOS, periodo)) throw new Erro(400, 'Período: escolha uma das opções.');
  const parceira = vazio(q.get('parceira')) ? 0 : idDe(q.get('parceira'), 'Parceira');
  const busca = vazio(q.get('busca')) ? '' : D.texto(q.get('busca'), 'Busca', { max: 80, linha: true }).trim();
  if (busca && D.oQueSeLe(busca).length < 2) throw new Erro(400, 'Busca: escreva pelo menos 2 caracteres.');
  const desde = PERIODOS[periodo] ? diaMenos(ctx.hoje(), PERIODOS[periodo]) : '';
  return { aba, periodo, parceira, busca, desde };
}
function diaMenos(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// ---------- contas ----------
const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? null : t; };
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const digitos = (s) => String(s || '').replace(/\D/g, '');
// O que a busca alcança: cliente, CPF (os dígitos inteiros, sem que saiam do servidor), número do caso ou do chamado, parceira.
function casa(busca, campos, cpf) {
  if (!busca) return true;
  const b = semAcento(busca), dig = digitos(busca);
  if (campos.some((c) => semAcento(c).includes(b))) return true;
  return dig.length >= 3 && [cpf, ...campos].some((c) => digitos(c).includes(dig));
}
// "Camila Duarte <camila@revisa.test>" → "Camila Duarte": o nome de quem enviou pelo Portal, sem o e-mail.
const semEmail = (t) => String(t || '').replace(/\s*<[^>]*>\s*$/, '').trim();
function origemDoCaso(k) {
  if (ORIGEM_PORTAL.includes(k.origem) || (!k.origem && k.enviadoPor)) return 'portal';
  if (k.origem === 'Defesa captada') return 'captada';
  return ORIGEM_MANUAL.includes(k.origem) || !k.empresaId ? 'manual' : 'portal';
}
const horasDesde = (agoraMs, iso) => { const t = ms(iso); return t === null ? 0 : (agoraMs - t) / HORA; };

// ---------- os três funis ----------
// As parceiras com os itens brutos de DOCSMONIT, que vêm na mesma leitura (a lista do filtro e a aba "Documentos monitorados").
// Os itens brutos ficam no servidor: só saem por monitoradosDe, mascarados.
async function parceirasDe(ctx) {
  const l = await ctx.bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }, { monitorados: true });
  return l.map((e) => ({ id: e.id, nome: e.nome, _monit: e.monitorados || [] })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
async function etapasDe(ctx, funil) {
  return ((await ctx.bx.dic()).etapas[funil] || []).map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo }));
}
const aberta = (e) => e.tipo === 'A' || e.nome === NAO;
// Selo de cada aba: os registros em aberto (uma contagem por funil, só com o ID).
async function selos(ctx, f, pParceiras) {
  const filtro = (funil, etapas) => ({ STAGE_ID: etapas.filter(aberta).map((e) => e.id), ...(f.parceira ? { COMPANY_ID: f.parceira } : {}) });
  const [ec, eh, ed] = await Promise.all(Object.values(FUNIS).map((funil) => etapasDe(ctx, funil)));
  const [casos, chamados, diligencias] = await Promise.all([
    ctx.bx.contar(FUNIS.casos, filtro(FUNIS.casos, ec)), ctx.bx.contar(FUNIS.chamados, filtro(FUNIS.chamados, eh)), ctx.bx.contar(FUNIS.diligencias, filtro(FUNIS.diligencias, ed)),
  ]);
  const monitorados = (await pParceiras).filter((p) => !f.parceira || p.id === f.parceira).reduce((n, p) => n + monitoradosDe(p._monit).itens.length, 0);
  return { casos, chamados, diligencias, monitorados };
}

function cartaoDoCaso(k, agoraMs) {
  const desde = k.movidoEm || k.criadoEm, origem = origemDoCaso(k);
  const parado = k.etapa === RASCUNHO && horasDesde(agoraMs, desde) >= 24;
  return {
    id: k.id, numero: k.numero, cliente: k.cliente || (k.defesa ? k.defesaDados.autor : '') || k.titulo, cpfMascarado: k.cpfMascarado,
    empresaId: k.empresaId, empresa: k.empresa, tipo: k.defesa ? tipoDaDefesa(k) : k.tese || 'Sem tese', defesa: k.defesa, autor: k.defesaDados.autor,
    responsavel: k.advogado, desde, criadoEm: k.criadoEm, etapa: k.etapa, origem, origemNome: k.origem, enviadoPor: semEmail(k.enviadoPor),
    urgente: k.urgente, alerta: k.etapa === NAO ? 'vermelho' : parado ? 'laranja' : k.urgente ? 'vermelho' : '',
    parado, docs: k.docs, bitrix: BITRIX(k.id),
    _busca: [k.cliente, k.numero, k.empresa, k.defesaDados.autor, k.titulo], _cpf: k.cpf,
  };
}
function tipoDaDefesa(k) { return k.defesaDados.tipoAcao ? `Defesa · ${k.defesaDados.tipoAcao}` : 'Defesa da empresa'; }
const publico = ({ _busca, _cpf, ...resto }) => resto;

// Colunas na ordem do Bitrix24: as em aberto inteiras (até MAX_CARTOES cartões), as encerradas recolhidas com a contagem.
function montarColunas(etapas, cartoes, contagens) {
  const porEtapa = new Map(etapas.map((e) => [e.nome, []]));
  for (const k of cartoes) if (porEtapa.has(k.etapa)) porEtapa.get(k.etapa).push(k);
  return etapas.map((e) => {
    const l = porEtapa.get(e.nome).sort((a, b) => (ms(a.desde) || 0) - (ms(b.desde) || 0) || a.id - b.id);
    const recolhida = !aberta(e), max = recolhida ? MAX_FINAIS : MAX_CARTOES;
    // nas encerradas ficam as mais recentes; nas abertas, quem está há mais tempo na etapa vem primeiro
    const mostrados = recolhida ? l.slice().reverse().slice(0, max) : l.slice(0, max);
    const total = contagens && contagens.has(e.nome) ? contagens.get(e.nome) : l.length;
    return { etapa: e.nome, tipo: e.tipo, recolhida, total, cartoes: mostrados.map(publico), foraDaLista: Math.max(0, total - mostrados.length) };
  });
}

async function painelCasos(ctx, f) {
  const etapas = await etapasDe(ctx, FUNIS.casos), agoraMs = ms(ctx.agora());
  const base = { ...(f.parceira ? { COMPANY_ID: f.parceira } : {}), ...(f.desde ? { '>=DATE_CREATE': f.desde } : {}) };
  const abertas = etapas.filter(aberta), finais = etapas.filter((e) => !aberta(e));
  // As encerradas só crescem: delas vem só o ID e a etapa (a contagem) e, dos mais recentes de cada uma, o caso inteiro.
  const [casos, resumoFinais] = await Promise.all([
    D.casos(ctx, { funil: FUNIS.casos, modulo: MODULO, filtro: { ...base, STAGE_ID: abertas.map((e) => e.id) }, max: CORTE }),
    ctx.bx.negocios(FUNIS.casos, { ...base, STAGE_ID: finais.map((e) => e.id) }, { select: ['ID'], max: CORTE, quieto: true }),
  ]);
  const nomeDe = new Map(etapas.map((e) => [e.id, e.nome])), contagens = new Map(), recentes = [];
  for (const d of resumoFinais) {
    const nome = nomeDe.get(d.STAGE_ID) || '';
    const n = (contagens.get(nome) || 0) + 1;
    contagens.set(nome, n);
    // com busca, os MAX_BUSCA mais recentes de todas as encerradas (a lista vem do mais novo ao mais antigo)
    if (n <= MAX_FINAIS || (f.busca && recentes.length < MAX_BUSCA)) recentes.push(Number(d.ID));
  }
  const lotes = [];
  for (let i = 0; i < recentes.length; i += 50) lotes.push(recentes.slice(i, i + 50));
  const encerrados = (await Promise.all(lotes.map((ids) => D.casos(ctx, { funil: FUNIS.casos, modulo: MODULO, filtro: { ID: ids } })))).flat();
  const cartoes = casos.concat(encerrados).map((k) => cartaoDoCaso(k, agoraMs)).filter((k) => casa(f.busca, k._busca, k._cpf));
  const cortado = casos.length >= CORTE || resumoFinais.length >= CORTE;
  const abertos = cartoes.filter((k) => abertas.some((e) => e.nome === k.etapa));
  const conta = (fn) => abertos.filter(fn).length;
  const rascunhos = conta((k) => k.etapa === RASCUNHO);
  const indicadores = [
    { id: 'total', rotulo: 'Total no funil', valor: abertos.length, sub: rascunhos ? `${rascunhos} em rascunho na parceira` : 'em andamento' },
    { id: 'anuencia', rotulo: 'Aguardando anuência', valor: conta((k) => k.etapa === ANUENCIA), tom: conta((k) => k.etapa === ANUENCIA) ? 'laranja' : null, sub: 'do cliente' },
    { id: 'nao', rotulo: 'Respondeu NÃO', valor: conta((k) => k.etapa === NAO), tom: conta((k) => k.etapa === NAO) ? 'vermelho' : null, sub: 'aguardando esclarecimento' },
    { id: 'preco', rotulo: 'Em precificação ou orçamento', valor: conta((k) => PRECIFICACAO.includes(k.etapa)), sub: `${conta((k) => k.etapa === PRECIFICACAO[1])} com a parceira para aprovar` },
    { id: 'parados', rotulo: 'Rascunhos parados há +24h', valor: conta((k) => k.parado), tom: conta((k) => k.parado) ? 'laranja' : null, sub: 'a parceira ainda não enviou' },
  ];
  // com busca, a contagem das encerradas é a dos cartões que a busca achou (de todas as lidas)
  return { colunas: montarColunas(etapas, cartoes, f.busca ? null : contagens), indicadores, cortado };
}

// Quando cada registro entrou na etapa de agora (MOVED_TIME): o mapeador de chamados e diligências não traz, e a lista leve
// (só o campo) sai no mesmo batch da lista do domínio.
async function movidos(ctx, funil, filtro) {
  const l = await ctx.bx.negocios(funil, filtro, { select: ['MOVED_TIME'], max: CORTE, quieto: true });
  return new Map(l.map((d) => [Number(d.ID), typeof d.MOVED_TIME === 'string' && !Number.isNaN(Date.parse(d.MOVED_TIME)) ? new Date(Date.parse(d.MOVED_TIME)).toISOString() : '']));
}
// o dia em Brasília (UTC−3, sem horário de verão desde 2019) em que o registro nasceu
const diaBR = (iso) => (ms(iso) === null ? '' : new Date(ms(iso) - 3 * HORA).toISOString().slice(0, 10));
const noPeriodo = (f, iso) => !f.desde || diaBR(iso) >= f.desde;

async function painelChamados(ctx, f) {
  const etapas = await etapasDe(ctx, FUNIS.chamados), agoraMs = ms(ctx.agora());
  const [lista, quando] = await Promise.all([
    D.chamados.listar(ctx, f.parceira ? { empresaId: f.parceira } : {}),
    movidos(ctx, FUNIS.chamados, f.parceira ? { COMPANY_ID: f.parceira } : {}),
  ]);
  const cartoes = lista.filter((x) => noPeriodo(f, x.abertoEm)).map((x) => {
    const desde = quando.get(x.id) || x.abertoEm, semResposta = x.etapa === 'Aberto' && horasDesde(agoraMs, desde) >= 24;
    return {
      id: x.id, numero: x.numero, assunto: x.assunto, cliente: x.cliente, numeroCaso: x.numeroCaso, casoId: x.casoId, empresaId: x.empresaId, empresa: x.empresa,
      tipo: x.destino || 'Chamado', responsavel: x.responsavel || x.advogado, desde, criadoEm: x.abertoEm, etapa: x.etapa, origem: 'portal', abertoPor: x.abertoPor,
      urgente: semResposta, alerta: semResposta ? 'vermelho' : '', bitrix: BITRIX(x.id),
      _busca: [x.assunto, x.numero, x.numeroCaso, x.cliente, x.empresa, x.abertoPor], _cpf: '',
    };
  }).filter((k) => casa(f.busca, k._busca, k._cpf));
  const conta = (fn) => cartoes.filter(fn).length;
  const indicadores = [
    { id: 'abertos', rotulo: 'Abertos', valor: conta((k) => k.etapa === 'Aberto'), sub: 'esperando a DEXSATA' },
    { id: 'sem_resposta', rotulo: 'Sem resposta há +24h', valor: conta((k) => k.urgente), tom: conta((k) => k.urgente) ? 'vermelho' : null, sub: 'na etapa "Aberto"' },
    { id: 'respondidos', rotulo: 'Respondidos', valor: conta((k) => k.etapa === 'Respondido'), sub: 'esperando a parceira' },
    { id: 'resolvidos', rotulo: 'Resolvidos', valor: conta((k) => k.etapa === 'Resolvido'), tom: 'verde', sub: f.desde ? 'no período' : 'desde o começo' },
  ];
  return { colunas: montarColunas(etapas, cartoes), indicadores, cortado: lista.length >= CORTE };
}

async function painelDiligencias(ctx, f) {
  const etapas = await etapasDe(ctx, FUNIS.diligencias), hoje = ctx.hoje();
  const [lista, quando] = await Promise.all([D.diligencias.listar(ctx, {}), movidos(ctx, FUNIS.diligencias, f.parceira ? { COMPANY_ID: f.parceira } : {})]);
  const cartoes = lista.filter((x) => (!f.parceira || x.empresaId === f.parceira) && noPeriodo(f, x.criadoEm)).map((x) => {
    const emAberto = x.etapaTipo === 'A', vencida = emAberto && x.vence && x.vence < hoje, venceHoje = emAberto && x.vence === hoje;
    const numeroCaso = x.numeroCaso || (x.caso && x.caso.numero) || '';
    return {
      id: x.id, numero: numeroCaso, titulo: x.titulo, cliente: x.cliente || (x.caso && x.caso.cliente) || '', numeroCaso, casoId: x.casoId, empresaId: x.empresaId, empresa: x.empresa,
      tipo: 'Diligência', responsavel: x.advogado, desde: quando.get(x.id) || x.criadoEm, criadoEm: x.criadoEm, etapa: x.etapa, origem: 'crm',
      vence: x.vence, maisPrazo: !!(emAberto && x.maisPrazo), urgente: !!(vencida || venceHoje), alerta: vencida ? 'vermelho' : venceHoje || (emAberto && x.maisPrazo) ? 'laranja' : '',
      bitrix: BITRIX(x.id), _busca: [x.titulo, numeroCaso, x.cliente, x.empresa], _cpf: '',
    };
  }).filter((k) => casa(f.busca, k._busca, k._cpf));
  const conta = (fn) => cartoes.filter(fn).length;
  const vencidas = conta((k) => k.alerta === 'vermelho');
  const indicadores = [
    { id: 'novas', rotulo: 'Sem ciência da parceira', valor: conta((k) => k.etapa === 'Novo · dar ciência'), sub: 'etapa "Novo · dar ciência"' },
    { id: 'andamento', rotulo: 'Em andamento', valor: conta((k) => k.etapa === 'Em andamento'), sub: `${conta((k) => k.maisPrazo)} com pedido de mais prazo` },
    { id: 'validando', rotulo: 'Para o advogado validar', valor: conta((k) => k.etapa === 'Com o advogado · validando'), tom: 'laranja', sub: 'a parceira respondeu' },
    { id: 'vencidas', rotulo: 'Vencidas', valor: vencidas, tom: vencidas ? 'vermelho' : null, sub: 'em aberto e com o vencimento passado' },
  ];
  return { colunas: montarColunas(etapas, cartoes), indicadores, cortado: lista.length >= CORTE };
}

// ---------- documentos monitorados ----------
// Cada item de DOCSMONIT é "tipo|documento|nome|papel" (portal/bitrix.js incluirMonitorado). Item que não segue o formato (sem o
// documento, documento que não é CPF nem CNPJ, partes a mais, repetido) é ignorado e contado como inválido: nunca quebra a tela
// e nunca é mostrado cru. O tipo sai do tamanho do documento (11 dígitos CPF, 14 CNPJ).
const SO_DOC = /^[\d.\-\/\s]+$/;
function monitoradoDe(t) {
  if (typeof t !== 'string') return null;
  const partes = t.split('|');
  if (partes.length < 2 || partes.length > 4 || !SO_DOC.test(partes[1].trim())) return null;
  const doc = digitos(partes[1]);
  if ((doc.length !== 11 && doc.length !== 14) || !R.docValido(doc)) return null;
  const tipo = doc.length === 11 ? 'CPF' : 'CNPJ', declarado = partes[0].trim().toUpperCase();
  if (declarado && declarado !== tipo) return null;
  return { tipo, doc, nome: R.txt(partes[2] || '', 120), papel: R.txt(partes[3] || '', 40) };
}
function monitoradosDe(brutos) {
  const itens = [], vistos = new Set();
  let invalidos = 0;
  for (const t of [].concat(brutos || [])) {
    const m = monitoradoDe(t);
    if (!m || vistos.has(m.doc)) { invalidos += 1; continue; }
    vistos.add(m.doc);
    itens.push(m);
  }
  return { itens, invalidos };
}
// O que o DOCMONIT do caso diz: os dígitos de um CPF ou CNPJ (com ou sem pontuação), ou o CPF já mascarado (***.ddd.ddd-**),
// que casa pelos 6 dígitos do meio. Texto sem documento ("CPF do sócio") não casa com nenhum.
function chaveDoCaso(texto) {
  const s = String(texto ?? ''), d = digitos(s);
  if (d.length === 11 || d.length === 14) return { doc: d };
  const m = /\*{3}\.(\d{3})\.(\d{3})-\*{2}/.exec(s);
  return m ? { meio: m[1] + m[2] } : null;
}
const casaDoc = (chave, item) => !!chave && (chave.doc ? chave.doc === item.doc : item.tipo === 'CPF' && item.doc.slice(3, 9) === chave.meio);
const casosPublicos = (l) => ({ total: l.length, casos: l.slice(0, MAX_CASOS_DOC).map(({ _doc, empresaId, ...k }) => k) });

async function painelMonitorados(ctx, f, pParceiras) {
  const [etapas, parceiras] = await Promise.all([etapasDe(ctx, FUNIS.casos), pParceiras]), nomeDe = new Map(etapas.map((e) => [e.id, e.nome])), dx = ctx.bx.dx;
  const noEscopo = parceiras.filter((p) => !f.parceira || p.id === f.parceira);
  // As defesas captadas: só os negócios do funil Indicações com DOCMONIT preenchido, e só os campos que a aba mostra.
  const brutos = noEscopo.length ? await ctx.bx.negocios(FUNIS.casos, {
    [`!${dx('DOCMONIT')}`]: false, COMPANY_ID: noEscopo.map((p) => p.id), ...(f.desde ? { '>=DATE_CREATE': f.desde } : {}),
  }, { select: ['COMPANY_ID', 'DATE_CREATE', 'TITLE', dx('DOCMONIT'), dx('NUMERO'), dx('AUTOR')], max: CORTE, quieto: true }) : [];
  const porEmpresa = new Map();
  for (const d of brutos) {
    const empresaId = Number(d.COMPANY_ID) || 0, doc = d[dx('DOCMONIT')];
    if (typeof doc !== 'string' || !doc.trim()) continue;
    const k = { id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, autor: R.txt(d[dx('AUTOR')] || d.TITLE || '', 160), etapa: nomeDe.get(d.STAGE_ID) || '',
      criadoEm: typeof d.DATE_CREATE === 'string' && ms(d.DATE_CREATE) !== null ? new Date(ms(d.DATE_CREATE)).toISOString() : '', empresaId, _doc: chaveDoCaso(doc) };
    if (!porEmpresa.has(empresaId)) porEmpresa.set(empresaId, []);
    porEmpresa.get(empresaId).push(k);
  }
  const b = semAcento(f.busca), dig = digitos(f.busca);
  const lista = [];
  let invalidosTotal = 0;
  for (const p of noEscopo) {
    const { itens, invalidos } = monitoradosDe(p._monit);
    const casos = (porEmpresa.get(p.id) || []).sort((x, y) => (ms(y.criadoEm) || 0) - (ms(x.criadoEm) || 0) || y.id - x.id);
    const ligados = new Set();
    const mostrados = itens.map((i) => {
      const deste = casos.filter((k) => casaDoc(k._doc, i));
      for (const k of deste) ligados.add(k.id);
      return { tipo: i.tipo, documento: R.mascara(i.doc), nome: i.nome, papel: i.papel, captadas: casosPublicos(deste), _doc: i.doc };
    });
    const semVinculo = casos.filter((k) => !ligados.has(k.id));
    // a busca: o nome da parceira traz a parceira inteira; senão, só os documentos que casam (nome, papel, tipo ou os dígitos,
    // que são conferidos aqui, sem sair do servidor)
    let visiveis = mostrados;
    if (f.busca && !semAcento(p.nome).includes(b)) {
      visiveis = mostrados.filter((i) => [i.nome, i.papel, i.tipo].some((c) => semAcento(c).includes(b)) || (dig.length >= 3 && i._doc.includes(dig)));
      if (!visiveis.length) continue;
    }
    invalidosTotal += invalidos;
    lista.push({ id: p.id, nome: p.nome, total: itens.length, invalidos, captadas: casos.length,
      itens: visiveis.map(({ _doc, ...i }) => i), semVinculo: casosPublicos(semVinculo) });
  }
  const comMonit = lista.filter((p) => p.total).length, semMonit = lista.length - comMonit;
  const docs = lista.reduce((n, p) => n + p.total, 0), captadas = lista.reduce((n, p) => n + p.captadas, 0);
  const semDoc = lista.reduce((n, p) => n + p.semVinculo.total, 0);
  const indicadores = [
    { id: 'parceiras', rotulo: 'Parceiras com monitoramento', valor: comMonit, tom: semMonit ? 'laranja' : null, sub: semMonit ? `${semMonit} sem monitoramento` : 'todas monitoram' },
    { id: 'documentos', rotulo: 'Documentos monitorados', valor: docs, sub: invalidosTotal ? `${invalidosTotal} ${invalidosTotal === 1 ? 'item inválido ignorado' : 'itens inválidos ignorados'}` : `até ${LIMITE_MONIT} por parceira` },
    { id: 'captadas', rotulo: 'Defesas captadas no período', valor: captadas, sub: semDoc ? `${semDoc} sem documento correspondente` : f.desde ? 'criadas no período' : 'desde o começo' },
  ];
  return { colunas: [], indicadores, cortado: brutos.length >= CORTE, monitorados: { limite: LIMITE_MONIT, parceiras: lista } };
}

// ---------- atalhos para a tela que age ----------
// Cada atalho é um endereço de outra tela (nunca a API dela) e só aparece para quem vê aquela tela no menu.
const VE = {
  anuencias: (p) => ['diretor', 'coord_adm'].includes(p),
  ia: (p) => ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'].includes(p),
  publicacoes: (p) => ['diretor', 'coord_tecnico'].includes(p),
};
const DA_PARCEIRA = ['Rascunho', 'Captado · novo', 'Orçamento para aprovar', 'Aprovado · enviar documentos', 'Devolvida · complementar documentos'];
function proximoDoCaso(k) {
  if (DA_PARCEIRA.includes(k.etapa)) return 'O próximo passo é da parceira, no Portal do Parceiro: o CRM só acompanha.';
  if (k.etapa === ANUENCIA) return 'Esperando o SIM do cliente: a coordenação registra em Anuências e documentos.';
  if (k.etapa === NAO) return 'O cliente respondeu NÃO: o pedido fica pendente até ele esclarecer (Anuências) ou a parceira pedir o cancelamento.';
  if (k.etapa === 'Aguardando precificação') return 'O orçamento sai em Publicações e distribuição; depois a parceira aprova ou recusa no Portal.';
  if (k.etapa === 'Aguardando distribuição') return 'A distribuição ao advogado é feita em Publicações e distribuição.';
  if (k.etapa === 'Com o advogado · conferência') return 'O advogado confere a pasta e dá o aceite (ou devolve à parceira) na Pasta do cliente.';
  if (k.etapaTipo === 'A') return 'O andamento do processo é registrado na Pasta do cliente.';
  return 'Caso encerrado.';
}
function atalhosDoCaso(ctx, k) {
  const p = ctx.u.perfil, a = [];
  if (k.etapa === ANUENCIA || k.etapa === NAO) {
    if (VE.anuencias(p)) a.push({ rotulo: 'Anuências e documentos', rota: 'anuencias', args: [] });
    if (VE.ia(p)) a.push({ rotulo: 'IA Caroline · anuência', rota: 'ia', args: [] });
  }
  if (['Aguardando precificação', 'Aguardando distribuição'].includes(k.etapa) && VE.publicacoes(p)) a.push({ rotulo: 'Publicações e distribuição', rota: 'publicacoes', args: [] });
  if (k.etapa === 'Com o advogado · conferência') a.push({ rotulo: 'Conferência da pasta', rota: 'pasta', args: [k.id, 'conferir'] });
  if (['Aprovada · em elaboração', 'Protocolada · processo ativo', 'Em defesa · processo ativo'].includes(k.etapa)) a.push({ rotulo: 'Processo e prazos', rota: 'pasta', args: [k.id, 'processo'] });
  if (DA_PARCEIRA.includes(k.etapa) || k.etapa === 'Devolvida · complementar documentos') a.push({ rotulo: 'Documentos da pasta', rota: 'pasta', args: [k.id, 'documentos'] });
  a.push({ rotulo: 'Pasta do cliente', rota: 'pasta', args: [k.id, 'historico'] });
  return a.filter((x, i) => a.findIndex((y) => y.rota === x.rota && y.args.join('/') === x.args.join('/')) === i);
}
function atalhosDoChamado(ctx, x) {
  const a = [];
  if (x.casoId) a.push({ rotulo: 'Chamados na pasta do cliente', rota: 'pasta', args: [x.casoId, 'chamados'], q: { chamado: x.id } });
  if (VE.anuencias(ctx.u.perfil)) a.push({ rotulo: 'Anuências e documentos', rota: 'anuencias', args: [] });
  return a;
}
function atalhosDaDiligencia(ctx, x) {
  return x.casoId ? [{ rotulo: 'Prazos e diligências na pasta', rota: 'pasta', args: [x.casoId, 'prazos'] }] : [];
}

// ---------- detalhe ----------
async function detalheDoCaso(ctx, id) {
  const { d, caso } = await D.casoPorId(ctx, id, { modulo: MODULO, funil: FUNIS.casos });
  const bx = ctx.bx, dx = (c) => d[bx.dx(c)];
  const [c, historico, arquivos, diligencias, chamados, procedimento, captacao] = await Promise.all([
    D.contexto(ctx, [d]),
    D.historico.doCaso(ctx, caso.id, { funil: FUNIS.casos, negocio: d }),
    D.arquivos.listar(ctx, d).catch((e) => { if (ctx.sinal && e === ctx.sinal.reason) throw e; if (e && e.status && e.status < 500) throw e; return null; }),
    D.diligencias.listar(ctx, { casoId: caso.id }),
    D.chamados.listar(ctx, { casoId: caso.id }),
    vazio(dx('PROCED')) ? '' : bx.nomeLista('PROCED', dx('PROCED')),
    vazio(dx('CAPTFORMA')) ? '' : bx.nomeLista('CAPTFORMA', dx('CAPTFORMA')),
  ]);
  const casoOrigem = Number(dx('CASOORIG')) || 0, aceite = typeof dx('ACEITESEM') === 'string' && !Number.isNaN(Date.parse(dx('ACEITESEM'))) ? new Date(Date.parse(dx('ACEITESEM'))).toISOString() : '';
  const checklist = D.checklist(c, d).map((i) => ({ n: i.n, item: i.item, nome: i.nome, situacao: i.situacao, justificativa: i.justificativa, arquivos: i.arquivos.map((a) => ({ id: a.id, nome: a.nome, tamanho: a.tamanho, em: a.em })) }));
  const cartao = publico(cartaoDoCaso(caso, ms(ctx.agora())));
  return {
    caso: { ...cartao, tese: caso.tese, resumo: caso.resumo, telefone: caso.telefone ? 'cadastrado' : '', enviadoEm: caso.enviadoEm, anuencia: caso.anuencia, orcamento: caso.orcamento,
      distribuidoEm: caso.distribuidoEm, aceiteEm: caso.aceiteEm, protocoladoEm: caso.protocoladoEm, processo: caso.processo, tribunal: caso.tribunal, defesaDados: caso.defesaDados,
      resultado: caso.resultado, motivoEncerramento: caso.motivoEncerramento },
    procedimento, captacao, casoOrigem, aceitesEm: aceite, checklist, arquivos, historico,
    diligencias: diligencias.map((x) => ({ id: x.id, titulo: x.titulo, etapa: x.etapa, vence: x.vence })),
    chamados: chamados.map((x) => ({ id: x.id, numero: x.numero, assunto: x.assunto, etapa: x.etapa })),
    proximo: proximoDoCaso(caso), atalhos: atalhosDoCaso(ctx, caso), bitrix: BITRIX(caso.id),
  };
}

module.exports = (app) => {
  app.get('/api/indicacoes/painel', QUEM, async (ctx) => {
    const f = filtrosDe(ctx);
    return D.juntos(ctx, async () => {
      // a lista de parceiras sai junto com as outras leituras: os selos e a aba de monitorados esperam por ela
      const pParceiras = parceirasDe(ctx);
      const [parceiras, contagens, r] = await Promise.all([
        pParceiras, selos(ctx, f, pParceiras),
        f.aba === 'casos' ? painelCasos(ctx, f) : f.aba === 'chamados' ? painelChamados(ctx, f) : f.aba === 'diligencias' ? painelDiligencias(ctx, f) : painelMonitorados(ctx, f, pParceiras),
      ]);
      return {
        aba: f.aba, abas: ABAS.map((a) => ({ ...a, selo: contagens[a.id] })), periodo: f.periodo, parceira: f.parceira, busca: f.busca, hoje: ctx.hoje(),
        parceiras: parceiras.map((p) => ({ id: p.id, nome: p.nome })), indicadores: r.indicadores, colunas: r.colunas, cortado: r.cortado, corte: CORTE,
        ...(r.monitorados ? { monitorados: r.monitorados } : {}),
      };
    });
  });

  app.get('/api/indicacoes/caso', QUEM, async (ctx) => detalheDoCaso(ctx, idDe(ctx.q.get('id'), 'Caso')));

  app.get('/api/indicacoes/chamado', QUEM, async (ctx) => {
    const { chamado: x, conversa } = await D.chamados.obter(ctx, idDe(ctx.q.get('id'), 'Chamado'));
    return { chamado: x, conversa, atalhos: atalhosDoChamado(ctx, x), bitrix: BITRIX(x.id) };
  });

  app.get('/api/indicacoes/diligencia', QUEM, async (ctx) => {
    const { diligencia: x, conversa } = await D.diligencias.obter(ctx, idDe(ctx.q.get('id'), 'Diligência'));
    const { tentativas, ...resto } = x;
    return { diligencia: { ...resto, tentativas: tentativas.length, itens: x.itens.map((i) => ({ n: i.n, nome: i.nome, arquivo: i.arquivo, tamanho: i.tamanho, em: i.em })) }, conversa, atalhos: atalhosDaDiligencia(ctx, x), bitrix: BITRIX(x.id) };
  });

  app.get('/api/indicacoes/arquivo', QUEM, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Caso'), arquivo = idDe(ctx.q.get('arquivo'), 'Arquivo');
    const { d } = await D.casoPorId(ctx, id, { modulo: MODULO, funil: FUNIS.casos });
    const a = await D.arquivos.baixar(ctx, d, arquivo);
    return { arquivo: { nome: a.nome, bytes: a.bytes } };
  });
};
module.exports.REGRAS = { ABAS, FUNIS, ORIGEM_PORTAL, CORTE, MAX_FINAIS, MAX_CARTOES, MAX_BUSCA, LIMITE_MONIT, MAX_CASOS_DOC };
module.exports.monitoradosDe = monitoradosDe;
