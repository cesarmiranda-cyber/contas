'use strict';
const { consultarCnpj } = require('./cnpj');
const PRD = require('./produtos');
// Licenças Bitrix24 e assinaturas de apps (serviços mensais de parceiros).
// O cadastro (cliente, contrato, itens) fica no app; cada lançamento financeiro vira um título comum
// no Contas a pagar / Contas a receber (Bitrix), então aparece no DRE, no fluxo de caixa e na cobrança do Asaas.
const R = require('./rules');
const { createLicSync } = require('./licsync');
const { createAppSync } = require('./appsync');
const PL = require('./bitrixPlanos');

const fail = (status, msg) => { const e = new Error(msg); e.status = status; return e; };
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s));
const isComp = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
const money = v => { const n = Math.round(Number(String(v ?? '').replace(',', '.')) * 100) / 100; return Number.isFinite(n) && n >= 0 ? n : NaN; };
const txt = (v, n) => String(v ?? '').trim().slice(0, n);
const lastDay = comp => new Date(Date.UTC(+comp.slice(0, 4), +comp.slice(5, 7), 0)).getUTCDate();
const dayIn = (comp, d) => `${comp}-${String(Math.min(Math.max(1, +d || 1), lastDay(comp))).padStart(2, '0')}`;
const r2 = n => Math.round(n * 100) / 100;

function cliente(c = {}, { exigeDoc = true, lenient = false } = {}) {
  const empresa = txt(c.empresa, 120);
  if (empresa.length < 2) throw fail(400, 'Informe a empresa que contratou.');
  const cnpj = R.digits(c.cnpj);
  if (exigeDoc && !R.validDoc(cnpj)) throw fail(400, 'CNPJ/CPF inválido.');
  if (!exigeDoc && cnpj && !R.validDoc(cnpj)) throw fail(400, 'CNPJ/CPF inválido.');
  const email = txt(c.email, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail(400, 'E-mail inválido.');
  let url = txt(c.urlBitrix, 200).replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  if (url && !lenient && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url)) throw fail(400, 'URL do Bitrix24 do cliente inválida (ex.: empresa.bitrix24.com.br).');
  const out = { empresa, cnpj, telefone: txt(c.telefone, 40), email, contato: txt(c.contato, 100), urlBitrix: url };
  for (const [k, n] of [['fantasia', 120], ['logradouro', 200], ['numero', 20], ['complemento', 80], ['bairro', 80], ['cidade', 80], ['cep', 12]]) if (c[k]) out[k] = txt(c[k], n);
  if (c.uf) out.uf = txt(c.uf, 2).toUpperCase();
  if (out.cep) out.cep = R.digits(out.cep);
  return out;
}
function comissoes(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 10) throw fail(400, 'Comissões: no máximo 10.');
  return list.map(c => {
    const valor = money(c.valor), tipo = c.tipo === 'valor' ? 'valor' : 'pct';
    if (!(valor > 0) || (tipo === 'pct' && valor > 100)) throw fail(400, 'Comissão com valor inválido.');
    const parceiroId = c.parceiroId ? +c.parceiroId : 0, benef = txt(c.beneficiario, 120);
    if (!parceiroId && !benef) throw fail(400, 'Informe o parceiro/funcionário de cada comissão.');
    const venc = c.venc ? String(c.venc) : '';
    if (venc && !isDay(venc)) throw fail(400, 'Vencimento do split inválido.');
    return { parceiroId, beneficiario: benef, tipo, valor, base: c.base === 'valor' ? 'valor' : 'margem', modo: c.modo === 'vista' ? 'vista' : 'parcelado', ...(venc ? { venc } : {}) };
  });
}
const comissaoValor = (c, base) => r2(c.tipo === 'pct' ? base * c.valor / 100 : c.valor);
// Split da licença: % sobre o valor cobrado do cliente ou sobre a margem (cliente − Bitrix24).
const splitValor = (c, l) => comissaoValor(c, c.base === 'margem' ? Math.max(0, r2(l.valorCliente - l.custoBitrix)) : l.valorCliente);

function createLicencas({ store, bitrix, svc }) {
  let chain = Promise.resolve();
  const serial = fn => (...a) => { const r = chain.then(() => fn(...a)); chain = r.catch(() => {}); return r; };
  const db = () => { const d = store.lic; d.licencas ||= []; d.servicos ||= []; d.assinaturas ||= []; d.faturas ||= {}; d.seq ||= 0; return d; };
  const d0 = id => db().assinaturas.find(v => v.id === id);
  const nextId = (d, p) => `${p}${(d.seq = (d.seq || 0) + 1).toString(36)}${Date.now().toString(36).slice(-3)}`;
  const persist = d => store.setLic(d);

  // Empresa do Bitrix (cria se não existir): a cobrança precisa de cliente para o Asaas e para o painel por cliente.
  // Empresa (entidade Empresas do Bitrix24): reaproveita a que tem o mesmo CNPJ/nome; senão cria, com endereço e requisito (CNPJ).
  async function empresaBitrix(cl, atual) {
    if (atual) return atual;
    const doc = String(cl.cnpj || '').replace(/\D/g, '');
    if (doc) {
      const campo = doc.length === 11 ? 'RQ_CPF' : 'RQ_CNPJ';
      const fmt = doc.length === 14 ? doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
      for (const v of [doc, fmt]) {
        const rq = (await bitrix.call('crm.requisite.list', { filter: { [campo]: v, ENTITY_TYPE_ID: 4 }, select: ['ENTITY_ID'] }).catch(() => ({ result: [] }))).result || [];
        if (rq[0]) return +rq[0].ENTITY_ID;
      }
    }
    const achada = (await bitrix.call('crm.company.list', { filter: { TITLE: cl.empresa }, select: ['ID'] })).result || [];
    if (achada[0]) return +achada[0].ID;
    const end = [cl.logradouro, cl.numero].filter(Boolean).join(', ');
    const r = await bitrix.call('crm.company.add', { fields: { TITLE: cl.empresa, COMPANY_TYPE: 'CUSTOMER',
      ...(cl.telefone ? { PHONE: [{ VALUE: cl.telefone, VALUE_TYPE: 'WORK' }] } : {}), ...(cl.email ? { EMAIL: [{ VALUE: cl.email, VALUE_TYPE: 'WORK' }] } : {}),
      ...(cl.urlBitrix ? { WEB: [{ VALUE: 'https://' + cl.urlBitrix, VALUE_TYPE: 'WORK' }] } : {}),
      ...(end ? { ADDRESS: end } : {}), ...(cl.complemento || cl.bairro ? { ADDRESS_2: [cl.complemento, cl.bairro].filter(Boolean).join(' - ') } : {}),
      ...(cl.cidade ? { ADDRESS_CITY: cl.cidade } : {}), ...(cl.uf ? { ADDRESS_REGION: cl.uf } : {}), ...(cl.cep ? { ADDRESS_POSTAL_CODE: cl.cep } : {}), ...(end || cl.cidade ? { ADDRESS_COUNTRY: 'Brasil' } : {}),
      COMMENTS: `CNPJ/CPF: ${cl.cnpj || '—'}${cl.fantasia ? ` · Nome fantasia: ${cl.fantasia}` : ''}${cl.contato ? ` · Contato: ${cl.contato}` : ''}` } });
    const id = +r.result;
    if (doc) {   // CNPJ no requisito da empresa (é onde o Bitrix24 e o resto do app procuram)
      try {
        const presets = (await bitrix.call('crm.requisite.preset.list', { select: ['ID', 'NAME', 'COUNTRY_ID'] })).result || [];
        const pre = presets.find(x => String(x.COUNTRY_ID) === '34') || presets[0];
        if (pre) await bitrix.call('crm.requisite.add', { fields: { ENTITY_TYPE_ID: 4, ENTITY_ID: id, PRESET_ID: pre.ID, NAME: cl.empresa, [doc.length === 11 ? 'RQ_CPF' : 'RQ_CNPJ']: doc, ACTIVE: 'Y' } });
      } catch (e) { store.log('erro', `CNPJ não gravado no requisito da empresa ${id}: ${e.message}`.slice(0, 300)); }
    }
    return id;
  }
  // Contato (entidade Contatos) ligado à empresa.
  async function contatoBitrix(cl, empresaId, atual) {
    if (atual) return atual;
    const nome = String(cl.contato || '').trim(); if (!nome) return null;
    const [n, ...r] = nome.split(/\s+/), sobrenome = r.join(' ');
    if (empresaId) {
      const ja = (await bitrix.call('crm.contact.list', { filter: { NAME: n, LAST_NAME: sobrenome, COMPANY_ID: empresaId }, select: ['ID'] }).catch(() => ({ result: [] }))).result || [];
      if (ja[0]) return +ja[0].ID;
    }
    const c = await bitrix.call('crm.contact.add', { fields: { NAME: n, ...(sobrenome ? { LAST_NAME: sobrenome } : {}), ...(empresaId ? { COMPANY_ID: empresaId } : {}),
      ...(cl.telefone ? { PHONE: [{ VALUE: cl.telefone, VALUE_TYPE: 'WORK' }] } : {}), ...(cl.email ? { EMAIL: [{ VALUE: cl.email, VALUE_TYPE: 'WORK' }] } : {}) } });
    return +c.result;
  }
  // Cria/liga empresa e contato no Bitrix24 para licença que ainda não tem card (card existente traz os seus).
  async function garantirBitrix(l) {
    if (!bitrix.enabled || l.dealId) return;
    l.companyId = await empresaBitrix(l.cliente, l.companyId);
    l.contactId = await contatoBitrix(l.cliente, l.companyId, l.contactId) || l.contactId;
  }
  const pagar = svc.pagar;
  const sync = createLicSync({ store, bitrix, db, persist, nextId, empresaBitrix });
  const appsync = createAppSync({ store, bitrix, db, persist, nextId, util: sync.util });
  // Envia a alteração ao card sem travar o salvamento: falha de rede vira aviso, e o próximo sync concilia.
  const aposSalvar = async (l, o) => { try { await garantirBitrix(l); await sync.aposSalvar(l, o); persist(db()); return ''; } catch (e) { store.log('erro', `Sync da licença ${l.id} com o card: ${e.message}`.slice(0, 300)); return e.message; } };
  const lancar = async o => { const r = await pagar.criarConta(o); return r.ids; };

  // ---------------------------------------------------------------- licenças
  function licencaDe(b, antiga = {}) {
    const lig = !!antiga.dealId;   // ligada a um card: dados vêm do Bitrix, então não bloqueia por CNPJ/vencimento faltando
    const cl = cliente(b.cliente || b, { exigeDoc: !lig, lenient: lig });
    const custo = money(b.custoBitrix ?? 0), valor = money(b.valorCliente ?? 0);
    if (Number.isNaN(custo) || Number.isNaN(valor)) throw fail(400, 'Valores inválidos.');
    const lista = Array.isArray(b.produtos) && b.produtos.length ? PRD.normalizar(b.produtos, { planos: catalogo().planos, lenient: lig }).map(p => (p.bitrixProductId || !p.planoId ? p : { ...p, ...(catalogo().bitrixProdutos?.[`${p.planoId}:${p.periodo}`] ? { bitrixProductId: catalogo().bitrixProdutos[`${p.planoId}:${p.periodo}`] } : {}) })) : null;
    if (!lista && !isDay(b.vencimento) && !(lig && !b.vencimento)) throw fail(400, 'Informe o vencimento da assinatura do Bitrix24.');
    const parcelas = Math.max(1, Math.min(60, parseInt(b.parcelas, 10) || 1));
    if (b.primeiroVenc && !isDay(b.primeiroVenc)) throw fail(400, 'Vencimento da 1ª parcela inválido.');
    if (b.pagoBitrixEm && !isDay(b.pagoBitrixEm)) throw fail(400, 'Data de pagamento ao Bitrix inválida.');
    if (b.planoId && !catalogo().planos.some(x => x.id === b.planoId)) throw fail(400, 'Plano inválido.');
    const out = { ...antiga, cliente: cl, planoId: b.planoId || '', periodo: b.periodo === 'anual' ? 'anual' : 'mensal', produto: txt(b.produto, 100) || 'Licença Bitrix24', vencimento: b.vencimento, custoBitrix: custo, pagoBitrixEm: b.pagoBitrixEm || '',
      valorCliente: valor, parcelas, primeiroVenc: b.primeiroVenc || b.vencimento || '', forma: ['PIX', 'BOLETO', 'CREDIT_CARD', 'UNDEFINED'].includes(b.forma) ? b.forma : 'UNDEFINED',
      comissoes: comissoes(b.comissoes), obs: txt(b.obs, 1000), status: b.status === 'cancelada' ? 'cancelada' : 'ativa',
      autoCobranca: b.autoCobranca === undefined ? antiga.autoCobranca !== false : !!b.autoCobranca,
      cartaoParcelado: b.cartaoParcelado === undefined ? !!antiga.cartaoParcelado : !!b.cartaoParcelado,
      autoTitulos: b.autoTitulos === undefined ? antiga.autoTitulos !== false : b.autoTitulos !== false };
    if (b.valorClienteManual !== undefined) { const m = b.valorClienteManual === null || b.valorClienteManual === '' ? 0 : money(b.valorClienteManual); if (Number.isNaN(m) || m < 0) throw fail(400, 'Valor total inválido.'); out.valorManual = m > 0 ? m : 0; }
    if (!lista) out.valorManual = 0;
    if (lista) { out.produtos = lista; PRD.agregar(out); if (!out.primeiroVenc) out.primeiroVenc = out.vencimento; } else PRD.conciliar(out);
    return out;
  }
  // Ficha completa da licença: vai na descrição dos títulos (a pagar e a receber) para o financeiro saber de quem é, quanto, quando e por quê.
  const brl = n => 'R$ ' + Number(n || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.');
  const fmtCnpj = v => { const d = R.digits(v); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d; };
  function ficha(l, extra = []) {
    const c = l.cliente, portal = (() => { try { return new URL(bitrix.base).host; } catch { return ''; } })();
    const end = [c.logradouro, c.bairro, [c.cidade, c.uf].filter(Boolean).join('/'), c.cep ? 'CEP ' + c.cep : ''].filter(Boolean).join(', ');
    const ps = PRD.produtosDe(l);
    return [
      `CLIENTE: ${c.empresa}${c.fantasia ? ` (${c.fantasia})` : ''}${c.cnpj ? ' — CNPJ/CPF ' + fmtCnpj(c.cnpj) : ''}`,
      [c.contato && `Contato: ${c.contato}`, c.telefone && `Tel: ${c.telefone}`, c.email && `E-mail: ${c.email}`].filter(Boolean).join(' · '),
      end && `Endereço: ${end}`, c.urlBitrix && `Bitrix24 do cliente: ${c.urlBitrix}`,
      `PRODUTOS: ${ps.map(p => `${p.produto} (vence ${PRD.dbr(p.vencimento) || '—'}; cliente paga ${brl(p.valor)}; Bitrix24 ${brl(p.custo)})`).join(' | ')}`,
      `RECEBER DO CLIENTE: ${brl(l.valorCliente)} em ${l.parcelas}x, 1ª parcela ${PRD.dbr(l.primeiroVenc) || '—'}, forma ${l.forma === 'UNDEFINED' ? 'a definir' : l.forma}`,
      `PAGO AO BITRIX24 (custo Manda4): ${brl(l.custoBitrix)}${l.pagoBitrixEm ? ' em ' + PRD.dbr(l.pagoBitrixEm) : ''}`,
      l.dealId && portal ? `Card do funil: https://${portal}/crm/deal/details/${l.dealId}/` : '', `Licença no app: ${l.id}`, ...extra,
    ].filter(Boolean).join('\n').slice(0, 1900);
  }
  // ---- catálogo de planos do Bitrix24 e regra de valores (o que a Manda4 paga × o que o cliente paga) ----
  const catalogo = () => {
    const d = db();
    if (!d.catalogo) d.catalogo = { fonte: PL.FONTE, atualizadoEm: PL.DATA, planos: PL.PLANOS.map(p => ({ ...p })), regras: { descontoParceiroPct: 0, markupPct: 0 } };
    d.catalogo.regras ||= { descontoParceiroPct: 0, markupPct: 0 };
    return d.catalogo;
  };
  // tabela = preço do site no período; custo Manda4 = tabela - desconto de parceiro; valor do cliente = tabela + margem
  function precificar(planoId, periodo) {
    const c = catalogo(), p = c.planos.find(x => x.id === planoId);
    if (!p) throw fail(404, 'Plano não encontrado no catálogo.');
    const anual = periodo === 'anual', meses = anual ? 12 : 1, tabela = r2((anual ? p.anualMes : p.mensal) * meses);
    return { planoId, periodo: anual ? 'anual' : 'mensal', meses, tabela, custo: r2(tabela * (1 - c.regras.descontoParceiroPct / 100)), valor: r2(tabela * (1 + c.regras.markupPct / 100)), produto: `Bitrix24 ${p.nome} — ${anual ? 'anual' : 'mensal'}`, usuarios: p.usuarios };
  }
  const resumoFin = (l, deals) => {
    if (!deals || !l.lanc?.cobranca?.length) return null;
    const ids = new Set(l.lanc.cobranca.map(Number)), ds = deals.filter(x => ids.has(x.id)), vivos = ds.filter(x => x.sit !== 'canc'), s = f => r2(vivos.filter(f).reduce((t, x) => t + x.valor, 0));
    const abertas = vivos.filter(x => x.sit !== 'paid' && x.venc).map(x => x.venc).sort();
    return { qtd: ds.length, pagas: vivos.filter(x => x.sit === 'paid').length, total: s(() => true), recebido: s(x => x.sit === 'paid'), atrasado: s(x => x.sit === 'late'), aberto: s(x => x.sit !== 'paid'), proxima: abertas[0] || '', faltando: ids.size - ds.length };
  };
  const vista = (l, deals) => {
    const dias = l.vencimento ? R.dayDiff(l.vencimento, R.todayBR()) : null, com = r2((l.comissoes || []).reduce((s, c) => s + splitValor(c, l), 0));
    return { ...l, produtos: PRD.produtosDe(l), financeiro: resumoFin(l, deals), diasParaVencer: dias, comissaoTotal: com, margem: r2(l.valorCliente - l.custoBitrix - com),
      situacaoLanc: { bitrix: !!l.lanc?.bitrix?.length, cobranca: !!l.lanc?.cobranca?.length, comissoes: !!l.lanc?.comissoes?.length } };
  };
  const achar = (d, id) => { const l = d.licencas.find(x => x.id === id); if (!l) throw fail(404, 'Licença não encontrada.'); return l; };

  // Liga a licença a um card já existente do funil (ou desliga, com dealId vazio).
  async function vincularCard(d, l, dealId) {
    if (!dealId) { l.dealId = undefined; delete l.sync; l.dealRemovido = false; return false; }
    const outra = d.licencas.find(x => x !== l && String(x.dealId) === String(dealId));
    if (outra) throw fail(409, `Este card já está vinculado à licença de ${outra.cliente.empresa}.`);
    if (String(l.dealId) === String(dealId) && l.sync) return false;
    const deal = (await bitrix.call('crm.deal.get', { id: dealId })).result;
    if (!deal || !deal.ID) throw fail(404, 'Card não encontrado no Bitrix24.');
    l.dealId = +dealId; l.sync = { base: {} }; l.dealRemovido = false;
    if (deal.COMPANY_ID && deal.COMPANY_ID !== '0') l.companyId = +deal.COMPANY_ID;
    return true;
  }
  // Busca cards do funil configurado para vincular a uma licença do app.
  async function buscarCards(q) {
    const cat = sync.estadoCfg().categoria, termo = String(q || '').trim();
    const filtro = { CATEGORY_ID: cat };
    if (/^\d+$/.test(termo)) filtro.ID = termo; else if (termo) filtro['%TITLE'] = termo;
    let deals = (await bitrix.call('crm.deal.list', { filter: filtro, select: ['ID', 'TITLE', 'COMPANY_ID', 'STAGE_ID', 'CLOSEDATE', 'OPPORTUNITY'], order: { ID: 'DESC' } })).result || [];
    if (termo && !/^\d+$/.test(termo) && deals.length < 20) {   // também pelo nome da empresa
      const cos = (await bitrix.call('crm.company.list', { filter: { '%TITLE': termo }, select: ['ID'] }).catch(() => ({ result: [] }))).result || [];
      if (cos.length) { const mais = (await bitrix.call('crm.deal.list', { filter: { CATEGORY_ID: cat, COMPANY_ID: cos.map(c => c.ID) }, select: ['ID', 'TITLE', 'COMPANY_ID', 'STAGE_ID', 'CLOSEDATE', 'OPPORTUNITY'], order: { ID: 'DESC' } })).result || []; const ja = new Set(deals.map(x => x.ID)); deals = deals.concat(mais.filter(x => !ja.has(x.ID))); }
    }
    deals = deals.slice(0, 30);
    const ids = [...new Set(deals.map(x => x.COMPANY_ID).filter(x => x && x !== '0'))], nomes = new Map();
    if (ids.length) for (const c of (await bitrix.call('crm.company.list', { filter: { ID: ids }, select: ['ID', 'TITLE'] }).catch(() => ({ result: [] }))).result || []) nomes.set(String(c.ID), c.TITLE);
    const lig = new Map(db().licencas.filter(l => l.dealId).map(l => [String(l.dealId), l]));
    return deals.map(x => ({ id: +x.ID, titulo: x.TITLE, empresa: nomes.get(String(x.COMPANY_ID)) || '', vencimento: String(x.CLOSEDATE || '').slice(0, 10), vinculadaA: lig.get(String(x.ID))?.id || null, vinculadaEmpresa: lig.get(String(x.ID))?.cliente?.empresa || '' }));
  }
  // Recomeço do zero (pedido do cliente, uma vez só): some o que foi importado dos cards; daqui em diante só entram licenças cadastradas no app.
  function recomecarDoZero() {
    const d = db(); if (d.zeradoEm) return 0;
    const temLanc = l => l.lanc?.bitrix?.length || l.lanc?.cobranca?.length || l.lanc?.comissoes?.length;
    const n = d.licencas.filter(l => !temLanc(l)).length;
    d.licencas = d.licencas.filter(temLanc); d.sync = { ...(d.sync || {}), importar: false }; d.zeradoEm = new Date().toISOString();
    persist(d); store.log('licenca', `Recomeço do zero: ${n} licença(s) importada(s) removidas do app; cards do Bitrix24 intactos`); return n;
  }
  async function removerTodas() {
    const d = db(), temLanc = l => l.lanc?.bitrix?.length || l.lanc?.cobranca?.length || l.lanc?.comissoes?.length;
    const ficam = d.licencas.filter(temLanc), n = d.licencas.length - ficam.length;
    d.licencas = ficam; persist(d); store.log('licenca', `Removidas ${n} licença(s) do app (cards do Bitrix24 não foram alterados)`);
    return { removidas: n, mantidasComLancamento: ficam.length };
  }

  // Empresa/contato no Bitrix para ligar o título; se o Bitrix recusar, o título sai mesmo assim (sem vínculo) e o erro vai para o log.
  async function vinculoBitrix(l) {
    try { await garantirBitrix(l); l.companyId = await empresaBitrix(l.cliente, l.companyId); } catch (e) { store.log('erro', `Vínculo com empresa/contato (${l.cliente.empresa}): ${e.message}`.slice(0, 250)); }
  }

  // Cria as parcelas a receber do cliente (títulos no Contas a receber); o sync emite a cobrança no Asaas e acompanha o status.
  async function gerarCobrancaDe(d, l, { manual = false } = {}) {
    if (l.lanc.cobranca.length) throw fail(409, 'A cobrança desta licença já foi gerada.');
    if (!(l.valorCliente > 0)) throw fail(400, 'Informe o valor a receber do cliente.');
    if (!manual && !R.validDoc(l.cliente.cnpj)) throw fail(400, 'A cobrança no Asaas exige CNPJ/CPF válido.');
    await vinculoBitrix(l);
    const r = await svc.gerar({ titulo: `${l.produto} — ${l.cliente.empresa}`, total: l.valorCliente, parcelas: l.parcelas, primeiroVenc: l.primeiroVenc,
      tipo: l.parcelas > 1 ? 'PARCELADO' : 'UNICA', forma: l.forma, manual, companyId: l.companyId, contactId: l.contactId, doc: l.cliente.cnpj, origem: `licenca:${l.id}`, categoria: R.CATEGORIA_LICENCA, obs: ficha(l),
      ...(!manual && l.forma === 'CREDIT_CARD' && l.cartaoParcelado && l.parcelas > 1 ? { grupo: `cc_${l.id}_${Date.now().toString(36)}` } : {}) });
    l.lanc.cobranca = r.ids.map(Number); persist(d); store.log('licenca', `Cobrança gerada: ${l.cliente.empresa} (${r.ids.length} parcela(s))`);
    if (l.dealId) sync.util.comentar(l.dealId, `Cobrança gerada no Contas a receber: ${r.ids.length} parcela(s) de ${brl(l.valorCliente / r.ids.length)} — títulos ${r.ids.map(i => '#' + i).join(', ')}. O Asaas emite e o status volta para cá.`);
    if (!manual) setTimeout(() => { svc.quick?.().catch(() => {}); }, 800);   // emite no Asaas sem esperar o próximo ciclo
    return { ok: true, ids: l.lanc.cobranca, parcelas: r.schedule };
  }

  // Ao salvar, gera sozinho os títulos: a receber (com Asaas se marcado e houver CNPJ; senão manual), pagamento ao Bitrix24 e split.
  async function autoCobranca(d, l, aviso) {
    if (l.status === 'cancelada' || l.autoTitulos === false) return aviso;
    const av = [aviso].filter(Boolean);
    const passo = async (nome, f) => { try { await f(); } catch (e) { av.push(`${nome} não gerado: ${e.message}`); } };
    if (!l.lanc.cobranca.length && l.valorCliente > 0) await passo('Título a receber', () => gerarCobrancaDe(d, l, { manual: !(l.autoCobranca && R.validDoc(l.cliente.cnpj)) }));
    if (!l.lanc.bitrix.length && l.custoBitrix > 0) await passo('Título a pagar (Bitrix24)', () => lancarBitrixDe(d, l, {}));
    if (!l.lanc.comissoes.length && l.comissoes.length) await passo('Split', () => lancarComissoesDe(d, l, {}));
    return av.join(' · ');
  }
  async function lancarBitrixDe(d, l, b = {}) {
      if (l.lanc.bitrix.length) throw fail(409, 'O pagamento ao Bitrix24 desta licença já foi lançado.');
      if (!(l.custoBitrix > 0)) throw fail(400, 'Informe o valor pago ao Bitrix24 na licença.');
      const pago = b.pagoEm || l.pagoBitrixEm || '';
      if (pago && (!isDay(pago) || pago > R.todayBR())) throw fail(400, 'Data de pagamento inválida (não pode ser futura).');
      const ids = await lancar({ titulo: `Bitrix24 — ${l.produto} — ${l.cliente.empresa}`, valor: l.custoBitrix, venc: pago || l.vencimento, categoria: 'Fornecedor', beneficiario: 'Bitrix24',
        obs: ficha(l) });
      l.lanc.bitrix = ids;
      if (pago) await pagar.pagarConta(ids[0], { data: pago, forma: txt(b.forma, 40) || undefined, valor: l.custoBitrix });
      l.pagoBitrixEm = pago || l.pagoBitrixEm; persist(d); svc.invalidate(); store.log('licenca', `Pagamento ao Bitrix24 lançado: ${l.cliente.empresa}`);
      return { ok: true, ids, pago: !!pago };
  }
  async function lancarComissoesDe(d, l, b = {}) {
      if (l.lanc.comissoes.length) throw fail(409, 'O split desta licença já foi lançado.');
      if (!l.comissoes.length) throw fail(400, 'Esta licença não tem split cadastrado.');
      const padrao = b.venc || l.primeiroVenc;
      const ids = [], resumo = [];
      for (const c of l.comissoes) {
        const venc = c.venc || padrao; if (!isDay(venc)) throw fail(400, 'Vencimento do split inválido.');
        const v = splitValor(c, l); if (!(v > 0)) continue;
        const quem = c.beneficiario || (await pagar.parceiros().catch(() => [])).find(x => x.id === c.parceiroId)?.nome || `parceiro #${c.parceiroId}`;
        // O split acompanha o recebimento: se o cliente paga em N vezes, o parceiro recebe em N vezes (mesmas datas); ou tudo de uma vez.
        const sched = c.modo !== 'vista' && l.parcelas > 1 ? R.buildSchedule({ total: v, parcelas: l.parcelas, primeiroVenc: c.venc || padrao }) : [{ n: 1, of: 1, value: v, due: venc }];
        const novos = [];
        for (const s of sched) {
          novos.push(...await lancar({ titulo: `Split — ${l.produto} — ${l.cliente.empresa}${s.of > 1 ? ` — ${s.n}/${s.of}` : ''}`.slice(0, 250), valor: s.value, venc: s.due, categoria: 'Comissão', parceiroId: c.parceiroId || undefined, beneficiario: c.parceiroId ? undefined : c.beneficiario,
            obs: ficha(l, [`SPLIT: ${c.tipo === 'pct' ? c.valor + '% sobre ' + (c.base === 'margem' ? 'a margem' : 'o valor do cliente') : 'valor fixo'} = ${brl(v)}${s.of > 1 ? ` · parcela ${s.n}/${s.of} de ${brl(s.value)}, junto com o recebimento do cliente` : ' · pago de uma vez'}`]) }));
        }
        ids.push(...novos); resumo.push(`• ${quem}: ${c.tipo === 'pct' ? c.valor + '% ' : ''}${brl(v)} — ${sched.length > 1 ? `${sched.length}x, de ${PRD.dbr(sched[0].due)} a ${PRD.dbr(sched[sched.length - 1].due)}` : 'de uma vez, vence ' + PRD.dbr(sched[0].due)} — títulos a pagar ${novos.map(i => '#' + i).join(', ')}`);
      }
      l.lanc.comissoes = ids; persist(d); svc.invalidate(); store.log('licenca', `Split lançado: ${l.cliente.empresa}`);
      if (l.dealId && resumo.length) sync.util.comentar(l.dealId, `Split lançado no Contas a pagar:\n${resumo.join('\n')}`);
      return { ok: true, ids };
  }

  // ---- produtos no catálogo do Bitrix24 (cada plano × período vira um produto com o valor que o cliente paga) ----
  const PROD_FIELDS = ['ID', 'NAME', 'PRICE', 'CURRENCY_ID', 'XML_ID'];
  async function produtosBitrix(q) {
    const termo = String(q || '').trim();
    const r = (await bitrix.call('crm.product.list', { filter: termo ? { '%NAME': termo } : {}, select: PROD_FIELDS, order: { NAME: 'ASC' } })).result || [];
    return r.slice(0, 80).map(x => ({ id: +x.ID, nome: x.NAME, preco: Number(x.PRICE) || 0 }));
  }
  async function cadastrarPlanosBitrix({ dryRun = true } = {}) {
    const c = catalogo(), d = db(); c.bitrixProdutos ||= {};
    const res = { criados: 0, atualizados: 0, iguais: 0, erros: [], itens: [] };
    for (const p of c.planos) for (const periodo of ['mensal', 'anual']) {
      const key = `${p.id}:${periodo}`, pr = precificar(p.id, periodo), xml = `M4-B24-${p.id}-${periodo}`.slice(0, 60), nome = pr.produto;
      try {
        let ex = c.bitrixProdutos[key] ? (await bitrix.call('crm.product.get', { id: c.bitrixProdutos[key] }).catch(() => ({}))).result : null;
        if (!ex?.ID) ex = ((await bitrix.call('crm.product.list', { filter: { XML_ID: xml }, select: PROD_FIELDS })).result || [])[0] || ((await bitrix.call('crm.product.list', { filter: { NAME: nome }, select: PROD_FIELDS })).result || [])[0];
        if (ex?.ID) {
          const igual = Math.abs(Number(ex.PRICE) - pr.valor) < 0.005 && ex.NAME === nome;
          if (igual) res.iguais++; else { if (!dryRun) await bitrix.call('crm.product.update', { id: ex.ID, fields: { NAME: nome, PRICE: pr.valor, CURRENCY_ID: 'BRL', XML_ID: xml } }); res.atualizados++; }
          if (!dryRun) c.bitrixProdutos[key] = +ex.ID; res.itens.push({ nome, preco: pr.valor, acao: igual ? 'igual' : 'atualizar', id: +ex.ID });
        } else {
          let id = 0;
          if (!dryRun) id = +(await bitrix.call('crm.product.add', { fields: { NAME: nome, PRICE: pr.valor, CURRENCY_ID: 'BRL', ACTIVE: 'Y', XML_ID: xml, DESCRIPTION: `Plano Bitrix24 ${p.nome} (${p.usuarios} usuários) — ${periodo}. Valor ao cliente.` } })).result;
          if (!dryRun) c.bitrixProdutos[key] = id; res.criados++; res.itens.push({ nome, preco: pr.valor, acao: 'criar', id });
        }
      } catch (e) { res.erros.push(`${nome}: ${e.message}`); if (res.erros.length >= 5) break; }
    }
    if (!dryRun) { persist(d); store.log('licenca', `Planos no catálogo de produtos do Bitrix24: ${res.criados} criado(s), ${res.atualizados} atualizado(s)`); }
    return { ...res, dryRun, total: c.planos.length * 2 };
  }
  // Situação da cobrança (do Asaas) no card: "2/3 pagas · recebido R$ …". Só escreve quando muda.
  // Títulos criados antes do campo CR_LIC existir (a origem em texto não cabia no campo numérico): marca de novo para aparecerem no Contas a receber.
  async function repararOrigem() {
    const d = db(); const deals = await svc.dealsCached(30000).catch(() => null); if (!deals) return 0;
    let n = 0;
    for (const l of d.licencas) for (const id of l.lanc?.cobranca || []) {
      const x = deals.find(v => v.id === Number(id)); if (!x || x.lic) continue;
      await bitrix.call('crm.deal.update', { id, fields: { UF_CRM_CR_LIC: `licenca:${l.id}` }, params: { REGISTER_SONET_EVENT: 'N' } }).then(() => n++).catch(() => {});
    }
    if (n) { svc.invalidate(); store.log('licenca', `Origem regravada em ${n} título(s) a receber das licenças`); }
    return n;
  }

  async function situacaoNosCards() {
    if (!bitrix.enabled) return 0;
    const d = db(), alvo = d.licencas.filter(l => l.dealId && l.lanc?.cobranca?.length); if (!alvo.length) return 0;
    const deals = await svc.dealsCached(30000); let n = 0;
    for (const l of alvo) {
      const f = resumoFin(l, deals); if (!f) continue;
      const txt = `${f.pagas}/${f.qtd} parcela(s) paga(s) · recebido ${brl(f.recebido)} de ${brl(f.total)}${f.atrasado > 0 ? ` · ATRASADO ${brl(f.atrasado)}` : ''}${f.proxima ? ` · próxima ${PRD.dbr(f.proxima)}` : ''}`;
      if (l.sync?.situacaoTxt === txt) continue;
      try { await sync.util.enviarTextoApp(l.dealId, 'M4_COBR', 'Situação da cobrança (App Manda4)', txt); (l.sync ||= { base: {} }).situacaoTxt = txt; n++; } catch (e) { store.log('erro', `Situação da cobrança no card ${l.dealId}: ${e.message}`.slice(0, 250)); }
    }
    if (n) persist(d); return n;
  }

  // Salvar não espera o Bitrix24 (empresa, contato, card, produtos e cobranças levam dezenas de chamadas): responde na hora e termina em segundo plano.
  function enviarEmSegundoPlano(d, l, opts) {
    l.enviando = true; l.avisoSync = ''; persist(d);
    serial(async () => {
      const dd = db(), x = dd.licencas.find(v => v.id === l.id); if (!x) return;
      let aviso = '';
      try { aviso = await aposSalvar(x, opts); aviso = await autoCobranca(dd, x, aviso); } catch (e) { aviso = e.message; }
      x.enviando = false; x.avisoSync = aviso || ''; persist(dd);
    })().catch(e => store.log('erro', `Envio da licença ${l.id}: ${e.message}`.slice(0, 250)));
    return { ...vista(l), enviando: true };
  }

  const api = {
    listar(deals) { const d = db(); return { portal: (() => { try { return new URL(bitrix.base).host; } catch { return ''; } })(), sincronizado: sync.ativo(), portalApps: appsync.ativo(), licencas: d.licencas.map(l => vista(l, deals)), catalogo: catalogo(), servicos: d.servicos, assinaturas: d.assinaturas.map(vistaAss(d)), hoje: R.todayBR() }; },

    criarLicenca: serial(async b => { const d = db(), l = { id: nextId(d, 'L'), criadaEm: new Date().toISOString(), lanc: { bitrix: [], cobranca: [], comissoes: [] }, ...licencaDe(b, b.dealId ? { dealId: b.dealId } : {}) }; if (b.dealId) await vincularCard(d, l, b.dealId); d.licencas.unshift(l); persist(d); store.log('licenca', `Licença cadastrada: ${l.cliente.empresa}`); if (b.background) return enviarEmSegundoPlano(d, l, { vinculando: !!l.dealId }); let aviso = await aposSalvar(l, { vinculando: !!l.dealId }); aviso = await autoCobranca(d, l, aviso); return { ...vista(l), avisoSync: aviso }; }),
    editarLicenca: serial(async (id, b) => { const d = db(), l = achar(d, id); const novo = b.dealId !== undefined ? await vincularCard(d, l, b.dealId) : false; Object.assign(l, licencaDe({ ...l, ...b, cliente: b.cliente || l.cliente }, l)); persist(d); if (b.background) return enviarEmSegundoPlano(d, l, { vinculando: novo }); let aviso = await aposSalvar(l, { vinculando: novo }); aviso = await autoCobranca(d, l, aviso); return { ...vista(l), avisoSync: aviso }; }),
    removerLicenca: serial(async id => { const d = db(), l = achar(d, id); if (l.lanc.bitrix.length || l.lanc.cobranca.length || l.lanc.comissoes.length) throw fail(409, 'Esta licença já tem lançamentos financeiros. Cancele os títulos e marque a licença como cancelada em vez de excluir.'); d.licencas = d.licencas.filter(x => x !== l); persist(d); return { ok: true }; }),

    // Registra o que foi pago ao Bitrix24 pela licença (conta a pagar; já baixada quando há data de pagamento).
    lancarBitrix: serial(async (id, b = {}) => { const d = db(); return lancarBitrixDe(d, achar(d, id), b); }),

    // Cria as parcelas a receber do cliente (deals no funil de contas); o sync emite a cobrança no Asaas.
    // Parcelas combinadas à mão com o cliente (valor e vencimento de cada), com ou sem emissão no Asaas.
    lancarParcelas: serial(async (id, b = {}) => {
      const d = db(), l = achar(d, id);
      if (l.lanc.cobranca.length) throw fail(409, 'Esta licença já tem parcelas a receber. Cancele-as no Contas a receber ou vincule as que faltam.');
      const lista = Array.isArray(b.parcelas) ? b.parcelas : [];
      if (!lista.length || lista.length > 60) throw fail(400, 'Informe de 1 a 60 parcelas.');
      const sched = lista.map((x, i) => { const valor = money(x.valor); if (!(valor > 0)) throw fail(400, `Parcela ${i + 1}: valor inválido.`); if (!isDay(x.venc)) throw fail(400, `Parcela ${i + 1}: vencimento inválido.`); return { n: i + 1, of: lista.length, value: valor, due: x.venc }; });
      const manual = !!b.semAsaas;
      if (!manual && !R.validDoc(l.cliente.cnpj)) throw fail(400, 'A cobrança no Asaas exige CNPJ/CPF válido (ou marque "sem cobrança no Asaas").');
      await vinculoBitrix(l);
      const total = r2(sched.reduce((t, x) => t + x.value, 0));
      const r = await svc.gerar({ titulo: `${l.produto} — ${l.cliente.empresa}`, schedule: sched, tipo: sched.length > 1 ? 'PARCELADO' : 'UNICA', forma: b.forma || l.forma, manual, companyId: l.companyId, contactId: l.contactId, doc: l.cliente.cnpj, origem: `licenca:${l.id}`, categoria: R.CATEGORIA_LICENCA, obs: ficha(l, [`Parcelas combinadas: ${sched.map(x => `${PRD.dbr(x.due)} ${brl(x.value)}`).join(' · ')}`]) });
      l.lanc.cobranca = r.ids.map(Number); l.parcelas = sched.length; l.primeiroVenc = sched[0].due; persist(d); svc.invalidate();
      store.log('licenca', `Parcelas lançadas à mão: ${l.cliente.empresa} (${sched.length}x, ${manual ? 'sem Asaas' : 'com Asaas'})`);
      if (l.dealId) sync.util.comentar(l.dealId, `Recebimento lançado no Contas a receber: ${sched.length} parcela(s), total ${brl(total)}${manual ? ' (sem cobrança no Asaas)' : ''}.`);
      if (!manual) setTimeout(() => { svc.quick?.().catch(() => {}); }, 800);
      return { ok: true, ids: l.lanc.cobranca, total, diferenca: r2(total - l.valorCliente) };
    }),

    // Parcelas que foram criadas como "manuais" (sem Asaas) passam a ser emitidas no Asaas.
    emitirNoAsaas: serial(async id => {
      const d = db(), l = achar(d, id);
      if (!R.validDoc(l.cliente.cnpj)) throw fail(400, 'A cobrança no Asaas exige CNPJ/CPF válido do cliente.');
      const deals = await svc.dealsCached(0), alvo = (l.lanc.cobranca || []).map(n => deals.find(x => x.id === Number(n))).filter(x => x && x.manual && !x.asaasId && x.sit !== 'paid' && x.sit !== 'canc');
      if (!alvo.length) throw fail(409, 'Não há parcelas manuais em aberto para emitir no Asaas.');
      const forma = ['PIX', 'BOLETO', 'CREDIT_CARD'].includes(l.forma) ? l.forma : '';   // a forma da licença (ex.: Boleto) vale para as parcelas
      for (const x of alvo) { if (forma && (x.forma || 'UNDEFINED') !== forma) await svc.editar(x, { forma }); }
      for (const x of alvo) await bitrix.call('crm.deal.update', { id: x.id, fields: { UF_CRM_CR_MANUAL: 0, UF_CRM_CR_DOC: R.digits(l.cliente.cnpj) }, params: { REGISTER_SONET_EVENT: 'N' } });
      svc.invalidate(); store.log('licenca', `Emitir no Asaas: ${l.cliente.empresa} (${alvo.length} parcela(s))`);
      setTimeout(() => { svc.quick?.().catch(() => {}); }, 800);
      return { ok: true, parcelas: alvo.length };
    }),

    // Refaz o recebimento (ex.: trocar para cartão em 12x): cancela as parcelas em aberto (e a cobrança no Asaas) e gera de novo com os dados atuais da licença.
    refazerRecebimento: serial(async id => {
      const d = db(), l = achar(d, id);
      if (l.status === 'cancelada') throw fail(409, 'Licença cancelada.');
      if (!(l.valorCliente > 0)) throw fail(400, 'Informe o valor a receber do cliente.');
      const deals = await svc.dealsCached(0), rec = (l.lanc.cobranca || []).map(n => deals.find(x => x.id === Number(n))).filter(Boolean);
      if (rec.some(x => x.sit === 'paid')) throw fail(409, 'Há parcela já paga: não dá para refazer tudo. Cancele só as parcelas em aberto em Contas a receber e lance o restante.');
      const erros = []; let canceladas = 0;
      for (const x of rec) { if (x.sit === 'canc') continue; try { await svc.cancel(x); canceladas++; } catch (e) { erros.push(`parcela #${x.id}: ${e.message}`); } }
      if (erros.length) throw fail(502, `Não consegui cancelar tudo: ${erros.join(' · ')}`);
      l.lanc.cobranca = []; persist(d); svc.invalidate();
      const manual = !(l.autoCobranca && R.validDoc(l.cliente.cnpj));
      const g = await gerarCobrancaDe(d, l, { manual });
      return { ok: true, canceladas, ids: g.ids };
    }),

    gerarCobranca: serial(async id => { const d = db(), l = achar(d, id); return gerarCobrancaDe(d, l); }),

    lancarComissoes: serial(async (id, b = {}) => { const d = db(); return lancarComissoesDe(d, achar(d, id), b); }),

    // Cobranças que já existem (importadas do Asaas) ficam ligadas à licença para controle de recebimento.
    cobrancasParaVincular: async ({ q, licenca } = {}) => {
      const d = db(), deals = await svc.dealsCached(30000), t = String(q || '').trim().toLowerCase(), dig = R.digits(t);
      const dono = new Map(); for (const l of d.licencas) for (const id of l.lanc?.cobranca || []) dono.set(Number(id), l);
      const grupos = new Map();
      for (const x of deals) {
        if (x.sit === 'canc' || x.manual && !x.asaasId) continue;
        if (t && !([x.cliente, x.titulo, x.asaasId, x.assinatura, x.grupo].some(v => String(v || '').toLowerCase().includes(t)) || (dig.length >= 6 && R.digits(x.doc).includes(dig)))) continue;
        const k = x.grupo || x.assinatura || `i${x.id}`, g = grupos.get(k) || { chave: k, cliente: x.cliente, doc: x.doc, titulo: x.titulo.replace(/\s*[—-]\s*\d+\/\d+\s*$/, ''), ids: [], total: 0, pagas: 0, proxima: '', donoId: null, donoNome: '' };
        g.ids.push(x.id); g.total = r2(g.total + x.valor); if (x.sit === 'paid') g.pagas++; else if (x.venc && (!g.proxima || x.venc < g.proxima)) g.proxima = x.venc;
        const o = dono.get(x.id); if (o) { g.donoId = o.id; g.donoNome = o.cliente.empresa; }
        grupos.set(k, g);
      }
      return { grupos: [...grupos.values()].sort((a, b) => (a.cliente || '').localeCompare(b.cliente || '', 'pt-BR')).slice(0, 60), licenca };
    },
    // Cancela a licença: parcelas a receber (e a cobrança no Asaas), títulos a pagar ainda não pagos e o card (etapa de perdido). O que já foi pago/recebido fica.
    cancelarLicenca: serial(async (id, b = {}) => {
      const d = db(), l = achar(d, id), dry = b.dryRun !== false;
      const recDeals = await svc.dealsCached(5000).catch(() => []), pagContas = await pagar.contas().catch(() => []);
      const rec = (l.lanc.cobranca || []).map(n => recDeals.find(x => x.id === Number(n))).filter(Boolean);
      const recCanc = rec.filter(x => x.sit !== 'paid' && x.sit !== 'canc'), recPagas = rec.filter(x => x.sit === 'paid');
      const pagIds = [...(l.lanc.bitrix || []), ...(l.lanc.comissoes || [])].map(Number);
      const pagAll = pagIds.map(n => pagContas.find(x => x.id === n)).filter(Boolean);
      const pagCanc = pagAll.filter(x => x.estado !== 'pago' && x.estado !== 'cancelado' && !x.lote), pagPagas = pagAll.filter(x => x.estado === 'pago');
      const previa = { parcelasACancelar: recCanc.length, comAsaas: recCanc.filter(x => x.asaasId).length, parcelasPagas: recPagas.length, pagarACancelar: pagCanc.length, pagarPagos: pagPagas.length, card: l.dealId || null, jaCancelada: l.status === 'cancelada' };
      if (dry) return previa;
      // 12 parcelas = dezenas de chamadas ao Asaas e ao Bitrix24: marca a licença como cancelada já e termina em segundo plano (repetir é seguro: só pega o que sobrou).
      l.status = 'cancelada'; l.canceladaEm = l.canceladaEm || new Date().toISOString(); l.cancelando = true; l.cancelamento = null; persist(d);
      serial(async () => {
        const dd = db(), x = dd.licencas.find(v => v.id === l.id); if (!x) return;
        const erros = []; let canceladas = 0, canceladasPagar = 0, card = '';
        try {
          const recAgora = await svc.dealsCached(0).catch(() => recDeals);
          for (const r0 of recCanc) { const r1 = recAgora.find(v => v.id === r0.id) || r0; if (r1.sit === 'canc') continue; try { await svc.cancel(r1); canceladas++; } catch (e) { erros.push(`parcela #${r0.id}: ${e.message}`); } }
          for (const c of pagCanc) { try { await pagar.cancelarConta(c.id, { motivo: `Licença ${x.cliente.empresa} cancelada` }); canceladasPagar++; } catch (e) { erros.push(`título a pagar #${c.id}: ${e.message}`); } }
          if (x.dealId && bitrix.enabled) {
            try {
              const c = sync.estadoCfg(), et = await sync.util.etapasLista(c.categoria), perdido = et.find(e => e.tipo === 'perdido');
              if (perdido) { await bitrix.call('crm.deal.update', { id: x.dealId, fields: { STAGE_ID: perdido.id }, params: { REGISTER_SONET_EVENT: 'N' } }); (x.sync ||= { base: {} }).canceladoPeloCard = true; card = perdido.nome; }
              await sync.util.comentar(x.dealId, `Licença cancelada no App Manda4: ${canceladas} parcela(s) a receber cancelada(s)${previa.comAsaas ? ` (${previa.comAsaas} com cobrança no Asaas)` : ''}; ${canceladasPagar} título(s) a pagar cancelado(s).${previa.parcelasPagas ? ` ${previa.parcelasPagas} parcela(s) já paga(s) foram mantidas.` : ''}`);
            } catch (e) { erros.push(`card: ${e.message}`); }
          }
        } catch (e) { erros.push(e.message); }
        x.cancelando = false; x.cancelamento = { em: new Date().toISOString(), canceladas, canceladasPagar, card, erros }; persist(dd); svc.invalidate();
        store.log('licenca', `Licença cancelada: ${x.cliente.empresa} (${canceladas} parcela(s), ${canceladasPagar} a pagar${erros.length ? ', com erros' : ''})`);
      })().catch(e => store.log('erro', `Cancelamento da licença ${l.id}: ${e.message}`.slice(0, 250)));
      return { ...previa, iniciado: true };
    }),
    // Traz do Asaas só as cobranças do CNPJ/CPF desta licença (não importa o resto da conta).
    importarAsaasDoCliente: serial(async id => {
      const l = achar(db(), id); if (!R.validDoc(l.cliente.cnpj)) throw fail(400, 'Informe o CNPJ/CPF válido da licença para buscar as cobranças dele no Asaas.');
      const r = await svc.importarCliente({ doc: l.cliente.cnpj }); svc.invalidate(); return r;
    }),
    vincularCobrancas: serial(async (id, b = {}) => {
      const d = db(), l = achar(d, id), ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
      if (!ids.length || ids.length > 200) throw fail(400, 'Escolha de 1 a 200 cobranças.');
      const deals = await svc.dealsCached(5000), existentes = new Set(deals.map(x => x.id));
      for (const n of ids) {
        if (!existentes.has(n)) throw fail(404, `Cobrança #${n} não encontrada no Contas a receber. Importe do Asaas primeiro.`);
        const outro = d.licencas.find(x => x !== l && (x.lanc?.cobranca || []).map(Number).includes(n)); if (outro) throw fail(409, `A cobrança #${n} já está ligada à licença de ${outro.cliente.empresa}.`);
      }
      // Mescla: parcelas que o app gerou e ainda não têm cobrança no Asaas (e não foram pagas) saem do lugar das cobranças reais escolhidas.
      let substituidas = 0;
      if (b.substituir !== false) {
        for (const n of (l.lanc.cobranca || []).map(Number)) {
          const x = deals.find(v => v.id === n); if (!x || ids.includes(n) || x.asaasId || x.sit === 'paid' || x.sit === 'canc') continue;
          try { await svc.cancel(x); substituidas++; l.lanc.cobranca = l.lanc.cobranca.filter(v => Number(v) !== n); } catch (e) { store.log('erro', `Parcela gerada #${n} não substituída: ${e.message}`.slice(0, 250)); }
        }
      }
      l.lanc.cobranca = [...new Set([...(l.lanc.cobranca || []).map(Number), ...ids])];
      for (const n of ids) await bitrix.call('crm.deal.update', { id: n, fields: { UF_CRM_CR_LIC: `licenca:${l.id}` }, params: { REGISTER_SONET_EVENT: 'N' } }).catch(() => {});   // passa a aparecer no Contas a receber como cobrança desta licença
      const doc = deals.find(x => x.id === ids[0])?.doc; if (!l.cliente.cnpj && doc && R.validDoc(doc)) l.cliente.cnpj = R.digits(doc);
      persist(d);
      if (l.companyId || l.dealId) await svc.vincular({ ids, companyId: l.companyId, vendaId: l.dealId, lembrar: !!l.companyId }).catch(e => store.log('erro', `Vínculo no Bitrix da licença ${l.id}: ${e.message}`.slice(0, 250)));
      svc.invalidate(); store.log('licenca', `${ids.length} cobrança(s) vinculada(s): ${l.cliente.empresa}`);
      return { ...vista(l, await svc.dealsCached(5000)), substituidas };
    }),
    desvincularCobrancas: serial(async (id, b = {}) => {
      const d = db(), l = achar(d, id), ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(Number));
      l.lanc.cobranca = (l.lanc.cobranca || []).map(Number).filter(n => !ids.has(n)); persist(d);
      for (const n of ids) await bitrix.call('crm.deal.update', { id: n, fields: { UF_CRM_CR_LIC: '' }, params: { REGISTER_SONET_EVENT: 'N' } }).catch(() => {}); return vista(l, await svc.dealsCached(5000).catch(() => null));
    }),
    precificar: async (b = {}) => precificar(b.planoId, b.periodo),
    salvarCatalogo: serial(async (b = {}) => {
      const d = db(), c = catalogo();
      if (b.regras) {
        const dp = Number(b.regras.descontoParceiroPct), mk = Number(b.regras.markupPct);
        if (!(dp >= 0 && dp < 100) || !(mk >= 0 && mk <= 1000)) throw fail(400, 'Desconto de parceiro entre 0 e 99% e margem entre 0 e 1000%.');
        c.regras = { descontoParceiroPct: dp, markupPct: mk };
      }
      if (Array.isArray(b.planos)) {
        if (b.planos.length > 80) throw fail(400, 'Catálogo grande demais.');
        const ids = new Set(); c.planos = b.planos.map(p => {
          const nome = txt(p.nome, 60), mensal = money(p.mensal), anualMes = money(p.anualMes), usuarios = Math.max(0, parseInt(p.usuarios, 10) || 0);
          if (!nome || Number.isNaN(mensal) || Number.isNaN(anualMes)) throw fail(400, 'Plano com nome ou preço inválido.');
          let pid = txt(p.id, 60) || nome.toLowerCase().replace(/[^a-z0-9+]+/g, '-').replace(/^-|-$/g, ''); while (ids.has(pid)) pid += '-2'; ids.add(pid);
          return { id: pid, familia: txt(p.familia, 30) || 'Outros', nome, usuarios, mensal, anualMes };
        });
        c.atualizadoEm = R.todayBR(); c.fonte = txt(b.fonte, 200) || c.fonte;
      }
      persist(d); return c;
    }),

    // ---------------------------------------------------------------- serviços (catálogo de apps) e assinaturas
    salvarServico: serial(async (b, id) => {
      const d = db(), nome = txt(b.nome, 100), fornecedor = txt(b.fornecedor, 120), custo = money(b.custoUnit ?? 0), preco = money(b.precoUnit ?? 0);
      if (nome.length < 2) throw fail(400, 'Informe o nome do serviço/app.');
      if (!b.parceiroId && !fornecedor) throw fail(400, 'Informe o parceiro/fornecedor que recebe pelo serviço.');
      if (Number.isNaN(custo) || Number.isNaN(preco)) throw fail(400, 'Valores inválidos.');
      const x = { nome, fornecedor, parceiroId: b.parceiroId ? +b.parceiroId : 0, custoUnit: custo, precoUnit: preco, diaPagto: Math.max(1, Math.min(31, parseInt(b.diaPagto, 10) || 10)), ativo: b.ativo !== false };
      if (id) { const s = d.servicos.find(v => v.id === id); if (!s) throw fail(404, 'Serviço não encontrado.'); Object.assign(s, x); } else d.servicos.push({ id: nextId(d, 'S'), ...x });
      persist(d); return d.servicos;
    }),
    removerServico: serial(async id => { const d = db(); if (d.assinaturas.some(a => a.itens.some(i => i.servicoId === id))) throw fail(409, 'Há assinaturas usando este serviço. Desative-o em vez de excluir.'); d.servicos = d.servicos.filter(s => s.id !== id); persist(d); return d.servicos; }),

    salvarAssinatura: serial(async (b, id) => {
      const d = db(), cl = cliente(b.cliente || b, { exigeDoc: false, lenient: !!(id && d0(id)?.syncKey) });
      const itens = (Array.isArray(b.itens) ? b.itens : []).map(i => {
        const s = d.servicos.find(v => v.id === i.servicoId); if (!s) throw fail(400, 'Serviço inválido na assinatura.');
        const qtd = Math.max(1, Math.min(9999, parseInt(i.qtd, 10) || 1)), preco = i.preco === '' || i.preco == null ? null : money(i.preco);
        if (Number.isNaN(preco)) throw fail(400, 'Preço inválido.');
        const ant = i.dealId ? (id ? d.assinaturas.find(v => v.id === id)?.itens.find(o => String(o.dealId) === String(i.dealId)) : null) : null;
        return { servicoId: s.id, qtd, preco, ...(ant ? { dealId: ant.dealId, proxima: ant.proxima, etapa: ant.etapa, encerrado: ant.encerrado, sync: ant.sync, dealRemovido: ant.dealRemovido } : {}) };
      });
      if (!itens.length || itens.length > 30) throw fail(400, 'Inclua de 1 a 30 serviços na assinatura.');
      if (!isDay(b.inicio)) throw fail(400, 'Informe a data de início.');
      if (b.fim && !isDay(b.fim)) throw fail(400, 'Data de término inválida.');
      const x = { cliente: cl, itens, diaCobranca: Math.max(1, Math.min(31, parseInt(b.diaCobranca, 10) || 10)), inicio: b.inicio, fim: b.fim || '', forma: ['PIX', 'BOLETO', 'CREDIT_CARD', 'UNDEFINED'].includes(b.forma) ? b.forma : 'UNDEFINED', comissoes: comissoes(b.comissoes), ativa: b.ativa !== false, obs: txt(b.obs, 1000) };
      if (x.ativa && !R.validDoc(cl.cnpj) && !(id && d.assinaturas.find(v => v.id === id)?.syncKey)) throw fail(400, 'Assinatura ativa precisa de CNPJ/CPF válido para cobrar no Asaas.');
      let alvo;
      if (id) { alvo = d.assinaturas.find(v => v.id === id); if (!alvo) throw fail(404, 'Assinatura não encontrada.'); Object.assign(alvo, x); } else { alvo = { id: nextId(d, 'A'), criadaEm: new Date().toISOString(), ...x }; d.assinaturas.unshift(alvo); }
      persist(d); try { await garantirBitrix(alvo); persist(d); } catch (e) { store.log('erro', `Empresa/contato da assinatura ${alvo.id} no Bitrix24: ${e.message}`.slice(0, 300)); } try { await appsync.aposSalvar(alvo); persist(d); } catch (e) { store.log('erro', `Sync da assinatura ${alvo.id} com o card: ${e.message}`.slice(0, 300)); }
      return d.assinaturas.map(vistaAss(d));
    }),
    removerAssinatura: serial(async id => { const d = db(); const a = d.assinaturas.find(v => v.id === id); if (!a) throw fail(404, 'Assinatura não encontrada.'); if (Object.keys(d.faturas).some(k => k.includes(`:${id}`))) throw fail(409, 'Esta assinatura já foi faturada. Desative-a (encerre) em vez de excluir.'); d.assinaturas = d.assinaturas.filter(v => v !== a); persist(d); return { ok: true }; }),

    // Fecha a competência: 1 cobrança por cliente (todos os serviços dele somados, no dia dele) e
    // 1 conta a pagar por parceiro (todos os clientes somados). Idempotente por competência.
    faturar: serial(async ({ competencia, dryRun } = {}) => {
      if (!isComp(competencia)) throw fail(400, 'Competência inválida (use AAAA-MM).');
      const d = db(), plano = planoFaturamento(d, competencia), feito = { receber: [], pagar: [], comissoes: [], pulado: 0 };
      if (dryRun) return { competencia, ...plano };
      for (const r of plano.receber) {
        const k = `R:${competencia}:${r.assinaturaId}`; if (d.faturas[k]) { feito.pulado++; continue; }
        const a = d.assinaturas.find(x => x.id === r.assinaturaId);
        a.companyId = await empresaBitrix(a.cliente, a.companyId);
        const g = await svc.gerar({ titulo: `Serviços ${competencia.split('-').reverse().join('/')} — ${a.cliente.empresa}`, total: r.total, parcelas: 1, primeiroVenc: r.venc, tipo: 'UNICA', forma: a.forma, companyId: a.companyId, doc: a.cliente.cnpj, origem: `apps:${a.id}:${competencia}`, categoria: 'Aplicativo' });
        d.faturas[k] = g.ids.map(Number); feito.receber.push({ assinaturaId: a.id, ids: d.faturas[k] }); persist(d);
      }
      for (const p of plano.pagar) {
        const k = `P:${competencia}:${p.chave}`; if (d.faturas[k]) { feito.pulado++; continue; }
        d.faturas[k] = await lancar({ titulo: `${p.fornecedor} — serviços ${competencia.split('-').reverse().join('/')}`, valor: p.total, venc: p.venc, categoria: 'Fornecedor', parceiroId: p.parceiroId || undefined, beneficiario: p.parceiroId ? undefined : p.fornecedor,
          obs: p.detalhe.map(x => `${x.cliente}: ${x.servico} × ${x.qtd} = R$ ${x.custo.toFixed(2)}`).join('\n').slice(0, 1900) });
        feito.pagar.push({ chave: p.chave, ids: d.faturas[k] }); persist(d);
      }
      for (const c of plano.comissoes) {
        const k = `C:${competencia}:${c.assinaturaId}:${c.idx}`; if (d.faturas[k]) { feito.pulado++; continue; }
        d.faturas[k] = await lancar({ titulo: `Comissão apps ${competencia.split('-').reverse().join('/')} — ${c.cliente}`, valor: c.total, venc: c.venc, categoria: 'Comissão', parceiroId: c.parceiroId || undefined, beneficiario: c.parceiroId ? undefined : c.beneficiario });
        feito.comissoes.push({ ids: d.faturas[k] }); persist(d);
      }
      svc.invalidate(); store.log('apps', `Faturamento ${competencia}: ${feito.receber.length} cobrança(s), ${feito.pagar.length} conta(s) a pagar, ${feito.comissoes.length} comissão(ões)`);
      return { competencia, ...plano, feito };
    }),
  };

  function vistaAss(d) {
    return a => {
      const tot = totais(d, a); const hoje = R.todayBR().slice(0, 7);
      return { ...a, itensDet: a.itens.map(i => { const s = d.servicos.find(v => v.id === i.servicoId) || {}; return { ...i, nome: s.nome, fornecedor: s.fornecedor || '', custoUnit: s.custoUnit || 0, precoUnit: i.preco ?? s.precoUnit ?? 0 }; }),
        mensal: tot.receita, custoMensal: tot.custo, margem: r2(tot.receita - tot.custo), faturadoMes: !!d.faturas[`R:${hoje}:${a.id}`] };
    };
  }
  function totais(d, a) {
    let receita = 0, custo = 0;
    for (const i of a.itens.filter(x => !x.encerrado)) { const s = d.servicos.find(v => v.id === i.servicoId); if (!s) continue; receita += i.qtd * (i.preco ?? s.precoUnit); custo += i.qtd * s.custoUnit; }
    return { receita: r2(receita), custo: r2(custo) };
  }
  function planoFaturamento(d, comp) {
    const ativas = d.assinaturas.filter(a => a.ativa && a.inicio.slice(0, 7) <= comp && (!a.fim || a.fim.slice(0, 7) >= comp));
    const receber = [], porForn = new Map(), comis = [];
    for (const a of ativas) {
      const tot = totais(d, a); if (tot.receita > 0) receber.push({ assinaturaId: a.id, cliente: a.cliente.empresa, total: tot.receita, venc: dayIn(comp, a.diaCobranca), ja: !!d.faturas[`R:${comp}:${a.id}`] });
      a.comissoes.forEach((c, idx) => { const v = comissaoValor(c, tot.receita); if (v > 0) comis.push({ assinaturaId: a.id, idx, cliente: a.cliente.empresa, parceiroId: c.parceiroId, beneficiario: c.beneficiario, total: v, venc: dayIn(comp, a.diaCobranca), ja: !!d.faturas[`C:${comp}:${a.id}:${idx}`] }); });
      for (const i of a.itens.filter(x => !x.encerrado)) {
        const s = d.servicos.find(v => v.id === i.servicoId); if (!s || !(s.custoUnit > 0)) continue;
        const chave = s.parceiroId ? `p${s.parceiroId}` : 'n:' + s.fornecedor.toLowerCase();
        const g = porForn.get(chave) || { chave, parceiroId: s.parceiroId, fornecedor: s.fornecedor || `Parceiro #${s.parceiroId}`, total: 0, venc: dayIn(comp, s.diaPagto), detalhe: [], clientes: new Set() };
        const custo = r2(i.qtd * s.custoUnit); g.total = r2(g.total + custo); g.detalhe.push({ cliente: a.cliente.empresa, servico: s.nome, qtd: i.qtd, custo }); g.clientes.add(a.id); porForn.set(chave, g);
      }
    }
    const pagarL = [...porForn.values()].map(g => ({ ...g, clientes: g.clientes.size, ja: !!d.faturas[`P:${comp}:${g.chave}`] }));
    return { receber, pagar: pagarL, comissoes: comis, totais: { receber: r2(receber.reduce((s, x) => s + x.total, 0)), pagar: r2(pagarL.reduce((s, x) => s + x.total, 0)), comissoes: r2(comis.reduce((s, x) => s + x.total, 0)) } };
  }

  const runSync = serial(() => sync.rodar());
  const serialLimpar = fn => serial(fn)();
  const runAppSync = serial(() => appsync.rodar());
  for (const l of db().licencas) if (l.cancelando) { l.cancelando = false; l.cancelamento = { erros: ['Cancelamento interrompido (servidor reiniciou). Repita o cancelamento.'] }; }
  for (const l of db().licencas) if (l.enviando) { l.enviando = false; l.avisoSync = 'Envio ao Bitrix24 interrompido (servidor reiniciou). Salve a licença de novo.'; }
  try { recomecarDoZero(); } catch (e) { store.log('erro', `Recomeço do zero: ${e.message}`.slice(0, 200)); }   // na subida do servidor, uma única vez
  const tick = () => {
    serial(() => repararOrigem())().catch(e => store.log('erro', `Reparo da origem: ${e.message}`.slice(0, 250)));
    serial(() => situacaoNosCards())().catch(e => store.log('erro', `Situação da cobrança nos cards: ${e.message}`.slice(0, 250)));
    if (sync.ativo()) runSync().catch(e => store.log('erro', `Sync de licenças: ${e.message}`.slice(0, 300)));
    if (appsync.ativo()) runAppSync().catch(e => store.log('erro', `Sync de apps: ${e.message}`.slice(0, 300)));
  };

  // Roteamento HTTP (somente administradores chegam aqui; o servidor já filtra).
  async function handle(method, u, body) {
    const p = u.pathname.replace(/\/+$/, '');
    if (p === '/api/lic' && method === 'GET') return api.listar(await svc.dealsCached(30000).catch(() => null));
    if (p === '/api/lic/preco' && method === 'POST') return api.precificar(await body());
    if (p === '/api/lic/catalogo' && method === 'PUT') return api.salvarCatalogo(await body());
    if (p === '/api/lic/cobrancas' && method === 'GET') return api.cobrancasParaVincular({ q: u.searchParams.get('q') });
    if (p === '/api/lic/appsync' && method === 'GET') return appsync.estado(u.searchParams.get('funil'));
    if (p === '/api/lic/appsync' && method === 'PUT') return appsync.salvar(await body());
    if (p === '/api/lic/appsync/rodar' && method === 'POST') return runAppSync();
    if (p.startsWith('/api/lic/cnpj/') && method === 'GET') return consultarCnpj(decodeURIComponent(p.slice(14)));
    if (p === '/api/lic/produtos' && method === 'GET') return produtosBitrix(u.searchParams.get('q'));
    if (p === '/api/lic/catalogo/bitrix' && method === 'POST') { const b = await body(); return serialLimpar(() => cadastrarPlanosBitrix({ dryRun: b.dryRun !== false })); }
    if (p === '/api/lic/cards' && method === 'GET') return buscarCards(u.searchParams.get('q'));
    if (p === '/api/lic/licencas/limpar-todas' && method === 'POST') { const b = await body(); if (b.confirmar !== true) throw fail(400, 'Confirmação necessária.'); return serialLimpar(removerTodas); }
    if (p === '/api/lic/sync' && method === 'GET') return sync.estado(u.searchParams.get('funil'));
    if (p === '/api/lic/sync' && method === 'PUT') return sync.salvar(await body());
    if (p === '/api/lic/sync/rodar' && method === 'POST') return runSync();
    if (p === '/api/lic/sync/limpar' && method === 'POST') { const b = await body(); return serialLimpar(() => sync.limparOrfas({ dryRun: b.dryRun !== false })); }
    if (p === '/api/lic/licencas' && method === 'POST') return api.criarLicenca(await body());
    let m = p.match(/^\/api\/lic\/licencas\/(\w+)(?:\/(bitrix|cobranca|parcelas|comissoes|vincular|desvincular|importar-asaas|cancelar|emitir-asaas|refazer))?$/);
    if (m) {
      if (!m[2] && method === 'PUT') return api.editarLicenca(m[1], await body());
      if (!m[2] && method === 'DELETE') return api.removerLicenca(m[1]);
      if (m[2] && method === 'POST') { const b = await body(); return m[2] === 'bitrix' ? api.lancarBitrix(m[1], b) : m[2] === 'cobranca' ? api.gerarCobranca(m[1]) : m[2] === 'parcelas' ? api.lancarParcelas(m[1], b) : m[2] === 'importar-asaas' ? api.importarAsaasDoCliente(m[1]) : m[2] === 'cancelar' ? api.cancelarLicenca(m[1], b) : m[2] === 'emitir-asaas' ? api.emitirNoAsaas(m[1]) : m[2] === 'refazer' ? api.refazerRecebimento(m[1]) : m[2] === 'vincular' ? api.vincularCobrancas(m[1], b) : m[2] === 'desvincular' ? api.desvincularCobrancas(m[1], b) : api.lancarComissoes(m[1], b); }
    }
    if (p === '/api/lic/servicos' && method === 'POST') return api.salvarServico(await body());
    m = p.match(/^\/api\/lic\/servicos\/(\w+)$/);
    if (m && method === 'PUT') return api.salvarServico(await body(), m[1]);
    if (m && method === 'DELETE') return api.removerServico(m[1]);
    if (p === '/api/lic/assinaturas' && method === 'POST') return api.salvarAssinatura(await body());
    m = p.match(/^\/api\/lic\/assinaturas\/(\w+)$/);
    if (m && method === 'PUT') return api.salvarAssinatura(await body(), m[1]);
    if (m && method === 'DELETE') return api.removerAssinatura(m[1]);
    if (p === '/api/lic/faturar' && method === 'POST') return api.faturar(await body());
    return undefined;
  }
  return { ...api, handle, runSync, runAppSync, tick, sync, appsync, planoFaturamento: c => planoFaturamento(db(), c) };
}
module.exports = { createLicencas };
