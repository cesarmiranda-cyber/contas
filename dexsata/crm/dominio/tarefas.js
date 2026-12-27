'use strict';
// CRM DEXSATA — a volta das tarefas do Bitrix24 e o espelho dos follow-ups (D.tarefas). Só as rotinas chamam.
// - prazosConcluidos(ctx): a pessoa concluiu a tarefa-espelho no Bitrix24 → o prazo em aberto fica cumprido no CRM, "sem protocolo",
//   com quem concluiu e quando na justificativa, e um aviso para o advogado juntar o comprovante. Prazo com o supervisor não muda.
// - espelharFollowups(ctx): cada follow-up em aberto tem uma tarefa no Bitrix24 (followups.tarefa_id). tarefa_sinal guarda o que a
//   tarefa já sabe ("aberto|<quando>"): diferente disso, a rotina leva a mudança. Tarefa concluída no Bitrix24 conclui o follow-up.
// Vale sempre o CRM: data ou responsável mudados na tarefa não mudam nada aqui.
const R = require('../../lib/regras');
const D = () => require('../dominio');
const br = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const diaBR = (v) => { const t = Date.parse(v || ''); return Number.isNaN(t) ? '' : R.hojeBR(new Date(t)); };
const anotar = (ctx, oQue, e) => console.error(`${ctx.agora()} tarefas: ${oQue} — ${String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 200)}`);
const TETO = 500;

async function quemConcluiu(ctx, t) {
  let nome = '';
  if (t.fechadaPor) try { nome = await ctx.bx.nomeUsuario(t.fechadaPor); } catch { /* o nome é detalhe */ }
  const dia = diaBR(t.fechadaEm);
  return `Tarefa concluída no Bitrix24${nome ? ` por ${nome}` : ''}${dia ? ` em ${br(dia)}` : ''}`;
}

async function prazosConcluidos(ctx) {
  const linhas = ctx.db.all("SELECT id, tipo, cliente, tarefa_id, advogado_id FROM prazos WHERE status = 'aberto' AND tarefa_id IS NOT NULL ORDER BY data_interna, id LIMIT 2000");
  const feitos = [], falhas = [];
  if (!linhas.length) return { feitos, falhas };
  const tarefas = await ctx.bx.tarefas(linhas.map((p) => p.tarefa_id));
  for (const p of linhas) {
    const t = tarefas.get(p.tarefa_id);
    if (!t || !t.concluida) continue;
    try {
      await D().prazos.cumprir(ctx, p.id, { semProtocolo: `${await quemConcluiu(ctx, t)}. O comprovante de protocolo não foi anexado no CRM.` });
      feitos.push(p.id);
    } catch (e) {
      // fechado ou alterado por alguém neste instante: não há o que fazer
      if (e && e.status === 409) continue;
      if (!e || !e.status || e.status >= 500) throw e;
      falhas.push({ prazoId: p.id, erro: e.message });
      continue;
    }
    try {
      D().avisos.criar(ctx, { alvo: String(p.advogado_id), texto: `${p.tipo} · ${p.cliente}: o prazo foi dado como cumprido porque a tarefa foi concluída no Bitrix24. Se houve protocolo, anexe o comprovante na pasta do cliente. Se foi engano, crie o prazo de novo.` });
    } catch (e) { anotar(ctx, `o aviso do prazo ${p.id} não foi criado`, e); }
  }
  return { feitos, falhas };
}

const sinalDe = (f) => (f.status === 'aberto' ? `aberto|${f.quando}` : f.status);
function tarefaDe(f) {
  const recusa = f.oque === D().recusas.OQUE;
  return {
    titulo: `${f.oque}${f.cliente ? ` · ${f.cliente}` : ''}`,
    descricao: [`Follow-up nº ${f.id} do CRM DEXSATA${f.canal ? ` · ${f.canal}` : ''}`, f.detalhe || '',
      recusa ? 'Marque Recuperado ou Perdido no CRM, em "Agenda de follow-up": concluir só esta tarefa não decide a recusa.' : 'Concluir esta tarefa conclui o follow-up no CRM. Para adiar, use a "Agenda de follow-up".'].filter(Boolean).join('\n'),
    responsavelId: f.responsavel_id, prazo: f.quando, ...(f.caso_id ? { negocioId: f.caso_id } : {}),
  };
}

async function espelharFollowups(ctx) {
  const db = ctx.db, r = { criadas: 0, mudadas: 0, concluidos: [], falhas: [] };
  // 1) o que foi concluído no Bitrix24 desde a última rodada
  const abertos = db.all("SELECT id, oque, tarefa_id FROM followups WHERE status = 'aberto' AND tarefa_id IS NOT NULL ORDER BY quando, id LIMIT 2000");
  if (abertos.length) {
    const tarefas = await ctx.bx.tarefas(abertos.map((f) => f.tarefa_id));
    for (const f of abertos) {
      const t = tarefas.get(f.tarefa_id);
      if (!t || !t.concluida || f.oque === D().recusas.OQUE) continue;
      try { D().followups.concluir(ctx, f.id, { nota: await quemConcluiu(ctx, t) }); r.concluidos.push(f.id); } catch (e) {
        if (e && e.status === 409) continue;
        if (!e || !e.status || e.status >= 500) throw e;
        r.falhas.push({ followupId: f.id, erro: e.message });
      }
    }
  }
  // 2) o que mudou no CRM vai para a tarefa. Follow-up que já fechou sem nunca ter tido tarefa não ganha uma.
  const mudou = db.all(`SELECT * FROM followups WHERE (status = 'aberto' OR tarefa_id IS NOT NULL)
    AND COALESCE(tarefa_sinal, '') <> CASE WHEN status = 'aberto' THEN 'aberto|' || quando ELSE status END ORDER BY id LIMIT ${TETO}`);
  for (const f of mudou) {
    const gravar = (campos) => db.upd('followups', f.id, { tarefa_sinal: sinalDe(f), ...campos });
    const criar = async () => { gravar({ tarefa_id: await ctx.bx.criarTarefa(tarefaDe(f)) }); r.criadas++; };
    try {
      if (!f.tarefa_id) await criar();
      else {
        try {
          if (f.status === 'feito') await ctx.bx.concluirTarefa(f.tarefa_id);
          else if (f.status === 'cancelado') await ctx.bx.apagarTarefa(f.tarefa_id);
          else await ctx.bx.mudarTarefa(f.tarefa_id, { prazo: f.quando });
          gravar({});
          r.mudadas++;
        } catch (e) {
          if (!e || e.status !== 404) throw e;
          // a tarefa foi apagada no Bitrix24: follow-up aberto ganha outra; fechado, não há o que fechar
          if (f.status === 'aberto') await criar(); else gravar({});
        }
      }
    } catch (e) { r.falhas.push({ followupId: f.id, erro: String((e && e.message) || e) }); }
  }
  return r;
}

module.exports = { tarefas: { prazosConcluidos, espelharFollowups } };
