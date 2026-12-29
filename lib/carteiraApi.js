'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./carteira');
const B = require('./bk');
const N = require('./iaNegocios');
const R = require('./rules');
const { norm } = require('./feriados');
const { etapaEncerrada } = require('./fin');
const dinheiro = v => { const n = parseFloat(String(v == null ? '' : v).split('|')[0]); return Number.isFinite(n) && n > 0 ? n : null; };   // "900" ou "900|BRL"
const mesmoContrato = (a, b) => (a.inicio || '') === (b.inicio || '') && (a.fim || '') === (b.fim || '') && Number(a.valor || 0) === Number(b.valor || 0);

// API da Carteira de clientes (/api/car/*): lê empresas e funis do Bitrix24 e guarda o que a equipe marca à mão.
function createCarteiraApi({ bitrix, bx, funil, store, dir, areasDe = () => ['contratos'], autentique, cnpjApi, excluir = () => false, ia, visitasDe = () => new Map(), atrasosDe = async () => new Map(), avisaContrato = () => false }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'carteira.json');
  let d = { clientes: [], campanhas: [], avisos: {}, sincEm: '', cnpjFalhas: {} };
  try { d = { ...d, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* primeiro uso */ }
  const save = () => { const t = file + '.tmp'; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, file); };
  const hoje = () => R.todayBR();
  const need = (c, m, s = 400) => { if (!c) throw Object.assign(new Error(m), { status: s }); };
  const achar = id => d.clientes.find(c => c.empresaId === String(id)) || (() => { throw Object.assign(new Error('Cliente não encontrado.'), { status: 404 }); })();

  // ---------- sincronização com o Bitrix24 ----------
  async function sincronizar() {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    const h = hoje(), emp = await bx.listar(true), cn = await funil.camposNegocio();
    const f = nome => cn[nome] || (Object.entries(cn).find(([r]) => norm(r) === norm(nome)) || [])[1] || { cod: '', itens: {} }, fTipo = f('tipo de contrato'), fIni = f('data de inicio da vigencia'), fFim = f('data de termino da vigencia'), fVal = f('valor mensal (r$)');
    const extra = [fTipo.cod, fIni.cod, fFim.cod, fVal.cod].filter(Boolean);
    const [ctr, docs, regs, cursos] = await Promise.all([funil.negocios(15, extra), funil.negocios(4), funil.negocios(14), funil.negocios(2).catch(() => [])]);   // funil Cursos foi removido do portal
    const [eCtr, eDoc, eReg, eCur] = await Promise.all([15, 4, 14, 2].map(c => funil.estagios(c).catch(() => [])));
    const nome = (est, id) => (est.find(e => e.id === id) || {}).nome || '';
    const ehN = (n, t) => norm(n).includes(norm(t));
    const por = (lista, id) => lista.filter(x => String(x.COMPANY_ID) === String(id));
    let novos = 0;
    const mexido = c => c.tipo || c.ativoManual != null || c.obs || c.optOut || (c.esporadicos || []).length || c.contratoManual;
    d.clientes = d.clientes.filter(c => !excluir(c.empresaId) || mexido(c));   // unidades do processo BK têm tela própria: não entram na carteira
    for (const e of emp) {
      if (excluir(e.id) && !(d.clientes.find(x => x.empresaId === e.id))) continue;
      if (/nutri\s*mix/i.test(e.nome) && /assessoria e consultoria/i.test(e.nome)) continue;   // a própria empresa
      let c = d.clientes.find(x => x.empresaId === e.id);
      if (!c) { c = { empresaId: e.id, tipo: '', esporadicos: [], contrato: { inicio: '', fim: '', valor: null, dealId: '' }, manual: {}, ativoManual: null, optOut: false, obs: '', auto: {} }; d.clientes.push(c); novos++; }
      Object.assign(c, { nome: e.nome, razao: e.razao, email: e.email, cidade: e.cidade, uf: e.uf, responsavel: e.responsavel, situacao: e.situacao, categoria: e.categoria, cnpj: e.cnpj });
      const dataDe = (x, f) => (f.cod ? String(x[f.cod] || '').slice(0, 10) : ''), doCli = por(ctr, e.id), encerrado = x => { const s = eCtr.find(z => z.id === x.STAGE_ID) || {}; return etapaEncerrada(s.nome, s.semantica); };
      // vale o contrato de vigência mais longa; um negócio novo ainda sem datas (renovação em conversa) não esconde o que está em vigor
      const ctrs = doCli.filter(x => !encerrado(x)).sort((a, b) => dataDe(b, fFim).localeCompare(dataDe(a, fFim)) || Number(b.ID) - Number(a.ID));
      const k = ctrs[0], tipoNome = k && fTipo.itens[String(k[fTipo.cod])];
      const r = C.deriva({ empresa: e, hoje: h, tipoNome,
        contrato: k ? { id: k.ID, inicio: dataDe(k, fIni), fim: dataDe(k, fFim), valor: dinheiro(k[fVal.cod]) } : null,
        docs: por(docs, e.id).map(x => ({ entregue: ehN(nome(eDoc, x.STAGE_ID), 'entregue'), cancelado: ehN(nome(eDoc, x.STAGE_ID), 'cancelad') })),
        regs: por(regs, e.id).map(x => ({ emitida: ehN(nome(eReg, x.STAGE_ID), 'licenca emitida') })),
        cursos: por(cursos, e.id).map(x => ({ ganho: ehN(nome(eCur, x.STAGE_ID), 'ganho') })) });
      c.ativoAuto = r.ativoAuto; c.auto = r.auto; if (e.validadeAlvara) c.alvaraValidade = c.alvaraValidade || e.validadeAlvara;
      if (r.tipoBitrix && !c.tipo) c.tipo = r.tipoBitrix;
      const cb = r.contratoBitrix, at = c.contrato || {};
      // O que foi digitado aqui vale até o Bitrix24 trazer o mesmo dado ou, depois da digitação, uma renovação (outro negócio ou outra data, terminando depois).
      if (c.contratoManual && cb) {
        const renovou = cb.fim > (at.fim || '') && (c.contratoBx ? !mesmoContrato(c.contratoBx, cb) : !!at.dealId && at.dealId !== cb.dealId);
        if (mesmoContrato(at, cb) || renovou) c.contratoManual = false; else c.contratoBx ||= cb;
      }
      if (!c.contratoManual) c.contratoBx = cb;
      if (cb && !c.contratoManual) c.contrato = { ...at, ...cb };
      else if (!cb && !c.contratoManual && at.dealId) c.contrato = { ...at, inicio: '', fim: '', valor: null, dealId: '' };   // cancelado, encerrado ou apagado no Bitrix24: para de avisar
    }
    d.sincEm = new Date().toISOString(); save(); store.log('carteira', `Carteira sincronizada: ${emp.length} empresa(s), ${novos} nova(s)`);
    return { empresas: emp.length, novos, comEmail: d.clientes.filter(c => c.email).length };
  }

  // ---------- consultas ----------
  // Valores, datas e proposta do contrato só para quem tem a área "contratos"; os demais veem apenas o estado (em dia, vencendo).
  const vendoContratos = u => !u || areasDe(u).includes('contratos');
  const mascara = (c, u) => vendoContratos(u) ? c : { ...c, contrato: { inicio: '', fim: '', valor: null, dealId: '' }, contratoRestrito: true };
  const vis = (o, u) => vendoContratos(u) ? o : { ...o, contrato: { inicio: '', fim: '', valor: null, dealId: '' }, assinaturas: [], contratoRestrito: true, contratoSituacao: { estado: o.contratoSituacao.estado, dias: o.contratoSituacao.dias } };
  const out = c => { const s = C.contratoSituacao(c, hoje()); return { ...c, ativo: C.ativo(c), tipoNome: c.tipo ? C.TIPOS[c.tipo] : '', contratoSituacao: s,
    itens: Object.fromEntries(Object.keys(C.ITENS).map(k => [k, { valor: C.item(c, k), origem: C.origemItem(c, k) }])) }; };
  const ordem = (a, b) => (b.ativo === true) - (a.ativo === true) || (a.nome || '').localeCompare(b.nome || '');
  const routes = [], on = (m, re, h) => routes.push([m, new RegExp(`^/api/car${re}$`), h]);
  on('GET', '/bootstrap', async () => {
    const l = d.clientes.map(out);
    return { hoje: hoje(), iaPronta: !!(ia && ia.pronto()), host: bx.host(), bitrixOn: bitrix.enabled, sincEm: d.sincEm, tipos: C.TIPOS, esporadicos: C.ESPORADICOS, total: l.length, ativos: l.filter(c => c.ativo === true).length, inativos: l.filter(c => c.ativo === false).length, prospectos: l.filter(c => c.ativo === null).length,
      semTipo: l.filter(c => c.ativo === true && !c.tipo).length, vencendo: l.filter(c => c.ativo === true && ['vencendo', 'vencido'].includes(c.contratoSituacao.estado)).length };
  });
  on('GET', '/clientes', async (_, u, __, user) => {
    const q = u.searchParams, aba = q.get('aba') || 'ativos', t = (q.get('q') || '').toLowerCase(), tipo = q.get('tipo') || '', venc = q.get('venc') === '1', pp = 40, pg = Math.max(1, Number(q.get('page')) || 1);
    let l = d.clientes.map(out).filter(c => (aba === 'todos' || (aba === 'ativos' ? c.ativo === true : aba === 'inativos' ? c.ativo === false : c.ativo === null)) && (!t || `${c.nome} ${c.razao || ''} ${c.cnpj || ''}`.toLowerCase().includes(t)) && (!tipo || (tipo === 'sem' ? !c.tipo : c.tipo === tipo)) && (!venc || ['vencendo', 'vencido'].includes(c.contratoSituacao.estado)));
    l.sort(ordem); const paginas = Math.max(1, Math.ceil(l.length / pp)), p = Math.min(pg, paginas);
    return { total: l.length, pagina: p, paginas, itens: l.slice((p - 1) * pp, p * pp).map(c => vis(c, user)) };
  });
  on('GET', '/clientes/([\\d]+)', async ([id], _, __, user) => vis(out(achar(id)), user));
  on('PUT', '/clientes/([\\d]+)', async ([id], _, b, user) => { const c = achar(id), v = C.validaEdicao(b); need(!v.contrato || vendoContratos(user), 'Você não tem acesso aos contratos.', 403); if (v.contrato) {   // só vira "digitado aqui" se datas ou valor mudaram: salvar a observação não pode desligar a leitura do Bitrix24
      if (!v.contrato.dealId && b.contrato.dealId === undefined) v.contrato.dealId = (c.contrato && c.contrato.dealId) || '';
      if (!mesmoContrato(v.contrato, c.contrato || {})) c.contratoManual = true;
    }
    Object.assign(c, v); save(); return vis(out(c), user); });
  // Define o tipo de serviço (e/ou a situação) de vários clientes de uma vez.
  on('POST', '/clientes/lote', async (_, __, b) => {
    const ids = [].concat(b.ids || []).map(String).slice(0, 500); need(ids.length, 'Selecione ao menos um cliente.');
    const v = C.validaEdicao({ ...(b.tipo !== undefined ? { tipo: b.tipo } : {}), ...(b.ativoManual !== undefined ? { ativoManual: b.ativoManual } : {}) }); need(Object.keys(v).length, 'Nada a aplicar.');
    let n = 0; for (const id of ids) { const c = d.clientes.find(x => x.empresaId === id); if (c) { Object.assign(c, v); n++; } } save(); return { atualizados: n };
  });
  // ---------- assinatura digital (Autentique) ----------
  on('POST', '/clientes/([\\d]+)/assinaturas', async ([id], _, b, user) => {
    need(autentique && autentique.pronto(), 'A Autentique ainda não foi configurada em Configurações → Integrações.', 409); need(vendoContratos(user), 'Você não tem acesso aos contratos.', 403);
    const c = achar(id), pdf = Buffer.from(String(b.pdf || ''), 'base64'); const sg = [].concat(b.signatarios || []);
    const r = await autentique.enviar({ nome: b.nome || `Contrato — ${c.nome}`, pdf, signatarios: sg, sandbox: !!(b.sandbox) });
    r.links = (r.links || []).filter(l => /^https:\/\//i.test(String(l.link))).slice(0, 30);   // só links https chegam à tela
    const x = { id: B.uid('as'), docId: r.id, nome: String(b.nome || `Contrato — ${c.nome}`).slice(0, 120), enviadoEm: new Date().toISOString(), por: (user && user.nome) || '', estado: 'pendente', assinados: 0, total: r.total || sg.length, links: r.links, teste: !!b.sandbox, dealId: (c.contrato && c.contrato.dealId) || '' };
    (c.assinaturas ||= []).push(x); save(); store.log('carteira', `Contrato de ${c.nome} enviado para assinatura (${x.total} signatário(s))`);
    if (bitrix.enabled && x.dealId && !x.teste) try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: x.dealId, ENTITY_TYPE: 'deal', COMMENT: `Contrato enviado para assinatura pela Autentique (${x.total} signatário(s)).` } }); } catch { /* opcional */ }
    return x;
  });
  // Atualiza o andamento; ao ficar totalmente assinado, comenta no negócio e leva o contrato à etapa "Contrato assinado".
  let atualizando = null;   // a rotina e o botão ao mesmo tempo: um só trabalho, sem comentário repetido no negócio
  const atualizarAssinaturas = () => (atualizando ||= atualizarAgora().finally(() => { atualizando = null; }));
  async function atualizarAgora() {
    if (!autentique || !autentique.pronto()) return { atualizadas: 0 }; let n = 0, mexeu = false;
    for (const c of d.clientes) for (const a of c.assinaturas || []) {
      if (a.estado === 'pendente') {
        try {
          const s = await autentique.consultar(a.docId);
          if (s.estado !== a.estado || s.assinados !== a.assinados) { Object.assign(a, s, { atualizadoEm: new Date().toISOString() }); n++; mexeu = true; if (s.estado !== 'pendente' && !a.teste) a.levarAoBitrix = true; }
          if (a.erro) { delete a.erro; mexeu = true; }
        } catch (e) { if (a.erro !== e.message) { a.erro = e.message; mexeu = true; store.log('erro', `Autentique ${a.docId}: ${e.message}`); } }   // o mesmo erro não enche o registro a cada hora
      }
      if (a.levarAoBitrix && bitrix.enabled) {   // fica marcado até dar certo: com o Bitrix24 fora do ar, a próxima rodada tenta de novo
        const deal = a.dealId || (c.contrato && c.contrato.dealId);
        try { if (deal) await registrarNoBitrix(deal, a.estado); delete a.levarAoBitrix; } catch (e) { store.log('erro', `Assinatura de ${c.nome} não registrada no Bitrix24: ${e.message}`); }
        mexeu = true;
      }
    }
    if (mexeu) save(); if (n) store.log('carteira', `${n} assinatura(s) atualizada(s)`); return { atualizadas: n };
  }
  async function registrarNoBitrix(deal, estado) {
    if (estado === 'assinado') {   // só avança: contrato que já passou de "Contrato assinado" (ou já encerrou) não volta
      const etapas = await funil.estagios(15), alvo = await funil.achaEtapa(15, 'Contrato assinado'), g = await bitrix.call('crm.deal.get', { id: deal }), at = ((g && g.result) || {}).STAGE_ID, pos = id => etapas.findIndex(e => e.id === id);
      if (alvo && at !== alvo.id && (pos(at) < 0 || pos(alvo.id) < 0 || pos(at) < pos(alvo.id))) await funil.mover(deal, alvo.id);
    }
    try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: deal, ENTITY_TYPE: 'deal', COMMENT: estado === 'assinado' ? 'Contrato assinado por todos pela Autentique.' : 'Contrato recusado por um signatário na Autentique.' } }); } catch { /* o comentário é opcional */ }
  }
  // Qualidade do cadastro das empresas do Bitrix24: o que falta e o que está duplicado (a correção é feita no Bitrix24 ou em "Completar pelo CNPJ").
  on('GET', '/qualidade', async () => {
    need(bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.', 409);
    const emp = await bx.listar(true), nn = s => norm(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(), valido = x => !!cnpjApi && cnpjApi.cnpjValido(x);
    const itens = emp.map(e => ({ id: e.id, nome: e.nome, cnpj: e.cnpj || '', cidade: e.cidade || '', uf: e.uf || '', problemas: [!e.cnpj && 'sem CNPJ', e.cnpj && !valido(e.cnpj) && 'CNPJ inválido', !e.cidade && 'sem cidade', !e.uf && 'sem estado', !e.razao && 'sem razão social', !e.responsavel && 'sem responsável', !e.email && 'sem e-mail'].filter(Boolean) }));
    const grupo = (chave, motivo) => { const m = new Map(); for (const e of emp) { const k = chave(e); if (k) (m.get(k) || m.set(k, []).get(k)).push({ id: e.id, nome: e.nome, cnpj: e.cnpj || '' }); } return [...m.values()].filter(g => g.length > 1).map(g => ({ motivo, empresas: g })); };
    const duplicados = [...grupo(e => (e.cnpj && e.cnpj.length === 14 ? e.cnpj : ''), 'mesmo CNPJ'), ...grupo(e => nn(e.nome), 'mesmo nome')];
    const cont = k => itens.filter(i => i.problemas.includes(k)).length;
    return { host: bx.host(), total: emp.length, resumo: { semCnpj: cont('sem CNPJ'), cnpjInvalido: cont('CNPJ inválido'), semCidade: cont('sem cidade'), semUf: cont('sem estado'), semRazao: cont('sem razão social'), semResponsavel: cont('sem responsável'), semEmail: cont('sem e-mail'), duplicados: duplicados.length }, duplicados: duplicados.slice(0, 100), itens: itens.filter(i => i.problemas.length).slice(0, 600) };
  });
  on('POST', '/assinaturas/atualizar', async () => atualizarAssinaturas());
  // Completa razão social, cidade e estado das empresas que têm CNPJ e esses campos vazios (só campos vazios; nada é sobrescrito).
  on('POST', '/completar-cnpj', async (_, __, b) => {
    need(bitrix.enabled && cnpjApi, 'Conecte o webhook do Bitrix24 primeiro.', 409); const simular = b.simular !== false, lote = Math.min(40, Math.max(1, Number(b.lote) || 20));
    const emp = await bx.listar(true), pend = emp.filter(e => cnpjApi.cnpjValido(e.cnpj) && (!e.razao || !e.cidade || !e.uf) && !(d.cnpjFalhas || {})[e.cnpj]);
    if (simular) return { simulacao: true, pendentes: pend.length, itens: pend.slice(0, 200).map(e => ({ nome: e.nome, cnpj: e.cnpj, falta: [!e.razao && 'razão social', !e.cidade && 'cidade', !e.uf && 'estado'].filter(Boolean).join(', ') })) };
    let completas = 0; const erros = []; d.cnpjFalhas ||= {};
    for (const e of pend.slice(0, lote)) {
      try { const r = await cnpjApi.consultar(e.cnpj); if (await bx.completar(e.id, r)) completas++; else d.cnpjFalhas[e.cnpj] = 'nada a completar'; }
      catch (er) { if (er.status === 429) { erros.push('Limite de consultas da Receita atingido; tente de novo daqui a alguns minutos.'); break; } d.cnpjFalhas[e.cnpj] = er.message.slice(0, 80); erros.push(`${e.nome}: ${er.message}`); }
      await new Promise(r => setTimeout(r, 350));
    }
    save(); store.log('carteira', `Cadastros completados pelo CNPJ: ${completas}`); return { completas, restantes: Math.max(0, pend.length - lote), erros: erros.slice(0, 10) };
  });
  on('POST', '/sincronizar', async () => sincronizar());
  // Resumo de serviços dos clientes ativos com contrato de consultoria: o que já foi e o que não foi executado.
  on('GET', '/resumo', async (_, u, __, user) => {
    const t = (u.searchParams.get('q') || '').toLowerCase(), so = u.searchParams.get('pendencia') === '1';
    let l = d.clientes.map(out).filter(c => c.ativo === true && C.CONSULTORIA.includes(c.tipo)).filter(c => !t || (c.nome || '').toLowerCase().includes(t));
    const comp = c => Object.keys(C.ITENS).every(k => c.itens[k].valor === 'sim'); const completos = l.filter(comp).length;
    if (so) l = l.filter(c => !comp(c)); l.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
    const cont = Object.fromEntries(Object.keys(C.ITENS).map(k => [k, l.filter(c => c.itens[k].valor === 'sim').length]));
    return { total: l.length, completos, porItem: cont, itens: l.map(c => ({ empresaId: c.empresaId, nome: c.nome, tipoNome: c.tipoNome, contratoSituacao: vis(c, user).contratoSituacao, itens: c.itens })) };
  });
  on('GET', '/vencimentos', async (_, u, __, user) => {
    need(vendoContratos(user), 'Você não tem acesso aos contratos.', 403);
    const lim = Math.min(365, Math.max(1, Number(u.searchParams.get('dias')) || 60));
    return d.clientes.map(out).filter(c => c.ativo === true && c.contratoSituacao.dias !== null && c.contratoSituacao.dias <= lim).sort((a, b) => a.contratoSituacao.dias - b.contratoSituacao.dias)
      .map(c => ({ empresaId: c.empresaId, nome: c.nome, tipoNome: c.tipoNome, fim: c.contrato.fim, dias: c.contratoSituacao.dias, estado: c.contratoSituacao.estado, valor: c.contrato.valor }));
  });
  // Aviso no Bitrix24 ao responsável da empresa: faltando 30, 15, 7 dias, no dia e depois de vencer (uma vez cada).
  let avisando = null;
  async function avisar(o = {}) { while (avisando) await avisando.catch(() => {}); avisando = avisarAgora(o); try { return await avisando; } finally { avisando = null; } }
  async function avisarAgora({ simular = false } = {}) {
    const marcos = [30, 15, 7, 0], enviados = [], erros = [], h = hoje();
    for (const c of d.clientes.map(out).filter(x => x.ativo === true && x.contratoSituacao.dias !== null)) {
      const key = `${c.empresaId}|${c.contrato.fim}`, m = B.avisoDevido(c.contratoSituacao.dias, marcos, d.avisos[key] || []); if (m === null) continue;
      if (avisaContrato(c.contrato.dealId, c.contrato.fim, c.responsavel)) continue;   // o Financeiro já avisa esta pessoa sobre este contrato
      const dd = c.contratoSituacao.dias, msg = dd < 0 ? `Contrato de ${c.nome} venceu há ${-dd} dia(s) (${N.br(c.contrato.fim)}).` : dd === 0 ? `O contrato de ${c.nome} vence HOJE.` : `O contrato de ${c.nome} vence em ${dd} dia(s) (${N.br(c.contrato.fim)}).`;
      if (simular) { enviados.push({ nome: c.nome, marco: m, msg }); continue; }
      if (!bitrix.enabled || !c.responsavel) { erros.push(`${c.nome}: sem responsável ou Bitrix24 desconectado`); continue; }
      try { await bitrix.call('im.notify.personal.add', { USER_ID: c.responsavel, MESSAGE: `${msg} [URL=https://${bx.host()}/crm/company/details/${c.empresaId}/]Abrir cliente[/URL]`, TAG: `contrato-${c.empresaId}-${m}` }); (d.avisos[key] ||= []).push(m); save(); enviados.push({ nome: c.nome, marco: m, msg }); } catch (e) { erros.push(`${c.nome}: ${e.message}`); }
    }
    if (enviados.length && !simular) store.log('carteira', `${enviados.length} aviso(s) de vencimento de contrato`);
    return { enviados, erros };
  }
  on('POST', '/avisar', async (_, __, b, user) => { need(vendoContratos(user), 'Você não tem acesso aos contratos.', 403); return avisar({ simular: !!b.simular }); });

  // ---------- IA: lê o contrato, escreve a mensagem e a campanha; os sinais de atenção são regra, sem IA ----------
  async function sinaisDe(user) { let vis2 = new Map(), atr = new Map(); try { vis2 = visitasDe(); } catch { /* cronograma indisponível */ } if (!user || areasDe(user).includes('contas')) { try { atr = await atrasosDe(); } catch { /* financeiro indisponível */ } } return id => ({ ...(vis2.get(String(id)) || {}), atraso: atr.get(String(id)) || 0 }); }
  on('GET', '/atencao', async (_, u, __, user) => {
    const de = await sinaisDe(user), l = d.clientes.map(out).filter(c => c.ativo === true).map(c => ({ c, r: N.risco(c, de(c.empresaId), hoje()) })).filter(x => x.r.nivel).sort((a, b) => b.r.pontos - a.r.pontos || (a.c.nome || '').localeCompare(b.c.nome || ''));
    return { total: l.length, porNivel: { alto: l.filter(x => x.r.nivel === 'alto').length, medio: l.filter(x => x.r.nivel === 'medio').length, baixo: l.filter(x => x.r.nivel === 'baixo').length }, semFinanceiro: !!user && !areasDe(user).includes('contas'), itens: l.slice(0, 300).map(x => ({ empresaId: x.c.empresaId, nome: x.c.nome, tipoNome: x.c.tipoNome, ...x.r })) };
  });
  on('POST', '/clientes/([\\d]+)/ia/contrato', async ([id], _, b, user) => {
    need(vendoContratos(user), 'Você não tem acesso aos contratos.', 403); const c = achar(id), m = N.material(b), tipos = Object.entries(C.TIPOS);
    return N.montaCtr(await N.pede(ia, 'contrato', N.SIS_CTR, N.pedidoCtr(tipos.map(x => x[1])) + N.cola(m), N.S_CTR, m.imagens), { tipos, cliente: c, fonte: m.fonte, hoje: hoje() });
  });
  const OBJ = { renovacao: 'Convidar o cliente para conversar sobre a renovação do contrato.', retomada: 'Retomar o contato e marcar uma visita ou conversa.', acompanhamento: 'Fazer um contato de acompanhamento e perguntar como a equipe pode ajudar.' };
  on('POST', '/clientes/([\\d]+)/ia/mensagem', async ([id], _, b, user) => {
    const c = out(achar(id)), ob = OBJ[b.objetivo]; need(ob, 'Escolha o objetivo da mensagem.'); const ve = vendoContratos(user), fim = ve && c.contrato.fim, x = (await sinaisDe(user))(id), extra = String(b.extra || '').trim().slice(0, 800); need(b.objetivo !== 'renovacao' || !ve || fim, 'Este cliente não tem data de término do contrato. Preencha antes de falar em renovação.');
    const usaFim = b.objetivo === 'renovacao' && fim, fatos = `Cliente: [CLIENTE]\nServiço: ${c.tipoNome || 'não informado'}${usaFim ? `\nTérmino do contrato: [TERMINO] (${c.contratoSituacao.dias < 0 ? 'já passou' : 'ainda vai vencer'})` : ''}${b.objetivo === 'retomada' && x.ultima ? '\nÚltima visita realizada: [ULTIMA]' : ''}`;
    return N.montaMsg(await N.pede(ia, 'mensagem_cliente', N.SIS_MSG, N.pedidoMsg({ objetivo: ob, fatos, marcas: ['[CLIENTE]', ...(usaFim ? ['[TERMINO]'] : []), ...(b.objetivo === 'retomada' && x.ultima ? ['[ULTIMA]'] : [])], extra }), N.S_MSG), { valores: { '[CLIENTE]': c.nome, '[TERMINO]': N.br(fim), '[ULTIMA]': N.br(x.ultima) }, obrigatorias: usaFim ? ['[TERMINO]'] : [], fonte: `${fatos} ${extra}` });
  });
  on('POST', '/email/ia', async (_, __, b) => {
    const publico = b.publico === 'inativos' ? 'inativos' : 'ativos', tema = String(b.tema || '').trim().slice(0, 200), pontos = String(b.pontos || '').trim().slice(0, 3000); need(tema.length >= 3 && pontos.length >= 10, 'Diga o tema e os pontos que o e-mail deve trazer.');
    const x = N.montaMsg(await N.pede(ia, 'mensagem_cliente', N.SIS_MSG.replace('curtas ', ''), N.pedidoCamp({ publico, tema, pontos }), N.S_MSG), { fonte: `${tema} ${pontos}` }); return { assunto: x.assunto, corpo: x.mensagem, conferir: x.conferir };
  });

  // ---------- e-mail marketing ----------
  const audiencia = pub => d.clientes.map(out).filter(c => c.email && !c.optOut && (pub === 'ativos' ? c.ativo === true : c.ativo === false));
  on('GET', '/email/publicos', async () => ['ativos', 'inativos'].map(p => ({ publico: p, nome: p === 'ativos' ? 'Clientes ativos' : 'Clientes inativos', destinatarios: audiencia(p).length, semEmail: d.clientes.map(out).filter(c => !c.email && (p === 'ativos' ? c.ativo === true : c.ativo === false)).length, descadastrados: d.clientes.filter(c => c.optOut && (p === 'ativos' ? C.ativo(c) === true : C.ativo(c) === false)).length })));
  on('GET', '/email/exportar', async (_, u) => { const p = u.searchParams.get('publico'); need(['ativos', 'inativos'].includes(p), 'Público inválido.'); const q = v => '"' + String(v || '').replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1") + '"'; return { __csv: ['Nome;E-mail;Cidade;Tipo de serviço', ...audiencia(p).map(c => [c.nome, c.email, c.cidade, c.tipoNome].map(q).join(';'))].join('\r\n'), nome: `emails-${p}.csv` }; });
  on('GET', '/email/campanhas', async () => d.campanhas.slice().reverse());
  const validaCamp = b => { const nome = String(b.nome || '').trim().slice(0, 100), assunto = String(b.assunto || '').trim().slice(0, 150), corpo = String(b.corpo || '').slice(0, 20000); need(nome.length >= 2, 'Dê um nome à campanha.'); need(assunto.length >= 2, 'Informe o assunto.'); need(corpo.trim().length >= 5, 'Escreva a mensagem.'); need(['ativos', 'inativos'].includes(b.publico), 'Escolha o público.'); return { nome, assunto, corpo, publico: b.publico }; };
  on('POST', '/email/campanhas', async (_, __, b, user) => { const v = validaCamp(b), x = { id: B.uid('cp'), ...v, status: 'rascunho', criadaEm: hoje(), por: (user && user.nome) || '', total: audiencia(v.publico).length }; d.campanhas.push(x); save(); return x; });
  on('PUT', '/email/campanhas/([\\w-]+)', async ([id], _, b) => { const x = d.campanhas.find(c => c.id === id); need(x, 'Campanha não encontrada.', 404); need(x.status !== 'enviada', 'Campanha já enviada.'); Object.assign(x, validaCamp({ ...x, ...b }), { total: audiencia(b.publico || x.publico).length }); save(); return x; });
  on('POST', '/email/campanhas/([\\w-]+)/enviada', async ([id], _, b, user) => { const x = d.campanhas.find(c => c.id === id); need(x, 'Campanha não encontrada.', 404); x.status = 'enviada'; x.enviadaEm = hoje(); x.total = audiencia(x.publico).length; x.enviadaPor = (user && user.nome) || ''; save(); return x; });
  on('DELETE', '/email/campanhas/([\\w-]+)', async ([id]) => { d.campanhas = d.campanhas.filter(c => c.id !== id); save(); return { ok: true }; });

  return { sincronizar, avisar, atualizarAssinaturas, dados: () => d,
    async handle(method, pathname, u, readBody, user) {
      for (const [m, re, h] of routes) { const g = m === method && pathname.match(re); if (g) return { json: await h(g.slice(1), u, ['POST', 'PUT'].includes(method) ? await readBody() : {}, user) }; }
      return null;
    } };
}
module.exports = { createCarteiraApi };
