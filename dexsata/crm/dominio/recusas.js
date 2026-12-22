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

async function sincronizar(ctx) {
  const criadas = [], definitivas = [], falhas = [], hoje = ctx.hoje();
  const casos = await recusadosNoBitrix(ctx);
  for (const caso of casos) {
    try {
      // a entrada na etapa: MOVED_TIME; sem ele, a primeira vez que a rotina vê o caso recusado (uma recusa aberta por caso)
      const em = caso.movidoEm || '';
      const ja = em ? ctx.db.get('SELECT id FROM recusas WHERE caso_id = ? AND recusado_em = ?', caso.id, em)
        : ctx.db.get("SELECT id FROM recusas WHERE caso_id = ? AND situacao IN ('aberta', 'perdido', 'definitivo') ORDER BY id DESC LIMIT 1", caso.id);
      if (ja) continue;
      const recusadoEm = em || ctx.agora(), m = lerMotivo(caso.motivoEncerramento), velha = diasEntre(diaBR(recusadoEm) || hoje, hoje) > DIAS_DEFINITIVO;
      const linha = {
        caso_id: caso.id, numero: caso.numero || '', cliente: caso.cliente || '', empresa_id: caso.empresaId || null, empresa: caso.empresa || '',
        valor: Math.round((caso.orcamento.valor || 0) * 100), recusado_em: recusadoEm, motivo: m.motivo, detalhe: m.detalhe, criado_em: ctx.agora(),
      };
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
        const followupId = D().followups.criar(ctx, {
          casoId: caso.id, cliente: caso.cliente || '', quando: R.somaUteis(hoje, DIAS_UTEIS_FOLLOWUP), oque: OQUE, canal: 'Telefone', responsavelId: resp.id,
          detalhe: `A parceira ${caso.empresa || ''} recusou o orçamento ${caso.numero} (${reais(linha.valor / 100)}) no Portal. Motivo: ${textoDoMotivo(m)}.\nConverse com a parceira e marque Recuperado (o orçamento volta para ela aprovar) ou Perdido. Sem decisão em ${DIAS_DEFINITIVO} dias, a recusa vira definitiva.`.slice(0, 2000),
        });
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
    const dia = diaBR(l.recusado_em);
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
  return new Map(ctx.db.all(`SELECT * FROM recusas WHERE followup_id IN (${lista.map(() => '?').join(', ')})`, ...lista).map((l) => [l.followup_id, mapa(l)]));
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

async function decidir(ctx, id, p) {
  if (!QUEM_DECIDE.includes(ctx.u.perfil)) throw new Erro(403, 'Seu perfil não tem acesso a esta função.');
  const corpo = p && typeof p === 'object' ? p : {};
  const decisao = corpo.decisao;
  if (decisao !== 'recuperado' && decisao !== 'perdido') throw new Erro(400, 'Decisão: escolha Recuperado ou Perdido.');
  const nota = require('./base').texto(corpo.nota, 'Nota', { max: 500 });
  const valor = corpo.valor === undefined || corpo.valor === null || corpo.valor === '' ? undefined : corpo.valor;
  if (valor !== undefined && !GESTAO.includes(ctx.u.perfil)) throw new Erro(403, 'Só a coordenação técnica ou a diretoria mudam o valor do orçamento.');
  const n = inteiro(id);
  if (!n) throw new Erro(404, 'Registro não encontrado.');
  return umPorVez(`recusa:${n}`, async () => {
    const l = ctx.db.get('SELECT * FROM recusas WHERE id = ?', n);
    if (!l || (ctx.u.perfil === 'comercial' && l.responsavel_id !== String(ctx.u.id))) throw new Erro(404, 'Registro não encontrado.');
    if (l.situacao !== 'aberta') throw new Erro(409, l.situacao === 'definitivo' ? 'Esta recusa já é definitiva (mais de 15 dias sem recuperação).' : 'Esta recusa já foi decidida.');
    let avisos = [];
    if (decisao === 'recuperado') {
      const r = await D().transicao(ctx, l.caso_id, 'recuperar-orcamento', { nota, ...(valor !== undefined ? { valor } : {}) });
      avisos = (r && r.avisos) || [];
    }
    ctx.db.tx(() => {
      ctx.db.upd('recusas', l.id, { situacao: decisao, decidido_em: ctx.agora(), decidido_por_id: String(ctx.u.id), decidido_por_nome: ctx.u.nome, nota });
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
  recusas: { sincronizar, decidir, listar, porFollowup, resumoPorMotivo, lerMotivo, MOTIVOS, SEM_MOTIVO, PREFIXO, DIAS_DEFINITIVO, OQUE, SITUACOES },
};
