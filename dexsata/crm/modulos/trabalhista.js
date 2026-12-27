'use strict';
// CRM DEXSATA — módulo "trabalhista": #trabalhista (casos trabalhistas que a pessoa vê, com busca e filtro por etapa) e
// #trabalhista/<casoId>/<seção> (Pasta do cliente trabalhista, página 19 do layout). Contrato: crm/ARQUITETURA.md.
// Acesso pelo módulo "leads": advogado só nos casos dele (nos outros, 404). O que muda o caso passa pelo domínio
// (D.transicao, D.arquivos, D.prazos, D.ia, D.historico); o checklist é gravado no mesmo JSON que o Portal grava (seção 4).
const R = require('../../lib/regras');
const D = require('../dominio');
const { Erro } = D;

const FUNIL = 'Trabalhista', MODULO = 'leads';
const CATEGORIA = 'Documentos do cliente';
const ACORDO = 'Parcela de acordo';
const ITENS = R.checklist('trabalhista');
const FASES = Object.values(R.FASES_TRAB);
const RESULTADOS = { true: ['Com êxito', 'Acordo'], false: ['Sem êxito', 'Sem resultado'] };
// As transições da página: o comercial faz as do funil em #funil; aqui ficam as de quem está com a pasta.
const ACOES = ['devolver-comercial', 'conferir-iniciar', 'protocolar', 'movimentar', 'encerrar'];
// Um item com vários arquivos (holerites, provas) não cresce sem fim: o JSON do checklist mora num campo do negócio.
const MAX_ARQUIVOS_ITEM = 36;
const MAX_LISTA = 300, CORTE = 3000;
const ZIP_MAX_BYTES = 80 * 1024 * 1024, ZIP_MAX_ARQUIVOS = 120;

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
// O leitor do domínio: sem controle e sem as marcas de direção (U+202A–U+202E, U+2066–U+2069), que fariam a reclamada, o
// vínculo ou a justificativa aparecerem embaralhados para quem lê o caso; o mínimo conta só o que se lê.
const textoDe = D.texto;
const dataReal = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && D.dia(s) === s && s >= '2000-01-01' && s <= '2099-12-31';
function dataDe(v, rotulo, opcional = false) {
  if ((v === undefined || v === null || v === '') && opcional) return '';
  if (!dataReal(v)) throw new Erro(400, `${rotulo}: data inválida.`);
  return v;
}
// Dia e hora digitados no formulário ('AAAA-MM-DDTHH:MM', horário de Brasília): é o formato que bx.campos lê como Brasília.
function diaEHoraDe(v, rotulo) {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim()) : null;
  if (!m || !dataReal(m[1])) throw new Erro(400, `${rotulo}: informe o dia e a hora.`);
  return `${m[1]}T${m[2]}:${m[3]}`;
}
const br = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------- caso ----------
// 404 para quem não vê o caso (advogado que não é o dele, caso de outro funil): quem não pode ver não fica sabendo que existe.
const casoDaPasta = (ctx, id) => D.casoPorId(ctx, id, { modulo: MODULO, funil: FUNIL });
function exigeAberto(caso) {
  if (caso.etapaTipo !== 'A') throw new Erro(409, `Este caso está em "${caso.etapa}": a pasta não aceita mudanças.`);
}
// No trabalhista a fase do processo fica em FASEDET; antes do protocolo, a ação ainda não foi distribuída.
function faseDe(caso) {
  if (caso.faseDetalhe) return caso.faseDetalhe;
  return !caso.protocoladoEm && caso.etapa === 'Pasta com a advogada' ? R.FASES_TRAB.pendente : '';
}
// Acordos e repasses têm nível próprio: advogado e comercial só veem o acordo dos casos que são deles.
function podeVerAcordo(ctx, caso) {
  const n = ctx.nivel('acordos');
  if (!n) return false;
  if (n !== 'proprios') return true;
  const eu = String(ctx.u.id);
  return ctx.u.perfil === 'comercial' ? caso.comercialId === eu : caso.advogadoId === eu;
}
const advogadosAtivos = (ctx) => ctx.db.all(`SELECT bitrix_id AS id, nome FROM colaboradores WHERE ${D.EH_ADVOGADO} AND ativo = 1 ORDER BY nome`)
  .map((l) => ({ id: String(l.id), nome: l.nome || `Usuário ${l.id}` }));

// Uma mudança de checklist por caso de cada vez (neste processo): duas pessoas anexando juntas não apagam o anexo uma da outra,
// porque cada uma relê o negócio na sua vez.
const filas = new Map();
async function naVez(chave, fazer) {
  const minha = (filas.get(chave) || Promise.resolve()).then(() => fazer());
  const fim = minha.catch(() => {});
  filas.set(chave, fim);
  try { return await minha; } finally { if (filas.get(chave) === fim) filas.delete(chave); }
}

// O checklist como o Portal grava: só os itens resolvidos, { situacao, arquivos: [{ id, nome, tamanho, em }], justificativa }.
function paraGravar(itens) {
  const g = {};
  for (const i of itens) if (i.situacao !== 'pendente') g[i.item] = { situacao: i.situacao, arquivos: i.arquivos, justificativa: i.justificativa };
  return g;
}
// Relê o caso na hora, aplica a mudança e grava o JSON inteiro. mudar devolve { resposta, auditoria, falha }: a auditoria só
// entra depois de o Bitrix24 aceitar o JSON, e `falha` é o que a pessoa lê quando algo já foi feito antes (o PDF subiu) e a
// gravação do checklist falhou.
async function mudarChecklist(ctx, id, mudar) {
  const d = await ctx.bx.negocio(id, FUNIL);
  const itens = D.checklist(await D.contexto(ctx, [d]), d);
  const r = await mudar(itens, d);
  try {
    await ctx.bx.mudarNegocio(id, { [D.dx('CHECKLIST')]: JSON.stringify(paraGravar(itens)) });
  } catch (e) {
    if (!r.falha) throw e;
    console.error(`${new Date().toISOString()} trabalhista: o checklist do caso ${id} não foi gravado — ${String((e && e.message) || e).slice(0, 200)}`);
    throw new Erro(502, r.falha);
  }
  ctx.auditar('trabalhista.checklist', `caso:${id}`, r.auditoria);
  return r.resposta;
}
// O histórico vem depois da gravação no Bitrix24: se falhar, a mudança vale e a pessoa fica sabendo.
async function registrar(ctx, evento) {
  try { await D.historico.registrar(ctx, { funil: FUNIL, ...evento }); return []; } catch (e) {
    console.error(`${new Date().toISOString()} trabalhista: o histórico do caso ${evento.casoId} não foi gravado — ${String((e && e.message) || e).slice(0, 200)}`);
    return ['O registro no histórico do caso não foi gravado.'];
  }
}

// ---------- conversa da IA Fernanda ----------
// Tudo passa por D.ia, com o negócio que casoDaPasta acabou de ler ({ caso: d }): além de quem a fila já liga à conversa
// (prazo, follow-up, quem assumiu) e da coordenação, a advogada e o comercial donos do caso no Bitrix24 — a advogada que
// acabou de receber a pasta, ainda sem prazo nela, vê, assume e responde. Quem o domínio não liga à conversa não a recebe.
function conversaDoCaso(ctx, casoId, d) {
  let c = null;
  try {
    const lista = D.ia.listar(ctx, { ia: 'fernanda', casoId }, { caso: d });
    if (lista.length) c = D.ia.conversa(ctx, lista[0].id, { caso: d });
  } catch (e) { if (!e || (e.status !== 403 && e.status !== 404)) throw e; }
  if (!c) return null;
  const eu = String(ctx.u.id), minha = c.estado === 'humano' && c.assumida_por_id === eu;
  const gestor = ['diretor', 'coord_adm', 'coord_tecnico'].includes(ctx.u.perfil);
  let motivo = '';
  if (c.estado === 'encerrada') motivo = 'A IA Fernanda encerrou esta conversa ao terminar a qualificação: não há atendimento para assumir.';
  else if (c.estado === 'humano' && !minha) motivo = `Esta conversa já está com ${c.assumida_por_nome || 'outra pessoa'}.`;
  return {
    id: c.id, estado: c.estado, cliente: c.cliente || '', aguardaDesde: c.aguarda_desde || '', assumidaPorNome: c.assumida_por_nome || '', assumidaEm: c.assumida_em || '', minha,
    mensagens: c.mensagens.map((m) => ({ de: m.de, texto: m.texto, quando: m.quando || '' })),
    pode: {
      assumir: c.estado === 'ativa' || c.estado === 'aguarda_humano',
      devolver: c.estado === 'humano' && (minha || gestor),
      responder: minha,
    },
    motivo,
  };
}
// A conversa pedida tem de ser deste caso. Devolve o id dela e o negócio lido, que vai junto para D.ia ({ caso: d }).
async function conversaDaPasta(ctx, corpo) {
  const id = idDe(corpo.id, 'Caso'), conversa = idDe(corpo.conversa, 'Conversa');
  const { d } = await casoDaPasta(ctx, id);
  if (Number(D.ia.conversa(ctx, conversa, { caso: d }).caso_id) !== id) throw new Erro(404, 'Conversa não encontrada nesta pasta.');
  return { conversa, op: { caso: d } };
}

// ---------- arquivos ----------
const PDF = 'application/pdf';
function itemDe(v) {
  const i = ITENS.find((x) => x.item === v);
  if (typeof v !== 'string' || !i) throw new Erro(400, 'Documento: escolha um item do checklist.');
  return i;
}
// ---------- montagem das respostas ----------
function casoDaLista(caso) {
  return {
    id: caso.id, numero: caso.numero, cliente: caso.cliente || caso.titulo, etapa: caso.etapa, etapaTipo: caso.etapaTipo,
    pedidos: caso.trab.pedidos, reclamada: caso.trab.reclamada, campanha: caso.trab.campanha, advogado: caso.advogado, comercial: caso.comercial,
    docs: caso.docs, fase: faseDe(caso), limiteProtocolo: caso.limiteProtocolo, aceiteEm: caso.aceiteEm, protocoladoEm: caso.protocoladoEm, criadoEm: caso.criadoEm,
  };
}
function casoDaPastaResposta(caso) {
  return {
    id: caso.id, numero: caso.numero, cliente: caso.cliente || caso.titulo, cpfMascarado: caso.cpfMascarado, telefone: caso.telefone, email: caso.email,
    origem: caso.origem, etapa: caso.etapa, etapaTipo: caso.etapaTipo, resumo: caso.resumo, criadoEm: caso.criadoEm,
    advogadoId: caso.advogadoId, advogado: caso.advogado, comercialId: caso.comercialId, comercial: caso.comercial,
    trab: caso.trab, distribuidoEm: caso.distribuidoEm, aceiteEm: caso.aceiteEm, limiteProtocolo: caso.limiteProtocolo, protocoladoEm: caso.protocoladoEm,
    processo: caso.processo, tribunal: caso.tribunal, fase: faseDe(caso), faseEm: caso.faseEm, ultimaMovimentacao: caso.ultimaMovimentacao,
    resultado: caso.resultado, motivoEncerramento: caso.motivoEncerramento,
  };
}
const prazoDaPasta = (p) => ({
  id: p.id, tipo: p.tipo, nivel: p.nivel, prioridade: p.prioridade, auto: !!p.auto, advogado: p.advogado_nome || '', dataInterna: p.data_interna || '',
  dataFatal: p.data_fatal || '', status: p.status, situacao: p.situacao, diasUteis: p.diasUteis, revisao: p.revisao || '',
});

async function parcelasDoAcordo(ctx, c, id) {
  const brutas = await ctx.bx.negocios('Faturas', { [D.dx('CASO')]: id });
  const hoje = ctx.hoje(), aviso = D.param(ctx, 'fatura_aviso_dias');
  return brutas.map((f) => D.fatura(c, f)).filter((f) => f.tipo === ACORDO)
    .sort((a, b) => (a.vencimento || '9999').localeCompare(b.vencimento || '9999') || a.id - b.id)
    .map((f) => ({
      id: f.id, parcela: f.parcela, vencimento: f.vencimento, valor: f.valor, etapa: f.etapa, situacao: D.faturas.situacao(f, hoje, aviso),
      pagoEm: f.pagoEm, valorPago: f.valorPago, honorarios: f.honorarios, repasseValor: f.repasseValor, repasseEm: f.repasseEm,
    }));
}

// Dados de cada transição: só as chaves que ela usa, em tipos simples. O conteúdo (mínimos, CNJ, fase, data) o domínio confere.
function dadosDaAcao(acao, v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const texto = (k) => { const x = o[k]; if (x !== undefined && x !== null && typeof x !== 'string') throw new Erro(400, 'Dados da ação inválidos.'); return x || ''; };
  if (acao === 'devolver-comercial') return { motivo: texto('motivo') };
  if (acao === 'conferir-iniciar') return { limite: dataDe(o.limite, 'Limite de protocolo', true) };
  if (acao === 'protocolar') return { processo: texto('processo'), tribunal: texto('tribunal') };
  if (acao === 'movimentar') return { fase: umDe(o.fase, FASES, 'Fase'), detalhe: texto('detalhe') };
  if (typeof o.exito !== 'boolean') throw new Erro(400, 'Resultado: escolha com êxito ou sem êxito.');
  const resultado = o.resultado ? umDe(o.resultado, RESULTADOS[o.exito], 'Resultado') : '';
  return { exito: o.exito, resultado, motivo: texto('motivo') };
}

module.exports = (app) => {
  // #trabalhista — os casos do funil que a pessoa vê (advogado: só os dele), filtrados por etapa e por busca.
  app.get('/api/trabalhista/lista', { modulo: MODULO }, (ctx) => D.juntos(ctx, async () => {
    const busca = textoDe(ctx.q.get('busca'), 'Busca', { max: 80, linha: true });
    const pedida = ctx.q.get('etapa') || '';
    const doFunil = (await ctx.bx.dic()).etapas[FUNIL] || [];
    const etapas = doFunil.map((e) => ({ nome: e.nome, tipo: e.tipo }));
    if (pedida && !etapas.some((e) => e.nome === pedida)) throw new Erro(400, 'Etapa: escolha uma das opções.');
    // O Bitrix24 devolve do negócio mais novo para o mais antigo e cada leitura para em CORTE: os casos em andamento são lidos à
    // parte dos encerrados (os desqualificados só se acumulam), e o caso antigo que ainda anda não sai da lista nem da busca.
    const grupos = [doFunil.filter((e) => e.tipo === 'A'), doFunil.filter((e) => e.tipo !== 'A')];
    const lidos = await Promise.all(grupos.map((g) => (g.length ? D.casos(ctx, { funil: FUNIL, modulo: MODULO, filtro: { STAGE_ID: g.map((e) => e.id) }, max: CORTE }) : [])));
    const casos = lidos.flat();
    const termo = semAcento(busca), digitos = busca.replace(/\D/g, '');
    const acha = (c) => !termo || [c.cliente, c.titulo, c.numero, c.trab.reclamada, c.trab.campanha, c.advogado, c.comercial].some((t) => semAcento(t).includes(termo))
      || (digitos.length >= 3 && c.cpf.includes(digitos));
    const achados = casos.filter(acha);
    const ordem = new Map(etapas.map((e, i) => [e.nome, i]));
    const naEtapa = achados.filter((c) => !pedida || c.etapa === pedida)
      .sort((a, b) => (ordem.get(a.etapa) ?? 99) - (ordem.get(b.etapa) ?? 99) || String(b.criadoEm).localeCompare(String(a.criadoEm)) || b.id - a.id);
    return {
      filtro: { etapa: pedida, busca },
      proprios: ctx.proprios(MODULO),
      // uma das leituras bateu no teto: a lista e a busca alcançam os CORTE casos mais recentes de cada grupo
      cortado: lidos.some((l) => l.length >= CORTE), corte: CORTE,
      total: casos.length,
      encontrados: achados.length,
      etapas: etapas.map((e) => ({ ...e, total: achados.filter((c) => c.etapa === e.nome).length })),
      casos: naEtapa.slice(0, MAX_LISTA).map(casoDaLista),
      foraDaLista: Math.max(0, naEtapa.length - MAX_LISTA),
    };
  }));

  // #trabalhista/<id>/<seção> — tudo o que as seções da pasta mostram, numa chamada só.
  app.get('/api/trabalhista/pasta', { modulo: MODULO }, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Caso');
    const { d, caso } = await casoDaPasta(ctx, id);
    const verAcordo = podeVerAcordo(ctx, caso), verPrazos = !!ctx.nivel('prazos');
    // o histórico usa o negócio já lido: o caso não é lido duas vezes
    const [historico, arquivos, c, dic] = await Promise.all([
      D.historico.doCaso(ctx, id, { funil: FUNIL, negocio: d }), D.arquivos.listar(ctx, d), D.contexto(ctx, [d]), ctx.bx.dic(),
    ]);
    const parcelas = verAcordo ? await parcelasDoAcordo(ctx, c, id) : null;
    const itens = D.checklist(c, d);
    const doChecklist = new Set(itens.flatMap((i) => i.arquivos.map((a) => a.id)));
    const outros = arquivos.map((g) => ({ categoria: g.categoria, arquivos: g.arquivos.filter((a) => !doChecklist.has(a.id)) })).filter((g) => g.arquivos.length);
    const prazos = verPrazos ? D.prazos.listar(ctx, { casoId: id }).map(prazoDaPasta) : null;
    const editar = R.pode(ctx.u.perfil, MODULO, 'editar') && caso.etapaTipo === 'A';
    const diasTrab = D.param(ctx, 'dias_protocolo_trab');
    const dias = Number.isInteger(diasTrab) && diasTrab >= 0 ? diasTrab : null;
    const gestorDePrazos = ['diretor', 'coord_tecnico'].includes(ctx.u.perfil);
    return {
      caso: casoDaPastaResposta(verAcordo ? caso : { ...caso, trab: { ...caso.trab, acordo: { valor: 0, parcelas: 0, perc: 0 } } }),
      pode: {
        acoes: D.acoesPossiveis(ctx, caso).filter((a) => ACOES.includes(a)),
        editar,
        novoPrazo: R.pode(ctx.u.perfil, 'prazos', 'editar') && caso.etapaTipo === 'A',
        escolherAdvogado: gestorDePrazos,
        acervo: R.pode(ctx.u.perfil, 'acervo', 'ver'),
        acordos: !!ctx.nivel('acordos'),
      },
      parametros: { diasProtocoloTrab: dias, limiteCalculado: dias === null ? '' : R.somaUteis(ctx.hoje(), dias) },
      checklist: itens.map((i) => ({
        n: i.n, item: i.item, nome: i.nome, situacao: i.situacao, justificativa: i.justificativa, multiplo: i.multiplo,
        arquivos: i.arquivos.map((a, k) => ({ n: k, nome: a.nome, tamanho: a.tamanho, em: a.em })),
      })),
      docs: { total: itens.length, resolvidos: itens.filter((i) => i.situacao !== 'pendente').length },
      outrosArquivos: outros,
      conversa: conversaDoCaso(ctx, id, d),
      prazos,
      historico: historico.map((h) => ({ quando: h.quando, tipo: h.tipo, titulo: h.titulo, texto: h.texto, quem: h.quem })),
      acordo: verAcordo ? { ...caso.trab.acordo, parcelasLancadas: parcelas } : null,
      opcoes: {
        pedidos: ((dic.listas || {}).TIPOPED || []).map((i) => i.nome),
        fases: FASES, resultados: RESULTADOS, tipos: Object.keys(R.TIPOS_PRAZO),
        advogados: gestorDePrazos ? advogadosAtivos(ctx) : [],
      },
    };
  });

  // Transições de quem está com a pasta (página 19): devolver ao comercial, conferir e iniciar o prazo, protocolar, movimentar, encerrar.
  app.post('/api/trabalhista/acao', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Caso'), acao = umDe(ctx.corpo.acao, ACOES, 'Ação');
    const dados = dadosDaAcao(acao, ctx.corpo.dados);
    await casoDaPasta(ctx, id);
    const r = await D.transicao(ctx, id, acao, dados);
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // Dados da qualificação, à mão (enquanto a IA Fernanda não está ligada, ou para corrigir o que ela registrou).
  app.post('/api/trabalhista/qualificacao', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Caso');
    if (b.pedidos !== undefined && b.pedidos !== null && !Array.isArray(b.pedidos)) throw new Erro(400, 'Tipos de pedido: escolha na lista.');
    const pedidosBrutos = b.pedidos || [];
    if (pedidosBrutos.length > 10) throw new Erro(400, 'Tipos de pedido: escolha na lista.');
    const vinculo = textoDe(b.vinculo, 'Vínculo e cargo', { max: 160, linha: true });
    const periodo = textoDe(b.periodo, 'Período trabalhado', { max: 60, linha: true });
    const reclamada = textoDe(b.reclamada, 'Reclamada', { max: 160, linha: true });
    const nomes = (((await ctx.bx.dic()).listas || {}).TIPOPED || []).map((i) => i.nome);
    const pedidos = [...new Set(pedidosBrutos.map((p) => umDe(p, nomes, 'Tipos de pedido')))];
    // Na vez do caso e com o caso relido: o segundo envio igual (clique dobrado, duas abas) já encontra o dado gravado e não
    // repete a gravação nem o registro no histórico.
    return naVez(id, async () => {
      const { caso } = await casoDaPasta(ctx, id);
      exigeAberto(caso);
      const antes = caso.trab, mudou = [];
      if (pedidos.join('|') !== antes.pedidos.join('|')) mudou.push(`Pedidos: ${pedidos.join(', ') || '—'}`);
      if (vinculo !== antes.vinculo) mudou.push(`Vínculo: ${vinculo || '—'}`);
      if (periodo !== antes.periodo) mudou.push(`Período: ${periodo || '—'}`);
      if (reclamada !== antes.reclamada) mudou.push(`Reclamada: ${reclamada || '—'}`);
      if (!mudou.length) return { ok: true, mudou: false, avisos: [] };
      await ctx.bx.mudarNegocio(id, await ctx.bx.campos({ TIPOPED: pedidos, VINCULO: vinculo, PERIODO: periodo, RECLAMADA: reclamada }));
      const avisos = await registrar(ctx, { casoId: id, tipo: 'cliente', titulo: 'Dados da qualificação atualizados', texto: mudou.join('\n') });
      ctx.auditar('trabalhista.qualificacao', `caso:${id}`, { mudou });
      return { ok: true, mudou: true, avisos };
    });
  });

  // Dia e hora da reunião com o cliente (normalmente marcada pelo comercial quando o contrato é assinado).
  app.post('/api/trabalhista/reuniao', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const id = idDe(ctx.corpo.id, 'Caso'), quando = diaEHoraDe(ctx.corpo.quando, 'Reunião');
    return naVez(id, async () => {
      const { caso } = await casoDaPasta(ctx, id);
      exigeAberto(caso);
      // o mesmo horário que já está gravado (clique dobrado): nada a gravar nem a registrar
      if (caso.trab.reuniaoEm && Date.parse(caso.trab.reuniaoEm) === Date.parse(`${quando}:00-03:00`)) return { ok: true, mudou: false, avisos: [] };
      await ctx.bx.mudarNegocio(id, await ctx.bx.campos({ REUNIAOEM: quando }));
      const texto = `${br(quando.slice(0, 10))} às ${quando.slice(11, 16)}`;
      const avisos = await registrar(ctx, { casoId: id, tipo: 'cliente', titulo: caso.trab.reuniaoEm ? 'Reunião remarcada' : 'Reunião marcada', texto });
      ctx.auditar('trabalhista.reuniao', `caso:${id}`, { de: caso.trab.reuniaoEm || null, para: quando });
      return { ok: true, mudou: true, avisos };
    });
  });

  // Checklist trabalhista: PDF anexado vai para "Documentos do cliente", na pasta do caso; o item fica "enviado".
  app.post('/api/trabalhista/doc-enviar', { modulo: MODULO, acao: 'editar', corpoMax: 14_500_000 }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Caso'), item = itemDe(b.item);
    const a = b.arquivo && typeof b.arquivo === 'object' ? b.arquivo : {};
    const pdf = D.pdf(a.nome, a.base64);
    const { caso } = await casoDaPasta(ctx, id);
    exigeAberto(caso);
    return naVez(id, () => mudarChecklist(ctx, id, async (itens, d) => {
      const i = itens.find((x) => x.item === item.item);
      if (i.multiplo && i.arquivos.length >= MAX_ARQUIVOS_ITEM) throw new Erro(409, `"${i.nome}" já tem ${MAX_ARQUIVOS_ITEM} arquivos: junte os PDFs num só antes de anexar mais.`);
      const novo = await D.arquivos.enviar(ctx, d, CATEGORIA, `${String(i.n).padStart(2, '0')} - ${pdf.nome}`, pdf.base64);
      i.arquivos = i.multiplo ? [...i.arquivos, novo] : [novo];
      i.situacao = 'enviado';
      i.justificativa = '';
      return {
        resposta: { ok: true, item: i.item, arquivos: i.arquivos.length },
        auditoria: { item: i.item, situacao: 'enviado', arquivo: novo.id },
        falha: `O PDF "${novo.nome}" foi guardado na pasta do caso (aparece em "Outros arquivos da pasta"), mas o checklist não foi atualizado no Bitrix24: "${i.nome}" continua como estava. Tente anexar de novo em instantes.`,
      };
    }));
  });

  // Tira um arquivo de um item que aceita vários (holerites, provas). O arquivo continua na pasta do caso no Drive e aparece em
  // "Outros arquivos da pasta"; sem nenhum, o item volta a pendente. A tela manda a posição, o nome e quantos havia: se a lista
  // mudou nesse meio-tempo (outra pessoa, clique dobrado), 409 — nunca sai o arquivo errado.
  app.post('/api/trabalhista/doc-remover', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Caso'), item = itemDe(b.item);
    const n = /^\d{1,3}$/.test(String(b.n)) ? Number(b.n) : -1, total = Number(b.total);
    if (n < 0 || typeof b.nome !== 'string' || !Number.isInteger(total)) throw new Erro(400, 'Arquivo: identificador inválido.');
    if (!item.multiplo) throw new Erro(400, `"${item.nome}" aceita um arquivo só: troque o PDF ou marque "Não se aplica".`);
    const { caso } = await casoDaPasta(ctx, id);
    exigeAberto(caso);
    const r = await naVez(id, () => mudarChecklist(ctx, id, async (itens) => {
      const i = itens.find((x) => x.item === item.item), a = i.arquivos[n];
      if (!a || a.nome !== b.nome || i.arquivos.length !== total) throw new Erro(409, 'Os arquivos deste item mudaram: atualize a tela e tente de novo.');
      i.arquivos = i.arquivos.filter((_, k) => k !== n);
      if (!i.arquivos.length) i.situacao = 'pendente';
      return { resposta: { nome: i.nome, arquivo: a.nome, restam: i.arquivos.length }, auditoria: { item: i.item, situacao: i.situacao, removido: a.id, arquivo: a.nome } };
    }));
    const avisos = await registrar(ctx, { casoId: id, tipo: 'documento', titulo: 'Arquivo removido do checklist', texto: `${r.nome}: ${r.arquivo} (continua na pasta do caso)` });
    return { ok: true, restam: r.restam, avisos };
  });

  // "Não se aplica" com justificativa, ou desfazer (volta a pendente). Os arquivos que o item tinha continuam no Drive.
  app.post('/api/trabalhista/doc-situacao', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Caso'), item = itemDe(b.item), situacao = umDe(b.situacao, ['nao_aplica', 'pendente'], 'Situação');
    const justificativa = situacao === 'nao_aplica' ? textoDe(b.justificativa, 'Justificativa', { min: 10, max: 500, linha: true }) : '';
    const { caso } = await casoDaPasta(ctx, id);
    exigeAberto(caso);
    const r = await naVez(id, () => mudarChecklist(ctx, id, async (itens) => {
      const i = itens.find((x) => x.item === item.item);
      if (situacao === 'pendente' && i.situacao !== 'nao_aplica') throw new Erro(409, 'Só um item marcado como "não se aplica" volta a pendente.');
      i.situacao = situacao;
      i.arquivos = [];
      i.justificativa = justificativa;
      return { resposta: i, auditoria: { item: i.item, situacao } };
    }));
    const avisos = await registrar(ctx, situacao === 'nao_aplica'
      ? { casoId: id, tipo: 'documento', titulo: 'Documento marcado como "não se aplica"', texto: `${r.nome}: ${justificativa}` }
      : { casoId: id, tipo: 'documento', titulo: 'Documento voltou a pendente', texto: r.nome });
    return { ok: true, avisos };
  });

  // Um arquivo do checklist: o id sai do registro do caso, nunca do navegador.
  app.get('/api/trabalhista/doc', { modulo: MODULO }, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Caso'), item = itemDe(ctx.q.get('item'));
    const n = /^\d{1,3}$/.test(ctx.q.get('n') || '') ? Number(ctx.q.get('n')) : -1;
    if (n < 0) throw new Erro(400, 'Arquivo: identificador inválido.');
    const { d } = await casoDaPasta(ctx, id);
    const i = D.checklist(await D.contexto(ctx, [d]), d).find((x) => x.item === item.item), a = i.arquivos[n];
    if (!a || !a.id) throw new Erro(404, 'Arquivo não encontrado.');
    const f = await D.arquivos.baixar(ctx, d, a.id);
    return { arquivo: { nome: f.nome, tipo: PDF, bytes: f.bytes } };
  });

  // "Baixar todos em PDF": os PDFs do checklist juntos, num .zip sem compressão (PDF já vem comprimido). D.zip limpa os nomes,
  // numera os repetidos e põe nos arquivos a data e a hora de Brasília de agora.
  app.get('/api/trabalhista/docs-zip', { modulo: MODULO }, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Caso');
    const { d, caso } = await casoDaPasta(ctx, id);
    const itens = D.checklist(await D.contexto(ctx, [d]), d), lista = itens.flatMap((i) => i.arquivos.filter((a) => a.id));
    if (!lista.length) throw new Erro(404, 'Nenhum documento anexado ao checklist deste caso ainda.');
    if (lista.length > ZIP_MAX_ARQUIVOS) throw new Erro(413, 'São documentos demais para um arquivo só: baixe um por um na seção Documentos.');
    // memo: a subida pelas pastas até a do caso é a mesma para todos os arquivos (D.arquivos.baixar lê cada pasta uma vez só);
    // o registro do arquivo lido na conferência é o mesmo do download (sem um disk.file.get a mais por arquivo).
    const lidos = [], memo = new Map();
    let total = 0;
    for (let k = 0; k < lista.length; k += 4) {
      const lote = await Promise.all(lista.slice(k, k + 4).map((a) => D.arquivos.baixar(ctx, d, a.id, { memo })));
      for (const f of lote) {
        total += f.bytes.length;
        if (total > ZIP_MAX_BYTES) throw new Erro(413, 'Os documentos passam de 80 MB juntos: baixe um por um na seção Documentos.');
        lidos.push(f);
      }
    }
    // o nome que a limpeza esvazia (só barras, por exemplo) sai "documento.pdf"
    // em partes (D.zipPartes): os bytes baixados vão direto para a resposta, sem uma cópia juntada do tamanho do pacote
    const { partes } = D.zipPartes(lidos.map((f) => ({ nome: D.nomeArquivo(f.nome) ? f.nome : 'documento.pdf', bytes: f.bytes })), ctx.agora());
    return { arquivo: { nome: `${caso.numero} - documentos do cliente.zip`, tipo: 'application/zip', partes } };
  });

  // Outro arquivo da pasta do caso no Drive (protocolos, peças): o domínio confere que ele está debaixo da pasta deste caso.
  app.get('/api/trabalhista/arquivo', { modulo: MODULO }, async (ctx) => {
    const id = idDe(ctx.q.get('id'), 'Caso'), arquivo = idDe(ctx.q.get('arquivo'), 'Arquivo');
    const { d } = await casoDaPasta(ctx, id);
    const f = await D.arquivos.baixar(ctx, d, arquivo);
    // sem tipo: o servidor escolhe pela extensão, na lista fechada dele (o que não está nela sai como octet-stream)
    return { arquivo: { nome: f.nome, bytes: f.bytes } };
  });

  // Novo prazo do caso (funil Trabalhista). Quem cria e para quem é o domínio que decide (prazos: editar; advogado, só para si).
  app.post('/api/trabalhista/prazo-novo', { modulo: MODULO, acao: 'editar' }, async (ctx) => {
    const b = ctx.corpo, id = idDe(b.id, 'Caso');
    const tipo = umDe(b.tipo, Object.keys(R.TIPOS_PRAZO), 'Tipo do prazo');
    const prioridade = b.prioridade ? umDe(b.prioridade, ['P1', 'P2', 'P3'], 'Prioridade') : 'P2';
    const dataInterna = dataDe(b.dataInterna, 'Data interna'), dataFatal = dataDe(b.dataFatal, 'Prazo fatal', true);
    const advogadoId = b.advogadoId ? String(idDe(b.advogadoId, 'Advogado')) : '';
    const { caso } = await casoDaPasta(ctx, id);
    exigeAberto(caso);
    const prazoId = await D.prazos.criar(ctx, { casoId: id, funil: FUNIL, tipo, prioridade, advogadoId, dataInterna, dataFatal });
    return { ok: true, id: prazoId };
  });

  // Conversa da IA Fernanda: assumir pausa a IA; só quem assumiu responde. O domínio confere quem pode (D.ia, com o caso
  // conferido); aqui a regra de acesso é ver o módulo, como na fila de #ia, onde a coordenação administrativa também assume conversas.
  app.post('/api/trabalhista/ia-assumir', { modulo: MODULO, acao: 'ver' }, async (ctx) => {
    const { conversa, op } = await conversaDaPasta(ctx, ctx.corpo);
    return { ok: true, estado: D.ia.assumir(ctx, conversa, op) };
  });
  app.post('/api/trabalhista/ia-devolver', { modulo: MODULO, acao: 'ver' }, async (ctx) => {
    const { conversa, op } = await conversaDaPasta(ctx, ctx.corpo);
    return { ok: true, estado: D.ia.devolver(ctx, conversa, op) };
  });
  app.post('/api/trabalhista/ia-responder', { modulo: MODULO, acao: 'ver' }, async (ctx) => {
    const texto = textoDe(ctx.corpo.texto, 'Resposta', { min: 1, max: 4000 });
    const { conversa, op } = await conversaDaPasta(ctx, ctx.corpo);
    return { ok: true, mensagem: D.ia.responder(ctx, conversa, texto, op) };
  });
};
