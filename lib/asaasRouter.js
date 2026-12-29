'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');

// Faz o app falar com a conta Asaas certa. Cada empresa pode ter a própria chave; quem não tem usa a conta padrão.
// Dentro de `as(empresaId, fn)` todas as chamadas vão para o cliente da empresa (propaga por await, sem mudar o código chamador).
//   base: cliente padrão · clientFor(id): cliente da empresa (ou null) · idsComChave(): empresas que têm chave própria
//
// O que já existe (cobrança, assinatura, link) pertence à conta em que foi criado, mesmo que a empresa do card tenha mudado ou ganhado chave
// depois. Por isso as chamadas por id que dão 404 (nada foi feito) são tentadas nas outras contas. Criação nunca muda de conta.
const POR_ID = new Set(['getPayment', 'cancelPayment', 'updatePayment', 'pixQrCode', 'identificationField', 'receiveInCash', 'refund', 'getCustomer',
  'getSubscription', 'updateSubscription', 'cancelSubscription', 'getPaymentLink', 'deletePaymentLink']);

function createAsaasRouter({ base, clientFor, idsComChave = () => [] }) {
  const als = new AsyncLocalStorage();
  const dono = new Map();   // id no Asaas -> conta ('' = padrão), aprendido pelo uso
  const cliente = id => { const c = id ? clientFor(id) : base; return c && c.enabled ? c : null; };
  const current = () => { const id = als.getStore(); return (id && cliente(id)) || base; };
  // todas as contas ligadas, as das empresas primeiro: [{ empresaId, c }]
  const contas = () => [...idsComChave(), ''].map(empresaId => ({ empresaId, c: cliente(empresaId) })).filter((x, i, a) => x.c && a.findIndex(y => y.c === x.c) === i);

  // Junta a lista de todas as contas. Uma conta com problema (chave trocada, por exemplo) não esconde as outras; só falha se nenhuma responder.
  const deTodas = async metodo => {
    const out = new Map(), l = contas().filter(x => x.c[metodo]); let erro, ok = 0;
    for (const { empresaId, c } of l) {
      try { for (const p of await c[metodo]()) if (!out.has(p.id)) { out.set(p.id, p); dono.set(p.id, empresaId); } ok++; }
      catch (e) { erro = e; }
    }
    if (erro && !ok) throw erro;
    return [...out.values()];
  };
  const porId = metodo => async (id, ...args) => {
    const l = [], poe = c => { if (c && c[metodo] && !l.includes(c)) l.push(c); };
    if (dono.has(id)) poe(cliente(dono.get(id)));
    poe(current()); contas().forEach(x => poe(x.c));
    let primeiro;
    for (const c of l) {
      try { const r = await c[metodo](id, ...args); const x = contas().find(y => y.c === c); if (x) dono.set(id, x.empresaId); return r; }
      catch (e) { if (e.status !== 404) throw e; primeiro ||= e; }
    }
    throw primeiro;
  };
  const own = {
    as: (empresaId, fn) => als.run(empresaId ? String(empresaId) : null, fn),
    // para laços de sincronização: vale até o próximo use(); chame use(null) ao terminar
    use: empresaId => als.enterWith(empresaId ? String(empresaId) : null),
    get empresaAtual() { return als.getStore() || null; },
    get enabled() { return als.getStore() ? current().enabled : base.enabled || contas().length > 0; },
    contas: () => contas().map(x => x.empresaId),
    contaPropria: empresaId => !!(empresaId && cliente(empresaId)),
    // lote de cobranças em aberto de todas as contas (os ids do Asaas são únicos entre contas)
    activePayments: () => deTodas('activePayments'),
    reversedPayments: () => deTodas('reversedPayments'),
  };
  return new Proxy(own, {
    get(t, k) {
      if (k in t) return t[k];
      const c = current(), v = c[k];
      if (typeof v !== 'function') return v;
      return POR_ID.has(k) ? porId(k) : v.bind(c);
    },
  });
}
module.exports = { createAsaasRouter };
