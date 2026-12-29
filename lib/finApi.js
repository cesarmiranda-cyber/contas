'use strict';
const R = require('./rules');
const F = require('./fin');
const C = require('./finCad');
const X = require('./finExtra');
const D = require('./finDash');
const { gerarDemo } = require('./finDemo');
const { parseNfe } = require('./nfe');
const N = require('./iaNegocios');
const { parseExtratoArquivo } = require('./ofx');
const { lerLinha } = require('./boleto');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CAT_DEAL = 15;   // funil "Contratos" (Nutrimix)
const notFound = what => { const e = new Error(`${what} não encontrado.`); e.status = 404; return e; };

// Rotas /api/fin/*: empresas, contas a pagar/receber, folha, fluxo de caixa, relatórios e contratos (funil 15).
function createFinApi({ fin, empresas, svc, bitrix, asaas, store, dataDir, inter, ia }) {
  const hoje = () => R.todayBR();
  const scope = u => { const e = u.searchParams.get('empresa'); return e && e !== 'todas' ? e : ''; };
  const need = (cond, msg) => { if (!cond) throw F.bad(msg); };
  const empresaOk = id => { need(empresas.get(id), 'Empresa não encontrada.'); return id; };

  // ---------- recebíveis: deals do funil 90 + lançamentos manuais ----------
  async function receber() {
    let deals = [];
    if (bitrix.enabled) { try { deals = await svc.dealsCached(); } catch (e) { store.log('erro', `fin: leitura de deals: ${e.message}`); } }
    snapDeals = F.recebiveisDeDeals(deals, d => d.empresa);
    return [...snapDeals, ...fin.receber.all()];
  }
  let snapDeals = [];   // recebíveis do Bitrix na última leitura
  const contaAsaas = empresaId => fin.contas.all().find(c => c.ativa && c.empresaId === empresaId && c.tipo === 'asaas');
  // Cobranças pagas do Bitrix/Asaas entram como entrada na conta do tipo "Conta Asaas" da empresa (se houver). Ficam de fora as recebidas em dinheiro
  // (não passam pelo Asaas) e as de cartão só confirmadas (o Asaas ainda não creditou).
  const foraDoSaldo = new Set(['RECEIVED_IN_CASH', 'CONFIRMED']);
  const dadosContas = () => ({ pagar: fin.pagar.all(), transferencias: fin.transferencias.all(),
    receber: [...fin.receber.all(), ...snapDeals.filter(r => r.status === 'pago' && r.pagoEm && !foraDoSaldo.has(r.statusAsaas)).map(r => { const c = contaAsaas(r.empresaId); return c ? { ...r, contaId: c.id } : null; }).filter(Boolean)] });
  const contasDe = e => fin.contas.all().filter(c => c.ativa && (!e || c.empresaId === e));
  // Saldo de hoje para o fluxo de caixa: soma das contas bancárias cadastradas ou o valor informado à mão. Sem nenhum dos dois, null (a linha parte de zero).
  const saldoHoje = empresaId => {
    const cs = contasDe(empresaId);
    if (cs.length) { const d = dadosContas(); return F.round2(cs.reduce((a, c) => a + C.saldoConta(c, d, hoje()), 0)); }
    const m = fin.config.saldoInicial || {};
    if (empresaId) return m[empresaId] === undefined ? null : Number(m[empresaId]) || 0;
    return Object.keys(m).length ? Object.values(m).reduce((a, v) => a + (Number(v) || 0), 0) : null;
  };
  // O que ainda não foi lançado mas já se sabe que vem: contas fixas além dos 3 meses gerados e as próximas folhas. Só para a projeção do caixa; nada é gravado.
  const previstos = (empresaId, frente) => {
    const pag = fin.pagar.all(), novos = X.gerarRecorrentes({ recorrencias: F.pick(fin.recorrencias.all(), empresaId), existentes: [...pag, ...fin.receber.all()], hoje: hoje(), horizonte: frente + 1, ctx: lctx() });
    const out = { rec: novos.filter(x => x.tipo === 'receber'), pag: novos.filter(x => x.tipo === 'pagar') };
    if (fin.config.folhaAuto === false) return out;
    const keys = new Set(pag.map(c => c.folhaKey).filter(Boolean));
    for (const e of F.pick(fin.empresas.all().filter(x => x.ativa && !x.demo).map(x => ({ ...x, empresaId: x.id })), empresaId)) for (let i = 0; i < frente; i++) out.pag.push(...F.gerarFolha({ funcionarios: fin.funcionarios.all(), competencia: R.addMonths(`${hoje().slice(0, 7)}-01`, i).slice(0, 7), empresaId: e.id, jaGeradas: keys }, hoje()));
    return out;
  };


  // ---------- contratos (funil 15) ----------
  let cc = { at: 0, deals: [], stages: [] };
  async function loadContratos(force) {
    if (!bitrix.enabled) { const e = new Error('Bitrix24 não configurado: informe o webhook em Configurações → Integrações.'); e.status = 503; throw e; }
    if (!force && Date.now() - cc.at < 60000) return cc;
    await empresas.loadEnum().catch(() => {});
    const deals = await bitrix.listAll('crm.deal.list', { filter: { CATEGORY_ID: CAT_DEAL }, select: ['*', 'UF_*'], order: { ID: 'DESC' } });
    let stages = [];
    try { stages = ((await bitrix.call('crm.status.list', { filter: { ENTITY_ID: `DEAL_STAGE_${CAT_DEAL}` } })).result || []).map(s => ({ id: s.STATUS_ID, nome: s.NAME, semantica: s.SEMANTICS || s.EXTRA?.SEMANTICS || '' })); } catch { /* sem etapas */ }
    cc = { at: Date.now(), deals, stages, campos: await camposVigencia() };
    return cc;
  }
  // Campos de vigência do funil Contratos, achados pelo rótulo (os mesmos que a Carteira usa). Sem eles, valem as datas da própria deal.
  async function camposVigencia() {
    const defs = Object.entries(await camposDeal()), acha = (rot, tipos) => (defs.find(([, f]) => semAcento(f.nome) === rot && (!f.tipo || tipos.includes(f.tipo))) || [])[0] || '';
    const D = ['date', 'datetime'], fim = acha('data de termino da vigencia', D);
    return { auto: fim, venc: fin.config.contratoCampoVenc || fim || 'CLOSEDATE', inicio: acha('data de inicio da vigencia', D), mensal: acha('valor mensal (r$)', ['money', 'double', 'integer', 'string']) };
  }
  const etapaAtiva = (d, stages) => {
    const ativas = fin.config.contratoEtapasAtivas || [];
    if (ativas.length) return ativas.includes(d.STAGE_ID);
    const s = stages.find(x => x.id === d.STAGE_ID); return !F.etapaEncerrada(s?.nome, d.STAGE_SEMANTIC_ID === 'F' ? 'F' : s?.semantica);   // sem configuração: tudo que não foi perdido nem encerrado
  };
  const demoAtivo = () => fin.empresas.all().some(e => e.demo);
  const demoContrato = d => { const dias = d.venc ? R.dayDiff(d.venc, hoje()) : null; return { id: d.id, titulo: d.titulo, etapa: 'DEMO', etapaNome: d.etapaNome, valor: d.valor, moeda: 'BRL', inicio: d.inicio, venc: d.venc, diasParaVencer: dias, status: F.STATUS_CONTRATO(dias), responsavel: '', responsavelNome: d.responsavelNome, companyId: '', contactId: '', empresaId: d.empresaId, mycompanyId: '', obs: d.obs, criado: d.inicio, atualizado: '', cliente: d.cliente, empresa: empresas.get(d.empresaId)?.nome || '', faltas: [!d.venc && 'vencimento', !d.valor && 'valor'].filter(Boolean), cobrado: !!fin.cobrancaContrato(String(d.id)), demo: true }; };
  // Campos que ligam a deal à empresa. Sem a opção na lista do Bitrix, a “Minha empresa” basta (com o campo de lista vazio é ela que vale).
  async function camposDaEmpresa(id) {
    try { return await empresas.camposCard(id); }
    catch (e) { const x = empresas.get(id); if (x && x.ativa && !x.demo && x.bitrixCompanyId) return { [empresas.FIELD]: '', MYCOMPANY_ID: x.bitrixCompanyId }; throw e; }
  }
  // Este contrato já é avisado daqui? (a Carteira lê o mesmo funil e não repete o aviso para a mesma pessoa)
  const avisaContrato = (dealId, fim, responsavel) => { const d = cc.deals.find(x => String(x.ID) === String(dealId)); return !!(d && (fin.config.marcosAviso || []).length && String(d.ASSIGNED_BY_ID) === String(responsavel) && etapaAtiva(d, cc.stages) && R.toDay(d[cc.campos.venc]) === fim); };
  // As cobranças do contrato continuam de pé? Se todos os cards foram cancelados ou apagados no Bitrix, ele volta a aceitar uma nova geração.
  function cobrancaViva(id, deals) {
    const c = fin.cobrancaContrato(String(id)); if (!c) return null;
    const ids = (c.ids || []).map(String); if (!deals || !ids.length) return c;
    const achados = deals.filter(d => ids.includes(String(d.id)));
    if (achados.some(d => d.stageId !== R.STAGES.cancelled)) return c;
    return achados.length < ids.length && Date.now() - Date.parse(c.em || 0) < 600000 ? c : null;   // recém-criados podem ainda não ter aparecido na leitura
  }
  async function contratos({ empresaId = '', todos = false } = {}) {
    let out = [];
    if (bitrix.enabled) {
      const { deals, stages, campos } = await loadContratos(), cards = await svc.dealsCached().catch(() => null);
      let l = deals.filter(d => todos || etapaAtiva(d, stages)).map(d => ({ ...F.contratoDeDeal(d, { campoVenc: campos.venc, campoInicio: campos.inicio, campoMensal: campos.mensal, hoje: hoje(), empresaDe: d2 => empresas.empresaDe(d2) }), etapaNome: stages.find(x => x.id === d.STAGE_ID)?.nome || d.STAGE_ID }));
      if (empresaId) l = l.filter(c => c.empresaId === empresaId);
      const [nomes, users] = await Promise.all([nomesBitrix(l), nomesUsuarios(l)]);
      out = l.map(c => {
        const ct = { ...c, cliente: nomes[`c${c.companyId}`] || nomes[`p${c.contactId}`] || '', responsavelNome: users[c.responsavel] || '', empresa: empresas.get(c.empresaId)?.nome || nomes[`c${c.mycompanyId}`] || '' };
        return { ...ct, faltas: F.faltasContrato(ct), cobrado: !!cobrancaViva(c.id, cards) };
      });
    }
    const dm = fin.contratosDemo.all().map(demoContrato).filter(c => !empresaId || c.empresaId === empresaId);
    return [...out, ...dm].sort((a, b) => (a.venc || '9999').localeCompare(b.venc || '9999'));
  }
  // nomes de empresas e contatos em lote (c<id> = empresa, p<id> = contato)
  async function nomesBitrix(list) {
    const out = {};
    const run = async (method, ids, fn) => {
      for (let i = 0; i < ids.length; i += 50) {
        try { for (const x of (await bitrix.call(method, { filter: { ID: ids.slice(i, i + 50) }, select: ['ID', 'TITLE', 'NAME', 'LAST_NAME'] })).result || []) fn(x); } catch { /* sem nomes */ }
      }
    };
    await run('crm.company.list', [...new Set(list.flatMap(c => [c.companyId, c.mycompanyId]).filter(Boolean))], x => { out[`c${x.ID}`] = x.TITLE; });
    await run('crm.contact.list', [...new Set(list.map(c => c.contactId).filter(Boolean))], x => { out[`p${x.ID}`] = [x.NAME, x.LAST_NAME].filter(Boolean).join(' '); });
    return out;
  }
  async function nomesUsuarios(list) {
    const ids = [...new Set(list.map(c => c.responsavel).filter(Boolean))], out = {};
    if (!ids.length) return out;
    for (let i = 0; i < ids.length; i += 50) try { for (const u of (await bitrix.call('user.get', { filter: { ID: ids.slice(i, i + 50) } })).result || []) out[u.ID] = [u.NAME, u.LAST_NAME].filter(Boolean).join(' ') || u.EMAIL; } catch { /* sem nomes */ }
    return out;
  }
  // rótulos e opções dos campos personalizados da deal (para mostrar os dados do contrato como no Bitrix)
  let ufCache = { at: 0, map: {} };
  async function camposDeal() {
    if (Date.now() - ufCache.at < 300000) return ufCache.map;
    const map = {};
    try {
      for (const f of (await bitrix.call('crm.deal.userfield.list', {})).result || []) {
        const lb = f.EDIT_FORM_LABEL; const nome = typeof lb === 'string' ? lb : (lb?.br || lb?.pt || lb?.en || Object.values(lb || {})[0] || f.FIELD_NAME);
        map[f.FIELD_NAME] = { nome, tipo: f.USER_TYPE_ID, opcoes: Object.fromEntries((f.LIST || []).map(i => [String(i.ID), i.VALUE])) };
      }
    } catch { /* sem rótulos */ }
    try {   // crm.deal.fields traz os rótulos e as opções mesmo quando a lista de campos vem sem eles
      for (const [k, f] of Object.entries((await bitrix.call('crm.deal.fields', {})).result || {})) {
        if (!k.startsWith('UF_')) continue; const m = map[k], rot = f.formLabel || f.listLabel || '';
        map[k] = { nome: (m && m.nome !== k && m.nome) || rot || k, tipo: (m && m.tipo) || f.type, opcoes: m && Object.keys(m.opcoes).length ? m.opcoes : Object.fromEntries((f.items || []).map(i => [String(i.ID), i.VALUE])) };
      }
    } catch { /* fica com o que veio da lista */ }
    ufCache = { at: Date.now(), map };
    return map;
  }
  const semAcento = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const dataBR = d => (d ? d.split('-').reverse().join('/') : '');
  const valorCampo = (v, def) => {
    if (v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length)) return '';
    const tipo = def?.tipo, one = x => {
      if (x && typeof x === 'object') return 'arquivo anexado';
      if (tipo === 'date' || tipo === 'datetime') return dataBR(R.toDay(x));
      if (tipo === 'boolean') return ['1', 'Y', 'true'].includes(String(x)) ? 'Sim' : 'Não';
      if (tipo === 'money') { const [n, m] = String(x).split('|'); return Number.isFinite(Number(n)) && n !== '' ? (!m || m === 'BRL' ? F.brl(Number(n)) : `${m} ${n}`) : ''; }
      return (def?.opcoes && def.opcoes[String(x)]) || (x === true ? 'Sim' : String(x));
    };
    return (Array.isArray(v) ? v : typeof v === 'object' && !v.id && !v.showUrl ? Object.values(v) : [v]).map(one).filter(Boolean).join(', ');
  };
  async function contratoDaDeal(dealId) {
    const dd = fin.contratosDemo.all().find(x => String(x.id) === String(dealId));
    if (dd) {
      const c = demoContrato(dd), parcelas = fin.receber.all().filter(r => r.contratoId === String(dd.id)).map(r => ({ id: r.id, dealId: null, origem: 'manual', descricao: r.descricao + (r.parcela ? ` (${r.parcela})` : ''), cliente: r.cliente, valor: r.valor, venc: r.venc, status: F.statusReceber(r, hoje()), link: '' })).sort((a, b) => a.venc.localeCompare(b.venc));
      const abertas = parcelas.filter(p => p.status !== 'pago' && p.status !== 'cancelado'), sm = l => F.round2(l.reduce((a, p) => a + p.valor, 0));
      return { contrato: c, cliente: { nome: dd.cliente, tipo: 'Empresa', doc: dd.clienteDoc, email: dd.email, telefone: dd.telefone, endereco: dd.endereco, contatos: dd.contatos || [] }, dados: (dd.dados || []).map(x => ({ campo: '', nome: x.nome, valor: x.valor })),
        financeiro: { parcelas, aberto: sm(abertas), atrasado: sm(parcelas.filter(p => p.status === 'atrasado')), pago: sm(parcelas.filter(p => p.status === 'pago')) }, avisos: [], host: '', cobrancas: fin.cobrancaContrato(String(dd.id)), asaasPronto: false, demo: true };
    }
    const all = await contratos({ todos: true });
    const c = all.find(x => x.id === +dealId);
    if (!c) throw notFound('Contrato');
    const raw = cc.deals.find(d => +d.ID === c.id) || {};
    let cliente = { nome: c.cliente, tipo: '', doc: '', email: '', telefone: '', endereco: '', contatos: [] };
    const tel = e => e.PHONE?.[0]?.VALUE || '', mail = e => e.EMAIL?.[0]?.VALUE || '';
    try {
      if (c.companyId) {
        const e = (await bitrix.call('crm.company.get', { id: c.companyId })).result || {};
        let doc = R.findDoc(e, ['UF_CRM_CNPJ', 'UF_CRM_6675B86EE950A']);
        if (!doc) { try { const rq = (await bitrix.call('crm.requisite.list', { filter: { ENTITY_TYPE_ID: 4, ENTITY_ID: c.companyId }, select: ['RQ_CNPJ', 'RQ_CPF'] })).result || []; doc = R.findDoc(rq[0] || {}, ['RQ_CNPJ', 'RQ_CPF']); } catch { /* sem requisitos */ } }
        cliente = { nome: e.TITLE || c.cliente, tipo: 'Empresa', doc, email: mail(e), telefone: tel(e), endereco: [e.ADDRESS, e.ADDRESS_CITY, e.ADDRESS_PROVINCE].filter(Boolean).join(' · '), contatos: [] };
      }
      const cids = [c.contactId].filter(Boolean);
      try { for (const x of (await bitrix.call('crm.deal.contact.items.get', { id: c.id })).result || []) if (!cids.includes(String(x.CONTACT_ID))) cids.push(String(x.CONTACT_ID)); } catch { /* sem contatos extras */ }
      for (const id of cids.slice(0, 5)) {
        const e = (await bitrix.call('crm.contact.get', { id })).result || {};
        const nome = [e.NAME, e.LAST_NAME].filter(Boolean).join(' ');
        cliente.contatos.push({ nome, cargo: e.POST || '', email: mail(e), telefone: tel(e) });
        if (!c.companyId && id === c.contactId) {
          let doc = R.findDoc(e, ['UF_CRM_CPF']);
          if (!doc) { try { for (const rq of (await bitrix.call('crm.requisite.list', { filter: { ENTITY_TYPE_ID: 3, ENTITY_ID: id }, select: ['RQ_CPF', 'RQ_CNPJ'] })).result || []) doc ||= R.findDoc(rq, ['RQ_CPF', 'RQ_CNPJ']); } catch { /* sem requisitos */ } }
          cliente = { ...cliente, nome: nome || c.cliente, tipo: 'Pessoa', doc, email: mail(e), telefone: tel(e) };
        }
      }
    } catch { /* cliente parcial */ }
    // campos personalizados preenchidos na deal (rótulos do Bitrix)
    const defs = await camposDeal();
    const dados = Object.entries(raw).filter(([k]) => k.startsWith('UF_CRM_') && k !== empresas.FIELD).map(([k, v]) => ({ campo: k, nome: defs[k]?.nome || k, valor: valorCampo(v, defs[k]) })).filter(x => x.valor);
    // só o financeiro deste cliente (mesma empresa/contato do contrato), marcando o que nasceu deste contrato
    const deals = bitrix.enabled ? await svc.dealsCached() : [];
    const cob = cobrancaViva(c.id, deals), idsCob = new Set((cob?.ids || []).map(String)), doCt = d => idsCob.has(String(d.id)) || String(d.origem || '') === String(c.id);
    const mine = deals.filter(d => !R.CONTRACT_STAGES.has(d.stageId) && (doCt(d) || (c.companyId && String(d.companyId) === c.companyId) || (!c.companyId && c.contactId && String(d.contactId) === c.contactId)));
    const parcelas = F.recebiveisDeDeals(mine, d => d.empresa).map(r => ({ ...r, status: F.statusReceber(r, hoje()), link: (mine.find(d => d.id === r.dealId) || {}).link || '', doContrato: doCt({ id: r.dealId, origem: r.origemDeal }) })).sort((a, b) => (a.venc || '').localeCompare(b.venc || ''));
    const soma = l => { const s = (ok, f = p => p.valor) => F.round2(l.filter(ok).reduce((a, p) => a + f(p), 0)); return { aberto: s(p => p.status !== 'pago' && p.status !== 'cancelado'), atrasado: s(p => p.status === 'atrasado'), pago: s(p => p.status === 'pago', F.pagoDe) }; };
    const minhas = parcelas.filter(p => p.doContrato), temConta = asaas.as ? await asaas.as(c.empresaId || '', async () => !!asaas.enabled) : asaas.enabled;
    return {
      contrato: c, cliente, dados,
      financeiro: { parcelas, ...soma(parcelas) },
      avisos: F.avisosValidos(c.diasParaVencer, fin.avisos(String(c.id))), host: new URL(bitrix.base).host,
      cobrancas: cob ? { ...cob, ...soma(minhas), vivas: minhas.filter(p => p.status !== 'cancelado').length, canceladas: minhas.filter(p => p.status === 'cancelado').length } : null, asaasPronto: temConta,
      faltaEmpresa: !c.empresaId && empresas.comChave().length > 0,
    };
  }

  // Avisa o responsável (notificação do Bitrix + comentário na deal) quando o contrato atinge um marco de vencimento.
  let avisando = null;   // a rotina de hora em hora e o botão ao mesmo tempo: o segundo espera o primeiro, e ninguém recebe duas vezes
  async function avisarContratos(o = {}) { while (avisando) await avisando.catch(() => {}); avisando = avisarAgora(o); try { return await avisando; } finally { avisando = null; } }
  async function avisarAgora({ simular = false } = {}) {
    const marcos = (fin.config.marcosAviso || [30, 7, 0]).map(Number).filter(Number.isFinite);
    const lista = await contratos(), enviados = [], erros = [];
    for (const c of lista.filter(x => !x.demo)) {
      const antigos = fin.avisos(String(c.id)), validos = F.avisosValidos(c.diasParaVencer, antigos);   // renovado: esquece os avisos do vencimento antigo
      if (c.diasParaVencer !== null && validos.length !== antigos.length && !simular) fin.setAvisos(String(c.id), validos);
      const marco = F.avisoDevido(c.diasParaVencer, marcos, validos);
      if (marco === null) continue;
      const msg = marco === -1 ? `Contrato vencido há ${-c.diasParaVencer} dia(s): ${c.titulo} (${c.cliente || 'sem cliente'}) venceu em ${dataBR(c.venc)}.`
        : marco === 0 && c.diasParaVencer === 0 ? `O contrato "${c.titulo}" (${c.cliente || 'sem cliente'}) vence HOJE (${dataBR(c.venc)}).`
          : `O contrato "${c.titulo}" (${c.cliente || 'sem cliente'}) vence em ${c.diasParaVencer} dia(s) (${dataBR(c.venc)}).`;
      if (!c.responsavel) { erros.push(`${c.titulo}: contrato sem responsável no Bitrix, ninguém foi avisado`); continue; }
      if (simular) { enviados.push({ id: c.id, marco, msg }); continue; }
      try {
        await bitrix.call('im.notify.personal.add', { USER_ID: c.responsavel, MESSAGE: `${msg} [URL=https://${new URL(bitrix.base).host}/crm/deal/details/${c.id}/]Abrir contrato[/URL]`, TAG: `contrato-${c.id}-${marco}` });
        try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: c.id, ENTITY_TYPE: 'deal', COMMENT: msg } }); } catch { /* opcional */ }
        fin.markAviso(String(c.id), marco);
        store.log('contrato', `Aviso de vencimento (${marco === -1 ? 'vencido' : 'D-' + marco}) enviado ao responsável ${c.responsavel}: ${c.titulo}`, { deal: c.id });
        enviados.push({ id: c.id, marco, msg });
      } catch (e) { erros.push(`contrato ${c.id}: ${e.message}`); }
    }
    return { analisados: lista.length, enviados, erros };
  }

  // ---------- pagamento pelo Asaas (contas a pagar) — sempre com confirmação explícita ----------
  const enviando = new Set();   // pedidos em andamento: o segundo clique não vira um segundo pagamento
  const chaveDe = k => { const t = String(k).trim(); return /@/.test(t) ? 'EMAIL' : /^[0-9a-f]{8}-/i.test(t) ? 'EVP' : /^\+/.test(t) ? 'PHONE' : R.validCNPJ(t) ? 'CNPJ' : R.validCPF(t) ? 'CPF' : 'EVP'; };
  async function pagarPeloAsaas(c, { confirmar, chavePix, tipoChave, aoEnviar = () => {} } = {}) {
    need(confirmar === true, 'Confirme o pagamento: ele movimenta dinheiro real da conta Asaas da empresa.');
    need(c.status !== 'paga' && c.status !== 'cancelada', 'Conta já paga ou cancelada.');
    return asaas.as(c.empresaId, async () => {
      need(asaas.enabled, 'A empresa não tem chave do Asaas.');
      let r;
      if (c.forma === 'BOLETO') {
        need(R.digits(c.codigoBarras).length >= 44, 'Informe a linha digitável/código de barras da conta.');
        const lb = lerLinha(c.codigoBarras, hoje());   // o Asaas paga o valor do boleto, não o da conta
        need(![47, 48].includes(R.digits(c.codigoBarras).length) || lb, 'A linha digitável não confere (dígito verificador). Corrija em Editar.');
        need(!lb || !lb.valor || Math.abs(lb.valor - c.valor) < 0.005, `O boleto é de ${F.brl(lb && lb.valor)} e a conta está com ${F.brl(c.valor)}. Corrija o valor ou a linha digitável antes de pagar.`);
        aoEnviar(); r = await asaas.payBill({ identificationField: R.digits(c.codigoBarras), scheduleDate: c.venc < hoje() ? hoje() : c.venc, description: c.descricao.slice(0, 100) });
      } else if (c.forma === 'PIX') {
        need(chavePix || c.chavePix, 'Informe a chave Pix do favorecido.');
        aoEnviar(); r = await asaas.transfer({ value: c.valor, pixAddressKey: chavePix || c.chavePix, pixAddressKeyType: tipoChave || chaveDe(chavePix || c.chavePix), description: c.descricao.slice(0, 100), operationType: 'PIX' });
      } else throw F.bad('O pagamento pelo Asaas vale para boleto e Pix.');
      if (['FAILED', 'CANCELLED'].includes(r.status)) throw F.bad(`O Asaas recusou o pagamento${r.failReason || r.failReasons ? `: ${r.failReason || r.failReasons}` : ''}.`);
      return { asaasId: r.id, status: r.status };
    });
  }

  // Lança no contas a pagar a folha de uma competência (idempotente: só cria o que ainda não existe).
  function gerarFolhaEmpresa(empresaId, competencia) {
    const keys = new Set(fin.pagar.all().map(c => c.folhaKey).filter(Boolean));
    const contas = F.gerarFolha({ funcionarios: fin.funcionarios.all(), competencia, empresaId, jaGeradas: keys }, hoje());
    if (contas.length) fin.pagar.add(contas);
    const info = { em: new Date().toISOString(), contas: contas.length, total: F.round2(contas.reduce((a, c) => a + c.valor, 0)) };
    if (contas.length || !fin.folhaGerada(empresaId, competencia)) fin.markFolha(empresaId, competencia, info);
    store.log('folha', `Folha ${competencia} (${empresas.get(empresaId).nome}): ${contas.length} lançamento(s) a pagar`);
    return { ...info, novas: contas.length };
  }
  // Todo mês: gera sozinho a folha da competência corrente das empresas ativas (se ainda não foi gerada).
  function folhaAuto() {
    if (fin.config.folhaAuto === false) return [];
    const comp = hoje().slice(0, 7), out = [];
    for (const e of fin.empresas.all().filter(x => x.ativa && !x.demo)) {
      if (fin.folhaGerada(e.id, comp) || !fin.funcionarios.all().some(f => f.empresaId === e.id && F.naFolha(f, comp))) continue;
      out.push({ empresa: e.nome, ...gerarFolhaEmpresa(e.id, comp) });
    }
    return out;
  }

  // ---------- dispatcher ----------
  const routes = [];
  const on = (method, re, h) => routes.push([method, new RegExp(`^/api/fin${re}$`), h]);
  const ctx = async u => ({ rec: await receber(), pag: fin.pagar.all(), func: fin.funcionarios.all(), e: scope(u) });

  const cadastros = () => ({ contas: fin.contas.all(), formas: fin.formas.all(), condicoes: fin.condicoes.all(), categorias: fin.categorias.all(), centros: fin.centros.all(), fornecedores: fin.fornecedores.all() });
  on('GET', '/bootstrap', async () => ({
    empresas: empresas.list(), config: fin.config, formas: F.FORMAS_PAG, categorias: F.CATEGORIAS_DESPESA, hoje: hoje(), campoEmpresa: empresas.FIELD,
    bitrix: bitrix.enabled, iaPronta: !!(ia && ia.pronto()), interPronto: !!(inter && inter.pronto()), host: bitrix.enabled ? new URL(bitrix.base).host : '', demo: demoAtivo(), cad: cadastros(), bancos: C.BANCOS, tiposConta: C.TIPOS_CONTA, tiposForma: C.TIPOS_FORMA,
  }));
  // cadastros: contas bancárias, formas e condições de pagamento, categorias, centros de custo, fornecedores
  const CAD = Object.keys(C.VALID).join('|');
  const nm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const semDuplicar = (t, v, id) => need(!fin[t].all().some(x => x.id !== id && nm(x.nome) === nm(v.nome) && (t !== 'contas' || x.empresaId === v.empresaId) && (t !== 'categorias' || x.tipo === v.tipo)), 'Já existe um cadastro com esse nome.');
  const usosDe = (t, a) => C.usos(t, a, { pagar: fin.pagar.all(), receber: fin.receber.all(), contas: fin.contas.all(), recorrencias: fin.recorrencias.all(), extratos: fin.extratos.all() }) + (t === 'contas' ? fin.transferencias.all().filter(x => x.de === a.id || x.para === a.id).length : t === 'fornecedores' ? fin.notas.all().filter(n => n.fornecedorId === a.id).length : 0);
  on('GET', `/cad/(${CAD})`, async ([t]) => fin[t].all());
  on('POST', `/cad/(${CAD})`, async ([t], _, b) => {
    const v = C.VALID[t](b); semDuplicar(t, v);
    if (t === 'contas') { empresaOk(v.empresaId); if (v.padrao) for (const o of fin.contas.all().filter(x => x.empresaId === v.empresaId && x.padrao)) fin.contas.put({ ...o, padrao: false }); }
    if (t === 'formas' && v.contaId) contaOk(v.contaId, fin.contas.get(v.contaId)?.empresaId);
    const item = { id: F.uid(t.slice(0, 3)), ...v }; fin[t].add(item); store.log('cadastro', `${t}: ${item.nome} criado`); return item;
  });
  on('PUT', `/cad/(${CAD})/([\\w-]+)`, async ([t, id], _, b) => {
    const a = fin[t].get(id); if (!a) throw notFound('Cadastro');
    const v = C.VALID[t]({ ...a, ...b }); semDuplicar(t, v, id);
    if (t === 'contas' && v.empresaId !== a.empresaId) { empresaOk(v.empresaId); need(!usosDe(t, a), 'Esta conta já tem lançamentos: não dá para trocar a empresa. Cadastre outra conta.'); }
    if (t === 'categorias' && v.tipo !== a.tipo) need(!usosDe(t, a), 'Esta categoria já foi usada: não dá para trocar entre receita e despesa.');
    // os lançamentos guardam o nome: ao renomear, acompanham (senão somem dos filtros, do DRE e, no fornecedor, nasceria um cadastro repetido)
    if (v.nome !== a.nome && ['categorias', 'centros', 'fornecedores'].includes(t)) {
      const campo = { categorias: 'categoria', centros: 'centro', fornecedores: 'fornecedor' }[t], doTipo = p => t === 'centros' || (t === 'fornecedores' ? p : p === (a.tipo === 'despesa'));
      const troca = x => { if (x && (t === 'fornecedores' ? x.contatoId === id : x[campo] === a.nome)) x[campo] = v.nome; };
      if (doTipo(true)) fin.pagar.all().forEach(troca); if (doTipo(false)) fin.receber.all().forEach(troca);
      fin.recorrencias.all().filter(r => doTipo(r.tipo === 'pagar')).forEach(r => troca(r.modelo)); fin.save();
    }
    if (t === 'contas' && v.padrao) for (const o of fin.contas.all().filter(x => x.empresaId === v.empresaId && x.padrao && x.id !== id)) fin.contas.put({ ...o, padrao: false });
    return fin[t].put({ ...a, ...v });
  });
  on('DELETE', `/cad/(${CAD})/([\\w-]+)`, async ([t, id]) => {
    const a = fin[t].get(id); if (!a) throw notFound('Cadastro');
    const n = usosDe(t, a);
    if (n) { fin[t].put({ ...a, ativa: false }); return { ok: true, inativado: true, usos: n }; }
    fin[t].remove(id); return { ok: true, removido: true };
  });
  // contas bancárias: saldos, extrato e transferências
  on('GET', '/contas/saldos', async (_, u) => {
    await receber();
    const e = scope(u), d = dadosContas();
    return F.pick(fin.contas.all(), e).map(c => ({ ...c, empresa: empresas.get(c.empresaId)?.nome || '', saldo: C.saldoConta(c, d, hoje()), ...(c.saldoExtrato !== undefined && c.saldoExtratoEm ? { saldoNoExtrato: C.saldoConta(c, d, c.saldoExtratoEm) } : {}), movimentos: C.movimentos(c, d).length }));
  });
  on('GET', '/contas/([\\w-]+)/extrato', async ([id], u) => { const c = fin.contas.get(id); if (!c) throw notFound('Conta'); await receber(); return C.extrato(c, dadosContas(), { de: u.searchParams.get('de') || '', ate: u.searchParams.get('ate') || '' }); });
  on('GET', '/transferencias', async (_, u) => { const e = scope(u); return fin.transferencias.all().filter(t => !e || fin.contas.get(t.de)?.empresaId === e || fin.contas.get(t.para)?.empresaId === e).sort((a, b) => b.data.localeCompare(a.data)); });
  on('POST', '/transferencias', async (_, __, b) => { const t = { id: F.uid('tr'), ...C.validarTransferencia(b, fin.contas.all(), hoje()) }; fin.transferencias.add(t); store.log('transferencia', `Transferência de ${t.valor} entre contas`); return t; });
  on('DELETE', '/transferencias/([\\w-]+)', async ([id]) => { need(fin.transferencias.get(id), 'Transferência não encontrada.'); fin.transferencias.remove(id); return { ok: true }; });

  // checklist de implantação: o que já está conectado e o que falta
  on('GET', '/status', async () => {
    const out = { bitrix: { ok: false, msg: 'Webhook não configurado' }, campoEmpresa: false, empresas: fin.empresas.all().length, empresasAsaas: empresas.list().filter(e => e.asaas.configurado).length, funcionarios: fin.funcionarios.all().length, contratos: 0, cobrancas: 0, minhas: [] };
    if (!bitrix.enabled) return out;
    try { const u = (await bitrix.call('profile', {})).result || {}; out.bitrix = { ok: true, usuario: [u.NAME, u.LAST_NAME].filter(Boolean).join(' '), admin: !!u.ADMIN, host: new URL(bitrix.base).host }; } catch (e) { out.bitrix = { ok: false, msg: e.message }; return out; }
    try { out.campoEmpresa = ((await bitrix.call('crm.deal.userfield.list', {})).result || []).some(f => f.FIELD_NAME === empresas.FIELD); } catch { /* sem campo */ }
    try { out.contratos = (await contratos()).length; } catch { /* sem contratos */ }
    try { out.cobrancas = (await receber()).filter(r => r.origem === 'bitrix').length; } catch { /* sem cobranças */ }
    try { out.minhas = await empresas.minhasBitrix(); } catch { /* sem minhas empresas */ }
    return out;
  });
  on('POST', '/empresas/importar-bitrix', async () => empresas.importarMinhas());
  // empresas
  on('GET', '/empresas', async () => empresas.list());
  on('POST', '/empresas', async (_, __, b) => { const e = empresas.add(b); store.log('empresa', `Empresa cadastrada: ${e.nome}`); return e; });
  on('POST', '/empresas/sincronizar-campo', async () => empresas.sincronizarCampo());
  on('PUT', '/empresas/([\\w-]+)', async ([id], _, b) => {
    const antes = empresas.get(id), e = empresas.update(id, b);
    if (antes && antes.nome !== e.nome && bitrix.enabled && !antes.demo) { try { if (await empresas.renomearOpcao(antes.nome, e.nome)) svc.invalidate && svc.invalidate(); } catch (x) { store.log('erro', `campo “CR · Empresa”: não foi possível renomear a opção (${x.message})`); } }
    return e;
  });
  on('DELETE', '/empresas/([\\w-]+)', async ([id]) => { empresas.remove(id); return { ok: true }; });
  on('PUT', '/empresas/([\\w-]+)/asaas', async ([id], _, b) => { const e = empresas.setAsaas(id, b); store.log('config', `Chave Asaas da empresa ${e.nome} atualizada (${e.asaas.env})`); return e; });
  on('DELETE', '/empresas/([\\w-]+)/asaas', async ([id]) => empresas.removeAsaas(id));
  on('POST', '/empresas/([\\w-]+)/asaas/test', async ([id]) => empresas.testAsaas(id));
  // configuração
  on('PUT', '/config', async (_, __, b) => {
    const p = {};
    if (typeof b.folhaAuto === 'boolean') p.folhaAuto = b.folhaAuto;
    if (typeof b.contratoCampoVenc === 'string') need(/^(|UF_CRM_[A-Z0-9_]+|CLOSEDATE|BEGINDATE)$/.test(b.contratoCampoVenc), 'Campo inválido.'), p.contratoCampoVenc = b.contratoCampoVenc;
    if (Array.isArray(b.contratoEtapasAtivas)) p.contratoEtapasAtivas = b.contratoEtapasAtivas.map(String).filter(s => /^[\w:]+$/.test(s)).slice(0, 50);
    if (Array.isArray(b.marcosAviso)) p.marcosAviso = [...new Set(b.marcosAviso.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 365))].sort((a, b2) => b2 - a).slice(0, 10);
    if (b.saldoInicial && typeof b.saldoInicial === 'object') p.saldoInicial = Object.fromEntries(Object.entries(b.saldoInicial).filter(([k]) => empresas.get(k)).map(([k, v]) => [k, F.round2(Number(v) || 0)]));
    cc.at = 0;
    return fin.setConfig(p);
  });
  // painel e caixa
  on('GET', '/resumo', async (_, u) => {
    const { rec, pag, func, e } = await ctx(u);
    let ct = []; try { ct = await contratos({ empresaId: e }); } catch { /* sem contratos */ }
    const r = F.resumo({ receber: rec, pagar: pag, funcionarios: func, contratos: ct, empresaId: e, hoje: hoje(), saldoHoje: saldoHoje(e), previstos: previstos(e, 5) });
    r.recorrencias = fin.recorrencias.all().filter(x => x.ativa && (!e || x.empresaId === e)).length;
    return r;
  });
  on('GET', '/caixa', async (_, u) => {
    let { rec, pag, e } = await ctx(u); const cid = u.searchParams.get('conta') || '';
    const lim = (v, d) => { const n = Math.floor(Number(v ?? d)); return Number.isFinite(n) ? Math.max(0, Math.min(24, n)) : d; }, atras = lim(u.searchParams.get('atras'), 2), frente = lim(u.searchParams.get('frente'), 6), pv = previstos(e, frente);
    if (cid) {
      const conta = fin.contas.get(cid); need(conta, 'Conta não encontrada.');
      // na "Conta Asaas" entram também as cobranças do Bitrix da empresa: as pagas (as mesmas do extrato) e as que ainda vão cair
      const dc = dadosContas(), abertas = conta.tipo === 'asaas' && contaAsaas(conta.empresaId)?.id === cid ? snapDeals.filter(r => r.empresaId === conta.empresaId && r.status !== 'pago') : [];
      rec = [...dc.receber, ...pv.rec].filter(r => r.contaId === cid).concat(abertas); pag = [...pag, ...pv.pag].filter(c => c.contaId === cid);
      return F.fluxoCaixa({ receber: rec, pagar: pag, hoje: hoje(), saldoHoje: C.saldoConta(conta, dc, hoje()), mesesAtras: atras, mesesFrente: frente });
    }
    return F.fluxoCaixa({ receber: [...rec, ...pv.rec], pagar: [...pag, ...pv.pag], empresaId: e, hoje: hoje(), saldoHoje: saldoHoje(e), mesesAtras: atras, mesesFrente: frente });
  });
  // receber
  on('GET', '/receber', async (_, u) => { const { rec, e } = await ctx(u); return F.pick(rec, e).map(r => ({ ...r, status: F.statusReceber(r, hoje()), realizado: F.entrou(r), conciliado: conciliados().has(r.id), empresa: empresas.get(r.empresaId)?.nome || '' })).sort((a, b) => (a.venc || '').localeCompare(b.venc || '')); });
  const conciliados = () => new Set(fin.extratos.all().filter(l => l.status === 'conciliado' && l.ref).map(l => l.ref.id));
  const soltaAnexos = l => { for (const a of (l && l.anexos) || []) if (!achaAnexo(a.id)) { try { fs.unlinkSync(path.join(anexoDir(), a.id)); } catch { /* já removido */ } } };   // só apaga o arquivo que mais ninguém usa
  // Desfazer uma baixa feita à mão. A que veio do extrato se desfaz na Conciliação, para o extrato voltar junto.
  const desfazer = (tipo, rotulo) => async ([id]) => {
    const t = fin[tipo], c = t.get(id); if (!c) throw notFound(rotulo);
    need(!conciliados().has(id), 'Esta baixa veio da conciliação. Desfaça em Contas → Conciliação.');
    const { aberto, juntou } = C.desfazerBaixa(c, c.saldoId ? t.get(c.saldoId) : t.all().find(x => x.saldoDe === id));
    if (juntou) { const s = t.get(c.saldoId); aberto.anexos = [...new Map([...(c.anexos || []), ...(s.anexos || [])].map(a => [a.id, a])).values()]; t.remove(s.id); }
    t.put(aberto); store.log(tipo, `Baixa desfeita: ${c.descricao}`); return { aberto, juntou };
  };
  const lctx = () => ({ formas: fin.formas.all(), condicoes: fin.condicoes.all(), hoje: hoje() });
  const contaOk = (id, empresaId) => { if (!id) return; const c = fin.contas.get(id); need(c && c.empresaId === empresaId, 'A conta bancária escolhida não pertence a esta empresa.'); };
  on('POST', '/parcelas/preview', async (_, __, b) => {
    const cond = fin.condicoes.get(b.condicaoId);
    return C.planejarParcelas({ total: b.valor, modo: b.modo, parcelas: b.parcelas, dias: cond ? cond.dias : b.dias, base: b.base || b.venc || hoje(), venc: b.venc, util: !!b.util });
  });
  on('POST', '/receber', async (_, __, b) => {
    empresaOk(String(b.empresaId || '')); contaOk(b.contaId, String(b.empresaId));
    const l = C.criarLancamentos(b, 'receber', lctx()); fin.receber.add(l);
    store.log('receber', `${l.length} recebimento(s) lançado(s): ${l[0].descricao}`); return l;
  });
  on('PUT', '/receber/([\\w-]+)', async ([id], _, b) => { const r = fin.receber.get(id); if (!r) throw notFound('Recebimento'); return fin.receber.put(editarLanc(r, b, 'receber')); });
  on('POST', '/receber/([\\w-]+)/baixar', async ([id], _, b) => {
    const r = fin.receber.get(id); if (!r) throw notFound('Recebimento'); contaOk(b.contaId, r.empresaId);
    const { pago, saldo } = C.baixarLancamento(r, b, hoje()); fin.receber.put(pago); if (saldo) fin.receber.add(saldo);
    store.log('receber', `Recebimento baixado: ${r.descricao}${saldo ? ' (parcial, saldo ' + saldo.valor + ')' : ''}`); return { pago, saldo };
  });
  on('POST', '/receber/([\\w-]+)/desfazer-baixa', desfazer('receber', 'Recebimento'));
  on('POST', '/receber/([\\w-]+)/cancelar', async ([id]) => { const r = fin.receber.get(id); if (!r) throw notFound('Recebimento'); need(r.status !== 'pago', 'Recebimento já baixado.'); return fin.receber.put({ ...r, status: 'cancelado' }); });
  on('DELETE', '/receber/([\\w-]+)', async ([id]) => {
    const r = fin.receber.get(id); need(r, 'Recebimento não encontrado.'); need(r.status !== 'pago', 'Recebimento já baixado: desfaça a baixa antes de excluir.');
    if (r.recId) fin.receber.put({ ...r, status: 'cancelado' }); else { fin.receber.remove(id); soltaAnexos(r); }   // de conta fixa: cancela, senão o app geraria de novo
    return { ok: true };
  });
  // pagar
  on('GET', '/pagar', async (_, u) => {
    const e = scope(u), st = u.searchParams.get('status');
    return F.pick(fin.pagar.all(), e).map(c => ({ ...c, situacao: F.statusConta(c, hoje()), realizado: F.pagoDe(c), conciliado: conciliados().has(c.id), empresa: empresas.get(c.empresaId)?.nome || '' }))
      .filter(c => !st || c.situacao === st).sort((a, b) => a.venc.localeCompare(b.venc));
  });
  // Fornecedor digitado que ainda não existe é cadastrado na hora (e fica no cadastro para as próximas contas).
  function fornecedorDe(nome, contatoId) {
    const n = String(nome || '').trim(); if (!n) return '';
    if (contatoId && fin.fornecedores.get(contatoId)) return contatoId;
    const ja = fin.fornecedores.all().find(f => nm(f.nome) === nm(n)); if (ja) return ja.id;
    const f = { id: F.uid('for'), nome: n.slice(0, 120), doc: '', email: '', telefone: '', chavePix: '', obs: 'Cadastrado ao lançar uma conta a pagar', ativa: true };
    fin.fornecedores.add(f); return f.id;
  }
  on('POST', '/pagar', async (_, __, b) => {
    empresaOk(String(b.empresaId || '')); contaOk(b.contaId, String(b.empresaId));
    if (b.fornecedor) b = { ...b, contatoId: fornecedorDe(b.fornecedor, b.contatoId) };
    const l = C.criarLancamentos(b, 'pagar', lctx()); fin.pagar.add(l);
    store.log('pagar', `${l.length} conta(s) a pagar criada(s): ${l[0].descricao}`); return l;
  });
  // edição de um lançamento em aberto (título, anotações, vencimento, valor, categoria, forma, conta...)
  function editarLanc(c, b, tipo) {
    need(c.status === 'aberta' || c.status === 'aberto', 'Só lançamentos em aberto podem ser editados.');
    const titulo = String(b.descricao ?? c.descricao).trim(); need(titulo.length >= 2 && titulo.length <= 200, 'O título precisa ter de 2 a 200 caracteres.');
    const valor = b.valor === undefined || b.valor === '' ? c.valor : Number(b.valor); need(valor > 0, 'Valor inválido.');
    const venc = b.venc || c.venc; need(F.isDay(venc), 'Vencimento inválido.');
    contaOk(b.contaId, c.empresaId);
    const forma = fin.formas.get(b.formaId ?? c.formaId) || null;
    const out = { ...c, descricao: titulo, obs: String(b.obs ?? c.obs ?? '').slice(0, 500), parcelaTitulo: String(b.parcelaTitulo ?? c.parcelaTitulo ?? '').slice(0, 200), parcelaObs: String(b.parcelaObs ?? c.parcelaObs ?? '').slice(0, 500),
      valor: F.round2(valor), venc, categoria: String(b.categoria ?? c.categoria ?? '').slice(0, 60), centro: String(b.centro ?? c.centro ?? '').slice(0, 60), contatoId: String(b.contatoId ?? c.contatoId ?? ''),
      contaId: String(b.contaId ?? c.contaId ?? ''), formaId: forma ? forma.id : '', forma: forma ? forma.tipo : (F.FORMAS_PAG.includes(b.forma) ? b.forma : c.forma) };
    if (tipo === 'pagar') Object.assign(out, { contatoId: b.fornecedor !== undefined ? fornecedorDe(b.fornecedor, b.contatoId) : out.contatoId, fornecedor: String(b.fornecedor ?? c.fornecedor ?? '').slice(0, 120), codigoBarras: String(b.codigoBarras ?? c.codigoBarras ?? '').slice(0, 120), chavePix: String(b.chavePix ?? c.chavePix ?? '').slice(0, 120) });
    else { const taxa = C.taxaForma(out.valor, forma); Object.assign(out, { cliente: String(b.cliente ?? c.cliente ?? '').slice(0, 120), clienteTipo: ['company', 'contact'].includes(b.clienteTipo ?? c.clienteTipo) ? b.clienteTipo ?? c.clienteTipo : '', clienteId: /^\d+$/.test(String(b.clienteId ?? c.clienteId ?? '')) ? String(b.clienteId ?? c.clienteId) : '', taxa, valorLiquido: F.round2(out.valor - taxa), credito: C.creditoEm(venc, forma) }); }
    return out;
  }
  on('PUT', '/pagar/([\\w-]+)', async ([id], _, b) => { const c = fin.pagar.get(id); if (!c) throw notFound('Conta'); return fin.pagar.put(editarLanc(c, b, 'pagar')); });
  on('POST', '/pagar/([\\w-]+)/baixar', async ([id], _, b) => {
    const c = fin.pagar.get(id); if (!c) throw notFound('Conta'); contaOk(b.contaId, c.empresaId);
    const { pago, saldo } = C.baixarLancamento(c, b, hoje()); fin.pagar.put(pago); if (saldo) fin.pagar.add(saldo);
    store.log('pagar', `Conta paga: ${c.descricao}${saldo ? ' (parcial, saldo ' + saldo.valor + ')' : ''}`); return { pago, saldo };
  });
  on('POST', '/pagar/([\\w-]+)/desfazer-baixa', desfazer('pagar', 'Conta'));
  on('POST', '/pagar/([\\w-]+)/cancelar', async ([id], _, b) => { const c = fin.pagar.get(id); if (!c) throw notFound('Conta'); need(c.status !== 'paga', 'Conta já paga.');
    need(!(c.asaasPagamento || c.asaasIncerto) || b.cienteAsaas === true, 'O pagamento desta conta foi enviado ao Asaas. Cancelar aqui não cancela lá: confira no Asaas antes.'); return fin.pagar.put({ ...c, status: 'cancelada' }); });
  on('POST', '/pagar/([\\w-]+)/asaas', async ([id], _, b) => {
    const c = fin.pagar.get(id); if (!c) throw notFound('Conta');
    need(!enviando.has(id), 'Este pagamento já está sendo enviado. Aguarde.');
    if (b.reenviar !== true) {
      need(!c.asaasPagamento, `Esta conta já foi enviada ao Asaas (${c.asaasPagamento}). Enviar de novo pagaria duas vezes.`);
      need(!c.asaasIncerto, 'Um envio anterior ficou sem resposta do Asaas e pode ter sido feito. Confira no Asaas antes de enviar de novo.');
    }
    enviando.add(id); let r;
    try {
      r = await pagarPeloAsaas(c, { ...b, aoEnviar: () => fin.pagar.put({ ...fin.pagar.get(id), asaasIncerto: new Date().toISOString() }) });
    } catch (e) {
      const recusado = e.status >= 400 && e.status < 500, at = fin.pagar.get(id);   // recusa clara: nada foi pago. Queda de conexão ou erro 5xx: pode ter sido, fica marcado
      if (at && at.asaasIncerto && recusado) { const { asaasIncerto, ...x } = at; fin.pagar.put(c.asaasIncerto ? { ...x, asaasIncerto: c.asaasIncerto } : x); }
      if (at && at.asaasIncerto && !recusado) throw Object.assign(new Error(`O Asaas não confirmou o pagamento (${e.message}). Ele pode ter sido feito: confira no Asaas antes de tentar de novo.`), { status: 409 });
      throw e;
    } finally { enviando.delete(id); }
    const { asaasIncerto, ...at } = fin.pagar.get(id) || c;
    fin.pagar.put({ ...at, asaasPagamento: r.asaasId, asaasEnviadoEm: hoje(), obs: `${at.obs || ''} Pagamento enviado ao Asaas (${r.asaasId}).`.trim().slice(0, 500) });
    store.log('pagar', `Pagamento enviado ao Asaas: ${c.descricao} (${r.asaasId})`); return r;
  });
  // funcionários e folha
  on('GET', '/funcionarios', async (_, u) => F.pick(fin.funcionarios.all(), scope(u)).map(f => ({ ...f, custoTotal: F.custoTotal(f), liquido: F.liquido(f), empresa: empresas.get(f.empresaId)?.nome || '' })));
  on('POST', '/funcionarios', async (_, __, b) => { empresaOk(String(b.empresaId || '')); const f = { id: F.uid('fn'), ...F.validarFuncionario(b) }; fin.funcionarios.add(f); return f; });
  on('PUT', '/funcionarios/([\\w-]+)', async ([id], _, b) => { const a = fin.funcionarios.get(id); if (!a) throw notFound('Funcionário'); return fin.funcionarios.put({ id, ...F.validarFuncionario({ ...a, ...b }) }); });
  on('DELETE', '/funcionarios/([\\w-]+)', async ([id]) => { const a = fin.funcionarios.get(id); if (!a) throw notFound('Funcionário'); fin.funcionarios.put({ ...a, ativo: false, desligamento: a.desligamento || hoje() }); return { ok: true, inativado: true }; });
  on('GET', '/folha', async (_, u) => {
    const e = scope(u), comp = u.searchParams.get('competencia') || hoje().slice(0, 7);
    need(F.isCompetencia(comp), 'Competência inválida.');
    const ids = e ? [e] : empresas.list().map(x => x.id);
    return { competencia: comp, empresas: ids.map(id => ({ empresaId: id, empresa: empresas.get(id)?.nome, gerada: fin.folhaGerada(id, comp), funcionarios: fin.funcionarios.all().filter(f => f.empresaId === id && F.naFolha(f, comp)).length, custo: F.round2(fin.funcionarios.all().filter(f => f.empresaId === id && F.naFolha(f, comp)).reduce((a, f) => a + F.custoTotal(f), 0)) })) };
  });
  on('POST', '/folha/gerar', async (_, __, b) => { empresaOk(String(b.empresaId || '')); return gerarFolhaEmpresa(String(b.empresaId), b.competencia); });
  // relatórios
  on('GET', '/relatorio', async (_, u) => {
    const { rec, pag, func, e } = await ctx(u);
    if (u.searchParams.get('tipo') === 'dre') {
      const d = C.dre({ receber: rec, pagar: pag, empresaId: e, de: u.searchParams.get('de') || '', ate: u.searchParams.get('ate') || '', regime: u.searchParams.get('regime') === 'competencia' ? 'competencia' : 'caixa' });
      const rel = { titulo: `DRE — regime de ${d.regime === 'caixa' ? 'caixa' : 'competência'}`, dre: d, colunas: ['Grupo', 'Categoria', 'Valor'],
        linhas: [...d.receitas.map(x => ['Receitas', x.categoria, x.valor]), ['Receitas', 'TOTAL DE RECEITAS', d.totalReceitas], ...d.despesas.map(x => ['Despesas', x.categoria, -x.valor]), ['Despesas', 'TOTAL DE DESPESAS', -d.totalDespesas], ['Resultado', 'RESULTADO DO PERÍODO', d.resultado]], total: d.resultado, totalLabel: `Resultado (margem ${d.margemPct}%)` };
      return u.searchParams.get('formato') === 'csv' ? { __csv: F.csv(rel), nome: `dre-${hoje()}.csv` } : rel;
    }
    const tipoR = u.searchParams.get('tipo'), de = u.searchParams.get('de') || '', ate = u.searchParams.get('ate') || '';
    const saida = rel => (u.searchParams.get('formato') === 'csv' ? { __csv: F.csv(rel), nome: `${tipoR}-${hoje()}.csv` } : rel);
    const dentro = d => (!de || d >= de) && (!ate || d <= ate);
    if (tipoR === 'notas') {
      const l = F.pick(fin.notas.all(), e).filter(n => dentro(n.entradaEm)).sort((a, b) => a.entradaEm.localeCompare(b.entradaEm));
      return saida({ titulo: 'Notas de entrada (NF-e)', colunas: ['Entrada', 'Nota', 'Fornecedor', 'Itens', 'Situação', 'Total'], linhas: l.map(n => [n.entradaEm, `${n.numero}${n.serie ? '/' + n.serie : ''}`, n.fornecedorNome, n.itens.length, n.status === 'cancelada' ? 'cancelada' : 'lançada', n.totais.total]), num: [3], total: F.round2(l.filter(n => n.status === 'lancada').reduce((a, n) => a + n.totais.total, 0)), totalLabel: 'Total das notas lançadas' });
    }
    if (tipoR === 'extrato') {
      const conta = fin.contas.get(u.searchParams.get('conta') || ''); need(conta, 'Escolha a conta bancária do extrato.');
      const x = C.extrato(conta, dadosContas(), { de, ate });
      return saida({ titulo: `Extrato — ${conta.nome}`, colunas: ['Data', 'Descrição', 'Contraparte', 'Valor', 'Saldo'], linhas: x.linhas.map(m => [m.data, m.descricao, m.contra, m.valor, m.saldo]), total: x.saldoFinal, totalLabel: 'Saldo final' });
    }
    if (tipoR === 'fluxo') {
      const pv = previstos(e, 6), cx = F.fluxoCaixa({ receber: [...rec, ...pv.rec], pagar: [...pag, ...pv.pag], empresaId: e, hoje: hoje(), saldoHoje: saldoHoje(e), mesesAtras: 2, mesesFrente: 6 });
      return saida({ titulo: 'Fluxo de caixa (realizado + previsto)', colunas: ['Mês', 'Entradas', 'Saídas', 'Resultado', 'Saldo acumulado'], linhas: cx.linhas.map(l => [l.mes, F.round2(l.entradaReal + l.entradaPrev), F.round2(l.saidaReal + l.saidaPrev), l.resultado, l.saldo]), total: cx.saldoFinal, totalLabel: 'Saldo projetado final' });
    }
    if (tipoR === 'inadimplencia') {
      const por = new Map();
      for (const r of F.pick(rec, e).map(x => ({ ...x, status: F.statusReceber(x, hoje()) })).filter(x => x.status === 'atrasado')) { const k = r.cliente || 'Sem cliente', g = por.get(k) || { n: 0, valor: 0, dias: 0 }; g.n++; g.valor += r.valor; g.dias = Math.max(g.dias, -R.dayDiff(r.venc, hoje())); por.set(k, g); }
      const l = [...por].map(([cli, g]) => [cli, g.n, g.dias, F.round2(g.valor)]).sort((a, b) => b[3] - a[3]);
      return saida({ titulo: 'Inadimplência por cliente', colunas: ['Cliente', 'Títulos em atraso', 'Maior atraso (dias)', 'Valor em atraso'], linhas: l, num: [1, 2], total: F.round2(l.reduce((a, x) => a + x[3], 0)), totalLabel: 'Total em atraso' });
    }
    const rel = F.relatorio({ tipo: u.searchParams.get('tipo'), receber: rec, pagar: pag, funcionarios: func, empresaId: e, de: u.searchParams.get('de') || '', ate: u.searchParams.get('ate') || '', hoje: hoje() });
    return u.searchParams.get('formato') === 'csv' ? { __csv: F.csv(rel), nome: `${u.searchParams.get('tipo')}-${hoje()}.csv` } : rel;
  });
  // contratos
  on('GET', '/contratos', async (_, u) => contratos({ empresaId: scope(u), todos: u.searchParams.get('todos') === '1' }));
  on('GET', '/contratos/campos', async () => {
    ufCache.at = 0; const l = await loadContratos(true), defs = await camposDeal();
    return { campos: Object.entries(defs).filter(([, x]) => ['date', 'datetime'].includes(x.tipo)).map(([campo, x]) => ({ campo, nome: x.nome })), etapas: l.stages, padrao: l.campos.auto ? defs[l.campos.auto].nome : 'Data de fechamento da deal' };
  });
  on('POST', '/contratos/avisar', async (_, __, b) => avisarContratos({ simular: !!b.simular }));
  on('GET', '/contratos/(\\d+)', async ([id]) => contratoDaDeal(id));


  // ---------- conciliação bancária (extrato OFX) ----------
  const linhaOk = id => { const l = fin.extratos.get(id); if (!l) throw notFound('Linha do extrato'); return l; };
  const tabela = tipo => (tipo === 'pagar' ? fin.pagar : tipo === 'nota' ? fin.notas : fin.receber);
  function aplicar(linha, lanc, tipo, modo) {
    need(linha.status === 'pendente', 'Esta linha do extrato já foi tratada.');
    const conta = fin.contas.get(linha.contaId);
    need(lanc.empresaId === conta.empresaId, 'O lançamento é de outra empresa.');
    need((linha.valor > 0) === (tipo === 'receber'), tipo === 'receber' ? 'Entrada do banco só concilia com conta a receber.' : 'Saída do banco só concilia com conta a pagar.');
    const { pago, saldo } = C.baixarLancamento(lanc, X.baixaPorExtrato(lanc, linha, { modo }), hoje());
    tabela(tipo).put(pago); if (saldo) tabela(tipo).add(saldo);
    return fin.extratos.put({ ...linha, status: 'conciliado', ref: { tipo, id: lanc.id, antes: lanc, saldoId: saldo ? saldo.id : '', criada: false }, conciliadoEm: hoje() });
  }
  const dadosSug = () => ({ pagar: fin.pagar.all(), receber: fin.receber.all() });
  const comSug = l => ({ ...l, ref: l.ref ? { tipo: l.ref.tipo, id: l.ref.id, criada: l.ref.criada } : null, sugestoes: l.status === 'pendente' ? X.sugestoes(l, fin.contas.get(l.contaId), dadosSug()) : [] });
  function importarExtrato(conta, parsed, origem) {
    const { novas, repetidas } = X.novasLinhas(parsed, conta.id, fin.extratos.all(), hoje());
    let anteriores = 0;
    for (const l of novas) if (l.data < conta.dataSaldo) { l.status = 'ignorado'; l.motivo = 'Anterior ao saldo inicial da conta'; anteriores++; }
    fin.extratos.add(novas);
    if (parsed.saldoFinal !== null && !Number.isNaN(parsed.saldoFinal) && (!conta.saldoExtratoEm || !parsed.saldoEm || parsed.saldoEm >= conta.saldoExtratoEm)) fin.contas.put({ ...conta, saldoExtrato: parsed.saldoFinal, saldoExtratoEm: parsed.saldoEm });
    const dg = v => R.digits(v).replace(/^0+/, ''), pa = dg(parsed.conta), ca = dg(conta.numero);
    const aviso = origem === 'arquivo' && pa && ca && !(pa.endsWith(ca) || ca.endsWith(pa)) ? `O número da conta no arquivo (${parsed.conta}) é diferente da conta escolhida (${conta.numero}). Confira se escolheu a conta certa.` : '';
    store.log('conciliacao', `Extrato (${origem}) importado em ${conta.nome}: ${novas.length} nova(s), ${repetidas} repetida(s)`);
    return { novas: novas.length, repetidas, anteriores, periodo: [parsed.inicio, parsed.fim], saldoExtrato: parsed.saldoFinal, aviso };
  }
  on('POST', '/conciliacao/importar', async (_, __, b) => {   // arquivo OFX ou camt.053 (Itaú Empresas)
    const conta = fin.contas.get(String(b.contaId || '')); need(conta, 'Escolha a conta bancária do extrato.');
    return importarExtrato(conta, parseExtratoArquivo(b.ofx), 'arquivo');
  });
  on('POST', '/conciliacao/inter', async (_, __, b) => {   // busca o extrato direto na API do Banco Inter
    need(inter && inter.pronto(), 'O Banco Inter ainda não foi configurado em Configurações → Integrações.');
    const conta = fin.contas.get(String(b.contaId || '')); need(conta, 'Escolha a conta bancária do extrato.');
    const ate = b.ate || hoje(), de = b.de || C.addDias(ate, -30); need(de <= ate, 'Período inválido.');
    return importarExtrato(conta, await inter.extrato(de, ate), 'API do Inter');
  });
  on('GET', '/conciliacao', async (_, u) => {
    const e = scope(u), conta = u.searchParams.get('conta') || '', st = u.searchParams.get('status') || 'pendente';
    const l = fin.extratos.all().filter(x => (!conta || x.contaId === conta) && (!e || fin.contas.get(x.contaId)?.empresaId === e) && (st === 'todos' || x.status === st)).sort((a, b) => b.data.localeCompare(a.data));
    const cont = fin.extratos.all().filter(x => (!conta || x.contaId === conta) && (!e || fin.contas.get(x.contaId)?.empresaId === e)).reduce((a, x) => ({ ...a, [x.status]: (a[x.status] || 0) + 1 }), {});
    return { linhas: l.slice(0, 300).map(comSug), total: l.length, contadores: cont };
  });
  on('POST', '/conciliacao/auto', async (_, __, b) => {
    let n = 0;
    for (const l of fin.extratos.all().filter(x => x.status === 'pendente' && (!b.contaId || x.contaId === b.contaId))) {
      const s = X.sugestoes(l, fin.contas.get(l.contaId), dadosSug(), 2);
      if (s.length && X.forte(s[0]) && !(s[1] && X.forte(s[1]))) { try { aplicar(l, tabela(s[0].tipo).get(s[0].id), s[0].tipo, 'parcial'); n++; } catch { /* segue para a próxima */ } }
    }
    store.log('conciliacao', `Conciliação automática: ${n} linha(s)`); return { conciliadas: n };
  });
  on('POST', '/conciliacao/([\\w-]+)/conciliar', async ([id], _, b) => {
    const l = linhaOk(id), tipo = l.valor > 0 ? 'receber' : 'pagar', lanc = tabela(tipo).get(String(b.lancId || ''));
    need(lanc, 'Escolha o lançamento a conciliar.'); return comSug(aplicar(l, lanc, tipo, b.modo === 'desconto' ? 'desconto' : 'parcial'));
  });
  on('POST', '/conciliacao/([\\w-]+)/criar', async ([id], _, b) => {
    const l = linhaOk(id); need(l.status === 'pendente', 'Esta linha do extrato já foi tratada.');
    const conta = fin.contas.get(l.contaId), tipo = l.valor > 0 ? 'receber' : 'pagar', abs = F.round2(Math.abs(l.valor));
    const [novo] = C.criarLancamentos({ empresaId: conta.empresaId, descricao: b.descricao || l.descricao, categoria: b.categoria, centro: b.centro, contaId: conta.id, valor: abs, venc: l.data, forma: 'TRANSFERENCIA', [tipo === 'pagar' ? 'fornecedor' : 'cliente']: b.contra || '', obs: `Criado a partir do extrato: ${l.descricao}`.slice(0, 500) }, tipo, lctx());
    const { pago } = C.baixarLancamento(novo, { data: l.data, contaId: conta.id, valor: abs, obs: 'Criado pela conciliação' }, hoje());
    tabela(tipo).add(pago);
    return comSug(fin.extratos.put({ ...l, status: 'conciliado', ref: { tipo, id: pago.id, criada: true }, conciliadoEm: hoje() }));
  });
  on('POST', '/conciliacao/([\\w-]+)/ignorar', async ([id]) => { const l = linhaOk(id); need(l.status === 'pendente', 'Esta linha do extrato já foi tratada.'); return comSug(fin.extratos.put({ ...l, status: 'ignorado', motivo: 'Ignorado manualmente' })); });
  on('POST', '/conciliacao/([\\w-]+)/desfazer', async ([id]) => {
    const l = linhaOk(id);
    if (l.status === 'ignorado') return comSug(fin.extratos.put({ ...l, status: 'pendente', motivo: '' }));
    need(l.status === 'conciliado' && l.ref, 'Nada para desfazer.');
    const t = tabela(l.ref.tipo), atual = t.get(l.ref.id);
    if (l.ref.criada) { if (atual) { t.remove(l.ref.id); soltaAnexos(atual); } }
    else if (atual) {
      if (l.ref.saldoId) { const sd = t.get(l.ref.saldoId); need(!sd || sd.status === 'aberta' || sd.status === 'aberto', 'O saldo restante já foi baixado: desfaça aquela baixa primeiro.'); if (sd) { atual.anexos = [...(atual.anexos || []), ...(sd.anexos || [])]; t.remove(sd.id); } }
      const ax = [...new Map((atual.anexos || []).map(a => [a.id, a])).values()];   // o que foi anexado depois de conciliar continua
      t.put({ ...l.ref.antes, ...(ax.length || l.ref.antes.anexos ? { anexos: ax } : {}) });
    }
    return comSug(fin.extratos.put({ ...l, status: 'pendente', ref: null, conciliadoEm: '' }));
  });

  // ---------- IA: lê boleto/nota, ajuda a conciliar e escreve a cobrança. Nada é lançado, conciliado, pago ou enviado aqui ----------
  const nomesCat = tipo => fin.categorias.all().filter(c => c.ativa !== false && (!tipo || c.tipo === tipo));
  on('POST', '/ia/documento', async (_, __, b) => {
    const m = N.material(b), cats = nomesCat('despesa').map(c => c.nome);
    return N.montaFin(await N.pede(ia, 'documento_fin', N.SIS_FIN, N.pedidoFin(cats) + N.cola(m), N.S_FIN, m.imagens), { cats, empresas: fin.empresas.all(), fornecedores: fin.fornecedores.all(), pagar: fin.pagar.all(), hoje: hoje(), fonte: m.fonte });
  });
  on('POST', '/ia/conciliacao', async (_, __, b) => {
    const conta = fin.contas.get(String(b.contaId || '')); need(conta, 'Escolha a conta bancária.'); const sug = dadosSug();
    const linhas = fin.extratos.all().filter(l => l.status === 'pendente' && l.contaId === conta.id && !X.sugestoes(l, conta, sug).length).sort((p, q) => q.data.localeCompare(p.data)).slice(0, 25); if (!linhas.length) return { sugestoes: [], lidas: 0, aviso: 'As linhas pendentes já têm sugestão do sistema.' };
    const de = C.addDias(linhas.at(-1).data, -60), ate = C.addDias(linhas[0].data, 60), alvos = linhas.map(l => Math.abs(l.valor)), perto = l => Math.min(...alvos.map(v => Math.abs(v - l.valor) / Math.max(1, l.valor)));
    const lancs = [...sug.pagar.filter(l => l.status === 'aberta').map(l => ({ id: l.id, tipo: 'pagar', descricao: l.descricao, contra: l.fornecedor || '', valor: l.valor, venc: l.venc, empresaId: l.empresaId })), ...sug.receber.filter(l => l.status === 'aberto' && l.origem === 'manual').map(l => ({ id: l.id, tipo: 'receber', descricao: l.descricao, contra: l.cliente || '', valor: l.valor, venc: l.venc, empresaId: l.empresaId }))]
      .filter(l => l.empresaId === conta.empresaId && l.venc >= de && l.venc <= ate && perto(l) <= 0.15).sort((p, q) => perto(p) - perto(q)).slice(0, 80), cats = nomesCat();
    return { sugestoes: N.montaConc(await N.pede(ia, 'conciliacao', N.SIS_CONC, N.pedidoConc({ linhas, lancs, cats }), N.S_CONC, [], 8000), { linhas, lancs, cats }), lidas: linhas.length };
  });
  on('POST', '/ia/cobranca', async (_, __, b) => {
    const r = (await receber()).map(x => ({ ...x, status: F.statusReceber(x, hoje()) })).find(x => x.id === String(b.id || '')); need(r, 'Recebimento não encontrado.'); need(!['pago', 'cancelado'].includes(r.status), 'Este recebimento já foi encerrado.'); need(r.venc, 'Este recebimento não tem vencimento.');
    const dias = R.dayDiff(hoje(), r.venc), extra = String(b.extra || '').trim().slice(0, 800), marcas = ['[CLIENTE]', '[SERVICO]', '[VALOR]', '[VENCIMENTO]', ...(r.link ? ['[LINK]'] : [])];
    const objetivo = dias <= 0 ? 'Lembrar com simpatia que a cobrança vence em breve.' : dias <= 7 ? 'Avisar com gentileza que o pagamento não foi identificado; pode ter sido esquecimento.' : dias <= 30 ? 'Pedir a regularização do pagamento em atraso e uma previsão de data, com educação e firmeza.' : 'Pedir contato para combinar a regularização de um atraso longo, com firmeza e respeito.';
    const fatos = `Cliente: [CLIENTE]\nCobrança: [SERVICO]\nValor: [VALOR]\nVencimento: [VENCIMENTO]\nSituação: ${dias > 0 ? `${dias} dia(s) em atraso` : dias === 0 ? 'vence hoje' : `faltam ${-dias} dia(s)`}${r.link ? '\nLink para pagar: [LINK]' : ''}\nSe o cliente já pagou, pedir que desconsidere.`;
    return { ...N.montaMsg(await N.pede(ia, 'mensagem_cliente', N.SIS_MSG, N.pedidoMsg({ objetivo, fatos, marcas, extra }), N.S_MSG), { valores: { '[CLIENTE]': r.cliente || 'cliente', '[SERVICO]': r.descricao || 'serviço contratado', '[VALOR]': N.brl(r.valor), '[VENCIMENTO]': N.br(r.venc), '[LINK]': r.link || '' }, obrigatorias: marcas.filter(k => k !== '[CLIENTE]' && k !== '[SERVICO]'), fonte: `${fatos} ${extra}` }), dias };
  });
  // títulos vencidos por empresa do Bitrix24 (sinal de risco na Carteira)
  async function atrasosPorEmpresa() { const m = new Map(); for (const x of await receber()) { const e = x.companyId && x.companyId !== '0' ? x.companyId : x.clienteTipo === 'company' ? x.clienteId : ''; if (e && F.statusReceber(x, hoje()) === 'atrasado') m.set(e, (m.get(e) || 0) + 1); } return m; }

  // ---------- recorrências (contas fixas sem data final) ----------
  const recCtx = () => lctx();
  function gerarRecorrenciasAgora() {
    const novos = X.gerarRecorrentes({ recorrencias: fin.recorrencias.all(), existentes: [...fin.pagar.all(), ...fin.receber.all()], hoje: hoje(), ctx: recCtx() });
    const pg = novos.filter(x => x.tipo === 'pagar'), rc = novos.filter(x => x.tipo === 'receber');
    if (pg.length) fin.pagar.add(pg); if (rc.length) fin.receber.add(rc);
    return novos.length;
  }
  on('GET', '/recorrencias', async (_, u) => F.pick(fin.recorrencias.all(), scope(u)).map(r => ({ ...r, empresa: empresas.get(r.empresaId)?.nome || '', geradas: [...fin.pagar.all(), ...fin.receber.all()].filter(x => x.recId === r.id).length })));
  on('POST', '/recorrencias', async (_, __, b) => {
    empresaOk(String(b.empresaId || '')); contaOk(b.modelo?.contaId, String(b.empresaId));
    const v = X.validarRecorrencia(b, hoje());
    C.criarLancamentos({ ...v.modelo, empresaId: v.empresaId, venc: v.inicio, parcelas: 1 }, v.tipo, recCtx());   // valida o modelo
    const r = { id: F.uid('rec'), ...v }; fin.recorrencias.add(r);
    store.log('recorrencia', `Recorrência criada: ${v.modelo.descricao}`); return { ...r, geradas: gerarRecorrenciasAgora() };
  });
  on('PUT', '/recorrencias/([\\w-]+)', async ([id], _, b) => {
    const r = fin.recorrencias.get(id); if (!r) throw notFound('Recorrência');
    const modelo = { ...r.modelo, ...(b.valor !== undefined ? { valor: b.valor } : {}), ...(b.descricao ? { descricao: b.descricao } : {}) };
    const v = X.validarRecorrencia({ ...r, ativa: b.ativa ?? r.ativa, fim: b.fim ?? r.fim, modelo }, hoje());
    fin.recorrencias.put({ ...r, ...v, ...(v.ativa && !r.ativa ? { desde: `${hoje().slice(0, 7)}-01` } : {}) });
    let ajustadas = 0;
    if (b.aplicarFuturos && b.valor !== undefined) for (const t of [fin.pagar, fin.receber]) for (const x of t.all().filter(y => y.recId === id && (y.status === 'aberta' || y.status === 'aberto') && y.venc >= hoje())) { const taxa = t === fin.receber ? C.taxaForma(v.modelo.valor, fin.formas.get(x.formaId)) : 0; t.put({ ...x, valor: v.modelo.valor, descricao: v.modelo.descricao, ...(t === fin.receber ? { taxa, valorLiquido: F.round2(v.modelo.valor - taxa) } : {}) }); ajustadas++; }
    return { ok: true, ajustadas, geradas: gerarRecorrenciasAgora() };
  });
  on('DELETE', '/recorrencias/([\\w-]+)', async ([id]) => {
    need(fin.recorrencias.get(id), 'Recorrência não encontrada.'); let removidas = 0;
    for (const t of [fin.pagar, fin.receber]) for (const x of t.all().filter(y => y.recId === id && (y.status === 'aberta' || y.status === 'aberto') && y.venc > hoje())) { t.remove(x.id); removidas++; }
    fin.recorrencias.remove(id); return { ok: true, removidas };
  });

  // ---------- fluxo de caixa por conta ----------
  on('GET', '/caixa/contas', async (_, u) => {
    await receber();
    const e = scope(u), d = dadosContas(), lim = C.addDias(hoje(), 30);
    return contasDe(e).map(c => {
      const rec = fin.receber.all().filter(r => r.contaId === c.id && r.status === 'aberto' && (r.credito || r.venc) <= lim), pag = fin.pagar.all().filter(p => p.contaId === c.id && p.status === 'aberta' && p.venc <= lim);
      const saldo = C.saldoConta(c, d, hoje()), ent = F.round2(rec.reduce((a, r) => a + (r.valorLiquido ?? r.valor), 0)), sai = F.round2(pag.reduce((a, p) => a + p.valor, 0));
      return { id: c.id, nome: c.nome, empresa: empresas.get(c.empresaId)?.nome || '', saldo, entradas30: ent, saidas30: sai, projetado30: F.round2(saldo + ent - sai) };
    });
  });

  // ---------- anexos (boleto, nota fiscal, comprovante) ----------
  const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', xml: 'application/xml', txt: 'text/plain', csv: 'text/csv', ofx: 'text/plain', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const ANEXO_MAX = 8 * 1024 * 1024, anexoDir = () => { const d = path.join(dataDir || path.join(__dirname, '..', 'data'), 'anexos'); fs.mkdirSync(d, { recursive: true }); return d; };
  const achaAnexo = id => { for (const t of [fin.pagar, fin.receber, fin.notas]) for (const l of t.all()) { const a = (l.anexos || []).find(x => x.id === id); if (a) return { t, l, a }; } return null; };
  on('POST', '/anexos', async (_, __, b) => {
    const t = tabela(['pagar', 'nota'].includes(b.tipo) ? b.tipo : 'receber'), l = t.get(String(b.lancId || '')); need(l, 'Lançamento não encontrado.');
    const nome = path.basename(String(b.nome || 'arquivo')).replace(/[^\p{L}\p{N}._\- ()]/gu, '_').slice(0, 120), ext = (nome.split('.').pop() || '').toLowerCase();
    need(MIME[ext], 'Tipo de arquivo não permitido. Use PDF, imagem (PNG/JPG), XML, planilha, Word, CSV ou TXT.');
    const dados = Buffer.from(String(b.base64 || ''), 'base64'); need(dados.length > 0, 'Arquivo vazio.'); need(dados.length <= ANEXO_MAX, 'O arquivo passa de 8 MB.');
    need((l.anexos || []).length < 10, 'No máximo 10 anexos por lançamento.');
    const id = 'ax_' + crypto.randomBytes(9).toString('hex');
    fs.writeFileSync(path.join(anexoDir(), id), dados);
    const meta = { id, nome, ext, tamanho: dados.length, em: new Date().toISOString() };
    t.put({ ...l, anexos: [...(l.anexos || []), meta] }); store.log('anexo', `Anexo ${nome} em ${l.descricao}`); return meta;
  });
  on('GET', '/anexos/(ax_[0-9a-f]+)', async ([id]) => {
    const f = achaAnexo(id); if (!f) throw notFound('Anexo');
    return { __file: { nome: f.a.nome, mime: MIME[f.a.ext] || 'application/octet-stream', dados: fs.readFileSync(path.join(anexoDir(), id)) } };
  });
  on('DELETE', '/anexos/(ax_[0-9a-f]+)', async ([id]) => {
    const f = achaAnexo(id); if (!f) throw notFound('Anexo');
    need(f.t !== fin.notas, 'O XML da nota fiscal fica guardado com ela.');
    f.t.put({ ...f.l, anexos: f.l.anexos.filter(x => x.id !== id) }); soltaAnexos({ anexos: [f.a] }); return { ok: true };
  });


  // ---------- NF-e de entrada: lê o XML, registra a nota e lança os títulos a pagar (não há controle de estoque) ----------
  const digitos = v => R.digits(v);
  const fornecedorDoXml = nf => fin.fornecedores.all().find(f => f.doc && f.doc === nf.fornecedor.doc) || null;
  on('POST', '/nfe/previa', async (_, __, b) => {
    const nf = parseNfe(b.xml);
    const dupl = nf.chave ? fin.notas.all().find(n => n.chave === nf.chave && n.status !== 'cancelada') : null;
    const emp = empresas.list().find(e => nf.destinatario.doc && digitos(e.cnpj) === nf.destinatario.doc && e.ativa) || null;
    const empresaId = emp ? emp.id : (b.empresaId || '');
    const f = fornecedorDoXml(nf);
    return { nota: nf, duplicada: dupl ? { id: dupl.id, numero: dupl.numero, entradaEm: dupl.entradaEm } : null, empresaSugerida: emp ? emp.id : '', destinatarioConhecido: !!emp,
      fornecedorId: f ? f.id : '', formaSugerida: nf.formaSugerida };
  });
  on('POST', '/nfe/importar', async (_, __, b) => {
    const nf = parseNfe(b.xml), empresaId = String(b.empresaId || ''); empresaOk(empresaId);
    const emp = empresas.get(empresaId); contaOk(b.contaId, empresaId);
    const dupl = nf.chave ? fin.notas.all().find(n => n.chave === nf.chave && n.status !== 'cancelada') : null;
    need(!dupl, `Esta nota já foi importada (nº ${dupl && dupl.numero}, entrada em ${dupl && dupl.entradaEm.split('-').reverse().join('/')}).`);
    if (nf.destinatario.doc && digitos(emp.cnpj) && nf.destinatario.doc !== digitos(emp.cnpj) && !b.ignorarDestinatario) throw F.bad(`O destinatário da nota (${nf.destinatario.doc}) não é o CNPJ da empresa escolhida (${digitos(emp.cnpj)}). Escolha a empresa certa ou marque “Importar mesmo assim”.`);
    const entradaEm = b.entradaEm || hoje();
    need(F.isDay(entradaEm) && entradaEm <= hoje(), 'Informe uma data de entrada válida (não pode ser futura).');
    // títulos a pagar
    const T = b.titulos || {}, modo = T.modo || (nf.duplicatas.length ? 'duplicatas' : 'condicao');
    let linhas = [];
    if (modo === 'duplicatas') linhas = (Array.isArray(T.manual) && T.manual.length ? T.manual : nf.duplicatas).map((d, i) => ({ venc: d.venc, valor: d.valor, descricao: d.descricao || `Duplicata ${d.numero || String(i + 1).padStart(3, '0')}`, obs: d.obs || '' }));
    else if (modo === 'condicao') linhas = C.planejarParcelas({ total: nf.totais.total, dias: (fin.condicoes.get(T.condicaoId) || { dias: [0] }).dias, base: T.base || entradaEm, util: !!T.util });
    need(modo === 'nenhum' || linhas.length, 'Não há títulos para lançar. Escolha “não lançar títulos” ou informe as parcelas.');
    const fo = fornecedorDoXml(nf), nomeForn = nf.fornecedor.nome.slice(0, 120);
    const contaForn = fo || { id: F.uid('for'), nome: nomeForn, doc: nf.fornecedor.doc, email: nf.fornecedor.email, telefone: nf.fornecedor.telefone.slice(0, 30), chavePix: '', obs: `Criado pela NF-e ${nf.numero}`, ativa: true };
    const notaId = F.uid('nf');
    const titulos = modo === 'nenhum' ? [] : C.criarLancamentos({ empresaId, descricao: `NF-e ${nf.numero}${nf.serie ? '/' + nf.serie : ''} — ${nomeForn}`.slice(0, 200), obs: `Chave: ${nf.chave || '—'}${b.obs ? '\n' + b.obs : ''}`.slice(0, 500), fornecedor: nomeForn, contatoId: contaForn.id,
      categoria: b.categoria || '', centro: b.centro || '', formaId: b.formaId || '', forma: nf.formaSugerida, contaId: b.contaId || '', valor: F.round2(linhas.reduce((a, l) => a + l.valor, 0)), manual: linhas }, 'pagar', lctx()).map(t => ({ ...t, notaId }));
    // 3) tudo validado: grava
    if (!fo) fin.fornecedores.add(contaForn);
    if (titulos.length) fin.pagar.add(titulos);
    const nota = { id: notaId, empresaId, chave: nf.chave, numero: nf.numero, serie: nf.serie, emissao: nf.emissao, entradaEm, natOp: nf.natOp, fornecedorId: contaForn.id, fornecedorNome: nomeForn, fornecedorDoc: nf.fornecedor.doc, totais: nf.totais, itens: nf.itens.map(i => ({ n: i.n, cProd: i.cProd, descricao: i.descricao, un: i.un, qtd: i.qtd, custoUnit: i.custoUnit, custo: i.custo })),
      titulos: titulos.map(t => t.id), status: 'lancada', obs: String(b.obs || '').slice(0, 500), avisos: nf.avisos, criado: hoje(), anexos: [] };
    const axId = 'ax_' + crypto.randomBytes(9).toString('hex'), dados = Buffer.from(String(b.xml), 'utf8');
    fs.writeFileSync(path.join(anexoDir(), axId), dados);
    nota.anexos.push({ id: axId, nome: `NFe-${nf.numero || nf.chave.slice(-9)}.xml`, ext: 'xml', tamanho: dados.length, em: new Date().toISOString() });
    fin.notas.add(nota);
    store.log('nfe', `NF-e ${nf.numero} de ${nomeForn} importada: ${titulos.length} título(s)`);
    return { nota, titulos: titulos.length, fornecedorCriado: !fo };
  });
  const notaView = n => ({ ...n, empresa: empresas.get(n.empresaId)?.nome || '', titulosInfo: n.titulos.map(id => fin.pagar.get(id)).filter(Boolean).map(t => ({ id: t.id, venc: t.venc, valor: t.valor, status: F.statusConta(t, hoje()), descricao: t.descricao, parcela: t.parcela, parcelaTitulo: t.parcelaTitulo })) });
  on('GET', '/notas', async (_, u) => F.pick(fin.notas.all(), scope(u)).sort((a, b) => b.entradaEm.localeCompare(a.entradaEm) || b.criado.localeCompare(a.criado)).map(notaView));
  on('GET', '/notas/([\\w-]+)', async ([id]) => { const n = fin.notas.get(id); if (!n) throw notFound('Nota'); return notaView(n); });
  on('POST', '/notas/([\\w-]+)/cancelar', async ([id]) => {
    const n = fin.notas.get(id); if (!n) throw notFound('Nota');
    const tit = n.titulos.map(t => fin.pagar.get(t)).filter(Boolean);
    need(n.status !== 'cancelada', 'A nota já está cancelada.'); need(!tit.some(t => t.status === 'paga'), 'Há título desta nota já pago. Desfaça o pagamento antes de cancelar a nota.');
    for (const t of tit) if (t.status === 'aberta') fin.pagar.put({ ...t, status: 'cancelada' });
    store.log('nfe', `NF-e ${n.numero} cancelada`); return notaView(fin.notas.put({ ...n, status: 'cancelada', canceladaEm: hoje() }));
  });



  // ---------- contrato do funil 15 -> cobranças (parcelas) em A receber / funil de cobranças ----------
  const gerando = new Set();
  on('POST', '/contratos/(\\d+)/gerar-cobrancas', async ([id], _, b) => {
    need(!gerando.has(id), 'As cobranças deste contrato já estão sendo geradas. Aguarde.'); gerando.add(id);
    try { return await gerarCobrancas(id, b); } finally { gerando.delete(id); }
  });
  async function gerarCobrancas(id, b) {
    const antes = fin.cobrancaContrato(id);
    need(!antes || (!fin.contratosDemo.all().some(x => String(x.id) === String(id)) && !cobrancaViva(id, await svc.dealsCached(0))), 'As cobranças deste contrato já foram geradas. Veja as parcelas em A receber.');
    const det = await contratoDaDeal(id), c = det.contrato, cl = det.cliente;
    if (det.demo) {   // contrato de demonstração: as parcelas nascem só no app (nada vai ao Bitrix)
      const total = Number(b.valor), parcelas = Math.floor(Number(b.parcelas) || 1); need(total > 0, 'Informe o valor total a cobrar.'); need(parcelas >= 1 && parcelas <= 60, 'Nº de parcelas entre 1 e 60.'); need(F.isDay(b.primeiroVenc), 'Informe o primeiro vencimento.');
      const l = C.criarLancamentos({ empresaId: c.empresaId, descricao: String(b.titulo || c.titulo).slice(0, 200), cliente: c.cliente, categoria: 'Contratos recorrentes', valor: total, parcelas, venc: b.primeiroVenc, forma: 'BOLETO' }, 'receber', lctx()).map(x => ({ ...x, contratoId: String(id), demo: true }));
      fin.receber.add(l); fin.markCobrancaContrato(id, { em: new Date().toISOString(), ids: l.map(x => x.id), parcelas, total: F.round2(total), primeiroVenc: b.primeiroVenc, forma: 'BOLETO', emitirAsaas: false });
      return { ids: l.map(x => x.id), schedule: [] };
    }
    need(c.companyId || c.contactId, 'O contrato não tem cliente (empresa ou contato) no Bitrix. Preencha na deal.');
    const total = Number(b.valor); need(total > 0, 'Informe o valor total a cobrar.');
    const parcelas = Math.floor(Number(b.parcelas) || 1); need(parcelas >= 1 && parcelas <= 60, 'Nº de parcelas entre 1 e 60.');
    need(F.isDay(b.primeiroVenc), 'Informe o primeiro vencimento.'); need(total < 1e9 && total / parcelas >= 0.01, 'O valor de cada parcela fica zerado: diminua o nº de parcelas.');
    const forma = ['UNDEFINED', 'BOLETO', 'PIX', 'CREDIT_CARD'].includes(b.forma) ? b.forma : 'UNDEFINED';
    // a empresa do contrato define a conta do Asaas que recebe: a parcela nasce ligada a ela, ou não nasce
    need(!det.faltaEmpresa, 'Este contrato está sem a empresa do financeiro. Clique em “Editar contrato” e escolha a empresa: é ela que define a conta Asaas que recebe.');
    const daEmpresa = { ...(c.mycompanyId ? { MYCOMPANY_ID: c.mycompanyId } : {}), ...(c.empresaId ? await camposDaEmpresa(c.empresaId) : {}) };
    if (b.emitirAsaas) { need(b.primeiroVenc >= hoje(), 'O primeiro vencimento está no passado: o Asaas não emite cobrança já vencida.'); need(det.asaasPronto, 'O Asaas não está configurado. Desmarque “emitir no Asaas” ou configure em Configurações → Integrações.'); need(R.validDoc(cl.doc), 'O cliente não tem CPF/CNPJ válido: o Asaas exige o documento. Preencha no cadastro do cliente no Bitrix.'); }
    const extra = { ...(c.responsavel ? { ASSIGNED_BY_ID: c.responsavel } : {}), ...daEmpresa };
    const r = await svc.gerar({ titulo: String(b.titulo || c.titulo).slice(0, 200), total, parcelas, primeiroVenc: b.primeiroVenc, tipo: parcelas > 1 ? 'PARCELADO' : 'UNICA', forma, companyId: c.companyId || undefined, contactId: c.contactId || undefined, doc: R.validDoc(cl.doc) ? cl.doc : undefined, origem: c.id, extra });
    fin.markCobrancaContrato(id, { em: new Date().toISOString(), ids: r.ids, parcelas, total: F.round2(total), primeiroVenc: b.primeiroVenc, forma, emitirAsaas: !!b.emitirAsaas });
    try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: c.id, ENTITY_TYPE: 'deal', COMMENT: `Cobranças geradas pelo Financeiro: ${parcelas}x, total R$ ${F.round2(total).toFixed(2)}, 1º vencimento ${b.primeiroVenc.split('-').reverse().join('/')}. Cards: ${r.ids.join(', ')}.` } }); } catch { /* opcional */ }
    store.log('contrato', `Cobranças geradas para o contrato ${c.id}: ${parcelas}x de ${F.round2(total / parcelas)}`, { deal: c.id });
    const falhas = [];
    if (b.emitirAsaas && store.config && store.config.autoCreate === false) {   // emissão automática desligada: emite só estas, que foram pedidas agora
      for (const x of r.ids) try { const d = await svc.byId(x); if (d) await asaas.as(d.empresa || '', () => svc.createCharge(d)); else falhas.push(`card ${x}: ainda não apareceu no Bitrix`); } catch (e) { falhas.push(`card ${x}: ${e.message}`); }
      if (falhas.length) store.log('erro', `Contrato ${c.id}: ${falhas.length} parcela(s) sem emissão no Asaas: ${falhas[0]}`, { deal: c.id });
    } else if (b.emitirAsaas) svc.sync({ trigger: 'manual' }).catch(() => {});   // emite as cobranças no Asaas logo em seguida
    return { ids: r.ids, schedule: r.schedule, falhas };
  }
  // quem desmarcou “emitir no Asaas” não quer a emissão automática destes cards (dá para emitir depois, um a um)
  svc.naoEmitir = dealId => fin.semEmissao(dealId);

  // ---------- cliente (aba dentro de deal/empresa/contato) e atividades ----------
  on('GET', '/cliente', async (_, u) => {
    const q = u.searchParams, { deals, escopo } = await svc.estado({ deal: q.get('deal'), company: q.get('company'), contact: q.get('contact') });
    const parcelas = F.recebiveisDeDeals(deals, d => d.empresa).map(r => ({ ...r, status: F.statusReceber(r, hoje()) })).sort((a, b) => (a.venc || '').localeCompare(b.venc || ''));
    const ab = parcelas.filter(p => p.status !== 'pago' && p.status !== 'cancelado'), soma = l => F.round2(l.reduce((a, p) => a + p.valor, 0));
    return { escopo, parcelas, aberto: soma(ab), atrasado: soma(parcelas.filter(p => p.status === 'atrasado')), pago: soma(parcelas.filter(p => p.status === 'pago')), host: new URL(bitrix.base).host };
  });
  on('GET', '/logs', async () => store.logs.slice(0, 200));


  // ---------- busca no Bitrix (clientes e usuários) ----------
  on('GET', '/clientes', async (_, u) => { const t = String(u.searchParams.get('q') || '').trim(); if (t.length < 2 || !bitrix.enabled) return []; return svc.findCustomers(t.slice(0, 80)); });
  on('GET', '/usuarios', async (_, u) => {
    const t = String(u.searchParams.get('q') || '').trim(); if (t.length < 2 || !bitrix.enabled) return [];
    const r = await bitrix.call('user.get', { filter: { ACTIVE: true, NAME_SEARCH: t.slice(0, 60) } });
    return (r.result || []).slice(0, 15).map(x => ({ id: String(x.ID), nome: [x.NAME, x.LAST_NAME].filter(Boolean).join(' ') || x.EMAIL || `Usuário ${x.ID}` }));
  });

  // ---------- editar o contrato aqui = editar a deal no funil do Bitrix ----------
  on('PUT', '/contratos/(\\d+)', async ([id], _, b) => {
    const dd = fin.contratosDemo.all().find(x => String(x.id) === String(id));
    if (dd) {   // contrato de demonstração: edita só aqui
      const n = { ...dd };
      if (b.titulo !== undefined) { need(String(b.titulo).trim().length >= 2, 'O título do contrato precisa ter de 2 a 255 caracteres.'); n.titulo = String(b.titulo).trim().slice(0, 255); }
      if (b.valor !== undefined && b.valor !== '') { need(Number(b.valor) >= 0, 'Valor do contrato inválido.'); n.valor = F.round2(Number(b.valor)); }
      if (b.inicio !== undefined) { need(b.inicio === '' || F.isDay(b.inicio), 'Data de início inválida.'); n.inicio = b.inicio; }
      if (b.venc !== undefined) { need(b.venc === '' || F.isDay(b.venc), 'Data de vencimento inválida.'); n.venc = b.venc; }
      if (b.obs !== undefined) n.obs = String(b.obs).slice(0, 2000);
      fin.contratosDemo.put(n); return contratoDaDeal(id);
    }
    const atual = (await contratos({ todos: true })).find(x => x.id === +id); if (!atual) throw notFound('Contrato');
    const f = {}, mudou = [], cv = await camposVigencia();
    const ini = b.inicio !== undefined ? b.inicio : atual.inicio, fim = b.venc !== undefined ? b.venc : atual.venc; need(!ini || !fim || !(b.inicio !== undefined && ini !== atual.inicio || b.venc !== undefined && fim !== atual.venc) || fim >= ini, 'O vencimento é anterior ao início do contrato.');
    const dig = (v, nome) => { const x = String(v ?? ''); if (x !== '' && !/^\d+$/.test(x)) throw F.bad(`${nome} inválido.`); return x; };
    if (b.titulo !== undefined) { const t = String(b.titulo).trim(); need(t.length >= 2 && t.length <= 255, 'O título do contrato precisa ter de 2 a 255 caracteres.'); if (t !== atual.titulo) { f.TITLE = t; mudou.push('título'); } }
    if (b.valor !== undefined && b.valor !== '') { const v = Number(b.valor); need(v >= 0 && v < 1e10, 'Valor do contrato inválido.'); if (F.round2(v) !== atual.valor) { f.OPPORTUNITY = F.round2(v); f.IS_MANUAL_OPPORTUNITY = 'Y'; mudou.push('valor'); } }
    if (b.inicio !== undefined) { need(b.inicio === '' || F.isDay(b.inicio), 'Data de início inválida.'); if (b.inicio !== atual.inicio) { f[cv.inicio || 'BEGINDATE'] = b.inicio; mudou.push('início'); } }
    if (b.venc !== undefined) { need(b.venc === '' || F.isDay(b.venc), 'Data de vencimento inválida.'); if (b.venc !== atual.venc) { f[cv.venc] = b.venc; mudou.push('vencimento'); } }
    if (b.obs !== undefined && String(b.obs) !== String(atual.obs || '')) { f.COMMENTS = String(b.obs).slice(0, 2000); mudou.push('observações'); }
    if (b.companyId !== undefined || b.contactId !== undefined) {
      const co = dig(b.companyId ?? atual.companyId, 'Empresa cliente'), ct = dig(b.contactId ?? atual.contactId, 'Contato');
      if (co !== (atual.companyId || '') || ct !== (atual.contactId || '')) { f.COMPANY_ID = co || 0; f.CONTACT_ID = ct || 0; mudou.push('cliente'); }
    }
    if (b.responsavel !== undefined && b.responsavel !== '') { const r = dig(b.responsavel, 'Responsável'); if (r !== String(atual.responsavel)) { f.ASSIGNED_BY_ID = r; mudou.push('responsável'); } }
    if (b.empresaId !== undefined && b.empresaId !== atual.empresaId) {
      const emp = b.empresaId ? empresas.get(String(b.empresaId)) : null; need(!b.empresaId || emp, 'Empresa não encontrada.');
      if (emp) Object.assign(f, await camposDaEmpresa(emp.id)); else { f[empresas.FIELD] = ''; if (atual.mycompanyId) f.MYCOMPANY_ID = 0; }   // sem tirar a “Minha empresa”, ela traria a empresa de volta
      mudou.push('empresa');
    }
    need(Object.keys(f).length, 'Nada foi alterado.');
    await bitrix.call('crm.deal.update', { id, fields: f, params: { REGISTER_SONET_EVENT: 'N' } });
    try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: id, ENTITY_TYPE: 'deal', COMMENT: `Contrato alterado pelo Financeiro: ${mudou.join(', ')}.` } }); } catch { /* opcional */ }
    cc.at = 0; ufCache.at = 0; svc.invalidate && svc.invalidate();
    store.log('contrato', `Contrato ${id} alterado no Bitrix: ${mudou.join(', ')}`, { deal: +id });
    return contratoDaDeal(id);
  });


  // ---------- painel (BI): tudo em uma chamada, com filtros cruzados ----------
  on('GET', '/dashboard', async (_, u) => {
    const q = u.searchParams, { rec, pag, func, e } = await ctx(u), h = hoje();
    const j = D.janela(q.get('periodo') || '6m', h, { de: q.get('de'), ate: q.get('ate') });
    const f = { tipo: ['receita', 'despesa'].includes(q.get('tipo')) ? q.get('tipo') : '', cat: String(q.get('cat') || '').slice(0, 80), conta: String(q.get('conta') || ''), contra: String(q.get('contra') || '').slice(0, 120), mes: F.isCompetencia(q.get('mes')) ? q.get('mes') : '' };
    const out = D.agregar({ rec: F.pick(rec, e), pag: F.pick(pag, e), f, janela: j, hoje: h });
    const dc = dadosContas(), contasAll = contasDe(e).map(c => ({ id: c.id, nome: c.nome, empresa: empresas.get(c.empresaId)?.nome || '', tipo: c.tipo, saldo: C.saldoConta(c, dc, h) }));
    out.contas = contasAll; out.kpis.saldoContas = F.round2((f.conta ? contasAll.filter(c => c.id === f.conta) : contasAll).reduce((a, c) => a + c.saldo, 0));
    let ct = [], erroCt = ''; if (bitrix.enabled || fin.contratosDemo.all().length) { try { ct = await contratos({ empresaId: e }); } catch (er) { erroCt = er.message; } }
    const por = { vigente: 0, vencendo: 0, vencido: 0, sem_data: 0 }; for (const c of ct) por[c.status] = (por[c.status] || 0) + 1;
    out.contratos = { erro: erroCt, total: ct.length, porStatus: por, valor: F.round2(ct.reduce((a, c) => a + c.valor, 0)), proximos: ct.filter(c => c.diasParaVencer !== null).slice(0, 6).map(c => ({ id: c.id, titulo: c.titulo, cliente: c.cliente, venc: c.venc, dias: c.diasParaVencer, valor: c.valor, status: c.status })) };
    const pend = fin.extratos.all().filter(x => x.status === 'pendente' && (!e || fin.contas.get(x.contaId)?.empresaId === e));
    out.conciliacao = { pendentes: pend.length, porConta: contasAll.map(c => ({ id: c.id, nome: c.nome, n: pend.filter(x => x.contaId === c.id).length })).filter(c => c.n) };
    const notas = F.pick(fin.notas.all(), e).filter(n => n.status === 'lancada').sort((a, b) => b.entradaEm.localeCompare(a.entradaEm));
    out.notas = { total: notas.length, valorMes: F.round2(notas.filter(n => n.entradaEm.startsWith(h.slice(0, 7))).reduce((a, n) => a + n.totais.total, 0)), recentes: notas.slice(0, 5).map(n => ({ id: n.id, numero: n.numero, fornecedor: n.fornecedorNome, entradaEm: n.entradaEm, total: n.totais.total })) };
    const ativos = F.pick(func, e).filter(x => x.ativo); out.folha = { funcionarios: ativos.length, custo: F.round2(ativos.reduce((a, x) => a + F.custoTotal(x), 0)) };
    out.alertas = F.resumo({ receber: F.pick(rec, e), pagar: F.pick(pag, e), funcionarios: [], contratos: ct, hoje: h, saldoHoje: saldoHoje(e), previstos: previstos(e, 5) }).alertas;
    if (erroCt) out.alertas.unshift({ sev: 'media', msg: `Os contratos não puderam ser lidos agora: ${erroCt}` });
    out.janela = j; out.filtros = f; out.hoje = h; out.demo = demoAtivo();
    out.opcoes.contas = contasAll.map(c => ({ id: c.id, nome: c.nome }));
    return out;
  });


  // ---------- dados de demonstração (para apresentar o app; removíveis; nada vai ao Bitrix/Asaas) ----------
  const TABELAS_DEMO = ['empresas', 'contas', 'centros', 'fornecedores', 'funcionarios', 'pagar', 'receber', 'recorrencias', 'transferencias', 'notas', 'extratos'];
  on('POST', '/demo/carregar', async () => {
    need(!demoAtivo(), 'Já existem dados de demonstração. Remova-os antes de carregar de novo.');
    const g = gerarDemo({ hoje: hoje(), formas: fin.formas.all(), condicoes: fin.condicoes.all() });
    for (const k of TABELAS_DEMO) fin[k].add(g[k]);
    fin.contratosDemo.add(g.contratos);
    for (const c of g.contratos.filter(x => x.cobrancaGerada)) fin.markCobrancaContrato(String(c.id), { em: new Date().toISOString(), ids: [], parcelas: c.parcelasGeradas || 12, total: c.valor, primeiroVenc: c.inicio, forma: 'BOLETO', emitirAsaas: false, demo: true });
    store.log('demo', `Dados de demonstração carregados (${g.empresas.map(e => e.nome).join(', ')})`);
    return { ok: true, empresas: g.empresas.map(e => e.nome), quantidades: Object.fromEntries([...TABELAS_DEMO, 'contratos'].map(k => [k, g[k].length])) };
  });
  on('POST', '/demo/remover', async () => {
    const emps = new Set(fin.empresas.all().filter(e => e.demo).map(e => e.id)); need(emps.size, 'Não há dados de demonstração para remover.');
    const contasDemo = new Set(fin.contas.all().filter(c => c.demo || emps.has(c.empresaId)).map(c => c.id));
    const eh = x => x.demo || emps.has(x.empresaId);
    for (const t of [fin.pagar, fin.receber, fin.notas]) for (const l of t.all().filter(eh)) for (const a of l.anexos || []) { try { fs.unlinkSync(path.join(anexoDir(), a.id)); } catch { /* sem arquivo */ } }
    const ctr = fin.contratosDemo.all().map(c => String(c.id));
    let n = 0;
    for (const k of ['pagar', 'receber', 'notas', 'funcionarios', 'recorrencias', 'centros', 'fornecedores']) n += fin[k].removeWhere(eh);
    n += fin.extratos.removeWhere(x => x.demo || contasDemo.has(x.contaId));
    n += fin.transferencias.removeWhere(x => x.demo || contasDemo.has(x.de) || contasDemo.has(x.para));
    n += fin.contas.removeWhere(c => contasDemo.has(c.id)); n += fin.contratosDemo.removeWhere(() => true);
    fin.limparContratosCob(ctr); fin.empresas.removeWhere(e => emps.has(e.id));
    for (const k of Object.keys(fin.folhas)) if ([...emps].some(id => k.startsWith(id + '|'))) delete fin.folhas[k];
    fin.save(); cc.at = 0;
    store.log('demo', `Dados de demonstração removidos (${n} registros)`); return { ok: true, removidos: n };
  });


  // ---------- painel de contratos (filtros cruzados) ----------
  on('GET', '/dashboard/contratos', async (_, u) => {
    const q = u.searchParams, e = scope(u);
    const f = { status: ['vigente', 'vencendo', 'vencido', 'sem_data'].includes(q.get('status')) ? q.get('status') : '', mes: /^(vencidos|sem|\d{4}-\d{2})$/.test(q.get('mes') || '') ? q.get('mes') : '', cliente: String(q.get('cliente') || '').slice(0, 120), resp: String(q.get('resp') || '').slice(0, 120), cobranca: ['sim', 'nao'].includes(q.get('cobranca')) ? q.get('cobranca') : '' };
    let ct = [], erro = ''; if (bitrix.enabled || fin.contratosDemo.all().length) try { ct = await contratos({ empresaId: e }); } catch (er) { erro = er.message; }
    return { ...D.agregarContratos({ contratos: ct, f, hoje: hoje() }), filtros: f, hoje: hoje(), demo: demoAtivo(), erro };
  });

  return {
    avisarContratos, avisaContrato, contratos, receber, atrasosPorEmpresa, folhaAuto, gerarFolhaEmpresa, gerarRecorrenciasAgora,
    async handle(method, pathname, u, readBody) {
      for (const [m, re, h] of routes) {
        const g = m === method && pathname.match(re);
        if (g) return { json: await h(g.slice(1), u, ['POST', 'PUT'].includes(method) ? await readBody() : {}) };
      }
      return null;
    },
  };
}
module.exports = { createFinApi, CAT_DEAL };
