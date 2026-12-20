'use strict';
// Uma operação de cada vez por registro e o que fica guardado por uns minutos (ARQUITETURA.md, seção 5). Vale dentro deste
// processo: entre o CRM e o Portal do Parceiro não há trava (são dois processos) — quem grava confere de novo depois (D.transicao).
//
// await D.umPorVez(chave, fazer) → o que fazer() devolver. Uma trava só para o CRM inteiro: dois módulos que mexem no mesmo
//   registro usam a mesma chave e esperam um pelo outro (o aviso à parceira de #anuencias e o de #ia, o envio da mensagem 1
//   das duas telas). Chaves em uso: 'caso:<id>' (D.transicao), 'msg1:<id>' (envios da mensagem 1), 'parceira:<id>' (mensagem
//   à parceira sobre o caso), 'pub:<id>', 'fatura:<id>', 'diligencia:<id>', 'gerar:<AAAA-MM>'… — o prefixo diz o que é. Quem já
//   está dentro de uma chave não pede a mesma de novo (esperaria por si mesmo).
// D.REPETIDO_MS · D.recente(ctx, quando) — a janela da mensagem repetida: a mesma mensagem sobre o mesmo item a menos disto da
//   anterior é o mesmo pedido repetido (clique dobrado, duas telas) e não sai outra vez (409).
// await D.guardado(ctx, chave, ms, carregar, { gravacoes = true }) → o que carregar() devolveu, guardado por `ms` (pelo relógio
//   do app, ctx.agora) para o cliente do Bitrix24 deste pedido (o de exemplo e o de verdade nunca se misturam). Com gravacoes,
//   qualquer gravação deste cliente no Bitrix24 (bx.gravacoes) descarta o guardado na próxima leitura; sem, só o tempo ou
//   D.esquecer. A carga roda como um pedido à parte: quem desiste sai na hora com o motivo do sinal dele, sem cancelá-la para os
//   outros que esperam por ela (só é cancelada quando ninguém mais espera); falha não fica guardada. O que é guardado
//   é de todos: só o que não depende de quem pede (a permissão é conferida antes).
// D.esquecer(ctx, prefixo) — descarta o que está guardado com chave que começa com o prefixo (quem gravou sabe o que mudou).
const filas = new Map();
async function umPorVez(chave, fazer) {
  const minha = (filas.get(chave) || Promise.resolve()).then(() => fazer());
  const fim = minha.catch(() => {});            // quem vem atrás espera o fim, tenha dado certo ou não
  filas.set(chave, fim);
  try { return await minha; } finally { if (filas.get(chave) === fim) filas.delete(chave); }
}

const REPETIDO_MS = 10 * 60000;
const recente = (ctx, quando) => { const t = Date.parse(quando || ''); return Number.isFinite(t) && Date.parse(ctx.agora()) - t < REPETIDO_MS; };

// crm/bitrix.js entra na primeira carga: ele importa o domínio (dominio/base.js) e a ordem de carga não pode importar.
let bitrix = null;
const aParte = (sinal, fazer) => (bitrix || (bitrix = require('../bitrix'))).noPedido(sinal, fazer);
const porCliente = new WeakMap();
const versao = (bx, gravacoes) => (gravacoes && bx && typeof bx.gravacoes === 'function' ? bx.gravacoes() : 0);
function guardado(ctx, chave, ms, carregar, { gravacoes = true } = {}) {
  const bx = ctx.bx;
  let mapa = porCliente.get(bx);
  if (!mapa) { mapa = new Map(); porCliente.set(bx, mapa); }
  const agora = Date.parse(ctx.agora()), v = versao(bx, gravacoes);
  let g = mapa.get(chave);
  // relógio que voltou (o modo de exemplo e os testes mexem nele) também invalida
  if (!(g && g.v === v && agora >= g.desde && agora < g.ate)) {
    if (mapa.size > 200) for (const [k, x] of mapa) if (!(agora >= x.desde && agora < x.ate)) mapa.delete(k);
    const item = { v, desde: agora, ate: agora + ms, promessa: null, esperando: 0, fixo: false, feito: false, ctrl: new AbortController() };
    item.promessa = aParte(item.ctrl.signal, carregar);
    item.promessa.then(() => { item.feito = true; }, () => { item.feito = true; if (mapa.get(chave) === item) mapa.delete(chave); });
    mapa.set(chave, item);
    g = item;
  }
  return esperarPor(g, ctx.sinal, () => { if (mapa.get(chave) === g) mapa.delete(chave); });
}
// Cada pedido espera a carga pelo próprio sinal: quem desiste (foi embora, o prazo do GET passou) sai na hora com o motivo
// do sinal dele; a carga continua para os outros e só é cancelada quando não sobra ninguém esperando por ela.
function esperarPor(item, sinal, descartar) {
  if (!sinal) { item.fixo = true; return item.promessa; }
  if (sinal.aborted) return Promise.reject(sinal.reason);
  item.esperando += 1;
  return new Promise((ok, recusar) => {
    let saiu = false;
    const sair = () => { if (saiu) return false; saiu = true; item.esperando -= 1; sinal.removeEventListener('abort', desistir); return true; };
    function desistir() {
      if (!sair()) return;
      if (!item.fixo && !item.feito && item.esperando === 0) { descartar(); item.ctrl.abort(sinal.reason); }
      recusar(sinal.reason);
    }
    sinal.addEventListener('abort', desistir, { once: true });
    item.promessa.then((x) => { if (sair()) ok(x); }, (e) => { if (sair()) recusar(e); });
  });
}
function esquecer(ctx, prefixo) {
  const mapa = porCliente.get(ctx.bx);
  if (mapa) for (const k of [...mapa.keys()]) if (k.startsWith(prefixo)) mapa.delete(k);
}

module.exports = { umPorVez, REPETIDO_MS, recente, guardado, esquecer };
