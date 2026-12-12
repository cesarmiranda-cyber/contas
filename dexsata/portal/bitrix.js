'use strict';
// Acesso do Portal ao Bitrix24. Só o servidor fala com o Bitrix; o navegador da parceira nunca.
// Toda função recebe a empresa (parceira) vinda da sessão e confere a quem o item pertence antes de ler ou gravar.
const IDS = require('../bitrix/ids.json');
const R = require('../lib/regras');
const FUNIL = { casos: IDS.funis['Indicações'], prazos: IDS.funis['Diligências da parceira'], faturas: IDS.funis['Faturas'], chamados: IDS.funis['Chamados'] };
const CPF = IDS.camposReaproveitados.contatoCpf;
const DEFESA = 'Defesa da empresa';
const TESES_PORTAL = ['Revisão de empréstimos', 'Agronegócio', 'Revisão de veículos', 'Revisão de imóveis', 'Exibição de documentos', 'Busca e apreensão'];
const COM_ORCAMENTO = ['Revisão de imóveis', 'Agronegócio', 'Exibição de documentos', DEFESA];
const COM_PROCEDIMENTO = ['Revisão de veículos', 'Revisão de empréstimos', 'Revisão de imóveis'];
const MARCA_PARCEIRA = '[Portal do Parceiro]', MARCA_DEXSATA = '[Para a parceira]';
const COLUNA = { 'Novo · dar ciência': 'novo', 'Em andamento': 'andamento', 'Com o advogado · validando': 'validando' };

class NaoPertence extends Error { constructor() { super('Registro não encontrado.'); this.status = 404; } }
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const dx = (c) => `UF_CRM_DX_${c}`;
const sim = (v) => v === '1' || v === 1 || v === true || v === 'Y';
const ler = (txt, padrao) => { try { const v = JSON.parse(txt || ''); return v ?? padrao; } catch { return padrao; } };
const limpo = (nome) => String(nome || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

function criar(webhook, buscar = fetch) {
  const base = String(webhook || '').replace(/\/+$/, '') + '/';
  async function chamar(metodo, params = {}) {
    if (base === '/') throw erro(503, 'A ligação com o Bitrix24 não está configurada.');
    const r = await buscar(base + metodo, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(40000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw Object.assign(erro(502, 'O Bitrix24 não respondeu como esperado. Tente de novo em instantes.'), { detalhe: `${metodo}: ${d.error || r.status} ${d.error_description || ''}` });
    return d;
  }
  async function todos(metodo, params) {
    const itens = []; let inicio = 0;
    for (let i = 0; i < 40; i++) {
      const d = await chamar(metodo, { ...params, start: inicio });
      itens.push(...(Array.isArray(d.result) ? d.result : []));
      if (d.next == null) break;
      inicio = d.next;
    }
    return itens;
  }

  // ---- dicionários (etapas e listas), renovados a cada 10 minutos ----
  let meta = null, metaEm = 0;
  async function dic() {
    if (meta && Date.now() - metaEm < 600000) return meta;
    const etapas = {};
    for (const [nome, id] of Object.entries(FUNIL)) {
      const l = await todos('crm.status.list', { filter: { ENTITY_ID: `DEAL_STAGE_${id}` }, order: { SORT: 'ASC' } });
      etapas[nome] = l.map((s) => ({ id: s.STATUS_ID, nome: s.NAME, tipo: s.SEMANTICS === 'S' ? 'G' : s.SEMANTICS === 'F' ? 'P' : 'A' }));
    }
    const listas = {};
    for (const f of await todos('crm.deal.userfield.list', { filter: { USER_TYPE_ID: 'enumeration' } })) {
      if (f.FIELD_NAME.startsWith('UF_CRM_DX_')) listas[f.FIELD_NAME] = (f.LIST || []).map((v) => ({ id: String(v.ID), nome: v.VALUE }));
    }
    meta = { etapas, listas }; metaEm = Date.now();
    return meta;
  }
  const nomeDe = (m, campo, id) => (m.listas[dx(campo)] || []).find((v) => v.id === String(id))?.nome || '';
  const idDe = (m, campo, nome) => (m.listas[dx(campo)] || []).find((v) => v.nome === nome)?.id || null;
  const etapaDe = (m, funil, id) => m.etapas[funil].find((e) => e.id === id) || { id, nome: String(id || ''), tipo: 'A' };
  const idEtapa = (m, funil, nome) => { const e = m.etapas[funil].find((x) => x.nome === nome); if (!e) throw erro(500, `Etapa ausente no Bitrix24: ${nome}`); return e.id; };

  const nomes = new Map();
  async function pessoa(id) {
    id = Number(id) || 0; if (!id) return '';
    if (!nomes.has(id)) { try { const u = (await chamar('user.get', { ID: id })).result?.[0] || {}; nomes.set(id, [u.NAME, u.LAST_NAME].filter(Boolean).join(' ')); } catch { nomes.set(id, ''); } }
    return nomes.get(id);
  }
  async function contatos(ids) {
    const mapa = new Map(); ids = [...new Set(ids.map(Number).filter(Boolean))];
    for (let i = 0; i < ids.length; i += 50) for (const c of await todos('crm.contact.list', { filter: { ID: ids.slice(i, i + 50) }, select: ['ID', 'NAME', 'LAST_NAME', CPF] })) {
      mapa.set(Number(c.ID), { nome: [c.NAME, c.LAST_NAME].filter(Boolean).join(' '), cpf: R.mascara(String(c[CPF] || '').replace(/\D/g, '')) });
    }
    return mapa;
  }

  // ---- leitura de negócios: lista SEMPRE filtrada pela empresa; abertura confere dono e funil ----
  async function listar(empresaId, funil, filtroExtra = {}) {
    const l = await todos('crm.deal.list', { filter: { CATEGORY_ID: FUNIL[funil], COMPANY_ID: Number(empresaId), ...filtroExtra }, select: ['*', 'UF_*'], order: { ID: 'DESC' } });
    return l.filter((d) => Number(d.COMPANY_ID) === Number(empresaId) && Number(d.CATEGORY_ID) === FUNIL[funil]);
  }
  async function bruto(empresaId, funil, id) {
    if (!/^\d{1,12}$/.test(String(id))) throw new NaoPertence();
    let d;
    try { d = (await chamar('crm.deal.get', { id: Number(id) })).result; } catch (e) { if (e.status === 502) throw new NaoPertence(); throw e; }
    if (!d || Number(d.COMPANY_ID) !== Number(empresaId) || Number(d.CATEGORY_ID) !== FUNIL[funil]) throw new NaoPertence();
    return d;
  }
  const mudar = (id, campos) => chamar('crm.deal.update', { id: Number(id), fields: campos });

  function lista(m, d) {   // checklist do caso, sempre completo e na ordem da tese
    const guardado = ler(d[dx('CHECKLIST')], {});
    const tese = nomeDe(m, 'TESE', d[dx('TESE')]);
    return R.checklist(tese === DEFESA ? 'defesa_empresa' : 'revisional').map((i) => ({ n: i.n, item: i.item, nome: i.nome, modelo: !!i.modelo, multiplo: !!i.multiplo, situacao: 'pendente', arquivos: [], justificativa: '', ...(guardado[i.item] || {}) }));
  }
  const publico = (c) => c.map((i) => ({ ...i, arquivos: i.arquivos.map((a) => ({ nome: a.nome, tamanho: a.tamanho, em: a.em })) }));

  async function caso(m, d, cs) {
    const e = etapaDe(m, 'casos', d.STAGE_ID), tese = nomeDe(m, 'TESE', d[dx('TESE')]), c = cs.get(Number(d.CONTACT_ID)) || { nome: '', cpf: '' }, ck = lista(m, d);
    return {
      id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, titulo: d.TITLE || '', defesa: tese === DEFESA, tese, procedimento: nomeDe(m, 'PROCED', d[dx('PROCED')]),
      origem: nomeDe(m, 'ORIGEM', d[dx('ORIGEM')]), etapa: e.nome, etapaTipo: e.tipo, cliente: c.nome, cpf: c.cpf, urgente: sim(d[dx('URGENTE')]), resumo: d[dx('RESUMO')] || '',
      criadoEm: d.DATE_CREATE || '', enviadoEm: d[dx('ENVEM')] || '', anuenciaEm: d[dx('ANUEM')] || '', distribuidoEm: d[dx('DISTEM')] || '', aceiteEm: d[dx('ACEITEEM')] || '',
      limiteProtocolo: d[dx('LIMPROT')] || '', protocoladoEm: d[dx('PROTEM')] || '', processo: d[dx('PROCESSO')] || '', tribunal: d[dx('TRIBUNAL')] || '', parteContraria: d[dx('PARTECONT')] || '',
      fase: nomeDe(m, 'FASE', d[dx('FASE')]), faseDetalhe: d[dx('FASEDET')] || '', faseEm: d[dx('FASEEM')] || '', ultimaMovimentacao: d[dx('ULTMOVEM')] || '',
      advogado: await pessoa(d[dx('ADVOGADO')]), resultado: nomeDe(m, 'RESULTADO', d[dx('RESULTADO')]), motivoEncerramento: d[dx('MOTENC')] || '',
      orcamentoValor: Number(String(d[dx('ORCVALOR')] || '').split('|')[0]) || 0, orcamentoSituacao: nomeDe(m, 'ORCSIT', d[dx('ORCSIT')]), orcamentoEm: d[dx('ORCEM')] || '',
      contra: nomeDe(m, 'CONTRA', d[dx('CONTRA')]), documentoMonitorado: d[dx('DOCMONIT')] || '', autor: d[dx('AUTOR')] || '', tipoAcao: d[dx('TIPOACAO')] || '', captadoEm: d[dx('CAPTEM')] || '',
      arEm: d[dx('AREM')] || '', prazoDefesa: d[dx('PRZDEFESA')] || '', audiencia: sim(d[dx('AUDIENCIA')]), casoOrigem: Number(d[dx('CASOORIG')]) || 0,
      docs: { total: ck.length, resolvidos: ck.filter((i) => i.situacao !== 'pendente').length },
    };
  }
  function prazo(m, d, cs, casosPorId) {
    const e = etapaDe(m, 'prazos', d.STAGE_ID), c = casosPorId.get(Number(d[dx('CASO')])) || {};
    const anexos = ler(d[dx('TENTATIVAS')], {});
    return {
      id: Number(d.ID), titulo: d.TITLE || '', casoId: Number(d[dx('CASO')]) || 0, cliente: c.cliente || '', numeroCaso: c.numero || '', advogado: c.advogado || '',
      etapa: e.nome, coluna: COLUNA[e.nome] || 'baixado', criadoEm: d.DATE_CREATE || '', pedido: d[dx('PEDIDO')] || '',
      itens: [].concat(d[dx('ITENS')] || []).filter(Boolean).map((nome, i) => ({ n: i + 1, nome, arquivo: (anexos.itens || {})[i + 1]?.nome || '' })),
      vence: d[dx('VENCE')] || '', fatal: d[dx('PRZFATAL')] || '', cienciaEm: d[dx('CIENCIAEM')] || '', cienciaPor: d[dx('CIENCIAPOR')] || '',
      conclusao: nomeDe(m, 'CONCLUSAO', d[dx('CONCLUSAO')]), motivoBaixa: nomeDe(m, 'MOTBAIXA', d[dx('MOTBAIXA')]), tentativas: anexos.tentativas || [], informacoes: d[dx('INFOHIST')] || '',
      riscoEm: d[dx('RISCOEM')] || '', decisao: nomeDe(m, 'DECISAO', d[dx('DECISAO')]), orientacao: d[dx('ORIENT')] || '', recusas: Number(d[dx('RECUSAS')]) || 0, maisPrazo: d[dx('MAISPRAZO')] || '',
    };
  }

  // ---- Drive: pasta única por CPF, subpasta por caso; a parceira nunca recebe link do Drive ----
  async function subpasta(pai, nome) {
    nome = limpo(nome);
    const ja = (await chamar('disk.folder.getchildren', { id: pai, filter: { NAME: nome } })).result || [];
    const achada = ja.find((f) => f.NAME === nome && String(f.TYPE) === 'folder');
    return Number(achada ? achada.ID : (await chamar('disk.folder.addsubfolder', { id: pai, data: { NAME: nome } })).result.ID);
  }
  async function pastaDoCaso(d, sub) {
    let raiz = Number(d[dx('PASTA')]) || 0;
    if (!raiz) {
      let dono;
      if (Number(d.CONTACT_ID)) { const c = (await chamar('crm.contact.get', { id: Number(d.CONTACT_ID) })).result || {}; dono = `${String(c[CPF] || '').replace(/\D/g, '') || 'sem-cpf'} - ${[c.NAME, c.LAST_NAME].filter(Boolean).join(' ')}`; }
      else dono = `Empresa ${d.COMPANY_ID}`;
      raiz = await subpasta(await subpasta(IDS.drive.Clientes, dono), d[dx('NUMERO')] || `Caso ${d.ID}`);
      await mudar(d.ID, { [dx('PASTA')]: raiz });
    }
    return subpasta(raiz, sub);
  }
  async function enviarArquivo(pasta, nome, base64) {
    const r = (await chamar('disk.folder.uploadfile', { id: pasta, data: { NAME: limpo(nome) }, fileContent: [limpo(nome), base64], generateUniqueName: true })).result;
    return { id: Number(r.ID), nome: r.NAME, tamanho: Number(r.SIZE) || 0, em: new Date().toISOString() };
  }
  async function baixar(arquivoId) {
    const f = (await chamar('disk.file.get', { id: Number(arquivoId) })).result;
    const r = await buscar(f.DOWNLOAD_URL, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw erro(502, 'Não foi possível baixar o arquivo.');
    return { nome: f.NAME, bytes: Buffer.from(await r.arrayBuffer()) };
  }

  // ---- conversa (linha do tempo): a parceira só vê o que ela escreveu e o que a DEXSATA marcou para ela ----
  async function conversa(id) {
    const l = await todos('crm.timeline.comment.list', { filter: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal' }, select: ['ID', 'CREATED', 'COMMENT', 'AUTHOR_ID'], order: { ID: 'ASC' } });
    const saida = [];
    for (const c of l) {
      const t = String(c.COMMENT || '');
      if (t.startsWith(MARCA_PARCEIRA)) { const [cab, ...resto] = t.slice(MARCA_PARCEIRA.length).split('\n'); saida.push({ de: 'parceira', quem: cab.trim(), texto: resto.join('\n').trim(), quando: c.CREATED }); }
      else if (t.startsWith(MARCA_DEXSATA)) saida.push({ de: 'dexsata', quem: (await pessoa(c.AUTHOR_ID)) || 'DEXSATA', texto: t.slice(MARCA_DEXSATA.length).trim(), quando: c.CREATED });
    }
    return saida;
  }
  const comentar = (id, autor, texto) => chamar('crm.timeline.comment.add', { fields: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal', COMMENT: `${MARCA_PARCEIRA} ${autor}\n${texto}` } });

  const api = {
    FUNIL, TESES_PORTAL, COM_ORCAMENTO, COM_PROCEDIMENTO, DEFESA,
    async opcoes() { const m = await dic(); return { teses: TESES_PORTAL, comOrcamento: COM_ORCAMENTO, comProcedimento: COM_PROCEDIMENTO, procedimentos: (m.listas[dx('PROCED')] || []).map((v) => v.nome), motivosBaixa: (m.listas[dx('MOTBAIXA')] || []).map((v) => v.nome), destinos: (m.listas[dx('DESTINO')] || []).map((v) => v.nome) }; },

    async empresa(id) {
      const d = (await chamar('crm.company.get', { id: Number(id) })).result;
      return { id: Number(d.ID), nome: d.TITLE || '', codigo: d[dx('CODIGO')] || '', cnpj: R.mascara(String(d.UF_CRM_CNPJ || '').replace(/\D/g, '')),
        monitorados: [].concat(d[dx('DOCSMONIT')] || []).filter(Boolean).map((t) => { const [tipo, doc, nome, papel] = String(t).split('|'); return { tipo, documento: R.mascara(doc || ''), nome: nome || '', papel: papel || '' }; }) };
    },
    async incluirMonitorado(empresaId, m) {
      const d = (await chamar('crm.company.get', { id: Number(empresaId) })).result;
      const atuais = [].concat(d[dx('DOCSMONIT')] || []).filter(Boolean);
      if (atuais.some((t) => String(t).split('|')[1] === m.documento)) throw erro(409, 'Este documento já é monitorado.');
      if (atuais.length >= 20) throw erro(400, 'Limite de 20 documentos monitorados.');
      await chamar('crm.company.update', { id: Number(empresaId), fields: { [dx('DOCSMONIT')]: [...atuais, [m.tipo, m.documento, m.nome, m.papel].join('|')] } });
    },

    async casos(empresaId) {
      const m = await dic(), l = await listar(empresaId, 'casos'), cs = await contatos(l.map((d) => d.CONTACT_ID));
      return Promise.all(l.map((d) => caso(m, d, cs)));
    },
    async resumoCaso(empresaId, id) { const m = await dic(), d = await bruto(empresaId, 'casos', id); return { id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, defesa: nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA }; },
    async caso(empresaId, id) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), cid = Number(d.ID);
      const [cs, irmaos, brutosPrazos, observacoes] = await Promise.all([contatos([d.CONTACT_ID]),
        Number(d.CONTACT_ID) ? listar(empresaId, 'casos', { CONTACT_ID: Number(d.CONTACT_ID) }) : [], listar(empresaId, 'prazos', { [dx('CASO')]: cid }), conversa(cid)]);
      const c = await caso(m, d, cs), casosPorId = new Map([[c.id, c]]);
      return { ...c, checklist: publico(lista(m, d)), outros: irmaos.filter((x) => Number(x.ID) !== cid).map((x) => ({ id: Number(x.ID), numero: x[dx('NUMERO')] || `#${x.ID}`, tese: nomeDe(m, 'TESE', x[dx('TESE')]), etapa: etapaDe(m, 'casos', x.STAGE_ID).nome, etapaTipo: etapaDe(m, 'casos', x.STAGE_ID).tipo })),
        prazos: brutosPrazos.map((p) => prazo(m, p, cs, casosPorId)), observacoes };
    },

    // O aviso de "cliente já cadastrado" só considera casos da PRÓPRIA parceira: nada sobre outras empresas é revelado.
    async cpfNaCarteira(empresaId, cpf) {
      const cont = (await chamar('crm.contact.list', { filter: { [CPF]: cpf }, select: ['ID', 'NAME', 'LAST_NAME'] })).result || [];
      if (!cont[0]) return { existe: false };
      const m = await dic(), l = await listar(empresaId, 'casos', { CONTACT_ID: Number(cont[0].ID) });
      if (!l.length) return { existe: false };
      return { existe: true, nome: [cont[0].NAME, cont[0].LAST_NAME].filter(Boolean).join(' '), casos: l.map((d) => ({ numero: d[dx('NUMERO')] || `#${d.ID}`, tese: nomeDe(m, 'TESE', d[dx('TESE')]), etapa: etapaDe(m, 'casos', d.STAGE_ID).nome })) };
    },

    async criarIndicacao(empresaId, autor, dados) {
      const m = await dic();
      let contato = 0;
      if (dados.casoOrigem) contato = Number((await bruto(empresaId, 'casos', dados.casoOrigem)).CONTACT_ID) || 0;
      else {
        const achados = (await chamar('crm.contact.list', { filter: { [CPF]: dados.cpf }, select: ['ID'] })).result || [];
        contato = achados[0] ? Number(achados[0].ID) : 0;
        if (!contato) { const p = dados.nome.split(/\s+/); contato = Number((await chamar('crm.contact.add', { fields: { NAME: p[0], LAST_NAME: p.slice(1).join(' '), [CPF]: dados.cpf, PHONE: [{ VALUE: dados.telefone, VALUE_TYPE: 'MOBILE' }], OPENED: 'Y' } })).result); }
      }
      const campos = {
        TITLE: `${dados.nome} — ${dados.tese}`, CATEGORY_ID: FUNIL.casos, STAGE_ID: idEtapa(m, 'casos', 'Rascunho'), COMPANY_ID: Number(empresaId), CONTACT_ID: contato, OPENED: 'Y',
        [dx('TESE')]: idDe(m, 'TESE', dados.tese), [dx('PROCED')]: idDe(m, 'PROCED', dados.procedimento), [dx('ORIGEM')]: idDe(m, 'ORIGEM', dados.casoOrigem ? 'Indicação incidental' : 'Indicação'),
        [dx('URGENTE')]: dados.urgente ? 1 : 0, [dx('RESUMO')]: dados.resumo, [dx('ENVPOR')]: autor, [dx('CASOORIG')]: dados.casoOrigem || '',
        [dx('ORCSIT')]: idDe(m, 'ORCSIT', COM_ORCAMENTO.includes(dados.tese) ? 'Aguardando' : 'Não se aplica'),
      };
      return this._numerar(Number((await chamar('crm.deal.add', { fields: campos })).result));
    },
    async _numerar(id) { const numero = `SOL-${new Date().getFullYear()}-${String(id).padStart(4, '0')}`; await mudar(id, { [dx('NUMERO')]: numero }); return { id, numero }; },

    async editarRascunho(empresaId, id, dados) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id);
      if (etapaDe(m, 'casos', d.STAGE_ID).nome !== 'Rascunho') throw erro(409, 'Só é possível alterar enquanto for rascunho.');
      await mudar(id, { [dx('RESUMO')]: dados.resumo, [dx('URGENTE')]: dados.urgente ? 1 : 0 });
    },

    // ---- documentos do checklist ----
    async _item(empresaId, id, item) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), ck = lista(m, d), i = ck.find((x) => x.item === item);
      if (!i) throw erro(400, 'Documento desconhecido.');
      const e = etapaDe(m, 'casos', d.STAGE_ID).nome;
      return { m, d, ck, i, editavel: ['Rascunho', 'Devolvida · complementar documentos', 'Aprovado · enviar documentos'].includes(e) };
    },
    async _gravar(d, ck) { const g = {}; for (const i of ck) if (i.situacao !== 'pendente') g[i.item] = { situacao: i.situacao, arquivos: i.arquivos, justificativa: i.justificativa }; await mudar(d.ID, { [dx('CHECKLIST')]: JSON.stringify(g) }); },
    async anexar(empresaId, id, item, nome, base64) {
      const { d, ck, i, editavel } = await this._item(empresaId, id, item);
      if (!editavel) throw erro(409, 'Este caso não aceita documentos nesta etapa.');
      if (!d[dx('NUMERO')]) d[dx('NUMERO')] = `SOL-${new Date().getFullYear()}-${String(d.ID).padStart(4, '0')}`;
      const arq = await enviarArquivo(await pastaDoCaso(d, 'Pedido da parceira'), `${String(i.n).padStart(2, '0')} - ${nome}`, base64);
      i.arquivos = i.multiplo ? [...i.arquivos, arq].slice(-10) : [arq]; i.situacao = 'enviado'; i.justificativa = '';
      await this._gravar(d, ck);
      return publico(ck);
    },
    async naoSeAplica(empresaId, id, item, justificativa) {
      const { d, ck, i, editavel } = await this._item(empresaId, id, item);
      if (!editavel) throw erro(409, 'Este caso não aceita alterações nesta etapa.');
      if (justificativa === null) { i.situacao = 'pendente'; i.arquivos = []; i.justificativa = ''; }
      else { i.situacao = 'nao_aplica'; i.arquivos = []; i.justificativa = justificativa; }
      await this._gravar(d, ck);
      return publico(ck);
    },
    async baixarDocumento(empresaId, id, item, n) {
      const { i } = await this._item(empresaId, id, item), a = i.arquivos[Number(n) || 0];
      if (!a) throw new NaoPertence();
      return baixar(a.id);
    },

    // ---- envio e ações de etapa ----
    async enviarIndicacao(empresaId, id, quando) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), ck = lista(m, d);
      if (etapaDe(m, 'casos', d.STAGE_ID).nome !== 'Rascunho') throw erro(409, 'Esta indicação já foi enviada.');
      const falta = ck.filter((i) => i.situacao === 'pendente').length;
      if (falta) throw erro(400, `Faltam ${falta} documentos: anexe o PDF ou marque "Não se aplica" com justificativa.`);
      const defesa = nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA;
      await mudar(id, { STAGE_ID: idEtapa(m, 'casos', defesa ? 'Aguardando precificação' : 'Aguardando anuência do cliente'), [dx('ENVEM')]: quando, [dx('ACEITESEM')]: defesa ? '' : quando, [dx('ANURESP')]: defesa ? '' : idDe(m, 'ANURESP', 'Sem resposta') });
    },
    async criarDefesa(empresaId, autor, dados) {
      const m = await dic();
      const campos = {
        TITLE: `Defesa · ${dados.processo} — ${dados.autor}`, CATEGORY_ID: FUNIL.casos, STAGE_ID: idEtapa(m, 'casos', 'Rascunho'), COMPANY_ID: Number(empresaId), OPENED: 'Y',
        [dx('TESE')]: idDe(m, 'TESE', DEFESA), [dx('ORIGEM')]: idDe(m, 'ORIGEM', 'Defesa manual'), [dx('CAPTFORMA')]: idDe(m, 'CAPTFORMA', 'Pedido manual'), [dx('CONTRA')]: idDe(m, 'CONTRA', dados.contra),
        [dx('PROCESSO')]: dados.processo, [dx('TRIBUNAL')]: dados.tribunal, [dx('AUTOR')]: dados.autor, [dx('TIPOACAO')]: dados.tipoAcao, [dx('AREM')]: dados.ar, [dx('PRZDEFESA')]: dados.ar ? R.somaUteis(dados.ar, 15) : '',
        [dx('AUDIENCIA')]: dados.audiencia ? 1 : 0, [dx('RESUMO')]: dados.resumo, [dx('URGENTE')]: 1, [dx('ENVPOR')]: autor, [dx('ORCSIT')]: idDe(m, 'ORCSIT', 'Aguardando'),
      };
      return this._numerar(Number((await chamar('crm.deal.add', { fields: campos })).result));
    },
    // Cada ação só vale a partir das etapas certas; fora delas é recusada.
    async acaoCaso(empresaId, id, acao, quando) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), e = etapaDe(m, 'casos', d.STAGE_ID).nome, defesa = nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA;
      const regras = {
        'enviar-defesa': { de: ['Captado · novo'], para: 'Aguardando precificação', so: 'defesa', campos: { [dx('ENVEM')]: quando } },
        'nao-reconheco': { de: ['Captado · novo'], para: 'Não reconheço', so: 'defesa' },
        arquivar: { de: ['Captado · novo'], para: 'Arquivado', so: 'defesa' },
        reabrir: { de: ['Arquivado', 'Não reconheço'], para: 'Captado · novo', so: 'defesa' },
        'aprovar-orcamento': { de: ['Orçamento para aprovar'], para: defesa ? 'Aprovado · enviar documentos' : 'Aguardando distribuição', campos: { [dx('ORCSIT')]: idDe(m, 'ORCSIT', 'Aprovado') } },
        'recusar-orcamento': { de: ['Orçamento para aprovar'], para: 'Orçamento recusado', campos: { [dx('ORCSIT')]: idDe(m, 'ORCSIT', 'Recusado') } },
        'documentos-enviados': { de: ['Aprovado · enviar documentos', 'Devolvida · complementar documentos'], para: defesa ? 'Aguardando distribuição' : 'Com o advogado · conferência', docs: true },
        cancelar: { de: ['Rascunho'], para: 'Cancelada' },
      };
      const r = regras[acao];
      if (!r) throw erro(400, 'Ação inválida.');
      if ((r.so === 'defesa' && !defesa) || !r.de.includes(e)) throw erro(409, 'Esta ação não está disponível na situação atual do caso.');
      if (r.docs) { const falta = lista(m, d).filter((i) => i.situacao === 'pendente').length; if (falta) throw erro(400, `Faltam ${falta} documentos: anexe o PDF ou marque "Não se aplica" com justificativa.`); }
      await mudar(id, { STAGE_ID: idEtapa(m, 'casos', r.para), ...(r.campos || {}) });
      return { etapa: r.para, numero: d[dx('NUMERO')] || `#${d.ID}` };
    },

    async observar(empresaId, id, autor, texto) { await bruto(empresaId, 'casos', id); await comentar(id, autor, texto); return conversa(id); },

    // ---- prazos e diligências ----
    async prazos(empresaId) {
      const m = await dic(), [l, cs] = await Promise.all([listar(empresaId, 'prazos'), this.casos(empresaId)]), porId = new Map(cs.map((c) => [c.id, c]));
      return l.map((d) => prazo(m, d, null, porId));
    },
    async _prazo(empresaId, id, colunas) {
      const m = await dic(), d = await bruto(empresaId, 'prazos', id), col = COLUNA[etapaDe(m, 'prazos', d.STAGE_ID).nome] || 'baixado';
      if (colunas && !colunas.includes(col)) throw erro(409, 'Esta ação não está disponível na situação atual do prazo.');
      return { m, d, extra: ler(d[dx('TENTATIVAS')], {}) };
    },
    async ciencia(empresaId, id, autor, quando) { const { m } = await this._prazo(empresaId, id, ['novo']); await mudar(id, { STAGE_ID: idEtapa(m, 'prazos', 'Em andamento'), [dx('CIENCIAEM')]: quando, [dx('CIENCIAPOR')]: autor }); },
    async movimentar(empresaId, id, autor, texto) { await this._prazo(empresaId, id, ['andamento']); await comentar(id, autor, texto); },
    async anexarPrazo(empresaId, id, n, nome, base64) {
      const { d, extra } = await this._prazo(empresaId, id, ['andamento']);
      const itens = [].concat(d[dx('ITENS')] || []).filter(Boolean);
      if (!itens[n - 1]) throw erro(400, 'Item desconhecido.');
      const c = await bruto(empresaId, 'casos', d[dx('CASO')]);
      extra.itens = { ...(extra.itens || {}), [n]: await enviarArquivo(await pastaDoCaso(c, 'Retornos da parceira'), nome, base64) };
      await mudar(id, { [dx('TENTATIVAS')]: JSON.stringify(extra) });
    },
    async entregar(empresaId, id) {
      const { m, d, extra } = await this._prazo(empresaId, id, ['andamento']);
      const itens = [].concat(d[dx('ITENS')] || []).filter(Boolean), falta = itens.filter((_, i) => !(extra.itens || {})[i + 1]).length;
      if (falta) throw erro(400, `Faltam ${falta} documentos pedidos pelo advogado.`);
      await mudar(id, { STAGE_ID: idEtapa(m, 'prazos', 'Com o advogado · validando'), [dx('CONCLUSAO')]: idDe(m, 'CONCLUSAO', 'Entrega dos documentos'), [dx('DECISAO')]: idDe(m, 'DECISAO', 'Pendente') });
    },
    async pedirBaixa(empresaId, id, autor, quando, p) {
      const { m, extra } = await this._prazo(empresaId, id, ['andamento']);
      extra.tentativas = p.tentativas;
      await mudar(id, { STAGE_ID: idEtapa(m, 'prazos', 'Com o advogado · validando'), [dx('CONCLUSAO')]: idDe(m, 'CONCLUSAO', 'Pedido de baixa'), [dx('MOTBAIXA')]: idDe(m, 'MOTBAIXA', p.motivo),
        [dx('TENTATIVAS')]: JSON.stringify(extra), [dx('INFOHIST')]: p.informacoes, [dx('RISCOEM')]: quando, [dx('RISCOPOR')]: autor, [dx('DECISAO')]: idDe(m, 'DECISAO', 'Pendente') });
    },
    async maisPrazo(empresaId, id, autor, texto) { await this._prazo(empresaId, id, ['novo', 'andamento']); await mudar(id, { [dx('MAISPRAZO')]: `${autor}: ${texto}` }); },

    // ---- faturas ----
    async faturas(empresaId) {
      const m = await dic();
      return (await listar(empresaId, 'faturas')).map((d) => { const e = etapaDe(m, 'faturas', d.STAGE_ID); return { id: Number(d.ID), titulo: d.TITLE || '', etapa: e.nome, etapaTipo: e.tipo, valor: Number(d.OPPORTUNITY || 0), tipo: nomeDe(m, 'FATTIPO', d[dx('FATTIPO')]),
        competencia: d[dx('COMPET')] || '', vencimento: d[dx('VENCE')] || '', pagoEm: d[dx('PAGOEM')] || '', valorPago: Number(String(d[dx('VLPAGO')] || '').split('|')[0]) || 0, boleto: /^https:\/\//.test(d[dx('BOLETO')] || '') ? d[dx('BOLETO')] : '', pix: d[dx('PIX')] || '' }; })
        .filter((f) => f.tipo !== 'Parcela de acordo');
    },

    // ---- chamados ----
    async chamados(empresaId) {
      const m = await dic();
      return Promise.all((await listar(empresaId, 'chamados')).map(async (d) => { const e = etapaDe(m, 'chamados', d.STAGE_ID); return { id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, assunto: d.TITLE || '', destino: nomeDe(m, 'DESTINO', d[dx('DESTINO')]), casoId: Number(d[dx('CASO')]) || 0,
        abertoEm: d.DATE_CREATE || '', abertoPor: d[dx('ABERTOPOR')] || '', primeiraResposta: d[dx('RESP1EM')] || '', responsavel: await pessoa(d[dx('RESPPOR')]), etapa: e.nome, etapaTipo: e.tipo }; }));
    },
    async abrirChamado(empresaId, autor, p) {
      const m = await dic();
      if (p.casoId) await bruto(empresaId, 'casos', p.casoId);
      const id = Number((await chamar('crm.deal.add', { fields: { TITLE: p.assunto, CATEGORY_ID: FUNIL.chamados, STAGE_ID: idEtapa(m, 'chamados', 'Aberto'), COMPANY_ID: Number(empresaId), OPENED: 'Y', [dx('DESTINO')]: idDe(m, 'DESTINO', p.destino), [dx('CASO')]: p.casoId || '', [dx('ABERTOPOR')]: autor } })).result);
      const numero = `CH-${String(id).padStart(4, '0')}`;
      await mudar(id, { [dx('NUMERO')]: numero });
      await comentar(id, autor, p.mensagem);
      return { id, numero };
    },
    async conversaChamado(empresaId, id) { await bruto(empresaId, 'chamados', id); return conversa(id); },
    async responderChamado(empresaId, id, autor, texto) {
      const m = await dic(), d = await bruto(empresaId, 'chamados', id), e = etapaDe(m, 'chamados', d.STAGE_ID);
      if (e.tipo !== 'A') throw erro(409, 'Este chamado já foi encerrado. Abra um novo.');
      await comentar(id, autor, texto);
      if (e.nome !== 'Aberto') await mudar(id, { STAGE_ID: idEtapa(m, 'chamados', 'Aberto') });
      return conversa(id);
    },

    // ---- materiais (modelos e guias) ----
    async materiais() { return ((await chamar('disk.folder.getchildren', { id: IDS.drive['Materiais do portal'] })).result || []).filter((f) => String(f.TYPE) === 'file').map((f) => ({ id: Number(f.ID), nome: f.NAME, tamanho: Number(f.SIZE) || 0 })); },
    async baixarMaterial(id) { if (!(await this.materiais()).some((f) => f.id === Number(id))) throw new NaoPertence(); return baixar(id); },
    chamar,
  };
  return api;
}

module.exports = { criar, NaoPertence, FUNIL, MARCA_DEXSATA, MARCA_PARCEIRA, DEFESA };
