'use strict';
// Sincronização das licenças com os cards de um funil do Bitrix24 (padrão: funil 0 / "Geral").
// Regra de mão dupla com 3 vias: guardamos o último valor sincronizado de cada campo (base).
//   • campo mudou no card  → vale o card (atualiza a licença);  • mudou só no app → o app grava no card.
// O cadastro do cliente (empresa, CNPJ, telefone, e-mail) vem da empresa do card (somente leitura aqui).
const R = require('./rules');
const PRD = require('./produtos');

const ATTRS = { produto: 'text', urlBitrix: 'text', valorCliente: 'money', custoBitrix: 'money', vencimento: 'date', pagoBitrixEm: 'date', primeiroVenc: 'date', parcelas: 'int' };
const ROTULOS = { produto: 'Produto / plano', valorCliente: 'Valor cobrado do cliente', custoBitrix: 'Valor pago ao Bitrix24', vencimento: 'Vencimento da assinatura', pagoBitrixEm: 'Data do pagamento ao Bitrix24', primeiroVenc: 'Vencimento da 1ª parcela', parcelas: 'Número de parcelas', urlBitrix: 'URL do Bitrix24 do cliente' };
// Padrão do portal da Manda4 (campos do funil geral): plano, renovação, URL do Bitrix do cliente e valores pagos.
const MAP_PADRAO = { produto: 'UF_CRM_1762467264536', valorCliente: 'UF_CRM_1731939357504', vencimento: 'UF_CRM_1771112861536', custoBitrix: 'UF_CRM_1731939310309', pagoBitrixEm: '', primeiroVenc: '', parcelas: '', urlBitrix: 'UF_CRM_1764176978193' };
const PUSHAVEL = new Set(['string', 'integer', 'double', 'money', 'date', 'datetime', 'url']);
const normUrl = v => String(v || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
const fail = (status, msg) => { const e = new Error(msg); e.status = status; return e; };

function createLicSync({ store, bitrix, db, persist, nextId, empresaBitrix }) {
  const cfg = () => { const d = db(); d.sync ||= {}; return { categoria: '0', ativo: false, importar: false, incluirPerdidos: false, soComVencimento: true, etapas: [], ...d.sync, map: { ...MAP_PADRAO, ...(d.sync.map || {}) } }; };
  let meta = null, metaAt = 0;

  async function campos(force) {
    if (meta && !force && Date.now() - metaAt < 300000) return meta;
    const r = (await bitrix.call('crm.deal.fields')).result || {};
    meta = {};
    for (const [name, f] of Object.entries(r)) meta[name] = { name, tipo: f.type, label: f.formLabel || f.listLabel || f.title || name, somenteLeitura: !!f.isReadOnly, itens: Array.isArray(f.items) ? Object.fromEntries(f.items.map(i => [String(i.ID), i.VALUE])) : null, multiplo: !!f.isMultiple };
    metaAt = Date.now(); return meta;
  }
  async function funis() {
    const l = (await bitrix.call('crm.dealcategory.list').catch(() => ({ result: [] }))).result || [];
    return [{ id: '0', nome: 'Funil geral (padrão)' }, ...l.map(c => ({ id: String(c.ID), nome: c.NAME }))];
  }
  // Etapas do funil na ordem do Bitrix (para o usuário escolher quais importar).
  async function etapasLista(cat) {
    const ent = String(cat) === '0' ? 'DEAL_STAGE' : `DEAL_STAGE_${cat}`;
    const l = (await bitrix.call('crm.status.list', { filter: { ENTITY_ID: ent } }).catch(() => ({ result: [] }))).result || [];
    return l.sort((a, b) => (+a.SORT || 0) - (+b.SORT || 0)).map(x => ({ id: x.STATUS_ID, nome: x.NAME, tipo: x.EXTRA?.SEMANTICS === 'success' ? 'ganho' : x.EXTRA?.SEMANTICS === 'failure' ? 'perdido' : '' }));
  }
  async function etapas(cat) {
    const ent = String(cat) === '0' ? 'DEAL_STAGE' : `DEAL_STAGE_${cat}`;
    const l = (await bitrix.call('crm.status.list', { filter: { ENTITY_ID: ent } }).catch(() => ({ result: [] }))).result || [];
    return Object.fromEntries(l.map(s => [s.STATUS_ID, s.NAME]));
  }

  // valor do card -> valor do app (normalizado por tipo)
  function ler(tipo, bruto, m) {
    if (bruto === undefined || bruto === null || bruto === '') return tipo === 'money' ? 0 : tipo === 'int' ? 1 : '';
    if (Array.isArray(bruto)) bruto = bruto[0];
    if (bruto === false || bruto === undefined || bruto === null || bruto === '') return tipo === 'money' ? 0 : tipo === 'int' ? 1 : '';
    if (tipo === 'money') return Math.round((Number(String(bruto).split('|')[0].replace(',', '.')) || 0) * 100) / 100;
    if (tipo === 'date') return R.toDay(bruto);
    if (tipo === 'int') return Math.max(1, Math.min(60, parseInt(bruto, 10) || 1));
    if (m?.itens && m.itens[String(bruto)] !== undefined) return String(m.itens[String(bruto)]).slice(0, 200);
    return tipo === 'text' && m?.name === 'urlBitrix' ? normUrl(bruto) : String(bruto).trim().slice(0, 200);
  }
  const get = (l, a) => (a === 'urlBitrix' ? l.cliente?.urlBitrix || '' : l[a]);
  const set = (l, a, v) => { if (a === 'urlBitrix') l.cliente.urlBitrix = normUrl(v); else l[a] = v; };
  // valor do app -> campo do card
  const escrever = (tipo, v, m) => (tipo === 'money' && m?.tipo === 'money' ? `${v}|BRL` : tipo === 'int' ? Number(v) : tipo === 'text' ? String(v ?? '') : v === '' ? '' : v);

  function valoresDoCard(deal, map, M) {
    const out = {};
    for (const [a, tipo] of Object.entries(ATTRS)) { const f = map[a]; if (!f) continue; out[a] = ler(tipo, deal[f], { ...(M[f] || {}), name: a }); }
    return out;
  }

  async function clientes(deals) {
    const por = new Map();
    const cos = [...new Set(deals.map(d => d.COMPANY_ID).filter(x => x && x !== '0'))];
    for (let i = 0; i < cos.length; i += 50) {
      const ch = cos.slice(i, i + 50);
      const r = (await bitrix.call('crm.company.list', { filter: { ID: ch }, select: ['ID', 'TITLE', 'EMAIL', 'PHONE', 'UF_*'] }).catch(() => ({ result: [] }))).result || [];
      const rq = (await bitrix.call('crm.requisite.list', { filter: { ENTITY_TYPE_ID: 4, ENTITY_ID: ch }, select: ['ENTITY_ID', 'RQ_CNPJ', 'RQ_CPF', 'RQ_INN'] }).catch(() => ({ result: [] }))).result || [];
      for (const c of r) {
        let doc = R.findDoc(c, ['UF_CRM_CNPJ']);
        for (const q of rq.filter(x => String(x.ENTITY_ID) === String(c.ID))) doc = doc || R.findDoc(q, ['RQ_CNPJ', 'RQ_CPF', 'RQ_INN']);
        por.set(String(c.ID), { empresa: c.TITLE || '', cnpj: doc, email: c.EMAIL?.[0]?.VALUE || '', telefone: c.PHONE?.[0]?.VALUE || '' });
      }
    }
    const cts = [...new Set(deals.map(d => d.CONTACT_ID).filter(x => x && x !== '0'))];
    const nomes = new Map();
    for (let i = 0; i < cts.length; i += 50) {
      const r = (await bitrix.call('crm.contact.list', { filter: { ID: cts.slice(i, i + 50) }, select: ['ID', 'NAME', 'LAST_NAME', 'EMAIL', 'PHONE'] }).catch(() => ({ result: [] }))).result || [];
      for (const c of r) nomes.set(String(c.ID), { contato: [c.NAME, c.LAST_NAME].filter(Boolean).join(' '), email: c.EMAIL?.[0]?.VALUE || '', telefone: c.PHONE?.[0]?.VALUE || '' });
    }
    return d => {
      const co = por.get(String(d.COMPANY_ID)) || {}, ct = nomes.get(String(d.CONTACT_ID)) || {};
      return { empresa: co.empresa || String(d.TITLE || '').slice(0, 120), cnpj: co.cnpj || R.findDoc(d, ['UF_CRM_6675B86EE950A', 'UF_CRM_CNPJ', 'UF_CRM_1769045547817']), telefone: co.telefone || ct.telefone || '', email: co.email || ct.email || '', contato: ct.contato || '' };
    };
  }

  const perdido = d => d.STAGE_SEMANTIC_ID === 'F';
  const campoSelect = map => ['*', 'UF_*'];

  // Aplica a regra de 3 vias a uma licença ligada a um card. Retorna { deAmbos, paraApp, paraCard }.
  function mesclar(l, deal, vals, map, M, cliDe, etapasMap) {
    const base = (l.sync ||= { base: {} }).base ||= {};
    const r = { app: [], card: {}, rotulos: [] };
    for (const a of Object.keys(vals)) {
      const dv = vals[a], av = get(l, a), b = base[a];
      const vazio = v => v === '' || v === 0 || v === undefined || v === null;
      const podeEnviar = M[map[a]] && !M[map[a]].somenteLeitura && PUSHAVEL.has(M[map[a]].tipo);
      if (b === undefined) {   // primeira vez que vemos o campo: o card vence, exceto se ele estiver vazio e o app tiver valor
        base[a] = dv;
        if (dv !== av) { if (vazio(dv) && !vazio(av) && podeEnviar) { r.card[map[a]] = escrever(ATTRS[a], av, M[map[a]]); r.rotulos.push(a); base[a] = av; } else { set(l, a, dv); r.app.push(a); } }
        continue;
      }
      if (dv !== b) { if (dv !== av) { set(l, a, dv); r.app.push(a); } base[a] = dv; }
      else if (av !== b) { if (podeEnviar) { r.card[map[a]] = escrever(ATTRS[a], av, M[map[a]]); r.rotulos.push(a); } base[a] = av; }
    }
    const c = cliDe(deal);
    for (const k of ['empresa', 'cnpj', 'telefone', 'email', 'contato']) if (c[k] && l.cliente[k] !== c[k]) l.cliente[k] = c[k];
    const cancel = perdido(deal);
    if (cancel && l.status !== 'cancelada') { l.status = 'cancelada'; l.sync.canceladoPeloCard = true; r.app.push('status'); }
    else if (!cancel && l.status === 'cancelada' && l.sync.canceladoPeloCard) { l.status = 'ativa'; l.sync.canceladoPeloCard = false; r.app.push('status'); }
    PRD.conciliar(l);   // licença com vários produtos: o app manda no resumo; com um só, o card manda
    l.etapa = etapasMap[deal.STAGE_ID] || l.etapa || '';
    l.dealRemovido = false;
    return r;
  }

  async function enviar(dealId, fields, rotulos) {
    if (!Object.keys(fields).length) return false;
    const extra = fields.OPPORTUNITY !== undefined ? { IS_MANUAL_OPPORTUNITY: 'Y' } : {};
    await bitrix.call('crm.deal.update', { id: dealId, fields: { ...fields, ...extra }, params: { REGISTER_SONET_EVENT: 'N' } });
    await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: dealId, ENTITY_TYPE: 'deal', COMMENT: `App de Licenças atualizou o card: ${rotulos.map(a => ROTULOS[a]).join(', ')}.` } }).catch(() => {});
    return true;
  }

  // Sincronização completa do funil: importa cards novos e concilia os já ligados.
  async function rodar({ somenteLigadas = false } = {}) {
    if (!bitrix.enabled) throw fail(503, 'Bitrix24 não configurado (informe o webhook em Configurações).');
    const c = cfg(), d = db(), M = await campos(true), et = await etapas(c.categoria);
    const deals = await bitrix.listAll('crm.deal.list', { filter: { CATEGORY_ID: c.categoria }, select: campoSelect(c.map), order: { ID: 'ASC' } });
    const cliDe = await clientes(deals), res = { cards: deals.length, importadas: 0, doApp: 0, doCard: 0, semAlteracao: 0, removidas: 0, ignorados: 0, foraDasEtapas: 0, erros: [] };
    const porDeal = new Map(d.licencas.filter(l => l.dealId).map(l => [String(l.dealId), l]));
    for (const deal of deals) {
      try {
        const vals = valoresDoCard(deal, c.map, M); let l = porDeal.get(String(deal.ID));
        if (!l) {
          if (somenteLigadas || !c.importar || (perdido(deal) && !c.incluirPerdidos)) continue;
          if (c.etapas?.length && !c.etapas.includes(deal.STAGE_ID)) { res.foraDasEtapas++; continue; }   // etapa não escolhida para importação
          if (c.soComVencimento && c.map.vencimento && !vals.vencimento) { res.ignorados++; continue; }   // cards do funil que não são licenças (sem data de renovação)
          const cl = cliDe(deal);
          l = { id: nextId(d, 'L'), criadaEm: new Date().toISOString(), dealId: +deal.ID, lanc: { bitrix: [], cobranca: [], comissoes: [] }, cliente: { empresa: cl.empresa, cnpj: cl.cnpj, telefone: cl.telefone, email: cl.email, contato: cl.contato, urlBitrix: '' },
            produto: String(vals.produto || deal.TITLE || 'Licença Bitrix24').slice(0, 100), vencimento: '', custoBitrix: 0, pagoBitrixEm: '', valorCliente: 0, parcelas: 1, primeiroVenc: '', forma: 'UNDEFINED', comissoes: [], obs: '', status: 'ativa', companyId: +deal.COMPANY_ID || undefined, sync: { base: {} } };
          for (const [a, v] of Object.entries(vals)) set(l, a, v);
          l.sync.base = { ...vals }; if (!l.primeiroVenc) l.primeiroVenc = l.vencimento;
          if (!l.produto) l.produto = String(deal.TITLE || 'Licença Bitrix24').slice(0, 100);   // card sem plano: usa o título do card
          if (perdido(deal)) { l.status = 'cancelada'; l.sync.canceladoPeloCard = true; }
          l.etapa = et[deal.STAGE_ID] || ''; d.licencas.unshift(l); res.importadas++; continue;
        }
        const r = mesclar(l, deal, vals, c.map, M, cliDe, et);
        if (r.app.length) res.doApp++;
        if (await enviar(deal.ID, r.card, r.rotulos)) res.doCard++;
        if (!r.app.length && !r.rotulos.length) res.semAlteracao++;
      } catch (e) { res.erros.push(`Card ${deal.ID}: ${e.message}`.slice(0, 200)); }
    }
    const ids = new Set(deals.map(x => String(x.ID)));
    // Licença de card que não está no funil escolhido: some sozinha se não tem nenhum lançamento; senão fica marcada.
    res.limpas = 0;
    const temLanc = l => l.lanc?.bitrix?.length || l.lanc?.cobranca?.length || l.lanc?.comissoes?.length;
    const fora = d.licencas.filter(l => l.dealId && !ids.has(String(l.dealId)));
    const sai = deals.length ? new Set(fora.filter(l => !temLanc(l))) : new Set();   // funil vazio na resposta: só marca, não apaga
    if (sai.size) { d.licencas = d.licencas.filter(l => !sai.has(l)); res.limpas = sai.size; }
    for (const l of fora) if (!sai.has(l) && !l.dealRemovido) { l.dealRemovido = true; res.removidas++; }
    d.sync = { ...(d.sync || {}), ultimo: { em: new Date().toISOString(), ...res } }; persist(d);
    if (res.importadas || res.doApp || res.doCard) store.log('licenca', `Sync funil ${c.categoria}: ${res.importadas} importada(s), ${res.doApp} atualizada(s) pelo card, ${res.doCard} enviada(s) ao card`);
    return res;
  }

  // Depois de salvar uma licença no app: envia o que mudou para o card (ou cria o card, se ainda não existe).
  // Dados do cliente editados no app -> empresa/contato do card (senão o próximo sync devolveria o valor antigo).
  async function enviarCliente(l, deal) {
    const cl = l.cliente, enviados = [];
    const coId = deal.COMPANY_ID && deal.COMPANY_ID !== '0' ? deal.COMPANY_ID : l.companyId;
    if (coId) {
      const co = (await bitrix.call('crm.company.get', { id: coId })).result || {};
      const f = {};
      if (cl.empresa && cl.empresa !== co.TITLE) f.TITLE = cl.empresa;
      const cm = (arr, v, tipo) => { const x = (arr || [])[0]; if (v && (!x || x.VALUE !== v)) return x ? [{ ID: x.ID, VALUE: v, VALUE_TYPE: x.VALUE_TYPE || 'WORK' }] : [{ VALUE: v, VALUE_TYPE: 'WORK' }]; };
      const ph = cm(co.PHONE, cl.telefone), em = cm(co.EMAIL, cl.email);
      if (ph) f.PHONE = ph; if (em) f.EMAIL = em;
      if (Object.keys(f).length) { await bitrix.call('crm.company.update', { id: coId, fields: f }); enviados.push(...Object.keys(f).map(k => k.toLowerCase())); }
      const dig = String(cl.cnpj || '').replace(/\D/g, '');
      if (dig) {
        const rq = (await bitrix.call('crm.requisite.list', { filter: { ENTITY_TYPE_ID: 4, ENTITY_ID: coId }, select: ['ID', 'RQ_CNPJ', 'RQ_CPF'] }).catch(() => ({ result: [] }))).result || [];
        const q = rq[0], campo = dig.length === 11 ? 'RQ_CPF' : 'RQ_CNPJ';
        if (q && String(q[campo] || '').replace(/\D/g, '') !== dig) { await bitrix.call('crm.requisite.update', { id: q.ID, fields: { [campo]: dig } }); enviados.push('cnpj'); }
      }
    }
    if (cl.contato && deal.CONTACT_ID && deal.CONTACT_ID !== '0') {
      const ct = (await bitrix.call('crm.contact.get', { id: deal.CONTACT_ID }).catch(() => ({}))).result || {};
      const atual = [ct.NAME, ct.LAST_NAME].filter(Boolean).join(' ').trim();
      if (atual !== cl.contato) { const [n, ...r] = cl.contato.split(/\s+/); await bitrix.call('crm.contact.update', { id: deal.CONTACT_ID, fields: { NAME: n, LAST_NAME: r.join(' ') } }); enviados.push('contato'); }
    }
    return enviados;
  }


  // Campo de texto do card criado pelo app (vencimentos dos produtos, situação da cobrança).
  async function campoApp(nome, rotulo) {
    const full = `UF_CRM_${nome}`; let M = await campos();
    if (M[full]) return full;
    try { await bitrix.call('crm.deal.userfield.add', { fields: { FIELD_NAME: nome, EDIT_FORM_LABEL: rotulo, LIST_COLUMN_LABEL: rotulo, USER_TYPE_ID: 'string', XML_ID: nome, SHOW_FILTER: 'N', SETTINGS: { ROWS: 4 } } }); } catch (e) { if (!/exist|ERROR_ENTITY_FIELD_ALREADY|duplic/i.test(e.message)) throw e; }
    M = await campos(true); return M[full] ? full : null;
  }
  // Produtos da licença no card: aba Produtos (nome com o vencimento, valor do cliente) + campo "Vencimentos" + comentário na linha do tempo.
  async function enviarProdutos(l, dealId) {
    if (!(Array.isArray(l.produtos) && l.produtos.length)) return false;
    l.sync ||= { base: {} };
    const ps = l.produtos, linhas = PRD.linhasVencimento(l);
    const rows = ps.map(p => ({ ...(p.bitrixProductId ? { PRODUCT_ID: p.bitrixProductId } : {}), PRODUCT_NAME: `${p.produto}${p.vencimento ? ' — vence ' + PRD.dbr(p.vencimento) : ''}`.slice(0, 250), PRICE: p.valor, QUANTITY: 1, TAX_INCLUDED: 'N', DISCOUNT_TYPE_ID: 1, DISCOUNT_RATE: 0, DISCOUNT_SUM: 0 }));
    const h = JSON.stringify([rows, linhas]); if (l.sync.prodHash === h) return false;
    await bitrix.call('crm.deal.productrows.set', { id: dealId, rows });
    const fn = await campoApp('M4_VENCS', 'Vencimentos dos produtos').catch(() => null);
    if (fn) await bitrix.call('crm.deal.update', { id: dealId, fields: { [fn]: linhas.join('\n') }, params: { REGISTER_SONET_EVENT: 'N' } });
    await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: dealId, ENTITY_TYPE: 'deal', COMMENT: `Produtos da licença (App Manda4):\n${ps.map(p => `• ${p.produto} — vence ${PRD.dbr(p.vencimento) || '—'} — cliente paga R$ ${p.valor.toFixed(2).replace('.', ',')}`).join('\n')}` } }).catch(() => {});
    l.sync.prodHash = h; return true;
  }
  async function enviarTextoApp(dealId, nome, rotulo, texto) {
    const fn = await campoApp(nome, rotulo); if (!fn) return false;
    await bitrix.call('crm.deal.update', { id: dealId, fields: { [fn]: texto }, params: { REGISTER_SONET_EVENT: 'N' } }); return true;
  }
  async function comentar(dealId, texto) { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: dealId, ENTITY_TYPE: 'deal', COMMENT: texto } }).catch(() => {}); }

  async function aposSalvar(l, { vinculando = false } = {}) {
    const c = cfg(); if (!bitrix.enabled || (!c.ativo && !l.dealId)) return null;   // licença já ligada a um card sempre envia a edição; criar card novo só com a sincronização ativa
    const M = await campos();
    if (!l.dealId) {
      const co = await empresaBitrix(l.cliente, l.companyId); l.companyId = co;
      const f = { TITLE: `${l.produto} — ${l.cliente.empresa}`.slice(0, 255), CATEGORY_ID: c.categoria, COMPANY_ID: co, ...(l.contactId ? { CONTACT_ID: l.contactId } : {}) };
      const vals = { produto: l.produto, valorCliente: l.valorCliente, vencimento: l.vencimento, custoBitrix: l.custoBitrix, pagoBitrixEm: l.pagoBitrixEm, primeiroVenc: l.primeiroVenc, parcelas: l.parcelas, urlBitrix: l.cliente.urlBitrix };
      for (const [a, v] of Object.entries(vals)) { const fn = c.map[a]; if (fn && fn !== 'TITLE' && M[fn] && !M[fn].somenteLeitura && PUSHAVEL.has(M[fn].tipo)) f[fn] = escrever(ATTRS[a], v, M[fn]); }
      if (f.OPPORTUNITY !== undefined) f.IS_MANUAL_OPPORTUNITY = 'Y';
      const r = await bitrix.call('crm.deal.add', { fields: f, params: { REGISTER_SONET_EVENT: 'N' } });
      l.dealId = +r.result; l.sync = { base: Object.fromEntries(Object.entries(vals).filter(([a]) => c.map[a])) }; await enviarProdutos(l, l.dealId).catch(e => store.log('erro', `Produtos no card ${l.dealId}: ${e.message}`.slice(0, 300))); return { criado: l.dealId };
    }
    const deal = (await bitrix.call('crm.deal.get', { id: l.dealId })).result;
    if (!deal || !deal.ID) { l.dealRemovido = true; return null; }
    const cli = vinculando ? [] : await enviarCliente(l, deal);   // ao ligar a um card, os dados do card valem
    const vals = valoresDoCard(deal, c.map, M), cliDe = await clientes([deal]);
    const r = mesclar(l, deal, vals, c.map, M, cliDe, await etapas(c.categoria));
    await enviar(l.dealId, r.card, r.rotulos); await enviarProdutos(l, l.dealId).catch(e => store.log('erro', `Produtos no card ${l.dealId}: ${e.message}`.slice(0, 300))); return { enviados: [...r.rotulos, ...cli] };
  }

  async function estado(funil) {
    const c = cfg();
    const out = { config: { categoria: c.categoria, ativo: c.ativo, importar: !!c.importar, incluirPerdidos: c.incluirPerdidos, soComVencimento: c.soComVencimento, etapas: c.etapas || [], map: c.map }, rotulos: ROTULOS, atributos: ATTRS, ultimo: db().sync?.ultimo || null, funis: [], campos: [] };
    if (!bitrix.enabled) { out.aviso = 'Bitrix24 não configurado.'; return out; }
    out.funis = await funis(); out.etapasFunil = await etapasLista(/^\d+$/.test(String(funil || '')) ? funil : c.categoria);
    out.campos = Object.values(await campos(true)).map(({ name, tipo, label, somenteLeitura }) => ({ name, tipo, label, somenteLeitura })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
    return out;
  }
  // Licenças ligadas a cards que não estão mais no funil escolhido (ex.: importadas de outro funil por engano).
  // Só remove as que não têm nenhum lançamento financeiro nem cobrança vinculada; as demais ficam marcadas.
  async function limparOrfas({ dryRun = true } = {}) {
    if (!bitrix.enabled) throw fail(503, 'Bitrix24 não configurado.');
    const c = cfg(), d = db();
    const ids = new Set((await bitrix.listAll('crm.deal.list', { filter: { CATEGORY_ID: c.categoria }, select: ['ID'] })).map(x => String(x.ID)));
    const orfas = d.licencas.filter(l => l.dealId && !ids.has(String(l.dealId)));
    const livres = orfas.filter(l => !(l.lanc?.bitrix?.length || l.lanc?.cobranca?.length || l.lanc?.comissoes?.length));
    if (!dryRun) { const rm = new Set(livres); d.licencas = d.licencas.filter(l => !rm.has(l)); persist(d); store.log('licenca', `${livres.length} licença(s) de cards fora do funil ${c.categoria} removida(s)`); }
    return { orfas: orfas.length, removiveis: livres.length, comLancamentos: orfas.length - livres.length, removidas: dryRun ? 0 : livres.length, funil: c.categoria };
  }
  function salvar(b = {}) {
    const d = db(), atual = cfg();
    const cat = b.categoria === undefined ? atual.categoria : String(parseInt(b.categoria, 10));
    if (!/^\d+$/.test(cat)) throw fail(400, 'Funil inválido.');
    const map = { ...atual.map };
    for (const a of Object.keys(ATTRS)) if (b.map && b.map[a] !== undefined) { const v = String(b.map[a] || ''); if (v && !/^[A-Z][A-Z0-9_]*$/.test(v)) throw fail(400, 'Campo inválido.'); map[a] = v; }
    const mudouFunil = cat !== atual.categoria;
    let etapasSel = atual.etapas || [];
    if (b.etapas !== undefined) { if (!Array.isArray(b.etapas) || b.etapas.length > 100 || b.etapas.some(x => !/^[A-Za-z0-9_:.-]{1,60}$/.test(String(x)))) throw fail(400, 'Etapas inválidas.'); etapasSel = [...new Set(b.etapas.map(String))]; }
    else if (mudouFunil) etapasSel = [];
    d.sync = { ...(d.sync || {}), categoria: cat, ativo: b.ativo === undefined ? atual.ativo : !!b.ativo, importar: b.importar === undefined ? atual.importar : !!b.importar, incluirPerdidos: b.incluirPerdidos === undefined ? atual.incluirPerdidos : !!b.incluirPerdidos, soComVencimento: b.soComVencimento === undefined ? atual.soComVencimento : !!b.soComVencimento, etapas: etapasSel, map };
    if (mudouFunil || JSON.stringify(map) !== JSON.stringify(atual.map)) for (const l of d.licencas) if (l.sync) l.sync.base = {};   // mapeamento novo: reaprende a base sem sobrescrever nada
    persist(d); return estado();
  }
  return { rodar, aposSalvar, estadoCfg: cfg, estado, salvar, limparOrfas, ativo: () => cfg().ativo && bitrix.enabled, ATTRS, util: { enviarTextoApp, comentar, campos, clientes, etapas, etapasLista, funis, ler, enviar, escrever, perdido, normUrl, PUSHAVEL } };
}
module.exports = { createLicSync, ATTRS, MAP_PADRAO };
