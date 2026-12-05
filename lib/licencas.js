'use strict';
// Licenças Bitrix24 e assinaturas de apps (serviços mensais de parceiros).
// O cadastro (cliente, contrato, itens) fica no app; cada lançamento financeiro vira um título comum
// no Contas a pagar / Contas a receber (Bitrix), então aparece no DRE, no fluxo de caixa e na cobrança do Asaas.
const R = require('./rules');
const { createLicSync } = require('./licsync');
const { createAppSync } = require('./appsync');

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
  return { empresa, cnpj, telefone: txt(c.telefone, 40), email, contato: txt(c.contato, 100), urlBitrix: url };
}
function comissoes(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 10) throw fail(400, 'Comissões: no máximo 10.');
  return list.map(c => {
    const valor = money(c.valor), tipo = c.tipo === 'valor' ? 'valor' : 'pct';
    if (!(valor > 0) || (tipo === 'pct' && valor > 100)) throw fail(400, 'Comissão com valor inválido.');
    const parceiroId = c.parceiroId ? +c.parceiroId : 0, benef = txt(c.beneficiario, 120);
    if (!parceiroId && !benef) throw fail(400, 'Informe o parceiro/funcionário de cada comissão.');
    return { parceiroId, beneficiario: benef, tipo, valor };
  });
}
const comissaoValor = (c, base) => r2(c.tipo === 'pct' ? base * c.valor / 100 : c.valor);

function createLicencas({ store, bitrix, svc }) {
  let chain = Promise.resolve();
  const serial = fn => (...a) => { const r = chain.then(() => fn(...a)); chain = r.catch(() => {}); return r; };
  const db = () => { const d = store.lic; d.licencas ||= []; d.servicos ||= []; d.assinaturas ||= []; d.faturas ||= {}; d.seq ||= 0; return d; };
  const d0 = id => db().assinaturas.find(v => v.id === id);
  const nextId = (d, p) => `${p}${(d.seq = (d.seq || 0) + 1).toString(36)}${Date.now().toString(36).slice(-3)}`;
  const persist = d => store.setLic(d);

  // Empresa do Bitrix (cria se não existir): a cobrança precisa de cliente para o Asaas e para o painel por cliente.
  async function empresaBitrix(cl, atual) {
    if (atual) return atual;
    const achada = (await bitrix.call('crm.company.list', { filter: { TITLE: cl.empresa }, select: ['ID'] })).result || [];
    if (achada[0]) return +achada[0].ID;
    const r = await bitrix.call('crm.company.add', { fields: { TITLE: cl.empresa, COMPANY_TYPE: 'CUSTOMER',
      ...(cl.telefone ? { PHONE: [{ VALUE: cl.telefone, VALUE_TYPE: 'WORK' }] } : {}), ...(cl.email ? { EMAIL: [{ VALUE: cl.email, VALUE_TYPE: 'WORK' }] } : {}),
      ...(cl.urlBitrix ? { WEB: [{ VALUE: 'https://' + cl.urlBitrix, VALUE_TYPE: 'WORK' }] } : {}),
      COMMENTS: `CNPJ/CPF: ${cl.cnpj || '—'}${cl.contato ? ` · Contato: ${cl.contato}` : ''}` } });
    return +r.result;
  }
  const pagar = svc.pagar;
  const sync = createLicSync({ store, bitrix, db, persist, nextId, empresaBitrix });
  const appsync = createAppSync({ store, bitrix, db, persist, nextId, util: sync.util });
  // Envia a alteração ao card sem travar o salvamento: falha de rede vira aviso, e o próximo sync concilia.
  const aposSalvar = async l => { try { await sync.aposSalvar(l); persist(db()); return ''; } catch (e) { store.log('erro', `Sync da licença ${l.id} com o card: ${e.message}`.slice(0, 300)); return e.message; } };
  const lancar = async o => { const r = await pagar.criarConta(o); return r.ids; };

  // ---------------------------------------------------------------- licenças
  function licencaDe(b, antiga = {}) {
    const lig = !!antiga.dealId;   // ligada a um card: dados vêm do Bitrix, então não bloqueia por CNPJ/vencimento faltando
    const cl = cliente(b.cliente || b, { exigeDoc: !lig, lenient: lig });
    const custo = money(b.custoBitrix ?? 0), valor = money(b.valorCliente ?? 0);
    if (Number.isNaN(custo) || Number.isNaN(valor)) throw fail(400, 'Valores inválidos.');
    if (!isDay(b.vencimento) && !(lig && !b.vencimento)) throw fail(400, 'Informe o vencimento da assinatura do Bitrix24.');
    const parcelas = Math.max(1, Math.min(60, parseInt(b.parcelas, 10) || 1));
    if (b.primeiroVenc && !isDay(b.primeiroVenc)) throw fail(400, 'Vencimento da 1ª parcela inválido.');
    if (b.pagoBitrixEm && !isDay(b.pagoBitrixEm)) throw fail(400, 'Data de pagamento ao Bitrix inválida.');
    return { ...antiga, cliente: cl, produto: txt(b.produto, 100) || 'Licença Bitrix24', vencimento: b.vencimento, custoBitrix: custo, pagoBitrixEm: b.pagoBitrixEm || '',
      valorCliente: valor, parcelas, primeiroVenc: b.primeiroVenc || b.vencimento || '', forma: ['PIX', 'BOLETO', 'CREDIT_CARD', 'UNDEFINED'].includes(b.forma) ? b.forma : 'UNDEFINED',
      comissoes: comissoes(b.comissoes), obs: txt(b.obs, 1000), status: b.status === 'cancelada' ? 'cancelada' : 'ativa' };
  }
  const vista = l => {
    const dias = l.vencimento ? R.dayDiff(R.todayBR(), l.vencimento) : null, com = r2((l.comissoes || []).reduce((s, c) => s + comissaoValor(c, l.valorCliente), 0));
    return { ...l, diasParaVencer: dias, comissaoTotal: com, margem: r2(l.valorCliente - l.custoBitrix - com),
      situacaoLanc: { bitrix: !!l.lanc?.bitrix?.length, cobranca: !!l.lanc?.cobranca?.length, comissoes: !!l.lanc?.comissoes?.length } };
  };
  const achar = (d, id) => { const l = d.licencas.find(x => x.id === id); if (!l) throw fail(404, 'Licença não encontrada.'); return l; };

  const api = {
    listar() { const d = db(); return { portal: (() => { try { return new URL(bitrix.base).host; } catch { return ''; } })(), sincronizado: sync.ativo(), portalApps: appsync.ativo(), licencas: d.licencas.map(vista), servicos: d.servicos, assinaturas: d.assinaturas.map(vistaAss(d)), hoje: R.todayBR() }; },

    criarLicenca: serial(async b => { const d = db(), l = { id: nextId(d, 'L'), criadaEm: new Date().toISOString(), lanc: { bitrix: [], cobranca: [], comissoes: [] }, ...licencaDe(b) }; d.licencas.unshift(l); persist(d); store.log('licenca', `Licença cadastrada: ${l.cliente.empresa}`); const aviso = await aposSalvar(l); return { ...vista(l), avisoSync: aviso }; }),
    editarLicenca: serial(async (id, b) => { const d = db(), l = achar(d, id); Object.assign(l, licencaDe({ ...l, ...b, cliente: b.cliente || l.cliente }, l)); persist(d); const aviso = await aposSalvar(l); return { ...vista(l), avisoSync: aviso }; }),
    removerLicenca: serial(async id => { const d = db(), l = achar(d, id); if (l.lanc.bitrix.length || l.lanc.cobranca.length || l.lanc.comissoes.length) throw fail(409, 'Esta licença já tem lançamentos financeiros. Cancele os títulos e marque a licença como cancelada em vez de excluir.'); d.licencas = d.licencas.filter(x => x !== l); persist(d); return { ok: true }; }),

    // Registra o que foi pago ao Bitrix24 pela licença (conta a pagar; já baixada quando há data de pagamento).
    lancarBitrix: serial(async (id, b = {}) => {
      const d = db(), l = achar(d, id);
      if (l.lanc.bitrix.length) throw fail(409, 'O pagamento ao Bitrix24 desta licença já foi lançado.');
      if (!(l.custoBitrix > 0)) throw fail(400, 'Informe o valor pago ao Bitrix24 na licença.');
      const pago = b.pagoEm || l.pagoBitrixEm || '';
      if (pago && (!isDay(pago) || pago > R.todayBR())) throw fail(400, 'Data de pagamento inválida (não pode ser futura).');
      const ids = await lancar({ titulo: `Bitrix24 — ${l.produto} — ${l.cliente.empresa}`, valor: l.custoBitrix, venc: pago || l.vencimento, categoria: 'Fornecedor', beneficiario: 'Bitrix24',
        obs: `Licença de ${l.cliente.empresa} (${l.cliente.urlBitrix || 'sem URL'}), vence em ${l.vencimento.split('-').reverse().join('/')}.` });
      l.lanc.bitrix = ids;
      if (pago) await pagar.pagarConta(ids[0], { data: pago, forma: txt(b.forma, 40) || undefined, valor: l.custoBitrix });
      l.pagoBitrixEm = pago || l.pagoBitrixEm; persist(d); svc.invalidate(); store.log('licenca', `Pagamento ao Bitrix24 lançado: ${l.cliente.empresa}`);
      return { ok: true, ids, pago: !!pago };
    }),

    // Cria as parcelas a receber do cliente (deals no funil de contas); o sync emite a cobrança no Asaas.
    gerarCobranca: serial(async (id) => {
      const d = db(), l = achar(d, id);
      if (l.lanc.cobranca.length) throw fail(409, 'A cobrança desta licença já foi gerada.');
      if (!(l.valorCliente > 0)) throw fail(400, 'Informe o valor a receber do cliente.');
      if (!R.validDoc(l.cliente.cnpj)) throw fail(400, 'A cobrança no Asaas exige CNPJ/CPF válido.');
      l.companyId = await empresaBitrix(l.cliente, l.companyId);
      const r = await svc.gerar({ titulo: `${l.produto} — ${l.cliente.empresa}`, total: l.valorCliente, parcelas: l.parcelas, primeiroVenc: l.primeiroVenc,
        tipo: l.parcelas > 1 ? 'PARCELADO' : 'UNICA', forma: l.forma, companyId: l.companyId, doc: l.cliente.cnpj, origem: `licenca:${l.id}`, categoria: R.CATEGORIA_LICENCA });
      l.lanc.cobranca = r.ids.map(Number); persist(d); store.log('licenca', `Cobrança gerada: ${l.cliente.empresa} (${r.ids.length} parcela(s))`);
      return { ok: true, ids: l.lanc.cobranca, parcelas: r.schedule };
    }),

    lancarComissoes: serial(async (id, b = {}) => {
      const d = db(), l = achar(d, id);
      if (l.lanc.comissoes.length) throw fail(409, 'As comissões desta licença já foram lançadas.');
      if (!l.comissoes.length) throw fail(400, 'Esta licença não tem comissões cadastradas.');
      const venc = b.venc || l.primeiroVenc;
      if (!isDay(venc)) throw fail(400, 'Vencimento da comissão inválido.');
      const ids = [];
      for (const c of l.comissoes) ids.push(...await lancar({ titulo: `Comissão — ${l.produto} — ${l.cliente.empresa}`, valor: comissaoValor(c, l.valorCliente), venc, categoria: 'Comissão', parceiroId: c.parceiroId || undefined, beneficiario: c.parceiroId ? undefined : c.beneficiario }));
      l.lanc.comissoes = ids; persist(d); svc.invalidate(); store.log('licenca', `Comissões lançadas: ${l.cliente.empresa}`);
      return { ok: true, ids };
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
      persist(d); try { await appsync.aposSalvar(alvo); persist(d); } catch (e) { store.log('erro', `Sync da assinatura ${alvo.id} com o card: ${e.message}`.slice(0, 300)); }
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
  const runAppSync = serial(() => appsync.rodar());
  const tick = () => {
    if (sync.ativo()) runSync().catch(e => store.log('erro', `Sync de licenças: ${e.message}`.slice(0, 300)));
    if (appsync.ativo()) runAppSync().catch(e => store.log('erro', `Sync de apps: ${e.message}`.slice(0, 300)));
  };

  // Roteamento HTTP (somente administradores chegam aqui; o servidor já filtra).
  async function handle(method, u, body) {
    const p = u.pathname.replace(/\/+$/, '');
    if (p === '/api/lic' && method === 'GET') return api.listar();
    if (p === '/api/lic/appsync' && method === 'GET') return appsync.estado();
    if (p === '/api/lic/appsync' && method === 'PUT') return appsync.salvar(await body());
    if (p === '/api/lic/appsync/rodar' && method === 'POST') return runAppSync();
    if (p === '/api/lic/sync' && method === 'GET') return sync.estado();
    if (p === '/api/lic/sync' && method === 'PUT') return sync.salvar(await body());
    if (p === '/api/lic/sync/rodar' && method === 'POST') return runSync();
    if (p === '/api/lic/licencas' && method === 'POST') return api.criarLicenca(await body());
    let m = p.match(/^\/api\/lic\/licencas\/(\w+)(?:\/(bitrix|cobranca|comissoes))?$/);
    if (m) {
      if (!m[2] && method === 'PUT') return api.editarLicenca(m[1], await body());
      if (!m[2] && method === 'DELETE') return api.removerLicenca(m[1]);
      if (m[2] && method === 'POST') { const b = await body(); return m[2] === 'bitrix' ? api.lancarBitrix(m[1], b) : m[2] === 'cobranca' ? api.gerarCobranca(m[1]) : api.lancarComissoes(m[1], b); }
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
