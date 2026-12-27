'use strict';
// Orçamentos recusados pela parceira no Portal do Parceiro e a tentativa de recuperá-los (tabela recusas, crm/banco.js).
//
// O Portal exige o motivo da recusa e o grava no campo "Motivo de encerramento" (MOTENC) do negócio, neste formato:
//   "Recusa do orçamento: <Preço | Cliente desistiu | Prazo | Outro>[ — <detalhe>]"   (portal/bitrix.js, textoDaRecusa)
// e põe o mesmo motivo na linha do tempo do negócio. Recusa antiga (antes do motivo) ou MOTENC escrito à mão → "Não informado".
//
// D.recusas.sincronizar(ctx) — a rotina indicacoes.recusas (só com auto_followups ligado; o módulo confere). Lê os casos do
//   funil Indicações em "Orçamento recusado" e, para cada entrada na etapa (caso + MOVED_TIME) que o banco ainda não tem,
//   grava a recusa e agenda UM follow-up "Recuperar orçamento recusado" para o comercial do caso (COMERCIAL, se ativo no CRM;
//   senão a diretoria) em 2 dias úteis, com o motivo no texto. Recusa já com mais de 15 dias quando é vista pela primeira vez
//   entra direto como definitiva, sem follow-up. Recusa aberta há mais de 15 dias vira "definitivo" (só no CRM) e o follow-up
//   que ainda estiver aberto é cancelado. Rodar de novo não repete nada.
//   → { criadas: [{ casoId, recusaId, followupId }], definitivas: [{ casoId, recusaId }], falhas: [{ casoId, erro }] }
// D.recusas.decidir(ctx, id, { decisao: 'recuperado' | 'perdido', nota, valor }) — comercial (só a recusa do follow-up dele),
//   coordenação técnica ou diretoria. Recuperado: D.transicao 'recuperar-orcamento' (o caso volta a "Orçamento para aprovar"
//   e a parceira recebe a mensagem no Portal) e o follow-up é concluído. Perdido: só marca e conclui o follow-up.
// D.recusas.decidirCaso(ctx, casoId, {…}) — a mesma decisão para o caso cuja recusa a rotina ainda não registrou (automação
//   desligada): coordenação técnica ou diretoria. A linha da recusa nasce já decidida, sem follow-up.
// D.recusas.reabrir(ctx, id, { motivo }) — coordenação técnica ou diretoria. A perdida ou definitiva volta a "aberta", com um
//   follow-up novo; os 15 dias recomeçam no dia da reabertura (o registro dela é a auditoria recusas.reabrir).
// D.recusas.listar(ctx, { situacoes, casoIds, desde }) · D.recusas.porFollowup(ctx, ids) · D.recusas.resumoPorMotivo(ctx, { desde })
// D.recusas.lerMotivo(motenc) → { motivo, detalhe }
const R = require('../../lib/regras');
const { Erro } = require('./base');
const { umPorVez } = require('./vez');

let dominio = null;   // carga preguiçosa: casos e operacoes importam servicos, que não importa este arquivo
const D = () => dominio || (dominio = { ...require('./servicos'), ...require('./casos'), ...require('./operacoes') });

const FUNIL = 'Indicações', ETAPA = 'Orçamento recusado';
const MOTIVOS = Object.freeze(['Preço', 'Cliente desistiu', 'Prazo', 'Outro']);
const SEM_MOTIVO = 'Não informado';
const PREFIXO = 'Recusa do orçamento: ';
const DIAS_DEFINITIVO = 15, DIAS_UTEIS_FOLLOWUP = 2;
const OQUE = 'Recuperar orçamento recusado';
const SITUACOES = Object.freeze(['aberta', 'recuperado', 'perdido', 'definitivo']);
const QUEM_DECIDE = Object.freeze(['comercial', 'coord_tecnico', 'diretor']);
const GESTAO = Object.freeze(['coord_tecnico', 'diretor']);
const RESPONSAVEIS = Object.freeze(['comercial', 'coord_tecnico', 'diretor']);

function lerMotivo(motenc) {
  const s = String(motenc || '').trim();
  if (!s.startsWith(PREFIXO)) return { motivo: SEM_MOTIVO, detalhe: '' };
  const resto = s.slice(PREFIXO.length), i = resto.indexOf(' — ');
  const motivo = (i < 0 ? resto : resto.slice(0, i)).trim(), detalhe = i < 0 ? '' : resto.slice(i + 3).trim();
  return MOTIVOS.includes(motivo) ? { motivo, detalhe: detalhe.slice(0, 500) } : { motivo: SEM_MOTIVO, detalhe: '' };
}
const textoDoMotivo = (r) => `${r.motivo}${r.detalhe ? ` — ${r.detalhe}` : ''}`;
const diaBR = (iso) => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? '' : R.hojeBR(new Date(t)); };
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
const reais = (n) => `R$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const inteiro = (v) => { const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0; };

// Quem tenta recuperar: o comercial do caso (ativo no CRM, com perfil que agenda follow-up); sem ele, a diretoria.
function responsavelDe(ctx, caso) {
  const c = caso.comercialId ? ctx.db.get(`SELECT bitrix_id, nome FROM colaboradores WHERE bitrix_id = ? AND ativo = 1 AND perfil IN (${RESPONSAVEIS.map(() => '?').join(', ')})`, String(caso.comercialId), ...RESPONSAVEIS) : null;
  const l = c || ctx.db.get("SELECT bitrix_id, nome FROM colaboradores WHERE ativo = 1 AND perfil = 'diretor' ORDER BY nome, bitrix_id LIMIT 1");
  return l ? { id: String(l.bitrix_id), nome: l.nome || `Usuário ${l.bitrix_id}` } : null;
}

async function recusadosNoBitrix(ctx) {
  const etapas = ((await ctx.bx.dic()).etapas[FUNIL] || []).filter((e) => e.nome === ETAPA).map((e) => e.id);
  return etapas.length ? D().casos(ctx, { funil: FUNIL, modulo: 'indicacoes', filtro: { STAGE_ID: etapas }, max: 3000 }) : [];
}

// O que a linha da recusa guarda do caso, no momento em que ela é registrada.
function linhaDoCaso(ctx, caso, recusadoEm) {
  const m = lerMotivo(caso.motivoEncerramento);
  return {
    caso_id: caso.id, numero: caso.numero || '', cliente: caso.cliente || '', empresa_id: caso.empresaId || null, empresa: caso.empresa || '',
    valor: Math.round((caso.orcamento.valor || 0) * 100), recusado_em: recusadoEm, motivo: m.motivo, detalhe: m.detalhe, criado_em: ctx.agora(),
  };
}
// O único follow-up da recusa, em 2 dias úteis, com o motivo no texto. Chamado dentro da transação que grava a recusa.
function agendar(ctx, l, resp) {
  return D().followups.criar(ctx, {
    casoId: l.caso_id, cliente: l.cliente || '', quando: R.somaUteis(ctx.hoje(), DIAS_UTEIS_FOLLOWUP), oque: OQUE, canal: 'Telefone', responsavelId: resp.id,
    detalhe: `A parceira ${l.empresa || ''} recusou o orçamento ${l.numero} (${reais((l.valor || 0) / 100)}) no Portal. Motivo: ${textoDoMotivo(l)}.\nConverse com a parceira e marque Recuperado (o orçamento volta para ela aprovar) ou Perdido. Sem decisão em ${DIAS_DEFINITIVO} dias, a recusa vira definitiva.`.slice(0, 2000),
  });
}
const linhaDaEntrada = (ctx, caso) => (caso.movidoEm ? ctx.db.get('SELECT * FROM recusas WHERE caso_id = ? AND recusado_em = ?', caso.id, caso.movidoEm)
  : ctx.db.get("SELECT * FROM recusas WHERE caso_id = ? AND situacao IN ('aberta', 'perdido', 'definitivo') ORDER BY id DESC LIMIT 1", caso.id));

async function sincronizar(ctx) {
  const criadas = [], definitivas = [], falhas = [], hoje = ctx.hoje();
  const casos = await recusadosNoBitrix(ctx);
  for (const caso of casos) {
    try {
      // a entrada na etapa: MOVED_TIME; sem ele, a primeira vez que a rotina vê o caso recusado (uma recusa aberta por caso)
      const em = caso.movidoEm || '';
      if (linhaDaEntrada(ctx, caso)) continue;
      const recusadoEm = em || ctx.agora(), velha = diasEntre(diaBR(recusadoEm) || hoje, hoje) > DIAS_DEFINITIVO;
      const linha = linhaDoCaso(ctx, caso, recusadoEm), m = linha;
      if (velha) {
        const id = ctx.db.ins('recusas', { ...linha, situacao: 'definitivo', decidido_em: ctx.agora(), decidido_por_id: String(ctx.u.id), decidido_por_nome: ctx.u.nome, nota: `Mais de ${DIAS_DEFINITIVO} dias sem recuperação.` });
        ctx.auditar('recusas.definitivo', `recusa:${id}`, { casoId: caso.id, motivo: m.motivo });
        definitivas.push({ casoId: caso.id, recusaId: id });
        continue;
      }
      const resp = responsavelDe(ctx, caso);
      if (!resp) { falhas.push({ casoId: caso.id, erro: 'Nenhum comercial nem diretor ativo no CRM para receber o follow-up.' }); continue; }
      // A linha vem antes do follow-up, na mesma transação: se o follow-up falhar, a recusa também não fica (a próxima rodada tenta).
      const r = ctx.db.tx(() => {
        const id = ctx.db.ins('recusas', { ...linha, situacao: 'aberta', responsavel_id: resp.id, responsavel_nome: resp.nome });
        const followupId = agendar(ctx, linha, resp);
        ctx.db.upd('recusas', id, { followup_id: followupId });
        ctx.auditar('recusas.registrar', `recusa:${id}`, { casoId: caso.id, motivo: m.motivo, followupId, responsavelId: resp.id });
        return { recusaId: id, followupId };
      });
      criadas.push({ casoId: caso.id, ...r });
    } catch (e) {
      if (!e || !(e.status >= 400 && e.status < 500)) throw e;
      falhas.push({ casoId: caso.id, erro: e.message });
    }
  }
  // 15 dias sem recuperação: definitiva. O follow-up que ainda estiver aberto sai da agenda.
  const limite = R.somaDias(hoje, -DIAS_DEFINITIVO);
  for (const l of ctx.db.all("SELECT * FROM recusas WHERE situacao = 'aberta' ORDER BY id")) {
    // a recusa reaberta conta os 15 dias da última reabertura
    const reaberta = ctx.db.get("SELECT MAX(quando) AS em FROM auditoria WHERE alvo = ? AND acao = 'recusas.reabrir'", `recusa:${l.id}`);
    const dia = diaBR((reaberta && reaberta.em) || l.recusado_em);
    if (!dia || dia >= limite) continue;
    ctx.db.tx(() => {
      ctx.db.upd('recusas', l.id, { situacao: 'definitivo', decidido_em: ctx.agora(), decidido_por_id: String(ctx.u.id), decidido_por_nome: ctx.u.nome, nota: `Mais de ${DIAS_DEFINITIVO} dias sem recuperação.` });
      const f = l.followup_id ? ctx.db.get("SELECT id FROM followups WHERE id = ? AND status = 'aberto'", l.followup_id) : null;
      if (f) D().followups.cancelar(ctx, f.id, { motivo: `Recusa definitiva: ${DIAS_DEFINITIVO} dias sem recuperar o orçamento.` });
      ctx.auditar('recusas.definitivo', `recusa:${l.id}`, { casoId: l.caso_id, motivo: l.motivo });
    });
    definitivas.push({ casoId: l.caso_id, recusaId: l.id });
  }
  return { criadas, definitivas, falhas };
}

const mapa = (l) => ({
  id: l.id, casoId: l.caso_id, numero: l.numero || '', cliente: l.cliente || '', empresaId: l.empresa_id || 0, empresa: l.empresa || '', valor: (l.valor || 0) / 100,
  recusadoEm: l.recusado_em, motivo: l.motivo, detalhe: l.detalhe || '', followupId: l.followup_id || 0, responsavelId: l.responsavel_id || '', responsavel: l.responsavel_nome || '',
  situacao: l.situacao, decididoEm: l.decidido_em || '', decididoPor: l.decidido_por_nome || '', nota: l.nota || '',
});

// Para as telas: quem decide vê as recusas; comercial só as do follow-up dele.
function listar(ctx, { situacoes, casoIds, desde } = {}) {
  const onde = [], args = [];
  if (situacoes) { if (!situacoes.length) return []; onde.push(`situacao IN (${situacoes.map(() => '?').join(', ')})`); args.push(...situacoes); }
  if (casoIds) { const ids = casoIds.map(inteiro).filter(Boolean); if (!ids.length) return []; onde.push(`caso_id IN (${ids.map(() => '?').join(', ')})`); args.push(...ids); }
  if (desde) { onde.push('recusado_em >= ?'); args.push(desde); }
  if (ctx.u.perfil === 'comercial') { onde.push('responsavel_id = ?'); args.push(String(ctx.u.id)); }
  return ctx.db.all(`SELECT * FROM recusas${onde.length ? ` WHERE ${onde.join(' AND ')}` : ''} ORDER BY id DESC LIMIT 2000`, ...args).map(mapa);
}
function porFollowup(ctx, ids) {
  const lista = [...new Set(ids.map(inteiro).filter(Boolean))];
  if (!lista.length) return new Map();
  const dele = ctx.u.perfil === 'comercial' ? [String(ctx.u.id)] : [];
  return new Map(ctx.db.all(`SELECT * FROM recusas WHERE followup_id IN (${lista.map(() => '?').join(', ')})${dele.length ? ' AND responsavel_id = ?' : ''}`, ...lista, ...dele).map((l) => [l.followup_id, mapa(l)]));
}
// Contagem por motivo das recusas entre `desde` e `ate` (instantes ISO; ate exclusivo): total e quantas foram recuperadas, perdidas, definitivas, abertas.
function resumoPorMotivo(ctx, { desde, ate } = {}) {
  const onde = [desde ? 'recusado_em >= ?' : '', ate ? 'recusado_em < ?' : ''].filter(Boolean);
  const linhas = ctx.db.all(`SELECT motivo, situacao, COUNT(*) AS n, SUM(valor) AS valor FROM recusas${onde.length ? ` WHERE ${onde.join(' AND ')}` : ''} GROUP BY motivo, situacao`, ...[desde, ate].filter(Boolean));
  const porMotivo = new Map();
  for (const l of linhas) {
    const m = porMotivo.get(l.motivo) || { motivo: l.motivo, total: 0, valor: 0, aberta: 0, recuperado: 0, perdido: 0, definitivo: 0 };
    m.total += l.n; m.valor += (l.valor || 0) / 100; m[l.situacao] = (m[l.situacao] || 0) + l.n;
    porMotivo.set(l.motivo, m);
  }
  const ordem = [...MOTIVOS, SEM_MOTIVO];
  return [...porMotivo.values()].sort((a, b) => b.total - a.total || ordem.indexOf(a.motivo) - ordem.indexOf(b.motivo));
}

const SEM_ACESSO = 'Seu perfil não tem acesso a esta função.', SUMIU = 'Registro não encontrado.', MUDOU = 'Este caso já mudou de etapa. Atualize a tela.';
function pedidoDe(ctx, p) {
  if (!QUEM_DECIDE.includes(ctx.u.perfil)) throw new Erro(403, SEM_ACESSO);
  const corpo = p && typeof p === 'object' ? p : {};
  const decisao = corpo.decisao;
  if (decisao !== 'recuperado' && decisao !== 'perdido') throw new Erro(400, 'Decisão: escolha Recuperado ou Perdido.');
  const nota = require('./base').texto(corpo.nota, 'Nota', { max: 500 });
  const valor = corpo.valor === undefined || corpo.valor === null || corpo.valor === '' ? undefined : corpo.valor;
  if (valor !== undefined && !GESTAO.includes(ctx.u.perfil)) throw new Erro(403, 'Só a coordenação técnica ou a diretoria mudam o valor do orçamento.');
  return { decisao, nota, valor };
}
const recuperar = async (ctx, casoId, { nota, valor }) => {
  const r = await D().transicao(ctx, casoId, 'recuperar-orcamento', { nota, ...(valor !== undefined ? { valor } : {}) });
  return (r && r.avisos) || [];
};
const fecho = (ctx, { decisao, nota }) => ({ situacao: decisao, decidido_em: ctx.agora(), decidido_por_id: String(ctx.u.id), decidido_por_nome: ctx.u.nome, nota });

// O caso ainda recusado, lido agora: a decisão e a reabertura só valem enquanto ele está em "Orçamento recusado".
async function casoRecusado(ctx, casoId) {
  const { caso } = await D().casoPorId(ctx, casoId, { modulo: 'indicacoes', funil: FUNIL });
  if (caso.etapa !== ETAPA) throw new Erro(409, MUDOU);
  return caso;
}
async function decidirCaso(ctx, casoId, p) {
  const pedido = pedidoDe(ctx, p), n = inteiro(casoId);
  if (!GESTAO.includes(ctx.u.perfil)) throw new Erro(403, SEM_ACESSO);
  if (!n) throw new Erro(404, SUMIU);
  const r = await umPorVez(`recusa-caso:${n}`, async () => {
    const caso = await casoRecusado(ctx, n), ja = linhaDaEntrada(ctx, caso);
    if (ja) return { id: ja.id };                   // a rotina registrou nesse meio-tempo: vale a decisão pela linha dela
    const avisos = pedido.decisao === 'recuperado' ? await recuperar(ctx, n, pedido) : [];
    ctx.db.tx(() => {
      const nova = linhaDaEntrada(ctx, caso), id = nova ? nova.id : ctx.db.ins('recusas', { ...linhaDoCaso(ctx, caso, caso.movidoEm || ctx.agora()), situacao: 'aberta' });
      ctx.db.upd('recusas', id, fecho(ctx, pedido));
      ctx.auditar(`recusas.${pedido.decisao}`, `recusa:${id}`, { casoId: n, semRotina: true, ...(pedido.nota ? { nota: pedido.nota } : {}) });
    });
    return { feito: { ok: true, situacao: pedido.decisao, avisos } };
  });
  return r.feito || decidir(ctx, r.id, p);
}

async function reabrir(ctx, id, p) {
  if (!GESTAO.includes(ctx.u.perfil)) throw new Erro(403, SEM_ACESSO);
  const motivo = require('./base').texto(p && p.motivo, 'Motivo', { min: 10, max: 500 }), n = inteiro(id);
  if (!n) throw new Erro(404, SUMIU);
  return umPorVez(`recusa:${n}`, async () => {
    const l = ctx.db.get('SELECT * FROM recusas WHERE id = ?', n);
    if (!l) throw new Erro(404, SUMIU);
    if (l.situacao !== 'perdido' && l.situacao !== 'definitivo') throw new Erro(409, l.situacao === 'aberta' ? 'Esta recusa já está aberta.' : 'O orçamento desta recusa já foi recuperado.');
    const caso = await casoRecusado(ctx, l.caso_id), atual = linhaDaEntrada(ctx, caso);
    if (atual && atual.id !== l.id) throw new Erro(409, 'A parceira recusou este orçamento de novo: a recusa que vale é a mais recente.');
    const resp = responsavelDe(ctx, caso) || { id: String(ctx.u.id), nome: ctx.u.nome };
    const followupId = ctx.db.tx(() => {
      // quem reabre pode não estar no cadastro (diretoria pelo administrador do Bitrix24): sem quem receba, reabre sem follow-up
      const cadastrado = ctx.db.get(`SELECT 1 AS ok FROM colaboradores WHERE bitrix_id = ? AND ativo = 1 AND perfil IN (${RESPONSAVEIS.map(() => '?').join(', ')})`, resp.id, ...RESPONSAVEIS);
      const f = cadastrado ? agendar(ctx, l, resp) : null;
      ctx.db.upd('recusas', l.id, { situacao: 'aberta', decidido_em: null, decidido_por_id: null, decidido_por_nome: null, nota: null, responsavel_id: resp.id, responsavel_nome: resp.nome, followup_id: f });
      ctx.auditar('recusas.reabrir', `recusa:${l.id}`, { casoId: l.caso_id, de: l.situacao, motivo, followupId: f });
      return f;
    });
    const avisos = followupId ? [] : ['A recusa foi reaberta sem follow-up: nenhum comercial ou diretor cadastrado para receber.'];
    try { await D().historico.registrar(ctx, { casoId: l.caso_id, tipo: 'parceira', titulo: 'Recusa do orçamento reaberta', texto: motivo }); }
    catch (e) { console.error(`${new Date().toISOString()} recusas: o histórico da reabertura da recusa ${l.id} não foi gravado — ${String((e && e.message) || e).slice(0, 200)}`); avisos.push('O registro no histórico do caso não foi gravado.'); }
    return { ok: true, situacao: 'aberta', avisos };
  });
}

async function decidir(ctx, id, p) {
  const { decisao, nota, valor } = pedidoDe(ctx, p), n = inteiro(id);
  if (!n) throw new Erro(404, SUMIU);
  return umPorVez(`recusa:${n}`, async () => {
    const l = ctx.db.get('SELECT * FROM recusas WHERE id = ?', n);
    if (!l || (ctx.u.perfil === 'comercial' && l.responsavel_id !== String(ctx.u.id))) throw new Erro(404, 'Registro não encontrado.');
    if (l.situacao !== 'aberta') throw new Erro(409, l.situacao === 'definitivo' ? 'Esta recusa já é definitiva (mais de 15 dias sem recuperação).' : 'Esta recusa já foi decidida.');
    const avisos = decisao === 'recuperado' ? await recuperar(ctx, l.caso_id, { nota, valor }) : [];
    ctx.db.tx(() => {
      ctx.db.upd('recusas', l.id, fecho(ctx, { decisao, nota }));
      ctx.auditar(`recusas.${decisao}`, `recusa:${l.id}`, { casoId: l.caso_id, ...(nota ? { nota } : {}) });
    });
    // O follow-up sai da agenda: concluído com a decisão. Se alguém já o fechou (ou ele é de outra pessoa), a decisão vale igual.
    const f = l.followup_id ? ctx.db.get("SELECT id, responsavel_id FROM followups WHERE id = ? AND status = 'aberto'", l.followup_id) : null;
    if (f) {
      try { D().followups.concluir(ctx, f.id, { nota: `${decisao === 'recuperado' ? 'Recuperado: orçamento reenviado à parceira' : 'Perdido'}${nota ? ` — ${nota}` : ''}` }); }
      catch (e) { if (!e || !(e.status >= 400 && e.status < 500)) throw e; avisos.push('O follow-up desta recusa não foi concluído: feche-o na agenda.'); }
    }
    return { ok: true, situacao: decisao, avisos };
  });
}

module.exports = {
  recusas: { sincronizar, decidir, decidirCaso, reabrir, listar, porFollowup, resumoPorMotivo, lerMotivo, MOTIVOS, SEM_MOTIVO, PREFIXO, DIAS_DEFINITIVO, OQUE, SITUACOES },
};
