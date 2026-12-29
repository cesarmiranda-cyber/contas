'use strict';
const { CAMPOS, POR_KEY } = require('./campos');
const { lerSpa, limpo } = require('./setup');
const R = require('./regras');
const { createCrm } = require('./crm');
const { erro, norm, txt } = R;

// O Brasil não tem horário de verão desde 2019: o fuso da operação é fixo.
const agoraBR = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 16);
const isoBR = s => (s ? `${s}:00-03:00` : null);
const deIso = v => { const t = Date.parse(v); return isNaN(t) ? '' : new Date(t - 3 * 36e5).toISOString().slice(0, 16); };
// JSON só em ASCII e sem < > &, para atravessar qualquer sanitização do Bitrix intacto.
const paraJson = v => JSON.stringify(v).replace(/[<>&\u007f-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
const JSONS = { itens: 'jItens', servicos: 'jServicos', pecas: 'jPecas', vendas: 'jVendas', historico: 'jHistorico' };
const PESADOS = new Set(['jItens', 'jServicos', 'jPecas', 'jVendas', 'jHistorico', 'laudo', 'valoresMedidos', 'recomendacao', 'obsGerais', 'obsInternas', 'obsCliente', 'servicosTxt', 'pecasTxt', 'vendasTxt', 'busca']);
const MAX = 2000;

function createOs({ vibe, spa, config }) {
  let meta = null, metaEm = 0, cache = new Map(), usuariosCache = null, catalogo = 0;
  const travas = new Map();
  const trava = (id, fn) => { const p = (travas.get(id) || Promise.resolve()).catch(() => {}).then(fn); travas.set(id, p); p.catch(() => {}).finally(() => { if (travas.get(id) === p) travas.delete(id); }); return p; };
  let geracao = 0; const indo = new Map();
  const sujar = () => { geracao++; cache.clear(); };
  // Depois de gravar, a OS nova entra nas listas guardadas em vez de jogar tudo fora e reler do Bitrix.
  function guardar(os) {
    geracao++;
    for (const [k, c] of cache) {
      if (!k.startsWith('|')) { cache.delete(k); continue; }
      let o = os; if (k === '|false') { const { itens, servicos, pecas, vendas, historico, arquivos, ...l } = os; o = { ...l, campos: Object.fromEntries(Object.entries(os.campos).filter(([x]) => !PESADOS.has(x))) }; }
      const i = c.v.lista.findIndex(x => x.id === os.id), lista = c.v.lista.slice(); if (i < 0) lista.unshift(o); else lista[i] = o;
      cache.set(k, { em: c.em, v: { ...c.v, lista } });
    }
    return os;
  }
  // Linha do tempo é registro: vai em ordem, por trás, sem segurar a tela.
  const filas = new Map();
  const anotar = (id, t) => { const k = String(id), p = (filas.get(k) || Promise.resolve()).then(() => comentar(id, t)); filas.set(k, p); p.finally(() => { if (filas.get(k) === p) filas.delete(k); }); };
  const emDia = () => Promise.all([...filas.values()]);

  // Etapas e campos mudam raramente: passado 1 minuto, responde com o que tem e confere por trás. Só o primeiro acesso espera.
  let metaIndo = null;
  function carregarMeta(forcar) {
    const busca = () => metaIndo ||= lerMeta().finally(() => { metaIndo = null; });
    if (forcar) return (metaIndo || Promise.resolve()).catch(() => {}).then(busca);
    if (!meta) return busca();
    if (Date.now() - metaEm > 60000) { metaEm = Date.now(); busca().catch(e => console.error(`etapas: ${e.message}`)); }
    return Promise.resolve(meta);
  }
  async function lerMeta() {
    const [s, f, eu] = await Promise.all([lerSpa(vibe, spa), vibe.get(`/v1/items/${spa}/fields`), meta ? null : vibe.get('/v1/me')]);
    const schema = f.data.fields || f.data, nome = {}, uf = {}, enumId = {}, enumNome = {}, faltam = [];
    const porLimpo = new Map(Object.keys(schema).map(k => [limpo(k), k]));
    for (const c of CAMPOS) {
      const k = porLimpo.get(limpo(`UFCRM${s.typeId}${c.code}`));
      if (!k) { faltam.push(c.label); continue; }
      nome[c.key] = k;
      // Gravar sempre pelo nome original: no nome curto a Vibecode descarta em silêncio campos com letra isolada
      // (OSQ_J_ITENS), respondendo sucesso. Na busca é o contrário: filter e select só aceitam o nome curto.
      uf[c.key] = `UF_CRM_${s.typeId}_${c.code}`;
      if (c.lista) {
        const it = schema[k].items || [];
        enumId[c.key] = new Map(it.map(o => [String(o.VALUE ?? o.value), o.ID ?? o.id]));
        enumNome[c.key] = new Map(it.map(o => [String(o.ID ?? o.id), String(o.VALUE ?? o.value)]));
      }
    }
    const etapas = s.etapas.map(e => {
      const code = String(e.statusId).split(':').pop(), sem = e.semantics || null;
      const papel = sem === 'S' ? 'entregue' : code === 'OSQ_CANCELADA' || /^cancelad/i.test(e.name) ? 'cancelada' : code === 'OSQ_PRONTO' || (!sem && /^pronto/i.test(e.name)) ? 'pronto' : sem === 'F' ? 'devolvida' : code === 'OSQ_DEVOLUCAO' ? 'devolucao' : '';   // devolucao: não autorizada, mas a peça ainda está na oficina
      return { id: /^DT/.test(e.statusId) ? e.statusId : `DT${spa}_${s.cat.id}:${e.statusId}`, nome: e.name, cor: /^#?[0-9a-f]{6}$/i.test(e.color || '') ? '#' + e.color.replace('#', '') : '#8A8FB5', fechada: !!sem, papel };
    });
    const portal = eu ? eu.data.portal : meta.portal;
    meta = { typeId: s.typeId, catId: s.cat.id, nome, uf, enumId, enumNome, etapas, faltam, portal, amount: s.tipo.isLinkWithProductsEnabled === true || s.tipo.isLinkWithProductsEnabled === 'Y' };
    metaEm = Date.now();
    return meta;
  }
  async function exigirMeta() {
    let m = await carregarMeta();
    if (m.faltam.length && (m = await carregarMeta(true)).faltam.length) throw erro(503, `O SPA ainda não está preparado: faltam ${m.faltam.length} campos. Um administrador precisa abrir Configurações → Preparar SPA.`);
    return m;
  }

  function ler(m, it, completo) {
    const campos = {}, arquivos = {};
    for (const c of CAMPOS) {
      let v = it[m.nome[c.key]];
      if (c.tipo === 'file') { arquivos[c.key] = (Array.isArray(v) ? v : v ? [v] : []).map(a => ({ id: Number(a.id ?? a) })).filter(a => a.id); continue; }
      if (c.code.startsWith('OSQ_J_')) continue;
      if (v == null) v = '';
      if (c.tipo === 'money') v = Number(String(v).split('|')[0]) || 0;
      else if (c.tipo === 'boolean') v = v === true || v === 'Y' || v === 1 || v === '1';
      else if (c.tipo === 'enumeration') v = m.enumNome[c.key].get(String(v)) || '';
      else if (c.tipo === 'date') v = String(v).slice(0, 10);
      else if (c.tipo === 'datetime') v = v ? deIso(v) : '';
      else if (c.tipo === 'employee') v = Number(v) || 0;
      else if (c.tipo === 'integer' || c.tipo === 'double') v = v === '' ? '' : Number(v);
      campos[c.key] = v;
    }
    const os = {
      id: Number(it.id), stageId: it.stageId, contactId: Number(it.contactId) || 0, companyId: Number(it.companyId) || 0, assignedById: Number(it.assignedById) || 0,
      criada: deIso(it.createdTime), movida: deIso(it.movedTime || it.createdTime), versao: String(it.updatedTime || ''), campos,
    };
    if (completo) {
      os.arquivos = arquivos;
      for (const [k, f] of Object.entries(JSONS)) {
        const v = it[m.nome[f]];
        // Card criado direto no Bitrix ainda não tem listas; numa OS do app, até a lista sem itens é gravada como "[]".
        if (!v && !campos.numero) { os[k] = []; continue; }
        // Conteúdo ausente ou ilegível nunca é tratado como vazio: gravar por cima apagaria os dados.
        try { os[k] = JSON.parse(v); if (!Array.isArray(os[k])) throw 0; } catch { throw erro(409, `A OS ${os.id} tem dados internos danificados (${POR_KEY[f].label}). Restaure o campo pelo histórico do Bitrix antes de editar.`); }
      }
    }
    return os;
  }

  function gravar(m, os, historico, antes = {}) {
    const b = {};
    for (const c of CAMPOS) {
      if (c.tipo === 'file' || c.code.startsWith('OSQ_J_')) continue;
      let v = os.campos[c.key];
      if (c.tipo === 'money') v = `${R.cent(v)}|BRL`;
      else if (c.tipo === 'boolean') v = v ? 'Y' : 'N';
      else if (c.tipo === 'enumeration') { if (!v) v = null; else { const id = m.enumId[c.key].get(v); if (id === undefined) throw erro(400, `${c.label}: a opção "${v}" não existe mais no Bitrix.`); v = id; } }
      else if (c.tipo === 'datetime') v = isoBR(v);
      else if (v === '' || v === undefined || (c.tipo === 'employee' && !v)) v = null;
      b[m.uf[c.key]] = v;
    }
    for (const k of R.LISTAS_OS) b[m.uf[JSONS[k]]] = paraJson(os[k]);
    b[m.uf.jHistorico] = paraJson(historico);
    for (const f of Object.values(JSONS)) if (b[m.uf[f]].length > 60000) throw erro(400, 'Esta OS tem texto demais nas listas. Reduza as descrições ou abra outra OS.');
    b.title = txt(`OS ${os.campos.numero || ''} · ${os.campos.clienteNome || 'Sem cliente'}${os.campos.veiculo ? ` · ${os.campos.veiculo}` : ''}`, 250);
    if (os.assignedById) b.assignedById = os.assignedById;
    // Zero desfaz o vínculo; só vai quando havia um.
    for (const k of ['contactId', 'companyId']) if (os[k] || antes[k]) b[k] = os[k] || 0;
    if (m.amount) { b.opportunity = os.campos.total; b.isManualOpportunity = true; b.currencyId = 'BRL'; }
    return b;
  }

  const bruto = async id => { if (!/^\d{1,12}$/.test(String(id))) throw erro(400, 'OS inválida.'); return (await vibe.get(`/v1/items/${spa}/${id}`)).data; };
  async function obter(id) {
    const m = await exigirMeta(), os = ler(m, await bruto(id), true);
    return os;
  }

  // Resposta de gravação incompleta (Bitrix mudou o formato): relê, em vez de mostrar uma OS pela metade.
  const conferida = async (m, it) => guardar(it && it.stageId && it.updatedTime && it[m.nome.jItens] !== undefined ? ler(m, it, true) : await obter(it.id));
  async function listar({ q = '', completo = false, fresco = false } = {}) {
    const m = await exigirMeta(), nq = norm(q), chave = `${nq}|${completo}`, c = cache.get(chave);
    const idade = c ? Date.now() - c.em : Infinity, puxa = () => { const g = `${chave}#${geracao}`; if (!indo.has(g)) indo.set(g, buscarLista(m, nq, completo, chave).finally(() => indo.delete(g))); return indo.get(g); };
    if (!fresco && idade < 15000) return c.v;
    if (!fresco && idade < 90000) { puxa().catch(e => console.error(`lista: ${e.message}`)); return c.v; }
    return puxa();
  }
  async function buscarLista(m, nq, completo, chave) {
    const g = geracao;
    const select = completo ? ['*'] : ['id', 'stageId', 'contactId', 'companyId', 'assignedById', 'createdTime', 'movedTime', 'updatedTime', ...CAMPOS.filter(x => x.tipo !== 'file' && !PESADOS.has(x.key)).map(x => m.nome[x.key])];
    const r = await vibe.post(`/v1/items/${spa}/search`, { select, sort: '-id', limit: MAX, ...(nq ? { filter: { [m.nome.busca]: { $contains: nq } } } : {}) }, { timeout: 60000 });
    const ruins = [];
    const lista = (r.data || []).flatMap(it => { try { return [ler(m, it, completo)]; } catch { ruins.push(it.id); return []; } });
    const v = { lista, cortada: !!r.meta?.hasMore || (r.data || []).length >= MAX, ruins };
    if (cache.size > 50) cache.clear();
    if (g === geracao) cache.set(chave, { em: Date.now(), v });   // gravaram enquanto lia: o resultado pode estar velho
    return v;
  }

  // OS anteriores com exatamente esta série (entrada, venda ou casco).
  async function porSerie(serie, menos = 0, leve = false, antesDe = 0) {
    const s = norm(serie); if (s.length < 3) return [];
    const m = await exigirMeta(), tudo = await listar(), { lista } = tudo.cortada ? await listar({ q: s }) : tudo, fora = o => etapa(m, o.stageId)?.papel === 'cancelada';
    const r = lista.filter(o => o.id !== +menos && (!antesDe || o.id < antesDe)).filter(o => [o.campos.series, o.campos.seriesVendidas, o.campos.cascos].join('\n').split('\n').some(x => norm(x) === s))
      .map(o => ({ id: o.id, numero: o.campos.numero || o.id, cliente: o.campos.clienteNome, entrada: o.campos.entrada, garantiaAte: fora(o) ? '' : o.campos.garantiaAte, saida: o.campos.saida, cancelada: fora(o), stageId: o.stageId, vendida: String(o.campos.seriesVendidas || '').split('\n').some(x => norm(x) === s) }));
    // Item ou venda pode ter prazo próprio, diferente do geral da OS.
    if (!leve) await Promise.all(r.filter(x => x.saida && !x.cancelada).slice(0, 10).map(async x => { const o = await obter(x.id).catch(() => null), l = o && [...o.itens, ...o.vendas].find(y => norm(y.serie) === s); if (l && l.garantiaDias !== '' && l.garantiaDias != null) x.garantiaAte = Number(l.garantiaDias) > 0 ? R.somaDias(x.saida.slice(0, 10), Number(l.garantiaDias)) : ''; }));
    return r;
  }
  async function marcarRetorno(os) {
    const achou = [];
    for (const s of R.seriesDe(os).slice(0, 60)) if (!achou.length) achou.push(...(await porSerie(s, os.id, true, os.id)).filter(o => !o.cancelada));
    os.campos.retorno = achou.length > 0;
  }

  const comentar = (id, comment) => vibe.post('/v1/timelines', { entityType: `DYNAMIC_${spa}`, entityId: Number(id), comment }).catch(e => console.error(`linha do tempo OS ${id}: ${e.message}`));
  const etapa = (m, id) => m.etapas.find(e => e.id === id);
  function entrarNaEtapa(m, os, para, quem, em) {
    const e = etapa(m, para), hist = [...os.historico, { de: os.stageId === para && !os.historico.length ? '' : (os.historico.at(-1)?.para || os.stageId), para, nome: e?.nome || para, em, por: quem.nome, porId: quem.id }].slice(-200);
    const veio = etapa(m, os.historico.at(-1)?.para || os.stageId)?.papel;
    os.campos.statusDesde = em;
    // OS que volta para a oficina perde as datas antigas: senão nunca conta atraso e a garantia corre da primeira entrega.
    if (e && !e.fechada && ['pronto', 'entregue', 'devolvida'].includes(veio)) { os.campos.saida = ''; if (e.papel !== 'pronto') os.campos.pronto = ''; }
    if (e?.papel === 'pronto' && !os.campos.pronto) os.campos.pronto = em;
    if (e?.papel === 'entregue' && !os.campos.saida) os.campos.saida = em;
    return hist;
  }

  // Sequência própria: o ID do card no Bitrix pula números. Reservar e gravar acontecem dentro da mesma trava.
  async function maiorNumero(m) {
    const r = (await vibe.post(`/v1/items/${spa}/search`, { select: ['id', m.nome.numero], sort: `-${m.nome.numero}`, limit: 1 })).data?.[0];
    return Math.max(Number(config.dados.ultimaOs) || 0, Number(r?.[m.nome.numero]) || 0);
  }
  const comNumero = (m, os, fn, visto) => trava('numero', async () => {
    // `visto` foi lido antes da fila; as OS abertas nesse meio-tempo já estão em ultimaOs.
    const n = Math.max(visto ?? await maiorNumero(m), Number(config.dados.ultimaOs) || 0) + 1; os.campos.numero = n;
    const r = await fn(); config.dados.ultimaOs = n; config.anotar(); return r;   // a OS já existe no Bitrix: falha aqui não pode parecer erro ao abrir
  });

  const criar = async (b, u) => automacoes(await abrirOs(b, u), null, u);
  // Card do funil de vendas: as peças ainda não chegaram, então a OS nasce sem itens. Só o servidor chama.
  const abrirDoFunil = b => { const u = { id: b.assignedById || 0, nome: 'automação do funil Quality', papel: 'admin' }; return abrirOs(b, u, true); };
  async function salvar(id, b, u) { const { antes, os } = await gravarOs(id, b, u); return automacoes(os, antes, u); }

  const reais = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function datas(c) { for (const [k, n] of [['pronto', 'A data de pronto'], ['saida', 'A data de entrega']]) if (c[k] && c.entrada && c[k] < c.entrada) throw erro(400, `${n} é anterior à entrada da OS.`); }
  // Só confere o que mudou agora: uma OS antiga com data estranha continua podendo ser salva.
  function prazos(c, a = {}) {
    if (c.entrada && c.entrada !== a.entrada && c.entrada.slice(0, 10) > R.somaDias(agoraBR().slice(0, 10), 1)) throw erro(400, 'A data de entrada está no futuro.');
    if (c.previsao && c.entrada && (c.previsao !== a.previsao || c.entrada !== a.entrada) && c.previsao < c.entrada.slice(0, 10)) throw erro(400, 'A previsão de entrega é anterior à entrada da OS.');
  }
  const pagoDemais = (c, a = {}) => (c.sinal > c.total && (c.sinal !== a.sinal || c.total !== a.total) ? `OS salva, mas o valor já pago (${reais(c.sinal)}) é maior que o total (${reais(c.total)}). Confira.` : '');
  async function abrirOs(b, u, semItens = false) {
    const m = await exigirMeta();
    const chave = String(b.chave || ''); if (!/^[a-z0-9-]{16,40}$/i.test(chave)) throw erro(400, 'Pedido sem identificador. Recarregue a página.');
    return trava(`nova:${chave}`, async () => {
      const vazia = { campos: Object.fromEntries(CAMPOS.filter(c => c.tipo !== 'file').map(c => [c.key, ''])), itens: [], servicos: [], pecas: [], vendas: [], historico: [], assignedById: +u.id || 0, contactId: 0, companyId: 0 };
      Object.assign(vazia.campos, { prioridade: 'Normal', entrada: agoraBR(), statusPgto: 'Pendente', garantiaDias: 90 });
      // Quem abre a OS preenche tudo que o papel permite.
      const os = { ...vazia, ...R.mesclar(vazia, b, R.perfilDe(u)) };
      if (!os.campos.clienteNome) throw erro(400, 'Informe o cliente.');
      if (!semItens && !os.itens.length && !os.vendas.length) throw erro(400, 'Inclua pelo menos um item de entrada ou uma venda.');
      if (!os.campos.entrada) os.campos.entrada = agoraBR();
      datas(os.campos); prazos(os.campos);
      R.calcular(os);
      // Se uma tentativa anterior chegou a gravar (queda de rede), continua nela em vez de duplicar.
      const xmlId = `osq-${chave}`;
      const [ja, visto] = await Promise.all([vibe.post(`/v1/items/${spa}/search`, { filter: { xmlId }, select: ['id', 'stageId', m.nome.numero], limit: 1 }).then(r => r.data?.[0]), maiorNumero(m),
        marcarRetorno(os).catch(e => console.error(`retorno: ${e.message}`))]);
      const inicial = m.etapas.find(e => !e.fechada); if (!inicial) throw erro(503, 'O funil não tem etapa inicial.');
      os.stageId = ja?.stageId || inicial.id;
      const hist = entrarNaEtapa(m, os, os.stageId, u, agoraBR());
      const aviso = ja ? '' : await ligarCrm(os, b, u);
      if (ja) os.campos.numero = Number(ja[m.nome.numero]);
      // A resposta da gravação traz a OS como ficou no Bitrix; não precisa reler.
      let it; const corpo = () => gravar(m, R.calcular(os), hist);
      if (ja) { await marcarRetorno(Object.assign(os, { id: Number(ja.id) })).catch(() => {}); it = (await vibe.patch(`/v1/items/${spa}/${ja.id}`, corpo())).data; }
      else it = await comNumero(m, os, async () => (await vibe.post(`/v1/items/${spa}`, { ...corpo(), xmlId, categoryId: m.catId, stageId: os.stageId })).data, visto);
      const r = await conferida(m, it);
      if (!ja) anotar(r.id, `OS ${os.campos.numero} aberta por ${u.nome}.`);
      return { ...r, aviso: [R.semValor(R.perfilDe(u)) ? '' : pagoDemais(os.campos), aviso].filter(Boolean).join(' ') };
    });
  }

  async function gravarOs(id, b, u) {
    const m = await exigirMeta();
    return trava(String(id), async () => {
      const atual = ler(m, await bruto(id), true);
      // A gravação anterior entrou, mas a resposta se perdeu no caminho: repetir o mesmo conteúdo não é conflito.
      if (b.versao && b.versao !== atual.versao && R.igual(atual, b, R.perfilDe(u))) return { antes: atual, os: { ...guardar(atual), aviso: '' } };
      if (b.versao && b.versao !== atual.versao) throw erro(409, 'Outra pessoa alterou esta OS enquanto você editava. Recarregue para ver a versão atual.');
      const e = etapa(m, atual.stageId);
      if (e?.papel === 'cancelada') throw erro(409, 'Esta OS está cancelada e não pode ser alterada.');
      const entregue = e?.papel === 'entregue', junto = entregue ? R.soPagamento(atual, b, R.perfilDe(u)) : R.mesclar(atual, b, R.perfilDe(u));
      if (!junto) throw erro(409, 'Esta OS já foi entregue: só o pagamento pode mudar. Para corrigir outra coisa, peça a quem pode reabrir OS.');
      const os = { ...atual, ...junto };
      if (!os.campos.clienteNome) throw erro(400, 'Informe o cliente.');
      if (os.campos.orcAprovado && !atual.campos.orcAprovado) { if (!os.campos.orcData) os.campos.orcData = agoraBR(); if (!os.campos.orcPor) throw erro(400, 'Informe quem aprovou o orçamento.'); }
      if (!os.campos.orcAprovado && atual.campos.orcAprovado) os.campos.orcData = os.campos.orcPor = '';   // a próxima aprovação tem data e nome próprios
      if ((atual.itens.length || atual.vendas.length) && !os.itens.length && !os.vendas.length) throw erro(400, 'A OS precisa ter pelo menos um item ou uma venda. Para desistir dela, use o cancelamento.');
      datas(os.campos); prazos(os.campos, atual.campos); R.calcular(os);
      if (R.seriesDe(os).join() !== R.seriesDe(atual).join()) await marcarRetorno(os);
      let aviso = entregue ? '' : await ligarCrm(os, b, u);
      const mudou = os.campos.orcAprovado && atual.campos.orcAprovado && os.campos.total !== atual.campos.total;
      const grava = () => vibe.patch(`/v1/items/${spa}/${id}`, gravar(m, R.calcular(os), atual.historico, atual));
      const r = await conferida(m, { id, ...(await (os.campos.numero ? grava() : comNumero(m, os, grava))).data });
      if (os.campos.orcAprovado !== atual.campos.orcAprovado) anotar(id, os.campos.orcAprovado ? `Orçamento de ${reais(os.campos.total)} aprovado por ${os.campos.orcPor} (registrado por ${u.nome}).` : `Aprovação do orçamento desfeita por ${u.nome}.`);
      if (mudou) { const t = `o total mudou de ${reais(atual.campos.total)} para ${reais(os.campos.total)} depois da aprovação do cliente`; anotar(id, `Atenção: ${t} (por ${u.nome}).`); aviso = [R.semValor(R.perfilDe(u)) ? 'OS salva, mas o total mudou depois da aprovação do cliente. Avise o atendimento.' : `OS salva, mas ${t}. Confirme o novo valor com ele.`, aviso].filter(Boolean).join(' '); }
      // Devolvida sem reparo continua editável, mas mexer depois de encerrada fica registrado.
      if (e?.papel === 'devolvida') { const x = [os.campos.total !== atual.campos.total && !mudou && `total de ${reais(atual.campos.total)} para ${reais(os.campos.total)}`, os.campos.laudo !== atual.campos.laudo && 'laudo', os.campos.garantiaDias !== atual.campos.garantiaDias && `garantia de ${atual.campos.garantiaDias || 0} para ${os.campos.garantiaDias || 0} dias`, os.campos.saida !== atual.campos.saida && 'data de entrega', os.campos.itensTxt !== atual.campos.itensTxt && 'itens'].filter(Boolean); if (x.length) anotar(id, `Atenção: OS alterada depois de encerrada, por ${u.nome}: ${x.join('; ')}.`); }
      if (!R.semValor(R.perfilDe(u))) aviso = [pagoDemais(os.campos, atual.campos), aviso].filter(Boolean).join(' ');
      return { antes: atual, os: { ...r, aviso } };
    });
  }

  // O que costuma faltar em cada passagem. Só avisa: a oficina decide se segue.
  function pendencias(m, os, e, semValor) {
    const c = os.campos, cod = e.id.split(':').pop(), l = [];
    if (cod === 'OSQ_AUTORIZACAO' && !c.total) l.push('O orçamento ainda não tem valores.');
    if ((['OSQ_AUTORIZADO', 'OSQ_PEDIR_PECAS', 'OSQ_PECAS', 'OSQ_PRODUCAO', 'OSQ_FINAL', 'OSQ_EMBALAGEM'].includes(cod) || ['pronto', 'entregue'].includes(e.papel)) && os.itens.length && c.total > 0 && !c.orcAprovado) l.push('O orçamento não está marcado como aprovado.');
    if (['pronto', 'entregue'].includes(e.papel)) {
      const n = os.itens.filter(i => !i.resultado).length; if (n) l.push(n === 1 ? '1 item está sem resultado do teste.' : `${n} itens estão sem resultado do teste.`);
      if (os.itens.length && !c.laudo) l.push('O laudo está vazio.');
    }
    if (e.papel === 'entregue') { if (!c.total) l.push('A OS está sem valor.'); else if (c.statusPgto !== 'Pago') l.push(semValor ? 'O pagamento ainda não foi confirmado.' : `Pagamento: ${(c.statusPgto || 'Pendente').toLowerCase()} (total de ${reais(c.total)}).`); }
    return l;
  }

  async function mudarStatus(id, { stageId, motivo, conferir }, u) {
    const m = await exigirMeta(), e = etapa(m, stageId);
    if (!e) throw erro(400, 'Status inexistente. Recarregue a página.');
    if (e.papel === 'cancelada') { if (!R.pode(R.perfilDe(u), 'cancelar')) throw erro(403, 'Seu perfil não cancela OS.'); motivo = txt(motivo, 500); if (motivo.length < 5) throw erro(400, 'Descreva o motivo do cancelamento.'); }
    return trava(String(id), async () => {
      const os = ler(m, await bruto(id), true);
      if (os.stageId === stageId) return os;
      const antes = etapa(m, os.stageId), saiu = antes?.papel === 'entregue' && !e.fechada ? os.campos.saida : '', garantia = os.campos.garantiaAte, br = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}${s.length > 10 ? ` ${s.slice(11, 16)}` : ''}`;
      if (antes?.papel === 'entregue' && !R.pode(R.perfilDe(u), 'reabrir')) throw erro(403, 'Esta OS já foi entregue. Seu perfil não reabre OS entregue.');
      if (conferir === true) { const p = pendencias(m, os, e, R.semValor(R.perfilDe(u))); if (saiu) p.unshift(`A OS foi entregue em ${br(saiu)}. Ao reabrir, a data de entrega e a garantia são zeradas e recomeçam na próxima entrega. Se for só uma correção, preencha de novo “Entregue em” antes de encerrar.`); if (p.length) return { pendencias: p }; }
      if (antes?.papel === 'cancelada' && !R.pode(R.perfilDe(u), 'cancelar')) throw erro(403, 'Seu perfil não reabre uma OS cancelada.');
      const hist = entrarNaEtapa(m, os, stageId, u, agoraBR());
      if (e.papel === 'cancelada') os.campos.motivoCancel = motivo;
      R.calcular(os);
      const grava = () => vibe.patch(`/v1/items/${spa}/${id}`, { ...gravar(m, R.calcular(os), hist), stageId });
      const r = await conferida(m, { id, ...(await (os.campos.numero ? grava() : comNumero(m, os, grava))).data });
      anotar(id, `Status: ${antes?.nome || os.stageId} → ${e.nome}, por ${u.nome}.${saiu ? ` Entrega anterior: ${br(saiu)}${garantia ? `, garantia até ${br(garantia)}` : ''}.` : ''}${motivo ? ` Motivo: ${txt(motivo, 500)}` : ''}`);
      let aviso = '';
      if (e.papel === 'pronto') aviso = await tarefaPronto(os).then(() => '', err => { config.dados.faltaTarefa[id] = 1; config.anotar(); return `Status alterado, mas a tarefa de aviso ao cliente ainda não foi criada: ${err.message} O app tenta de novo sozinho.`; });
      return { ...r, aviso };
    });
  }

  const vinculo = id => [`T${spa.toString(16)}_${id}`];
  const link = (m, id) => `https://${m.portal}/crm/type/${spa}/details/${id}/`;
  async function tarefaPronto(os) {
    if (!config.dados.tarefaPronto || !os.assignedById) return;
    const m = await exigirMeta(), x = `osq-pronto-${os.id}-${String(os.campos.pronto || '').replace(/\D/g, '')}`;   // voltou e ficou pronta de novo: novo aviso
    if ((await vibe.get(`/v1/tasks?filter[xmlId]=${x}&limit=1`)).data?.length) return;
    await vibe.post('/v1/tasks', { title: `Avisar cliente: OS ${os.campos.numero || os.id} pronta (${txt(os.campos.clienteNome, 80)})`, responsibleId: os.assignedById, description: `Telefone: ${os.campos.telefone || 'não informado'}\n${link(m, os.id)}`, xmlId: x, ufCrmTask: vinculo(os.id) });
  }
  const corpoTarefa = (m, os, antes, u) => [antes, `OS ${os.campos.numero || os.id} · ${os.campos.clienteNome}`, os.campos.veiculo && `Veículo: ${os.campos.veiculo}`, os.campos.itensTxt, os.campos.defeito && `Defeito: ${os.campos.defeito}`, link(m, os.id), `Criada por ${u.nome}`].filter(Boolean).join('\n\n');
  // Automação: cada técnico recebe no máximo uma tarefa por OS, mesmo que a OS seja salva várias vezes.
  async function tarefaTecnico(os, u) {
    const m = await exigirMeta(), id = os.id, t = os.campos.tecnico, x = `osq-tec-${id}-${t}`;
    if (!t || etapa(m, os.stageId)?.fechada || (await vibe.get(`/v1/tasks?filter[xmlId]=${x}&limit=1`)).data?.length) return '';
    const quem = (await usuarios()).find(y => y.id === t); if (!quem) throw erro(400, 'o técnico não é um usuário ativo do Bitrix');
    await vibe.post('/v1/tasks', { title: txt(`OS ${os.campos.numero}: ${os.campos.veiculo || os.campos.clienteNome}`, 200), responsibleId: t, description: corpoTarefa(m, os, '', u), ...(os.campos.previsao ? { deadline: isoBR(`${os.campos.previsao}T17:00`) } : {}), priority: ['Alta', 'Urgente'].includes(os.campos.prioridade) ? 2 : 1, xmlId: x, ufCrmTask: vinculo(id) });
    anotar(id, `Tarefa criada automaticamente para ${quem.nome}.`);
    return `Tarefa criada para ${quem.nome}.`;
  }
  // Roda depois de gravar: falha aqui vira aviso, nunca perde a OS.
  async function automacoes(os, antes, u) {
    const avisos = [os.aviso]; let r = os;
    const tenta = async (rot, fn) => { try { avisos.push(await fn()); } catch (e) { console.error(`automação OS ${os.id}: ${e.message}`); avisos.push(`OS salva, mas ${rot}: ${e.message}`); } };
    if (config.dados.autoAutorizar && os.campos.orcAprovado && !antes?.campos.orcAprovado) await tenta('o status não mudou para Autorizado', async () => {
      const m = await exigirMeta(), i = m.etapas.findIndex(e => /:OSQ_AUTORIZADO$/.test(e.id)), k = m.etapas.findIndex(e => e.id === os.stageId);
      if (i < 0 || k < 0 || k >= i) return '';   // nunca volta uma OS que já passou dessa fase
      r = await mudarStatus(os.id, { stageId: m.etapas[i].id }, { ...u, nome: `${u.nome} (automático)` }); return `Orçamento aprovado: OS movida para "${m.etapas[i].nome}".`;
    });
    if (config.dados.tarefaTecnico && os.campos.tecnico && os.campos.tecnico !== antes?.campos.tecnico) await tenta('a tarefa do técnico não foi criada', () => tarefaTecnico(r, u));
    // "OS salva" no começo sinaliza problema para a tela.
    return { ...r, aviso: avisos.filter(Boolean).sort((a, b) => /^OS salva/.test(b) - /^OS salva/.test(a)).join(' ') };
  }
  async function criarTarefa(id, b, u) {
    const m = await exigirMeta(), os = await obter(id), resp = Number(b.responsavel);
    if (!(await usuarios()).some(x => x.id === resp)) throw erro(400, 'Escolha quem vai executar.');
    const titulo = txt(b.titulo, 200); if (titulo.length < 3) throw erro(400, 'Dê um título para a tarefa.');
    const prazo = b.prazo ? R.campo(POR_KEY.entrada, b.prazo) : '';
    const corpo = corpoTarefa(m, os, txt(b.descricao, 4000), u);
    const t = (await vibe.post('/v1/tasks', { title: titulo, responsibleId: resp, description: corpo, ...(prazo ? { deadline: isoBR(prazo) } : {}), priority: ['Alta', 'Urgente'].includes(os.campos.prioridade) ? 2 : 1, ufCrmTask: vinculo(id) })).data;
    const tid = Number(t.id ?? t.task?.id);
    anotar(id, `Tarefa "${titulo}" criada por ${u.nome}.`);
    return { id: tid, url: `https://${m.portal}/company/personal/user/${resp}/tasks/task/view/${tid}/` };
  }

  // ----- arquivos -----
  const campoArq = k => { const c = POR_KEY[k]; if (!c || c.tipo !== 'file') throw erro(400, 'Campo de arquivo inválido.'); return c; };
  async function anexar(id, key, { nome, base64 }, u) {
    const c = campoArq(key), m = await exigirMeta();
    if (!R.pode(R.perfilDe(u), c.secao) || (R.SO_ATENDIMENTO.includes(key) && (R.semValor(R.perfilDe(u)) || R.semContato(R.perfilDe(u))))) throw erro(403, 'Seu perfil não anexa arquivos nesta seção.');
    nome = txt(nome, 120).replace(/[\\/:*?"<>|]/g, '_'); if (!/\.(jpe?g|png|webp|heic|pdf|gif)$/i.test(nome)) throw erro(400, 'Envie imagem ou PDF.');
    if (typeof base64 !== 'string' || !base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw erro(400, 'Arquivo inválido.');
    if (base64.length > 14e6) throw erro(413, 'Arquivo acima de 10 MB.');
    return trava(String(id), async () => {
      const os = ler(m, await bruto(id), true), tinha = os.arquivos[key].map(a => a.id);
      const pp = etapa(m, os.stageId)?.papel; if (pp === 'cancelada') throw erro(409, 'Esta OS está cancelada.'); if (pp === 'entregue') throw erro(409, 'Esta OS já foi entregue. Para anexar arquivos, ela precisa ser reaberta.');
      if (tinha.length >= 30) throw erro(400, 'Limite de 30 arquivos por seção.');
      if (!tinha.length) await vibe.post(`/v1/items/${spa}/${id}/files/${m.nome[key]}`, { fileName: nome, fileContent: base64 }, { timeout: 90000 });
      else await vibe.patch(`/v1/items/${spa}/${id}`, { [m.uf[key]]: [...tinha.map(x => ({ id: x })), [nome, base64]] }, { timeout: 90000 });
      const depois = guardar(await obter(id)), ids = depois.arquivos[key].map(a => a.id);
      if (ids.length !== tinha.length + 1 || tinha.some(x => !ids.includes(x))) { console.error(`anexo OS ${id} ${key}: antes ${tinha}, depois ${ids}`); throw erro(502, 'O Bitrix não confirmou o anexo como esperado. Confira os arquivos no card antes de reenviar.'); }
      return depois;
    });
  }
  async function baixar(id, key, fileId) {
    campoArq(key); const m = await exigirMeta();
    if (!/^\d{1,12}$/.test(fileId) || !/^\d{1,12}$/.test(id)) throw erro(400, 'Arquivo inválido.');
    const r = await vibe.raw('GET', `/v1/items/${spa}/${id}/files/${m.nome[key]}/${fileId}/download`, undefined, { timeout: 60000 });
    if (!r.ok) throw erro(r.status === 404 ? 404 : 502, 'Não foi possível abrir o arquivo.');
    return r;
  }

  // ----- cadastros -----
  const crm = createCrm({ vibe, listar });
  // Problema no CRM nunca impede de abrir ou salvar a OS: vira aviso.
  const ligarCrm = (os, b, u) => (os.contactId || os.companyId || b.semCrm === true || !R.pode(R.perfilDe(u), 'cliente') ? '' : crm.vincular(os).catch(e => { console.error(`vínculo CRM: ${e.message}`); return `OS salva, mas o vínculo com o CRM falhou: ${e.message}`; }));
  async function usuarios() {
    if (usuariosCache) { if (Date.now() - usuariosCache.em > 300000) { usuariosCache.em = Date.now(); lerUsuarios().catch(e => console.error(`usuários: ${e.message}`)); } return usuariosCache.v; }
    return lerUsuarios();
  }
  async function lerUsuarios() {
    const v = (await vibe.get('/v1/users?filter[active]=true&limit=500')).data.map(x => ({ id: Number(x.id), nome: [x.name, x.lastName].filter(Boolean).join(' ') || x.email || `Usuário ${x.id}`, cargo: txt(x.workPosition, 80), externo: x.userType === 'extranet' })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    usuariosCache = { em: Date.now(), v }; return v;
  }
  async function produtos(q) {
    q = txt(q, 80); if (q.length < 2) return [];
    // Só o catálogo novo busca por parte do nome; preço e código vêm da rota antiga.
    if (!catalogo) { const cs = (await vibe.get('/v1/catalogs')).data || []; catalogo = (cs.find(c => !c.productIblockId) || cs[0])?.iblockId; }
    if (!catalogo) return [];
    const ids = (await vibe.post('/v1/catalog-products/search', { filter: { iblockId: catalogo, active: true, name: { $contains: q } }, select: ['id', 'iblockId', 'name'], limit: 20 })).data.map(p => Number(p.id));
    if (!ids.length) return [];
    return (await vibe.post('/v1/products/search', { filter: { id: { $in: ids } }, limit: 20 })).data.map(p => ({ id: Number(p.id), nome: p.name, preco: Number(p.price) || 0, codigo: p.code && !/^[a-z0-9_-]*[a-z]{4,}[a-z0-9_-]*$/.test(p.code) ? p.code : '' }));
  }

  // Acerta OS movidas direto no kanban do Bitrix e avisa as paradas. Roda de tempos em tempos.
  async function ronda() {
    const m = await exigirMeta(), { lista } = await listar({ completo: true, fresco: true }), agora = Date.now();
    let acertadas = 0, avisos = 0;
    for (const o of lista) {
      if (!o.campos.numero) continue;
      try {
        if (o.historico.at(-1)?.para !== o.stageId) {
          await trava(String(o.id), async () => {
            const os = ler(m, await bruto(o.id), true); if (os.historico.at(-1)?.para === os.stageId) return;
            const hist = entrarNaEtapa(m, os, os.stageId, { id: 0, nome: 'Kanban do Bitrix' }, os.movida || agoraBR());
            await vibe.patch(`/v1/items/${spa}/${o.id}`, gravar(m, R.calcular(os), hist)); acertadas++;
            if (etapa(m, os.stageId)?.papel === 'pronto') await tarefaPronto(os);
          });
          continue;
        }
        if (config.dados.faltaTarefa[o.id]) { if (etapa(m, o.stageId)?.papel === 'pronto') await tarefaPronto(o); delete config.dados.faltaTarefa[o.id]; config.anotar(); }
        const e = etapa(m, o.stageId), desde = o.campos.statusDesde || o.movida, dias = (agora - Date.parse(`${desde}:00-03:00`)) / 864e5;
        if (!config.dados.alertaParada || !e || e.fechada || !(dias >= config.dados.diasParada) || !o.assignedById) continue;
        const chave = `${o.id}|${desde}`; if (config.dados.avisadas[o.id] === chave) continue;
        await vibe.post('/v1/notifications', { userId: o.assignedById, message: `OS ${o.campos.numero} (${txt(o.campos.clienteNome, 80)}) está há ${Math.floor(dias)} dias em "${e.nome}". ${link(m, o.id)}` });
        config.dados.avisadas[o.id] = chave; config.anotar(); avisos++;
      } catch (err) { console.error(`ronda OS ${o.id}: ${err.message}`); }
    }
    if (acertadas) sujar();
    return { acertadas, avisos };
  }

  async function relatorios(de, ate) {
    const m = await exigirMeta(), r = await listar({ completo: true });
    const no = d => d && d.slice(0, 10) >= de && d.slice(0, 10) <= ate;
    const tec = new Map(), ven = new Map(), tempo = new Map();
    const etNome = new Map(m.etapas.map(e => [e.id, e.nome])), agora = agoraBR(), T = s => Date.parse(`${s}:00Z`);
    // Valor só conta depois de autorizado: orçamento em aberto ou recusado não é produção nem venda. As horas contam sempre.
    const iAut = m.etapas.findIndex(e => /:OSQ_AUTORIZACAO$/.test(e.id)), vale = o => { const p = etapa(m, o.stageId)?.papel; return !['devolvida', 'devolucao'].includes(p) && (o.campos.orcAprovado || ['pronto', 'entregue'].includes(p) || m.etapas.findIndex(e => e.id === o.stageId) > iAut); };
    for (const o of r.lista) {
      if (etapa(m, o.stageId)?.papel === 'cancelada') continue;
      const v1 = vale(o), v2 = v1 || (!o.itens.length && !['devolvida', 'devolucao'].includes(etapa(m, o.stageId)?.papel));
      if (no(o.campos.entrada)) {
        for (const s of o.servicos) { const t = tec.get(s.tecnico || o.campos.tecnico || 0) || { servicos: 0, horas: 0, valor: 0 }; if (v1) t.servicos += s.qtd; t.horas += s.inicio && s.fim ? (T(s.fim) - T(s.inicio)) / 36e5 : 0; if (v1) t.valor = R.cent(t.valor + s.qtd * s.valor); tec.set(s.tecnico || o.campos.tecnico || 0, t); }
        if (v2) for (const v of o.vendas) { const k = v.descricao, t = ven.get(k) || { qtd: 0, valor: 0, series: [] }; t.qtd += v.qtd; t.valor = R.cent(t.valor + v.qtd * v.valor - v.desconto); if (v.serie) t.series.push(v.serie); ven.set(k, t); }
        o.historico.forEach((h, i) => { const e = m.etapas.find(x => x.id === h.para); if (!e || e.fechada) return; const fim = o.historico[i + 1]?.em || agora, t = tempo.get(h.para) || { n: 0, h: 0 }; t.n++; t.h += Math.max(0, (T(fim) - T(h.em)) / 36e5); tempo.set(h.para, t); });
      }
    }
    return { tecnicos: [...tec].map(([id, t]) => ({ id, ...t, horas: R.cent(t.horas) })), vendas: [...ven].map(([nome, t]) => ({ nome, ...t })), tempo: m.etapas.filter(e => tempo.has(e.id)).map(e => ({ nome: etNome.get(e.id), n: tempo.get(e.id).n, horas: R.cent(tempo.get(e.id).h / tempo.get(e.id).n) })), cortada: r.cortada };
  }
  return { meta: carregarMeta, maiorNumero: async () => maiorNumero(await exigirMeta()), obter, listar, porSerie, criar, abrirDoFunil, salvar, mudarStatus, criarTarefa, anexar, baixar, buscarClientes: crm.buscar, detalheCliente: crm.detalhe, novoCliente: crm.criar, usuarios, produtos, comentar: anotar, emDia, ronda, relatorios, agoraBR };
}
module.exports = { createOs, paraJson };
