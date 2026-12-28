'use strict';
// Solicitações do BK = negócios do funil 18 do Bitrix24. Kanban espelho, tipos de serviço (campo múltiplo), prazos por tipo, documentos,
// checklist de verificação por tipo (bloqueia a mudança de etapa), vínculo com empresa/contato e campos da unidade no formulário do negócio.
const path = require('path');
const B = require('./bk');
const MOD = require('./bkModelos'), N = require('./iaNegocios');

const CAT = 18, COD_TIPO_ANTIGO = 'UF_CRM_1795613816', COD_PEDIR = 'UF_CRM_1795615183';
const LICENCA = [['sim', 'Sim'], ['nao', 'Não'], ['pendente', 'Pendente']];
// Campos criados no Bitrix24 (negócios). Nome do campo → UF_CRM_<nome>.
const DEFS = [
  { k: 'tipo', nome: 'BK_TIPO_SERV', rotulo: 'Tipo de Serviço', tipo: 'enumeration', multiplo: true },
  { k: 'prazos', nome: 'BK_PRAZOS', rotulo: 'Prazos por tipo de serviço', tipo: 'string', settings: { ROWS: 5 } },
  { k: 'docData', nome: 'BK_DOCS_DATA', rotulo: 'Data da solicitação de documentos', tipo: 'date' },
  { k: 'receb', nome: 'BK_DOCS_RECEB', rotulo: 'Documentos Recebidos', tipo: 'file', multiplo: true },
  { k: 'nutri', nome: 'BK_DOCS_NUTRI', rotulo: 'Documentos elaborados pela Nutrimix', tipo: 'file', multiplo: true },
  { k: 'bkn', nome: 'BK_BKN', rotulo: 'BKN da unidade', tipo: 'string' },
  { k: 'unidade', nome: 'BK_UNIDADE', rotulo: 'Unidade', tipo: 'string' },
  { k: 'cnpj', nome: 'BK_CNPJ', rotulo: 'CNPJ da unidade', tipo: 'string' },
  { k: 'endereco', nome: 'BK_ENDERECO', rotulo: 'Endereço da unidade', tipo: 'string' },
  { k: 'cep', nome: 'BK_CEP', rotulo: 'CEP da unidade', tipo: 'string' },
  { k: 'cidade', nome: 'BK_CIDADE', rotulo: 'Cidade da unidade', tipo: 'string' },
  { k: 'uf', nome: 'BK_UF', rotulo: 'UF da unidade', tipo: 'string' },
  { k: 'licenca', nome: 'BK_LICENCA', rotulo: 'Licença sanitária', tipo: 'enumeration', lista: LICENCA.map(x => x[1]) },
  { k: 'licVal', nome: 'BK_LIC_VALIDADE', rotulo: 'Validade da licença sanitária', tipo: 'date' },
  { k: 'necRt', nome: 'BK_NECESSITA_RT', rotulo: 'Necessita de RT', tipo: 'enumeration', lista: LICENCA.map(x => x[1]) },
  { k: 'rtNome', nome: 'BK_RT_NOME', rotulo: 'Responsável técnico', tipo: 'string' },
  { k: 'rtCrn', nome: 'BK_RT_CRN', rotulo: 'CRN do RT', tipo: 'string' },
  { k: 'rtVal', nome: 'BK_RT_VALIDADE', rotulo: 'Validade do RT', tipo: 'date' },
  { k: 'rtAnt', nome: 'BK_RT_ANTERIOR', rotulo: 'RT anterior', tipo: 'string' },
  { k: 'virada', nome: 'BK_PREV_VIRADA', rotulo: 'Previsão de virada do RT', tipo: 'date' },
];
DEFS.push({ k: 'ncheck', nome: 'BK_CHECK_NC', rotulo: 'Itens não conformes (motivo)', tipo: 'string', settings: { ROWS: 4 } });
const CHECK = { k: 'check', nome: 'BK_CHECK', rotulo: 'Checklist de verificação', tipo: 'enumeration', multiplo: true };
const OBSOLETOS = ['BK_DOCS_SOLIC', 'BK_DOCS_SOLIC_A'];   // primeira versão dos documentos: substituída por Tipo de Serviço + "Pedir a"
const UF = k => 'UF_CRM_' + [...DEFS, CHECK].find(x => x.k === k).nome;
const SECOES = [
  { name: 'bk_unidade', title: 'Unidade BK', campos: ['bkn', 'unidade', 'cnpj', 'endereco', 'cep', 'cidade', 'uf', 'licenca', 'licVal', 'necRt', 'rtNome', 'rtCrn', 'rtVal', 'rtAnt', 'virada'] },
  { name: 'bk_docs', title: 'Documentos', campos: ['docData', 'receb', 'nutri'] },
  { name: 'bk_check', title: 'Checklist de verificação', campos: ['check', 'ncheck'] },
];
// Dados da unidade que andam junto com o negócio (app ⇄ Bitrix24).
const SYNC = [
  { k: 'bkn', get: u => u.bkn, set: (u, v) => { u.bkn = String(v).replace(/\s+/g, ''); } }, { k: 'unidade', get: u => u.nome, set: (u, v) => { u.nome = v; } },
  { k: 'cnpj', get: u => u.cnpj, set: (u, v) => { u.cnpj = v.replace(/\D/g, '').slice(0, 14); }, norm: v => String(v || '').replace(/\D/g, '') },
  { k: 'endereco', get: u => u.endereco, set: (u, v) => { u.endereco = v; } }, { k: 'cep', get: u => u.cep, set: (u, v) => { u.cep = v.replace(/\D/g, '').slice(0, 8); }, norm: v => String(v || '').replace(/\D/g, '') },
  { k: 'cidade', get: u => u.cidade, set: (u, v) => { u.cidade = v; } }, { k: 'uf', get: u => u.uf, set: (u, v) => { u.uf = v.toUpperCase().slice(0, 2); }, norm: v => String(v || '').toUpperCase() },
  { k: 'licenca', get: u => u.licenca, set: (u, v) => { u.licenca = v; }, enumer: true }, { k: 'licVal', get: u => u.licencaValidade, set: (u, v) => { u.licencaValidade = v; }, data: true },
  { k: 'necRt', get: u => u.necessitaRt, set: (u, v) => { u.necessitaRt = v; }, enumer: true },
  { k: 'rtNome', get: u => u.rt.nome, set: (u, v) => { u.rt.nome = v; } }, { k: 'rtCrn', get: u => u.rt.crn, set: (u, v) => { u.rt.crn = v; } }, { k: 'rtVal', get: u => u.rt.validade, set: (u, v) => { u.rt.validade = v; }, data: true },
  { k: 'rtAnt', get: u => u.rt.anterior, set: (u, v) => { u.rt.anterior = v; } }, { k: 'virada', get: u => u.previsaoVirada, set: (u, v) => { u.previsaoVirada = v; }, data: true },
];
// Modelo de checklist de verificação (etapa Verificação de documentação), por tipo de serviço. O administrador pode alterar em Configurações.
const CHECKLIST_PADRAO = {
  'Licença sanitária': ['Está dentro da validade?', 'Razão social conforme CNPJ'],
  ASO: ['Foi feito em data não superior a um ano'],
  'Declaração sanitária': ['Foi feita em data não superior a um ano', 'Consta exame parasitológico', 'Consta exame coprocultura'],
  PGR: ['Está dentro da validade'], PCMSO: ['Está dentro da validade'], AVCB: ['Está dentro da validade'],
  'Reciclagem óleo': ['Consta data não superior a um mês'], 'Limpeza caixa de água': ['Consta data não superior a seis meses'], Dedetização: ['Está dentro da validade'], 'Limpeza exaustão': ['Consta data não superior a quatro meses'],
  'Treinamento de boas práticas': ['Já foi aplicado', 'Certificados já foram gerados'],
  'Registro de limpeza': ['Consta data não superior a um mês', 'Está correto e preenchido por completo'],
  'Registro de temperatura': ['Preenchido por completo', 'Temperatura dentro dos parâmetros da legislação sanitária'],
  'Calibração de termômetro': ['Consta data não superior a um ano'], 'Registro de manutenção': ['Consta equipamentos ou estruturas que foram alvo da manutenção'],
  Defesa: ['Contempla todos os pontos indicados em ficha de procedimentos', 'Está datada e assinada'],
  'Visita técnica': ['Foi feito relatório', 'Consta data e horas de duração da visita'],
  'Licenciamento ambiental': ['Atende aos requisitos de licenciamento da ZAMP', 'Está dentro dos parâmetros da legislação ambiental'],
  'Parecer técnico': ['Consta referências ou legislação a respeito do tema tratado'],
};
const nrm = x => String(x == null ? '' : x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const digitos = v => String(v || '').replace(/\D/g, '');
const asArr = v => (Array.isArray(v) ? v : v ? [v] : []).map(String).filter(x => x && x !== '0');
const bknDe = t => (/BKN\s*[:#\-]?\s*(\d{1,6})/i.exec(String(t || '')) || [])[1] || '';
const dia = v => String(v || '').slice(0, 10);
const brData = iso => (iso ? iso.split('-').reverse().join('/') : '');
const isoData = t => { const s = String(t || '').trim(), a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), b = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); return a ? s : b ? `${b[3]}-${b[2]}-${b[1]}` : ''; };
const bad = (m, s = 400) => Object.assign(new Error(m), { status: s });
const need = (c, m, s) => { if (!c) throw bad(m, s); };

function createSolic({ bitrix, bx, funil, cnpjApi, store, getD, save, hoje, dupBkn, ator, dir, ia }) {
  const dirModelos = path.join(dir || '.', 'modelos-bk');
  const d = () => getD();
  const ligado = () => { need(bx && bitrix.enabled, 'Conecte o webhook do Bitrix24 primeiro.'); };
  let metaCache = { at: 0 };
  async function meta(force) {
    if (!force && Date.now() - metaCache.at < 5 * 60 * 1000) return metaCache.v;
    const f = (await bitrix.call('crm.deal.fields', {})).result || {}, itens = c => ((f[c] || {}).items || []).map(i => ({ id: String(i.ID), nome: String(i.VALUE) }));
    const tem = c => !!f[c], tipoCod = tem(UF('tipo')) ? UF('tipo') : COD_TIPO_ANTIGO;
    metaCache = { at: Date.now(), v: { tem, itens, tipoCod, tipoMultiplo: !!(f[tipoCod] || {}).isMultiple, tipos: itens(tipoCod), faltam: DEFS.filter(x => !tem('UF_CRM_' + x.nome)).map(x => x.rotulo), docsProntos: ['docData', 'receb', 'nutri'].every(k => tem(UF(k))), checkPronto: tem(UF('check')), unidadeProntos: SYNC.every(s => tem(UF(s.k))) } };
    return metaCache.v;
  }
  const arqs = (v, host) => (Array.isArray(v) ? v : v ? [v] : []).map(a => (a && typeof a === 'object' ? { id: String(a.id || a.ID || ''), url: a.showUrl ? (/^https?:/.test(a.showUrl) ? a.showUrl : `https://${host}${a.showUrl}`) : '' } : { id: String(a), url: '' })).filter(a => a.id);
  const indices = () => ({ porBkn: new Map(d().unidades.map(u => [digitos(u.bkn), u])), porEmp: d().unidades.reduce((m, u) => { if (u.empresaBitrixId) (m.get(u.empresaBitrixId) || m.set(u.empresaBitrixId, []).get(u.empresaBitrixId)).push(u); return m; }, new Map()) });
  const unidadeDe = (x, ix) => { const k = digitos(x[UF('bkn')]) || bknDe(x.TITLE); if (k && ix.porBkn.has(k)) return ix.porBkn.get(k); const l = ix.porEmp.get(String(x.COMPANY_ID || '')); return l && l.length === 1 ? l[0] : null; };

  // ---- prazos por tipo (texto "Tipo: dd/mm/aaaa", uma linha por tipo) e checklist (opções "Tipo › item" marcadas) ----
  const lerPrazos = txt => { const o = {}; for (const l of String(txt || '').split(/\r?\n/)) { const m = /^(.+?)\s*[:=]\s*(\S+)\s*$/.exec(l); if (m && isoData(m[2])) o[m[1].trim()] = isoData(m[2]); } return o; };
  const escreverPrazos = o => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}: ${brData(v)}`).join('\n');
  const chaveItem = (tipo, item) => `${tipo} › ${item}`;
  const modelos = () => d().checklists || CHECKLIST_PADRAO;
  const lerNC = txt => { const o = {}; for (const l of String(txt || '').split(/\r?\n/)) { const i = l.indexOf(' :: '); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 4).trim(); } return o; };
  const escreverNC = o => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k} :: ${v}`).join('\n');
  function checklistDe(x, tiposNomes, m) {
    const marcados = new Set(asArr(x[UF('check')])), opcId = new Map(m.itens(UF('check')).map(o => [o.nome, o.id])), prazos = lerPrazos(x[UF('prazos')]), nc = lerNC(x[UF('ncheck')]), docs = docsPorTipo(String(x.ID)), grupos = [];
    for (const t of tiposNomes) {
      const itens = (modelos()[t] || []).map(item => { const chave = chaveItem(t, item), id = opcId.get(chave), motivo = nc[chave] || ''; return { chave, nome: item, feito: !!(id && marcados.has(id)) && !motivo, nc: motivo }; });
      grupos.push({ tipo: t, prazo: prazos[t] || '', semModelo: !itens.length, itens, docs: docs[t] || 0 });
    }
    const todos = grupos.flatMap(g => g.itens), pend = todos.filter(i => !i.feito);
    return { grupos, total: todos.length, feitos: todos.length - pend.length, pendentes: pend.length, naoConformes: todos.filter(i => i.nc).length, semModelo: grupos.filter(g => g.semModelo).map(g => g.tipo) };
  }
  const docsPorTipo = id => { const o = {}; for (const a of (d().docsArquivos || {})[id] || []) if (a.campo === 'recebidos' && a.tipo) o[a.tipo] = (o[a.tipo] || 0) + 1; return o; };
  const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const prazosPadrao = () => d().prazosPadrao || {};
  const completaPrazos = (x, tiposNomes, base) => { const atual = lerPrazos(x[UF('prazos')]); let mudou = false; for (const t of tiposNomes) if (!atual[t] && prazosPadrao()[t]) { atual[t] = somaDias(base, prazosPadrao()[t]); mudou = true; } return mudou ? atual : null; };
  const prazoVencido = (g, h) => g.some(x => x.prazo && x.prazo < h);

  // ---- nomes dos vínculos "Pedir a" (C_<contato> / CO_<empresa>) ----
  async function nomesPedir(deals, emp) {
    const refs = new Set(deals.flatMap(x => asArr(x[COD_PEDIR]))), cIds = [...refs].filter(r => /^C_\d+$/.test(r)).map(r => r.slice(2)), nomes = new Map();
    if (cIds.length) { try { for (const c of (await bitrix.call('crm.contact.list', { filter: { ID: cIds }, select: ['ID', 'NAME', 'LAST_NAME'] })).result || []) nomes.set('C_' + c.ID, [c.NAME, c.LAST_NAME].filter(Boolean).join(' ') || `Contato ${c.ID}`); } catch { /* opcional */ } }
    for (const e of emp) nomes.set('CO_' + e.id, e.nome); return nomes;
  }
  // ---- unidade ⇄ campos do negócio: quem mudou desde a última sincronização vence; se os dois mudaram, vale o Bitrix24 ----
  const valorDeal = (s, x, m) => { const v = x[UF(s.k)]; if (s.enumer) { const o = m.itens(UF(s.k)).find(i => i.id === String(v || '')); const par = o && LICENCA.find(l => l[1] === o.nome); return par ? par[0] : ''; } if (s.data) return dia(v); return String(v == null ? '' : v).trim(); };
  const paraDeal = (s, v, m) => { if (s.enumer) { const nome = (LICENCA.find(l => l[0] === v) || [])[1], o = m.itens(UF(s.k)).find(i => i.nome === nome); return o ? o.id : ''; } return v || ''; };
  async function sincronizarUnidades(deals, m, ix) {
    if (!m.unidadeProntos) return { unidades: 0, negocios: 0 };
    const snaps = (d().solSnap ||= {}); let nu = 0, nn = 0;
    for (const x of deals) {
      const u = unidadeDe(x, ix); if (!u) continue; const sid = String(x.ID), snap = snaps[sid] || null, novoSnap = {}, push = {}; let mudouU = false;
      for (const s of SYNC) {
        const nm = s.norm || (v => String(v == null ? '' : v).trim()), dv = nm(valorDeal(s, x, m)), uv = nm(s.get(u)), sv = snap ? snap[s.k] : undefined; let fin = uv;
        if (sv === undefined) { if (dv && !uv) { s.set(u, valorDeal(s, x, m)); mudouU = true; fin = dv; } else if (uv && dv !== uv) { push[UF(s.k)] = paraDeal(s, s.get(u), m); } }   // 1ª vez: o app é a base; o Bitrix24 só completa o que falta
        else { const dMudou = dv !== sv, uMudou = uv !== sv; if (dMudou && dv !== uv) { s.set(u, valorDeal(s, x, m)); mudouU = true; fin = dv; } else if (uMudou && !dMudou && dv !== uv) push[UF(s.k)] = paraDeal(s, s.get(u), m); }
        novoSnap[s.k] = (s.norm || nm)(fin);
      }
      if (Object.keys(push).length) { try { await bitrix.call('crm.deal.update', { id: sid, fields: push }); nn++; } catch (e) { store.log('erro', `BK: não consegui atualizar o negócio ${sid}: ${e.message}`); continue; } }
      if (mudouU) nu++; snaps[sid] = novoSnap;
    }
    if (nu || nn || Object.keys(snaps).length) save(); return { unidades: nu, negocios: nn };
  }

  // ---- Kanban ----
  async function kanban() {
    ligado(); if (d().checklists === undefined) { try { await salvarChecklists(CHECKLIST_PADRAO); } catch (e) { store.log('erro', `BK: não consegui publicar o checklist padrão no Bitrix24: ${e.message}`); } }
    let m = await meta(); if (m.faltam.length && m.faltam.every(f => f === 'Itens não conformes (motivo)') && !d().tentouAuto) { d().tentouAuto = true; save(); try { await preparar({ simular: false }); m = await meta(true); } catch (e) { store.log('erro', `BK: não consegui criar o campo de itens não conformes: ${e.message}`); } }
    const sel = [m.tipoCod, COD_PEDIR, ...DEFS.map(x => 'UF_CRM_' + x.nome), UF('check'), 'DATE_CREATE', 'DATE_MODIFY', 'CONTACT_ID', 'ASSIGNED_BY_ID'];
    const [est, deals0, emp] = await Promise.all([funil.estagios(CAT, true), funil.negocios(CAT, sel), bx.listar()]), ix = indices(), h = hoje();
    for (const x of deals0) { const un = unidadeDe(x, ix); if (un && /^Neg[oó]cio\s*#?\d*$/i.test(String(x.TITLE || '').trim())) { const t = `BKN ${un.bkn} — ${un.nome}`.slice(0, 250); try { await bitrix.call('crm.deal.update', { id: x.ID, fields: { TITLE: t } }); x.TITLE = t; } catch { /* mantém */ } } }   // negócio com título genérico ganha BKN e nome da unidade
    const sinc = await sincronizarUnidades(deals0, m, ix), deals = deals0, nomeTipo = new Map(m.tipos.map(t => [t.id, t.nome])), pe = new Map(emp.map(e => [e.id, e])), pedirNomes = await nomesPedir(deals, emp);
    const iVerif = est.findIndex(e => /verf?i+c/.test(nrm(e.nome))), idxEtapa = new Map(est.map((e, i) => [e.id, i]));
    const cards = deals.map(x => {
      const un = unidadeDe(x, ix), tipos = asArr(x[m.tipoCod]), tiposNomes = tipos.map(t => nomeTipo.get(t) || t), e = pe.get(String(x.COMPANY_ID || '')), ck = checklistDe(x, tiposNomes, m), prazos = lerPrazos(x[UF('prazos')]);
      const apos = iVerif >= 0 && (idxEtapa.get(x.STAGE_ID) || 0) >= iVerif && !/LOSE$/.test(x.STAGE_ID), docsPed = asArr(x[COD_PEDIR]);
      return { id: String(x.ID), titulo: x.TITLE || `Negócio ${x.ID}`, etapa: x.STAGE_ID, bkn: bknDe(x.TITLE) || digitos(x[UF('bkn')]) || (un ? digitos(un.bkn) : ''), criado: dia(x.DATE_CREATE), url: `https://${bx.host()}/crm/deal/details/${x.ID}/`,
        unidade: un ? { id: un.id, bkn: un.bkn, nome: un.nome, cidade: un.cidade, uf: un.uf, rt: un.rt.nome, cnpj: un.cnpj } : null, empresa: Number(x.COMPANY_ID) ? { id: String(x.COMPANY_ID), nome: e ? e.nome : `Empresa ${x.COMPANY_ID}`, cnpj: e ? e.cnpj : '' } : null, contatoId: Number(x.CONTACT_ID) ? String(x.CONTACT_ID) : '',
        tipos, tiposNomes, prazos, prazoVencido: tiposNomes.some(t => prazos[t] && prazos[t] < h && !/WON$|LOSE$/.test(x.STAGE_ID)), checklist: ck, checklistPendente: apos && ck.pendentes > 0,
        pedir: docsPed.map(r => ({ ref: r, nome: pedirNomes.get(r) || r })), docs: m.docsProntos ? { data: dia(x[UF('docData')]), recebidos: arqs(x[UF('receb')], bx.host()), nutrimix: arqs(x[UF('nutri')], bx.host()), nomes: (d().docsArquivos || {})[String(x.ID)] || [] } : null,
        semEmpresa: !Number(x.COMPANY_ID), semTipo: !tipos.length, semUnidade: !un, responsavelId: String(x.ASSIGNED_BY_ID || ''), modificado: dia(x.DATE_MODIFY), arquivada: /WON$|LOSE$/.test(x.STAGE_ID) && dia(x.DATE_MODIFY) < somaDias(h, -30), gerados: (d().gerados || []).filter(g => g.negocio === String(x.ID)).slice(-20).reverse() };
    }).sort((a, b) => (Number(b.semEmpresa || b.semTipo) - Number(a.semEmpresa || a.semTipo)) || Number(b.id) - Number(a.id));
    return { etapas: est.map(e => ({ id: e.id, nome: e.nome, tom: /WON$/.test(e.id) ? 'ok' : /LOSE$/.test(e.id) ? 'n' : '', verificacao: /verf?i+c/.test(nrm(e.nome)), levantamento: nrm(e.nome).includes('levantamento'), envio: nrm(e.nome).includes('envio') })), tipos: m.tipos, prazosPadrao: prazosPadrao(), multiplo: m.tipoMultiplo, campos: { prontos: !m.faltam.length, faltam: m.faltam, docs: m.docsProntos, check: m.checkPronto, novoTipo: m.tipoCod !== COD_TIPO_ANTIGO }, checklists: modelos(), cards,
      resumo: { arquivadas: cards.filter(c => c.arquivada).length, total: cards.length, semEmpresa: cards.filter(c => c.semEmpresa).length, semTipo: cards.filter(c => c.semTipo).length, semUnidade: cards.filter(c => c.semUnidade).length, checklistPendente: cards.filter(c => c.checklistPendente).length, prazoVencido: cards.filter(c => c.prazoVencido).length }, sinc };
  }
  const negocio = async id => { const x = (await bitrix.call('crm.deal.get', { id })).result; need(x && String(x.CATEGORY_ID) === String(CAT), 'Negócio não encontrado no funil BK.', 404); return x; };
  const comentario = async (id, texto) => { try { await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: id, ENTITY_TYPE: 'deal', COMMENT: texto } }); } catch { /* opcional */ } };

  // ---- preparar o Bitrix24: campos, migração do tipo antigo, formulário do funil 18 ----
  async function preparar({ simular }) {
    ligado(); const lista = (await bitrix.call('crm.deal.userfield.list', {})).result || [], tem = new Map(lista.map(f => [f.FIELD_NAME, f])), antigo = tem.get(COD_TIPO_ANTIGO);
    const criar = DEFS.filter(x => !tem.has('UF_CRM_' + x.nome)), obsoletos = OBSOLETOS.filter(n => tem.has('UF_CRM_' + n));
    const cfg = (await bitrix.call('crm.item.details.configuration.get', { entityTypeId: 2, scope: 'C', extras: { dealCategoryId: CAT } })).result || [];
    if (simular) return { simulacao: true, criar: criar.map(x => x.rotulo), remover: obsoletos, formulario: 'Reorganiza o formulário do funil 18 (Tipo de Serviço, Prazos, Unidade BK, Documentos, Checklist)' };
    const criados = []; d().formBackup ||= cfg;
    for (const c of criar) {
      const lst = c.k === 'tipo' ? ((antigo && antigo.LIST) || []).map(i => i.VALUE) : c.lista;
      await bitrix.call('crm.deal.userfield.add', { fields: { FIELD_NAME: c.nome, USER_TYPE_ID: c.tipo, XML_ID: c.nome, EDIT_FORM_LABEL: { br: c.rotulo, en: c.rotulo }, LIST_COLUMN_LABEL: { br: c.rotulo, en: c.rotulo }, LIST_FILTER_LABEL: { br: c.rotulo, en: c.rotulo }, SHOW_IN_LIST: 'Y', EDIT_IN_LIST: 'Y', MULTIPLE: c.multiplo ? 'Y' : 'N',
        ...(lst ? { LIST: lst.map((v, i) => ({ VALUE: v, SORT: (i + 1) * 10, DEF: 'N' })) } : {}), ...(c.settings ? { SETTINGS: c.settings } : {}) } }); criados.push(c.rotulo);
    }
    const removidos = []; for (const n of obsoletos) { try { await bitrix.call('crm.deal.userfield.delete', { id: tem.get('UF_CRM_' + n).ID }); removidos.push(n); } catch { /* mantém */ } }
    metaCache = { at: 0 }; const m = await meta(true), migrados = await migrarTipos(m), formulario = await formularioFunil(cfg, m); save();
    store.log('bk', `Funil BK preparado: ${criados.length} campo(s) criado(s), ${migrados} negócio(s) migrado(s) para Tipo de Serviço`); return { criados, removidos, migrados, formulario };
  }
  async function migrarTipos(m) {   // copia o tipo do campo antigo (valor único) para o novo campo múltiplo
    if (m.tipoCod !== UF('tipo')) return 0; const antigo = ((await bitrix.call('crm.deal.fields', {})).result || {})[COD_TIPO_ANTIGO] || {}, nomeAntigo = new Map((antigo.items || []).map(i => [String(i.ID), String(i.VALUE)])), novo = new Map(m.tipos.map(t => [t.nome, t.id]));
    let n = 0; for (const x of await funil.negocios(CAT, [COD_TIPO_ANTIGO, UF('tipo')])) { const a = asArr(x[COD_TIPO_ANTIGO]); if (!a.length || asArr(x[UF('tipo')]).length) continue; const ids = a.map(i => novo.get(nomeAntigo.get(i))).filter(Boolean); if (ids.length) { await bitrix.call('crm.deal.update', { id: x.ID, fields: { [UF('tipo')]: ids } }); n++; } } return n;
  }
  async function formularioFunil(cfg, m) {
    const secs = JSON.parse(JSON.stringify(cfg)), main = secs.find(s => s.name === 'main') || secs[0]; if (!main) return 'formulário não encontrado';
    const el = n => ({ name: n, optionFlags: '0' }), tem = n => secs.some(s => (s.elements || []).some(e => e.name === n));
    main.elements = (main.elements || []).filter(e => e.name !== COD_TIPO_ANTIGO); if (!tem(UF('tipo'))) { const i = main.elements.findIndex(e => e.name === 'CLIENT'); main.elements.splice(i >= 0 ? i + 1 : main.elements.length, 0, { name: UF('tipo'), optionFlags: '1' }); }
    if (!tem(UF('prazos'))) main.elements.push(el(UF('prazos'))); if (!tem(COD_PEDIR)) main.elements.push({ name: COD_PEDIR, optionFlags: '1' });
    for (const s of SECOES) { const ks = s.campos.filter(k => m.tem(UF(k)) && !tem(UF(k))); if (!ks.length) continue; const ex = secs.find(x => x.name === s.name); if (ex) ex.elements.push(...ks.map(k => el(UF(k)))); else secs.push({ name: s.name, title: s.title, type: 'section', elements: ks.map(k => el(UF(k))) }); }
    await bitrix.call('crm.item.details.configuration.set', { entityTypeId: 2, scope: 'C', extras: { dealCategoryId: CAT }, data: secs }); return 'formulário do funil 18 atualizado';
  }
  // Modelos de checklist por tipo de serviço (um item por linha). As opções entram no campo do Bitrix24; o que está marcado vale como "feito".
  async function salvarChecklists(novos) {
    const limpo = {}; for (const [t, itens] of Object.entries(novos || {})) { const l = [...new Set((Array.isArray(itens) ? itens : String(itens).split(/\r?\n/)).map(x => String(x).replace(/[›\u0000-\u001f]/g, ' ').trim().slice(0, 140)).filter(Boolean))].slice(0, 60); if (l.length) limpo[String(t).slice(0, 80)] = l; }
    d().checklists = limpo; save(); if (!bitrix.enabled) return limpo;
    let m = await meta(true); const faltamTipos = Object.keys(limpo).filter(t => !m.tipos.some(x => x.nome === t));   // tipo novo (ex.: "Declaração sanitária") entra na lista do campo Tipo de Serviço
    if (faltamTipos.length && m.tipoCod === UF('tipo')) { const cp = ((await bitrix.call('crm.deal.userfield.list', { filter: { FIELD_NAME: m.tipoCod } })).result || [])[0]; if (cp) { await bitrix.call('crm.deal.userfield.update', { id: cp.ID, fields: { LIST: [...(cp.LIST || []).map(i => ({ ID: i.ID, VALUE: i.VALUE, SORT: i.SORT, DEF: 'N' })), ...faltamTipos.map((v, i) => ({ VALUE: v, SORT: 45 + i, DEF: 'N' }))] } }); metaCache = { at: 0 }; m = await meta(true); } }
    const todas = Object.entries(limpo).flatMap(([t, l]) => l.map(i => chaveItem(t, i)));
    if (!todas.length) return limpo;
    const lista = (await bitrix.call('crm.deal.userfield.list', { filter: { FIELD_NAME: UF('check') } })).result || [], campo = lista[0];
    if (!campo) { await bitrix.call('crm.deal.userfield.add', { fields: { FIELD_NAME: CHECK.nome, USER_TYPE_ID: 'enumeration', XML_ID: CHECK.nome, EDIT_FORM_LABEL: { br: CHECK.rotulo, en: CHECK.rotulo }, LIST_COLUMN_LABEL: { br: CHECK.rotulo, en: CHECK.rotulo }, SHOW_IN_LIST: 'Y', EDIT_IN_LIST: 'Y', MULTIPLE: 'Y', LIST: todas.map((v, i) => ({ VALUE: v, SORT: (i + 1) * 10, DEF: 'N' })) } }); }
    else { const tem = new Set((campo.LIST || []).map(i => i.VALUE)), novos = todas.filter(v => !tem.has(v)); if (novos.length) await bitrix.call('crm.deal.userfield.update', { id: campo.ID, fields: { LIST: [...(campo.LIST || []).map(i => ({ ID: i.ID, VALUE: i.VALUE, SORT: i.SORT, DEF: 'N' })), ...novos.map((v, i) => ({ VALUE: v, SORT: 1000 + (campo.LIST || []).length * 10 + i * 10, DEF: 'N' }))] } }); }
    metaCache = { at: 0 }; try { const m2 = await meta(true), cfg = (await bitrix.call('crm.item.details.configuration.get', { entityTypeId: 2, scope: 'C', extras: { dealCategoryId: CAT } })).result || []; if (m2.checkPronto && !cfg.some(s => (s.elements || []).some(e => e.name === UF('check')))) await formularioFunil(cfg, m2); } catch { /* opcional */ }
    return limpo;
  }

  // Anexa arquivos a um campo de arquivos do negócio (um por vez, sem apagar os que já estão lá).
  async function anexar(id, campo, lista, user, progresso) {   // cada item: { nome, dados (base64) } ou { nome, obter() → base64 } (gerado só na hora, para não guardar tudo na memória)
    const m = await meta(); need(m.docsProntos, 'Os campos de documentos ainda não existem. Use "Preparar campos" no Kanban.'); need(lista.length, 'Nenhum arquivo enviado.');
    const confere = (a, dados) => { need(dados && /^[A-Za-z0-9+/=\s]+$/.test(dados), `O arquivo "${a.nome}" está vazio ou inválido.`); need(Math.floor(dados.length * 3 / 4) <= 8 * 1048576, `O arquivo "${a.nome}" passa de 8 MB.`); return dados; };
    let total = 0; for (const a of lista) if (a.dados) { confere(a, a.dados); total += Math.floor(a.dados.length * 3 / 4); } need(total <= 24 * 1048576, 'O envio passa de 24 MB. Anexe em partes.');
    for (const a of lista) { const dados = confere(a, a.dados || a.obter()), x = await negocio(id), atuais = arqs(x[UF(campo)], bx.host()); await bitrix.call('crm.deal.update', { id, fields: { [UF(campo)]: [...atuais.map(f => ({ id: f.id })), { fileData: [a.nome, dados.replace(/\s/g, '')] }] } }); if (progresso) progresso(); }
    const nomes = (d().docsArquivos ||= {}); (nomes[id] ||= []).push(...lista.map(a => ({ campo: campo === 'nutri' ? 'nutrimix' : 'recebidos', nome: a.nome, tipo: a.tipo || '', em: new Date().toISOString(), por: ator(user) }))); if (nomes[id].length > 400) nomes[id].splice(0, nomes[id].length - 400); save();
    await comentario(id, `${campo === 'nutri' ? 'Documentos elaborados pela Nutrimix' : 'Documentos recebidos'} anexados (${lista.length}): ${lista.slice(0, 15).map(a => a.nome).join('; ')}${lista.length > 15 ? '…' : ''}.`); store.log('bk', `Solicitação ${id}: ${lista.length} arquivo(s) anexado(s) em ${campo}`); return lista.length;
  }
  // Dados do card que alimentam os modelos de documentos.
  async function contextoCard(id, user) {
    const m = await meta(), x = await negocio(id), un = unidadeDe(x, indices()), emp = Number(x.COMPANY_ID) ? await bx.porId(x.COMPANY_ID) : null; let contato = '';
    if (Number(x.CONTACT_ID)) { try { const c = (await bitrix.call('crm.contact.get', { id: x.CONTACT_ID })).result || {}; contato = [c.NAME, c.LAST_NAME].filter(Boolean).join(' '); } catch { /* opcional */ } }
    const tipos = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome);
    return { x, m, tipos, auto: MOD.autoDe({ unidade: un, empresa: emp, contato, tipos, hoje: hoje(), usuario: ator(user) }) };
  }
  const enviados = () => d().modelosDocs || [];
  // Documentos gerados ficam numa "tarefa" em memória: o anexo no Bitrix24 roda em segundo plano (vários arquivos grandes passam do tempo do gateway) e a tela acompanha.
  const jobs = new Map(); let seqJob = 0;
  const iniciaAnexo = (job, user, desde = 0) => {
    job.anexando = true; job.estado = 'rodando'; job.anexados = desde; job.erro = ''; const pend = ((d().jobsPend ||= {})[job.id] ||= { negocio: job.negocio, mid: job.mid, valores: job.valores, usuario: ator(user), anexados: desde, criado: Date.now() }); save();
    anexar(job.negocio, 'nutri', job.arquivos.slice(desde).map(a => ({ nome: a.nome, obter: () => a.dados.toString('base64') })), user, () => { job.anexados++; pend.anexados = job.anexados; save(); })
      .then(async () => { job.estado = 'ok'; delete d().jobsPend[job.id]; save(); if (job.aposAnexo) { try { await job.aposAnexo(); } catch (e) { store.log('erro', `BK: pós-anexo falhou: ${e.message}`); } } })
      .catch(e => { job.estado = 'erro'; job.anexando = false; job.erro = e.message; store.log('erro', `BK: anexo dos documentos gerados falhou: ${e.message}`); });
  };
  // Depois de um reinício (ou de o servidor dormir), retoma os anexos que ficaram pela metade: os arquivos são refeitos a partir dos campos guardados.
  async function retomarJobs() {
    if (!bitrix.enabled) return 0; let n = 0; for (const [jid, p] of Object.entries(d().jobsPend || {})) {
      if (jobs.has(jid) || Date.now() - (p.criado || 0) < 2 * 60 * 1000) continue;
      try { const def = MOD.achar(p.mid, enviados()), arquivos = MOD.gerar(def, p.valores || {}, { dir: dirModelos, usuario: p.usuario }), job = { id: jid, negocio: p.negocio, mid: p.mid, valores: p.valores, anexando: false, criado: Date.now(), arquivos, total: arquivos.length, anexados: p.anexados || 0, estado: 'rodando', erro: '' }; jobs.set(jid, job); iniciaAnexo(job, { nome: p.usuario }, p.anexados || 0); n++; }
      catch (e) { delete d().jobsPend[jid]; store.log('erro', `BK: não consegui retomar o anexo ${jid}: ${e.message}`); }
    } if (n) save(); return n;
  }
  const limpaJobs = () => { const lim = Date.now() - 20 * 60 * 1000; for (const [k, j] of jobs) if (j.criado < lim) jobs.delete(k); };

  // Avisos no Bitrix24 para o responsável do negócio: solicitação nova, prazo perto/vencido e card parado.
  const SOL_MARCOS = [3, 1, 0], PARADO_DIAS = 5, diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  async function avisar({ simular = false } = {}) {
    ligado(); const m = await meta(), est = await funil.estagios(CAT), nomeEtapa = Object.fromEntries(est.map(e => [e.id, e.nome])), deals = await funil.negocios(CAT, [m.tipoCod, UF('prazos'), 'DATE_CREATE', 'DATE_MODIFY', 'ASSIGNED_BY_ID']), h = hoje(), vistos = (d().avisosSol ||= {}), enviados = [], erros = [], nomeTipo = new Map(m.tipos.map(t => [t.id, t.nome]));
    const un = x => { const u = unidadeDe(x, indices()); return u ? `BKN ${u.bkn} — ${u.nome}` : (x.TITLE || `Negócio ${x.ID}`); };
    for (const x of deals) {
      if (/WON$|LOSE$/.test(x.STAGE_ID)) continue; const resp = String(x.ASSIGNED_BY_ID || ''), eventos = [], criado = dia(x.DATE_CREATE);
      if (criado && diasEntre(criado, h) <= 3) eventos.push([`${x.ID}|novo`, `Nova solicitação BK: ${un(x)} (${asArr(x[m.tipoCod]).map(t => nomeTipo.get(t) || t).join(', ') || 'sem tipo'}).`]);
      for (const [t, data] of Object.entries(lerPrazos(x[UF('prazos')]))) { const dd = diasEntre(h, data); if (dd < 0) eventos.push([`${x.ID}|p|${t}|venc|${Math.floor(-dd / 7)}`, `BK ${un(x)}: prazo de ${t} venceu há ${-dd} dia(s) (${brData(data)}).`]); else if (SOL_MARCOS.includes(dd)) eventos.push([`${x.ID}|p|${t}|${dd}`, dd === 0 ? `BK ${un(x)}: prazo de ${t} é HOJE.` : `BK ${un(x)}: prazo de ${t} em ${dd} dia(s) (${brData(data)}).`]); }
      const par = dia(x.DATE_MODIFY) ? diasEntre(dia(x.DATE_MODIFY), h) : 0; if (par >= PARADO_DIAS) eventos.push([`${x.ID}|parado|${Math.floor(par / PARADO_DIAS)}`, `BK ${un(x)} está parado há ${par} dia(s) em "${nomeEtapa[x.STAGE_ID] || 'sua etapa'}".`]);
      for (const [chave, msg] of eventos) {
        if (vistos[chave]) continue; if (simular) { enviados.push({ chave, msg, responsavel: resp }); continue; }
        if (!/^\d+$/.test(resp) || resp === '0') { erros.push(`${x.ID}: sem responsável`); continue; }
        try { await bitrix.call('im.notify.personal.add', { USER_ID: resp, MESSAGE: msg, TAG: `bksol-${chave}`.slice(0, 120) }); vistos[chave] = Date.now(); enviados.push({ chave, msg, responsavel: resp }); } catch (e) { erros.push(`${x.ID}: ${e.message}`); }
      }
    }
    if (!simular && enviados.length) { const lim = Date.now() - 120 * 864e5; for (const k of Object.keys(vistos)) if (vistos[k] < lim) delete vistos[k]; save(); store.log('bk', `Avisos das solicitações: ${enviados.length} enviado(s)`); } return { enviados, erros };
  }
  // Indicadores das solicitações: andamento, atrasos, tipos mais pedidos e tempo em cada etapa (histórico de etapas do Bitrix24).
  async function indicadores() {
    ligado(); const m = await meta(), est = await funil.estagios(CAT), deals = await funil.negocios(CAT, [m.tipoCod, UF('prazos'), 'DATE_CREATE', 'DATE_MODIFY', 'CLOSEDATE']), h = hoje(), nomeTipo = new Map(m.tipos.map(t => [t.id, t.nome])), abertas = deals.filter(x => !/WON$|LOSE$/.test(x.STAGE_ID));
    const porEtapa = est.map(e => ({ id: e.id, nome: e.nome, qtd: deals.filter(x => x.STAGE_ID === e.id).length })), porTipo = {}, criadas = {}, mes0 = h.slice(0, 7);
    for (const x of abertas) for (const t of asArr(x[m.tipoCod])) porTipo[nomeTipo.get(t) || t] = (porTipo[nomeTipo.get(t) || t] || 0) + 1;
    for (const x of deals) { const mm = dia(x.DATE_CREATE).slice(0, 7); if (mm) criadas[mm] = (criadas[mm] || 0) + 1; }
    const meses = []; { let [y, mo] = mes0.split('-').map(Number); for (let i = 5; i >= 0; i--) { const t = new Date(Date.UTC(y, mo - 1 - i, 1)); const k = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; meses.push({ mes: k, criadas: criadas[k] || 0 }); } }
    const atrasadas = abertas.filter(x => Object.values(lerPrazos(x[UF('prazos')])).some(v => v < h)).map(x => ({ id: String(x.ID), titulo: x.TITLE || `Negócio ${x.ID}`, etapa: (est.find(e => e.id === x.STAGE_ID) || {}).nome || '' })).slice(0, 20);
    let tempos = null; try {   // tempo médio em cada etapa e até finalizar
      const itens = []; let start = 0; for (let i = 0; i < 40; i++) { const r = (await bitrix.call('crm.stagehistory.list', { entityTypeId: 2, filter: { CATEGORY_ID: CAT }, order: { ID: 'ASC' }, start })); const L = (r.result && r.result.items) || []; itens.push(...L); if (r.next === undefined) break; start = r.next; }
      const por = new Map(); for (const it of itens) (por.get(String(it.OWNER_ID)) || por.set(String(it.OWNER_ID), []).get(String(it.OWNER_ID))).push({ stage: it.STAGE_ID, t: Date.parse(it.CREATED_TIME) });
      const soma = {}, qtd = {}, lead = []; for (const l of por.values()) { l.sort((a, b) => a.t - b.t); for (let i = 0; i < l.length - 1; i++) { const dd = (l[i + 1].t - l[i].t) / 864e5; soma[l[i].stage] = (soma[l[i].stage] || 0) + dd; qtd[l[i].stage] = (qtd[l[i].stage] || 0) + 1; } const fim = l[l.length - 1]; if (/WON$/.test(fim.stage)) lead.push((fim.t - l[0].t) / 864e5); }
      tempos = { porEtapa: est.map(e => ({ nome: e.nome, dias: qtd[e.id] ? Math.round(soma[e.id] / qtd[e.id] * 10) / 10 : null })), ate_finalizar: lead.length ? Math.round(lead.reduce((a, b) => a + b, 0) / lead.length * 10) / 10 : null, amostra: lead.length };
    } catch { tempos = null; }
    return { total: deals.length, abertas: abertas.length, atrasadas: atrasadas.length, listaAtrasadas: atrasadas, finalizadasMes: deals.filter(x => /WON$/.test(x.STAGE_ID) && dia(x.CLOSEDATE || x.DATE_MODIFY).slice(0, 7) === mes0).length, canceladas: deals.filter(x => /LOSE$/.test(x.STAGE_ID)).length, porEtapa, porTipo: Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([nome, qtd]) => ({ nome, qtd })), criadasMes: meses, tempos };
  }
  // ---- rotas ----
  function rotas(on) {
    on('GET', '/kanban/indicadores', async () => indicadores());
    on('POST', '/kanban/avisar', async (_, __, b, user) => { need(!user || user.perfil === 'admin', 'Só o administrador dispara os avisos.', 403); return avisar({ simular: b.simular !== false }); });
    on('GET', '/kanban', async () => kanban());
    on('POST', '/kanban/preparar', async (_, __, b) => preparar({ simular: b.simular !== false }));
    on('PUT', '/kanban/checklists', async (_, __, b, user) => { need(!user || user.perfil === 'admin', 'Só o administrador altera os modelos de checklist.', 403); return { checklists: await salvarChecklists(b.checklists) }; });
    on('POST', '/kanban/(\\d+)/mover', async ([id], _, b) => {
      ligado(); const x = await negocio(id), est = await funil.estagios(CAT, true), alvo = est.find(e => e.id === b.etapa); need(alvo, 'Etapa inválida.');
      if (x.STAGE_ID !== alvo.id) {
        const iv = est.findIndex(e => /verf?i+c/.test(nrm(e.nome))), ia = est.findIndex(e => e.id === alvo.id), ic = est.findIndex(e => e.id === x.STAGE_ID);
        if (iv >= 0 && ia > iv && ic <= ia && !/LOSE$/.test(alvo.id)) {   // saindo da verificação (ou pulando-a): o checklist precisa estar todo marcado
          const m = await meta(), nomes = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome), ck = checklistDe(x, nomes, m);
          need(!ck.pendentes, `Checklist de verificação incompleto: faltam ${ck.pendentes} item(ns) — ${ck.grupos.filter(g => g.itens.some(i => !i.feito)).map(g => `${g.tipo} (${g.itens.filter(i => !i.feito).length})`).join(', ')}. Marque todos antes de avançar.`, 409);
        }
        await funil.mover(id, alvo.id); store.log('bk', `Solicitação ${id}: ${(est.find(e => e.id === x.STAGE_ID) || {}).nome || x.STAGE_ID} → ${alvo.nome}`);
      }
      return { ok: true, etapa: alvo.id };
    });
    on('PUT', '/kanban/(\\d+)/tipos', async ([id], _, b) => {
      ligado(); await negocio(id); const m = await meta(), ids = [...new Set(asArr(b.tipos))]; need(ids.every(i => m.tipos.some(t => t.id === i)), 'Tipo de serviço inválido.'); need(m.tipoMultiplo || ids.length <= 1, 'O campo atual aceita só um valor. Use "Preparar campos" para criar o Tipo de Serviço múltiplo.');
      const campos = { [m.tipoCod]: m.tipoMultiplo ? ids : (ids[0] || '') }, x0 = await negocio(id), nomes = ids.map(i => m.tipos.find(t => t.id === i).nome);
      if (m.tem(UF('prazos'))) { const np = completaPrazos(x0, nomes, dia(x0.DATE_CREATE) || hoje()); if (np) campos[UF('prazos')] = escreverPrazos(np); }   // tipo novo ganha o prazo padrão
      await bitrix.call('crm.deal.update', { id, fields: campos }); return { ok: true, tipos: ids };
    });
    on('PUT', '/kanban/(\\d+)/prazos', async ([id], _, b) => {
      ligado(); const m = await meta(); need(m.tem(UF('prazos')), 'Use "Preparar campos" para criar o campo de prazos.'); const x = await negocio(id), atual = lerPrazos(x[UF('prazos')]), nomes = new Set(asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || {}).nome));
      for (const [t, v] of Object.entries(b.prazos || {})) { need(nomes.has(t), `O tipo "${t}" não está neste negócio.`); if (!v) delete atual[t]; else { need(isoData(v), 'Data inválida.'); atual[t] = isoData(v); } }
      await bitrix.call('crm.deal.update', { id, fields: { [UF('prazos')]: escreverPrazos(atual) } }); return { ok: true, prazos: atual };
    });
    const auditar = (id, user, texto) => { const a = (d().auditoria ||= {}); (a[id] ||= []).push({ em: new Date().toISOString(), por: ator(user), texto }); if (a[id].length > 150) a[id].splice(0, a[id].length - 150); };
    on('PUT', '/kanban/(\\d+)/checklist', async ([id], _, b, user) => {   // marca itens (feito ou não conforme com motivo): grava nos campos do Bitrix24 e registra quem fez
      ligado(); const m = await meta(); need(m.checkPronto, 'O checklist ainda não foi cadastrado (aba Configurações → Checklists de verificação).'); const x = await negocio(id), nomes = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome);
      const validas = new Set(nomes.flatMap(t => (modelos()[t] || []).map(i => chaveItem(t, i)))), ncNovo = Object.fromEntries(Object.entries(b.naoConformes || {}).map(([k, v]) => [k, String(v || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300)]).filter(([, v]) => v)), feitos = [...new Set((Array.isArray(b.feitos) ? b.feitos : []).map(String))].filter(c => !ncNovo[c]);
      need(feitos.every(c => validas.has(c)) && Object.keys(ncNovo).every(c => validas.has(c)), 'Item de checklist inválido para este negócio.'); need(!Object.keys(ncNovo).length || m.tem(UF('ncheck')), 'O campo de itens não conformes ainda não existe. Use "Preparar campos" no Kanban.');
      const opc = new Map(m.itens(UF('check')).map(o => [o.nome, o.id])), outros = asArr(x[UF('check')]).filter(i => !m.itens(UF('check')).some(o => o.id === i && validas.has(o.nome))), ids = feitos.map(c => opc.get(c)).filter(Boolean); need(ids.length === feitos.length, 'Há item novo que ainda não está no Bitrix24: salve os modelos de checklist de novo.');
      const ncAtual = lerNC(x[UF('ncheck')]), ncOutros = Object.fromEntries(Object.entries(ncAtual).filter(([k]) => !validas.has(k))), campos = { [UF('check')]: [...outros, ...ids] }; if (m.tem(UF('ncheck'))) campos[UF('ncheck')] = escreverNC({ ...ncOutros, ...ncNovo });
      const antes = new Set(asArr(x[UF('check')])), marcou = feitos.filter(c => !antes.has(opc.get(c))), novosNc = Object.keys(ncNovo).filter(k => ncNovo[k] !== ncAtual[k]);
      await bitrix.call('crm.deal.update', { id, fields: campos });
      if (marcou.length || novosNc.length) { auditar(id, user, `${marcou.length ? 'Marcou: ' + marcou.join('; ') + '. ' : ''}${novosNc.length ? 'Não conforme: ' + novosNc.map(k => `${k} — ${ncNovo[k]}`).join('; ') + '.' : ''}`); save(); await comentario(id, `Verificação por ${ator(user)}: ${marcou.length ? marcou.length + ' item(ns) conferido(s). ' : ''}${novosNc.map(k => `NÃO CONFORME — ${k}: ${ncNovo[k]}`).join(' | ')}`); }
      return { ok: true, feitos: feitos.length, naoConformes: Object.keys(ncNovo).length };
    });
    // Devolve o card ao Levantamento com a lista de pendências para pedir ao cliente de novo.
    on('POST', '/kanban/(\\d+)/devolver', async ([id], _, __, user) => {
      ligado(); const m = await meta(), x = await negocio(id), nc = lerNC(x[UF('ncheck')]), itens = Object.entries(nc).filter(([, v]) => v); need(itens.length, 'Não há itens marcados como não conforme.');
      const est = await funil.estagios(CAT), lev = est.find(e => nrm(e.nome).includes('levantamento')); need(lev, 'O funil não tem a etapa Levantamento.'); if (x.STAGE_ID !== lev.id) await funil.mover(id, lev.id);
      const un = unidadeDe(x, indices()), nome = un ? `BKN ${un.bkn} — ${un.nome}` : x.TITLE, mensagem = `Olá! Na verificação dos documentos da unidade ${nome} encontramos pendências:\n\n${itens.map(([k, v]) => `• ${k}: ${v}`).join('\n')}\n\nPode nos enviar os documentos corrigidos? Obrigado!\nNutrimix`;
      auditar(id, user, `Devolvido ao levantamento por ${itens.length} item(ns) não conforme(s).`); save(); await comentario(id, `Card devolvido ao Levantamento por ${ator(user)}. Pendências:\n${itens.map(([k, v]) => `• ${k}: ${v}`).join('\n')}`); return { ok: true, mensagem, moveuPara: lev.nome };
    });
    on('GET', '/kanban/(\\d+)/historico', async ([id]) => { ligado(); await negocio(id); return { auditoria: ((d().auditoria || {})[id] || []).slice(-60).reverse(), gerados: (d().gerados || []).filter(g => g.negocio === id).reverse() }; });
    // Prazo padrão por tipo de serviço (dias corridos a partir da data da solicitação).
    on('PUT', '/kanban/prazos-padrao', async (_, __, b, user) => {
      need(!user || user.perfil === 'admin', 'Só o administrador altera os prazos padrão.', 403); const novo = {};
      for (const [t, v] of Object.entries(b.prazos || {})) { const n = Math.round(Number(v)); if (v === '' || v == null || !Number.isFinite(n) || n <= 0) continue; need(n <= 365, `O prazo de "${t}" deve ficar entre 1 e 365 dias.`); novo[String(t).slice(0, 80)] = n; }
      d().prazosPadrao = novo; save(); return { prazosPadrao: novo };
    });
    on('POST', '/kanban/(\\d+)/prazos/padrao', async ([id]) => {
      ligado(); const m = await meta(); need(m.tem(UF('prazos')), 'Use "Preparar campos" para criar o campo de prazos.'); const x = await negocio(id), nomes = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome), novo = completaPrazos(x, nomes, dia(x.DATE_CREATE) || hoje());
      if (!novo) return { ok: true, aplicados: 0 }; const antes = Object.keys(lerPrazos(x[UF('prazos')])).length; await bitrix.call('crm.deal.update', { id, fields: { [UF('prazos')]: escreverPrazos(novo) } }); return { ok: true, aplicados: Object.keys(novo).length - antes };
    });
    // Nova solicitação criada pelo app: título, empresa, contato, tipos, prazos padrão e dados da unidade já preenchidos.
    on('POST', '/kanban/nova', async (_, __, b, user) => {
      ligado(); const m = await meta(), un = d().unidades.find(u => u.id === b.unidadeId); need(un, 'Escolha a unidade da solicitação.'); const ids = [...new Set(asArr(b.tipos))]; need(ids.length, 'Escolha ao menos um tipo de serviço.'); need(ids.every(i => m.tipos.some(t => t.id === i)), 'Tipo de serviço inválido.'); need(m.tipoMultiplo || ids.length <= 1, 'O campo atual aceita só um tipo. Use "Preparar campos".');
      const est = await funil.estagios(CAT); need(est.length, 'O funil BK não tem etapas.'); const fields = { TITLE: `BKN ${un.bkn} — ${un.nome}`.slice(0, 250), CATEGORY_ID: CAT, STAGE_ID: est[0].id, [m.tipoCod]: m.tipoMultiplo ? ids : ids[0] };
      if (un.empresaBitrixId) { fields.COMPANY_ID = un.empresaBitrixId; try { const cs = await bx.contatos(un.empresaBitrixId); if (cs.length === 1) fields.CONTACT_ID = cs[0].id; } catch { /* opcional */ } }
      if (user && /^\d+$/.test(String(user.bitrixId || ''))) fields.ASSIGNED_BY_ID = user.bitrixId;
      if (m.unidadeProntos) for (const s of SYNC) { const v = s.get(un); if (v) fields[UF(s.k)] = paraDeal(s, v, m); }
      const nomes = ids.map(i => m.tipos.find(t => t.id === i).nome), padrao = completaPrazos({}, nomes, hoje()); if (padrao && m.tem(UF('prazos'))) fields[UF('prazos')] = escreverPrazos(padrao);
      const novoId = await funil.criar(fields); auditar(novoId, user, `Solicitação criada pelo app (${nomes.join(', ')}).`); save(); store.log('bk', `Solicitação ${novoId} criada pelo app para BKN ${un.bkn} por ${ator(user)}`); await comentario(novoId, `Solicitação criada por ${ator(user)} pelo app: ${nomes.join(', ')}.${b.observacao ? '\n' + String(b.observacao).slice(0, 1000) : ''}`);
      return { ok: true, id: String(novoId) };
    });
    on('POST', '/kanban/(\\d+)/envio', async ([id], _, b, user) => {   // registra o envio dos documentos ao cliente (etapa Envio de Documentos)
      ligado(); const x = await negocio(id), para = String(b.para || '').trim().slice(0, 200); need(para.length >= 2, 'Informe para quem os documentos foram enviados.'); const obs = String(b.observacao || '').trim().slice(0, 1000);
      await comentario(id, `Documentos enviados a ${para} em ${hoje().split('-').reverse().join('/')} por ${ator(user)}.${obs ? '\n' + obs : ''}`); auditar(id, user, `Envio registrado: ${para}.`); let moveu = '';
      if (b.finalizar) { const est = await funil.estagios(CAT), fim = est.find(e => /WON$/.test(e.id)); if (fim && x.STAGE_ID !== fim.id) { await funil.mover(id, fim.id); moveu = fim.nome; } }
      save(); return { ok: true, moveuPara: moveu };
    });
    // Vínculo da empresa e do contato no card (a confirmação é sempre manual).
    const buscarEmpresa = async (id, b) => {
      ligado(); await negocio(id); const dg = digitos(b.cnpj); need(dg.length === 14 && (!cnpjApi || cnpjApi.cnpjValido(dg)), 'CNPJ inválido.');
      const ach = new Map((await bx.listar(true)).filter(e => e.cnpj === dg).map(e => [e.id, e]));
      try { for (const r of (await bitrix.call('crm.requisite.list', { filter: { RQ_INN: dg, ENTITY_TYPE_ID: 4 }, select: ['ID', 'ENTITY_ID'] })).result || []) { const e = await bx.porId(r.ENTITY_ID); if (e) ach.set(e.id, e); } } catch { /* opcional */ }
      let receita = null; if (!ach.size && cnpjApi) { try { const r = await cnpjApi.consultar(dg); receita = { razao: r.razao, fantasia: r.fantasia, cidade: r.cidade, uf: r.uf }; } catch { /* opcional */ } }
      return { cnpj: dg, encontradas: [...ach.values()].map(e => ({ id: e.id, nome: e.nome, cnpj: e.cnpj, cidade: e.cidade, uf: e.uf })), receita };
    };
    on('POST', '/kanban/(\\d+)/empresa/buscar', async ([id], _, b) => buscarEmpresa(id, b));
    const vincular = async (id, empresaId) => {
      const e = await bx.porId(empresaId); need(e, 'Empresa não encontrada no Bitrix24.'); const x = await negocio(id); await bitrix.call('crm.deal.update', { id, fields: { COMPANY_ID: e.id } });
      const un = indices().porBkn.get(bknDe(x.TITLE)); if (un && !un.empresaBitrixId) { un.empresaBitrixId = e.id; if (!un.cnpj && e.cnpj) un.cnpj = e.cnpj; save(); }
      store.log('bk', `Solicitação ${id} vinculada à empresa ${e.nome} (${e.id})`); return { ok: true, empresa: { id: e.id, nome: e.nome, cnpj: e.cnpj } };
    };
    on('POST', '/kanban/(\\d+)/empresa/vincular', async ([id], _, b) => { ligado(); return vincular(id, String(b.empresaId || '')); });
    on('POST', '/kanban/(\\d+)/empresa/criar', async ([id], _, b) => {
      ligado(); await negocio(id); const dg = digitos(b.cnpj), nome = String(b.nome || '').trim().slice(0, 200); need(dg.length === 14 && (!cnpjApi || cnpjApi.cnpjValido(dg)), 'CNPJ inválido.'); need(nome.length >= 2, 'Informe o nome da empresa.');
      let extra = {}; if (cnpjApi) { try { const r = await cnpjApi.consultar(dg); extra = { razao: r.razao, cep: r.cep, bairro: r.bairro, cidade: r.cidade, uf: r.uf }; } catch { /* opcional */ } }
      let e; try { e = await bx.criar({ nome, cnpj: dg, ...extra }); } catch (er) { if (er.status === 409 && er.existente) e = er.existente; else throw er; } return vincular(id, e.id);
    });
    on('GET', '/kanban/(\\d+)/contatos', async ([id]) => { ligado(); const x = await negocio(id); need(Number(x.COMPANY_ID), 'Vincule primeiro a empresa.'); return { contatos: await bx.contatos(x.COMPANY_ID), atual: Number(x.CONTACT_ID) ? String(x.CONTACT_ID) : '' }; });
    on('POST', '/kanban/(\\d+)/contato', async ([id], _, b) => {   // contato principal do negócio (precisa ser da empresa vinculada)
      ligado(); const x = await negocio(id); need(Number(x.COMPANY_ID), 'Vincule primeiro a empresa.'); const c = (await bx.contatos(x.COMPANY_ID)).find(k => k.id === String(b.contatoId)); need(c, 'Esse contato não pertence à empresa do negócio.');
      await bitrix.call('crm.deal.update', { id, fields: { CONTACT_ID: c.id } }); return { ok: true, contato: { id: c.id, nome: c.nome } };
    });
    // "Pedir a": contatos e empresas do CRM (campo de vínculo do Bitrix24). Opções = empresa do negócio, seus contatos e busca livre.
    on('GET', '/kanban/(\\d+)/pedir/opcoes', async ([id], u) => {
      ligado(); const x = await negocio(id), q = String(u.searchParams.get('q') || '').trim(), out = [];
      if (Number(x.COMPANY_ID)) { const e = await bx.porId(x.COMPANY_ID); if (e) out.push({ ref: 'CO_' + e.id, nome: e.nome, tipo: 'Empresa' }); try { for (const c of await bx.contatos(x.COMPANY_ID)) out.push({ ref: 'C_' + c.id, nome: c.nome, tipo: 'Contato', email: c.email }); } catch { /* opcional */ } }
      if (q.length >= 2) {
        for (const e of await bx.buscar(q, 8)) if (!out.some(o => o.ref === 'CO_' + e.id)) out.push({ ref: 'CO_' + e.id, nome: e.nome, tipo: 'Empresa' });
        try { for (const c of (await bitrix.call('crm.contact.list', { filter: { '%NAME': q }, select: ['ID', 'NAME', 'LAST_NAME', 'EMAIL'] })).result || []) { const ref = 'C_' + c.ID; if (!out.some(o => o.ref === ref)) out.push({ ref, nome: [c.NAME, c.LAST_NAME].filter(Boolean).join(' '), tipo: 'Contato', email: ((c.EMAIL || [])[0] || {}).VALUE || '' }); } } catch { /* opcional */ }
      }
      return { opcoes: out, atuais: asArr(x[COD_PEDIR]) };
    });
    on('POST', '/kanban/(\\d+)/pedir', async ([id], _, b, user) => {   // registra o pedido de documentos: Pedir a (CRM), data, comentário e etapa Levantamento
      ligado(); const m = await meta(); need(m.docsProntos, 'Os campos de documentos ainda não existem. Use "Preparar campos" no Kanban.'); const x = await negocio(id), refs = [...new Set(asArr(b.refs))]; need(refs.length && refs.every(r => /^(C|CO)_\d+$/.test(r)), 'Escolha a quem pedir os documentos (contato ou empresa).');
      const nomesTipo = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome), msg = String(b.mensagem || '').replace(/\u0000/g, '').trim().slice(0, 4000), fields = { [COD_PEDIR]: refs, [UF('docData')]: hoje() };
      const est = await funil.estagios(CAT), lev = est.find(e => nrm(e.nome).includes('levantamento')); let moveu = ''; if (lev && x.STAGE_ID === (est[0] || {}).id) { fields.STAGE_ID = lev.id; moveu = lev.nome; }
      await bitrix.call('crm.deal.update', { id, fields });
      let emails = []; for (const r of refs) { try { if (r.startsWith('C_')) { const c = (await bitrix.call('crm.contact.get', { id: r.slice(2) })).result || {}, em = ((c.EMAIL || [])[0] || {}).VALUE; if (em) emails.push({ nome: [c.NAME, c.LAST_NAME].filter(Boolean).join(' '), email: em }); } else for (const c of await bx.contatos(r.slice(3))) if (c.email) emails.push({ nome: c.nome, email: c.email }); } catch { /* opcional */ } }
      emails = emails.filter((e, i) => emails.findIndex(y => y.email === e.email) === i);
      await comentario(id, `Documentos solicitados (${nomesTipo.join('; ') || 'sem tipo'}).${msg ? '\n' + msg : ''}`); store.log('bk', `Documentos solicitados na solicitação ${id} por ${ator(user)}`); return { ok: true, moveuPara: moveu, emails };
    });
    // Quando todos os tipos de serviço do card já têm documento recebido, o card passa sozinho do Levantamento para a Verificação.
    async function verificaCobertura(id, user) {
      const m = await meta(), x = await negocio(id), nomes = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome), docs = docsPorTipo(String(id)); if (!nomes.length || !nomes.every(t => docs[t] > 0)) return '';
      const est = await funil.estagios(CAT), lev = est.find(e => nrm(e.nome).includes('levantamento')), ver = est.find(e => /verf?i+c/.test(nrm(e.nome))); if (!lev || !ver || x.STAGE_ID !== lev.id) return '';
      await funil.mover(id, ver.id); auditar(id, user, 'Todos os tipos têm documento recebido: card enviado para a Verificação.'); save(); await comentario(id, `Todos os tipos de serviço (${nomes.join(', ')}) já têm documento recebido: card enviado para ${ver.nome}.`); return ver.nome;
    }
    on('POST', '/kanban/(\\d+)/documentos/anexar', async ([id], _, b, user) => {
      ligado(); const campo = b.campo === 'nutrimix' ? 'nutri' : b.campo === 'recebidos' ? 'receb' : ''; need(campo, 'Escolha onde anexar: documentos recebidos ou elaborados pela Nutrimix.'); const m = await meta(), x = await negocio(id), nomesTipo = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome), tipo = String(b.tipo || '').trim();
      need(!tipo || nomesTipo.includes(tipo), `O tipo "${tipo}" não está neste negócio.`);
      const nomeArq = n => String(n || 'arquivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120) || 'arquivo', lista = (Array.isArray(b.arquivos) ? b.arquivos : []).slice(0, 10).map(a => ({ nome: nomeArq(a && a.nome), tipo, dados: String((a && a.dados) || '').replace(/^data:[^,]*,/, '') }));
      const anexados = await anexar(id, campo, lista, user); auditar(id, user, `${anexados} arquivo(s) anexado(s) em ${b.campo}${tipo ? ' (' + tipo + ')' : ''}.`); save();
      return { ok: true, anexados, avancouPara: campo === 'receb' && tipo ? await verificaCobertura(id, user) : '' };
    });
    // ---- IA: lê o documento recebido e escreve o pedido à unidade. Só sugere: anexar, marcar o checklist e gravar na unidade são ações da pessoa ----
    on('POST', '/ia/documento', async (_, __, b, user) => {
      const id = String(b.cardId || '').replace(/\D/g, ''); let un = null, tipos = Object.keys(modelos()); if (id) { ligado(); const c = await contextoCard(id, user); un = unidadeDe(c.x, indices()); if (c.tipos.length) tipos = c.tipos; } else if (b.unidadeId) { un = d().unidades.find(u => u.id === b.unidadeId) || null; need(un, 'Unidade não encontrada.'); }
      const m = N.material(b), itens = tipos.flatMap(t => (modelos()[t] || []).map(nome => ({ chave: chaveItem(t, nome), tipo: t, nome }))), r = N.montaBk(await N.pede(ia, 'documento_bk', N.SIS_BK, N.pedidoBk({ tipos, itens }) + N.cola(m), N.S_BK, m.imagens), { tipos, itens, unidade: un, hoje: hoje(), fonte: m.fonte });
      if (id) { auditar(id, user, `Documento lido por IA: ${m.arquivo || 'texto colado'}${r.tipo ? ` (${r.tipo})` : ''}.`); save(); } return { ...r, unidade: un ? { id: un.id, bkn: un.bkn, nome: un.nome, licenca: un.licenca, licencaValidade: un.licencaValidade, rt: un.rt } : null };
    });
    on('POST', '/kanban/(\\d+)/ia/mensagem', async ([id], _, b, user) => {
      ligado(); const { x, tipos } = await contextoCard(id, user), un = unidadeDe(x, indices()), docs = docsPorTipo(id), nc = Object.entries(lerNC(x[UF('ncheck')])).filter(([, v]) => v), falta = tipos.filter(t => !docs[t]), exig = (Array.isArray(b.exigencias) ? b.exigencias : []).map(v => String(v).trim().slice(0, 400)).filter(Boolean).slice(0, 25);
      need(falta.length || nc.length || exig.length, 'Não há documento faltando nem item não conforme para pedir.'); const nome = un ? `BKN ${un.bkn} — ${un.nome}` : String(x.TITLE), linhas = [...falta.map(t => `- falta enviar: ${t}`), ...nc.map(([k, v]) => `- corrigir em ${k}: ${v}`), ...exig.map(v => `- exigência do órgão: ${v}`)], extra = String(b.extra || '').trim().slice(0, 800), fatos = `Unidade: [UNIDADE]\n${linhas.join('\n')}`;
      const r = N.montaMsg(await N.pede(ia, 'mensagem_cliente', N.SIS_MSG, N.pedidoMsg({ objetivo: 'Pedir à unidade os documentos e as correções abaixo. Liste cada item em uma linha começada por "• ".', fatos, marcas: ['[UNIDADE]'], extra }), N.S_MSG), { valores: { '[UNIDADE]': nome }, obrigatorias: ['[UNIDADE]'], fonte: `${fatos} ${extra}` });
      const p = N.plano(r.mensagem); for (const t of falta) if (!p.includes(N.plano(t))) r.conferir.push(`a mensagem não citou “${t}”`); return r;
    });
    // ---- modelos de documentos (etapa Envio de Documentos) ----
    on('GET', '/kanban/modelos', async () => ({ modelos: MOD.listar(enviados()) }));
    on('POST', '/kanban/modelos', async (_, __, b, user) => { need(!user || user.perfil === 'admin', 'Só o administrador envia modelos.', 403); const m = MOD.novoModelo(b, dirModelos); (d().modelosDocs ||= []).push(m); save(); store.log('bk', `Modelo de documento enviado: ${m.nome}`); return { ok: true, modelo: MOD.resumo({ ...m, embutido: false }) }; });
    on('DELETE', '/kanban/modelos/([\\w-]+)', async ([mid], _, __, user) => { need(!user || user.perfil === 'admin', 'Só o administrador remove modelos.', 403); const m = enviados().find(x => x.id === mid); need(m, 'Modelo enviado não encontrado (os modelos do sistema não podem ser removidos).', 404); d().modelosDocs = enviados().filter(x => x.id !== mid); save(); try { require('fs').unlinkSync(path.join(dirModelos, m.arquivo)); } catch { /* já removido */ } return { ok: true }; });
    on('GET', '/kanban/(\\d+)/modelos', async ([id], _, __, user) => { ligado(); const { tipos } = await contextoCard(id, user); return { tipos, modelos: MOD.listar(enviados()).map(m => ({ ...m, recomendado: m.tipos.some(t => tipos.includes(t)) })) }; });
    on('GET', '/kanban/(\\d+)/modelos/([\\w-]+)/valores', async ([id, mid], _, __, user) => { ligado(); const def = MOD.achar(mid, enviados()), { auto, x } = await contextoCard(id, user), v = MOD.iniciais(def, auto); let ultima = false; if (def.participantes) { const un = unidadeDe(x, indices()), salvo = (d().participantes || {})[un ? digitos(un.bkn) : id]; if (salvo) { v.participantes = salvo; ultima = true; } } return { modelo: MOD.resumo(def), valores: v, participantesSalvos: ultima }; });
    async function marcarItem(id, tipo, item, user) {   // marca sozinho um item do checklist quando o fato acontece (ex.: certificados gerados)
      const m = await meta(); if (!m.checkPronto) return false; const x = await negocio(id), nomes = asArr(x[m.tipoCod]).map(t => (m.tipos.find(i => i.id === t) || { nome: t }).nome); if (!nomes.includes(tipo)) return false;
      const opc = m.itens(UF('check')).find(o => o.nome === chaveItem(tipo, item)); if (!opc) return false; const atuais = asArr(x[UF('check')]); if (atuais.includes(opc.id)) return true;
      await bitrix.call('crm.deal.update', { id, fields: { [UF('check')]: [...atuais, opc.id] } }); auditar(id, user, `Item marcado automaticamente: ${tipo} › ${item}.`); save(); return true;
    }
    on('POST', '/kanban/(\\d+)/modelos/([\\w-]+)/gerar', async ([id, mid], _, b, user) => {
      ligado(); const def = MOD.achar(mid, enviados()); const x = await negocio(id), valores = b.valores || {}; const arquivos = MOD.gerar(def, valores, { dir: dirModelos, usuario: ator(user) }); limpaJobs();
      const hist = (d().gerados ||= []), versao = def.participantes ? 1 : hist.filter(g => g.negocio === id && g.modelo === def.id).reduce((t, g) => Math.max(t, g.versao), 0) + 1;
      if (versao > 1) for (const a of arquivos) a.nome = a.nome.replace(/(\.[A-Za-z0-9]+)$/, ` (v${versao})$1`);
      for (const a of arquivos) hist.push({ negocio: id, modelo: def.id, modeloNome: def.nome, nome: a.nome, versao, em: new Date().toISOString(), por: ator(user) }); if (hist.length > 1500) hist.splice(0, hist.length - 1500);
      if (def.participantes) { const un = unidadeDe(x, indices()); (d().participantes ||= {})[un ? digitos(un.bkn) : id] = String(valores.participantes || '').slice(0, 20000); }
      const job = { id: `j${Date.now().toString(36)}${++seqJob}`, negocio: id, mid, valores, anexando: false, criado: Date.now(), arquivos, total: arquivos.length, anexados: 0, estado: b.anexar === false ? 'ok' : 'rodando', erro: '' }; jobs.set(job.id, job);
      if (def.id === 'certificado-bpm') job.aposAnexo = () => marcarItem(id, 'Treinamento de boas práticas', 'Certificados já foram gerados', user);
      auditar(id, user, `Gerou ${arquivos.length} documento(s) do modelo "${def.nome}"${versao > 1 ? ' (v' + versao + ')' : ''}.`); save();
      store.log('bk', `Solicitação ${id}: ${arquivos.length} documento(s) gerado(s) do modelo "${def.nome}" por ${ator(user)}`);
      if (b.anexar !== false) iniciaAnexo(job, user);
      return { ok: true, job: job.id, estado: job.estado, total: job.total, versao, arquivos: arquivos.map(a => ({ nome: a.nome, mime: a.mime })) };
    });
    on('POST', '/kanban/jobs/([\\w]+)/anexar', async ([jid], _, __, user) => { const j = jobs.get(jid); need(j, 'Esta geração já expirou. Gere de novo.', 404); need(!j.anexando && j.estado !== 'rodando', 'Os arquivos já foram anexados ou estão sendo anexados.'); iniciaAnexo(j, user); return { ok: true, estado: j.estado, total: j.total }; });
    on('GET', '/kanban/jobs/([\\w]+)', async ([jid]) => { const j = jobs.get(jid); need(j, 'Esta geração já expirou. Gere de novo (os arquivos anexados continuam no negócio).', 404); return { estado: j.estado, anexando: j.anexando, anexados: j.anexados, total: j.total, erro: j.erro, arquivos: j.arquivos.map(a => ({ nome: a.nome, mime: a.mime })) }; });
    on('GET', '/kanban/jobs/([\\w]+)/arquivo/(\\d+)', async ([jid, i]) => { const j = jobs.get(jid), a = j && j.arquivos[Number(i)]; need(a, 'Arquivo não encontrado ou expirado.', 404); return { nome: a.nome, mime: a.mime, dados: a.dados.toString('base64') }; });
    on('POST', '/kanban/(\\d+)/unidade', async ([id], _, b) => {   // cria a unidade a partir do negócio (BKN do título ou dos campos da unidade)
      ligado(); const m = await meta(), x = await negocio(id), bkn = digitos(b.bkn || x[UF('bkn')] || bknDe(x.TITLE)); need(bkn, 'Informe o BKN da unidade (o título do card não traz).'); need(!dupBkn(bkn), `Já existe a unidade BKN ${bkn}.`);
      const nome = String(b.nome || x[UF('unidade')] || String(x.TITLE || '').replace(/^.*?BKN\s*[:#\-]?\s*\d+\s*[—–\-:]*\s*/i, '') || `Unidade ${bkn}`).trim().slice(0, 120), base = { bkn, nome, empresaBitrixId: Number(x.COMPANY_ID) ? String(x.COMPANY_ID) : '' };
      for (const s of SYNC) if (!['bkn', 'unidade'].includes(s.k) && m.tem(UF(s.k))) { const v = valorDeal(s, x, m); if (v) base[{ cnpj: 'cnpj', endereco: 'endereco', cep: 'cep', cidade: 'cidade', uf: 'uf', licenca: 'licenca', licVal: 'licencaValidade', necRt: 'necessitaRt', virada: 'previsaoVirada' }[s.k] || '_'] = v; }
      base.rt = { nome: String(x[UF('rtNome')] || ''), crn: String(x[UF('rtCrn')] || ''), validade: dia(x[UF('rtVal')]), anterior: String(x[UF('rtAnt')] || '') };
      const u = { id: B.uid('bk'), ...B.validaUnidade(base) }; d().unidades.push(u); save(); store.log('bk', `Unidade ${bkn} criada a partir da solicitação ${id}`); return { ok: true, unidade: { id: u.id, bkn: u.bkn, nome: u.nome } };
    });
  }
  return { rotas, kanban, avisar, retomarJobs, sincronizar: async () => { if (!bitrix.enabled) return null; const m = await meta(true), deals = await funil.negocios(CAT, [m.tipoCod, ...DEFS.map(x => 'UF_CRM_' + x.nome)]); return sincronizarUnidades(deals, m, indices()); } };
}
module.exports = { createSolic, DEFS, CAT };
