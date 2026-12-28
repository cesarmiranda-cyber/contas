'use strict';
// CRM DEXSATA — módulo "prazos": #prazos (Meus prazos). Layout: página 11 do PDF. Contrato: crm/ARQUITETURA.md.
// Advogado vê só o que é dele; diretoria e coordenação técnica veem todos (com filtro por advogado); coordenação
// administrativa e comercial só leem. Toda alteração passa pelo domínio (prazos, diligências, consultas, histórico) ou grava
// na agenda do próprio usuário, e cada uma tem a sua rota POST.
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro } = D;

const EM_CURSO = ['aberto', 'com_supervisor'];
const PERIODOS = ['hoje', 'semana', 'mes', 'todos'];
const MAX_SEMANA = 3;                           // o seletor vai até a quarta semana: o mesmo alcance do arquivo .ics
const DIAS_DO_MES = 30;
const SEMANAS_DO_ICS = 4;
const MAX_LINHAS = 300, MAX_CASOS = 300, PRAZOS_POR_DIA = 3;
const MODULO_DO_FUNIL = { 'Indicações': 'indicacoes', 'Trabalhista': 'leads' };
const CONFERENCIA = { 'Indicações': 'Com o advogado · conferência', 'Trabalhista': 'Pasta com a advogada' };
const COM_A_PARCEIRA = ['Novo · dar ciência', 'Em andamento'], VALIDANDO = 'Com o advogado · validando';
const TIPOS_AGENDA = ['compromisso', 'audiencia', 'reuniao'];
const TELA_DA_IA = ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'];
const TITULO_CIENCIA = 'Ciência do retorno da parceira';
const SUMIU = 'Registro não encontrado.';

// ---------- entrada do navegador ----------
const vazio = (v) => v === undefined || v === null || v === '';
function idDe(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, 'Identificador inválido.');
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}
const opcional = (v, lista, rotulo) => (vazio(v) ? '' : umDe(v, lista, rotulo));
function inteiroDe(v, rotulo, min, max) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  const n = /^\d{1,6}$/.test(s) ? Number(s) : NaN;
  if (!(n >= min && n <= max)) throw new Erro(400, `${rotulo}: informe um número de ${min} a ${max}.`);
  return n;
}
function diaDe(v, rotulo, podeFaltar = false) {
  if (vazio(v)) {
    if (podeFaltar) return '';
    throw new Erro(400, `${rotulo}: informe a data.`);
  }
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
function horaDe(v, rotulo) {
  if (vazio(v)) return '';
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim())) throw new Erro(400, `${rotulo}: hora inválida (use HH:MM).`);
  return v.trim();
}
// O leitor de texto do domínio: tira também as marcas de direção (U+202E e afins), que trocariam a ordem do que aparece na
// agenda, na tarefa do Bitrix24 e no histórico.
const textoDe = (v, rotulo, opcoes) => D.texto(v, rotulo, opcoes);
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

// ---------- ajudantes ----------
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const corte = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
const HORA_BR = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const horaBR = (iso) => HORA_BR.format(new Date(iso));
const diaBR = (iso) => R.hojeBR(new Date(iso));
// Sem valor definido a tela mostra o colchete do layout ([DIAS]): aqui vira null.
function numero(ctx, chave) {
  const n = D.param(ctx, chave);
  return Number.isInteger(n) && n > 0 ? n : null;
}
const TESE_CURTA = new Map(Object.values(R.TESES).map((t) => [t.nome, t.curto]));
// Na lista do Bitrix24 a tese é "Busca e apreensão"; o layout escreve "Defesa em busca e apreensão".
const teseCurta = (tese) => TESE_CURTA.get(tese) || (tese === 'Busca e apreensão' ? R.TESES.busca_apreensao.nome : tese || '');
const minuscula = (t) => (t ? t[0].toLowerCase() + t.slice(1) : '');
// Número para o endereço wa.me: só dígitos, com o 55. Formato que não dá para reconhecer fica sem número.
function whats(telefone) {
  const d = String(telefone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return (d.length === 12 || d.length === 13) && d.startsWith('55') ? d : '';
}

// A semana da tela é hoje mais os quatro dias úteis seguintes (como a agenda da página 11, de quinta a quarta); as
// seguintes emendam nela, de cinco em cinco dias úteis.
function semanaDe(hoje, n) {
  let de = hoje, ate = R.somaUteis(hoje, 4);
  for (let i = 0; i < n; i += 1) { de = R.somaDias(ate, 1); ate = R.somaUteis(ate, 5); }
  return { de, ate };
}
// Os dias que viram coluna: os úteis, hoje (mesmo num sábado) e qualquer outro que tenha alguma coisa marcada.
function diasDa(janela, hoje, temItem) {
  const dias = [];
  for (let d = janela.de; d <= janela.ate; d = R.somaDias(d, 1)) if (d === hoje || R.diaUtil(d) || temItem(d)) dias.push(d);
  return dias;
}

// ---------- prazos ----------
const ORDEM = { P1: 0, P2: 1, P3: 2 };
const andamento = (p) => !!p.auto && p.tipo === 'Dar andamento';
// Por prioridade; na mesma prioridade, o automático depois do que tem data de juízo e, por fim, o mais antigo primeiro.
const porPrioridade = (a, b) => (ORDEM[a.prioridade] ?? 3) - (ORDEM[b.prioridade] ?? 3) || Number(andamento(a)) - Number(andamento(b))
  || cmp(a.data_interna || '', b.data_interna || '') || a.id - b.id;
const etiqueta = (p) => (andamento(p) ? 'Auto' : p.prioridade || '');
const nomeDoPrazo = (p) => [p.tipo || 'Prazo', p.cliente].filter(Boolean).join(' · ');

function advogadosDoFiltro(ctx) {
  return ctx.db.all(`SELECT bitrix_id AS id, nome, ativo FROM colaboradores WHERE ${D.EH_ADVOGADO} ORDER BY nome COLLATE NOCASE, bitrix_id`)
    .map((a) => ({ id: String(a.id), nome: a.ativo ? a.nome : `${a.nome} (inativo)` }));
}
// De quem é o que a tela mostra: com `proprios`, sempre de quem pede; senão, do advogado escolhido no filtro ('' = todos).
function alvoDe(ctx, pedido) {
  if (ctx.proprios('prazos')) return { alvo: String(ctx.u.id), advogados: [], escolhido: '' };
  const advogados = advogadosDoFiltro(ctx);
  if (vazio(pedido)) return { alvo: '', advogados, escolhido: '' };
  const id = String(idDe(pedido));
  if (!advogados.some((a) => a.id === id)) throw new Erro(400, 'Advogado: escolha um da lista.');
  return { alvo: id, advogados, escolhido: id };
}
// A regra de quem vê os prazos é a de D.prazos.listar: os funis do perfil (o que não é do trabalhista, NULL incluído, é de
// Indicações; o comercial conta só os do trabalhista) e, com `proprios`, só os de quem pede. A contagem fica no banco porque
// a lista do domínio calcula a situação e os dias úteis de cada linha, e os cumpridos só se acumulam (com 20 mil, o painel
// levava 1,6 s). O mês é o de Brasília: cumprido_em é um instante ISO, comparado com o começo e o fim do mês em -03:00.
function cumpridosNoMes(ctx, alvo, hoje) {
  const funis = Object.keys(MODULO_DO_FUNIL).filter((f) => ctx.nivel(MODULO_DO_FUNIL[f]));
  if (!funis.length) return 0;
  const [ano, mes] = hoje.split('-').map(Number);
  const de = new Date(`${hoje.slice(0, 7)}-01T00:00:00-03:00`).toISOString();
  const ate = new Date(`${mes === 12 ? ano + 1 : ano}-${String(mes === 12 ? 1 : mes + 1).padStart(2, '0')}-01T00:00:00-03:00`).toISOString();
  const onde = ["status = 'cumprido'", 'cumprido_em >= ?', 'cumprido_em < ?'], valores = [de, ate];
  if (funis.length === 1) { onde.push("(CASE WHEN funil = 'Trabalhista' THEN 'Trabalhista' ELSE 'Indicações' END) = ?"); valores.push(funis[0]); }
  const quem = ctx.proprios('prazos') ? String(ctx.u.id) : alvo;
  if (quem) { onde.push('advogado_id = ?'); valores.push(quem); }
  return ctx.db.get(`SELECT COUNT(*) AS n FROM prazos WHERE ${onde.join(' AND ')}`, ...valores).n;
}

// ---------- casos lidos em lote ----------
// Leitura direta (e não D.casos a cada pergunta) para o contexto de nomes ser montado uma vez só para a tela inteira.
// A regra de quem vê é a de D.casos: sem o módulo do funil não vem nada; com `proprios`, só os casos em que quem pede é o
// advogado — a condição vai no filtro e é conferida de novo no que voltou.
function leitorDeCasos(ctx, alvo) {
  const eu = String(ctx.u.id), ADVOGADO = D.dx('ADVOGADO');
  return async (funil, filtro) => {
    const modulo = MODULO_DO_FUNIL[funil];
    if (!ctx.nivel(modulo)) return [];
    const proprios = ctx.proprios(modulo);
    if (proprios && ctx.u.perfil !== 'advogado') return [];
    const quem = proprios ? eu : alvo;
    const lidos = await ctx.bx.negocios(funil, quem ? { ...filtro, [ADVOGADO]: quem } : filtro);
    return quem ? lidos.filter((d) => String(d[ADVOGADO] ?? '') === quem) : lidos;
  };
}
function semRepetir(listas) {
  const porId = new Map();
  for (const d of listas.flat()) porId.set(Number(d.ID), d);
  return [...porId.values()];
}
const audienciasEm = (ler, de, ate) => {
  const AUDEM = D.dx('AUDEM'), filtro = { [`>=${AUDEM}`]: de, [`<${AUDEM}`]: R.somaDias(ate, 1) };
  return [ler('Indicações', filtro), ler('Trabalhista', filtro)];
};
// O caso entra na agenda no dia e na hora de Brasília da audiência.
function audienciaDe(k) {
  const em = k.defesaDados.audienciaEm;
  return em ? { dia: diaBR(em), hora: horaBR(em), em, casoId: k.id, funil: k.funil, cliente: k.cliente, numero: k.numero, tribunal: k.tribunal } : null;
}
function agendaDe(ctx, usuario, de, ate) {
  return ctx.db.all('SELECT id, data, hora, titulo, detalhe, tipo, caso_id FROM agenda WHERE usuario_id = ? AND data >= ? AND data <= ? ORDER BY data, hora IS NULL, hora, id', usuario, de, ate);
}

// ---------- retornos das parceiras ----------
const marcaDoRetorno = (d) => `(diligência nº ${d.id}, retorno ${d.recusas + 1})`;
// A ciência do advogado é um evento no histórico do caso, um por rodada: depois de uma recusa a parceira devolve de novo.
function cienciasDe(ctx, diligencias) {
  const casos = [...new Set(diligencias.map((d) => d.casoId).filter(Boolean))], dadas = new Map();
  for (let i = 0; i < casos.length; i += 400) {
    const lote = casos.slice(i, i + 400);
    const linhas = ctx.db.all(`SELECT texto, quando FROM eventos WHERE caso_id IN (${lote.map(() => '?').join(', ')}) AND tipo = 'parceira' AND titulo = ? AND quem_id = ? ORDER BY id`, ...lote, TITULO_CIENCIA, String(ctx.u.id));
    for (const e of linhas) {
      const m = /\(diligência nº (\d+), retorno (\d+)\)$/.exec(e.texto || '');
      if (m) dadas.set(`${m[1]}/${m[2]}`, e.quando);
    }
  }
  return (d) => dadas.get(`${d.id}/${d.recusas + 1}`) || '';
}
// Só o advogado do caso dá ciência; coordenação e diretoria abrem o retorno sem dar ciência por ele (como nos prazos).
const cabeCiencia = (ctx, d) => d.coluna === 'validando' && d.advogadoId === String(ctx.u.id) && !!d.casoId
  && R.pode(ctx.u.perfil, 'prazos', 'editar') && R.pode(ctx.u.perfil, 'indicacoes', 'editar');
function retornoDe(ctx, d, ciencia) {
  const entregues = d.itens.filter((i) => i.arquivo);
  return {
    id: d.id, titulo: d.titulo, cliente: d.cliente, empresa: d.empresa, casoId: d.casoId, numeroCaso: d.numeroCaso, advogado: d.advogado,
    baixa: d.conclusao === 'Pedido de baixa', motivoBaixa: d.motivoBaixa, tentativas: d.tentativas.length,
    pedidos: d.itens.length, entregues: entregues.map((i) => i.nome), entregueEm: entregues.map((i) => i.em).filter(Boolean).sort().pop() || '',
    vence: d.vence, fatal: d.fatal, ciencia, daCiencia: cabeCiencia(ctx, d) && !ciencia,
  };
}
// A diligência aberta no modal: o pedido, o que a parceira entregou, a conversa e o que quem abriu pode fazer agora.
function aberta(ctx, r, ciencia) {
  const d = r.diligencia, edita = R.pode(ctx.u.perfil, 'prazos', 'editar') && R.pode(ctx.u.perfil, 'indicacoes', 'editar');
  return {
    id: d.id, titulo: d.titulo, etapa: d.etapa, coluna: d.coluna, empresa: d.empresa, casoId: d.casoId, numeroCaso: d.numeroCaso, cliente: d.cliente, advogado: d.advogado,
    pedido: d.pedido, itens: d.itens.map((i) => ({ n: i.n, nome: i.nome, arquivo: i.arquivo, tamanho: i.tamanho, em: i.em })),
    vence: d.vence, fatal: d.fatal, parceiraCienteEm: d.cienciaEm, parceiraCientePor: d.cienciaPor, maisPrazo: d.maisPrazo, recusas: d.recusas, orientacao: d.orientacao, decisao: d.decisao,
    baixa: d.conclusao === 'Pedido de baixa', conclusao: d.conclusao, motivoBaixa: d.motivoBaixa, tentativas: d.tentativas, informacoes: d.informacoes, riscoEm: d.riscoEm, riscoPor: d.riscoPor,
    conversa: r.conversa.map((m) => ({ de: m.de, quem: m.quem, texto: m.texto, quando: m.quando })),
    ciencia,
    pode: { decidir: edita && d.coluna === 'validando', prorrogar: edita && (d.coluna === 'novo' || d.coluna === 'andamento'), responder: edita && d.etapaTipo === 'A' },
  };
}

// O domínio devolve só a etapa ou o vencimento: quando a mensagem para a parceira falha depois da mudança já gravada no
// Bitrix24, a falta fica só no detalhe da auditoria da operação (semMensagem). A tela avisa a partir dele.
const AVISO_SEM_MENSAGEM = 'A mudança foi gravada, mas a mensagem não entrou na conversa da parceira no Portal: envie de novo por "Responder".';
const ultimaAuditoria = (ctx) => ctx.db.get('SELECT COALESCE(MAX(id), 0) AS n FROM auditoria').n;
function avisosDa(ctx, desde, acao, id) {
  const l = ctx.db.get('SELECT detalhe FROM auditoria WHERE id > ? AND acao = ? AND alvo = ? ORDER BY id LIMIT 1', desde, acao, `diligencia:${id}`);
  let d = null;
  try { d = l ? JSON.parse(l.detalhe || 'null') : null; } catch { d = null; }
  return d && d.semMensagem ? { avisos: [AVISO_SEM_MENSAGEM] } : {};
}

// ---------- ciência da pasta distribuída ----------
// "“Conferir pasta” dá ciência automática (registrada no histórico)" (página 11): um evento no histórico do caso, dado pelo
// advogado do caso enquanto a pasta espera a conferência, uma vez por distribuição (a redistribuição pede outra). Coordenação e
// diretoria abrem a pasta sem dar ciência por ele. O tipo 'prazo' não coincide com nenhum marco do negócio (D.historico.doCaso
// juntaria o evento a um marco do mesmo tipo dado no mesmo meio minuto).
const TITULO_PASTA = 'Ciência da pasta distribuída';
const naConferencia = (k) => k.etapa === CONFERENCIA[k.funil] && !(k.funil === 'Trabalhista' && k.aceiteEm);
const cabeCienciaDaPasta = (ctx, k) => naConferencia(k) && k.advogadoId === String(ctx.u.id) && R.pode(ctx.u.perfil, 'prazos', 'editar');
function cienciasDasPastas(ctx, casos) {
  const ids = [...new Set(casos.map((k) => k.id))], dadas = new Map();
  for (let i = 0; i < ids.length; i += 400) {
    const lote = ids.slice(i, i + 400);
    const linhas = ctx.db.all(`SELECT caso_id, MAX(quando) AS quando FROM eventos WHERE caso_id IN (${lote.map(() => '?').join(', ')}) AND titulo = ? AND quem_id = ? GROUP BY caso_id`, ...lote, TITULO_PASTA, String(ctx.u.id));
    for (const e of linhas) dadas.set(Number(e.caso_id), e.quando || '');
  }
  return (k) => { const q = dadas.get(k.id) || ''; return q && (!k.distribuidoEm || q >= k.distribuidoEm) ? q : ''; };
}
const brDia = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const textoDaCienciaDaPasta = (k) => `Pasta ${k.numero || `do caso ${k.id}`} aberta para a conferência dos documentos${k.distribuidoEm ? ` (distribuída em ${brDia(diaBR(k.distribuidoEm))} ${horaBR(k.distribuidoEm)})` : ''}.`;

// Com o filtro por advogado, a fila da IA é a do escolhido, pela regra do domínio (D.ia) para "dele": a conversa que ele
// assumiu ou a de um caso com prazo dele.
function conversasDo(ctx, alvo, conversas) {
  if (!alvo || ctx.proprios('prazos')) return conversas;
  const casos = new Set(ctx.db.all('SELECT DISTINCT caso_id FROM prazos WHERE advogado_id = ? AND caso_id IS NOT NULL', alvo).map((l) => Number(l.caso_id)));
  return conversas.filter((k) => String(k.assumida_por_id ?? '') === alvo || casos.has(Number(k.caso_id)));
}

// ---------- o painel (tudo o que #prazos mostra, numa chamada só) ----------
async function painel(ctx) {
  const hoje = ctx.hoje(), eu = String(ctx.u.id), q = ctx.q, perfil = ctx.u.perfil, nivel = ctx.nivel('prazos');
  const { alvo, advogados, escolhido } = alvoDe(ctx, q.get('advogado'));
  const filtros = {
    periodo: opcional(q.get('periodo'), PERIODOS, 'Período') || 'hoje',
    semana: vazio(q.get('semana')) ? 0 : inteiroDe(q.get('semana'), 'Semana', 0, MAX_SEMANA),
    advogado: escolhido, dia: diaDe(q.get('dia'), 'Dia', true),
  };
  const estaSemana = semanaDe(hoje, 0), janela = semanaDe(hoje, filtros.semana);
  const mesAte = R.somaDias(hoje, DIAS_DO_MES), horizonte = janela.ate > mesAte ? janela.ate : mesAte;
  if (filtros.dia && (filtros.dia < hoje || filtros.dia > horizonte)) throw new Erro(400, 'Dia: fora do período que a tela mostra.');

  const todosEmCurso = D.prazos.listar(ctx, { status: EM_CURSO, ...(alvo ? { advogadoId: alvo } : {}) });
  const emCurso = todosEmCurso.filter((p) => p.data_interna && p.data_interna <= horizonte);
  const noPeriodo = (p) => {
    if (filtros.dia) return p.data_interna === filtros.dia;
    if (filtros.periodo === 'hoje') return p.data_interna <= hoje;
    if (filtros.periodo === 'mes') return p.data_interna <= mesAte;
    return p.data_interna <= janela.ate && (!filtros.semana || p.data_interna >= janela.de);
  };
  // "Todos": também o que vence depois do mês (com o recesso, o fatal pode cair a mais de 30 dias).
  const listados = (filtros.periodo === 'todos' && !filtros.dia ? todosEmCurso : emCurso.filter(noPeriodo)).slice().sort(porPrioridade), linhas = listados.slice(0, MAX_LINHAS);
  const parados = emCurso.filter(andamento);
  const porDia = new Map();
  for (const p of emCurso) porDia.set(p.data_interna, (porDia.get(p.data_interna) || []).concat(p));

  // Bitrix24: sete leituras em paralelo, nenhuma por item, e um contexto de nomes só para todos os casos.
  const bx = ctx.bx, ler = leitorDeCasos(ctx, alvo), temIndicacoes = !!ctx.nivel('indicacoes');
  const doFunil = (funil) => [...new Set(linhas.filter((p) => !p.processo).concat(parados).filter((p) => (p.funil || 'Indicações') === funil).map((p) => Number(p.caso_id)).filter(Boolean))];
  const [etapaInd, etapaTrab] = await Promise.all([bx.etapa('Indicações', CONFERENCIA['Indicações']), bx.etapa('Trabalhista', CONFERENCIA['Trabalhista'])]);
  // As diligências têm a cadeia delas (diligências → casos → contexto): seguem por fora, esperadas junto com o contexto dos
  // casos, em vez de segurá-lo. Os usuários do contexto vêm junto com as listas.
  const diligenciasP = temIndicacoes ? D.diligencias.listar(ctx, { etapas: [...COM_A_PARCEIRA, VALIDANDO] }) : Promise.resolve([]);
  diligenciasP.catch(() => {});                   // a recusa é tratada no await de baixo; aqui só não fica solta
  const [confInd, confTrab, audInd, audTrab, dosPrazosInd, dosPrazosTrab] = await Promise.all([
    ler('Indicações', { STAGE_ID: etapaInd }), ler('Trabalhista', { STAGE_ID: etapaTrab }),
    ...audienciasEm(ler, janela.de, janela.ate),
    ler('Indicações', { ID: doFunil('Indicações') }), ler('Trabalhista', { ID: doFunil('Trabalhista') }),
    bx.usuarios(),
  ]);
  const brutos = semRepetir([confInd, confTrab, audInd, audTrab, dosPrazosInd, dosPrazosTrab]);
  const [c, diligencias] = await Promise.all([D.contexto(ctx, brutos), diligenciasP]);
  const casos = new Map(brutos.map((d) => [Number(d.ID), D.caso(c, d)]));
  const casoDe = (d) => casos.get(Number(d.ID));

  // Diligências: as que voltaram para validar e as que ainda estão com a parceira.
  const dele = alvo ? diligencias.filter((d) => d.advogadoId === alvo) : diligencias;
  const validando = dele.filter((d) => d.coluna === 'validando').sort((a, b) => cmp(a.fatal || a.vence || '9', b.fatal || b.vence || '9') || a.id - b.id);
  const comParceira = dele.filter((d) => d.coluna === 'novo' || d.coluna === 'andamento').sort((a, b) => cmp(a.vence || '9', b.vence || '9') || a.id - b.id);
  const cienciaDe = cienciasDe(ctx, validando);
  const retornos = validando.map((d) => retornoDe(ctx, d, cienciaDe(d)));
  const aguardaParceira = new Set(comParceira.map((d) => d.casoId));

  // Tabela de prazos.
  const paradoHa = (p) => { const k = casos.get(Number(p.caso_id)); return k && k.ultimaMovimentacao && k.ultimaMovimentacao <= hoje ? diasEntre(k.ultimaMovimentacao, hoje) : null; };
  const subDe = (p) => {
    const k = casos.get(Number(p.caso_id)), dias = andamento(p) ? paradoHa(p) : null;
    if (dias !== null) return `sem movimentação há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
    if (aguardaParceira.has(Number(p.caso_id))) return 'aguardando documentos da parceira';
    return p.processo || [k && k.numero, minuscula(teseCurta(p.tese || (k && k.tese) || ''))].filter(Boolean).join(' · ');
  };
  const podeEditar = R.pode(perfil, 'prazos', 'editar');
  const prazos = linhas.map((p) => ({
    id: p.id, tipo: p.tipo || 'Prazo', etiqueta: etiqueta(p), prioridade: p.prioridade || '', andamento: andamento(p), cliente: p.cliente || '', processo: p.processo || '', sub: subDe(p),
    dataInterna: p.data_interna, dataFatal: p.data_fatal || '', atrasado: p.data_interna < hoje, comSupervisor: p.status === 'com_supervisor', revisao: p.revisao || '',
    advogado: p.advogado_nome || '', casoId: Number(p.caso_id) || 0,
    // "Abrir" registra a ciência quando quem abre é o advogado do prazo e ela ainda não existe (o domínio confere de novo).
    daCiencia: podeEditar && !p.ciencia_em && String(p.advogado_id ?? '') === eu,
  }));

  // Novas pastas: Indicações em conferência e, no trabalhista, pasta com a advogada que ainda não começou a conferir.
  const aConferir = [...confInd, ...confTrab.filter((d) => !casoDe(d).aceiteEm)];
  const cienciaDaPasta = cienciasDasPastas(ctx, aConferir.map(casoDe));
  const pastas = aConferir.map((d) => {
    const k = casoDe(d), itens = D.checklist(c, d), conta = (s) => itens.filter((i) => i.situacao === s).length, ciencia = cienciaDaPasta(k);
    return {
      id: k.id, funil: k.funil, numero: k.numero, cliente: k.cliente || k.titulo, tese: k.trabalhista ? R.TESES.trabalhista.nome : teseCurta(k.tese), empresa: k.empresa, urgente: k.urgente,
      resumo: corte(k.resumo, 120), advogado: k.advogado, distribuidoEm: k.distribuidoEm,
      docs: { total: itens.length, enviados: conta('enviado'), naoAplica: conta('nao_aplica'), pendentes: conta('pendente') },
      ciencia, daCiencia: !ciencia && cabeCienciaDaPasta(ctx, k),
    };
  }).sort((a, b) => cmp(a.distribuidoEm || '9', b.distribuidoEm || '9') || a.id - b.id);

  // Agenda da semana escolhida: prazos pela data interna, audiências dos casos, vencimentos das parceiras e compromissos.
  const donoDaAgenda = nivel === 'total' && alvo ? alvo : eu;
  const compromissos = agendaDe(ctx, donoDaAgenda, janela.de, janela.ate);
  const audiencias = [...audInd, ...audTrab].map((d) => audienciaDe(casoDe(d))).filter((a) => a && a.dia >= janela.de && a.dia <= janela.ate);
  // A audiência que a pessoa também lançou à mão na agenda aparece uma vez só, com o título que ela escreveu.
  const lancadas = new Set(compromissos.filter((l) => l.tipo === 'audiencia' && l.caso_id).map((l) => `${l.caso_id}/${l.data}`));
  const itensDe = (dia) => {
    const doDia = (porDia.get(dia) || []).slice().sort(porPrioridade), marcados = compromissos.filter((l) => l.data === dia);
    // O que foi marcado num caso que a pessoa enxerga leva à pasta dele (a audiência lançada à mão substitui a do caso).
    const marcado = (l) => {
      const k = l.caso_id ? casos.get(Number(l.caso_id)) : null;
      return { tipo: l.tipo === 'audiencia' ? 'audiencia' : 'compromisso', agendaId: l.id, hora: l.hora || '', titulo: l.titulo || '', detalhe: l.detalhe || '', apaga: podeEditar && donoDaAgenda === eu, ...(k ? { casoId: k.id, funil: k.funil } : {}) };
    };
    return {
      itens: [
        ...audiencias.filter((a) => a.dia === dia && !lancadas.has(`${a.casoId}/${dia}`)).map((a) => ({ tipo: 'audiencia', hora: a.hora, titulo: 'Audiência', detalhe: [a.cliente, a.tribunal || a.numero].filter(Boolean).join(' · '), casoId: a.casoId, funil: a.funil })),
        ...marcados.filter((l) => l.tipo === 'audiencia').map(marcado),
      ].sort((a, b) => cmp(a.hora || '99', b.hora || '99')).concat(
        doDia.slice(0, PRAZOS_POR_DIA).map((p) => ({ tipo: 'prazo', id: p.id, titulo: nomeDoPrazo(p), detalhe: `prazo · ${etiqueta(p)}` })),
        comParceira.filter((d) => d.vence === dia).map((d) => ({ tipo: 'parceira', id: d.id, titulo: 'Prazo da parceira vence', detalhe: [d.empresa, d.titulo].filter(Boolean).join(' · ') })),
        marcados.filter((l) => l.tipo !== 'audiencia').map(marcado),
      ),
      maisPrazos: Math.max(0, doDia.length - PRAZOS_POR_DIA),
    };
  };
  const temItem = (dia) => porDia.has(dia) || compromissos.some((l) => l.data === dia) || audiencias.some((a) => a.dia === dia) || comParceira.some((d) => d.vence === dia);
  const dias = diasDa(janela, hoje, temItem);

  // Alertas do topo.
  const esperando = conversasDo(ctx, alvo, D.ia.listar(ctx, { estado: 'aguarda_humano' }))
    .map((k) => ({ id: k.id, cliente: k.cliente || 'Cliente sem nome', desde: k.aguarda_desde || k.atualizado_em || '' }))
    .sort((a, b) => cmp(a.desde, b.desde) || a.id - b.id);
  // Avisos da coordenação: os da equipe e os de quem pede (pela sessão), do mais novo ao mais antigo.
  const avisos = D.avisos.listar(ctx, { alvo: eu, max: 20 })
    .map((a) => ({ id: a.id, autor: a.autor_nome || '', paraMim: a.alvo === eu, texto: a.texto || '', quando: a.criado_em || '' }));
  const pecas = emCurso.filter((p) => p.revisao === 'validada' || p.revisao === 'ajuste')
    .map((p) => ({ id: p.id, prazo: nomeDoPrazo(p), tipo: p.tipo || 'Prazo', situacao: p.revisao, por: p.revisao_por || '', nota: corte(p.revisao_nota, 200), quando: p.revisao_em || '' }));
  const automaticos = parados.map((p) => ({ id: p.id, prazo: nomeDoPrazo(p), cliente: p.cliente || '', dias: paradoHa(p), semCiencia: !p.ciencia_em }));

  // Consultas ao supervisor: quem abre é o advogado; quem responde é quem tem o módulo em `total`. O filtro pelo advogado
  // escolhido vai no banco; com `proprios` o domínio já traz só as de quem pede (e o autorId de outra pessoa daria lista vazia).
  const consulta = nivel === 'proprios' || nivel === 'total';
  let consultas = null;
  if (consulta) {
    const todas = D.consultas.listar(ctx, alvo && nivel !== 'proprios' ? { autorId: alvo } : {});
    const abertas = todas.filter((k) => k.status !== 'validada'), fechadas = todas.filter((k) => k.status === 'validada').sort((a, b) => cmp(b.fechado_em || '', a.fechado_em || '')).slice(0, 3);
    consultas = {
      aguardando: abertas.filter((k) => k.status === 'aguardando').length, respondidas: abertas.filter((k) => k.status === 'respondida').length,
      itens: [...abertas, ...fechadas].slice(0, 30).map((k) => ({
        id: k.id, assunto: k.assunto || '', status: k.status, prazoId: Number(k.prazo_id) || 0, autor: k.autor_nome || '', minha: k.autor_id === eu, criadoEm: k.criado_em || '', fechadoEm: k.fechado_em || '',
        antes: Math.max(0, k.mensagens.length - 6),
        mensagens: k.mensagens.slice(-6).map((m) => ({ autor: m.autor_nome || '', meu: m.autor_id === eu, texto: m.texto || '', quando: m.quando || '' })),
      })),
      // Só o advogado abre consulta, e sempre num prazo em curso dele.
      prazos: nivel === 'proprios' ? todosEmCurso.slice(0, 200).map((p) => ({ id: p.id, rotulo: `${nomeDoPrazo(p)} · ${p.data_interna ? `${p.data_interna.slice(8)}/${p.data_interna.slice(5, 7)}` : 'sem data'}` })) : [],
    };
  }

  const conta = (f) => emCurso.filter(f).length;
  return {
    hoje, filtros, advogados,
    dono: alvo ? { id: alvo, nome: alvo === eu ? ctx.u.nome : (advogados.find((a) => a.id === alvo) || { nome: '' }).nome } : null,
    pode: { editar: podeEditar, todos: !ctx.proprios('prazos'), consultar: nivel === 'proprios', supervisor: nivel === 'total', diligencias: ctx.nivel('indicacoes'), ia: TELA_DA_IA.includes(perfil) },
    parametros: { diasAndamento: numero(ctx, 'dias_andamento'), paradoDias: numero(ctx, 'parado_dias') },
    semana: { de: janela.de, ate: janela.ate }, mesAte,
    indicadores: {
      hoje: conta((p) => p.data_interna === hoje), atraso: conta((p) => p.data_interna < hoje),
      semana: conta((p) => p.data_interna >= hoje && p.data_interna <= estaSemana.ate),
      cumpridosMes: cumpridosNoMes(ctx, alvo, hoje), clientes: esperando.length,
    },
    alertas: {
      clientes: { total: esperando.length, itens: esperando.slice(0, 5) },
      retornos: { total: retornos.length, documentos: validando.filter((d) => d.conclusao !== 'Pedido de baixa').reduce((n, d) => n + d.itens.filter((i) => i.arquivo).length, 0), baixas: retornos.filter((r) => r.baixa).length, empresas: [...new Set(retornos.map((r) => r.empresa).filter(Boolean))] },
      coordenacao: { pecas, automaticos, avisos, respondidas: consultas ? consultas.respondidas : 0 },
    },
    pastas,
    prazos, foraDaLista: listados.length - linhas.length,
    proximos: dias.map((dia) => ({ dia, total: (porDia.get(dia) || []).length })),
    retornos,
    comParceira: comParceira.map((d) => ({ id: d.id, titulo: d.titulo, cliente: d.cliente, empresa: d.empresa, vence: d.vence, fatal: d.fatal, etapa: d.etapa, maisPrazo: !!d.maisPrazo })),
    agenda: { dono: donoDaAgenda === eu ? '' : (advogados.find((a) => a.id === donoDaAgenda) || { nome: '' }).nome, dias: dias.map((dia) => ({ dia, ...itensDe(dia) })) },
    consultas,
  };
}

// ---------- calendário (.ics) ----------
const textoIcs = (t) => String(t ?? '').replace(CONTROLE, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n?|\n/g, '\\n');
const diaIcs = (d) => d.replace(/-/g, '');
const instanteIcs = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
// RFC 5545: linha de até 75 octetos; a continuação começa com um espaço (que conta nos 75).
function dobrar(linha) {
  const partes = [];
  let atual = '';
  for (const letra of linha) {
    if (Buffer.byteLength(atual + letra) > (partes.length ? 74 : 75)) { partes.push(atual); atual = letra; } else atual += letra;
  }
  partes.push(atual);
  return partes.join('\r\n ');
}
// e = { uid, dia } (dia inteiro) ou { uid, inicio (ms), minutos }, com titulo, detalhe e categoria. O UID não muda de um
// arquivo para o outro: quem importa de novo atualiza o compromisso em vez de duplicar.
function eventoIcs(e, carimbo) {
  const l = ['BEGIN:VEVENT', `UID:${e.uid}@crm.dexsata`, `DTSTAMP:${carimbo}`];
  if (e.inicio === undefined) l.push(`DTSTART;VALUE=DATE:${diaIcs(e.dia)}`, `DTEND;VALUE=DATE:${diaIcs(R.somaDias(e.dia, 1))}`);
  else l.push(`DTSTART:${instanteIcs(e.inicio)}`, `DTEND:${instanteIcs(e.inicio + (e.minutos || 60) * 60000)}`);
  l.push(`SUMMARY:${textoIcs(e.titulo)}`);
  if (e.detalhe) l.push(`DESCRIPTION:${textoIcs(e.detalhe)}`);
  l.push(`CATEGORIES:${textoIcs(e.categoria)}`, 'END:VEVENT');
  return l;
}
async function calendario(ctx) {
  const hoje = ctx.hoje(), eu = String(ctx.u.id), br = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const { alvo } = alvoDe(ctx, ctx.q.get('advogado'));
  const ate = R.somaDias(hoje, SEMANAS_DO_ICS * 7 - 1), ler = leitorDeCasos(ctx, alvo);
  const prazos = D.prazos.listar(ctx, { status: EM_CURSO, de: hoje, ate, ...(alvo ? { advogadoId: alvo } : {}) });
  // Como no painel: as diligências (com a cadeia delas) por fora, esperadas junto com o contexto das audiências.
  const diligenciasP = ctx.nivel('indicacoes') ? D.diligencias.listar(ctx, { etapas: COM_A_PARCEIRA }) : Promise.resolve([]);
  diligenciasP.catch(() => {});                   // a recusa é tratada no await de baixo; aqui só não fica solta
  const [audInd, audTrab] = await Promise.all([...audienciasEm(ler, hoje, ate), ctx.bx.usuarios()]);
  const brutos = semRepetir([audInd, audTrab]);
  const [c, diligencias] = await Promise.all([D.contexto(ctx, brutos), diligenciasP]);
  const audiencias = brutos.map((d) => audienciaDe(D.caso(c, d))).filter((a) => a && a.dia >= hoje && a.dia <= ate);
  const marcados = agendaDe(ctx, ctx.nivel('prazos') === 'total' && alvo ? alvo : eu, hoje, ate);
  const lancadas = new Set(marcados.filter((l) => l.tipo === 'audiencia' && l.caso_id).map((l) => `${l.caso_id}/${l.data}`));

  const eventos = [
    ...prazos.map((p) => ({
      uid: `prazo-${p.id}`, dia: p.data_interna, categoria: 'Prazos', titulo: `Prazo: ${nomeDoPrazo(p)} (${etiqueta(p)})`,
      detalhe: [p.data_fatal ? `Prazo fatal: ${br(p.data_fatal)}` : '', p.processo ? `Processo ${p.processo}` : '', p.parceira ? `Parceira: ${p.parceira}` : '', alvo ? '' : p.advogado_nome || ''].filter(Boolean).join('\n'),
    })),
    ...audiencias.filter((a) => !lancadas.has(`${a.casoId}/${a.dia}`)).map((a) => ({
      uid: `audiencia-${a.casoId}-${diaIcs(a.dia)}`, inicio: Date.parse(a.em), minutos: 60, categoria: 'Audiências', titulo: `Audiência: ${a.cliente || a.numero}`, detalhe: [a.numero, a.tribunal].filter(Boolean).join('\n'),
    })),
    ...(alvo ? diligencias.filter((d) => d.advogadoId === alvo) : diligencias).filter((d) => d.vence >= hoje && d.vence <= ate).map((d) => ({
      uid: `diligencia-${d.id}`, dia: d.vence, categoria: 'Parceiras', titulo: `Prazo da parceira vence: ${d.titulo}`, detalhe: [d.empresa, d.fatal ? `Prazo fatal: ${br(d.fatal)}` : ''].filter(Boolean).join('\n'),
    })),
    ...marcados.map((l) => ({
      uid: `agenda-${l.id}`, categoria: l.tipo === 'audiencia' ? 'Audiências' : 'Compromissos', titulo: l.titulo || 'Compromisso', detalhe: l.detalhe || '',
      ...(l.hora ? { inicio: Date.parse(`${l.data}T${l.hora}:00-03:00`), minutos: 60 } : { dia: l.data }),
    })),
  ];
  const carimbo = instanteIcs(Date.parse(ctx.agora()));
  const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DEXSATA//CRM//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:CRM DEXSATA · prazos e agenda', 'X-WR-TIMEZONE:America/Sao_Paulo']
    .concat(eventos.flatMap((e) => eventoIcs(e, carimbo)), ['END:VCALENDAR']);
  return { arquivo: { nome: `agenda-dexsata-${hoje}.ics`, tipo: 'text/calendar; charset=utf-8', bytes: Buffer.from(`${linhas.map(dobrar).join('\r\n')}\r\n`, 'utf8') } };
}

// ---------- casos para as ferramentas ----------
// O caso em que a pessoa anota, delega ou cria diligência: pelo módulo de prazos (com `proprios`, só os dela) e também pelo
// módulo do funil — quem só lê prazos não alcança por aqui a pasta de um funil que o perfil não vê.
async function casoDoUsuario(ctx, id) {
  const r = await D.casoPorId(ctx, id, { modulo: 'prazos' });
  if (!ctx.nivel(MODULO_DO_FUNIL[r.caso.funil])) throw new Erro(404, SUMIU);
  return r;
}

module.exports = (app) => {
  // As leituras de cada rodada saem num batch só (D.juntos).
  app.get('/api/prazos/painel', { modulo: 'prazos' }, (ctx) => D.juntos(ctx, () => painel(ctx)));

  // Tarefa concluída no Bitrix24 → prazo cumprido no CRM (dominio/tarefas.js).
  app.rotina('prazos.tarefas', { cadaMin: 5 }, (ctx) => D.tarefas.prazosConcluidos(ctx));

  // Selo do menu: prazos em curso com data interna até hoje (os dele; de todos, para quem vê todos).
  // Selo do menu: prazos em curso até hoje. Para o advogado, mais as diligências que a parceira devolveu (etapa "Com o advogado ·
  // validando") nos casos em que ele é o ADVOGADO: o retorno espera a validação dele. Os outros perfis seguem só com os prazos.
  app.selo('prazos', { modulo: 'prazos' }, async (ctx) => {
    const prazos = D.prazos.listar(ctx, { status: EM_CURSO, ate: ctx.hoje() }).length;
    const eu = String(ctx.u.id);
    if (!ctx.nivel('indicacoes') || !ctx.db.get(`SELECT 1 AS ok FROM colaboradores WHERE bitrix_id = ? AND ${D.EH_ADVOGADO} AND ativo = 1`, eu)) return prazos;
    const retornos = await D.guardado(ctx, `selo:prazos-retornos:${eu}`, 60000,
      async () => (await D.diligencias.listar(ctx, { etapas: [VALIDANDO] })).filter((d) => String(d.advogadoId) === eu).length);
    return prazos + retornos;
  });

  // "Abrir" um prazo: o domínio só grava quando quem abre é o advogado responsável e a ciência ainda não existe.
  app.post('/api/prazos/ciencia', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = await D.prazos.ciencia(ctx, idDe(ctx.corpo.id));
    return { ok: true, cienciaEm: p.ciencia_em || '' };
  });

  // "Conferir pasta": a ciência da pasta distribuída. O domínio só grava o evento; quem alcança o caso é conferido antes
  // (casoDoUsuario), e a ciência só sai do advogado do caso, com a pasta na conferência, uma vez por distribuição.
  app.post('/api/prazos/pasta-ciencia', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const { caso: k } = await casoDoUsuario(ctx, idDe(ctx.corpo.id));
    let ciencia = cienciasDasPastas(ctx, [k])(k);
    if (!ciencia && cabeCienciaDaPasta(ctx, k)) {
      await D.historico.registrar(ctx, { casoId: k.id, funil: k.funil, tipo: 'prazo', titulo: TITULO_PASTA, texto: textoDaCienciaDaPasta(k) });
      ctx.auditar('prazos.pasta-ciencia', `caso:${k.id}`, { distribuidoEm: k.distribuidoEm || null });
      ciencia = cienciasDasPastas(ctx, [k])(k);
    }
    return { ok: true, ciencia };
  });

  // ----- diligências da parceira -----
  app.get('/api/prazos/diligencia', { modulo: 'prazos' }, async (ctx) => {
    const r = await D.diligencias.obter(ctx, idDe(ctx.q.get('id')));
    return aberta(ctx, r, cienciasDe(ctx, [r.diligencia])(r.diligencia));
  });
  // "Abrir e dar ciência": a ciência fica no histórico do caso, uma vez por retorno.
  app.post('/api/prazos/diligencia-ciencia', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const r = await D.diligencias.obter(ctx, idDe(ctx.corpo.id)), d = r.diligencia;
    let ciencia = cienciasDe(ctx, [d])(d);
    if (!ciencia && cabeCiencia(ctx, d)) {
      await D.historico.registrar(ctx, { casoId: d.casoId, funil: 'Indicações', tipo: 'parceira', titulo: TITULO_CIENCIA, texto: `${corte(d.titulo, 300)} ${marcaDoRetorno(d)}` });
      ctx.auditar('prazos.diligencia-ciencia', `diligencia:${d.id}`, { casoId: d.casoId, retorno: d.recusas + 1 });
      ciencia = cienciasDe(ctx, [d])(d);
    }
    return { ok: true, ...aberta(ctx, r, ciencia) };
  });
  app.get('/api/prazos/diligencia-arquivo', { modulo: 'prazos' }, async (ctx) => {
    const a = await D.diligencias.arquivo(ctx, idDe(ctx.q.get('id')), inteiroDe(ctx.q.get('n'), 'Item', 1, 20));
    return { arquivo: { nome: a.nome, bytes: a.bytes } };
  });
  app.post('/api/prazos/diligencia-criar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const e = ctx.corpo;
    const id = await D.diligencias.criar(ctx, { casoId: idDe(e.casoId), titulo: e.titulo, pedido: e.pedido, itens: e.itens, vence: diaDe(e.vence, 'Vencimento'), prazoFatal: diaDe(e.prazoFatal, 'Prazo fatal', true) });
    return { ok: true, id };
  });
  app.post('/api/prazos/diligencia-decidir', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id), desde = ultimaAuditoria(ctx);
    const etapa = await D.diligencias.decidir(ctx, id, { decisao: umDe(ctx.corpo.decisao, ['validar', 'recusar'], 'Decisão'), orientacao: ctx.corpo.orientacao });
    return { ok: true, etapa, ...avisosDa(ctx, desde, 'diligencias.decidir', id) };
  });
  app.post('/api/prazos/diligencia-prorrogar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id), desde = ultimaAuditoria(ctx);
    const vence = await D.diligencias.prorrogar(ctx, id, { vence: diaDe(ctx.corpo.vence, 'Novo vencimento'), resposta: ctx.corpo.resposta });
    return { ok: true, vence, ...avisosDa(ctx, desde, 'diligencias.prorrogar', id) };
  });
  app.post('/api/prazos/diligencia-comentar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    await D.diligencias.comentar(ctx, idDe(ctx.corpo.id), ctx.corpo.texto);
    return { ok: true };
  });

  // ----- agenda do próprio usuário -----
  app.post('/api/prazos/compromisso', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const e = ctx.corpo, hoje = ctx.hoje();
    const titulo = textoDe(e.titulo, 'Título', { min: 2, max: 120, linha: true }), detalhe = textoDe(e.detalhe, 'Detalhe', { max: 300, linha: true });
    const data = diaDe(e.data, 'Data'), hora = horaDe(e.hora, 'Hora'), tipo = opcional(e.tipo, TIPOS_AGENDA, 'Tipo') || 'compromisso';
    if (data < hoje) throw new Erro(400, 'Data: já passou.');
    if (data > R.somaDias(hoje, 730)) throw new Erro(400, 'Data: no máximo dois anos à frente.');
    const id = ctx.db.tx(() => {
      const novo = ctx.db.ins('agenda', { usuario_id: String(ctx.u.id), data, hora: hora || null, titulo, detalhe, tipo, criado_em: ctx.agora() });
      ctx.auditar('prazos.compromisso', `agenda:${novo}`, { data, hora, tipo });
      return novo;
    });
    return { ok: true, id };
  });
  app.post('/api/prazos/compromisso-apagar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id), eu = String(ctx.u.id);
    ctx.db.tx(() => {
      const l = ctx.db.get('SELECT id, data, titulo FROM agenda WHERE id = ? AND usuario_id = ?', id, eu);
      if (!l) throw new Erro(404, SUMIU);
      ctx.db.run('DELETE FROM agenda WHERE id = ? AND usuario_id = ?', id, eu);
      ctx.auditar('prazos.compromisso-apagar', `agenda:${id}`, { data: l.data, titulo: l.titulo });
    });
    return { ok: true };
  });

  // ----- consultas ao supervisor -----
  app.post('/api/prazos/consulta-abrir', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const p = D.prazos.obter(ctx, idDe(ctx.corpo.prazoId));
    if (!EM_CURSO.includes(p.status)) throw new Erro(409, 'Este prazo já foi cumprido ou cancelado: a consulta é sobre um prazo em curso.');
    return { ok: true, id: D.consultas.abrir(ctx, { prazoId: p.id, assunto: corte(nomeDoPrazo(p), 160), texto: ctx.corpo.texto }) };
  });
  app.post('/api/prazos/consulta-responder', { modulo: 'prazos', acao: 'editar' }, async (ctx) => ({ ok: true, status: D.consultas.responder(ctx, idDe(ctx.corpo.id), ctx.corpo.texto) }));

  // ----- ferramentas do advogado -----
  // Calculadora: só lê. O dia do começo não conta; prazo em dias corridos que termina em dia não útil vai para o próximo útil.
  // Em dias úteis, o recesso (20/12 a 20/01) não conta, a menos que a pessoa diga que o prazo corre nele; em dias corridos conta sempre.
  app.get('/api/prazos/calcular', { modulo: 'prazos' }, async (ctx) => {
    const inicio = diaDe(ctx.q.get('inicio'), 'Início'), dias = inteiroDe(ctx.q.get('dias'), 'Dias', 1, 3650), tipo = umDe(ctx.q.get('tipo'), ['uteis', 'corridos'], 'Contagem');
    const suspende = tipo === 'uteis' && umDe(ctx.q.get('recesso') || 'suspende', ['suspende', 'corre'], 'Recesso') === 'suspende';
    const fim = tipo === 'uteis' ? (suspende ? R.somaProcessuais : R.somaUteis)(inicio, dias) : R.somaDias(inicio, dias), vence = R.diaUtil(fim) ? fim : R.somaUteis(fim, 1);
    const feriados = [];
    let recesso = '';
    for (let d = R.somaDias(inicio, 1); d <= vence; d = R.somaDias(d, 1)) {
      if (R.recesso(d)) { recesso = suspende ? 'descontado' : 'contado'; if (suspende) continue; }
      const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (semana !== 0 && semana !== 6 && !R.diaUtil(d)) feriados.push(d);
    }
    return { inicio, dias, tipo, fim, vence, prorrogado: vence !== fim, feriados, recesso, uteis: (suspende ? R.processuaisEntre : R.uteisEntre)(inicio, vence), corridos: diasEntre(inicio, vence) };
  });

  // Casos ativos de quem pede (para criar diligência, anotar, delegar e falar com o cliente) e os colaboradores ativos.
  app.get('/api/prazos/casos', { modulo: 'prazos' }, (ctx) => D.juntos(ctx, async () => {
    const { alvo } = alvoDe(ctx, ctx.q.get('advogado')), bx = ctx.bx, eu = String(ctx.u.id);
    const funis = Object.keys(MODULO_DO_FUNIL).filter((f) => ctx.nivel(MODULO_DO_FUNIL[f]));
    const dic = await bx.dic();
    const [listas, usuarios] = await Promise.all([
      Promise.all(funis.map((funil) => D.casos(ctx, {
        funil, modulo: MODULO_DO_FUNIL[funil], max: MAX_CASOS,
        filtro: { STAGE_ID: dic.etapas[funil].filter((e) => e.tipo === 'A').map((e) => e.id), ...(alvo ? { [D.dx('ADVOGADO')]: alvo } : {}) },
      }))),
      bx.usuarios(),
    ]);
    return {
      casos: listas.flat().map((k) => ({
        id: k.id, funil: k.funil, numero: k.numero, cliente: k.cliente || k.titulo, tese: k.trabalhista ? R.TESES.trabalhista.nome : teseCurta(k.tese), etapa: k.etapa, empresa: k.empresa,
        comParceira: k.funil === 'Indicações' && !!k.empresaId, advogado: k.advogado, telefone: k.telefone, whats: whats(k.telefone),
      })).sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR') || a.id - b.id),
      // Lista cheia conta como cortada (seção 11 do contrato): a tela avisa que só os MAX_CASOS mais recentes de cada funil entram.
      cortado: listas.some((l) => l.length >= MAX_CASOS), corte: MAX_CASOS,
      colaboradores: usuarios.filter((u) => u.ativo && u.id !== eu).map((u) => ({ id: u.id, nome: u.nome, cargo: u.cargo || '' })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    };
  }));

  // "Delegar ao assistente": tarefa do Bitrix24 para um colaborador ativo, com prazo.
  app.post('/api/prazos/delegar', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const e = ctx.corpo, hoje = ctx.hoje();
    const responsavelId = String(idDe(e.responsavelId)), prazo = diaDe(e.prazo, 'Prazo'), casoId = vazio(e.casoId) ? 0 : idDe(e.casoId);
    const titulo = textoDe(e.titulo, 'Tarefa', { min: 5, max: 160, linha: true }), descricao = textoDe(e.descricao, 'Orientações', { max: 2000 });
    if (prazo < hoje) throw new Erro(400, 'Prazo: a data já passou.');
    if (prazo > R.somaDias(hoje, 730)) throw new Erro(400, 'Prazo: no máximo dois anos à frente.');
    const quem = (await ctx.bx.usuarios()).find((u) => u.id === responsavelId && u.ativo);
    if (!quem) throw new Erro(400, 'Responsável: escolha um colaborador ativo.');
    const caso = casoId ? (await casoDoUsuario(ctx, casoId)).caso : null;
    const tarefa = await ctx.bx.criarTarefa({
      titulo, responsavelId, prazo, ...(caso ? { negocioId: caso.id } : {}),
      descricao: [descricao, caso ? `Caso ${caso.numero}${caso.cliente ? ` · ${caso.cliente}` : ''}` : '', `Tarefa delegada por ${ctx.u.nome} pelo CRM DEXSATA.`].filter(Boolean).join('\n\n'),
    });
    ctx.auditar('prazos.delegar', `tarefa:${tarefa}`, { responsavelId, prazo, casoId: caso ? caso.id : null });
    // A tarefa já existe: se o histórico falhar, a delegação vale e a falta volta como aviso.
    const avisos = [];
    if (caso) {
      try {
        await D.historico.registrar(ctx, { casoId: caso.id, funil: caso.funil, tipo: 'sistema', titulo: `Tarefa delegada a ${quem.nome}`, texto: `${titulo} · prazo ${prazo.slice(8)}/${prazo.slice(5, 7)}/${prazo.slice(0, 4)}` });
      } catch (erro) {
        avisos.push('A tarefa foi criada, mas o registro no histórico do caso não foi gravado.');
        console.error(`${new Date().toISOString()} prazos: histórico da tarefa ${tarefa} não foi gravado — ${String((erro && erro.message) || erro).replace(/\s+/g, ' ').slice(0, 200)}`);
      }
    }
    return { ok: true, tarefa, responsavel: quem.nome, avisos };
  });

  // "Anotações do caso": notas internas no histórico (a cópia na linha do tempo do negócio nunca leva marca do Portal).
  app.get('/api/prazos/anotacoes', { modulo: 'prazos' }, async (ctx) => {
    const { caso } = await casoDoUsuario(ctx, idDe(ctx.q.get('caso')));
    const notas = ctx.db.all("SELECT id, quando, quem_nome, titulo, texto FROM eventos WHERE caso_id = ? AND tipo = 'anotacao' ORDER BY id DESC LIMIT 50", caso.id);
    return { caso: { id: caso.id, numero: caso.numero, cliente: caso.cliente }, notas: notas.map((n) => ({ id: n.id, quando: n.quando, quem: n.quem_nome || '', titulo: n.titulo || '', texto: n.texto || '' })) };
  });
  app.post('/api/prazos/anotacao', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const casoId = idDe(ctx.corpo.casoId);
    const texto = textoDe(ctx.corpo.texto, 'Anotação', { min: 5, max: 4000 }), titulo = textoDe(ctx.corpo.titulo, 'Título', { max: 200, linha: true }) || 'Anotação do caso';
    const { caso } = await casoDoUsuario(ctx, casoId);
    const evento = await D.historico.registrar(ctx, { casoId: caso.id, funil: caso.funil, tipo: 'anotacao', titulo, texto });
    ctx.auditar('prazos.anotacao', `caso:${caso.id}`, { evento });
    return { ok: true, id: evento };
  });

  // "Baixar agenda (.ics)": prazos, audiências, vencimentos das parceiras e compromissos das próximas quatro semanas.
  app.get('/api/prazos/agenda-ics', { modulo: 'prazos' }, (ctx) => D.juntos(ctx, () => calendario(ctx)));
};
