'use strict';
// CRM DEXSATA — módulo "funil": #funil (Funil trabalhista, página 17 do layout) e #followup (Agenda de follow-up, página 18).
// Contrato: crm/ARQUITETURA.md. Acesso pelo módulo "leads": comercial e coordenações veem tudo, advogado só os casos dele,
// coordenação administrativa só lê. As etapas andam por D.transicao e os follow-ups por D.followups.
// A assinatura eletrônica e o WhatsApp (IA Fernanda) não estão conectados: as datas do contrato são registradas à mão, e os
// lembretes das regras automáticas entram na agenda como tarefa de uma pessoa.
const R = require('../../lib/regras');
const CAMPOS = require('../../bitrix/campos.json');
const D = require('../dominio');
const { Erro } = D;

const FUNIL = 'Trabalhista', MODULO = 'leads';
const COLUNAS = ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes', 'Pasta com a advogada'];
const PROTOCOLADA = 'Protocolada · processo ativo', DESQUALIFICADO = 'Desqualificado';
// Daqui em diante o lead já passou pela qualificação: o contrato só sai depois dela.
const QUALIFICADAS = ['Contrato enviado', 'Assinado · reunião', 'Documentos pendentes', 'Pasta com a advogada', PROTOCOLADA, 'Encerrada com êxito ou acordo', 'Encerrada sem êxito'];
const COM_PASTA_PRONTA = ['Assinado · reunião', 'Documentos pendentes'];
// As ações que esta tela oferece. As da advogada (conferir, protocolar, devolver, encerrar) ficam na pasta trabalhista.
const ACOES = ['qualificar', 'enviar-contrato', 'contrato-assinado', 'pedir-documentos', 'enviar-pasta', 'desqualificar', 'reabrir-lead'];
const MOTIVOS = CAMPOS.negocio.MOTDESQ.lista;
const FASES = Object.values(R.FASES_TRAB);
const CANAIS = ['WhatsApp', 'Telefone', 'Ligação + WhatsApp', 'Videochamada', 'E-mail', 'Presencial', 'CRM'];
const PERIODOS = ['hoje', 'semana'], ESCOPOS = ['meus', 'todos'];
const QUEM_AGENDA = ['comercial', 'advogado', 'coord_tecnico', 'diretor'];
const MAX_CARTOES = 60, MAX_DESQ = 100, MAX_LINHAS = 300;
const HORA = 3600000;
const COM_CONTRATO = ['Novo lead', 'Em qualificação', 'Contrato enviado'];
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Regras automáticas da página 18. `faz` é o que o CRM faz hoje: sem o WhatsApp, o lembrete da IA vira tarefa de uma pessoa.
const REGRAS = [
  { id: 'assinatura', titulo: 'Assinatura', texto: 'lembrete da IA em 24h e 72h; depois tarefa para o comercial.',
    faz: 'Contrato enviado há 24h sem assinatura: o CRM agenda "Cobrar assinatura" para o comercial; com 72h, o segundo lembrete.' },
  { id: 'documentos', titulo: 'Documentos', texto: 'cobrança a cada 2 dias úteis, com a lista do que falta.',
    faz: 'Lead em "Documentos pendentes": o CRM agenda "Cobrar documentos" a cada 2 dias úteis, com os itens do checklist que faltam.' },
  { id: 'pasta', titulo: 'Pasta completa', texto: 'aviso imediato à advogada responsável.',
    faz: 'Checklist completo: o CRM agenda "Enviar pasta à advogada" para o comercial; pasta enviada, agenda "Conferir a pasta e dar o aceite" para a advogada e marca como feito quando ela dá o aceite na pasta trabalhista.' },
  { id: 'sem_resposta', titulo: 'Lead sem resposta por 5 dias', texto: 'última tentativa e desqualificação para revisão.',
    faz: 'Lead novo recebe "Primeiro contato" na hora; parado 5 dias sem retorno, o CRM agenda "Última tentativa de contato" (sem resposta, desqualifique por "Sem resposta após 5 dias").' },
];
const AUTO = {
  assinatura: 'Cobrar assinatura', documentos: 'Cobrar documentos', enviarPasta: 'Enviar pasta à advogada',
  conferir: 'Conferir a pasta e dar o aceite', primeiro: 'Primeiro contato', ultima: 'Última tentativa de contato',
};

// ---------- entrada do navegador ----------
function idDe(v, rotulo = 'Identificador') {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo}: identificador inválido.`);
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: escolha uma das opções.`);
  return v;
}
const opcional = (v) => v === undefined || v === null || v === '';
// Dia ('AAAA-MM-DD') ou dia e hora do campo do navegador ('AAAA-MM-DDTHH:MM', hora de Brasília).
function quandoDe(v, rotulo) {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})(T([01]\d|2[0-3]):[0-5]\d)?$/.exec(v.trim()) : null;
  if (!m || D.dia(m[1]) !== m[1] || m[1] < '2000-01-01' || m[1] > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v.trim();
}

// ---------- contas ----------
const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? null : t; };
const diaBR = (iso) => { const t = ms(iso); return t === null ? '' : R.hojeBR(new Date(t)); };
const maisRecente = (...isos) => isos.filter((x) => ms(x) !== null).sort((a, b) => ms(a) - ms(b)).pop() || '';
const centavos = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (parte, todo) => (todo > 0 ? Math.round((parte / todo) * 100) : null);
// "CTPS (física ou digital)" → "CTPS"; "Extrato do FGTS" → "extrato do FGTS": como o layout escreve no meio da frase.
function curto(nome) {
  const s = String(nome || '').replace(/\s*\(.*\)\s*$/, '').trim();
  return /^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

// ---------- casos do funil, lidos em lote ----------
// D.casos aplica a regra do dono (com `proprios`, só os casos de quem pede: advogado pelo ADVOGADO, comercial pelo COMERCIAL)
// e, com checklist: true, traz o checklist item a item; cada caso já vem com movidoEm (a hora em que entrou na etapa de agora).
// O funil nunca é lido inteiro numa leitura só: o Bitrix24 devolve do negócio mais novo para o mais antigo e cada leitura para
// em CORTE, e o histórico (desqualificados e encerrados) só cresce. O painel lê o que está em andamento à parte do que acabou;
// a rotina e a agenda leem só as colunas do quadro e, pelo id, os casos de que precisam fora delas.
const CORTE = 3000;
const comFaltas = (caso) => ({ caso, faltam: caso.checklist.filter((i) => i.situacao === 'pendente').map((i) => curto(i.nome)) });
const lerCasos = (ctx, filtro, max) => D.casos(ctx, { modulo: MODULO, funil: FUNIL, checklist: true, filtro, ...(max ? { max } : {}) });
// Casos das etapas que quais(etapa) escolhe ({ id, nome, tipo } do dicionário), até CORTE; cortado: a leitura bateu no teto.
async function porEtapas(ctx, quais) {
  const etapas = ((await ctx.bx.dic()).etapas[FUNIL] || []).filter(quais).map((e) => e.id);
  const casos = etapas.length ? await lerCasos(ctx, { STAGE_ID: etapas }, CORTE) : [];
  return { casos: casos.map(comFaltas), cortado: casos.length >= CORTE };
}
// As colunas do quadro e, fora delas, os casos destes ids (de 50 em 50). Mais de CORTE em aberto: ficam os mais recentes, e o
// cliente do Bitrix24 registra o corte.
async function colunasE(ctx, ids) {
  const { casos } = await porEtapas(ctx, (e) => COLUNAS.includes(e.nome));
  const lidos = new Set(casos.map((x) => x.caso.id)), faltam = [...new Set(ids.map(Number))].filter((id) => id > 0 && !lidos.has(id)), lotes = [];
  for (let i = 0; i < faltam.length; i += 50) lotes.push(faltam.slice(i, i + 50));
  const fora = (await Promise.all(lotes.map((lote) => lerCasos(ctx, { ID: lote })))).flat().map(comFaltas);
  return casos.concat(fora);
}

// Quando o caso entrou na etapa: a data que a própria etapa grava ou a hora da última mudança de etapa, a mais recente.
function desdeDe(x, agoraMs) {
  const k = x.caso, t = k.trab;
  const passada = (v) => (ms(v) !== null && ms(v) <= agoraMs ? v : '');
  const marco = {
    'Contrato enviado': t.contratoEnviadoEm, 'Assinado · reunião': t.contratoAssinadoEm,
    'Documentos pendentes': passada(t.reuniaoEm) || t.contratoAssinadoEm, 'Pasta com a advogada': k.distribuidoEm,
  }[k.etapa];
  return maisRecente(k.criadoEm, k.movidoEm, marco);
}

// O que a qualificação ainda não levantou (vínculo, período, verbas pedidas e empresa reclamada).
function qualificacaoQueFalta(k) {
  const t = k.trab;
  return [!t.vinculo && 'vínculo', !t.periodo && 'período', !t.pedidos.length && 'verbas', !t.reclamada && 'reclamada'].filter(Boolean);
}

// Cor do cartão: vermelho = passou do ponto; laranja = pede atenção hoje; verde = pronto para o próximo passo.
function alertaDe(k, x, hoje, agoraMs) {
  const horas = (iso) => (ms(iso) === null ? 0 : (agoraMs - ms(iso)) / HORA);
  switch (k.etapa) {
    case 'Novo lead': return x.conversa === 'aguarda_humano' || horas(x.desde) >= 24 ? 'laranja' : '';
    case 'Em qualificação': return x.conversa === 'aguarda_humano' ? 'laranja' : '';
    case 'Contrato enviado': return horas(k.trab.contratoEnviadoEm || x.desde) >= 24 ? 'vermelho' : '';
    case 'Assinado · reunião': return !x.faltam.length ? 'verde' : k.trab.reuniaoEm && diaBR(k.trab.reuniaoEm) < hoje ? 'laranja' : '';
    case 'Documentos pendentes': return !x.faltam.length ? 'verde' : x.proximo && x.proximo.dia <= hoje ? 'laranja' : '';
    case 'Pasta com a advogada': return !k.limiteProtocolo ? '' : k.limiteProtocolo < hoje ? 'vermelho' : k.limiteProtocolo === hoje ? 'laranja' : '';
    default: return '';
  }
}

// Os follow-ups de um caso, todos (abertos, feitos e cancelados). Sem filtro de caso, D.followups.listar devolve no máximo
// 5.000 linhas, as mais antigas: com o tempo, os follow-ups de agora ficariam de fora de uma lista do banco inteiro.
const doCaso = (ctx, casoId) => D.followups.listar(ctx, { casoId });
// O cliente gravado no follow-up: o nome do contato ou, sem contato, o título do negócio (até 255 caracteres no Bitrix24), numa
// linha e no tamanho que D.followups.criar aceita (120). Nome comprido não pode impedir de agendar.
function nomeNoFollowup(k) {
  const nome = String(k.cliente || k.titulo || '').replace(/\s+/g, ' ').trim();
  return nome.length <= 120 ? nome : `${nome.slice(0, 119).replace(/[\uD800-\uDBFF]$/, '')}…`;
}
// Follow-ups em aberto e conversas da IA Fernanda por caso: só banco, uma leitura de cada.
function porCaso(ctx) {
  const followups = new Map(), conversas = new Map();
  for (const f of D.followups.listar(ctx, { status: 'aberto' })) {
    if (!f.caso_id) continue;
    const k = Number(f.caso_id);
    (followups.get(k) || followups.set(k, []).get(k)).push(f);
  }
  // a lista vem da conversa mexida por último para a primeira: fica a mais recente de cada caso
  for (const c of D.ia.listar(ctx, { ia: 'fernanda' })) if (c.caso_id && !conversas.has(Number(c.caso_id))) conversas.set(Number(c.caso_id), c.estado);
  return { followups, conversas };
}
const proximoDe = (fups) => { const f = fups.find((x) => x.status === 'aberto'); return f ? { id: f.id, quando: f.quando, dia: f.dia, oque: f.oque, situacao: f.situacao } : null; };
const ehCobrancaDeDocumentos = (f) => f.status !== 'cancelado' && /^cobrar (os )?documentos/i.test(f.oque || '');

function cartao(ctx, x, extra, hoje, agoraMs) {
  const k = x.caso, t = k.trab, fups = extra.followups.get(k.id) || [];
  const item = {
    id: k.id, numero: k.numero, cliente: k.cliente || k.titulo, pedidos: t.pedidos, campanha: t.campanha, origem: k.origem,
    etapa: k.etapa, desde: desdeDe(x, agoraMs), comercialId: k.comercialId, comercial: k.comercial, advogadoId: k.advogadoId, advogado: k.advogado,
    docs: k.docs, faltam: x.faltam, qualificacao: qualificacaoQueFalta(k), vinculo: t.vinculo,
    contratoEnviadoEm: t.contratoEnviadoEm, reuniaoEm: t.reuniaoEm, aceiteEm: k.aceiteEm, limiteProtocolo: k.limiteProtocolo,
    conversa: extra.conversas.get(k.id) || '', proximo: proximoDe(fups), avisos: 0,
    acoes: D.acoesPossiveis(ctx, k).filter((a) => ACOES.includes(a)),
  };
  item.alerta = alertaDe(k, { ...x, desde: item.desde, conversa: item.conversa, proximo: item.proximo }, hoje, agoraMs);
  return item;
}
const PESO = { vermelho: 0, laranja: 1, verde: 2, '': 3 };
// Na coluna, o que pede atenção sobe; depois, o lead novo mais recente primeiro e, nas outras etapas, quem espera há mais tempo.
const naOrdem = (etapa) => (a, b) => PESO[a.alerta] - PESO[b.alerta]
  || (etapa === 'Novo lead' ? (ms(b.desde) || 0) - (ms(a.desde) || 0) : (ms(a.desde) || 0) - (ms(b.desde) || 0)) || a.id - b.id;

// Despesas de tráfego pago da competência (funil Despesas, categoria "Tráfego pago"), sem as canceladas.
async function trafegoDoMes(ctx, mes) {
  const bx = ctx.bx;
  const [categoria, cancelada] = await Promise.all([bx.lista('DESPCAT', 'Tráfego pago'), bx.etapa('Despesas', 'Cancelada')]);
  const lidas = await bx.negocios('Despesas', { [bx.dx('DESPCAT')]: categoria, [bx.dx('COMPET')]: mes });
  return centavos(lidas.filter((d) => d.STAGE_ID !== cancelada).reduce((s, d) => s + (D.dinheiro(d[bx.dx('VLPAGO')]) || D.dinheiro(d.OPPORTUNITY)), 0));
}

// Quem pode receber caso: o perfil advogado ou a marca "também atua como advogado(a)".
const advogados = (ctx) => ctx.db.all(`SELECT bitrix_id AS id, nome FROM colaboradores WHERE ${D.EH_ADVOGADO} AND ativo = 1 ORDER BY nome`).map((l) => ({ id: String(l.id), nome: l.nome || `Usuário ${l.id}` }));
function colaboradores(ctx, perfis) {
  return ctx.db.all(`SELECT bitrix_id, nome, perfil FROM colaboradores WHERE ativo = 1 AND perfil IN (${perfis.map(() => '?').join(', ')}) ORDER BY nome`, ...perfis)
    .map((l) => ({ id: String(l.bitrix_id), nome: l.nome || `Usuário ${l.bitrix_id}`, perfil: l.perfil }));
}

// ---------- #funil ----------
async function painel(ctx) {
  const hoje = ctx.hoje(), mes = hoje.slice(0, 7), agoraMs = Date.parse(ctx.agora());
  const veCusto = !!ctx.nivel('dre');
  // em andamento (o quadro e os processos) e encerrados (desqualificados e encerradas), cada leitura com o seu teto
  // (com os usuários do contexto junto, e não numa rodada depois; na tela, D.juntos põe as listas num batch só)
  const [andamento, encerrados, trafego] = await Promise.all([
    porEtapas(ctx, (e) => e.tipo === 'A'), porEtapas(ctx, (e) => e.tipo !== 'A'), veCusto ? trafegoDoMes(ctx, mes) : null, ctx.bx.usuarios(),
  ]);
  const casos = andamento.casos.concat(encerrados.casos);
  const extra = porCaso(ctx);

  const doMes = casos.filter((x) => diaBR(x.caso.criadoEm).slice(0, 7) === mes);
  const qualificados = doMes.filter((x) => QUALIFICADAS.includes(x.caso.etapa)).length;
  const contratos = casos.filter((x) => diaBR(x.caso.trab.contratoAssinadoEm).slice(0, 7) === mes).length;
  // "vencendo hoje": a agenda de quem pede, se for do comercial; a de todos, para quem cuida da equipe.
  const minhaAgenda = ctx.u.perfil === 'comercial' ? { responsavelId: ctx.u.id } : {};
  const abertos = D.followups.listar(ctx, { status: 'aberto', ate: hoje, ...minhaAgenda });
  const dias = D.param(ctx, 'dias_protocolo_trab');

  const colunas = COLUNAS.map((etapa) => {
    const itens = casos.filter((x) => x.caso.etapa === etapa).map((x) => cartao(ctx, x, extra, hoje, agoraMs)).sort(naOrdem(etapa));
    const cartoes = itens.slice(0, MAX_CARTOES);
    // os avisos já mandados (feitos ou em aberto) só aparecem em "Documentos pendentes": o caso é relido inteiro, e só o dos
    // cartões que vão para a tela (uma leitura do banco por cartão, no máximo MAX_CARTOES)
    if (etapa === 'Documentos pendentes') for (const i of cartoes) i.avisos = doCaso(ctx, i.id).filter(ehCobrancaDeDocumentos).length;
    return { etapa, total: itens.length, cartoes, foraDaLista: Math.max(0, itens.length - MAX_CARTOES) };
  });

  const protocoladas = casos.filter((x) => x.caso.etapa === PROTOCOLADA).map((x) => x.caso);
  const porFase = new Map(FASES.map((f) => [f, 0]));
  let semFase = 0;
  for (const k of protocoladas) { if (porFase.has(k.faseDetalhe)) porFase.set(k.faseDetalhe, porFase.get(k.faseDetalhe) + 1); else semFase++; }

  const porMotivo = new Map();
  for (const x of casos.filter((y) => y.caso.etapa === DESQUALIFICADO)) {
    const motivo = x.caso.trab.motivoDesq || 'Sem motivo informado';
    (porMotivo.get(motivo) || porMotivo.set(motivo, []).get(motivo)).push(x);
  }
  const ordemDoMotivo = (m) => (MOTIVOS.includes(m) ? MOTIVOS.indexOf(m) : MOTIVOS.length);
  const motivos = [...porMotivo.entries()].sort((a, b) => b[1].length - a[1].length || ordemDoMotivo(a[0]) - ordemDoMotivo(b[0])).map(([motivo, lista]) => ({
    motivo, n: lista.length,
    leads: lista.map((x) => ({ x, desde: desdeDe(x, agoraMs) })).sort((a, b) => (ms(b.desde) || 0) - (ms(a.desde) || 0)).slice(0, MAX_DESQ).map(({ x, desde }) => ({
      id: x.caso.id, numero: x.caso.numero, cliente: x.caso.cliente || x.caso.titulo, campanha: x.caso.trab.campanha, pedidos: x.caso.trab.pedidos, desde,
      reabrir: D.acoesPossiveis(ctx, x.caso).includes('reabrir-lead'),
    })),
  }));

  return {
    hoje, mes,
    // uma das leituras bateu no teto: o quadro e os números contam os CORTE casos mais recentes de cada grupo
    cortado: andamento.cortado || encerrados.cortado, corte: CORTE,
    indicadores: {
      leadsMes: doMes.length, leadsHoje: doMes.filter((x) => diaBR(x.caso.criadoEm) === hoje).length,
      qualificados, qualificadosPct: pct(qualificados, doMes.length), contratos,
      // custo do tráfego pago: só para quem vê as despesas do escritório
      trafego: trafego === null ? null : { total: trafego, porLead: doMes.length && trafego ? centavos(trafego / doMes.length) : null, porContrato: contratos && trafego ? centavos(trafego / contratos) : null },
      followupsHoje: abertos.filter((f) => f.dia === hoje).length, followupsAtrasados: abertos.filter((f) => f.dia < hoje).length,
      pastas: casos.filter((x) => x.caso.etapa === 'Pasta com a advogada').length, diasProtocolo: Number.isInteger(dias) ? dias : null,
    },
    colunas,
    fases: { total: protocoladas.length, itens: FASES.map((fase) => ({ fase, n: porFase.get(fase) })), semFase },
    desqualificados: { total: motivos.reduce((s, m) => s + m.n, 0), motivos },
    advogados: advogados(ctx),
    motivos: MOTIVOS,
  };
}

// ---------- #followup ----------
// O botão principal da linha. "Automático" é só o lembrete que a IA mandaria no WhatsApp: as regras da pasta são de gente.
function tipoDoFollowup(f) {
  const oque = f.oque || '';
  if (oque === D.recusas.OQUE) return 'recusa';
  if (/^enviar (a )?pasta/i.test(oque)) return 'pasta';
  if (/^conferir a pasta/i.test(oque)) return 'conferir';
  if (f.auto) return 'automatico';
  if (/^reuni/i.test(oque) || f.canal === 'Videochamada') return 'reuniao';
  return 'contato';
}

// Orçamento recusado (cliente, parceira e valor de uma Indicação): o comercial só vê e só mexe no que está com ele.
const recusaAlheia = (ctx, f) => ctx.u.perfil === 'comercial' && f.oque === D.recusas.OQUE && String(f.responsavel_id) !== String(ctx.u.id);
function followupMeu(ctx, id) {
  const f = ctx.db.get('SELECT oque, responsavel_id FROM followups WHERE id = ?', id);
  if (f && recusaAlheia(ctx, f)) throw new Erro(404, 'Follow-up não encontrado.');
}
async function agenda(ctx) {
  const hoje = ctx.hoje(), agoraMs = Date.parse(ctx.agora()), eu = String(ctx.u.id);
  const periodo = opcional(ctx.q.get('periodo')) ? 'hoje' : umDe(ctx.q.get('periodo'), PERIODOS, 'Período');
  // Quem vê a agenda inteira escolhe; o advogado (só os dele) vê a própria. O comercial abre na dele.
  const podeTodos = !ctx.proprios(MODULO);
  const pedido = opcional(ctx.q.get('escopo')) ? '' : umDe(ctx.q.get('escopo'), ESCOPOS, 'Mostrar');
  const escopo = !podeTodos ? 'meus' : pedido || (ctx.u.perfil === 'comercial' ? 'meus' : 'todos');
  const ate = periodo === 'hoje' ? hoje : R.somaDias(hoje, 6);

  const lista = D.followups.listar(ctx, { status: 'aberto', ate, ...(escopo === 'meus' ? { responsavelId: eu } : {}) }).filter((f) => !recusaAlheia(ctx, f));
  const linhas = lista.slice(0, MAX_LINHAS);
  // as colunas do quadro (indicadores, documentos e a lista de leads) e, fora delas, o caso de cada linha da agenda
  const casos = await colunasE(ctx, linhas.map((f) => f.caso_id).filter(Boolean));
  const porId = new Map(casos.map((x) => [x.caso.id, x]));
  const doEscopo = escopo === 'todos' ? casos : casos.filter((x) => x.caso.comercialId === eu || x.caso.advogadoId === eu);
  const naEtapa = (etapa) => doEscopo.filter((x) => x.caso.etapa === etapa);

  const perfilDe = new Map(colaboradores(ctx, R.INTERNOS).map((c) => [c.id, c.perfil]));
  // o orçamento recusado pela parceira que o follow-up tenta recuperar (crm/dominio/recusas.js): motivo e situação
  const recusas = D.recusas.porFollowup(ctx, linhas.filter((f) => f.oque === D.recusas.OQUE).map((f) => f.id));
  const itens = linhas.map((f) => {
    const rc = recusas.get(f.id);
    const x = f.caso_id ? porId.get(Number(f.caso_id)) : null, acoes = x ? D.acoesPossiveis(ctx, x.caso) : [];
    return {
      id: f.id, casoId: Number(f.caso_id) || 0, cliente: f.cliente || (x ? x.caso.cliente : ''), quando: f.quando, dia: f.dia, comHora: String(f.quando || '').length > 10,
      situacao: f.situacao, oque: f.oque, detalhe: f.detalhe || '', responsavelId: f.responsavel_id || '', responsavel: f.responsavel_nome || '',
      responsavelPerfil: perfilDe.get(String(f.responsavel_id)) || '', canal: f.canal || '', auto: !!f.auto, tipo: tipoDoFollowup(f),
      caso: x ? { etapa: x.caso.etapa, numero: x.caso.numero, faltam: x.faltam.length, enviarPasta: acoes.includes('enviar-pasta') && !x.faltam.length } : null,
      ...(rc ? { recusa: { id: rc.id, numero: rc.numero, empresa: rc.empresa, valor: rc.valor, motivo: rc.motivo, detalhe: rc.detalhe, situacao: rc.situacao, recusadoEm: rc.recusadoEm } } : {}),
    };
  });

  const emAberto = casos.filter((x) => COLUNAS.includes(x.caso.etapa));
  return {
    hoje, periodo, escopo, podeTodos, mais: Math.max(0, lista.length - MAX_LINHAS),
    indicadores: {
      assinatura: naEtapa('Contrato enviado').length,
      reunioes: naEtapa('Assinado · reunião').filter((x) => x.caso.trab.reuniaoEm && diaBR(x.caso.trab.reuniaoEm) >= hoje).length,
      documentos: naEtapa('Documentos pendentes').filter((x) => x.faltam.length).length,
      prontas: doEscopo.filter((x) => COM_PASTA_PRONTA.includes(x.caso.etapa) && !x.faltam.length).length,
    },
    itens,
    regras: { ligada: D.param(ctx, 'auto_followups') === true, itens: REGRAS },
    documentos: {
      itens: R.checklist('trabalhista').map((i) => i.nome),
      casos: naEtapa('Documentos pendentes').filter((x) => x.faltam.length).map((x) => ({ x, desde: desdeDe(x, agoraMs) }))
        .sort((a, b) => (ms(a.desde) || 0) - (ms(b.desde) || 0))
        .map(({ x, desde }) => ({ id: x.caso.id, numero: x.caso.numero, cliente: x.caso.cliente || x.caso.titulo, faltam: x.faltam, desde })),
    },
    leads: emAberto.map((x) => ({ id: x.caso.id, cliente: x.caso.cliente || x.caso.titulo, numero: x.caso.numero, etapa: x.caso.etapa }))
      .sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR') || a.id - b.id),
    responsaveis: podeTodos ? colaboradores(ctx, QUEM_AGENDA) : [{ id: eu, nome: ctx.u.nome, perfil: ctx.u.perfil }],
    advogados: advogados(ctx),
    canais: CANAIS, agoraMs,
  };
}

// ---------- automação: os follow-ups das regras da página 18 ----------
// Só com o parâmetro auto_followups ligado. Nunca duplica: um follow-up aberto por caso e regra, e cada lembrete uma vez por
// passagem pela etapa (o que foi agendado depois de o caso entrar nela conta, feito ou não). Com o aceite dado na pasta
// trabalhista, o "Conferir a pasta e dar o aceite" automático que ainda estiver em aberto é marcado como feito (uma vez: feito,
// não volta a aberto). Devolve { motivo, criados: [{ casoId, oque, responsavelId }], concluidos: [{ casoId, id, oque }],
// falhas: [{ casoId, erro }] }.
async function automatizar(ctx) {
  const criados = [], concluidos = [], falhas = [];
  if (D.param(ctx, 'auto_followups') !== true) return { motivo: 'desligada', criados, concluidos, falhas };
  const hoje = ctx.hoje(), agoraMs = Date.parse(ctx.agora());
  // as colunas do quadro e, fora delas, os casos com "Conferir a pasta" automático em aberto (o aceite o conclui em qualquer etapa)
  const conferir = D.followups.listar(ctx, { status: 'aberto' }).filter((f) => f.auto && f.oque === AUTO.conferir && f.caso_id).map((f) => f.caso_id);
  const casos = await colunasE(ctx, conferir);
  const ativos = new Set(colaboradores(ctx, R.INTERNOS).map((c) => c.id));
  // Sem comercial ativo, o follow-up vai para a diretoria, como na recusa de orçamento (D.recusas); sem ninguém, fica em `falhas`.
  const comercialPadrao = (colaboradores(ctx, ['comercial'])[0] || {}).id || '', reserva = comercialPadrao ? '' : (colaboradores(ctx, ['diretor'])[0] || {}).id || '';
  const semNinguem = new Set();

  const cuidar = (x) => {
    // caso a caso: a lista do banco inteiro para nos 5.000 follow-ups mais antigos, e o que a regra já agendou ficaria de fora
    // (ela agendaria de novo a cada rodada)
    const k = x.caso, fups = doCaso(ctx, k.id), desde = desdeDe(x, agoraMs);
    const horas = (iso) => (ms(iso) === null ? -1 : (agoraMs - ms(iso)) / HORA);
    const depois = (iso) => fups.filter((f) => ms(f.criado_em) !== null && ms(iso) !== null && ms(f.criado_em) >= ms(iso));
    const daRegra = (lista, oque) => lista.filter((f) => f.auto && f.oque === oque);
    const aberto = (oque) => daRegra(fups, oque).some((f) => f.status === 'aberto');
    const comercial = ativos.has(k.comercialId) ? k.comercialId : comercialPadrao || reserva;
    const agendar = (oque, detalhe, responsavelId, canal) => {
      if (aberto(oque)) return;
      if (!responsavelId) { semNinguem.add(k.id); return; }
      const daDiretoria = !!reserva && responsavelId === reserva && responsavelId !== k.comercialId && oque !== AUTO.conferir;
      const id = D.followups.criar(ctx, { casoId: k.id, cliente: nomeNoFollowup(k), quando: hoje, oque, detalhe: daDiretoria ? `${detalhe} · sem comercial ativo no CRM: veio para a diretoria` : detalhe, responsavelId, canal });
      const f = { id, caso_id: k.id, oque, auto: 1, status: 'aberto', criado_em: ctx.agora(), quando: hoje };
      fups.push(f);
      criados.push({ casoId: k.id, oque, responsavelId });
    };
    const concluir = (f, nota) => {
      f.status = D.followups.concluir(ctx, f.id, { nota });
      concluidos.push({ casoId: k.id, id: f.id, oque: f.oque });
    };

    if (k.etapa === 'Contrato enviado' && k.trab.contratoEnviadoEm) {
      const feitos = daRegra(depois(k.trab.contratoEnviadoEm), AUTO.assinatura).length, h = horas(k.trab.contratoEnviadoEm);
      if (feitos === 0 && h >= 24) agendar(AUTO.assinatura, 'Contrato enviado há 24h e ainda sem assinatura · lembrete de 24h', comercial, 'WhatsApp');
      else if (feitos === 1 && h >= 72) agendar(AUTO.assinatura, 'Contrato enviado há 72h e ainda sem assinatura · lembrete de 72h; sem retorno, ligue para o cliente', comercial, 'Ligação + WhatsApp');
    }
    if (k.etapa === 'Documentos pendentes' && x.faltam.length) {
      const cobrancas = daRegra(fups, AUTO.documentos).filter((f) => f.status !== 'cancelado');
      const base = maisRecente(desde, ...cobrancas.map((f) => (String(f.quando).length === 10 ? `${f.quando}T12:00:00-03:00` : f.quando)));
      if (R.uteisEntre(diaBR(base), hoje) >= 2) agendar(AUTO.documentos, `Faltam: ${x.faltam.join(', ')} · ${cobrancas.length + 1}º aviso`, comercial, 'WhatsApp');
    }
    if (COM_PASTA_PRONTA.includes(k.etapa) && !x.faltam.length && !daRegra(depois(desde), AUTO.enviarPasta).length) {
      agendar(AUTO.enviarPasta, 'Documentos completos: envie a pasta para a advogada', comercial, 'CRM');
    }
    if (k.etapa === 'Pasta com a advogada' && !k.aceiteEm && ativos.has(k.advogadoId) && !daRegra(depois(k.distribuidoEm || desde), AUTO.conferir).length) {
      agendar(AUTO.conferir, 'Pasta completa enviada pelo comercial: confira e dê o aceite', k.advogadoId, 'CRM');
    }
    // aceite dado na pasta trabalhista (em qualquer etapa: a pasta pode ter sido protocolada antes desta rodada)
    if (k.aceiteEm) for (const f of daRegra(fups, AUTO.conferir)) if (f.status === 'aberto') concluir(f, 'Aceite dado na pasta trabalhista');
    if (k.etapa === 'Novo lead' && !fups.length) {
      agendar(AUTO.primeiro, k.trab.campanha ? `Lead novo da campanha ${k.trab.campanha}: faça o primeiro contato` : 'Lead novo: faça o primeiro contato', comercial, 'WhatsApp');
    }
    if ((k.etapa === 'Novo lead' || k.etapa === 'Em qualificação') && horas(desde) >= 5 * 24
      && !fups.some((f) => f.status === 'aberto') && !daRegra(depois(desde), AUTO.ultima).length) {
      agendar(AUTO.ultima, 'Sem resposta há 5 dias: última tentativa. Sem retorno, desqualifique por "Sem resposta após 5 dias" para revisão.', comercial, 'WhatsApp');
    }
  };
  for (const x of casos) {
    // O dado de um caso que o domínio recusa (ou o follow-up que alguém concluiu no mesmo instante) não segura os casos depois
    // dele: fica no registro e a próxima rodada tenta de novo. Falha do sistema (sem status, ou 5xx) para a rodada.
    try { cuidar(x); } catch (e) {
      if (!e || !e.status || e.status >= 500) throw e;
      const erro = String(e.message || e).replace(/\s+/g, ' ').slice(0, 200);
      falhas.push({ casoId: x.caso.id, erro });
      console.error(`${ctx.agora()} funil: a rotina dos follow-ups pulou o lead ${x.caso.id} — ${erro}`);
    }
  }
  if (semNinguem.size) {
    const erro = 'Nenhum comercial nem diretor ativo no CRM para receber o follow-up.';
    for (const casoId of semNinguem) falhas.push({ casoId, erro });
    console.error(`${ctx.agora()} funil: ${semNinguem.size} ${semNinguem.size === 1 ? 'lead ficou' : 'leads ficaram'} sem follow-up automático — ${erro}`);
  }
  return { motivo: '', criados, concluidos, falhas };
}

module.exports = (app) => {
  // Tudo o que #funil mostra, numa chamada só.
  app.get('/api/funil/painel', { modulo: MODULO }, async (ctx) => D.juntos(ctx, () => painel(ctx)));
  // Tudo o que #followup mostra, numa chamada só.
  app.get('/api/funil/followups', { modulo: MODULO }, async (ctx) => agenda(ctx));

  // Mudança de etapa do lead. O caso é conferido para quem pede antes (404 para o que não é dele); a tabela de transições
  // decide o resto. Com followupId, o follow-up que pediu a ação é marcado como feito depois.
  app.post('/api/funil/transicao', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Lead'), acao = umDe(b.acao, ACOES, 'Ação'), d = b.dados && typeof b.dados === 'object' && !Array.isArray(b.dados) ? b.dados : {};
    const dados = {};
    // o dia do envio e o da assinatura são opcionais (sem eles, agora); D.transicao confere que não são futuros
    if (acao === 'enviar-contrato' && !opcional(d.enviadoEm)) dados.enviadoEm = d.enviadoEm;
    if (acao === 'contrato-assinado' && !opcional(d.assinadoEm)) dados.assinadoEm = d.assinadoEm;
    if (acao === 'contrato-assinado' && !opcional(d.reuniaoEm)) {
      const r = quandoDe(d.reuniaoEm, 'Reunião');
      if (r.length === 10) throw new Erro(400, 'Reunião: informe o dia e a hora.');
      dados.reuniaoEm = r;
    }
    if (acao === 'enviar-pasta') dados.advogadoId = String(idDe(d.advogadoId, 'Advogada'));
    if (acao === 'desqualificar') {
      Object.assign(dados, { motivo: umDe(d.motivo, MOTIVOS, 'Motivo'), detalhe: D.texto(d.detalhe, 'Detalhe', { max: 500 }) });
      // "Outro" sem explicação não serve a quem revisa a desqualificação
      if (dados.motivo === 'Outro' && D.oQueSeLe(dados.detalhe).replace(/\s/g, '').length < 5) throw new Erro(400, 'Detalhe: com o motivo "Outro", conte o motivo em poucas palavras.');
    }
    const followupId = opcional(b.followupId) ? 0 : idDe(b.followupId, 'Follow-up');
    await D.casoPorId(ctx, id, { modulo: MODULO, funil: FUNIL });
    // só depois de conferir o lead: quem não o vê não descobre a que lead cada follow-up pertence
    if (followupId) {
      const f = ctx.db.get('SELECT caso_id FROM followups WHERE id = ?', followupId);
      if (!f || Number(f.caso_id) !== id) throw new Erro(400, 'Follow-up: não é deste lead.');
    }
    const r = await D.transicao(ctx, id, acao, dados);
    const avisos = [...(r.avisos || [])];
    if (followupId) {
      // A etapa já mudou: falha daqui em diante vira aviso, nunca erro (repetida, a ação daria 409 e a pessoa não saberia que andou).
      try { D.followups.concluir(ctx, followupId, { nota: `Feito pela agenda: ${r.etapa}` }); } catch (e) {
        if (!e || !e.status || e.status >= 500) console.error(`${ctx.agora()} funil: follow-up ${followupId} não concluído depois de ${acao} no lead ${id} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
        avisos.push('O follow-up não foi marcado como feito: marque à mão na agenda.');
      }
    }
    return { ok: true, etapa: r.etapa, avisos };
  });

  // Orçamento recusado pela parceira (follow-up "Recuperar orçamento recusado"): Recuperado volta o caso a "Orçamento para
  // aprovar" (D.transicao 'recuperar-orcamento'); Perdido só marca. O comercial decide a recusa do follow-up dele; a coordenação
  // técnica e a diretoria, qualquer uma (D.recusas.decidir confere).
  app.post('/api/funil/recusa', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo || {};
    return D.recusas.decidir(ctx, idDe(b.id, 'Recusa'), { decisao: b.decisao, nota: b.nota });
  });

  app.post('/api/funil/followup-novo', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo, casoId = idDe(b.casoId, 'Lead');
    const quando = quandoDe(b.quando, 'Quando'), oque = D.texto(b.oque, 'O quê', { min: 3, max: 200 });
    const detalhe = D.texto(b.detalhe, 'Detalhe', { max: 2000 }), canal = umDe(b.canal, CANAIS, 'Canal');
    const responsavelId = opcional(b.responsavelId) ? String(ctx.u.id) : String(idDe(b.responsavelId, 'Responsável'));
    if (!colaboradores(ctx, QUEM_AGENDA).some((c) => c.id === responsavelId)) throw new Erro(400, 'Responsável: escolha um colaborador do comercial, da advocacia ou da coordenação.');
    // O lead é conferido para quem pede (404 para o que não é dele). O negócio conferido vai junto: com `proprios`, a advogada
    // agenda no caso que é dela no Bitrix24, mesmo sem prazo nem follow-up dela no banco.
    const { d, caso } = await D.casoPorId(ctx, casoId, { modulo: MODULO, funil: FUNIL });
    return { ok: true, id: D.followups.criar(ctx, { casoId, cliente: nomeNoFollowup(caso), quando, oque, detalhe, canal, responsavelId }, { caso: d }) };
  });
  app.post('/api/funil/followup-concluir', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Follow-up'), nota = D.texto(ctx.corpo.nota, 'Nota', { max: 1000 });
    followupMeu(ctx, id);
    return { ok: true, status: D.followups.concluir(ctx, id, { nota }) };
  });
  app.post('/api/funil/followup-adiar', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Follow-up'), quando = quandoDe(ctx.corpo.quando, 'Nova data'), motivo = D.texto(ctx.corpo.motivo, 'Motivo', { min: 5, max: 500 });
    followupMeu(ctx, id);
    return { ok: true, quando: D.followups.adiar(ctx, id, { quando, motivo }) };
  });
  app.post('/api/funil/followup-cancelar', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Follow-up'), motivo = D.texto(ctx.corpo.motivo, 'Motivo', { min: 5, max: 500 });
    followupMeu(ctx, id);
    return { ok: true, status: D.followups.cancelar(ctx, id, { motivo }) };
  });

  // Selo do menu: follow-ups atrasados e de hoje — os do próprio comercial; os de todos, para quem cuida da equipe.
  app.selo('followup', { modulo: MODULO }, async (ctx) => D.followups.listar(ctx, {
    status: 'aberto', ate: ctx.hoje(), ...(ctx.u.perfil === 'comercial' ? { responsavelId: ctx.u.id } : {}),
  }).length);

  // ---------- contrato de honorários em Word ----------
  app.get('/api/funil/contrato-modelo', { modulo: MODULO }, async (ctx) => {
    const m = await D.contrato.acharModelo(ctx);
    return { modelo: m ? { nome: m.nome, em: m.em } : null, podeEnviar: R.pode(ctx.u.perfil, 'acervo', 'editar') };
  });
  app.get('/api/funil/contrato-exemplo', { modulo: MODULO }, () => ({ arquivo: { nome: 'Exemplo de modelo de contrato.docx', tipo: WORD, bytes: D.contrato.exemplo() } }));
  app.post('/api/funil/contrato-modelo', { modulo: MODULO, acao: 'editar', corpoMax: 14_500_000 }, async (ctx) => ({ ok: true, ...(await D.contrato.enviarModelo(ctx, ctx.corpo.arquivo)) }));
  app.post('/api/funil/contrato-gerar', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Lead'), { d, caso } = await D.casoPorId(ctx, id, { modulo: MODULO, funil: FUNIL });
    if (!COM_CONTRATO.includes(caso.etapa)) throw new Erro(409, 'O contrato é gerado antes da assinatura: com o lead novo, em qualificação ou com o contrato enviado.');
    const r = await D.contrato.gerar(ctx, d, caso, ctx.corpo);
    return { ok: true, id, arquivo: r.arquivo.id, nome: r.arquivo.nome, faltam: r.faltam, estranhos: r.estranhos };
  });
  app.get('/api/funil/contrato', { modulo: MODULO }, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Lead'), arquivo = idDe(ctx.q.get('arquivo'), 'Arquivo'), { d } = await D.casoPorId(ctx, id, { modulo: MODULO, funil: FUNIL });
    const a = await D.arquivos.baixar(ctx, d, arquivo);
    return { arquivo: { nome: a.nome, tipo: WORD, bytes: a.bytes } };
  });

  app.rotina('funil.followups', { cadaMin: 30 }, automatizar);
  // Follow-ups ↔ tarefas do Bitrix24 (dominio/tarefas.js).
  app.rotina('funil.tarefas', { cadaMin: 5 }, (ctx) => D.tarefas.espelharFollowups(ctx));
};
module.exports.REGRAS = REGRAS;
module.exports.AUTO = AUTO;
