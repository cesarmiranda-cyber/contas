'use strict';
// CRM DEXSATA — módulo "pastas": #pastas (pastas dos clientes do funil Indicações) e #pasta/<casoId>/<seção> (Pasta do cliente,
// página 13 do PDF: resumo, prazos, documentos, histórico, IA Caroline, jurisprudências, processo, chamados da parceira,
// anotações internas e a conferência do advogado). Contrato: crm/ARQUITETURA.md.
// Toda rota que recebe o id de uma pasta passa por D.casoPorId com o módulo "indicacoes": advogado só alcança a pasta que é
// dele (para os outros, 404) e caso de outro funil não entra aqui.
const R = require('../../lib/regras');
const D = require('../dominio');
const IDS = require('../../bitrix/ids.json');
const { contato: { telefoneDe, emailDe } } = require('./cadastro');
const { Erro } = D;

const FUNIL = 'Indicações';
const SECOES = ['resumo', 'prazos', 'documentos', 'historico', 'ia', 'jurisprudencias', 'processo', 'chamados', 'anotacoes', 'conferir'];
// As ações "internas" da tabela (recuperar-orcamento: só pela decisão da recusa, em D.recusas) não passam pela pasta.
const TABELA = D.TRANSICOES[FUNIL], ACOES = Object.keys(TABELA).filter((a) => !TABELA[a].interna);
// Os perfis que a tabela de transições deixa agir em alguma etapa do funil ("advogado do caso" entra como advogado: se o
// caso é dele, quem confere é o domínio).
const QUEM_TRANSITA = [...new Set(ACOES.flatMap((a) => TABELA[a].quem.map((q) => (q.startsWith('advogado') ? 'advogado' : q))))].filter((p) => R.INTERNOS.includes(p));
// Conversa da IA e chamados da parceira: os perfis que o domínio atende e que têm esta tela.
const ATENDE = ['diretor', 'coord_adm', 'coord_tecnico', 'advogado'];
const DEVOLVE_PELOS_OUTROS = ['diretor', 'coord_adm', 'coord_tecnico'];
const EM_CURSO = ['aberto', 'com_supervisor'];
const PRIORIDADES = ['P1', 'P2', 'P3'];
// O que o escritório anexa pela pasta. Os termos aceitos são a prova do aceite da parceira (só o Portal grava) e
// "Documentos do cliente" é a categoria das pastas trabalhistas.
const ENVIO = D.CATEGORIAS_DRIVE.filter((c) => c !== 'Indicação e termos aceitos' && c !== 'Documentos do cliente');
const MAX_LISTA = 200, MAX_OUTROS = 50, MAX_ANOTACOES = 500;
// A mensagem da equipe para a parceira na conversa do caso (a que ela lê no Portal, em "Conversa", e responde por lá).
const TITULO_MSG = 'Mensagem para a parceira';

// ---------- entrada do navegador ----------
function idDe(v, rotulo = 'Identificador') {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, `${rotulo} inválido.`);
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}
const vazio = (v) => v === undefined || v === null || v === '';
const opcional = (v, lista, rotulo) => (vazio(v) ? '' : umDe(v, lista, rotulo));
function diaDe(v, rotulo, podeFaltar = false) {
  if (vazio(v)) {
    if (podeFaltar) return '';
    throw new Erro(400, `${rotulo}: informe a data.`);
  }
  if (typeof v !== 'string' || v.length !== 10 || D.dia(v) !== v) throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
// Os dados de uma transição: só as chaves que a tabela declara para a ação, e só valores simples. O que cada um tem de
// ser (texto com mínimo, dinheiro, número CNJ, advogado ativo) quem confere é D.transicao.
function dadosDe(acao, bruto) {
  if (bruto === undefined || bruto === null) return {};
  if (typeof bruto !== 'object' || Array.isArray(bruto)) throw new Erro(400, 'Dados da ação: formato inválido.');
  const dados = {};
  for (const chave of Object.keys(TABELA[acao].dados)) {
    const v = Object.hasOwn(bruto, chave) ? bruto[chave] : undefined;
    if (v === undefined || v === null) continue;
    const simples = typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 5000);
    if (!simples) throw new Erro(400, 'Dados da ação: valor inválido.');
    dados[chave] = v;
  }
  return dados;
}

// ---------- leitura ----------
const naPasta = (ctx, id) => D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: FUNIL });
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cnj = (d) => `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`;
const parceiraDe = (c) => c.empresa || (c.empresaId ? `Empresa ${c.empresaId}` : '');

// Quem pode receber pasta e prazo: colaborador ativo com perfil advogado ou com a marca "também atua como advogado(a)" (a mesma regra que o domínio confere ao gravar).
function advogadosAtivos(ctx) {
  return ctx.db.all(`SELECT bitrix_id, nome FROM colaboradores WHERE ${D.EH_ADVOGADO} AND ativo = 1 ORDER BY nome, bitrix_id`)
    .map((l) => ({ id: String(l.bitrix_id), nome: l.nome || `Usuário ${l.bitrix_id}` }));
}
// A carga de cada advogado, para quem distribui escolher: prazos em curso e, deles, os atrasados.
function advogadosComCarga(ctx) {
  const carga = new Map();
  for (const p of D.prazos.listar(ctx, { status: EM_CURSO })) {
    const c = carga.get(String(p.advogado_id)) || { abertos: 0, atrasados: 0 };
    c.abertos += 1;
    if (p.situacao === 'atrasado') c.atrasados += 1;
    carga.set(String(p.advogado_id), c);
  }
  return advogadosAtivos(ctx).map((a) => ({ ...a, ...(carga.get(a.id) || { abertos: 0, atrasados: 0 }) }));
}

const daLista = (c) => ({
  id: c.id, numero: c.numero, cliente: c.cliente, titulo: c.titulo, cpf: c.cpfMascarado, tese: c.tese, etapa: c.etapa, etapaTipo: c.etapaTipo,
  urgente: c.urgente, parceira: parceiraDe(c), advogado: c.advogado, processo: c.processo, entrada: c.enviadoEm || c.criadoEm,
  limiteProtocolo: c.protocoladoEm ? '' : c.limiteProtocolo, docs: c.docs,
});
// O CPF inteiro não vai ao navegador: a tela mostra o mascarado. O id da pasta no Drive também fica aqui.
const daPasta = (c) => ({
  id: c.id, numero: c.numero, titulo: c.titulo, cliente: c.cliente, cpf: c.cpfMascarado, telefone: c.telefone, email: c.email,
  tese: c.tese, defesa: c.defesa, origem: c.origem, etapa: c.etapa, etapaTipo: c.etapaTipo, urgente: c.urgente, resumo: c.resumo,
  parceira: parceiraDe(c), advogadoId: c.advogadoId, advogado: c.advogado,
  criadoEm: c.criadoEm, enviadoEm: c.enviadoEm, enviadoPor: c.enviadoPor, anuencia: c.anuencia,
  distribuidoEm: c.distribuidoEm, aceiteEm: c.aceiteEm, limiteProtocolo: c.limiteProtocolo, protocoladoEm: c.protocoladoEm,
  processo: c.processo, tribunal: c.tribunal, parteContraria: c.parteContraria, fase: c.fase, faseDetalhe: c.faseDetalhe, faseEm: c.faseEm,
  ultimaMovimentacao: c.ultimaMovimentacao, valorCausa: c.valorCausa, resultado: c.resultado, motivoEncerramento: c.motivoEncerramento,
  orcamento: c.orcamento, comOrcamento: D.COM_ORCAMENTO.includes(c.tese), defesaDados: c.defesa ? c.defesaDados : null, docs: c.docs,
});
const doPrazo = (p) => ({
  id: p.id, tipo: p.tipo, nivel: p.nivel, prioridade: p.prioridade, auto: !!p.auto, advogado: p.advogado_nome || '', dataInterna: p.data_interna || '',
  dataFatal: p.data_fatal || '', status: p.status, situacao: p.situacao, diasUteis: p.diasUteis, cumpridoEm: p.cumprido_em || '', protocolo: p.protocolo_nome || '',
});
const fim = (p) => p.cumpridoEm || p.dataInterna || '';
// Primeiro o que está em curso, pela data interna; depois o que já acabou, do mais recente para o mais antigo.
function prazosDaPasta(ctx, id) {
  if (!ctx.nivel('prazos')) return [];
  const todos = D.prazos.listar(ctx, { casoId: id }).map(doPrazo);
  const emCurso = todos.filter((p) => EM_CURSO.includes(p.status)), fechados = todos.filter((p) => !EM_CURSO.includes(p.status));
  return emCurso.concat(fechados.sort((a, b) => (fim(a) < fim(b) ? 1 : fim(a) > fim(b) ? -1 : b.id - a.id)));
}

// A conversa mais recente do caso (a lista do domínio já vem da mais nova para a mais antiga). Toda chamada a D.ia leva o
// negócio que naPasta acabou de ler ({ caso: d }): o advogado dono do caso no Bitrix24 alcança a conversa mesmo antes do
// primeiro prazo dele no caso. Quem é o dono, o domínio confere.
function conversaDaPasta(ctx, casoId, d) {
  let lista;
  // perfil que o domínio não atende nas conversas fica sem o bloco, em vez de perder a pasta inteira
  try { lista = D.ia.listar(ctx, { casoId }, { caso: d }); } catch (e) { if (e && e.status === 403) return null; throw e; }
  if (!lista.length) return null;
  const c = D.ia.conversa(ctx, lista[0].id, { caso: d }), minha = c.estado === 'humano' && c.assumida_por_id === String(ctx.u.id);
  return {
    id: c.id, iaNome: c.ia === 'fernanda' ? 'IA Fernanda' : 'IA Caroline', cliente: c.cliente || '', estado: c.estado, aguardaDesde: c.aguarda_desde || '',
    assumidaPorNome: c.assumida_por_nome || '', assumidaEm: c.assumida_em || '', minha,
    mensagens: c.mensagens.map((m) => ({ de: m.de, texto: m.texto, quando: m.quando || '' })),
    pode: {
      assumir: c.estado === 'ativa' || c.estado === 'aguarda_humano',
      devolver: c.estado === 'humano' && (minha || DEVOLVE_PELOS_OUTROS.includes(ctx.u.perfil)),
      responder: minha,
    },
  };
}
function conversaDestaPasta(ctx, casoId, d, conversaId) {
  if (Number(D.ia.conversa(ctx, conversaId, { caso: d }).caso_id) !== casoId) throw new Erro(404, 'Conversa não encontrada nesta pasta.');
}
async function chamadoDestaPasta(ctx, casoId, chamadoId) {
  const d = await ctx.bx.negocio(chamadoId, 'Chamados');
  if (Number(d[D.dx('CASO')]) !== casoId) throw new Erro(404, 'Chamado não encontrado nesta pasta.');
}

// O acervo é o mesmo para todas as pastas e ler as subpastas dele custa vários pedidos ao Bitrix24: quem guarda a lista é o
// domínio (D.acervo.listar, por alguns minutos, descartada quando o CRM envia ou apaga). Só a seção Jurisprudências lê o
// acervo; a contagem das outras seções usa o que já está guardado e, sem nada guardado, vai sem número ({ carregar: true }).
async function jurisprudenciasDaTese(ctx, tese, ler) {
  if (!ctx.nivel('acervo')) return null;                    // null = o perfil não tem o acervo
  try {
    const todas = await D.acervo.listar(ctx, 'Jurisprudências', { soGuardado: !ler });
    if (!todas) return { carregar: true };
    const itens = tese ? todas.filter((j) => j.categoria === tese) : [];
    return { total: itens.length, itens: itens.map((j) => ({ nome: j.nome, em: j.em || '' })) };
  } catch (e) {
    if (e && e.status === 403) return null;
    // O pedido desistiu no meio da leitura — quem pediu foi embora (499) ou o prazo do GET passou (503), o motivo do sinal do
    // pedido (crm/server.js): não é falha do acervo e segue sem linha aqui (o 503 já tem a dele no registro; o 499, nenhuma).
    if (e && ctx.sinal && ctx.sinal.aborted && e === ctx.sinal.reason) throw e;
    // A pasta abre mesmo com o acervo fora do ar: a tela diz que não deu para ler, em vez de mostrar zero.
    console.error(`${new Date().toISOString()} pastas: o acervo de jurisprudências não pôde ser lido — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
    return { indisponivel: true };
  }
}

// O que o aceite vai criar, para a conferência mostrar antes do clique. Quem grava (e decide) é D.transicao, na hora.
// diasDefinido: a diretoria gravou o número em Parâmetros; enquanto não grava vale o padrão, e a tela o mostra entre colchetes.
function previsaoDoAceite(ctx, caso) {
  const v = D.param(ctx, 'dias_protocolo'), dias = Number.isInteger(v) && v >= 0 ? v : null, diasDefinido = D.paramDefinido(ctx, 'dias_protocolo');
  const prazo = caso.defesa ? 'Contestação' : 'Petição inicial';
  if (dias === null) return { diasProtocolo: null, diasDefinido, limitePrevisto: '', prazoDoAceite: prazo };
  const limite = R.somaUteis(ctx.hoje(), dias), fatal = caso.defesa ? caso.defesaDados.prazoDefesa : '';
  const pelaDefesa = Boolean(fatal && fatal < limite);
  return { diasProtocolo: dias, diasDefinido, limitePrevisto: pelaDefesa ? fatal : limite, pelaDefesa, prazoDoAceite: prazo };
}
// O que os formulários das ações precisam, só para as ações que este usuário pode fazer agora.
async function apoioDasAcoes(ctx, caso, acoes, pode, secao) {
  const a = {};
  // Encerrar e reprovar perguntam se os prazos em curso e as diligências abertas do caso vão junto: só onde os botões aparecem.
  if ((acoes.includes('encerrar') || acoes.includes('reprovar')) && ['resumo', 'processo', 'conferir'].includes(secao)) {
    const diligencias = caso.empresaId ? await D.diligencias.listar(ctx, { casoId: caso.id }) : [];
    a.emAberto = {
      prazos: ctx.db.get("SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ? AND status IN ('aberto', 'com_supervisor')", caso.id).n,
      diligencias: diligencias.filter((g) => g.etapaTipo === 'A').length,
    };
  }
  if (acoes.includes('movimentar')) a.fases = ((await ctx.bx.dic()).listas.FASE || []).map((i) => i.nome);
  if (acoes.includes('distribuir') || acoes.includes('redistribuir') || (pode.prazo && !ctx.proprios('prazos'))) a.advogados = advogadosComCarga(ctx);
  if (acoes.includes('aceitar-pasta')) Object.assign(a, previsaoDoAceite(ctx, caso));
  return a;
}

// "Pasta única": os outros casos do mesmo contato, nos funis que a pessoa pode ver (advogado: só os dele).
async function outrosCasos(ctx, caso) {
  if (!caso.contatoId) return [];
  const ler = (funil, modulo) => D.casos(ctx, { funil, filtro: { CONTACT_ID: caso.contatoId }, modulo, max: MAX_OUTROS });
  const [indicacoes, trabalhistas] = await Promise.all([ler(FUNIL, 'indicacoes'), ctx.nivel('leads') ? ler('Trabalhista', 'leads') : []]);
  return indicacoes.concat(trabalhistas).filter((c) => !(c.id === caso.id && c.funil === caso.funil)).sort((a, b) => b.id - a.id)
    .map((c) => ({ id: c.id, funil: c.funil, numero: c.numero, tese: c.tese || (c.trabalhista ? 'Trabalhista' : ''), etapa: c.etapa, etapaTipo: c.etapaTipo, advogado: c.advogado }));
}

// O histórico usa o negócio que naPasta já leu (d): o caso não é lido de novo, e quem vê continua conferido pelo domínio.
const eventosDe = async (ctx, id, d) => (await D.historico.doCaso(ctx, id, { funil: FUNIL, negocio: d }))
  .map((e) => ({ quando: e.quando, tipo: e.tipo, titulo: e.titulo, texto: e.texto, quem: e.quem, origem: e.origem, paraParceira: e.paraParceira }));
const daDiligencia = (g) => ({
  id: g.id, titulo: g.titulo, etapa: g.etapa, etapaTipo: g.etapaTipo, coluna: g.coluna, criadoEm: g.criadoEm, pedido: g.pedido,
  itens: g.itens.map((i) => ({ n: i.n, nome: i.nome, arquivo: i.arquivo, tamanho: i.tamanho, em: i.em })),
  vence: g.vence, fatal: g.fatal, cienciaEm: g.cienciaEm, conclusao: g.conclusao, decisao: g.decisao, maisPrazo: g.maisPrazo,
});
const doChamado = (c) => ({
  id: c.id, numero: c.numero, assunto: c.assunto, destino: c.destino, etapa: c.etapa, etapaTipo: c.etapaTipo, abertoEm: c.abertoEm, abertoPor: c.abertoPor,
  primeiraResposta: c.primeiraResposta, responsavel: c.responsavel,
});
// O checklist só precisa dos nomes das listas: contexto sem negócio nenhum não faz pedido novo ao Bitrix24.
async function documentosDe(x) {
  const [c, arquivos] = await Promise.all([D.contexto(x.ctx, []), x.arquivos]);
  return {
    checklist: D.checklist(c, x.d).map((i) => ({ n: i.n, nome: i.nome, situacao: i.situacao, arquivos: i.arquivos, justificativa: i.justificativa })),
    arquivos, envio: x.pode.editar ? ENVIO : [],
  };
}

// O que cada seção busca além do que toda abertura da pasta traz.
const SECAO = {
  async historico(x) {
    const historico = await eventosDe(x.ctx, x.id, x.d);
    // a conversa do caso com a parceira: as mensagens que ela escreveu no Portal e as que a DEXSATA marcou para ela. Se a última é
    // dela, a parceira está esperando resposta (a tela mostra o aviso junto do formulário "Mensagem para a parceira").
    // O histórico ordena pelo segundo (o Bitrix24 grava o comentário sem os milésimos) e, no mesmo segundo, põe o evento do CRM
    // antes da conversa. Aqui vale a hora inteira: a resposta gravada pelo CRM no mesmo segundo da mensagem dela vem depois.
    const ms = (e) => Date.parse(e.quando) || 0;
    const conversa = historico.filter((e) => e.origem === 'parceira' || e.paraParceira).map((e, i) => [e, i])
      .sort((a, b) => ms(a[0]) - ms(b[0]) || a[1] - b[1]).map(([e]) => e);
    const ultima = conversa[conversa.length - 1] || null;
    return {
      historico,
      conversaParceira: {
        comParceira: !!x.caso.empresaId, total: conversa.length, aguarda: !!ultima && ultima.origem === 'parceira',
        ultima: ultima ? { quem: ultima.quem, quando: ultima.quando, texto: String(ultima.texto || ultima.titulo || '').slice(0, 300), daParceira: ultima.origem === 'parceira' } : null,
      },
    };
  },
  resumo: async (x) => ({ outros: await outrosCasos(x.ctx, x.caso) }),
  prazos: async (x) => ({ diligencias: (await D.diligencias.listar(x.ctx, { casoId: x.id })).map(daDiligencia), tiposPrazo: x.pode.prazo ? Object.keys(R.TIPOS_PRAZO) : [] }),
  documentos: documentosDe,
  conferir: documentosDe,
  processo: async (x) => ({ movimentacoes: (await eventosDe(x.ctx, x.id, x.d)).filter((e) => e.tipo === 'processo') }),
  async chamados(x) {
    const lista = await D.chamados.listar(x.ctx, { casoId: x.id });
    // os que ainda esperam resposta ou solução vêm primeiro
    lista.sort((a, b) => (a.etapaTipo === 'A' ? 0 : 1) - (b.etapaTipo === 'A' ? 0 : 1) || b.id - a.id);
    const escolhido = lista.find((c) => c.id === x.chamado) || lista[0] || null;
    const aberto = escolhido ? await D.chamados.obter(x.ctx, escolhido.id) : null;
    return {
      chamados: lista.map(doChamado),
      chamado: aberto && { ...doChamado(aberto.chamado), emAberto: aberto.chamado.etapaTipo === 'A', conversa: aberto.conversa.map((m) => ({ de: m.de, quem: m.quem, texto: m.texto, quando: m.quando || '' })) },
    };
  },
  anotacoes: async (x) => ({
    anotacoes: x.ctx.db.all("SELECT quando, quem_nome, texto FROM eventos WHERE caso_id = ? AND tipo = 'anotacao' ORDER BY id DESC LIMIT ?", x.id, MAX_ANOTACOES)
      .map((e) => ({ quando: e.quando || '', quem: e.quem_nome || '', texto: e.texto || '' })),
  }),
  ia: async () => ({}),
  jurisprudencias: async () => ({}),
};

module.exports = (app) => {
  // A lista de #pastas. Etapa, tese, advogado e parceira são filtrados no Bitrix24; a busca também (nome no título do
  // negócio, número do caso, número do processo, ou o CPF completo pelo contato). As em andamento vêm primeiro, das mais novas para as mais antigas.
  app.get('/api/pastas/lista', { modulo: 'indicacoes' }, (ctx) => D.juntos(ctx, async () => {
    const bx = ctx.bx, q = ctx.q, dic = await bx.dic(), proprios = ctx.proprios('indicacoes');
    const etapas = dic.etapas[FUNIL].map((e) => e.nome), teses = (dic.listas.TESE || []).map((i) => i.nome).filter((n) => n !== 'Trabalhista');
    const f = {
      busca: D.texto(q.get('busca'), 'Busca', { max: 80, linha: true }),
      etapa: opcional(q.get('etapa'), etapas, 'Etapa'), tese: opcional(q.get('tese'), teses, 'Tese'),
      // advogado só vê as pastas dele: o filtro por advogado não existe para ele (D.casos põe o dono no lugar)
      advogado: vazio(q.get('advogado')) || proprios ? '' : String(idDe(q.get('advogado'), 'Advogado')),
      parceira: vazio(q.get('parceira')) ? 0 : idDe(q.get('parceira'), 'Parceira'),
    };
    if (f.busca && D.oQueSeLe(f.busca).length < 2) throw new Erro(400, 'Busca: escreva pelo menos 2 caracteres.');
    const filtro = {};
    if (f.etapa) filtro.STAGE_ID = await bx.etapa(FUNIL, f.etapa);
    if (f.tese) filtro[D.dx('TESE')] = await bx.lista('TESE', f.tese);
    if (f.advogado) filtro[D.dx('ADVOGADO')] = f.advogado;
    if (f.parceira) filtro.COMPANY_ID = f.parceira;
    const ler = (extra) => D.casos(ctx, { funil: FUNIL, filtro: { ...filtro, ...extra }, modulo: 'indicacoes', max: MAX_LISTA });

    const digitos = f.busca.replace(/\D/g, '');
    async function achar() {
      if (!f.busca) return [await ler({})];
      if (digitos.length === 11 && /^[\d.\s-]+$/.test(f.busca)) {
        // CPF completo: a pasta é do contato, e é por ele que os casos são achados (o CPF não está no negócio).
        const contato = await bx.contatoPorDoc(digitos);
        return contato ? [await ler({ CONTACT_ID: contato.id })] : [];
      }
      // o processo fica gravado com a máscara do CNJ: quem digita só os 20 dígitos acha do mesmo jeito
      const processo = digitos.length === 20 && digitos === f.busca ? cnj(digitos) : f.busca;
      return Promise.all([ler({ '%TITLE': f.busca }), ler({ [`%${D.dx('NUMERO')}`]: f.busca }), ler({ [`%${D.dx('PROCESSO')}`]: processo })]);
    }
    const [achados, parceiras] = await Promise.all([achar(), bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira })]);

    const porId = new Map();
    for (const lista of achados) for (const c of lista) porId.set(c.id, c);
    let casos = [...porId.values()];
    if (f.busca && achados.length > 1) {
      // Confere aqui o que o Bitrix24 devolveu: se ele ignorar uma das condições de "contém", a lista não ganha linha errada.
      const alvo = semAcento(f.busca);
      casos = casos.filter((c) => semAcento(`${c.cliente} ${c.titulo} ${c.numero} ${c.processo}`).includes(alvo)
        || (digitos.length >= 4 && `${R.soDigitos(c.numero)} ${R.soDigitos(c.processo)}`.includes(digitos)));
    }
    // As em andamento primeiro (é com elas que se trabalha); em cada grupo, da entrada mais recente para a mais antiga.
    // "Cliente respondeu NÃO" é etapa de perda no funil, mas o pedido fica pendente até o cliente esclarecer (ARQUITETURA, seção 4).
    const parada = (c) => (c.etapaTipo === 'A' || c.etapa === 'Cliente respondeu NÃO' ? 0 : 1);
    const entrada = (c) => c.enviadoEm || c.criadoEm || '';
    casos.sort((a, b) => parada(a) - parada(b) || (entrada(a) < entrada(b) ? 1 : entrada(a) > entrada(b) ? -1 : b.id - a.id));
    return {
      filtros: f, maximo: MAX_LISTA, cortado: achados.some((l) => l.length >= MAX_LISTA),
      opcoes: { etapas, teses, advogados: proprios ? null : advogadosAtivos(ctx), parceiras: parceiras.map((e) => ({ id: e.id, nome: e.nome })) },
      itens: casos.slice(0, MAX_LISTA).map(daLista),
    };
  }));

  // Tudo o que a pasta aberta mostra, numa chamada só: o caso, as ações desta pessoa nesta etapa, os prazos, a conversa da
  // IA e a seção pedida. base=0: a tela já tem a contagem dos documentos e das jurisprudências e não precisa lê-las de novo.
  app.get('/api/pastas/abrir', { modulo: 'indicacoes' }, async (ctx) => {
    const q = ctx.q, id = idDe(q.get('id')), secao = vazio(q.get('secao')) ? 'historico' : umDe(q.get('secao'), SECOES, 'Seção');
    const chamado = vazio(q.get('chamado')) ? 0 : idDe(q.get('chamado'), 'Chamado'), comBase = q.get('base') !== '0';
    let lido;
    try { lido = await naPasta(ctx, id); } catch (e) {
      if (!e || e.status !== 404 || !ctx.nivel('leads')) throw e;
      // O id pode ser de uma pasta trabalhista: a tela dela é outra. Só fica sabendo disso quem pode vê-la lá.
      await D.casoPorId(ctx, id, { modulo: 'leads', funil: 'Trabalhista' });
      return { trabalhista: true, id };
    }
    const { d, caso } = lido, perfil = ctx.u.perfil;
    const acoes = D.acoesPossiveis(ctx, caso);
    const pode = {
      editar: R.pode(perfil, 'indicacoes', 'editar'),
      prazo: R.pode(perfil, 'prazos', 'editar') && (!ctx.proprios('prazos') || caso.advogadoId === String(ctx.u.id)),
      diligencia: R.pode(perfil, 'indicacoes', 'editar') && !!caso.empresaId,
      mensagem: ATENDE.includes(perfil) && !!caso.empresaId, contato: ATENDE.includes(perfil) && !!caso.contatoId,
    };
    const arquivos = comBase || secao === 'documentos' || secao === 'conferir' ? D.arquivos.listar(ctx, d) : null;
    const [lista, jurisprudencias, apoio, parte] = await Promise.all([
      arquivos,
      comBase || secao === 'jurisprudencias' ? jurisprudenciasDaTese(ctx, caso.tese, secao === 'jurisprudencias') : undefined,
      apoioDasAcoes(ctx, caso, acoes, pode, secao),
      SECAO[secao]({ ctx, id, d, caso, pode, chamado, arquivos }),
    ]);
    const prazos = prazosDaPasta(ctx, id), emCurso = prazos.find((p) => EM_CURSO.includes(p.status));
    return {
      id, secao, caso: daPasta(caso), acoes, pode, apoio,
      prazos, prazoEmCurso: emCurso ? { id: emCurso.id, tipo: emCurso.tipo } : null,
      ia: conversaDaPasta(ctx, id, d),
      // contagem para o menu da pasta; os arquivos em si só vão nas seções Documentos e Conferir
      documentos: lista ? { total: lista.reduce((n, c) => n + c.arquivos.length, 0), categorias: lista.map((c) => ({ categoria: c.categoria, total: c.arquivos.length })) } : undefined,
      jurisprudencias: jurisprudencias === undefined || secao === 'jurisprudencias' || !jurisprudencias || jurisprudencias.indisponivel || jurisprudencias.carregar
        ? jurisprudencias : { total: jurisprudencias.total },
      ...parte,
    };
  });

  // Arquivo da pasta (checklist ou categoria do Drive): só sai o que está debaixo da pasta deste caso.
  app.get('/api/pastas/arquivo', { modulo: 'indicacoes' }, async (ctx) => {
    const id = idDe(ctx.q.get('id')), arquivo = idDe(ctx.q.get('arquivo'), 'Arquivo');
    const { d } = await naPasta(ctx, id);
    const a = await D.arquivos.baixar(ctx, d, arquivo);
    return { arquivo: { nome: a.nome, bytes: a.bytes } };
  });
  // Documento que a parceira entregou numa diligência deste caso (o id do arquivo nunca vai ao navegador: vale o número do item).
  app.get('/api/pastas/diligencia-arquivo', { modulo: 'indicacoes' }, async (ctx) => {
    const id = idDe(ctx.q.get('id')), diligencia = idDe(ctx.q.get('diligencia'), 'Diligência'), n = idDe(ctx.q.get('n'), 'Item');
    await naPasta(ctx, id);
    const g = await ctx.bx.negocio(diligencia, 'Diligências da parceira');
    if (Number(g[D.dx('CASO')]) !== id) throw new Erro(404, 'Diligência não encontrada nesta pasta.');
    const a = await D.diligencias.arquivo(ctx, diligencia, n);
    return { arquivo: { nome: a.nome, bytes: a.bytes } };
  });

  // As ações da pasta. Quem pode, de qual etapa e com quais dados, quem decide é a tabela de transições do domínio.
  app.post('/api/pastas/transicao', { perfis: QUEM_TRANSITA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), acao = umDe(ctx.corpo.acao, ACOES, 'Ação'), dados = dadosDe(acao, ctx.corpo.dados);
    await naPasta(ctx, id);
    const r = await D.transicao(ctx, id, acao, dados);
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // Telefone ou e-mail errado no cadastro do cliente: o corrigido passa a ser o principal, na ficha do contato (vale para todos os
  // casos dele). O histórico diz o que mudou sem repetir o dado: só o final do telefone.
  app.post('/api/pastas/contato', { perfis: ATENDE }, async (ctx) => {
    const c = ctx.corpo, id = idDe(c.id), telefone = vazio(c.telefone) ? '' : telefoneDe(c.telefone), email = vazio(c.email) ? '' : emailDe(c.email);
    if (!telefone && !email) throw new Erro(400, 'Informe o telefone ou o e-mail corrigido.');
    const { caso } = await naPasta(ctx, id);
    if (!caso.contatoId) throw new Erro(409, 'Este caso não tem cliente cadastrado.');
    return D.umPorVez(`contato:${caso.contatoId}`, async () => {
      const mudou = await ctx.bx.corrigirContato(caso.contatoId, { telefone, email });
      if (!mudou.telefone && !mudou.email) return { ok: true, mudou: false };
      const texto = [mudou.telefone ? `telefone com final ${telefone.slice(-4)}` : '', mudou.email ? 'e-mail' : ''].filter(Boolean).join(' e ');
      ctx.auditar('pastas.contato', `contato:${caso.contatoId}`, { caso: id, telefone: !!mudou.telefone, email: !!mudou.email });
      const avisos = [];
      try { await D.historico.registrar(ctx, { casoId: id, funil: FUNIL, tipo: 'cliente', titulo: 'Contato do cliente corrigido', texto: `Corrigido: ${texto}.` }); } catch (e) {
        avisos.push('O contato foi corrigido, mas o registro no histórico não foi gravado.');
        console.error(`${new Date().toISOString()} pastas: histórico da correção do contato do caso ${id} não foi gravado — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
      }
      return { ok: true, mudou: true, avisos };
    });
  });

  app.post('/api/pastas/prazo-novo', { modulo: 'prazos', acao: 'editar' }, async (ctx) => {
    const c = ctx.corpo, id = idDe(c.id);
    const dados = {
      casoId: id, funil: FUNIL, tipo: umDe(c.tipo, Object.keys(R.TIPOS_PRAZO), 'Tipo do prazo'), prioridade: opcional(c.prioridade, PRIORIDADES, 'Prioridade') || undefined,
      advogadoId: vazio(c.advogadoId) ? undefined : String(idDe(c.advogadoId, 'Advogado')),
      dataInterna: diaDe(c.dataInterna, 'Data interna'), dataFatal: diaDe(c.dataFatal, 'Prazo fatal', true) || undefined,
    };
    await naPasta(ctx, id);
    return { ok: true, prazo: await D.prazos.criar(ctx, dados) };
  });

  // "Criar prazo para parceira": a diligência nasce no Portal dela, em "Novo · dar ciência".
  app.post('/api/pastas/diligencia-nova', { modulo: 'indicacoes', acao: 'editar' }, async (ctx) => {
    const c = ctx.corpo, id = idDe(c.id);
    if (!vazio(c.itens) && (!Array.isArray(c.itens) || c.itens.length > 20 || c.itens.some((i) => typeof i !== 'string'))) throw new Erro(400, 'Itens: no máximo 20, um por linha.');
    const dados = {
      casoId: id, titulo: D.texto(c.titulo, 'Título', { min: 5, max: 160, linha: true }), pedido: D.texto(c.pedido, 'Pedido', { min: 10, max: 4000 }),
      itens: (c.itens || []).map((i) => i.trim()).filter(Boolean), vence: diaDe(c.vence, 'Vencimento'), prazoFatal: diaDe(c.prazoFatal, 'Prazo fatal', true),
    };
    await naPasta(ctx, id);
    return { ok: true, diligencia: await D.diligencias.criar(ctx, dados) };
  });

  app.post('/api/pastas/enviar', { modulo: 'indicacoes', acao: 'editar', corpoMax: 14_500_000 }, async (ctx) => {
    const c = ctx.corpo, id = idDe(c.id), categoria = umDe(c.categoria, ENVIO, 'Categoria');
    if (typeof c.nome !== 'string' || typeof c.base64 !== 'string' || !c.nome.trim() || !c.base64) throw new Erro(400, 'Anexe o arquivo.');
    const { d } = await naPasta(ctx, id);
    // O domínio confere o arquivo (PDF; Word só em "Peças do escritório"), registra "Documento anexado" no histórico e audita.
    const a = await D.arquivos.enviar(ctx, d, categoria, c.nome, c.base64);
    return { ok: true, arquivo: { id: a.id, nome: a.nome } };
  });

  // Anotação interna: evento do caso com a cópia interna na linha do tempo — nunca com a marca que o Portal mostra à parceira.
  app.post('/api/pastas/anotar', { modulo: 'indicacoes', acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Anotação', { min: 3, max: 4000 });
    await naPasta(ctx, id);
    const evento = await D.historico.registrar(ctx, { casoId: id, funil: FUNIL, tipo: 'anotacao', titulo: 'Anotação interna', texto });
    ctx.auditar('pastas.anotar', `caso:${id}`, { evento });
    return { ok: true };
  });

  // Conversa da IA Caroline deste caso. Só grava no banco do CRM: sem o WhatsApp conectado, nada chega ao cliente.
  // O negócio lido por naPasta vai junto ({ caso: d }), como na abertura da pasta.
  app.post('/api/pastas/ia-assumir', { perfis: ATENDE }, async (ctx) => {
    const id = idDe(ctx.corpo.id), conversa = idDe(ctx.corpo.conversa, 'Conversa');
    const { d } = await naPasta(ctx, id);
    conversaDestaPasta(ctx, id, d, conversa);
    return { ok: true, estado: D.ia.assumir(ctx, conversa, { caso: d }) };
  });
  app.post('/api/pastas/ia-devolver', { perfis: ATENDE }, async (ctx) => {
    const id = idDe(ctx.corpo.id), conversa = idDe(ctx.corpo.conversa, 'Conversa');
    const { d } = await naPasta(ctx, id);
    conversaDestaPasta(ctx, id, d, conversa);
    return { ok: true, estado: D.ia.devolver(ctx, conversa, { caso: d }) };
  });
  app.post('/api/pastas/ia-responder', { perfis: ATENDE }, async (ctx) => {
    const id = idDe(ctx.corpo.id), conversa = idDe(ctx.corpo.conversa, 'Conversa'), texto = D.texto(ctx.corpo.texto, 'Resposta', { min: 1, max: 4000 });
    const { d } = await naPasta(ctx, id);
    conversaDestaPasta(ctx, id, d, conversa);
    // enviada: false — a resposta fica no banco e no histórico; nada chega ao cliente sem o WhatsApp ligado ao CRM
    return { ok: true, mensagem: D.ia.responder(ctx, conversa, texto, { caso: d }), enviada: false };
  });

  // Mensagem para a parceira na conversa do caso: é como a equipe responde ao que ela escreveu no caso pelo Portal ("Conversa"),
  // ou avisa algo do caso. Vai com a marca que o Portal mostra (D.historico.registrar com paraParceira), entra no histórico e na
  // auditoria. Uma de cada vez por caso, com a mesma trava do aviso à parceira de #anuencias e de #ia; a mesma mensagem de novo
  // em menos de D.REPETIDO_MS é o clique repetido (409).
  app.post('/api/pastas/mensagem-parceira', { perfis: ATENDE }, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Mensagem para a parceira', { min: 2, max: 4000 });
    return D.umPorVez(`parceira:${id}`, async () => {
      const { caso } = await naPasta(ctx, id);
      if (!caso.empresaId) throw new Erro(409, 'Este caso não tem empresa parceira: não há para quem enviar a mensagem pelo Portal.');
      if (D.historico.repetido(ctx, id, TITULO_MSG, texto)) throw new Erro(409, 'Esta mensagem já foi enviada à parceira há instantes. Atualize a tela.');
      const evento = await D.historico.registrar(ctx, { casoId: id, funil: FUNIL, tipo: 'parceira', titulo: TITULO_MSG, texto, paraParceira: true });
      ctx.auditar('pastas.mensagem-parceira', `caso:${id}`, { evento });
      return { ok: true };
    });
  });

  // Chamados que a parceira abriu sobre este caso: a resposta vai para ela, no Portal.
  app.post('/api/pastas/chamado-responder', { perfis: ATENDE }, async (ctx) => {
    const id = idDe(ctx.corpo.id), chamado = idDe(ctx.corpo.chamado, 'Chamado'), texto = D.texto(ctx.corpo.texto, 'Resposta', { min: 2, max: 4000 });
    await naPasta(ctx, id);
    await chamadoDestaPasta(ctx, id, chamado);
    return { ok: true, etapa: await D.chamados.responder(ctx, chamado, texto) };
  });
  app.post('/api/pastas/chamado-resolver', { perfis: ATENDE }, async (ctx) => {
    const id = idDe(ctx.corpo.id), chamado = idDe(ctx.corpo.chamado, 'Chamado');
    await naPasta(ctx, id);
    await chamadoDestaPasta(ctx, id, chamado);
    return { ok: true, etapa: await D.chamados.resolver(ctx, chamado) };
  });
};
