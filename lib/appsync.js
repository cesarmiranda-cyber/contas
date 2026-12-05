'use strict';
// Sincroniza as assinaturas de apps com os cards de um funil (padrão: "Licenças Apps", funil 54).
// 1 card = 1 serviço de 1 cliente. Cards da mesma empresa viram UMA assinatura com vários itens.
// Mão dupla (3 vias) para preço e próxima renovação; o serviço (campo "App") e o cliente são lidos do card.
const R = require('./rules');

const MAP_PADRAO = { preco: 'OPPORTUNITY', servico: 'UF_CRM_1771421879112', renovacao: 'UF_CRM_1771421893314', urlBitrix: 'UF_CRM_1764176978193' };
const ROTULOS = { preco: 'Preço mensal do serviço', servico: 'Serviço / app', renovacao: 'Próxima renovação (dia da cobrança)', urlBitrix: 'URL do Bitrix24 do cliente' };
const fail = (status, msg) => { const e = new Error(msg); e.status = status; return e; };

function createAppSync({ store, bitrix, db, persist, nextId, util }) {
  const cfg = () => { const d = db(); d.appsync ||= {}; return { categoria: '54', ativo: false, incluirPerdidos: false, etapas: [], ...d.appsync, map: { ...MAP_PADRAO, ...(d.appsync.map || {}) } }; };
  const itensDe = d => d.assinaturas.flatMap(a => a.itens.map(i => [a, i]));

  function ler(deal, map, M) {
    const g = (k, tipo) => (map[k] ? util.ler(tipo, deal[map[k]], { ...(M[map[k]] || {}), name: k }) : undefined);
    return { preco: g('preco', 'money'), servico: g('servico', 'text'), renovacao: g('renovacao', 'date'), url: g('urlBitrix', 'text') };
  }
  const servicoPor = (d, nome, preco) => {
    const n = String(nome || '').trim() || 'Serviço sem nome';
    let s = d.servicos.find(x => x.nome.toLowerCase() === n.toLowerCase());
    if (!s) { s = { id: nextId(d, 'S'), nome: n.slice(0, 100), fornecedor: '', parceiroId: 0, custoUnit: 0, precoUnit: preco || 0, diaPagto: 10, ativo: true, criadoPeloSync: true }; d.servicos.push(s); }
    return s;
  };

  // 3 vias para um item ligado a um card. Retorna { app:[campos], card:{campo:valor}, rot:[] }.
  function mesclar(a, it, deal, v, map, M, et, cliDe) {
    const base = (it.sync ||= { base: {} }).base ||= {}, r = { app: [], card: {}, rot: [] };
    for (const k of ['preco', 'renovacao']) {
      if (v[k] === undefined) continue;
      const av = k === 'preco' ? it.preco : it.proxima, dv = v[k], b = base[k];
      const meta = M[map[k]], push = () => { r.card[map[k]] = util.escrever(k === 'preco' ? 'money' : 'date', av, meta); r.rot.push(k); base[k] = av; };
      const pode = meta && !meta.somenteLeitura && util.PUSHAVEL.has(meta.tipo), vazio = x => x === '' || x === 0 || x === null || x === undefined;
      const aplicar = x => { if (k === 'preco') it.preco = x; else it.proxima = x; r.app.push(k); };
      if (b === undefined) { base[k] = dv; if (dv !== av) { if (vazio(dv) && !vazio(av) && pode) push(); else aplicar(dv); } continue; }
      if (dv !== b) { if (dv !== av) aplicar(dv); base[k] = dv; } else if (av !== b) { if (pode) push(); else base[k] = av; }
    }
    if (v.servico) { const s = servicoPor(db(), v.servico, it.preco); if (it.servicoId !== s.id) { it.servicoId = s.id; r.app.push('servico'); } }
    const perdido = util.perdido(deal);
    if (perdido !== !!it.encerrado) { it.encerrado = perdido; r.app.push('status'); }
    if (it.proxima) { const dia = +it.proxima.slice(8, 10); if (dia && a.diaCobranca !== dia && a.itens.filter(x => !x.encerrado).length <= 1) a.diaCobranca = dia; }
    const c = cliDe(deal);
    for (const k of ['empresa', 'cnpj', 'telefone', 'email', 'contato']) if (c[k] && a.cliente[k] !== c[k]) a.cliente[k] = c[k];
    if (v.url && v.url !== a.cliente.urlBitrix) a.cliente.urlBitrix = v.url;
    it.etapa = et[deal.STAGE_ID] || it.etapa || ''; it.dealRemovido = false;
    a.ativa = a.itens.some(x => !x.encerrado);
    return r;
  }

  async function rodar() {
    if (!bitrix.enabled) throw fail(503, 'Bitrix24 não configurado (informe o webhook em Configurações).');
    const c = cfg(), d = db(), M = await util.campos(true), et = await util.etapas(c.categoria);
    const deals = await bitrix.listAll('crm.deal.list', { filter: { CATEGORY_ID: c.categoria }, select: ['*', 'UF_*'], order: { ID: 'ASC' } });
    const cliDe = await util.clientes(deals), res = { cards: deals.length, importados: 0, doApp: 0, doCard: 0, semAlteracao: 0, assinaturas: 0, removidos: 0, foraDasEtapas: 0, erros: [] };
    const porDeal = new Map(itensDe(d).filter(([, i]) => i.dealId).map(([a, i]) => [String(i.dealId), [a, i]]));
    for (const deal of deals) {
      try {
        const v = ler(deal, c.map, M), achado = porDeal.get(String(deal.ID));
        if (achado) {
          const [a, it] = achado, r = mesclar(a, it, deal, v, c.map, M, et, cliDe);
          if (r.app.length) res.doApp++;
          if (await util.enviar(deal.ID, r.card, r.rot.map(k => ROTULOS[k]))) res.doCard++;
          if (!r.app.length && !r.rot.length) res.semAlteracao++;
          continue;
        }
        if (util.perdido(deal) && !c.incluirPerdidos) continue;
        if (c.etapas?.length && !c.etapas.includes(deal.STAGE_ID)) { res.foraDasEtapas++; continue; }
        const cl = cliDe(deal), chave = deal.COMPANY_ID && deal.COMPANY_ID !== '0' ? `C${deal.COMPANY_ID}` : `T${String(deal.TITLE || '').trim().toLowerCase()}`;
        let a = d.assinaturas.find(x => x.syncKey === chave);
        if (!a) {
          a = { id: nextId(d, 'A'), criadaEm: new Date().toISOString(), syncKey: chave, companyId: +deal.COMPANY_ID || undefined, cliente: { empresa: cl.empresa, cnpj: cl.cnpj, telefone: cl.telefone, email: cl.email, contato: cl.contato, urlBitrix: v.url || '' },
            itens: [], diaCobranca: +(v.renovacao || '').slice(8, 10) || 10, inicio: R.toDay(deal.DATE_CREATE) || R.todayBR(), fim: '', forma: 'UNDEFINED', comissoes: [], ativa: true, obs: '' };
          d.assinaturas.unshift(a); res.assinaturas++;
        }
        const s = servicoPor(d, v.servico, v.preco);
        const it = { servicoId: s.id, qtd: 1, preco: v.preco ?? null, dealId: +deal.ID, proxima: v.renovacao || '', etapa: et[deal.STAGE_ID] || '', encerrado: util.perdido(deal), sync: { base: { preco: v.preco, renovacao: v.renovacao } } };
        a.itens.push(it); a.ativa = a.itens.some(x => !x.encerrado); res.importados++;
      } catch (e) { res.erros.push(`Card ${deal.ID}: ${e.message}`.slice(0, 200)); }
    }
    const ids = new Set(deals.map(x => String(x.ID)));
    for (const [, it] of itensDe(d)) if (it.dealId && !ids.has(String(it.dealId)) && !it.dealRemovido) { it.dealRemovido = true; res.removidos++; }
    d.appsync = { ...(d.appsync || {}), ultimo: { em: new Date().toISOString(), ...res } }; persist(d);
    if (res.importados || res.doApp || res.doCard) store.log('apps', `Sync funil ${c.categoria}: ${res.importados} item(ns) importado(s), ${res.doApp} atualizado(s) pelo card, ${res.doCard} enviado(s) ao card`);
    return res;
  }

  // Depois de editar uma assinatura no app: envia preço/renovação alterados dos itens ligados a cards.
  async function aposSalvar(a) {
    const c = cfg(); if (!c.ativo || !bitrix.enabled) return;
    const M = await util.campos(), et = await util.etapas(c.categoria);
    for (const it of a.itens.filter(x => x.dealId)) {
      const deal = (await bitrix.call('crm.deal.get', { id: it.dealId })).result; if (!deal || !deal.ID) { it.dealRemovido = true; continue; }
      const r = mesclar(a, it, deal, ler(deal, c.map, M), c.map, M, et, await util.clientes([deal]));
      await util.enviar(it.dealId, r.card, r.rot.map(k => ROTULOS[k]));
    }
  }

  async function estado(funil) {
    const c = cfg(), out = { config: { categoria: c.categoria, ativo: c.ativo, incluirPerdidos: c.incluirPerdidos, etapas: c.etapas || [], map: c.map }, rotulos: ROTULOS, ultimo: db().appsync?.ultimo || null, funis: [], campos: [] };
    if (!bitrix.enabled) { out.aviso = 'Bitrix24 não configurado.'; return out; }
    out.funis = await util.funis(); out.etapasFunil = await util.etapasLista(/^\d+$/.test(String(funil || '')) ? funil : c.categoria);
    out.campos = Object.values(await util.campos(true)).map(({ name, tipo, label, somenteLeitura }) => ({ name, tipo, label, somenteLeitura })).sort((x, y) => x.label.localeCompare(y.label, 'pt-BR'));
    return out;
  }
  function salvar(b = {}) {
    const d = db(), atual = cfg(), cat = b.categoria === undefined ? atual.categoria : String(parseInt(b.categoria, 10));
    if (!/^\d+$/.test(cat)) throw fail(400, 'Funil inválido.');
    const map = { ...atual.map };
    for (const k of Object.keys(MAP_PADRAO)) if (b.map && b.map[k] !== undefined) { const v = String(b.map[k] || ''); if (v && !/^[A-Z][A-Z0-9_]*$/.test(v)) throw fail(400, 'Campo inválido.'); map[k] = v; }
    let etapasSel = atual.etapas || [];
    if (b.etapas !== undefined) { if (!Array.isArray(b.etapas) || b.etapas.length > 100 || b.etapas.some(x => !/^[A-Za-z0-9_:.-]{1,60}$/.test(String(x)))) throw fail(400, 'Etapas inválidas.'); etapasSel = [...new Set(b.etapas.map(String))]; }
    else if (cat !== atual.categoria) etapasSel = [];
    const mudou = cat !== atual.categoria || JSON.stringify(map) !== JSON.stringify(atual.map);
    d.appsync = { ...(d.appsync || {}), categoria: cat, ativo: b.ativo === undefined ? atual.ativo : !!b.ativo, incluirPerdidos: b.incluirPerdidos === undefined ? atual.incluirPerdidos : !!b.incluirPerdidos, etapas: etapasSel, map };
    if (mudou) for (const [, it] of itensDe(d)) if (it.sync) it.sync.base = {};
    persist(d); return estado();
  }
  return { rodar, aposSalvar, estado, salvar, ativo: () => cfg().ativo && bitrix.enabled };
}
module.exports = { createAppSync };
