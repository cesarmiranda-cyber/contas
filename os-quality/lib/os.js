'use strict';
const { CAMPOS, POR_KEY } = require('./campos');
const { lerSpa, limpo } = require('./setup');
const R = require('./regras');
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
  const sujar = () => cache.clear();

  async function carregarMeta(forcar) {
    if (meta && !forcar && Date.now() - metaEm < 60000) return meta;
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
      const papel = sem === 'S' ? 'entregue' : code === 'OSQ_CANCELADA' || /^cancelad/i.test(e.name) ? 'cancelada' : code === 'OSQ_PRONTO' || (!sem && /^pronto/i.test(e.name)) ? 'pronto' : sem === 'F' ? 'devolvida' : '';
      return { id: /^DT/.test(e.statusId) ? e.statusId : `DT${spa}_${s.cat.id}:${e.statusId}`, nome: e.name, cor: /^#?[0-9a-f]{6}$/i.test(e.color || '') ? '#' + e.color.replace('#', '') : '#8A8FB5', fechada: !!sem, papel };
    });
    const portal = eu ? eu.data.portal : meta.portal;
    meta = { typeId: s.typeId, catId: s.cat.id, nome, uf, enumId, enumNome, etapas, faltam, portal, amount: s.tipo.isLinkWithProductsEnabled === true || s.tipo.isLinkWithProductsEnabled === 'Y' };
    metaEm = Date.now();
    return meta;
  }
  async function exigirMeta() {
    const m = await carregarMeta();
    if (m.faltam.length) throw erro(503, `O SPA ainda não está preparado: faltam ${m.faltam.length} campos. Um administrador precisa abrir Configurações → Preparar SPA.`);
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

  async function listar({ q = '', completo = false, fresco = false } = {}) {
    const m = await exigirMeta(), nq = norm(q), chave = `${nq}|${completo}`, c = cache.get(chave);
    if (c && !fresco && Date.now() - c.em < 15000) return c.v;
    const select = completo ? ['*'] : ['id', 'stageId', 'contactId', 'companyId', 'assignedById', 'createdTime', 'movedTime', 'updatedTime', ...CAMPOS.filter(x => x.tipo !== 'file' && !PESADOS.has(x.key)).map(x => m.nome[x.key])];
    const r = await vibe.post(`/v1/items/${spa}/search`, { select, sort: '-id', limit: MAX, ...(nq ? { filter: { [m.nome.busca]: { $contains: nq } } } : {}) }, { timeout: 60000 });
    const ruins = [];
    const lista = (r.data || []).flatMap(it => { try { return [ler(m, it, completo)]; } catch { ruins.push(it.id); return []; } });
    const v = { lista, cortada: !!r.meta?.hasMore || (r.data || []).length >= MAX, ruins };
    if (cache.size > 50) cache.clear();
    cache.set(chave, { em: Date.now(), v });
    return v;
  }

  // OS anteriores com exatamente esta série (entrada, venda ou casco).
  async function porSerie(serie, menos = 0) {
    const s = norm(serie); if (s.length < 3) return [];
    const { lista } = await listar({ q: s });
    return lista.filter(o => o.id !== +menos).filter(o => [o.campos.series, o.campos.seriesVendidas, o.campos.cascos].join('\n').split('\n').some(x => norm(x) === s))
      .map(o => ({ id: o.id, numero: o.campos.numero || o.id, cliente: o.campos.clienteNome, entrada: o.campos.entrada, garantiaAte: o.campos.garantiaAte, stageId: o.stageId, vendida: String(o.campos.seriesVendidas || '').split('\n').some(x => norm(x) === s) }));
  }
  async function marcarRetorno(os) {
    const achou = [];
    for (const s of R.seriesDe(os).slice(0, 60)) achou.push(...await porSerie(s, os.id));
    os.campos.retorno = achou.length > 0;
  }

  const comentar = (id, comment) => vibe.post('/v1/timelines', { entityType: `DYNAMIC_${spa}`, entityId: Number(id), comment }).catch(e => console.error(`linha do tempo OS ${id}: ${e.message}`));
  const etapa = (m, id) => m.etapas.find(e => e.id === id);
  function entrarNaEtapa(m, os, para, quem, em) {
    const e = etapa(m, para), hist = [...os.historico, { de: os.stageId === para && !os.historico.length ? '' : (os.historico.at(-1)?.para || os.stageId), para, nome: e?.nome || para, em, por: quem.nome, porId: quem.id }].slice(-200);
    os.campos.statusDesde = em;
    if (e?.papel === 'pronto' && !os.campos.pronto) os.campos.pronto = em;
    if (e?.papel === 'entregue' && !os.campos.saida) os.campos.saida = em;
    return hist;
  }

  // Sequência própria: o ID do card no Bitrix pula números. Reservar e gravar acontecem dentro da mesma trava.
  async function maiorNumero(m) {
    const r = (await vibe.post(`/v1/items/${spa}/search`, { select: ['id', m.nome.numero], sort: `-${m.nome.numero}`, limit: 1 })).data?.[0];
    return Math.max(Number(config.dados.ultimaOs) || 0, Number(r?.[m.nome.numero]) || 0);
  }
  const comNumero = (m, os, fn) => trava('numero', async () => {
    const n = await maiorNumero(m) + 1; os.campos.numero = n;
    const r = await fn(); config.dados.ultimaOs = n; config.gravar(); return r;
  });

  async function criar(b, u) {
    const m = await exigirMeta();
    const chave = String(b.chave || ''); if (!/^[a-z0-9-]{16,40}$/i.test(chave)) throw erro(400, 'Pedido sem identificador. Recarregue a página.');
    return trava(`nova:${chave}`, async () => {
      const vazia = { campos: Object.fromEntries(CAMPOS.filter(c => c.tipo !== 'file').map(c => [c.key, ''])), itens: [], servicos: [], pecas: [], vendas: [], historico: [], assignedById: +u.id || 0, contactId: 0, companyId: 0 };
      Object.assign(vazia.campos, { prioridade: 'Normal', entrada: agoraBR(), statusPgto: 'Pendente', garantiaDias: 90 });
      // Quem abre a OS preenche tudo que o papel permite.
      const os = { ...vazia, ...R.mesclar(vazia, b, u.papel) };
      if (!os.campos.clienteNome) throw erro(400, 'Informe o cliente.');
      if (!os.itens.length && !os.vendas.length) throw erro(400, 'Inclua pelo menos um item de entrada ou uma venda.');
      if (!os.campos.entrada) os.campos.entrada = agoraBR();
      R.calcular(os);
      // Se uma tentativa anterior chegou a gravar (queda de rede), continua nela em vez de duplicar.
      const xmlId = `osq-${chave}`;
      const ja = (await vibe.post(`/v1/items/${spa}/search`, { filter: { xmlId }, select: ['id', 'stageId', m.nome.numero], limit: 1 })).data?.[0];
      const inicial = m.etapas.find(e => !e.fechada); if (!inicial) throw erro(503, 'O funil não tem etapa inicial.');
      os.stageId = ja?.stageId || inicial.id;
      const hist = entrarNaEtapa(m, os, os.stageId, u, agoraBR());
      if (ja) os.campos.numero = Number(ja[m.nome.numero]);
      const id = ja ? Number(ja.id) : await comNumero(m, os, async () => Number((await vibe.post(`/v1/items/${spa}`, { ...gravar(m, R.calcular(os), hist), xmlId, categoryId: m.catId, stageId: os.stageId })).data.id));
      os.id = id;
      await marcarRetorno(os).catch(e => console.error(`retorno OS ${id}: ${e.message}`));
      R.calcular(os);
      await vibe.patch(`/v1/items/${spa}/${id}`, gravar(m, os, hist));
      sujar();
      if (!ja) await comentar(id, `OS ${os.campos.numero} aberta por ${u.nome}.`);
      return obter(id);
    });
  }

  async function salvar(id, b, u) {
    const m = await exigirMeta();
    return trava(String(id), async () => {
      const atual = ler(m, await bruto(id), true);
      if (b.versao && b.versao !== atual.versao) throw erro(409, 'Outra pessoa alterou esta OS enquanto você editava. Recarregue para ver a versão atual.');
      const e = etapa(m, atual.stageId);
      if (e?.papel === 'cancelada') throw erro(409, 'Esta OS está cancelada e não pode ser alterada.');
      const os = { ...atual, ...R.mesclar(atual, b, u.papel) };
      if (!os.campos.clienteNome) throw erro(400, 'Informe o cliente.');
      if (os.campos.orcAprovado && !atual.campos.orcAprovado) { if (!os.campos.orcData) os.campos.orcData = agoraBR(); if (!os.campos.orcPor) throw erro(400, 'Informe quem aprovou o orçamento.'); }
      R.calcular(os);
      if (R.seriesDe(os).join() !== R.seriesDe(atual).join()) await marcarRetorno(os);
      const grava = () => vibe.patch(`/v1/items/${spa}/${id}`, gravar(m, R.calcular(os), atual.historico, atual));
      await (os.campos.numero ? grava() : comNumero(m, os, grava));
      sujar();
      if (os.campos.orcAprovado !== atual.campos.orcAprovado) await comentar(id, os.campos.orcAprovado ? `Orçamento aprovado por ${os.campos.orcPor} (registrado por ${u.nome}).` : `Aprovação do orçamento desfeita por ${u.nome}.`);
      return obter(id);
    });
  }

  async function mudarStatus(id, { stageId, motivo }, u) {
    const m = await exigirMeta(), e = etapa(m, stageId);
    if (!e) throw erro(400, 'Status inexistente. Recarregue a página.');
    if (e.papel === 'cancelada') { if (!R.pode(u.papel, 'cancelar')) throw erro(403, 'Só o administrador cancela uma OS.'); motivo = txt(motivo, 500); if (motivo.length < 5) throw erro(400, 'Descreva o motivo do cancelamento.'); }
    return trava(String(id), async () => {
      const os = ler(m, await bruto(id), true);
      if (os.stageId === stageId) return os;
      const antes = etapa(m, os.stageId);
      if (antes?.papel === 'cancelada' && u.papel !== 'admin') throw erro(403, 'Só o administrador reabre uma OS cancelada.');
      const hist = entrarNaEtapa(m, os, stageId, u, agoraBR());
      if (e.papel === 'cancelada') os.campos.motivoCancel = motivo;
      R.calcular(os);
      const grava = () => vibe.patch(`/v1/items/${spa}/${id}`, { ...gravar(m, R.calcular(os), hist), stageId });
      await (os.campos.numero ? grava() : comNumero(m, os, grava));
      sujar();
      await comentar(id, `Status: ${antes?.nome || os.stageId} → ${e.nome}, por ${u.nome}.${motivo ? ` Motivo: ${txt(motivo, 500)}` : ''}`);
      let aviso = '';
      if (e.papel === 'pronto') aviso = await tarefaPronto(os).then(() => '', err => `Status alterado, mas a tarefa de aviso ao cliente não foi criada: ${err.message}`);
      return { ...await obter(id), aviso };
    });
  }

  const vinculo = id => [`T${spa.toString(16)}_${id}`];
  const link = (m, id) => `https://${m.portal}/crm/type/${spa}/details/${id}/`;
  async function tarefaPronto(os) {
    if (!config.dados.tarefaPronto || !os.assignedById) return;
    const m = await exigirMeta(), x = `osq-pronto-${os.id}`;
    if ((await vibe.get(`/v1/tasks?filter[xmlId]=${x}&limit=1`)).data?.length) return;
    await vibe.post('/v1/tasks', { title: `Avisar cliente: OS ${os.campos.numero || os.id} pronta (${txt(os.campos.clienteNome, 80)})`, responsibleId: os.assignedById, description: `Telefone: ${os.campos.telefone || 'não informado'}\n${link(m, os.id)}`, xmlId: x, ufCrmTask: vinculo(os.id) });
  }
  async function criarTarefa(id, b, u) {
    const m = await exigirMeta(), os = await obter(id), resp = Number(b.responsavel);
    if (!(await usuarios()).some(x => x.id === resp)) throw erro(400, 'Escolha quem vai executar.');
    const titulo = txt(b.titulo, 200); if (titulo.length < 3) throw erro(400, 'Dê um título para a tarefa.');
    const prazo = b.prazo ? R.campo(POR_KEY.entrada, b.prazo) : '';
    const corpo = [txt(b.descricao, 4000), `OS ${os.campos.numero || os.id} · ${os.campos.clienteNome}`, os.campos.veiculo && `Veículo: ${os.campos.veiculo}`, os.campos.itensTxt, os.campos.defeito && `Defeito: ${os.campos.defeito}`, link(m, os.id), `Criada por ${u.nome}`].filter(Boolean).join('\n\n');
    const t = (await vibe.post('/v1/tasks', { title: titulo, responsibleId: resp, description: corpo, ...(prazo ? { deadline: isoBR(prazo) } : {}), priority: ['Alta', 'Urgente'].includes(os.campos.prioridade) ? 2 : 1, ufCrmTask: vinculo(id) })).data;
    const tid = Number(t.id ?? t.task?.id);
    await comentar(id, `Tarefa "${titulo}" criada por ${u.nome}.`);
    return { id: tid, url: `https://${m.portal}/company/personal/user/${resp}/tasks/task/view/${tid}/` };
  }

  // ----- arquivos -----
  const campoArq = k => { const c = POR_KEY[k]; if (!c || c.tipo !== 'file') throw erro(400, 'Campo de arquivo inválido.'); return c; };
  async function anexar(id, key, { nome, base64 }, u) {
    const c = campoArq(key), m = await exigirMeta();
    if (!R.pode(u.papel, c.secao)) throw erro(403, 'Seu perfil não anexa arquivos nesta seção.');
    nome = txt(nome, 120).replace(/[\\/:*?"<>|]/g, '_'); if (!/\.(jpe?g|png|webp|heic|pdf|gif)$/i.test(nome)) throw erro(400, 'Envie imagem ou PDF.');
    if (typeof base64 !== 'string' || !base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw erro(400, 'Arquivo inválido.');
    if (base64.length > 14e6) throw erro(413, 'Arquivo acima de 10 MB.');
    return trava(String(id), async () => {
      const os = ler(m, await bruto(id), true), tinha = os.arquivos[key].map(a => a.id);
      if (etapa(m, os.stageId)?.papel === 'cancelada') throw erro(409, 'Esta OS está cancelada.');
      if (tinha.length >= 30) throw erro(400, 'Limite de 30 arquivos por seção.');
      if (!tinha.length) await vibe.post(`/v1/items/${spa}/${id}/files/${m.nome[key]}`, { fileName: nome, fileContent: base64 }, { timeout: 90000 });
      else await vibe.patch(`/v1/items/${spa}/${id}`, { [m.uf[key]]: [...tinha.map(x => ({ id: x })), [nome, base64]] }, { timeout: 90000 });
      const depois = await obter(id), ids = depois.arquivos[key].map(a => a.id);
      if (ids.length !== tinha.length + 1 || tinha.some(x => !ids.includes(x))) { console.error(`anexo OS ${id} ${key}: antes ${tinha}, depois ${ids}`); throw erro(502, 'O Bitrix não confirmou o anexo como esperado. Confira os arquivos no card antes de reenviar.'); }
      sujar();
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
  const nomePessoa = c => [c.name, c.lastName].filter(Boolean).join(' ') || `Contato ${c.id}`;
  const primeiro = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x?.value ?? x?.VALUE ?? x)).filter(Boolean);
  async function buscarClientes(q) {
    q = txt(q, 80); if (q.length < 2) return [];
    const dig = q.replace(/\D/g, ''), porFone = dig.length >= 8 && !/[a-z]/i.test(q);
    const vazio = () => ({ data: [] });
    let cs, es;
    if (porFone) {
      const f = dig.length <= 11 ? `+55${dig}` : `+${dig}`, d = (await vibe.post('/v1/duplicates/find', { type: 'phone', values: [f, dig] })).data || {};
      const ids = k => [...new Set((d[k] || d[k.toUpperCase()] || d[k + 's'] || []).map(x => Number(x?.id ?? x)))].slice(0, 10);
      [cs, es] = await Promise.all([ids('contact').length ? vibe.post('/v1/contacts/search', { filter: { id: ids('contact') }, limit: 10 }) : vazio(), (ids('company').length || (d.companies || []).length) ? vibe.post('/v1/companies/search', { filter: { id: ids('company').length ? ids('company') : d.companies }, limit: 10 }) : vazio()]);
    } else {
      const [a, ...resto] = q.split(/\s+/);
      const [n, s, e] = await Promise.all([
        vibe.post('/v1/contacts/search', { filter: { name: { $contains: a }, ...(resto.length ? { lastName: { $contains: resto.join(' ') } } : {}) }, limit: 10 }),
        vibe.post('/v1/contacts/search', { filter: { [resto.length ? 'name' : 'lastName']: { $contains: q } }, limit: 10 }),
        vibe.post('/v1/companies/search', { filter: { title: { $contains: q } }, limit: 10 })]);
      cs = { data: [...new Map([...n.data, ...s.data].map(x => [x.id, x])).values()] }; es = e;
    }
    return [...es.data.map(e => ({ tipo: 'company', id: Number(e.id), nome: e.title, telefone: primeiro(e.phone)[0] || '', email: primeiro(e.email)[0] || '' })),
      ...cs.data.map(c => ({ tipo: 'contact', id: Number(c.id), nome: nomePessoa(c), telefone: primeiro(c.phone)[0] || '', email: primeiro(c.email)[0] || '' }))].slice(0, 15);
  }
  // Dados que já estão no CRM para não redigitar. Requisitos/endereço podem não existir: faltar não impede a OS.
  async function detalheCliente(tipo, id) {
    if (!['contact', 'company'].includes(tipo) || !/^\d{1,12}$/.test(id)) throw erro(400, 'Cliente inválido.');
    const et = tipo === 'contact' ? 3 : 4, d = (await vibe.get(`/v1/${tipo === 'contact' ? 'contacts' : 'companies'}/${id}`)).data;
    const r = { tipo, id: +id, nome: tipo === 'contact' ? nomePessoa(d) : d.title, telefone: primeiro(d.phone)[0] || '', telefone2: primeiro(d.phone)[1] || '', email: primeiro(d.email)[0] || '', cpfCnpj: '' };
    try {
      const rq = (await vibe.get(`/v1/requisites?filter[entityTypeId]=${et}&filter[entityId]=${id}&limit=1`)).data?.[0];
      if (rq) {
        r.cpfCnpj = rq.rqCnpj || rq.rqCpf || rq.rqInn || '';
        const a = (await vibe.get(`/v1/addresses?filter[entityTypeId]=8&filter[entityId]=${rq.id}&limit=1`)).data?.[0];
        if (a) Object.assign(r, { endRua: a.address1 || '', endBairro: a.address2 || a.region || '', endCidade: a.city || '', endUf: a.province || '', endCep: a.postalCode || '' });
      }
    } catch (e) { console.error(`requisitos ${tipo} ${id}: ${e.message}`); }
    const ant = (await listar()).lista.filter(o => (tipo === 'contact' ? o.contactId : o.companyId) === +id);
    r.anteriores = ant.slice(0, 5).map(o => ({ id: o.id, numero: o.campos.numero || o.id, entrada: o.campos.entrada, itens: o.campos.itensTxt }));
    const ult = ant[0]?.campos;
    if (ult) for (const k of ['cpfCnpj', 'endRua', 'endNumero', 'endBairro', 'endCidade', 'endUf', 'endCep', 'contatoResp', 'telefone2', 'email', 'telefone']) if (!r[k] && ult[k]) r[k] = ult[k];
    return r;
  }
  async function novoCliente(b) {
    const nome = txt(b.nome, 200), fone = txt(b.telefone, 40), email = txt(b.email, 120);
    if (nome.length < 2) throw erro(400, 'Informe o nome do cliente.');
    const extra = { ...(fone ? { phone: fone } : {}), ...(email ? { email } : {}), opened: true };
    if (b.tipo === 'company') return { tipo: 'company', id: Number((await vibe.post('/v1/companies', { title: nome, ...extra })).data.id) };
    const [n, ...s] = nome.split(/\s+/);
    return { tipo: 'contact', id: Number((await vibe.post('/v1/contacts', { name: n.slice(0, 50), lastName: s.join(' ').slice(0, 50), ...extra })).data.id) };
  }
  async function usuarios() {
    if (usuariosCache && Date.now() - usuariosCache.em < 300000) return usuariosCache.v;
    const v = (await vibe.get('/v1/users?filter[active]=true&limit=500')).data.map(x => ({ id: Number(x.id), nome: [x.name, x.lastName].filter(Boolean).join(' ') || x.email || `Usuário ${x.id}` })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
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
        const e = etapa(m, o.stageId), desde = o.campos.statusDesde || o.movida, dias = (agora - Date.parse(`${desde}:00-03:00`)) / 864e5;
        if (!config.dados.alertaParada || !e || e.fechada || !(dias >= config.dados.diasParada) || !o.assignedById) continue;
        const chave = `${o.id}|${desde}`; if (config.dados.avisadas[o.id] === chave) continue;
        await vibe.post('/v1/notifications', { userId: o.assignedById, message: `OS ${o.campos.numero} (${txt(o.campos.clienteNome, 80)}) está há ${Math.floor(dias)} dias em "${e.nome}". ${link(m, o.id)}` });
        config.dados.avisadas[o.id] = chave; config.gravar(); avisos++;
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
    for (const o of r.lista) {
      if (etapa(m, o.stageId)?.papel === 'cancelada') continue;
      if (no(o.campos.entrada)) {
        for (const s of o.servicos) { const t = tec.get(s.tecnico || o.campos.tecnico || 0) || { servicos: 0, horas: 0, valor: 0 }; t.servicos += s.qtd; t.horas += s.inicio && s.fim ? (T(s.fim) - T(s.inicio)) / 36e5 : 0; t.valor = R.cent(t.valor + s.qtd * s.valor); tec.set(s.tecnico || o.campos.tecnico || 0, t); }
        for (const v of o.vendas) { const k = v.descricao, t = ven.get(k) || { qtd: 0, valor: 0, series: [] }; t.qtd += v.qtd; t.valor = R.cent(t.valor + v.qtd * v.valor - v.desconto); if (v.serie) t.series.push(v.serie); ven.set(k, t); }
        o.historico.forEach((h, i) => { const e = m.etapas.find(x => x.id === h.para); if (!e || e.fechada) return; const fim = o.historico[i + 1]?.em || agora, t = tempo.get(h.para) || { n: 0, h: 0 }; t.n++; t.h += Math.max(0, (T(fim) - T(h.em)) / 36e5); tempo.set(h.para, t); });
      }
    }
    return { tecnicos: [...tec].map(([id, t]) => ({ id, ...t, horas: R.cent(t.horas) })), vendas: [...ven].map(([nome, t]) => ({ nome, ...t })), tempo: m.etapas.filter(e => tempo.has(e.id)).map(e => ({ nome: etNome.get(e.id), n: tempo.get(e.id).n, horas: R.cent(tempo.get(e.id).h / tempo.get(e.id).n) })), cortada: r.cortada };
  }
  return { meta: carregarMeta, maiorNumero: async () => maiorNumero(await exigirMeta()), obter, listar, porSerie, criar, salvar, mudarStatus, criarTarefa, anexar, baixar, buscarClientes, detalheCliente, novoCliente, usuarios, produtos, ronda, relatorios, agoraBR };
}
module.exports = { createOs, paraJson };
