'use strict';
// CRM DEXSATA — módulo "anuencias": #anuencias (Anuências, documentos e cobranças). Layout: página 15 do PDF; a mensagem 1 e
// o aviso à parceira seguem a página 24. Contrato: crm/ARQUITETURA.md.
// A agenda de providências não fica gravada: sai dos dados a cada abertura, e cada item tem uma chave estável
// "<tipo>:<id>:<dia>". O que se grava é quem marcou o item como feito (tabela providencias) e o que a pessoa fez à mão
// (mensagem enviada pelo WhatsApp do escritório, aviso à parceira, cobrança ao comercial, aviso ao advogado).
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const D = require('../dominio');
const { textos } = require('./ia');
const { Erro } = D;
// A mensagem 1 é a mesma de #ia: o texto, a ação de cada tese, o primeiro nome e o número do wa.me vêm de lá, sem cópia aqui.
const { ACAO_DA_TESE, primeiroNome, whats } = textos;
// Só endereço comum (letras, números, ".", "_", "+" e "-"; um "@"; domínio com ponto). O e-mail do financeiro vem do Bitrix24 e
// vai para um link mailto: na tela, onde "?", "&", "=", "%", "#", "/" e "," virariam cópia oculta, assunto ou outro destinatário.
const EMAIL = /^[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[\p{L}\p{N}-]{2,}$/u;
const emailDe = (v) => { const s = String(v || '').trim(); return s.length <= 200 && EMAIL.test(s) ? s : ''; };

const TELA = ['diretor', 'coord_adm'];
// Os perfis que a tabela de transições deixa registrar a resposta do cliente (anuencia-sim e anuencia-nao).
const ANUENCIA = ['diretor', 'coord_adm', 'coord_tecnico'];
// Quem cancela o pedido na tabela de transições (cancelar). A coordenação técnica cancela pela pasta do cliente.
const CANCELA = ['diretor', 'coord_tecnico'];
const IND = 'Indicações', TRAB = 'Trabalhista', FAT = 'Faturas';
const AGUARDANDO = 'Aguardando anuência do cliente', NAO = 'Cliente respondeu NÃO';
const COM_A_PARCEIRA = ['Devolvida · complementar documentos', 'Aprovado · enviar documentos'];
const CONTRATO = 'Contrato enviado', PASTA = 'Documentos pendentes';
const FAT_ABERTAS = ['A vencer', 'Vence em breve', 'Vencida'], REPASSE = 'Recebida · aguardando repasse';
const DILIG_ABERTAS = ['Novo · dar ciência', 'Em andamento'];
const CHAMADOS_ABERTOS = ['Aberto', 'Respondido'];
const ACORDO = 'Parcela de acordo';
// O mesmo título de #ia: é por ele que as duas telas sabem que a parceira já foi avisada.
const TITULO_AVISO = 'Aviso à parceira: cliente sem anuência';
const TITULO_DOCS = 'Cobrança à parceira: documentos pendentes';
// "Hoje" é a agenda do dia: o que venceu, hoje e os dois dias ÚTEIS seguintes. A página 15 mostra "Vence hoje", "Amanhã" e
// "Em 2 dias"; contado em dias corridos, na sexta-feira (ou na véspera de feriado) a agenda pararia no fim de semana e o que
// vence na segunda sumiria da agenda de quem fecha a semana. "Mês": os próximos 30 dias corridos.
const HORIZONTE = { hoje: (hoje) => R.somaUteis(hoje, 2), mes: (hoje) => R.somaDias(hoje, 30) };
const TIPOS = ['anuencia', 'resposta-nao', 'documentos', 'diligencia', 'followup', 'parcela', 'fatura', 'chamado', 'repasse', 'termos'];
const CHAVE = new RegExp(`^(${TIPOS.join('|')}):([1-9]\\d{0,14}):(\\d{4}-\\d{2}-\\d{2})$`);
const dx = D.dx;

// ---------- entrada do navegador ----------
function idDe(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^[1-9]\d{0,14}$/.test(s)) throw new Erro(400, 'Identificador inválido.');
  return Number(s);
}
function umDe(v, lista, rotulo) {
  if (typeof v !== 'string' || !lista.includes(v)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return v;
}
function contagemDe(v, rotulo) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,4}$/.test(s)) throw new Erro(400, `${rotulo}: valor inválido.`);
  return Number(s);
}

// ---------- datas e parâmetros ----------
const diaDe = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? D.dia(new Date(t)) : ''; };
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
const horasEntre = (iso, agoraMs) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? Math.max(0, Math.floor((agoraMs - t) / 36e5)) : 0; };
// Sem valor definido a tela mostra o colchete do layout: aqui vira null.
function parametro(ctx, chave, minimo) {
  const n = D.param(ctx, chave);
  return Number.isInteger(n) && n >= minimo ? n : null;
}
const parametros = (ctx) => ({
  avisoH: parametro(ctx, 'anuencia_aviso_h', 1), repasseDias: parametro(ctx, 'repasse_dias', 0), avisoDias: parametro(ctx, 'fatura_aviso_dias', 0),
  multaPct: D.param(ctx, 'multa_pct'), jurosDiaPct: D.param(ctx, 'juros_dia_pct'),
});

// ---------- mensagem 1 (página 24) ----------
const enviosDe = (caso) => (caso.anuencia.msg1Em ? 1 + (caso.anuencia.lembretes || 0) : 0);
// Um registro de envio por pedido de cada vez: entre conferir os envios e gravar no Bitrix24 não entra o clique de outra pessoa
// — nem o de #ia, que registra o mesmo envio pela mesma trava (D.umPorVez, chave msg1:<id>).
const { umPorVez } = D;
async function emAnuencia(ctx, id) {
  const { caso } = await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
  if (caso.etapa !== AGUARDANDO) throw new Erro(409, 'Este pedido não está mais aguardando a anuência do cliente. Atualize a tela.');
  return caso;
}

// ---------- leitura (uma chamada por lista, em paralelo; nunca uma por item) ----------
// Só a diretoria e a coordenação administrativa abrem a tela, e as duas veem tudo destes módulos. Se o mapa de permissões
// um dia der "só os próprios" a uma delas, a tela recusa em vez de mostrar números de quem ela não poderia ver.
function exigeVisaoGeral(ctx) {
  for (const m of ['indicacoes', 'leads', 'faturas']) if (!ctx.nivel(m) || ctx.proprios(m)) throw new Erro(403, 'Seu perfil não tem acesso a esta função.');
}

async function carregar(ctx) {
  const bx = ctx.bx, hoje = ctx.hoje();
  const etapas = (funil, nomes) => Promise.all(nomes.map((n) => bx.etapa(funil, n)));
  const [eInd, eTrab, eFat] = await Promise.all([etapas(IND, [AGUARDANDO, NAO, ...COM_A_PARCEIRA]), etapas(TRAB, [CONTRATO, PASTA]), etapas(FAT, [...FAT_ABERTAS, REPASSE])]);
  // Chamados e diligências (cada um com a sua cadeia: lista → casos → contexto), parceiras e usuários seguem por fora e são
  // esperados junto com o contexto, em vez de segurar a leitura dos casos das faturas. Na tela, D.juntos põe num batch só o que
  // sai na mesma rodada.
  const porFora = Promise.all([
    D.chamados.listar(ctx, { etapas: CHAMADOS_ABERTOS }), D.diligencias.listar(ctx, { etapas: DILIG_ABERTAS }),
    bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }), bx.usuarios(),
  ]);
  porFora.catch(() => {});                        // a recusa é tratada no await de baixo; aqui só não fica solta
  const [ind, trab, fats] = await Promise.all([bx.negocios(IND, { STAGE_ID: eInd }), bx.negocios(TRAB, { STAGE_ID: eTrab }), bx.negocios(FAT, { STAGE_ID: eFat })]);
  // Os casos das faturas que pedem providência (o advogado e a reclamada da parcela, o cliente do repasse): numa leitura por
  // funil, só os que ainda não vieram.
  const repasse = eFat[eFat.length - 1], lidos = new Set([...ind, ...trab].map((d) => Number(d.ID)));
  const pedem = fats.filter((d) => d.STAGE_ID === repasse || (D.dia(d[dx('VENCE')] || '') && D.dia(d[dx('VENCE')]) < hoje));
  const casoIds = [...new Set(pedem.map((d) => Number(d[dx('CASO')]) || 0).filter((n) => n > 0 && !lidos.has(n)))];
  const [ci, ct] = casoIds.length ? await Promise.all([bx.negocios(IND, { ID: casoIds }), bx.negocios(TRAB, { ID: casoIds })]) : [[], []];
  const [c, [chamados, diligencias, parceiras]] = await Promise.all([D.contexto(ctx, [...ind, ...trab, ...fats, ...ci, ...ct]), porFora]);
  return { c, ind, trab, fats, extras: [...ci, ...ct], chamados, diligencias, parceiras, followups: D.followups.listar(ctx, { status: 'aberto' }) };
}

// Eventos do histórico com um título, pelo índice do caso: a tabela só cresce e não é lida inteira a cada abertura.
function ultimosEventos(db, ids, titulo) {
  const mapa = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const lote = ids.slice(i, i + 500);
    if (!lote.length) continue;
    for (const l of db.all(`SELECT caso_id, MAX(quando) AS quando FROM eventos WHERE caso_id IN (${lote.map(() => '?').join(', ')}) AND titulo = ? GROUP BY caso_id`, ...lote, titulo)) mapa.set(Number(l.caso_id), l.quando);
  }
  return mapa;
}
function comIa(db, ids) {
  const s = new Set();
  for (let i = 0; i < ids.length; i += 500) {
    const lote = ids.slice(i, i + 500);
    if (lote.length) for (const l of db.all(`SELECT DISTINCT caso_id FROM ia_conversas WHERE ia = 'caroline' AND caso_id IN (${lote.map(() => '?').join(', ')})`, ...lote)) s.add(Number(l.caso_id));
  }
  return s;
}
function marcadas(db, chaves) {
  const mapa = new Map();
  for (let i = 0; i < chaves.length; i += 500) {
    const lote = chaves.slice(i, i + 500);
    if (lote.length) for (const l of db.all(`SELECT * FROM providencias WHERE chave IN (${lote.map(() => '?').join(', ')})`, ...lote)) mapa.set(l.chave, l);
  }
  return mapa;
}

// O título da diligência costuma terminar no nome do cliente, que a agenda já mostra ao lado.
const semCliente = (titulo, cliente) => (cliente && String(titulo).endsWith(` · ${cliente}`) ? String(titulo).slice(0, -(cliente.length + 3)) : String(titulo || ''));
const tratamento = (nome) => (/^dra\.?\s/i.test(nome || '') ? 'advogada' : /^dr\.?\s/i.test(nome || '') ? 'advogado' : 'advogado(a)');

// ---------- o painel: listas, indicadores e a agenda montados dos dados ----------
function montar(ctx, dados, periodo) {
  const { c } = dados, db = ctx.db, hoje = ctx.hoje(), agoraMs = Date.parse(ctx.agora()), p = parametros(ctx);
  const ate = HORIZONTE[periodo](hoje);
  const casos = new Map();
  for (const d of [...dados.ind, ...dados.trab, ...dados.extras]) casos.set(Number(d.ID), { d, caso: D.caso(c, d) });
  const entrouEm = (x) => x.caso.movidoEm || x.caso.enviadoEm || x.caso.criadoEm;       // movidoEm: a mudança de etapa do Bitrix24
  const daIndicacao = [...casos.values()].filter((x) => x.caso.funil === IND);

  // Anuências pendentes: as horas contam do envio da mensagem 1 (ou, sem ela, de quando o pedido entrou na etapa).
  const pendentes = daIndicacao.filter((x) => x.caso.etapa === AGUARDANDO || x.caso.etapa === NAO);
  const idsPendentes = pendentes.map((x) => x.caso.id), avisadas = ultimosEventos(db, idsPendentes, TITULO_AVISO), daIa = comIa(db, idsPendentes);
  const anuencias = pendentes.map(({ caso }) => {
    const desde = caso.anuencia.msg1Em || entrouEm({ caso });
    return {
      id: caso.id, numero: caso.numero, cliente: caso.cliente, parceira: caso.empresa, empresaId: caso.empresaId, tese: caso.tese, etapa: caso.etapa,
      nao: caso.etapa === NAO, desde, horas: horasEntre(desde, agoraMs), msg1Em: caso.anuencia.msg1Em, lembretes: caso.anuencia.lembretes || 0,
      entrouEm: entrouEm({ caso }), respondeuEm: caso.anuencia.em, avisadaEm: avisadas.get(caso.id) || '', ia: daIa.has(caso.id),
    };
  }).sort((a, b) => a.nao - b.nao || b.horas - a.horas || a.id - b.id);

  // Documentos com a parceira: pedidos devolvidos para complementar ou aprovados à espera dos documentos, e diligências abertas.
  const comParceira = daIndicacao.filter((x) => COM_A_PARCEIRA.includes(x.caso.etapa));
  const cobradas = ultimosEventos(db, [...new Set([...comParceira.map((x) => x.caso.id), ...dados.diligencias.map((g) => g.casoId).filter(Boolean)])], TITULO_DOCS);
  const documentos = [
    ...comParceira.map((x) => {
      const desde = entrouEm(x);
      return {
        tipo: 'caso', id: x.caso.id, casoId: x.caso.id, numero: x.caso.numero, cliente: x.caso.cliente, parceira: x.caso.empresa, empresaId: x.caso.empresaId,
        etapa: x.caso.etapa, desde, dias: Math.max(0, diasEntre(diaDe(desde) || hoje, hoje)), docs: x.caso.docs, vence: '', cobradaEm: cobradas.get(x.caso.id) || '',
      };
    }),
    ...dados.diligencias.map((g) => ({
      tipo: 'diligencia', id: g.id, casoId: g.casoId, numero: g.numeroCaso, cliente: g.cliente, parceira: g.empresa, empresaId: g.empresaId, etapa: g.etapa,
      titulo: semCliente(g.titulo, g.cliente), desde: g.criadoEm, dias: Math.max(0, diasEntre(diaDe(g.criadoEm) || hoje, hoje)), vence: g.vence,
      itens: { total: g.itens.length, entregues: g.itens.filter((i) => i.arquivo).length }, cobradaEm: cobradas.get(g.casoId) || '',
    })),
  ].sort((a, b) => b.dias - a.dias || a.id - b.id);

  // Follow-ups atrasados (a situação é a do domínio: dia que passou, ou hoje com a hora já passada).
  const perfis = new Map(db.all('SELECT bitrix_id, perfil FROM colaboradores').map((l) => [String(l.bitrix_id), l.perfil]));
  const followups = dados.followups.filter((l) => l.situacao === 'atrasado').map((l) => ({
    id: l.id, casoId: l.caso_id || null, cliente: l.cliente || '', oque: l.oque || '', quando: l.quando, dia: l.dia, canal: l.canal || '',
    responsavelId: l.responsavel_id || '', responsavel: l.responsavel_nome || '', comercial: perfis.get(String(l.responsavel_id)) === 'comercial',
    dias: Math.max(0, diasEntre(l.dia, hoje)), hora: String(l.quando || '').length > 10,
  }));

  // Cobranças: faturas vencidas (pela data, como o domínio decide), com os encargos quando há multa e juros definidos.
  const parceirasPorId = new Map(dados.parceiras.map((e) => [e.id, e]));
  const faturas = dados.fats.map((d) => D.fatura(c, d));
  const cobrancas = faturas.filter((f) => D.faturas.situacao(f, hoje, p.avisoDias ?? 0) === 'vencida').map((f) => {
    const x = casos.get(f.casoId), parceira = parceirasPorId.get(f.empresaId);
    return {
      id: f.id, titulo: f.titulo, tipo: f.tipo, parcelaDeAcordo: f.tipo === ACORDO, competencia: f.competencia, parcela: f.parcela, valor: f.valor, vence: f.vence,
      dias: Math.max(0, diasEntre(f.vence, hoje)), encargos: D.faturas.encargos(ctx, f, hoje), empresaId: f.empresaId, empresa: f.empresa, parceira: !!parceira,
      contato: parceira ? { email: emailDe(parceira.finEmail), whats: whats(parceira.finWhats) } : null, sitPortal: parceira ? parceira.sitPortal : '',
      casoId: f.casoId, numeroCaso: f.numeroCaso, cliente: f.cliente, advogadoId: f.advogadoId, advogado: f.advogado,
      reclamada: x ? x.caso.trab.reclamada || x.caso.parteContraria : '', funil: x ? x.caso.funil : '',
    };
  }).sort((a, b) => b.dias - a.dias || a.id - b.id);

  const chamados = dados.chamados.map((h) => ({
    id: h.id, numero: h.numero, assunto: h.assunto, empresa: h.empresa, destino: h.destino, etapa: h.etapa, abertoEm: h.abertoEm, abertoPor: h.abertoPor,
    horas: horasEntre(h.abertoEm, agoraMs), primeiraResposta: h.primeiraResposta, casoId: h.casoId || null, numeroCaso: h.numeroCaso, cliente: h.cliente,
  })).sort((a, b) => (a.etapa === 'Aberto' ? 0 : 1) - (b.etapa === 'Aberto' ? 0 : 1) || b.horas - a.horas);

  const idsTrab = new Set(dados.trab.map((d) => Number(d.ID)));
  const trab = [...casos.values()].filter((x) => idsTrab.has(x.caso.id));
  const indicadores = {
    semAnuencia: anuencias.length,
    contratosSemAssinatura: trab.filter((x) => x.caso.etapa === CONTRATO).length,
    pastasIncompletas: trab.filter((x) => x.caso.etapa === PASTA && x.caso.docs.resolvidos < x.caso.docs.total).length,
    parcelasAtrasadas: cobrancas.filter((f) => f.parcelaDeAcordo).length,
    parceirasEmDebito: new Set(cobrancas.filter((f) => !f.parcelaDeAcordo && f.parceira).map((f) => f.empresaId)).size,
  };

  // ---------- agenda diária de providências ----------
  const itens = [];
  const incluir = (tipo, id, vence, o) => { if (vence && vence <= ate) itens.push({ chave: `${tipo}:${id}:${vence}`, tipo, vence, ...o }); };
  for (const a of anuencias) {
    const desde = Date.parse(a.desde), origem = [a.ia ? 'IA Caroline' : 'Indicação', a.parceira].filter(Boolean).join(' · ');
    // O NÃO não fica parado: no dia útil seguinte alguém esclarece com o cliente (ou pela parceira) ou cancela o pedido.
    if (a.nao) {
      incluir('resposta-nao', a.id, R.somaUteis(diaDe(a.respondeuEm) || diaDe(a.entrouEm) || hoje, 1), {
        titulo: 'Cliente respondeu NÃO: esclarecer ou cancelar', cliente: a.cliente || a.numero, origem, casoIds: [a.id],
        acao: { tipo: 'anuencia', rotulo: CANCELA.includes(ctx.u.perfil) ? 'Esclarecer ou cancelar' : 'Esclarecer', id: a.id },
      });
      continue;
    }
    // Sem a mensagem 1 o cliente nem sabe que precisa responder: entra no dia em que o pedido chegou, sem esperar o prazo de aviso.
    if (!a.msg1Em) {
      incluir('anuencia', a.id, diaDe(a.desde) || hoje, { titulo: 'Enviar mensagem 1', cliente: a.cliente || a.numero, origem, casoIds: [a.id], acao: { tipo: 'mensagem', rotulo: 'Enviar mensagem', id: a.id } });
      continue;
    }
    if ( p.avisoH === null || a.horas < p.avisoH || !Number.isFinite(desde)) continue;
    const vence = diaDe(new Date(desde + p.avisoH * 36e5).toISOString());
    incluir('anuencia', a.id, vence, {
      titulo: `Indicação sem anuência há ${a.horas}h`, cliente: a.cliente, origem, casoIds: [a.id],
      acao: a.empresaId ? { tipo: 'avisar', rotulo: 'Avisar parceira', id: a.id } : { tipo: 'mensagem', rotulo: 'Reenviar mensagem', id: a.id },
    });
  }
  for (const g of documentos) {
    const origem = ['Parceira', g.parceira].filter(Boolean).join(' · ');
    const acao = g.empresaId ? { tipo: 'documentos', rotulo: 'Cobrar parceira', id: g.casoId } : null;
    if (g.tipo === 'caso') incluir('documentos', g.id, R.somaDias(diaDe(g.desde) || hoje, 1), { titulo: `Documentos com a parceira há ${g.dias} ${g.dias === 1 ? 'dia' : 'dias'}`, cliente: g.cliente || g.numero, origem, casoIds: [g.casoId], acao });
    else if (g.casoId) incluir('diligencia', g.id, g.vence, { titulo: `Diligência vence: ${g.titulo}`, cliente: g.cliente || g.numero, origem, casoIds: [g.casoId], acao });
  }
  for (const l of followups) {
    incluir('followup', l.id, l.dia, {
      titulo: `Follow-up atrasado: ${l.oque}`, cliente: l.cliente, origem: ['Comercial', l.responsavel].filter(Boolean).join(' · '), casoIds: l.casoId ? [l.casoId] : [],
      acao: l.responsavelId ? { tipo: 'followup', rotulo: l.comercial ? 'Cobrar comercial' : 'Cobrar responsável', id: l.id } : null,
    });
  }
  for (const f of cobrancas) {
    const vence = R.somaDias(f.vence, 1);
    if (f.parcelaDeAcordo) {
      incluir('parcela', f.id, vence, {
        titulo: 'Parcela de acordo não paga', cliente: f.cliente, origem: [f.funil === IND ? 'Indicação' : 'Trabalhista', f.reclamada || f.empresa].filter(Boolean).join(' · '), casoIds: f.casoId ? [f.casoId] : [],
        acao: f.advogadoId ? { tipo: 'parcela', rotulo: `Avisar ${tratamento(f.advogado)}`, id: f.id } : { tipo: 'link', rotulo: 'Abrir acordos', href: '#acordos' },
      });
    } else {
      incluir('fatura', f.id, vence, { titulo: `Fatura vencida há ${f.dias} ${f.dias === 1 ? 'dia' : 'dias'}`, cliente: f.empresa || f.cliente, origem: 'Financeiro', casoIds: f.casoId ? [f.casoId] : [], acao: { tipo: 'fatura', rotulo: 'Cobrar ou suspender', id: f.id } });
    }
  }
  for (const h of chamados) {
    if (h.etapa !== 'Aberto') continue;
    incluir('chamado', h.id, diaDe(h.abertoEm) || hoje, { titulo: `Chamado ${h.numero} sem resposta`, cliente: h.empresa, origem: ['Parceira', h.destino].filter(Boolean).join(' · '), casoIds: h.casoId ? [h.casoId] : [], acao: { tipo: 'chamado', rotulo: 'Responder', id: h.id } });
  }
  // Repasse: um item por dia de vencimento, com todos os clientes daquele dia (é uma conferência só, na tela de acordos).
  const repasses = new Map();
  for (const f of faturas) {
    if (f.etapa !== REPASSE || !f.recebidoEm) continue;
    const vence = R.somaDias(f.recebidoEm, p.repasseDias ?? 0);
    if (!repasses.has(vence)) repasses.set(vence, []);
    repasses.get(vence).push(f);
  }
  for (const [vence, lista] of repasses) {
    const clientes = new Set(lista.map((f) => f.cliente || `fatura ${f.id}`)).size;
    // "Repasse … a 9 clientes trabalhistas", como na página 15, quando todos os casos do dia são do funil trabalhista.
    const trabalhistas = lista.every((f) => { const x = casos.get(f.casoId); return !!x && x.caso.funil === TRAB; });
    incluir('repasse', Number(vence.replace(/-/g, '')), vence, {
      titulo: `Repasse a ${clientes} ${clientes === 1 ? 'cliente' : 'clientes'}${trabalhistas ? (clientes === 1 ? ' trabalhista' : ' trabalhistas') : ''}`,
      cliente: '', origem: 'Financeiro', casoIds: [...new Set(lista.map((f) => f.casoId).filter(Boolean))],
      acao: { tipo: 'link', rotulo: 'Conferir lista', href: '#acordos' },
    });
  }
  for (const e of dados.parceiras) {
    if (!e.termosVenc || e.sitPortal === 'Encerrada') continue;
    incluir('termos', e.id, e.termosVenc, {
      titulo: `Termos de conformidade da ${e.nome} ${e.termosVenc < hoje ? 'venceram' : 'vencem'}`, cliente: '', origem: 'Parceira', casoIds: [],
      acao: { tipo: 'termos', rotulo: 'Pedir novo aceite', id: e.id }, empresa: { id: e.id, nome: e.nome, termosVenc: e.termosVenc, email: emailDe(e.finEmail), whats: whats(e.finWhats) },
    });
  }
  const feitas = marcadas(db, itens.map((i) => i.chave));
  const ORDEM = Object.fromEntries(TIPOS.map((t, i) => [t, i]));
  itens.sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0) || ORDEM[a.tipo] - ORDEM[b.tipo] || a.chave.localeCompare(b.chave));
  for (const i of itens) {
    const f = feitas.get(i.chave);
    i.feito = f ? { em: f.feito_em, por: f.feito_por_nome || '', nota: f.nota || '' } : null;
  }
  const pendentesDaAgenda = itens.filter((i) => !i.feito), amanha = R.somaDias(hoje, 1);
  return {
    hoje, agora: ctx.agora(), periodo, ate, financeiroLeitura: ctx.nivel('faturas') === 'ver',
    parametros: { avisoH: p.avisoH, repasseDias: p.repasseDias, multaPct: p.multaPct, jurosDiaPct: p.jurosDiaPct },
    indicadores,
    agenda: {
      itens,
      contagem: {
        hoje: pendentesDaAgenda.filter((i) => i.vence <= hoje).length, amanha: pendentesDaAgenda.filter((i) => i.vence === amanha).length,
        depois: pendentesDaAgenda.filter((i) => i.vence > amanha).length, feitas: itens.length - pendentesDaAgenda.length,
      },
    },
    anuencias, followups, cobrancas, documentos, chamados,
  };
}

// ---------- ações ----------
// Registro no histórico que vem depois do que já foi gravado: se falhar, o feito vale e a falha volta em `avisos`.
async function noHistorico(ctx, eventos, avisos) {
  for (const e of eventos) {
    try { await D.historico.registrar(ctx, e); } catch (erro) {
      avisos.push('O registro no histórico do caso não foi gravado.');
      console.error(`${new Date().toISOString()} anuencias: histórico do caso ${e.casoId} não foi gravado — ${String((erro && erro.message) || erro).replace(/\s+/g, ' ').slice(0, 200)}`);
    }
  }
  return [...new Set(avisos)];
}
// Aviso de prioridade a quem cuida do item (cobrar o responsável pelo follow-up, avisar o advogado da parcela): grava
// D.avisos.criar, que audita avisos.criar; a rota audita junto o motivo (anuencias.cobrarComercial, anuencias.avisarAdvogado).
// O domínio só aceita colaborador ativo e texto de até 500 caracteres. Por isso quem saiu do escritório ou está bloqueado é
// recusado antes, com o motivo; a mensagem digitada tem até MAX_MENSAGEM caracteres e vai inteira; e o começo do aviso (o quê
// e de quem) leva os nomes cortados quando passam do tamanho: começo (até 145) + mensagem (até 350) cabem nos 500.
const MAX_MENSAGEM = 350;
const curto = (s, max) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…` : t;
};
function exigeAtivo(ctx, id, quem, conferir) {
  if (!ctx.db.get('SELECT 1 AS ok FROM colaboradores WHERE bitrix_id = ? AND ativo = 1', String(id))) {
    throw new Erro(409, `${quem} não tem acesso ativo ao CRM, e o aviso não chegaria a ninguém. ${conferir}`);
  }
}
function avisar(ctx, alvo, texto, acao, alvoDaAuditoria, detalhe) {
  return ctx.db.tx(() => {
    const id = D.avisos.criar(ctx, { alvo: String(alvo), texto });
    ctx.auditar(acao, alvoDaAuditoria, { aviso: id, ...detalhe });
    return id;
  });
}
// O mesmo pedido de novo em sequência curta (o clique duplo, a tela que reenvia): a mesma mensagem sobre o mesmo item, a menos
// de REPETIDO_MS da anterior, não sai outra vez (409). Um pedido de cada vez por item (umPorVez) e, dentro da vez, a
// conferência do que já saiu: o evento do caso (mensagem à parceira) ou o aviso que a auditoria da rota aponta (cobrança e
// aviso ao advogado). Texto diferente é outra mensagem; passado o intervalo, a mesma sai de novo (é um novo lembrete).
// A janela (D.REPETIDO_MS) e a trava (D.umPorVez) são as do domínio: #ia avisa a parceira pela mesma chave e pela mesma regra.
const { recente } = D;
function jaSaiu(ctx, acao, alvoDaAuditoria, texto) {
  const a = ctx.db.get('SELECT detalhe FROM auditoria WHERE acao = ? AND alvo = ? ORDER BY id DESC LIMIT 1', acao, alvoDaAuditoria);
  const detalhe = a ? D.ler(a.detalhe, null) : null, avisoId = detalhe && Number(detalhe.aviso);
  const v = Number.isInteger(avisoId) && avisoId > 0 ? ctx.db.get('SELECT texto, criado_em FROM avisos WHERE id = ?', avisoId) : null;
  return !!v && recente(ctx, v.criado_em) && v.texto === D.texto(texto, 'Aviso', { max: 500 });
}

module.exports = (app) => {
  app.get('/api/anuencias/painel', { perfis: TELA }, async (ctx) => {
    exigeVisaoGeral(ctx);
    const periodo = umDe(ctx.q.get('periodo') || 'hoje', Object.keys(HORIZONTE), 'Período');
    const r = montar(ctx, await D.juntos(ctx, () => carregar(ctx)), periodo);
    for (const i of r.agenda.itens) delete i.casoIds;
    return r;
  });

  // Marcar (ou desmarcar) uma providência. A chave tem de estar na agenda de agora: é dela que saem o título e os casos.
  app.post('/api/anuencias/providencia', { perfis: TELA }, async (ctx) => {
    exigeVisaoGeral(ctx);
    const chave = typeof ctx.corpo.chave === 'string' ? ctx.corpo.chave.trim() : '';
    const partes = CHAVE.exec(chave);
    if (!partes || D.dia(partes[3]) !== partes[3]) throw new Erro(400, 'Providência: chave inválida.');
    if (ctx.corpo.feito !== true && ctx.corpo.feito !== false) throw new Erro(400, 'Feito: valor inválido.');
    const feito = ctx.corpo.feito, nota = D.texto(ctx.corpo.nota, 'Nota', { max: 500 });
    const item = montar(ctx, await carregar(ctx), 'mes').agenda.itens.find((i) => i.chave === chave);
    if (!item) throw new Erro(404, 'Esta providência não está mais na agenda. Atualize a tela.');
    const db = ctx.db;
    db.tx(() => {
      const atual = db.get('SELECT * FROM providencias WHERE chave = ?', chave);
      if (feito && atual) throw new Erro(409, `${atual.feito_por_nome || 'Outra pessoa'} já marcou esta providência como feita. Atualize a tela.`);
      if (!feito && !atual) throw new Erro(409, 'Esta providência não está marcada como feita. Atualize a tela.');
      if (feito) db.ins('providencias', { chave, feito_em: ctx.agora(), feito_por_id: String(ctx.u.id), feito_por_nome: ctx.u.nome, nota: nota || null });
      else db.run('DELETE FROM providencias WHERE chave = ?', chave);
      ctx.auditar(feito ? 'anuencias.providencia' : 'anuencias.providenciaReaberta', `providencia:${chave}`, { titulo: item.titulo, ...(nota ? { nota } : {}), ...(feito ? {} : { feitaPor: atual.feito_por_nome, feitaEm: atual.feito_em }) });
    });
    const titulo = `${feito ? 'Providência feita' : 'Providência reaberta'}: ${item.titulo}`.slice(0, 200);
    const avisos = await noHistorico(ctx, item.casoIds.map((casoId) => ({ casoId, tipo: 'coordenador', titulo, texto: nota })), []);
    return { ok: true, chave, feito, avisos };
  });

  // Resposta do cliente: quem pode e de qual etapa, quem decide é a tabela de transições.
  app.post('/api/anuencias/anuencia', { perfis: ANUENCIA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), resposta = umDe(ctx.corpo.resposta, ['sim', 'nao'], 'Resposta do cliente');
    const como = D.texto(ctx.corpo.como, 'Como o cliente respondeu', { min: resposta === 'sim' ? 10 : 0, max: 1000 });
    await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
    const r = await D.transicao(ctx, id, resposta === 'sim' ? 'anuencia-sim' : 'anuencia-nao', { como });
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // Cancelar o pedido que espera o cliente ou que recebeu o NÃO: a parceira lê o motivo.
  app.post('/api/anuencias/cancelar', { perfis: CANCELA }, async (ctx) => {
    const id = idDe(ctx.corpo.id);
    await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
    const r = await D.transicao(ctx, id, 'cancelar', { motivo: ctx.corpo.motivo });
    return { ok: true, etapa: r.etapa, avisos: r.avisos || [] };
  });

  // O texto da mensagem 1 com os nomes do pedido, para copiar e enviar pelo WhatsApp do escritório. Só lê.
  app.get('/api/anuencias/mensagem', { perfis: ANUENCIA }, async (ctx) => {
    const caso = await emAnuencia(ctx, idDe(ctx.q.get('id')));
    const acao = ACAO_DA_TESE[caso.tese] || 'uma *ação judicial*';
    const conferir = ['os nomes e os telefones dos advogados responsáveis, que estão entre colchetes'];
    if (!ACAO_DA_TESE[caso.tese]) conferir.push(`o tipo de ação (a tese deste pedido é "${caso.tese || 'não informada'}")`);
    if (caso.tese === 'Busca e apreensão') conferir.push('a pergunta sobre o ajuizamento: este pedido é de defesa');
    if (!caso.empresaId) conferir.push('a frase de abertura: este pedido não veio de uma empresa parceira');
    return {
      id: caso.id, numero: caso.numero, cliente: caso.cliente, parceira: caso.empresaId ? caso.empresa : '', telefone: whats(caso.telefone),
      outros: [...new Set((caso.telefones || []).map(whats))].filter((t) => t && t !== whats(caso.telefone)),
      msg1Em: caso.anuencia.msg1Em || '', lembretes: caso.anuencia.lembretes || 0, envios: enviosDe(caso),
      texto: textos.mensagem1({ nome: primeiroNome(caso.cliente), parceira: caso.empresaId ? caso.empresa : '', acao, advogados: [caso.advogadoId && caso.advogado ? caso.advogado : '[ADVOGADO(A)]'] }),
      conferir,
    };
  });

  // "Marquei como enviada". O primeiro envio grava a hora da mensagem 1 (MSG1EM); com ela já gravada, o envio é um lembrete
  // (LEMBRETES + 1) — a mesma conta de #ia, para as duas telas mostrarem o mesmo número de envios.
  app.post('/api/anuencias/mensagem-enviada', { perfis: ANUENCIA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), vistos = contagemDe(ctx.corpo.envios, 'Envios registrados');
    return umPorVez(`msg1:${id}`, async () => {
      const caso = await emAnuencia(ctx, id);
      if (vistos !== enviosDe(caso)) throw new Erro(409, 'Outra pessoa registrou um envio deste pedido enquanto a mensagem estava aberta. Atualize a tela e confira antes de marcar de novo.');
      const agora = ctx.agora(), primeira = !caso.anuencia.msg1Em, lembretes = primeira ? 0 : (caso.anuencia.lembretes || 0) + 1;
      await ctx.bx.mudarNegocio(id, await ctx.bx.campos(primeira ? { MSG1EM: agora } : { LEMBRETES: lembretes }));
      ctx.auditar('anuencias.mensagem', `caso:${id}`, { primeira, lembretes });
      const avisos = await noHistorico(ctx, [{
        casoId: id, funil: IND, tipo: 'cliente', texto: 'Enviada pelo WhatsApp do escritório (o WhatsApp do CRM não está conectado).',
        titulo: primeira ? 'Mensagem 1 enviada ao cliente (envio manual)' : `Mensagem 1 reenviada ao cliente (lembrete ${lembretes}, envio manual)`,
      }], []);
      return { ok: true, msg1Em: primeira ? agora : caso.anuencia.msg1Em, lembretes, avisos };
    });
  });

  // Mensagem para a parceira no Portal, na conversa do caso: a anuência que não chega ou os documentos que não chegam.
  app.post('/api/anuencias/avisar-parceira', { perfis: TELA }, async (ctx) => {
    exigeVisaoGeral(ctx);
    const id = idDe(ctx.corpo.id), assunto = umDe(ctx.corpo.assunto, ['anuencia', 'documentos'], 'Assunto');
    const texto = D.texto(ctx.corpo.texto, 'Mensagem para a parceira', { min: 10, max: 1000 }), titulo = assunto === 'anuencia' ? TITULO_AVISO : TITULO_DOCS;
    return umPorVez(`parceira:${id}`, async () => {
      const { caso } = await D.casoPorId(ctx, id, { modulo: 'indicacoes', funil: IND });
      if (assunto === 'anuencia' && caso.etapa !== AGUARDANDO && caso.etapa !== NAO) throw new Erro(409, 'Este pedido não está mais aguardando a anuência do cliente. Atualize a tela.');
      if (assunto === 'documentos' && !COM_A_PARCEIRA.includes(caso.etapa) && !(await D.diligencias.listar(ctx, { etapas: DILIG_ABERTAS, casoId: id })).length) {
        throw new Erro(409, 'Este caso não tem mais documentos pendentes com a parceira. Atualize a tela.');
      }
      if (!caso.empresaId) throw new Erro(409, 'Este caso não tem empresa parceira: não há quem avisar pelo Portal.');
      if (D.historico.repetido(ctx, id, titulo, texto)) throw new Erro(409, 'Esta mensagem já foi enviada à parceira há instantes. Atualize a tela.');
      // O domínio entrega o comentário com a marca do Portal, grava o evento e audita (historico.paraParceira) de uma vez.
      await D.historico.registrar(ctx, { casoId: id, funil: IND, tipo: 'parceira', titulo, texto, paraParceira: true });
      return { ok: true };
    });
  });

  // Cobrar o responsável por um follow-up atrasado: um aviso para ele (aparece nas telas dele) e o registro no caso.
  app.post('/api/anuencias/cobrar-comercial', { perfis: TELA }, async (ctx) => {
    exigeVisaoGeral(ctx);
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Mensagem', { min: 10, max: MAX_MENSAGEM });
    return umPorVez(`followup:${id}`, async () => {
      const l = D.followups.listar(ctx, { status: 'aberto' }).find((x) => x.id === id);
      if (!l) throw new Erro(404, 'Este follow-up não está mais em aberto. Atualize a tela.');
      if (l.situacao !== 'atrasado') throw new Erro(409, 'Este follow-up não está atrasado.');
      if (!l.responsavel_id) throw new Erro(409, 'Este follow-up está sem responsável: não há quem cobrar.');
      exigeAtivo(ctx, l.responsavel_id, l.responsavel_nome || 'O responsável por este follow-up', 'Peça à diretoria que confira o acesso em Perfis e permissões.');
      const cliente = curto(l.cliente, 60), mensagem = `Follow-up atrasado: ${curto(l.oque, 60)}${cliente ? ` · ${cliente}` : ''}. ${texto}`;
      if (jaSaiu(ctx, 'anuencias.cobrarComercial', `followup:${l.id}`, mensagem)) throw new Erro(409, 'Esta cobrança já foi enviada há instantes. Atualize a tela.');
      const avisoId = avisar(ctx, l.responsavel_id, mensagem, 'anuencias.cobrarComercial', `followup:${l.id}`, { para: String(l.responsavel_id) });
      const avisos = l.caso_id ? await noHistorico(ctx, [{ casoId: l.caso_id, tipo: 'coordenador', titulo: `Follow-up atrasado cobrado de ${l.responsavel_nome || 'responsável'}`.slice(0, 200), texto: `${l.oque} — ${texto}` }], []) : [];
      return { ok: true, avisoId, avisos };
    });
  });

  // Avisar o advogado do caso de uma parcela de acordo vencida e não paga.
  app.post('/api/anuencias/avisar-advogado', { perfis: TELA }, async (ctx) => {
    exigeVisaoGeral(ctx);
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Mensagem', { min: 10, max: MAX_MENSAGEM });
    return umPorVez(`fatura:${id}`, async () => {
      const bx = ctx.bx, d = await bx.negocio(id, FAT), casoId = Number(d[dx('CASO')]) || 0;
      const caso = casoId ? await bx.negocio(casoId, [IND, TRAB]).catch((e) => { if (e && e.status === 404) return null; throw e; }) : null;
      const f = D.fatura(await D.contexto(ctx, caso ? [d, caso] : [d]), d);
      if (f.tipo !== ACORDO) throw new Erro(409, 'Esta fatura não é parcela de acordo.');
      if (D.faturas.situacao(f, ctx.hoje(), parametro(ctx, 'fatura_aviso_dias', 0) ?? 0) !== 'vencida') throw new Erro(409, 'Esta parcela não está vencida. Atualize a tela.');
      if (!f.advogadoId) throw new Erro(409, 'O caso desta parcela está sem advogado responsável.');
      exigeAtivo(ctx, f.advogadoId, f.advogado || 'O advogado responsável por este caso', 'Peça à coordenação que confira o advogado responsável pelo caso.');
      const parcela = curto(f.parcela, 20), cliente = curto(f.cliente, 80);
      const mensagem = `Parcela de acordo${parcela ? ` ${parcela}` : ''} em atraso${cliente ? ` · ${cliente}` : ''}. ${texto}`;
      if (jaSaiu(ctx, 'anuencias.avisarAdvogado', `fatura:${f.id}`, mensagem)) throw new Erro(409, 'Este aviso já foi enviado ao advogado há instantes. Atualize a tela.');
      const avisoId = avisar(ctx, f.advogadoId, mensagem, 'anuencias.avisarAdvogado', `fatura:${f.id}`, { para: f.advogadoId });
      const avisos = f.casoId && caso ? await noHistorico(ctx, [{ casoId: f.casoId, tipo: 'coordenador', titulo: `Parcela de acordo em atraso: ${f.advogado || 'advogado'} avisado(a)`.slice(0, 200), texto }], []) : [];
      return { ok: true, avisoId, avisos };
    });
  });

  // Chamados das parceiras: a conversa, a resposta e o encerramento são do domínio (D.chamados).
  app.get('/api/anuencias/chamado', { perfis: TELA }, async (ctx) => D.chamados.obter(ctx, idDe(ctx.q.get('id'))));
  app.post('/api/anuencias/responder-chamado', { perfis: TELA }, async (ctx) => {
    const id = idDe(ctx.corpo.id), texto = D.texto(ctx.corpo.texto, 'Resposta', { min: 2, max: 4000 });
    return { ok: true, etapa: await D.chamados.responder(ctx, id, texto) };
  });
  app.post('/api/anuencias/resolver-chamado', { perfis: TELA }, async (ctx) => ({ ok: true, etapa: await D.chamados.resolver(ctx, idDe(ctx.corpo.id)) }));
};
