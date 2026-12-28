'use strict';
// CRM DEXSATA — módulo "publicacoes": #publicacoes (Publicações e distribuição, página 14 do layout — coordenador técnico).
// Contrato: crm/ARQUITETURA.md. A captura automática dos diários não está conectada: as publicações entram à mão
// ("+ Registrar publicação") e a sugestão de prazo é feita POR REGRA, a partir das palavras do texto — não há IA aqui.
// O que a regra sugere é sempre explicado na tela e pode ser ajustado antes de distribuir.
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro, dx } = D;

const QUEM = Object.freeze({ perfis: ['diretor', 'coord_tecnico'] });
const PUB = 'Publicações', IND = 'Indicações', TRAB = 'Trabalhista', CASOS = [IND, TRAB];
const PENDENTE = 'Pendente', DISTRIBUIDA = 'Distribuída · prazo criado', CIENTE = 'Ciente · sem prazo';
const PRECIFICAR = 'Aguardando precificação', ORCADO = 'Orçamento para aprovar', DISTRIBUIR = 'Aguardando distribuição', CONFERENCIA = 'Com o advogado · conferência';
const ATIVAS = { [IND]: ['Protocolada · processo ativo', 'Em defesa · processo ativo'], [TRAB]: ['Protocolada · processo ativo'] };
const ANDAMENTO = 'Dar andamento';
const TIPOS = Object.freeze(Object.keys(R.TIPOS_PRAZO));
const PRIORIDADES = ['P1', 'P2', 'P3'], PERIODOS = ['dia', 'semana', 'mes'];
const EM_CURSO = ['aberto', 'com_supervisor'];
const HORA_DA_AUTOMACAO = 7;                    // página 24: no dia útil seguinte, a partir das 7h de Brasília
const MAX_CAIXA = 100, MAX_LISTA = 60, MAX_TRATADAS = 30;
const SELO_MS = 60000;                          // quanto a contagem do selo fica guardada (D.guardado)
const LOTE_ACEITAR = 10, RODADA_MS = 15000;     // aceitar todas: publicações e tempo por POST (a tela chama de novo)
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ---------- entrada do navegador ----------
const inteiro = (v) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0; };
const vazio = (v) => v === undefined || v === null || v === '';
function idDe(v, rotulo = 'Identificador') {
  const n = inteiro(v);
  if (!n) throw new Erro(400, `${rotulo}: inválido.`);
  return n;
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: escolha uma das opções.`);
  return v;
}
function dataDe(v, rotulo) {
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v || v < '2000-01-01' || v > '2099-12-31') throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
// Número único do processo: confere os dígitos e devolve na máscara do CNJ, que é como o caso guarda depois do protocolo.
const mascaraCnj = (d) => `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d[13]}.${d.slice(14, 16)}.${d.slice(16)}`;
function processoDe(v) {
  if (typeof v !== 'string' || !D.cnjValido(v)) throw new Erro(400, 'Nº do processo: confira os 20 dígitos do número único (NNNNNNN-DD.AAAA.J.TR.OOOO).');
  return mascaraCnj(R.soDigitos(v));
}

// ---------- datas ----------
const ms = (v) => { const t = typeof v === 'string' && v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; };
const diaBR = (iso) => (ms(iso) ? R.hojeBR(new Date(ms(iso))) : '');
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const horaBR = (iso) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)));
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
function uteisAntes(dia, n) {
  let d = dia, r = n;
  while (r > 0) { d = R.somaDias(d, -1); if (R.diaUtil(d)) r--; }
  return d;
}
function faixa(periodo, hoje) {
  if (periodo === 'semana') { const de = R.somaDias(hoje, -((new Date(`${hoje}T12:00:00Z`).getUTCDay() + 6) % 7)); return { de, ate: R.somaDias(de, 6) }; }
  if (periodo === 'mes') { const fim = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).getUTCDate(); return { de: `${hoje.slice(0, 8)}01`, ate: `${hoje.slice(0, 8)}${String(fim).padStart(2, '0')}` }; }
  return { de: hoje, ate: hoje };
}
// Parâmetro inteiro do escritório; sem valor definido a tela mostra o colchete do layout ([N], [DIAS]).
function numero(ctx, chave) {
  const n = D.param(ctx, chave);
  return Number.isInteger(n) && n > 0 ? n : null;
}
// Processo parado: a última movimentação foi há parado_dias ou mais. É a mesma regra no cartão, no botão e na automação.
const parado = (caso, hoje, paradoDias) => !!paradoDias && !!caso.ultimaMovimentacao && diasEntre(caso.ultimaMovimentacao, hoje) >= paradoDias;
// Data limite interna do prazo "Dar andamento": de hoje em diante, em até um ano.
const noLimite = (data, hoje) => data >= hoje && data <= R.somaDias(hoje, 365);

// ---------- sugestão por regra ----------
// Dias úteis quando o texto não diz o prazo, e a prioridade de cada tipo. A folga da data interna segue a complexidade.
const PADRAO = {
  'Apelação': [15, 'P1'], 'Recurso especial': [15, 'P1'], 'Recurso extraordinário': [15, 'P1'], 'Contestação': [15, 'P1'],
  'Petição inicial': [15, 'P2'], 'Réplica': [15, 'P2'], 'Contrarrazões': [15, 'P2'], 'Emenda à inicial': [15, 'P2'], 'Provas': [5, 'P2'],
  'Embargos de declaração': [5, 'P2'], 'Audiência': [null, 'P2'], 'Manifestação': [5, 'P3'], 'Dar andamento': [5, 'P3'], 'Outro': [5, 'P3'],
};
const FOLGA = { N1: 3, N2: 2, N3: 1 };
// O texto é comparado sem acento e em minúsculas. Vale a primeira regra que casar; `so` restringe a regra a um tipo de caso.
const TEM_ORDEM = /intim|emende|manifeste|apresente|regularize|especifi|comprove|recolha|cumpra|julgo|sentenca|designo|prazo (?:comum |sucessivo |legal |improrrogavel )?de \d/;
// "Cite-se" só manda o escritório fazer algo quando o cliente é o réu (defesa); nos demais casos quem é citado é a outra parte.
// A palavra inteira: "cit" solto casaria com "explicitar", "solicitação" e "licitação".
const CITACAO = /\bcit(?:e-se|em-se|acao|ad[oa])\b/;
const CONTESTAR = /contest|\bcit(?:e-se|em-se|acao|ad[oa])\b/;
const sentenca = (t) => (/improcedente/.test(t) ? 'Sentença de improcedência' : /procedente/.test(t) ? 'Sentença de procedência' : 'Sentença');
const REGRAS = [
  { tipo: 'Embargos de declaração', se: /embargos de declaracao/, pista: 'embargos de declaração', titulo: 'Embargos de declaração' },
  { tipo: 'Réplica', se: /replica|manifest\w* sobre a contestacao/, pista: 'réplica', titulo: 'Intimação para réplica' },
  { tipo: 'Contrarrazões', se: /contrarrazoes|contra-razoes/, pista: 'contrarrazões', titulo: 'Intimação para contrarrazões' },
  { tipo: 'Emenda à inicial', se: /emend/, pista: 'emenda', titulo: 'Despacho: emenda à inicial' },
  { tipo: 'Provas', se: /provas/, pista: 'provas', titulo: 'Despacho: especificação de provas' },
  { tipo: 'Audiência', se: /audiencia/, pista: 'audiência', titulo: 'Designação de audiência' },
  { tipo: 'Apelação', se: /julgo|sentenca/, pista: 'julgo / sentença', titulo: sentenca },
  { tipo: 'Contestação', se: CONTESTAR, so: (caso) => !!caso && caso.defesa, pista: 'contestação, em caso de defesa', titulo: 'Citação para contestar' },
  { tipo: 'Réplica', se: /contestacao/, pista: 'contestação', titulo: 'Intimação sobre a contestação' },
  { tipo: 'Manifestação', se: /./, pista: '', titulo: 'Intimação para manifestação' },
];
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');
const PRAZO_EM_DIAS = /prazo (?:comum |sucessivo |legal |improrrogavel )?de (\d{1,3})(?: \([a-z ]+\))? dias\b/, EM_DIAS = /\bem (\d{1,3})(?: \([a-z ]+\))? dias\b/;
const cabem = (n) => n >= 1 && n <= 180;
function diasNoTexto(t) {
  const m = PRAZO_EM_DIAS.exec(t) || EM_DIAS.exec(t), n = m ? Number(m[1]) : 0;
  return cabem(n) ? n : 0;
}
// O prazo que o texto traz e a regra não sabe contar: em horas ("48 horas", "24h"), com "dia" no singular ou com o número por
// extenso ("prazo de quinze dias"). O que diasNoTexto lê sai antes: "15 (quinze) dias" não conta como prazo por ler.
const EXTENSO = '(?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cento)';
const QUANTO = `(?:\\d{1,3}|${EXTENSO}(?: e ${EXTENSO})*) ?(?:\\([^)]{1,30}\\) ?)?(?:horas?|hs?|dias?)\\b`;
const PRAZO_POR_LER = new RegExp(`\\bprazo\\b[^.;]{0,40}?\\b${QUANTO}|\\b(?:em|dentro de) (?:ate )?${QUANTO}`);
function prazoPorLer(t) {
  const lido = (s, n) => (cabem(Number(n)) ? ' ' : s);
  return PRAZO_POR_LER.test(t.replace(new RegExp(PRAZO_EM_DIAS, 'g'), lido).replace(new RegExp(EM_DIAS, 'g'), lido));
}
function dataNoTexto(t) {
  const m = /\b(\d{2})\/(\d{2})\/(\d{4})\b/.exec(t), dia = m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  return dia && D.dia(dia) === dia ? dia : '';
}
const menorCarga = (advs) => advs.reduce((m, a) => (!m || a.carga < m.carga ? a : m), null);

const CORRE_NO_RECESSO = /tutela|liminar|alimentos|urgen|plantao/;

// sugerir(publicação mapeada, caso mapeado | null, advogados com carga, hoje, { tipo }?) → o que a regra propõe e por quê.
// `completa` diz se dá para distribuir sem ninguém mexer; `falta` diz o que falta quando não dá. `conferir` diz por que uma pessoa
// tem de confirmar as datas: caso trabalhista (os prazos da CLT não são os desta tabela) ou prazo no texto que a regra não leu. Aí a
// regra não preenche data pelo padrão do tipo: só a que está escrita em dias no texto.
function sugerir(pub, caso, advs, hoje, forcar) {
  const t = semAcento(pub.texto), base = pub.publicadaEm || hoje, porLer = prazoPorLer(t);
  const ordem = TEM_ORDEM.test(t) || porLer || (!!caso && caso.defesa && CITACAO.test(t));
  const regra = ordem ? REGRAS.find((r) => r.se.test(t) && (!r.so || r.so(caso))) : null;
  const tipo = (forcar && forcar.tipo) || (regra ? regra.tipo : '');
  const s = {
    titulo: regra ? (typeof regra.titulo === 'function' ? regra.titulo(t) : regra.titulo) : /juntada/.test(t) ? 'Ato ordinatório: ciência de juntada' : CITACAO.test(t) ? 'Citação da parte contrária' : 'Ato sem prazo para o escritório',
    semPrazo: !tipo, tipo, nivel: tipo ? R.TIPOS_PRAZO[tipo] : '', pista: regra && regra.tipo === tipo ? regra.pista : '',
    dias: null, diasDoTexto: false, folga: tipo ? FOLGA[R.TIPOS_PRAZO[tipo]] : 0, inicio: hoje, dataFatal: '', dataInterna: '', prioridade: '', motivoPrioridade: '',
    advogadoId: '', advogado: '', motivoAdvogado: '', completa: false, falta: '', conferir: '', recesso: '',
  };
  if (!tipo) { s.falta = 'A regra não encontrou intimação nem prazo no texto.'; return s; }

  s.conferir = [caso && caso.trabalhista ? 'Caso trabalhista: confira o tipo e o prazo.' : '', porLer ? 'O texto traz um prazo que a regra não leu: confira e informe as datas.' : ''].filter(Boolean).join(' ');
  const noTexto = porLer ? 0 : diasNoTexto(t), [padrao, prioridade] = PADRAO[tipo];
  s.dias = noTexto || (s.conferir ? null : padrao);
  s.diasDoTexto = !!noTexto;
  if (tipo === 'Audiência') { s.dias = null; s.diasDoTexto = false; s.folga = 0; s.dataFatal = dataNoTexto(t); s.dataInterna = s.dataFatal; }
  else if (s.dias) {
    // No recesso o prazo para, menos nas causas que correm nele (CPC, art. 215): aí vale a data mais curta e uma pessoa confirma.
    // Toda defesa nasce marcada como urgente: nela a marca não diz nada sobre o recesso.
    const semParar = R.somaUteis(base, s.dias), parando = R.somaProcessuais(base, s.dias), corre = (caso && caso.urgente && !caso.defesa) || CORRE_NO_RECESSO.test(t);
    s.recesso = semParar === parando ? '' : corre ? 'corre' : 'suspende';
    s.dataFatal = s.recesso === 'suspende' ? parando : semParar;
    if (s.recesso === 'corre') s.conferir = [s.conferir, 'Caso ou texto com urgência: confira se este prazo corre no recesso (20/12 a 20/01). A data sugerida é a mais curta, sem suspensão.'].filter(Boolean).join(' ');
    const interna = uteisAntes(s.dataFatal, FOLGA[s.nivel]);
    s.dataInterna = interna >= hoje ? interna : s.dataFatal < hoje ? s.dataFatal : hoje;
  }
  if (caso && caso.urgente) { s.prioridade = 'P1'; s.motivoPrioridade = 'o caso está marcado como urgente'; }
  else if (/sob pena de/.test(t)) { s.prioridade = 'P1'; s.motivoPrioridade = 'o texto traz "sob pena de"'; }
  else { s.prioridade = prioridade; s.motivoPrioridade = `padrão do tipo ${tipo}`; }

  const menor = menorCarga(advs), doCaso = caso && caso.advogadoId ? advs.find((a) => a.id === caso.advogadoId) : null;
  const escolhido = doCaso || menor;
  if (escolhido) {
    s.advogadoId = escolhido.id;
    s.advogado = escolhido.nome;
    s.motivoAdvogado = doCaso ? (menor && menor.id === doCaso.id ? 'menor carga e já atua no caso' : 'já atua no caso')
      : `menor carga (${escolhido.carga} em curso)${caso && caso.advogadoId ? '; o advogado do caso não está ativo' : ''}`;
  }
  if (!caso) s.falta = 'Processo não encontrado entre os casos do escritório: confira o número.';
  else if (!s.advogadoId) s.falta = 'Não há advogado ativo cadastrado em Perfis e permissões.';
  else if (s.conferir) s.falta = s.conferir;
  else if (!s.dataInterna) s.falta = 'A regra não calcula a data deste tipo de prazo: ajuste as datas.';
  s.completa = !s.falta;
  return s;
}

// ---------- advogados e carga ----------
// Carga = prazos em curso + pastas em conferência (ainda sem prazo). É o que decide o "menor carga" da sugestão e da automação.
function advogadosComCarga(ctx, emConferencia) {
  const prazos = new Map(ctx.db.all("SELECT advogado_id AS id, COUNT(*) AS n FROM prazos WHERE status IN ('aberto', 'com_supervisor') GROUP BY advogado_id").map((l) => [String(l.id ?? ''), l.n]));
  const pastas = new Map();
  for (const d of emConferencia) { const id = String(d[dx('ADVOGADO')] ?? ''); if (id) pastas.set(id, (pastas.get(id) || 0) + 1); }
  // Empate na carga: vale a ordem alfabética do nome, sem o "Dr."/"Dra." (é a ordem que a sugestão explica).
  const chave = (a) => a.nome.replace(/^Dra?\.\s+/, '');
  return ctx.db.all(`SELECT bitrix_id, nome FROM colaboradores WHERE ${D.EH_ADVOGADO} AND ativo = 1`).map((a) => {
    const id = String(a.bitrix_id), n = prazos.get(id) || 0, p = pastas.get(id) || 0;
    return { id, nome: a.nome || `Usuário ${id}`, prazos: n, pastas: p, carga: n + p };
  }).sort((a, b) => chave(a).localeCompare(chave(b), 'pt-BR') || a.id.localeCompare(b.id));
}
const emConferencia = async (bx) => bx.negocios(IND, { STAGE_ID: await bx.etapa(IND, CONFERENCIA) });
// Pastas livres, na ordem em que vão para os advogados: urgentes primeiro, depois as que esperam há mais tempo.
// Cada pasta vai para quem tem a menor carga naquele momento (a anterior já conta).
function planoDasPastas(pastas, advs) {
  const cargas = advs.map((a) => ({ ...a }));
  return [...pastas].sort((a, b) => Number(b.urgente) - Number(a.urgente) || ms(a.desde) - ms(b.desde) || a.id - b.id).map((p) => {
    const adv = menorCarga(cargas);
    if (!adv) return { ...p, sugestao: null };
    const sugestao = { advogadoId: adv.id, advogado: adv.nome, carga: adv.carga };
    adv.carga += 1;
    return { ...p, sugestao };
  });
}
const teseCurta = (caso) => (caso.defesa ? 'Defesa' : (Object.values(R.TESES).find((t) => t.nome === caso.tese) || {}).curto || caso.tese);
// Desde quando o caso está na etapa: a mudança de etapa do Bitrix24 (caso.movidoEm) e, por garantia, as datas que o próprio caso guarda.
const desdeDe = (caso) => { const t = Math.max(ms(caso.movidoEm), ms(caso.anuencia.em), ms(caso.enviadoEm), ms(caso.criadoEm)); return t ? new Date(t).toISOString() : ''; };

// ---------- publicação ↔ caso ----------
function numerosDe(processo) {
  const bruto = String(processo || '').trim(), d = R.soDigitos(bruto);
  return [...new Set(d.length === 20 ? [mascaraCnj(d), d, bruto] : bruto ? [bruto] : [])];
}
const chaveDoProcesso = (v) => R.soDigitos(v) || String(v || '').trim();
// Entre dois casos com o mesmo número, vale o que está em andamento.
function indicePorProcesso(casos, tipoDaEtapa) {
  const mapa = new Map();
  for (const d of casos) {
    const k = chaveDoProcesso(d[dx('PROCESSO')]);
    if (k && (!mapa.has(k) || (tipoDaEtapa(d) === 'A' && tipoDaEtapa(mapa.get(k)) !== 'A'))) mapa.set(k, d);
  }
  return mapa;
}
// Os casos das publicações, em lote: pelo campo CASO e, onde ele falta, pelo número do processo.
async function casosDasPublicacoes(ctx, pubs) {
  const bx = ctx.bx, ids = new Set(), numeros = new Set();
  for (const d of pubs) {
    const casoId = inteiro(d[dx('CASO')]);
    if (casoId) ids.add(casoId); else for (const n of numerosDe(d[dx('PROCESSO')])) numeros.add(n);
  }
  const listas = await Promise.all(CASOS.flatMap((funil) => [bx.negocios(funil, { ID: [...ids] }), bx.negocios(funil, { [dx('PROCESSO')]: [...numeros] })]));
  return listas.flat();
}
function casoDe(d, porId, porProcesso) {
  return porId.get(inteiro(d[dx('CASO')])) || porProcesso.get(chaveDoProcesso(d[dx('PROCESSO')])) || null;
}

// O prazo em curso ligado à publicação (0 = nenhum): com ele, a publicação não volta para a caixa.
const prazoEmCursoDe = (ctx, id, criado) => (ctx.db.get("SELECT id FROM prazos WHERE (publicacao_id = ? OR id = ?) AND status IN ('aberto', 'com_supervisor') LIMIT 1", id, criado || 0) || { id: 0 }).id;

// ---------- o painel ----------
async function painel(ctx, periodo) {
  const bx = ctx.bx, hoje = ctx.hoje(), agora = ctx.agora(), f = faixa(periodo, hoje);
  const paradoDias = numero(ctx, 'parado_dias'), corte = paradoDias ? R.somaDias(hoje, 1 - paradoDias) : '';
  const etapa = (funil, nomes) => Promise.all([].concat(nomes).map((n) => bx.etapa(funil, n)));
  const [ePend, eFila, eAtivasInd, eAtivasTrab] = await Promise.all([bx.etapa(PUB, PENDENTE), etapa(IND, [PRECIFICAR, ORCADO, DISTRIBUIR, CONFERENCIA]), etapa(IND, ATIVAS[IND]), etapa(TRAB, ATIVAS[TRAB])]);
  // As leituras saem juntas (na tela, D.juntos as põe num batch só); os usuários do contexto vêm ao mesmo tempo. Os chamados
  // (que têm a cadeia deles: chamados → casos → contexto) seguem por fora e só são esperados no fim, sem segurar a caixa.
  const chamadosP = D.chamados.listar(ctx, { etapas: ['Aberto'] });
  chamadosP.catch(() => {});                      // a recusa é tratada no await de baixo; aqui só não fica solta
  const [pendentes, doPeriodo, fila, paradosInd, paradosTrab] = await Promise.all([
    bx.negocios(PUB, { STAGE_ID: ePend }),
    bx.negocios(PUB, { [`>=${dx('PUBEM')}`]: f.de, [`<${dx('PUBEM')}`]: R.somaDias(f.ate, 1) }),
    bx.negocios(IND, { STAGE_ID: eFila }),
    paradoDias ? bx.negocios(IND, { STAGE_ID: eAtivasInd, [`<${dx('ULTMOVEM')}`]: corte }) : [],
    paradoDias ? bx.negocios(TRAB, { STAGE_ID: eAtivasTrab, [`<${dx('ULTMOVEM')}`]: corte }) : [],
    bx.usuarios(),
  ]);
  pendentes.sort((a, b) => Number(a.ID) - Number(b.ID));                  // ordem de chegada
  const fechadas = await etapa(PUB, [DISTRIBUIDA, CIENTE]);
  const tratadasBrutas = doPeriodo.filter((d) => fechadas.includes(d.STAGE_ID)).sort((a, b) => ms(b[dx('DISTEM')]) - ms(a[dx('DISTEM')]) || Number(b.ID) - Number(a.ID)).slice(0, MAX_TRATADAS);
  const naCaixa = pendentes.slice(0, MAX_CAIXA), casosDasPubs = await casosDasPublicacoes(ctx, naCaixa);
  const c = await D.contexto(ctx, [...naCaixa, ...tratadasBrutas, ...fila, ...paradosInd, ...paradosTrab, ...casosDasPubs]);
  const nomeDaEtapa = (d) => (c.etapas.get(d.STAGE_ID) || {}).nome || '', tipoDaEtapa = (d) => (c.etapas.get(d.STAGE_ID) || {}).tipo || '';
  const advs = advogadosComCarga(ctx, fila.filter((d) => nomeDaEtapa(d) === CONFERENCIA));
  const [dic, chamados] = await Promise.all([bx.dic(), chamadosP]);

  // caixa de publicações: cada sugestão conta com a carga que as anteriores já deram
  const porId = new Map(casosDasPubs.map((d) => [Number(d.ID), d])), porProcesso = indicePorProcesso(casosDasPubs, tipoDaEtapa);
  const cargas = advs.map((a) => ({ ...a }));
  const caixa = naCaixa.map((d) => {
    const pub = D.publicacao(c, d), bruto = casoDe(d, porId, porProcesso), caso = bruto ? D.caso(c, bruto) : null;
    const sugestao = sugerir(pub, caso, cargas, hoje);
    if (sugestao.completa) cargas.find((a) => a.id === sugestao.advogadoId).carga += 1;
    return {
      id: pub.id, fonte: pub.fonte, publicadaEm: pub.publicadaEm, processo: pub.processo, tribunal: pub.tribunal, texto: pub.texto,
      caso: caso ? { id: caso.id, funil: caso.funil, numero: caso.numero, cliente: caso.cliente || caso.titulo, empresa: caso.empresa } : null,
      sugestao,
    };
  });

  // as já tratadas do período (as mais novas primeiro), para reabrir a que saiu da caixa por engano
  const tratadas = tratadasBrutas.map((d) => {
    const pub = D.publicacao(c, d), prazo = prazoEmCursoDe(ctx, pub.id, pub.prazoCriado);
    return { id: pub.id, fonte: pub.fonte, publicadaEm: pub.publicadaEm, processo: pub.processo, cliente: pub.cliente, etapa: pub.etapa, tratadaEm: pub.distribuidoEm, advogado: pub.etapa === DISTRIBUIDA ? pub.advogado : '', prazoEmCurso: prazo };
  });

  // indicadores das publicações do período (pela data da publicação)
  const etapas = doPeriodo.map(nomeDaEtapa);
  const publicacoes = {
    total: doPeriodo.length, distribuidas: etapas.filter((e) => e === DISTRIBUIDA).length, cientes: etapas.filter((e) => e === CIENTE).length,
    pendentes: etapas.filter((e) => e === PENDENTE).length, deAntes: pendentes.filter((d) => { const dia = D.dia(d[dx('PUBEM')]); return !dia || dia < f.de; }).length,
  };

  // pedidos a precificar e pastas a distribuir
  const precificar = [], orcados = [], livres = [];
  for (const d of fila) {
    const e = nomeDaEtapa(d);
    if (e !== PRECIFICAR && e !== ORCADO && e !== DISTRIBUIR) continue;
    const caso = D.caso(c, d);
    const item = { id: caso.id, numero: caso.numero, tese: caso.tese, teseCurta: teseCurta(caso), defesa: caso.defesa, cliente: caso.cliente, empresa: caso.empresa, urgente: caso.urgente, resumo: caso.resumo, desde: desdeDe(caso) };
    if (e === ORCADO) item.valor = caso.orcamento.valor;
    (e === PRECIFICAR ? precificar : e === ORCADO ? orcados : livres).push(item);
  }
  for (const l of [precificar, orcados]) l.sort((a, b) => ms(b.desde) - ms(a.desde) || b.id - a.id);
  const pastas = planoDasPastas(livres, advs);
  const autoLigado = D.param(ctx, 'auto_distribuir') === true, deAntes = livres.some((p) => diaBR(p.desde) < hoje);
  const automatico = { ligado: autoLigado, hora: HORA_DA_AUTOMACAO, quando: R.diaUtil(hoje) && deAntes ? hoje : R.somaUteis(hoje, 1) };

  // prazos (banco do app)
  const emCurso = D.prazos.listar(ctx, { status: EM_CURSO });
  const doPrazo = (p) => ({ id: p.id, casoId: p.caso_id, funil: p.funil, tipo: p.tipo, cliente: p.cliente, advogadoId: String(p.advogado_id ?? ''), advogado: p.advogado_nome || '', prioridade: p.prioridade, dataInterna: p.data_interna || '', dataFatal: p.data_fatal || '' });
  const atrasados = emCurso.filter((p) => p.situacao === 'atrasado').map(doPrazo);
  const em48h = R.somaDias(hoje, 2), vence = (p) => p.data_fatal || p.data_interna || '';
  const validar = emCurso.filter((p) => p.status === 'com_supervisor' && p.revisao === 'enviada')
    .sort((a, b) => (vence(a) || '9999').localeCompare(vence(b) || '9999') || a.id - b.id)
    .map((p) => ({ ...doPrazo(p), arquivo: p.revisao_nome || '', nota: p.revisao_nota || '', enviadaEm: p.revisao_em || '', enviadaPor: p.revisao_por || '' }));
  const prazosDoPeriodo = D.prazos.listar(ctx, { de: f.de, ate: f.ate }).filter((p) => p.status !== 'cancelado').length;

  // processos parados
  const parados = [...paradosInd, ...paradosTrab].map((d) => D.caso(c, d)).filter((x) => parado(x, hoje, paradoDias));
  const andamentos = andamentosDos(ctx, parados.map((x) => x.id));
  const itensParados = parados.map((x) => {
    const p = (andamentos.get(x.id) || []).filter((y) => y.status !== 'cancelado').pop();          // o último que não foi cancelado
    const vale = p && diaBR(p.criado_em) >= x.ultimaMovimentacao;                                   // prazo criado depois de o processo parar
    return {
      id: x.id, funil: x.funil, numero: x.numero, cliente: x.cliente || x.titulo, processo: x.processo, advogadoId: x.advogadoId, advogado: x.advogado,
      ultimaMovimentacao: x.ultimaMovimentacao, dias: diasEntre(x.ultimaMovimentacao, hoje),
      andamento: vale ? { prazoId: p.id, situacao: p.status === 'cumprido' ? 'peticionado' : 'com_advogado', dataInterna: p.data_interna || '' } : null,
    };
  }).sort((a, b) => b.dias - a.dias || a.id - b.id);
  const diasAndamento = numero(ctx, 'dias_andamento');

  // esperando resposta: chamados da parceira sem resposta e clientes que pediram uma pessoa à IA
  const naIa = D.ia.listar(ctx, { estado: 'aguarda_humano' });
  const esperando = {
    chamados: chamados.map((x) => ({ id: x.id, numero: x.numero, assunto: x.assunto, destino: x.destino, empresa: x.empresa, abertoEm: x.abertoEm, abertoPor: x.abertoPor }))
      .sort((a, b) => ms(a.abertoEm) - ms(b.abertoEm) || a.id - b.id),
    ia: naIa.map((x) => ({ id: x.id, cliente: x.cliente || '', ia: x.ia, desde: x.aguarda_desde || x.atualizado_em || '' })).sort((a, b) => ms(a.desde) - ms(b.desde) || a.id - b.id),
  };

  // consultas dos advogados: as que esperam o supervisor primeiro; as respondidas ficam até serem validadas
  const abertas = D.consultas.listar(ctx, { status: ['aguardando', 'respondida'] });
  const prazoDe = new Map();
  const idsDePrazo = [...new Set(abertas.map((x) => Number(x.prazo_id)).filter(Boolean))];
  for (let i = 0; i < idsDePrazo.length; i += 400) {
    const lote = idsDePrazo.slice(i, i + 400);
    for (const p of ctx.db.all(`SELECT id, tipo, cliente, data_fatal, data_interna FROM prazos WHERE id IN (${lote.map(() => '?').join(', ')})`, ...lote)) prazoDe.set(p.id, p);
  }
  const consultas = abertas.map((x) => {
    const p = prazoDe.get(Number(x.prazo_id)), doAutor = x.mensagens.filter((m) => m.autor_id === x.autor_id), ultima = doAutor[doAutor.length - 1] || x.mensagens[x.mensagens.length - 1];
    return {
      id: x.id, status: x.status, autor: x.autor_nome || '', assunto: x.assunto, pergunta: ultima ? ultima.texto : '', enviadaEm: ultima ? ultima.quando : x.criado_em,
      dataFatal: p ? p.data_fatal || p.data_interna || '' : '', prazoId: p ? p.id : 0,
      mensagens: x.mensagens.map((m) => ({ deQuem: m.autor_id === x.autor_id ? 'advogado' : 'supervisor', autor: m.autor_nome || '', texto: m.texto, quando: m.quando })),
    };
  }).sort((a, b) => Number(b.status === 'aguardando') - Number(a.status === 'aguardando') || ms(a.enviadaEm) - ms(b.enviadaEm) || a.id - b.id);

  const avisos = D.avisos.listar(ctx, { max: 50 })
    .map((a) => ({ id: a.id, autor: a.autor_nome || '', alvo: a.alvo === 'equipe' ? 'equipe' : String(a.alvo), alvoNome: a.alvo_nome || '', texto: a.texto, criadoEm: a.criado_em }));

  return {
    periodo, hoje, agora, de: f.de, ate: f.ate,
    indicadores: {
      publicacoes, prazosDoPeriodo, emAtraso: atrasados.length,
      vencem48h: emCurso.filter((p) => { const d = vence(p); return d && d >= hoje && d <= em48h; }).length,
      pastas: pastas.length, automatico,
    },
    cartoes: {
      precificar: { total: precificar.length, itens: precificar.slice(0, MAX_LISTA), orcados: orcados.slice(0, MAX_LISTA) },
      validar: { total: validar.length, itens: validar.slice(0, MAX_LISTA) },
      parados: {
        dias: paradoDias, diasAndamento, total: itensParados.length, comAdvogado: itensParados.filter((x) => x.andamento && x.andamento.situacao === 'com_advogado').length,
        peticionados: itensParados.filter((x) => x.andamento && x.andamento.situacao === 'peticionado').length, semPrazo: itensParados.filter((x) => !x.andamento).length,
        maisAntigo: itensParados.length ? itensParados[0].dias : 0, itens: itensParados.slice(0, MAX_LISTA),
      },
      esperando: { ...esperando, chamados: esperando.chamados.slice(0, MAX_LISTA), ia: esperando.ia.slice(0, MAX_LISTA), totalChamados: esperando.chamados.length, totalIa: esperando.ia.length },
    },
    caixa: { total: pendentes.length, itens: caixa, completas: caixa.filter((x) => x.sugestao.completa).length },
    tratadas,
    pastas: { total: pastas.length, itens: pastas.slice(0, MAX_LISTA) },
    advogados: advs.map((a) => ({ id: a.id, nome: a.nome, carga: a.carga })),
    tipos: TIPOS, fontes: (dic.listas.FONTE || []).map((i) => i.nome), prioridades: PRIORIDADES,
    tempo: { dias: 30, niveis: R.NIVEIS, linhas: D.tempo.indice(ctx, { dias: 30 }) },
    atrasados: atrasados.slice(0, MAX_LISTA),
    consultas: { aguardando: consultas.filter((x) => x.status === 'aguardando').length, itens: consultas.slice(0, MAX_LISTA) },
    avisos,
  };
}

// ---------- ações sobre uma publicação ----------
// Uma de cada vez por publicação (neste processo): o clique dobrado não cria dois prazos para a mesma intimação.
// A trava é a única do CRM (D.umPorVez): outro módulo que mexe no mesmo registro espera pela mesma chave.
const { umPorVez } = D;
// A publicação é lida agora, não como a tela a mostrava: se já saiu da caixa, nada é gravado.
async function publicacaoPendente(ctx, id) {
  const d = await ctx.bx.negocio(id, PUB);
  if ((await ctx.bx.nomeEtapa(PUB, d.STAGE_ID)).nome !== PENDENTE) throw new Erro(409, 'Esta publicação já foi distribuída ou marcada como ciente. Atualize a tela.');
  return d;
}
async function casoDaPublicacao(ctx, d) {
  const bx = ctx.bx, casoId = inteiro(d[dx('CASO')]);
  if (casoId) {
    try { return await bx.negocio(casoId, CASOS); } catch (e) { if (!e || e.status !== 404) throw e; }
  }
  const numeros = numerosDe(d[dx('PROCESSO')]);
  const achados = (await Promise.all(CASOS.map((funil) => bx.negocios(funil, { [dx('PROCESSO')]: numeros })))).flat();
  if (!achados.length) return null;
  const tipos = new Map(Object.values((await bx.dic()).etapas).flat().map((e) => [e.id, e.tipo]));
  return indicePorProcesso(achados, (x) => tipos.get(x.STAGE_ID) || '').values().next().value;
}
const trecho = (texto, max = 600) => (texto.length > max ? `${texto.slice(0, max - 1)}…` : texto);
const cabecalhoDaPub = (pub) => [pub.fonte, pub.publicadaEm ? `publicada em ${br(pub.publicadaEm)}` : '', pub.processo].filter(Boolean).join(' · ');
// O registro no histórico do caso vem depois da gravação: se falhar, a ação vale e a falta volta como aviso.
async function noHistorico(ctx, evento, avisos) {
  try { await D.historico.registrar(ctx, evento); } catch (e) {
    console.error(`${new Date().toISOString()} publicações: o histórico do caso ${evento.casoId} não foi gravado — ${String((e && e.message) || e).slice(0, 200)}`);
    avisos.push('O registro no histórico do caso não foi gravado.');
  }
}

// ajuste: { tipo, advogadoId, inicio, dataInterna, dataFatal ('' = sem prazo fatal), prioridade } — o que faltar vem da regra.
function ajusteDe(corpo) {
  const a = {};
  if (!vazio(corpo.tipo)) a.tipo = umDe(corpo.tipo, TIPOS, 'Tipo');
  if (!vazio(corpo.advogadoId)) a.advogadoId = String(idDe(corpo.advogadoId, 'Advogado'));
  if (!vazio(corpo.inicio)) a.inicio = dataDe(corpo.inicio, 'Início');
  if (!vazio(corpo.dataInterna)) a.dataInterna = dataDe(corpo.dataInterna, 'Data limite interna');
  if (corpo.dataFatal !== undefined && corpo.dataFatal !== null) a.dataFatal = corpo.dataFatal === '' ? '' : dataDe(corpo.dataFatal, 'Prazo fatal');
  if (!vazio(corpo.prioridade)) a.prioridade = umDe(corpo.prioridade, PRIORIDADES, 'Prioridade');
  return a;
}
function distribuir(ctx, id, ajuste) {
  return umPorVez(`pub:${id}`, async () => {
    const bx = ctx.bx, hoje = ctx.hoje(), d = await publicacaoPendente(ctx, id), bruto = await casoDaPublicacao(ctx, d);
    if (!bruto) throw new Erro(409, 'O processo desta publicação não foi encontrado entre os casos do escritório: confira o número ou marque como ciente.');
    const c = await D.contexto(ctx, [d, bruto]), pub = D.publicacao(c, d), caso = D.caso(c, bruto);
    const completo = ajuste.tipo && ajuste.advogadoId && ajuste.dataInterna && ajuste.dataFatal !== undefined && ajuste.prioridade;
    const regra = completo ? null : sugerir(pub, caso, advogadosComCarga(ctx, await emConferencia(bx)), hoje, ajuste.tipo ? { tipo: ajuste.tipo } : null);
    const de = (campo) => (ajuste[campo] !== undefined ? ajuste[campo] : regra ? regra[campo] : '');
    const tipo = de('tipo'), advogadoId = de('advogadoId'), fatal = de('dataFatal'), interna = de('dataInterna') || fatal, inicio = ajuste.inicio || hoje, prioridade = de('prioridade') || 'P2';
    if (!tipo) throw new Erro(409, 'A regra não encontrou prazo nesta publicação: use "Ajustar" para escolher o tipo e as datas, ou marque como ciente.');
    if (regra && regra.conferir && ajuste.dataInterna === undefined) throw new Erro(409, `${regra.conferir} Use "Ajustar" para informar as datas.`);
    if (!advogadoId) throw new Erro(409, 'Não há advogado ativo para receber o prazo: cadastre um em Perfis e permissões.');
    if (!interna) throw new Erro(400, 'Data limite interna: informe a data.');
    if (inicio > interna) throw new Erro(400, 'Data limite interna: não pode ser antes do início.');

    // Se uma tentativa anterior criou o prazo e parou antes de mover a publicação, o prazo que existe é aproveitado — e quem
    // distribui fica sabendo: o que ele escolheu agora não substitui o prazo que já estava com o advogado.
    const avisos = [];
    const ja = prazoDaPublicacao(ctx, id);
    if (ja) avisos.push(`Uma tentativa anterior já tinha criado o prazo desta publicação (${ja.tipo} para ${ja.advogado_nome || 'o advogado'}${ja.data_interna ? `, data interna ${br(ja.data_interna)}` : ''}): ele foi aproveitado, sem criar outro.`);
    const prazoId = ja ? ja.id : await D.prazos.criar(ctx, { casoId: caso.id, tipo, prioridade, advogadoId, inicio, dataInterna: interna, dataFatal: fatal || undefined, publicacaoId: id });
    const final = ja ? { tipo: ja.tipo, dono: String(ja.advogado_id ?? ''), nome: ja.advogado_nome || '', interna: ja.data_interna, fatal: ja.data_fatal || '', prioridade: ja.prioridade }
      : { tipo, dono: advogadoId, nome: (ctx.db.get('SELECT advogado_nome FROM prazos WHERE id = ?', prazoId) || {}).advogado_nome || '', interna, fatal, prioridade };
    try {
      await bx.moverNegocio(id, PUB, DISTRIBUIDA, {
        ...(inteiro(final.dono) ? { ASSIGNED_BY_ID: Number(final.dono) } : {}),
        ...(await bx.campos({ PRZCRIADO: prazoId, ADVOGADO: final.dono, DISTEM: ctx.agora(), PRZFATAL: final.fatal, CASO: caso.id })),
      }, { negocio: d });                                  // d: lida agora há pouco (publicacaoPendente) — o funil é conferido nela
    } catch (e) {
      // O prazo já vale (está na agenda do advogado); só a publicação não saiu da caixa. Quem clicou precisa saber disso.
      console.error(`${new Date().toISOString()} publicações: prazo ${prazoId} criado e a publicação ${id} não saiu da caixa — ${String((e && e.message) || e).slice(0, 200)}`);
      const criado = `O prazo foi criado (${final.tipo} para ${final.nome || 'o advogado'})`;
      if (e && e.status === 404) throw new Erro(404, `${criado}, mas a publicação não foi encontrada no Bitrix24 para sair da caixa (foi apagada?). Confira o prazo na agenda do advogado.`);
      throw new Erro(e && e.status >= 400 && e.status < 500 ? e.status : 502, `${criado}, mas o Bitrix24 não respondeu ao tirar a publicação da caixa. Clique em "Distribuir" de novo: o mesmo prazo é aproveitado, sem criar outro.`);
    }
    await noHistorico(ctx, { casoId: caso.id, prazoId, tipo: 'processo', titulo: 'Publicação distribuída', texto: `${cabecalhoDaPub(pub)}\n${trecho(pub.texto)}` }, avisos);
    // A publicação é movimentação do processo: a data dela conta para "Parados há [N]+ dias", se for mais nova que a do caso.
    if (pub.publicadaEm && pub.publicadaEm > (caso.ultimaMovimentacao || '')) {
      try { await bx.mudarNegocio(caso.id, await bx.campos({ ULTMOVEM: pub.publicadaEm })); } catch (e) {
        console.error(`${new Date().toISOString()} publicações: a última movimentação do caso ${caso.id} não foi gravada — ${String((e && e.message) || e).slice(0, 200)}`);
        avisos.push('A data da última movimentação do caso não foi atualizada.');
      }
    }
    ctx.auditar('publicacoes.distribuir', `publicacao:${id}`, { prazoId, casoId: caso.id, tipo: final.tipo, advogadoId: final.dono, dataInterna: final.interna, dataFatal: final.fatal || null, prioridade: final.prioridade, porRegra: !!regra, reaproveitado: !!ja });
    return { prazoId, advogadoId: final.dono, advogado: final.nome, tipo: final.tipo, reaproveitado: !!ja, avisos };
  });
}
// O prazo que uma distribuição desta publicação já criou (o cancelado não conta).
const prazoDaPublicacao = (ctx, id) => ctx.db.get("SELECT id, tipo, prioridade, advogado_id, advogado_nome, data_interna, data_fatal FROM prazos WHERE publicacao_id = ? AND status <> 'cancelado' ORDER BY id LIMIT 1", id);
function marcarCiente(ctx, id) {
  return umPorVez(`pub:${id}`, async () => {
    const bx = ctx.bx, d = await publicacaoPendente(ctx, id);
    // Uma distribuição que parou no meio deixou o prazo na agenda do advogado: "ciente · sem prazo" seria falso.
    const ja = prazoDaPublicacao(ctx, id);
    if (ja) throw new Erro(409, `Esta publicação já tem um prazo (${ja.tipo} para ${ja.advogado_nome || 'o advogado'}), criado numa distribuição que não terminou. Clique em "Distribuir" para concluir, ou cancele o prazo na tela dele antes de marcar como ciente.`);
    const bruto = await casoDaPublicacao(ctx, d), avisos = [];
    await bx.moverNegocio(id, PUB, CIENTE, await bx.campos({ DISTEM: ctx.agora(), ...(bruto ? { CASO: Number(bruto.ID) } : {}) }), { negocio: d });
    if (bruto) {
      const pub = D.publicacao(await D.contexto(ctx, [d]), d);
      await noHistorico(ctx, { casoId: Number(bruto.ID), tipo: 'processo', titulo: 'Publicação sem prazo: ciente', texto: `${cabecalhoDaPub(pub)}\n${trecho(pub.texto)}` }, avisos);
    }
    ctx.auditar('publicacoes.ciente', `publicacao:${id}`, { casoId: bruto ? Number(bruto.ID) : null });
    return { avisos };
  });
}

// Distribuída ou marcada como ciente por engano: volta para a caixa, com motivo. Com prazo em curso ligado a ela, não: cancele o
// prazo antes. O prazo já cumprido fica no caso, mas deixa de ser o prazo desta publicação (a próxima distribuição cria outro).
function reabrir(ctx, id, motivo) {
  return umPorVez(`pub:${id}`, async () => {
    const bx = ctx.bx, d = await bx.negocio(id, PUB), etapa = (await bx.nomeEtapa(PUB, d.STAGE_ID)).nome;
    if (![DISTRIBUIDA, CIENTE].includes(etapa)) throw new Erro(409, 'Esta publicação já está na caixa. Atualize a tela.');
    const ligados = ctx.db.all('SELECT id, tipo, status, advogado_nome FROM prazos WHERE publicacao_id = ? OR id = ?', id, inteiro(d[dx('PRZCRIADO')]));
    const ativo = ligados.find((p) => EM_CURSO.includes(p.status));
    if (ativo) throw new Erro(409, `Esta publicação tem um prazo em curso (${ativo.tipo} para ${ativo.advogado_nome || 'o advogado'}): cancele o prazo na tela dele antes de reabrir.`);
    await bx.moverNegocio(id, PUB, PENDENTE, await bx.campos({ PRZCRIADO: '', ADVOGADO: '', DISTEM: '', PRZFATAL: '' }), { negocio: d });
    ctx.db.tx(() => {
      ctx.db.run('UPDATE prazos SET publicacao_id = NULL WHERE publicacao_id = ?', id);
      ctx.auditar('publicacoes.reabrir', `publicacao:${id}`, { motivo, de: etapa, prazos: ligados.map((p) => p.id) });
    });
    const avisos = [], casoId = inteiro(d[dx('CASO')]);
    if (casoId) {
      const pub = D.publicacao(await D.contexto(ctx, [d]), d);
      await noHistorico(ctx, { casoId, tipo: 'processo', titulo: 'Publicação reaberta', texto: `${cabecalhoDaPub(pub)}\nEstava em "${etapa}" · motivo: ${motivo}` }, avisos);
    }
    return { avisos };
  });
}

// ---------- processos parados: o prazo "Dar andamento" ----------
// Os prazos "Dar andamento" dos casos (todos os status), em lotes: caso → lista na ordem em que foram criados.
function andamentosDos(ctx, ids) {
  const mapa = new Map();
  for (let i = 0; i < ids.length; i += 400) {
    const lote = ids.slice(i, i + 400);
    for (const p of ctx.db.all(`SELECT id, caso_id, status, criado_em, data_interna FROM prazos WHERE tipo = ? AND caso_id IN (${lote.map(() => '?').join(', ')}) ORDER BY id`, ANDAMENTO, ...lote)) {
      const k = Number(p.caso_id);
      if (!mapa.has(k)) mapa.set(k, []);
      mapa.get(k).push(p);
    }
  }
  return mapa;
}
// Os casos com processo ativo e parados, dos dois funis, do mais parado para o menos (é a leitura do cartão, sem o resto do painel).
async function lerParados(ctx, hoje, paradoDias) {
  const bx = ctx.bx, corte = R.somaDias(hoje, 1 - paradoDias);
  const brutos = (await Promise.all(CASOS.map(async (funil) => bx.negocios(funil, {
    STAGE_ID: await Promise.all(ATIVAS[funil].map((n) => bx.etapa(funil, n))), [`<${dx('ULTMOVEM')}`]: corte,
  })))).flat();
  const c = await D.contexto(ctx, brutos);
  return brutos.map((d) => D.caso(c, d)).filter((x) => parado(x, hoje, paradoDias))
    .sort((a, b) => a.ultimaMovimentacao.localeCompare(b.ultimaMovimentacao) || a.id - b.id);
}
// A regra do prazo "Dar andamento", a mesma no botão do cartão e na automação: o caso tem de estar com processo ativo, parado,
// com advogado e sem outro "Dar andamento" em aberto. O prazo vai para o advogado do caso, P2, com a data interna pedida.
// Um de cada vez por caso (neste processo): o clique dobrado, ou o clique enquanto a automação roda, não cria dois.
function criarAndamento(ctx, caso, { hoje, paradoDias, data, auto = false }) {
  return umPorVez(`andamento:${caso.id}`, async () => {
    if (!ATIVAS[caso.funil].includes(caso.etapa)) throw new Erro(409, 'Este caso não está com processo ativo.');
    if (!parado(caso, hoje, paradoDias)) throw new Erro(409, 'Este processo teve movimentação recente: não está parado.');
    if (!caso.advogadoId) throw new Erro(409, 'Este caso está sem advogado responsável: distribua o caso antes de criar o prazo.');
    if (ctx.db.get("SELECT id FROM prazos WHERE caso_id = ? AND tipo = ? AND status IN ('aberto', 'com_supervisor') LIMIT 1", caso.id, ANDAMENTO)) throw new Erro(409, 'Este processo já tem um prazo "Dar andamento" em aberto.');
    return D.prazos.criar(ctx, { casoId: caso.id, tipo: ANDAMENTO, prioridade: 'P2', dataInterna: data, auto });
  });
}

module.exports = (app) => {
  app.get('/api/publicacoes/painel', QUEM, async (ctx) => {
    const periodo = ctx.q.get('periodo');
    const p = vazio(periodo) ? 'dia' : umDe(periodo, PERIODOS, 'Período');
    return D.juntos(ctx, () => painel(ctx, p));
  });

  // ----- caixa de publicações -----
  app.post('/api/publicacoes/registrar', QUEM, async (ctx) => {
    const bx = ctx.bx, e = ctx.corpo, hoje = ctx.hoje();
    const fonte = umDe(e.fonte, ((await bx.dic()).listas.FONTE || []).map((i) => i.nome), 'Fonte');
    const data = dataDe(e.data, 'Data da publicação');
    if (data > hoje) throw new Erro(400, 'Data da publicação: não pode ser futura.');
    if (data < R.somaDias(hoje, -730)) throw new Erro(400, 'Data da publicação: confira o ano.');
    const processo = processoDe(e.processo), texto = D.texto(e.texto, 'Texto da publicação', { min: 10, max: 4000 });
    // Uma de cada vez por processo e data: o clique dobrado (ou duas pessoas registrando a mesma intimação) não cria duas.
    return umPorVez(`registrar:${R.soDigitos(processo)}:${data}`, async () => {
      const [mesmas, bruto] = await Promise.all([
        bx.negocios(PUB, { [dx('PROCESSO')]: numerosDe(processo), [`>=${dx('PUBEM')}`]: data, [`<${dx('PUBEM')}`]: R.somaDias(data, 1) }),
        casoDaPublicacao(ctx, { [dx('PROCESSO')]: processo }),
      ]);
      if (mesmas.some((d) => String(d[dx('TEXTO')] || '').trim() === texto)) throw new Erro(409, 'Esta publicação já foi registrada (mesmo processo, mesma data e mesmo texto).');
      const caso = bruto ? D.caso(await D.contexto(ctx, [bruto]), bruto) : null, cliente = caso ? caso.cliente || caso.titulo : '';
      const id = await bx.criarNegocio(PUB, PENDENTE, {
        TITLE: [fonte, processo, cliente].filter(Boolean).join(' · ').slice(0, 250), ...(caso && caso.empresaId ? { COMPANY_ID: caso.empresaId } : {}),
        ...(await bx.campos({ FONTE: fonte, PUBEM: data, PROCESSO: processo, TEXTO: texto, ...(caso ? { CASO: caso.id, TRIBUNAL: caso.tribunal } : {}) })),
      });
      ctx.auditar('publicacoes.registrar', `publicacao:${id}`, { fonte, data, processo, casoId: caso ? caso.id : null });
      return { ok: true, id, casoId: caso ? caso.id : 0 };
    });
  });

  app.post('/api/publicacoes/corrigir-processo', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), processo = processoDe(ctx.corpo.processo);
    return umPorVez(`pub:${id}`, async () => {
      const d = await publicacaoPendente(ctx, id), antes = String(d[dx('PROCESSO')] || '');
      const bruto = await casoDaPublicacao(ctx, { [dx('PROCESSO')]: processo });
      await ctx.bx.mudarNegocio(id, await ctx.bx.campos({ PROCESSO: processo, CASO: bruto ? Number(bruto.ID) : '' }));
      ctx.auditar('publicacoes.corrigir-processo', `publicacao:${id}`, { de: antes, para: processo, casoId: bruto ? Number(bruto.ID) : null });
      return { ok: true, casoId: bruto ? Number(bruto.ID) : 0 };
    });
  });

  app.post('/api/publicacoes/distribuir', QUEM, async (ctx) => {
    const r = await distribuir(ctx, idDe(ctx.corpo.id), ajusteDe(ctx.corpo));
    return { ok: true, ...r };
  });

  app.post('/api/publicacoes/ciente', QUEM, async (ctx) => ({ ok: true, ...(await marcarCiente(ctx, idDe(ctx.corpo.id))) }));

  app.post('/api/publicacoes/reabrir', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id);
    return { ok: true, ...(await reabrir(ctx, id, D.texto(ctx.corpo.motivo, 'Motivo', { min: 10, max: 500, linha: true }))) };
  });

  // Aplica as sugestões completas, na ordem de chegada. O que a regra não resolve fica na caixa, com o motivo.
  // Publicação sem prazo NÃO é arquivada em lote: dispensar uma intimação é decisão de quem leu o texto.
  // Em rodadas: cada POST distribui no máximo LOTE_ACEITAR publicações ou o que couber em RODADA_MS, e devolve quantas ainda
  // restam (`restantes`) — a tela chama de novo, com os ids já vistos (`vistos`, os que ficaram de fora nesta rodada e seguem
  // na caixa), e mostra "x de y". Nenhum POST fica minutos no ar esperando o Bitrix24 distribuir a caixa inteira.
  app.post('/api/publicacoes/aceitar-todas', QUEM, async (ctx) => {
    const v = ctx.corpo.vistos === undefined ? [] : ctx.corpo.vistos;
    if (!Array.isArray(v) || v.length > 1000 || v.some((x) => !inteiro(x))) throw new Erro(400, 'Publicações já vistas: lista de ids inválida.');
    const vistos = new Set(v.map(inteiro)), d = await painel(ctx, 'dia'), fora = [], feitas = [], ateMs = Date.now() + RODADA_MS;
    let parou = false, tentadas = 0, restantes = 0;
    for (const item of d.caixa.itens) {
      if (vistos.has(item.id)) continue;
      const s = item.sugestao, rotulo = [item.fonte, item.processo].filter(Boolean).join(' · ');
      if (parou) { fora.push({ id: item.id, rotulo, motivo: 'Não processada: o Bitrix24 falhou no meio da distribuição. Tente de novo.' }); continue; }
      if (!s.completa) { fora.push({ id: item.id, rotulo, motivo: s.semPrazo ? 'Sem prazo no texto: leia e marque como ciente.' : s.falta }); continue; }
      if (tentadas >= LOTE_ACEITAR || Date.now() >= ateMs) { restantes += 1; continue; }
      tentadas += 1;
      try {
        const r = await distribuir(ctx, item.id, { tipo: s.tipo, advogadoId: s.advogadoId, inicio: s.inicio, dataInterna: s.dataInterna, dataFatal: s.dataFatal, prioridade: s.prioridade });
        feitas.push({ id: item.id, prazoId: r.prazoId });
      } catch (e) {
        if (e && e.status >= 400 && e.status < 500) fora.push({ id: item.id, rotulo, motivo: e.message });
        else {
          // Erro do módulo ou do cliente do Bitrix24 (com status) já vem escrito para a pessoa — inclusive o "prazo criado, publicação na caixa".
          parou = true;
          console.error(`${new Date().toISOString()} publicações: aceitar todas parou na publicação ${item.id} —`, e);
          fora.push({ id: item.id, rotulo, motivo: e && e.status ? e.message : 'O Bitrix24 não respondeu ao distribuir esta publicação. Tente de novo.' });
        }
      }
    }
    if (parou) restantes = 0;
    if (!restantes && d.caixa.total > d.caixa.itens.length) fora.push({ id: 0, rotulo: `${d.caixa.total - d.caixa.itens.length} publicações mais novas`, motivo: 'Ficaram para a próxima rodada: clique de novo em "Aceitar todas".' });
    ctx.auditar('publicacoes.aceitar-todas', 'publicacoes', { distribuidas: feitas.map((x) => x.id), fora: fora.map((x) => x.id), restantes });
    return { ok: true, distribuidas: feitas.length, fora, restantes, vistos: fora.map((x) => x.id).filter(Boolean) };
  });

  // ----- cartões do topo -----
  app.post('/api/publicacoes/precificar', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), valor = ctx.corpo.valor;
    if ((typeof valor !== 'string' && typeof valor !== 'number') || String(valor).length > 30) throw new Erro(400, 'Valor do orçamento: informe o valor.');
    await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
    const r = await D.transicao(ctx, id, 'precificar', { valor });
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // O valor do orçamento saiu errado e a parceira ainda não respondeu: a mesma permissão de precificar (a pasta do cliente também tem).
  app.post('/api/publicacoes/corrigir-orcamento', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), valor = ctx.corpo.valor;
    if ((typeof valor !== 'string' && typeof valor !== 'number') || String(valor).length > 30) throw new Erro(400, 'Valor do orçamento: informe o valor.');
    await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
    const r = await D.transicao(ctx, id, 'corrigir-orcamento', { valor });
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  app.get('/api/publicacoes/peca', QUEM, async (ctx) => {
    const a = await D.revisao.arquivo(ctx, idDe(ctx.q.get('id')));
    return { arquivo: { nome: a.nome, tipo: /\.docx$/i.test(a.nome) ? WORD : 'application/pdf', bytes: a.bytes } };
  });

  app.post('/api/publicacoes/revisao', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), decisao = umDe(ctx.corpo.decisao, ['validar', 'ajuste'], 'Decisão');
    const nota = D.texto(ctx.corpo.nota, 'Nota', { min: decisao === 'ajuste' ? 10 : 0, max: 2000 });
    const revisao = decisao === 'ajuste' ? await D.revisao.pedirAjuste(ctx, id, { nota }) : await D.revisao.validar(ctx, id, { nota });
    return { ok: true, revisao };
  });

  // Prazo "Dar andamento" para o advogado de um processo parado: o botão do cartão "Parados há [N] dias". Sem data, vale a dos
  // dias definidos em Parâmetros. A automação (rotina publicacoes.andamento, mais abaixo) cria o mesmo prazo pela mesma regra.
  app.post('/api/publicacoes/andamento', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), hoje = ctx.hoje(), dias = numero(ctx, 'dias_andamento');
    const data = vazio(ctx.corpo.data) ? (dias ? R.somaUteis(hoje, dias) : '') : dataDe(ctx.corpo.data, 'Data limite interna');
    if (!data) throw new Erro(400, 'Data limite interna: informe a data (os dias do prazo "Dar andamento" ainda não foram definidos em Parâmetros).');
    if (!noLimite(data, hoje)) throw new Erro(400, 'Data limite interna: escolha uma data de hoje em diante, em até um ano.');
    const { caso } = await D.casoPorId(ctx, id, { modulo: 'prazos' });
    const prazoId = await criarAndamento(ctx, caso, { hoje, paradoDias: numero(ctx, 'parado_dias'), data });
    return { ok: true, prazoId };
  });

  app.get('/api/publicacoes/chamado', QUEM, async (ctx) => D.chamados.obter(ctx, idDe(ctx.q.get('id'))));
  app.post('/api/publicacoes/chamado-responder', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Resposta', { min: 2, max: 4000 });
    return { ok: true, etapa: await D.chamados.responder(ctx, id, texto) };
  });

  // ----- pastas aguardando distribuição -----
  app.post('/api/publicacoes/distribuir-pasta', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), advogadoId = String(idDe(ctx.corpo.advogadoId, 'Advogado'));
    await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
    const r = await D.transicao(ctx, id, 'distribuir', { advogadoId });
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // ----- prazos em atraso -----
  app.post('/api/publicacoes/prazo-transferir', QUEM, async (ctx) => {
    const p = await D.prazos.transferir(ctx, idDe(ctx.corpo.id), String(idDe(ctx.corpo.advogadoId, 'Advogado')));
    return { ok: true, advogado: p.advogado_nome || '' };
  });
  app.post('/api/publicacoes/prazo-urgente', QUEM, async (ctx) => {
    const p = await D.prazos.priorizar(ctx, idDe(ctx.corpo.id), 'P1');
    return { ok: true, prioridade: p.prioridade };
  });

  // ----- consultas dos advogados -----
  app.post('/api/publicacoes/consulta-responder', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Resposta', { min: 2, max: 4000 });
    return { ok: true, status: D.consultas.responder(ctx, id, texto) };
  });
  app.post('/api/publicacoes/consulta-validar', QUEM, async (ctx) => ({ ok: true, status: D.consultas.validar(ctx, idDe(ctx.corpo.id)) }));

  // ----- avisos de prioridade (D.avisos): para a equipe ou para um advogado -----
  // Daqui só sai aviso para a equipe ou para um advogado ativo (o domínio aceita qualquer colaborador ativo), com 5 caracteres
  // ou mais. Gravar, encerrar, o 404 e o 409 são do domínio, com a auditoria dele; a do módulo fica junto, na mesma transação.
  app.post('/api/publicacoes/aviso', QUEM, async (ctx) => {
    const texto = D.texto(ctx.corpo.texto, 'Aviso', { min: 5, max: 500 }), db = ctx.db;
    let alvo = 'equipe';
    if (ctx.corpo.alvo !== 'equipe' && !vazio(ctx.corpo.alvo)) {
      alvo = String(idDe(ctx.corpo.alvo, 'Para'));
      if (!db.get(`SELECT 1 AS ok FROM colaboradores WHERE bitrix_id = ? AND ${D.EH_ADVOGADO} AND ativo = 1`, alvo)) throw new Erro(400, 'Para: escolha a equipe ou um advogado ativo.');
    }
    const id = db.tx(() => {
      const novo = D.avisos.criar(ctx, { alvo, texto });
      ctx.auditar('publicacoes.aviso', `aviso:${novo}`, { alvo, texto });
      return novo;
    });
    return { ok: true, id };
  });
  app.post('/api/publicacoes/aviso-encerrar', QUEM, async (ctx) => {
    const id = idDe(ctx.corpo.id);
    ctx.db.tx(() => {
      D.avisos.encerrar(ctx, id);
      ctx.auditar('publicacoes.aviso-encerrar', `aviso:${id}`, null);
    });
    return { ok: true };
  });

  // Selo do menu: o que espera a coordenação nesta tela — publicações na caixa e pastas livres. Toda tela aberta pede os selos de
  // tempos em tempos: só a contagem (bx.contar: o total da 1ª página, só com o ID), guardada SELO_MS para todos (D.guardado; o
  // número não depende de quem pede) e descartada quando o CRM grava no Bitrix24.
  app.selo('publicacoes', QUEM, async (ctx) => D.guardado(ctx, 'selo:publicacoes', SELO_MS, async () => {
    const bx = ctx.bx;
    const [pubs, pastas] = await Promise.all([bx.contar(PUB, { STAGE_ID: await bx.etapa(PUB, PENDENTE) }), bx.contar(IND, { STAGE_ID: await bx.etapa(IND, DISTRIBUIR) })]);
    return pubs + pastas;
  }));

  // Distribuição automática das pastas (página 24): só com o parâmetro ligado, em dia útil, das 7h de Brasília em diante, e só
  // as pastas que estão livres desde antes de hoje — cada uma para o advogado ativo de menor carga. Rodar de novo não repete
  // nada: a pasta distribuída já saiu da etapa.
  app.rotina('publicacoes.distribuir', { cadaMin: 15 }, async (ctx) => {
    const feitas = [], bx = ctx.bx, hoje = ctx.hoje();
    if (D.param(ctx, 'auto_distribuir') !== true) return { motivo: 'desligada', feitas };
    if (!R.diaUtil(hoje) || horaBR(ctx.agora()) < HORA_DA_AUTOMACAO) return { motivo: 'fora do horário', feitas };
    const [livres, conferindo] = await Promise.all([bx.negocios(IND, { STAGE_ID: await bx.etapa(IND, DISTRIBUIR) }), emConferencia(bx)]);
    if (!livres.length) return { motivo: 'nada a distribuir', feitas };
    const c = await D.contexto(ctx, livres);
    const deAntes = livres.map((d) => { const caso = D.caso(c, d); return { id: caso.id, urgente: caso.urgente, desde: desdeDe(caso) }; }).filter((p) => diaBR(p.desde) < hoje);
    for (const p of planoDasPastas(deAntes, advogadosComCarga(ctx, conferindo))) {
      if (!p.sugestao) return { motivo: 'sem advogado ativo', feitas };
      try {
        await D.transicao(ctx, p.id, 'distribuir', { advogadoId: p.sugestao.advogadoId });
      } catch (e) {
        if (e && (e.status === 409 || e.status === 404)) continue;        // alguém distribuiu enquanto a rotina rodava
        throw e;
      }
      feitas.push({ id: p.id, advogadoId: p.sugestao.advogadoId });
      await noHistorico(ctx, { casoId: p.id, tipo: 'sistema', titulo: 'Distribuição automática',
        texto: `A pasta estava livre desde ${br(diaBR(p.desde))}. Foi para ${p.sugestao.advogado}, o advogado ativo de menor carga (${p.sugestao.carga} em curso).` }, []);
    }
    return { motivo: '', feitas };
  });

  // Prazo "Dar andamento" automático (páginas 11 e 14: "Auto · Dar andamento", "Parados há 60+ dias · prazo criado"): só com
  // auto_andamento ligada e os dias do prazo definidos em Parâmetros. Cada processo ativo parado há parado_dias ou mais, com
  // advogado, ganha o prazo da rota manual (criarAndamento), marcado como automático, com data interna em dias_andamento
  // dias úteis. Um por caso: o caso que já teve um "Dar andamento" desde que parou (em aberto, cumprido ou cancelado por
  // alguém) não ganha outro, e rodar de novo não repete nada. O que a regra recusa (sem advogado, advogado que saiu) fica em
  // `pulados`, com o motivo, e a rodada segue.
  app.rotina('publicacoes.andamento', { cadaMin: 60 }, async (ctx) => {
    const criados = [], pulados = [], hoje = ctx.hoje();
    if (D.param(ctx, 'auto_andamento') !== true) return { motivo: 'desligada', criados, pulados };
    const dias = numero(ctx, 'dias_andamento'), paradoDias = numero(ctx, 'parado_dias');
    if (!dias) return { motivo: 'sem dias_andamento', criados, pulados };
    if (!paradoDias) return { motivo: 'sem parado_dias', criados, pulados };
    const data = R.somaUteis(hoje, dias);
    if (!noLimite(data, hoje)) return { motivo: 'dias_andamento passa de um ano', criados, pulados };
    const parados = await lerParados(ctx, hoje, paradoDias), andamentos = andamentosDos(ctx, parados.map((x) => x.id));
    for (const caso of parados) {
      if ((andamentos.get(caso.id) || []).some((p) => EM_CURSO.includes(p.status) || diaBR(p.criado_em) >= caso.ultimaMovimentacao)) continue;
      try {
        const prazoId = await criarAndamento(ctx, caso, { hoje, paradoDias, data, auto: true });
        criados.push({ casoId: caso.id, prazoId, advogadoId: caso.advogadoId });
      } catch (e) {
        if (!e || !(e.status >= 400 && e.status < 500)) throw e;          // o Bitrix24 fora do ar para a rodada; a próxima continua
        pulados.push({ casoId: caso.id, motivo: e.message });
      }
    }
    return { motivo: '', criados, pulados };
  });
};
module.exports.sugerir = sugerir;
