'use strict';
// Acesso do Portal ao Bitrix24. Só o servidor fala com o Bitrix; o navegador da parceira nunca.
// Toda função recebe a empresa (parceira) vinda da sessão e confere a quem o item pertence antes de ler ou gravar.
const crypto = require('node:crypto');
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
// Recusa do orçamento: o motivo vai para o campo "Motivo de encerramento" (MOTENC) neste formato, que o CRM lê
// (crm/dominio/recusas.js, MOTIVOS e PREFIXO: os dois lados têm de usar o mesmo texto), e para a linha do tempo do negócio.
const MOTIVOS_RECUSA = ['Preço', 'Cliente desistiu', 'Prazo', 'Outro'];
const PREFIXO_RECUSA = 'Recusa do orçamento: ';
const textoDaRecusa = (motivo, detalhe) => `${PREFIXO_RECUSA}${motivo}${detalhe ? ` — ${detalhe}` : ''}`;
// Documento monitorado na tela da parceira: só o mascarado e uma referência opaca (o documento inteiro nunca vai ao navegador).
const refMonitorado = (empresaId, doc) => crypto.createHash('sha256').update(`${Number(empresaId)}|${String(doc).replace(/\D/g, '')}`).digest('hex').slice(0, 16);

class NaoPertence extends Error { constructor() { super('Registro não encontrado.'); this.status = 404; } }
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const FORA = 'O Bitrix24 não respondeu como esperado. Tente de novo em instantes.';
const OCUPADO = 'O Bitrix24 está ocupado ou fora de alcance agora. Aguarde um instante e tente de novo.';
// Só leitura é repetida depois de limite, 503 ou queda de rede: repetir add/upload/comentário poderia gravar duas vezes.
const LEITURA = /(^|\.)(get|list|getchildren|fields)$|^batch$|^server\.time$/;   // o batch daqui só leva leituras (veja ultimasRespostas)
const MAX_PAGINAS = 40;
// Dia de hoje em Brasília (AAAA-MM-DD): às 22h de 31/12 aqui ainda é 31/12, embora em UTC já seja 1º/1.
const DIA_BR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const hojeBR = (ms = Date.now()) => DIA_BR.format(new Date(ms));
const anoBR = () => hojeBR().slice(0, 4);
const cpfComPontos = (d) => `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const dx = (c) => `UF_CRM_DX_${c}`;
const sim = (v) => v === '1' || v === 1 || v === true || v === 'Y';
const ler = (txt, padrao) => { try { const v = JSON.parse(txt || ''); return v ?? padrao; } catch { return padrao; } };
const limpo = (nome) => String(nome || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

// opcoes (para testes): esperas entre tentativas (ms), simultaneos (chamadas no ar), validadeNome (ms do cache de nomes).
function criar(webhook, buscar = fetch, opcoes = {}) {
  const base = String(webhook || '').replace(/\/+$/, '') + '/';
  const ESPERAS = opcoes.esperas || [1000, 2500, 5000], SIMULTANEOS = opcoes.simultaneos || 2, VALIDADE_NOME = opcoes.validadeNome ?? 3600000;

  // ---- fila: no máximo SIMULTANEOS chamadas no ar; o Bitrix24 recusa rajadas (QUERY_LIMIT_EXCEEDED) ----
  let noAr = 0, escritas = 0; const espera = [];
  const vaga = () => { if (noAr < SIMULTANEOS) { noAr++; return Promise.resolve(); } return new Promise((ok) => espera.push(ok)); };
  const devolver = () => { const proximo = espera.shift(); if (proximo) proximo(); else noAr--; };
  // Uma ida ao Bitrix24. Devolve { d } ou { falha: { classe: 'limite' | 'rede' | 'tempo' | 'resposta', codigo, descricao } }.
  async function umaVez(metodo, corpo) {
    let r, d;
    try {
      r = await buscar(base + metodo, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo, signal: AbortSignal.timeout(40000) });
      d = await r.json().catch(() => null);
    } catch (e) {
      const tempo = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
      return { falha: { classe: tempo ? 'tempo' : 'rede', codigo: tempo ? 'TEMPO_ESGOTADO' : 'REDE', descricao: `${(e && e.message) || e} ${(e && e.cause && e.cause.code) || ''}` } };
    }
    if (!d || typeof d !== 'object') d = {};
    const status = Number(r.status) || 0;
    if (r.ok && !d.error) return { d };
    const codigo = typeof d.error === 'string' && d.error ? d.error : `HTTP_${status}`;
    return { falha: { classe: codigo === 'QUERY_LIMIT_EXCEEDED' || status === 503 ? 'limite' : 'resposta', codigo, descricao: String(d.error_description || ''), status } };
  }
  const naoExiste = (f) => f.classe === 'resposta' && f.codigo !== 'ERROR_METHOD_NOT_FOUND' && (/NOT_FOUND/.test(f.codigo) || /not found|could not find|does not exist|não encontrad/i.test(f.descricao));
  async function chamar(metodo, params = {}) {
    if (base === '/') throw erro(503, 'A ligação com o Bitrix24 não está configurada.');
    const corpo = JSON.stringify(params), repete = LEITURA.test(metodo);
    if (!repete) escritas++;   // leitura já a caminho antes de uma gravação não é mais aproveitada (veja casos)
    await vaga();
    let r;
    try {
      for (let n = 0; ; n++) {
        r = await umaVez(metodo, corpo);
        if (!r.falha || !repete || n >= ESPERAS.length || !['limite', 'rede'].includes(r.falha.classe)) break;
        await dormir(ESPERAS[n]);
      }
    } finally { devolver(); }
    if (!r.falha) return r.d;
    const f = r.falha, detalhe = `${metodo}: ${f.codigo}${f.status ? ` (HTTP ${f.status})` : ''} ${f.descricao}`.trim();
    if (f.classe !== 'resposta') throw Object.assign(erro(503, OCUPADO), { codigo: f.codigo, detalhe });
    throw Object.assign(erro(502, FORA), { codigo: f.codigo, naoExiste: naoExiste(f), detalhe });
  }
  async function todos(metodo, params) {
    const itens = []; let inicio = 0;
    for (let i = 0; ; i++) {
      const d = await chamar(metodo, { ...params, start: inicio });
      itens.push(...(Array.isArray(d.result) ? d.result : []));
      // a 1ª página diz o total: as outras vêm ao mesmo tempo (pela fila), e não uma atrás da outra
      const passo = Number(d.next), total = Number(d.total);
      if (i === 0 && passo > 0 && total > passo && Math.ceil(total / passo) <= MAX_PAGINAS) {
        const resto = await Promise.all(Array.from({ length: Math.ceil(total / passo) - 1 }, (_, k) => chamar(metodo, { ...params, start: passo * (k + 1) })));
        for (const r of resto) itens.push(...(Array.isArray(r.result) ? r.result : []));
        break;
      }
      if (d.next == null) break;
      if (i + 1 >= MAX_PAGINAS) { console.error(new Date().toISOString(), `Bitrix24: ${metodo} cortado em ${MAX_PAGINAS} páginas (${itens.length} de ${d.total ?? '?'} itens).`); break; }
      inicio = d.next;
    }
    return itens;
  }

  // ---- dicionários (etapas e listas), renovados a cada 10 minutos; quem chega durante a carga espera a mesma carga ----
  let meta = null, metaEm = 0, carregando = null;
  async function carregar() {
    // as etapas de todos os funis e as listas dos campos numa ida só; o que não vier inteiro no lote é lido à parte
    const funis = Object.entries(FUNIL), cmd = Object.fromEntries(funis.map(([nome, id]) => [nome, `crm.status.list?${new URLSearchParams([['filter[ENTITY_ID]', `DEAL_STAGE_${id}`], ['order[SORT]', 'ASC']])}`]));
    cmd.listas = `crm.deal.userfield.list?${new URLSearchParams([['filter[USER_TYPE_ID]', 'enumeration']])}`;
    const lote = (await chamar('batch', { halt: 0, cmd })).result || {}, veio = lote.result || {}, segue = lote.result_next || {};
    const lidas = (k, metodo, params) => (Array.isArray(veio[k]) && veio[k].length && segue[k] == null ? veio[k] : todos(metodo, params));
    const etapas = {};
    for (const [nome, id] of funis) {
      const l = await lidas(nome, 'crm.status.list', { filter: { ENTITY_ID: `DEAL_STAGE_${id}` }, order: { SORT: 'ASC' } });
      etapas[nome] = l.map((s) => ({ id: s.STATUS_ID, nome: s.NAME, tipo: s.SEMANTICS === 'S' ? 'G' : s.SEMANTICS === 'F' ? 'P' : 'A' }));
    }
    const listas = {};
    for (const f of await lidas('listas', 'crm.deal.userfield.list', { filter: { USER_TYPE_ID: 'enumeration' } })) {
      if (f.FIELD_NAME.startsWith('UF_CRM_DX_')) listas[f.FIELD_NAME] = (f.LIST || []).map((v) => ({ id: String(v.ID), nome: v.VALUE }));
    }
    meta = { etapas, listas }; metaEm = Date.now();
    return meta;
  }
  function dic() {
    if (meta && Date.now() - metaEm < 600000) return Promise.resolve(meta);
    if (!carregando) { carregando = carregar().finally(() => { carregando = null; }); carregando.catch(() => {}); }
    // venceu há pouco: a tela segue com o de antes e o novo chega por trás
    return meta && Date.now() - metaEm < 2400000 ? Promise.resolve(meta) : carregando;
  }
  // A página está abrindo: dicionário carregado e conexão aberta antes do primeiro pedido. Só adianta; nunca lança.
  let aquecidoEm = 0;
  function aquecer() {
    if (base === '/' || Date.now() - aquecidoEm < 40000) return Promise.resolve();
    aquecidoEm = Date.now();
    return Promise.all([dic(), chamar('server.time')]).then(() => {}, () => {});
  }

  // ---- uma gravação por vez em cada negócio: quem chega depois espera e relê o negócio já gravado ----
  const vezes = new Map();
  function umPorVez(id, fn) {
    const chave = /^\d{1,12}$/.test(String(id)) ? String(Number(id)) : String(id), antes = vezes.get(chave) || Promise.resolve();
    const minha = antes.then(() => fn());
    const fim = minha.then(() => {}, () => {});
    vezes.set(chave, fim);
    fim.then(() => { if (vezes.get(chave) === fim) vezes.delete(chave); });
    return minha;
  }
  // Negócio recém-criado cujo passo seguinte falhou: apaga para não ficar pela metade (nem virar duplicata na nova tentativa).
  async function desfazer(id, e) {
    try { await chamar('crm.deal.delete', { id: Number(id) }); }
    catch (e2) { console.error(new Date().toISOString(), `Portal: negócio ${id} ficou pela metade e não foi apagado —`, e2.detalhe || e2.message); }
    throw e;
  }
  const nomeDe = (m, campo, id) => (m.listas[dx(campo)] || []).find((v) => v.id === String(id))?.nome || '';
  const idDe = (m, campo, nome) => (m.listas[dx(campo)] || []).find((v) => v.nome === nome)?.id || null;
  const etapaDe = (m, funil, id) => m.etapas[funil].find((e) => e.id === id) || { id, nome: String(id || ''), tipo: 'A' };
  const idEtapa = (m, funil, nome) => { const e = m.etapas[funil].find((x) => x.nome === nome); if (!e) throw erro(500, `Etapa ausente no Bitrix24: ${nome}`); return e.id; };

  // Nomes de usuários do Bitrix24 (advogado, responsável): em lote de até 50, guardados por VALIDADE_NOME.
  // Quem pede um nome já a caminho espera a mesma busca; busca que falhou não fica guardada (a próxima tela tenta de novo).
  const nomes = new Map();
  async function nomesDe(lista) {
    const ids = [...new Set([].concat(lista || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))], agoraMs = Date.now();
    const faltam = ids.filter((id) => { const n = nomes.get(id); return !n || agoraMs - n.em > VALIDADE_NOME; });
    for (let i = 0; i < faltam.length; i += 50) {
      const lote = faltam.slice(i, i + 50);
      const busca = todos('user.get', { FILTER: { ID: lote } }).then((l) => new Map(l.map((u) => [Number(u.ID), [u.NAME, u.LAST_NAME].filter(Boolean).join(' ')])));
      for (const id of lote) {
        const e = { em: agoraMs, p: busca.then((m) => m.get(id) || '') };
        e.p.catch(() => { if (nomes.get(id) === e) nomes.delete(id); });
        nomes.set(id, e);
      }
    }
    const v = await Promise.all(ids.map((id) => nomes.get(id).p.catch(() => '')));
    return new Map(ids.map((id, i) => [id, v[i]]));
  }
  const nomeEm = (mapa, id) => mapa.get(Number(id)) || '';
  async function contatos(ids) {
    const mapa = new Map(); ids = [...new Set(ids.map(Number).filter(Boolean))];
    for (let i = 0; i < ids.length; i += 50) for (const c of await todos('crm.contact.list', { filter: { ID: ids.slice(i, i + 50) }, select: ['ID', 'NAME', 'LAST_NAME', CPF] })) {
      mapa.set(Number(c.ID), { nome: [c.NAME, c.LAST_NAME].filter(Boolean).join(' '), cpf: R.mascara(String(c[CPF] || '').replace(/\D/g, '')) });
    }
    return mapa;
  }
  // O CPF pode estar gravado só com dígitos ou com a pontuação de quem digitou no Bitrix24: procura as duas formas e confere os dígitos.
  async function contatosPorCpf(cpf, select) {
    const d = String(cpf || '').replace(/\D/g, '');
    if (d.length !== 11) return [];
    const l = (await chamar('crm.contact.list', { filter: { [CPF]: [d, cpfComPontos(d)] }, select: [...new Set([...select, CPF])], order: { ID: 'ASC' } })).result || [];
    return l.filter((c) => String(c[CPF] || '').replace(/\D/g, '') === d);
  }

  // ---- processo da defesa ----
  const processoDaDefesa = (m, dados) => ({ TITLE: `Defesa · ${dados.processo} — ${dados.autor}`, [dx('CONTRA')]: idDe(m, 'CONTRA', dados.contra), [dx('PROCESSO')]: dados.processo, [dx('TRIBUNAL')]: dados.tribunal, [dx('AUTOR')]: dados.autor,
    [dx('TIPOACAO')]: dados.tipoAcao, [dx('AREM')]: dados.ar, [dx('PRZDEFESA')]: dados.ar ? R.somaProcessuais(dados.ar, 15) : '', [dx('AUDIENCIA')]: dados.audienciaEm ? 1 : 0, [dx('AUDEM')]: dados.audienciaEm, [dx('RESUMO')]: dados.resumo });
  // O mesmo processo (20 dígitos) em outra defesa em andamento da própria empresa, captada ou pedida à mão.
  async function semDefesaRepetida(m, empresaId, processo, menos) {
    const so = (v) => String(v || '').replace(/\D/g, ''), n = so(processo);
    const r = (await listar(empresaId, 'casos')).find((d) => Number(d.ID) !== Number(menos) && so(d[dx('PROCESSO')]) === n && nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA && etapaDe(m, 'casos', d.STAGE_ID).tipo === 'A');
    if (r) { const e = etapaDe(m, 'casos', r.STAGE_ID).nome; throw erro(409, `Este processo já está em Consulta CPF/CNPJ: ${r[dx('NUMERO')] || `#${r.ID}`} (${e}). Continue por lá.`); }
  }

  // ---- cliente da indicação ----
  const servico = (m, dados) => ({ [dx('TESE')]: idDe(m, 'TESE', dados.tese), [dx('PROCED')]: idDe(m, 'PROCED', dados.procedimento), [dx('URGENTE')]: dados.urgente ? 1 : 0, [dx('RESUMO')]: dados.resumo,
    [dx('ORCSIT')]: idDe(m, 'ORCSIT', COM_ORCAMENTO.includes(dados.tese) ? 'Aguardando' : 'Não se aplica') });
  // O mesmo cliente com o mesmo serviço em andamento, só na carteira da PRÓPRIA parceira. Outro contrato do cliente entra pela incidental.
  async function semRepetida(m, empresaId, ids, tese, menos) {
    const l = ids.length ? await listar(empresaId, 'casos', { CONTACT_ID: ids }) : [];
    const r = l.find((d) => Number(d.ID) !== Number(menos) && etapaDe(m, 'casos', d.STAGE_ID).tipo === 'A' && nomeDe(m, 'TESE', d[dx('TESE')]) === tese);
    if (r) throw erro(409, `Este cliente já tem a indicação ${r[dx('NUMERO')] || `#${r.ID}`} em andamento para o mesmo serviço. Se for outro contrato, use a indicação incidental.`);
  }
  // O número novo entra ao lado do que já está no cadastro, nunca no lugar dele. A parceira não fica sabendo do que já existia.
  async function somarTelefone(contato, telefone) {
    const so = (v) => { const n = String(v || '').replace(/\D/g, ''); return n.length > 11 && n.startsWith('55') ? n.slice(2) : n; };
    if ([].concat(contato.PHONE || []).some((x) => x && so(x.VALUE) === telefone)) return '';
    await chamar('crm.contact.update', { id: Number(contato.ID), fields: { PHONE: [{ VALUE: telefone, VALUE_TYPE: 'MOBILE' }] } });
    return `WhatsApp do cliente informado nesta indicação: (${telefone.slice(0, 2)}) ${telefone.slice(2, -4)}-${telefone.slice(-4)}.`;
  }
  // O cliente é um só por CPF, mesmo quando mais de uma parceira o indica. Se o nome que esta parceira digitou (fica no título da
  // indicação) é de outra pessoa que o do cadastro, ela continua vendo o que digitou: o Portal não revela o nome de um CPF alheio.
  const pontas = (v) => { const p = String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/).filter(Boolean); return `${p[0] || ''} ${p[p.length - 1] || ''}`; };
  const mesmaPessoa = (a, b) => pontas(a) === pontas(b);
  const nomeParaParceira = (titulo, cadastro) => {
    const partes = String(titulo || '').split(' — '), tese = partes.pop();
    return partes.length && TESES_PORTAL.includes(tese) && !mesmaPessoa(partes.join(' — '), cadastro) ? partes.join(' — ') : cadastro;
  };
  // Aviso só para a equipe: comentário sem a marca do Portal, que a parceira não vê e o CRM mostra no histórico.
  const avisarEquipe = (id, texto) => (texto ? chamar('crm.timeline.comment.add', { fields: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal', COMMENT: texto } }).catch((e) => console.error('aviso à equipe', e.detalhe || e.message)) : null);
  async function clienteDaIndicacao(m, empresaId, dados, tese, menos) {
    const achados = await contatosPorCpf(dados.cpf, ['ID', 'PHONE', 'NAME', 'LAST_NAME']);
    await semRepetida(m, empresaId, achados.map((c) => Number(c.ID)), tese, menos);
    if (achados[0]) return { contato: Number(achados[0].ID), recado: await somarTelefone(achados[0], dados.telefone),
      alerta: mesmaPessoa(dados.nome, [achados[0].NAME, achados[0].LAST_NAME].filter(Boolean).join(' ')) ? '' : `Confira o cliente: a parceira informou o nome "${dados.nome}", diferente do cadastro que já existe com este CPF.` };
    const p = dados.nome.split(/\s+/);
    return { contato: Number((await chamar('crm.contact.add', { fields: { NAME: p[0], LAST_NAME: p.slice(1).join(' '), [CPF]: dados.cpf, PHONE: [{ VALUE: dados.telefone, VALUE_TYPE: 'MOBILE' }], OPENED: 'Y' } })).result), recado: '' };
  }
  // Fica na conversa do caso, que a DEXSATA lê. O dado já está gravado: se o recado falhar, a indicação não se perde.
  async function recadoDaParceira(id, autor, texto) {
    if (texto) await chamar('crm.timeline.comment.add', { fields: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal', COMMENT: `${MARCA_PARCEIRA} ${String(autor || '').split(' <')[0]}\n${texto}` } }).catch((e) => console.error('recado da parceira', e.message));
  }

  // ---- leitura de negócios: lista SEMPRE filtrada pela empresa; abertura confere dono e funil ----
  async function listar(empresaId, funil, filtroExtra = {}) {
    const l = await todos('crm.deal.list', { filter: { CATEGORY_ID: FUNIL[funil], COMPANY_ID: Number(empresaId), ...filtroExtra }, select: ['*', 'UF_*'], order: { ID: 'DESC' } });
    return l.filter((d) => Number(d.COMPANY_ID) === Number(empresaId) && Number(d.CATEGORY_ID) === FUNIL[funil]);
  }
  async function bruto(empresaId, funil, id) {
    if (!/^\d{1,12}$/.test(String(id))) throw new NaoPertence();
    let d;
    try { d = (await chamar('crm.deal.get', { id: Number(id) })).result; } catch (e) { if (e.naoExiste) throw new NaoPertence(); throw e; }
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

  function caso(m, d, cs, nm) {
    const e = etapaDe(m, 'casos', d.STAGE_ID), tese = nomeDe(m, 'TESE', d[dx('TESE')]), ck = lista(m, d);
    const contato = cs.get(Number(d.CONTACT_ID)) || { nome: '', cpf: '' }, c = { cpf: contato.cpf, nome: nomeParaParceira(d.TITLE, contato.nome) };
    return {
      id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, titulo: d.TITLE || '', defesa: tese === DEFESA, tese, procedimento: nomeDe(m, 'PROCED', d[dx('PROCED')]),
      origem: nomeDe(m, 'ORIGEM', d[dx('ORIGEM')]), etapa: e.nome, etapaTipo: e.tipo, cliente: c.nome, cpf: c.cpf, urgente: sim(d[dx('URGENTE')]), resumo: d[dx('RESUMO')] || '',
      criadoEm: d.DATE_CREATE || '', enviadoEm: d[dx('ENVEM')] || '', anuenciaEm: d[dx('ANUEM')] || '', distribuidoEm: d[dx('DISTEM')] || '', aceiteEm: d[dx('ACEITEEM')] || '',
      limiteProtocolo: d[dx('LIMPROT')] || '', protocoladoEm: d[dx('PROTEM')] || '', processo: d[dx('PROCESSO')] || '', tribunal: d[dx('TRIBUNAL')] || '', parteContraria: d[dx('PARTECONT')] || '',
      fase: nomeDe(m, 'FASE', d[dx('FASE')]), faseDetalhe: d[dx('FASEDET')] || '', faseEm: d[dx('FASEEM')] || '', ultimaMovimentacao: d[dx('ULTMOVEM')] || '',
      advogado: nomeEm(nm, d[dx('ADVOGADO')]), resultado: nomeDe(m, 'RESULTADO', d[dx('RESULTADO')]), motivoEncerramento: d[dx('MOTENC')] || '',
      orcamentoValor: Number(String(d[dx('ORCVALOR')] || '').split('|')[0]) || 0, orcamentoSituacao: nomeDe(m, 'ORCSIT', d[dx('ORCSIT')]), orcamentoEm: d[dx('ORCEM')] || '',
      contra: nomeDe(m, 'CONTRA', d[dx('CONTRA')]), documentoMonitorado: R.mascara(d[dx('DOCMONIT')] || ''), autor: d[dx('AUTOR')] || '', tipoAcao: d[dx('TIPOACAO')] || '', captadoEm: d[dx('CAPTEM')] || '',
      arEm: d[dx('AREM')] || '', prazoDefesa: d[dx('PRZDEFESA')] || '', audiencia: sim(d[dx('AUDIENCIA')]), audienciaEm: d[dx('AUDEM')] || '', casoOrigem: Number(d[dx('CASOORIG')]) || 0,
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
    const procurar = async () => ((await chamar('disk.folder.getchildren', { id: pai, filter: { NAME: nome } })).result || []).find((f) => f.NAME === nome && String(f.TYPE) === 'folder');
    const achada = await procurar();
    if (achada) return Number(achada.ID);
    try { return Number((await chamar('disk.folder.addsubfolder', { id: pai, data: { NAME: nome } })).result.ID); }
    catch (e) {
      // "Já existe" (DISK_OBJ_22000): outro envio criou a mesma pasta entre a procura e a criação. Usa a que está lá.
      if (e.codigo !== 'DISK_OBJ_22000' && !/já existe|already exists/i.test(e.detalhe || '')) throw e;
      const agora = await procurar();
      if (!agora) throw e;
      return Number(agora.ID);
    }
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
    let f;
    try { f = (await chamar('disk.file.get', { id: Number(arquivoId) })).result; }
    catch (e) { if (e.naoExiste) throw erro(404, 'Este arquivo não está mais disponível. Fale com a DEXSATA.'); throw e; }
    const r = await buscar(f.DOWNLOAD_URL, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw erro(502, 'Não foi possível baixar o arquivo.');
    return { nome: f.NAME, bytes: Buffer.from(await r.arrayBuffer()) };
  }

  // ---- conversa (linha do tempo): a parceira só vê o que ela escreveu e o que a DEXSATA marcou para ela ----
  async function conversa(id) {
    const l = await todos('crm.timeline.comment.list', { filter: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal' }, select: ['ID', 'CREATED', 'COMMENT', 'AUTHOR_ID'], order: { ID: 'ASC' } });
    const saida = [], nm = await nomesDe(l.filter((c) => String(c.COMMENT || '').startsWith(MARCA_DEXSATA)).map((c) => c.AUTHOR_ID));
    for (const c of l) {
      const t = String(c.COMMENT || '');
      if (t.startsWith(MARCA_PARCEIRA)) { const [cab, ...resto] = t.slice(MARCA_PARCEIRA.length).split('\n'); saida.push({ de: 'parceira', quem: cab.trim(), texto: resto.join('\n').trim(), quando: c.CREATED, id: Number(c.ID) }); }
      else if (t.startsWith(MARCA_DEXSATA)) saida.push({ de: 'dexsata', quem: nomeEm(nm, c.AUTHOR_ID) || 'DEXSATA', texto: t.slice(MARCA_DEXSATA.length).trim(), quando: c.CREATED, id: Number(c.ID) });
    }
    return saida;
  }
  const comentar = (id, autor, texto) => chamar('crm.timeline.comment.add', { fields: { ENTITY_ID: Number(id), ENTITY_TYPE: 'deal', COMMENT: `${MARCA_PARCEIRA} ${autor}\n${texto}` } });

  // Conversas em que a ÚLTIMA mensagem é da DEXSATA, dos negócios da própria empresa: casos enviados (os em aberto
  // primeiro), prazos e chamados, encerrados também: a resposta final não pode se perder. Lê só os comentários mais novos de cada um, 50 negócios por ida ao Bitrix24.
  async function ultimasRespostas(empresaId) {
    const m = await dic(), [casos, chamados, prazos] = await Promise.all([api.casos(empresaId), listar(empresaId, 'chamados'), listar(empresaId, 'prazos')]);
    const alvos = [...casos.filter((c) => c.etapa !== 'Rascunho').sort((x, y) => (y.etapaTipo === 'A') - (x.etapaTipo === 'A')).slice(0, 200).map((c) => ({ tipo: 'caso', id: c.id, numero: c.numero, titulo: c.cliente || c.autor })),
      ...prazos.slice(0, 100).map((d) => ({ tipo: 'prazo', id: Number(d.ID), numero: 'Prazo', titulo: d.TITLE || '' })),
      ...chamados.filter((d) => etapaDe(m, 'chamados', d.STAGE_ID).nome !== 'Aberto').slice(0, 50).map((d) => ({ tipo: 'chamado', id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, titulo: d.TITLE || '' }))];
    const saida = [];
    for (let i = 0; i < alvos.length; i += 50) {
      const lote = alvos.slice(i, i + 50), cmd = {};
      for (const a of lote) cmd[`n${a.id}`] = `crm.timeline.comment.list?${new URLSearchParams([['filter[ENTITY_ID]', a.id], ['filter[ENTITY_TYPE]', 'deal'], ['select[0]', 'ID'], ['select[1]', 'CREATED'], ['select[2]', 'COMMENT'], ['order[ID]', 'DESC'], ['start', 0]])}`;
      const r = ((await chamar('batch', { halt: 0, cmd })).result || {}).result || {};
      for (const a of lote) {
        const l = (Array.isArray(r[`n${a.id}`]) ? r[`n${a.id}`] : []).slice().sort((x, y) => Number(y.ID) - Number(x.ID));
        const u = l.find((c) => [MARCA_DEXSATA, MARCA_PARCEIRA].some((k) => String(c.COMMENT || '').startsWith(k)));
        if (u && String(u.COMMENT).startsWith(MARCA_DEXSATA)) saida.push({ ...a, msg: Number(u.ID), quando: u.CREATED, texto: String(u.COMMENT).slice(MARCA_DEXSATA.length).trim().slice(0, 140) });
      }
    }
    return saida.sort((a, b) => b.msg - a.msg);
  }

  const casosNoAr = new Map();
  const api = {
    aquecer,
    FUNIL, TESES_PORTAL, COM_ORCAMENTO, COM_PROCEDIMENTO, DEFESA,
    async opcoes() { const m = await dic(); return { teses: TESES_PORTAL, comOrcamento: COM_ORCAMENTO, comProcedimento: COM_PROCEDIMENTO, procedimentos: (m.listas[dx('PROCED')] || []).map((v) => v.nome), motivosBaixa: (m.listas[dx('MOTBAIXA')] || []).map((v) => v.nome), destinos: (m.listas[dx('DESTINO')] || []).map((v) => v.nome) }; },

    async empresa(id) {
      const d = (await chamar('crm.company.get', { id: Number(id) })).result;
      return { id: Number(d.ID), nome: d.TITLE || '', tipo: String(d.COMPANY_TYPE || ''), codigo: d[dx('CODIGO')] || '', cnpj: R.mascara(String(d.UF_CRM_CNPJ || '').replace(/\D/g, '')),
        monitorados: [].concat(d[dx('DOCSMONIT')] || []).filter(Boolean).map((t) => { const [tipo, doc, nome, papel] = String(t).split('|'); return { tipo, documento: R.mascara(doc || ''), nome: nome || '', papel: papel || '', ref: refMonitorado(d.ID, doc || '') }; }) };
    },
    // DOCSMONIT é gravado inteiro: uma alteração por vez em cada empresa, relendo a empresa dentro da vez (inclusão e remoção).
    incluirMonitorado(empresaId, m) {
      return umPorVez(`empresa:${Number(empresaId)}`, async () => {
        const d = (await chamar('crm.company.get', { id: Number(empresaId) })).result;
        const atuais = [].concat(d[dx('DOCSMONIT')] || []).filter(Boolean);
        if (atuais.some((t) => String(t).split('|')[1] === m.documento)) throw erro(409, 'Este documento já é monitorado.');
        if (atuais.length >= 20) throw erro(400, 'Limite de 20 documentos monitorados.');
        await chamar('crm.company.update', { id: Number(empresaId), fields: { [dx('DOCSMONIT')]: [...atuais, [m.tipo, m.documento, m.nome, m.papel].join('|')] } });
      });
    },
    // Tira um item de DOCSMONIT da empresa da sessão. documento: os dígitos do CPF/CNPJ ou a referência (ref) que a lista mostrou.
    // Devolve o que saiu ({ tipo, documento (só dígitos, para o servidor mascarar), nome }). Lista vazia vai como [''] (limpa o campo).
    removerMonitorado(empresaId, documento) {
      return umPorVez(`empresa:${Number(empresaId)}`, async () => {
        const d = (await chamar('crm.company.get', { id: Number(empresaId) })).result;
        const atuais = [].concat(d[dx('DOCSMONIT')] || []).filter(Boolean);
        const i = atuais.findIndex((t) => { const doc = String(String(t).split('|')[1] || '').replace(/\D/g, ''); return !!doc && (doc === documento || refMonitorado(empresaId, doc) === documento); });
        if (i < 0) throw erro(404, 'Este documento não está mais no monitoramento. Atualize a tela.');
        const [tipo, doc, nome] = String(atuais[i]).split('|'), resto = atuais.filter((_, k) => k !== i);
        await chamar('crm.company.update', { id: Number(empresaId), fields: { [dx('DOCSMONIT')]: resto.length ? resto : [''] } });
        return { tipo: tipo || '', documento: String(doc || '').replace(/\D/g, ''), nome: nome || '' };
      });
    },

    // O painel pede casos e prazos juntos, e prazos também lê os casos: a leitura que já está a caminho para a mesma
    // empresa é aproveitada, se nada foi gravado no Bitrix24 desde que ela saiu (nada fica guardado depois que ela termina).
    casos(empresaId) {
      const chave = Number(empresaId), ja = casosNoAr.get(chave);
      if (ja && ja.escritas === escritas) return ja.p;
      const e = { escritas, p: null };
      const p = e.p = (async () => {
        const m = await dic(), l = await listar(empresaId, 'casos');
        const [cs, nm] = await Promise.all([contatos(l.map((d) => d.CONTACT_ID)), nomesDe(l.map((d) => d[dx('ADVOGADO')]))]);
        return l.map((d) => caso(m, d, cs, nm));
      })().finally(() => { if (casosNoAr.get(chave) === e) casosNoAr.delete(chave); });
      casosNoAr.set(chave, e);
      return p;
    },
    ultimasRespostas,
    async resumoCaso(empresaId, id) { const m = await dic(), d = await bruto(empresaId, 'casos', id); return { id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, defesa: nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA }; },
    async caso(empresaId, id) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), cid = Number(d.ID);
      const [cs, irmaos, brutosPrazos, observacoes, nm] = await Promise.all([contatos([d.CONTACT_ID]),
        Number(d.CONTACT_ID) ? listar(empresaId, 'casos', { CONTACT_ID: Number(d.CONTACT_ID) }) : [], listar(empresaId, 'prazos', { [dx('CASO')]: cid }), conversa(cid), nomesDe([d[dx('ADVOGADO')]])]);
      const c = caso(m, d, cs, nm), casosPorId = new Map([[c.id, c]]);
      return { ...c, checklist: publico(lista(m, d)), outros: irmaos.filter((x) => Number(x.ID) !== cid).map((x) => ({ id: Number(x.ID), numero: x[dx('NUMERO')] || `#${x.ID}`, tese: nomeDe(m, 'TESE', x[dx('TESE')]), etapa: etapaDe(m, 'casos', x.STAGE_ID).nome, etapaTipo: etapaDe(m, 'casos', x.STAGE_ID).tipo })),
        prazos: brutosPrazos.map((p) => prazo(m, p, cs, casosPorId)), observacoes };
    },

    // O aviso de "cliente já cadastrado" só considera casos da PRÓPRIA parceira: nada sobre outras empresas é revelado.
    async cpfNaCarteira(empresaId, cpf) {
      const cont = await contatosPorCpf(cpf, ['ID', 'NAME', 'LAST_NAME']);
      if (!cont[0]) return { existe: false };
      const m = await dic(), l = await listar(empresaId, 'casos', { CONTACT_ID: Number(cont[0].ID) });
      if (!l.length) return { existe: false };
      return { existe: true, nome: nomeParaParceira(l[0].TITLE, [cont[0].NAME, cont[0].LAST_NAME].filter(Boolean).join(' ')), casos: l.map((d) => ({ id: Number(d.ID), aberto: etapaDe(m, 'casos', d.STAGE_ID).tipo === 'A', numero: d[dx('NUMERO')] || `#${d.ID}`, tese: nomeDe(m, 'TESE', d[dx('TESE')]), etapa: etapaDe(m, 'casos', d.STAGE_ID).nome })) };
    },

    criarIndicacao(empresaId, autor, dados) {
      return umPorVez(`indicacao:${Number(empresaId)}:${dados.casoOrigem ? `caso${dados.casoOrigem}` : dados.cpf}`, async () => {
        const m = await dic(); let contato = 0, recado = '', alerta = '';
        if (dados.casoOrigem) contato = Number((await bruto(empresaId, 'casos', dados.casoOrigem)).CONTACT_ID) || 0;
        else ({ contato, recado, alerta } = await clienteDaIndicacao(m, empresaId, dados, dados.tese));
        const campos = {
          TITLE: `${dados.nome} — ${dados.tese}`, CATEGORY_ID: FUNIL.casos, STAGE_ID: idEtapa(m, 'casos', 'Rascunho'), COMPANY_ID: Number(empresaId), CONTACT_ID: contato, OPENED: 'Y', ...servico(m, dados),
          [dx('ORIGEM')]: idDe(m, 'ORIGEM', dados.casoOrigem ? 'Indicação incidental' : 'Indicação'), [dx('ENVPOR')]: autor, [dx('CASOORIG')]: dados.casoOrigem || '',
        };
        const r = await this._numerar(Number((await chamar('crm.deal.add', { fields: campos })).result));
        await recadoDaParceira(r.id, autor, recado);
        await avisarEquipe(r.id, alerta);
        return r;
      });
    },
    // Numeração pelo ano de Brasília. Se não der para numerar, o negócio recém-criado é apagado e o erro volta para a tela.
    async _numerar(id) {
      const numero = `SOL-${anoBR()}-${String(id).padStart(4, '0')}`;
      try { await mudar(id, { [dx('NUMERO')]: numero }); } catch (e) { await desfazer(id, e); }
      return { id, numero };
    },

    // Corrigir o rascunho. Sem `tese`, muda só o resumo e a urgência. CPF e telefone em branco ficam como estão: a tela não os mostra inteiros.
    editarRascunho(empresaId, id, dados, autor) {
      return umPorVez(id, async () => {
        const m = await dic(), d = await bruto(empresaId, 'casos', id);
        if (etapaDe(m, 'casos', d.STAGE_ID).nome !== 'Rascunho') throw erro(409, 'Só é possível alterar enquanto for rascunho.');
        const campos = { [dx('RESUMO')]: dados.resumo, [dx('URGENTE')]: dados.urgente ? 1 : 0 }, recados = []; let alerta = '';
        if (dados.tese) {
          if (nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA) throw erro(409, 'Este rascunho é um pedido de defesa.');
          const incidental = !!Number(d[dx('CASOORIG')]);
          if (incidental && dados.resumo.length < 20) throw erro(400, 'Descreva o novo pedido em pelo menos 20 caracteres.');
          const atual = (await chamar('crm.contact.get', { id: Number(d.CONTACT_ID) })).result || {}, nomeAtual = nomeParaParceira(d.TITLE, [atual.NAME, atual.LAST_NAME].filter(Boolean).join(' '));
          let nome = nomeAtual;
          if (!incidental) {
            nome = dados.nome || nomeAtual;
            const cpfAtual = String(atual[CPF] || '').replace(/\D/g, ''), cpf = dados.cpf || cpfAtual;
            if (cpf !== cpfAtual) {
              if (!dados.telefone) throw erro(400, 'Com outro CPF, informe também o WhatsApp do cliente.');
              const r = await clienteDaIndicacao(m, empresaId, { ...dados, nome, cpf }, dados.tese, id);
              alerta = r.alerta; campos.CONTACT_ID = r.contato; recados.push(r.recado);
            } else {
              await semRepetida(m, empresaId, [Number(d.CONTACT_ID)], dados.tese, id);
              if (dados.telefone) recados.push(await somarTelefone(atual, dados.telefone));
              if (nome !== nomeAtual) {
                // O cadastro só muda quando o cliente não está em nenhum outro negócio; senão a correção vira recado para a DEXSATA.
                const usos = (await chamar('crm.deal.list', { filter: { CONTACT_ID: Number(d.CONTACT_ID) }, select: ['ID'] })).result || [];
                if (usos.every((x) => Number(x.ID) === Number(id))) { const p = nome.split(/\s+/); await chamar('crm.contact.update', { id: Number(d.CONTACT_ID), fields: { NAME: p[0], LAST_NAME: p.slice(1).join(' ') } }); }
                else recados.push(`Nome correto do cliente: ${nome}. Pedido de correção do cadastro.`);
              }
            }
          }
          Object.assign(campos, servico(m, dados), { TITLE: `${nome} — ${dados.tese}` });
        }
        await mudar(id, campos);
        const recado = recados.filter(Boolean).join('\n');
        await recadoDaParceira(id, autor, recado);
        await avisarEquipe(id, alerta);
        return { recado };
      });
    },

    // ---- documentos do checklist ----
    async _item(empresaId, id, item) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), ck = lista(m, d), i = ck.find((x) => x.item === item);
      if (!i) throw erro(400, 'Documento desconhecido.');
      const e = etapaDe(m, 'casos', d.STAGE_ID).nome;
      return { m, d, ck, i, editavel: ['Rascunho', 'Devolvida · complementar documentos', 'Aprovado · enviar documentos'].includes(e) };
    },
    async _gravar(d, ck) { const g = {}; for (const i of ck) if (i.situacao !== 'pendente') g[i.item] = { situacao: i.situacao, arquivos: i.arquivos, justificativa: i.justificativa }; await mudar(d.ID, { [dx('CHECKLIST')]: JSON.stringify(g) }); },
    // O checklist é gravado inteiro: uma alteração por vez em cada caso, relendo o negócio dentro da vez,
    // para que dois anexos simultâneos não apaguem um ao outro.
    anexar(empresaId, id, item, nome, base64) {
      return umPorVez(id, async () => {
        const { d, ck, i, editavel } = await this._item(empresaId, id, item);
        if (!editavel) throw erro(409, 'Este caso não aceita documentos nesta etapa.');
        if (i.multiplo && i.arquivos.length >= 10) throw erro(400, 'Este item já tem 10 arquivos. Remova um ou junte os PDFs.');
        if (!d[dx('NUMERO')]) d[dx('NUMERO')] = `SOL-${anoBR()}-${String(d.ID).padStart(4, '0')}`;
        const arq = await enviarArquivo(await pastaDoCaso(d, 'Pedido da parceira'), `${String(i.n).padStart(2, '0')} - ${nome}`, base64);
        i.arquivos = i.multiplo ? [...i.arquivos, arq] : [arq]; i.situacao = 'enviado'; i.justificativa = '';
        await this._gravar(d, ck);
        return publico(ck);
      });
    },
    // justificativa null desfaz o item; com n, tira só aquele arquivo.
    naoSeAplica(empresaId, id, item, justificativa, n) {
      return umPorVez(id, async () => {
        const { d, ck, i, editavel } = await this._item(empresaId, id, item);
        if (!editavel) throw erro(409, 'Este caso não aceita alterações nesta etapa.');
        if (justificativa === null && Number.isInteger(n) && i.arquivos.length > 1) { if (!i.arquivos[n]) throw new NaoPertence(); i.arquivos = i.arquivos.filter((_, k) => k !== n); }
        else if (justificativa === null) { i.situacao = 'pendente'; i.arquivos = []; i.justificativa = ''; }
        else { i.situacao = 'nao_aplica'; i.arquivos = []; i.justificativa = justificativa; }
        await this._gravar(d, ck);
        return publico(ck);
      });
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
    criarDefesa(empresaId, autor, dados) {
      return umPorVez(`defesa:${Number(empresaId)}`, async () => {
        const m = await dic(); await semDefesaRepetida(m, empresaId, dados.processo);
        const campos = {
          CATEGORY_ID: FUNIL.casos, STAGE_ID: idEtapa(m, 'casos', 'Rascunho'), COMPANY_ID: Number(empresaId), OPENED: 'Y', ...processoDaDefesa(m, dados),
          [dx('TESE')]: idDe(m, 'TESE', DEFESA), [dx('ORIGEM')]: idDe(m, 'ORIGEM', 'Defesa manual'), [dx('CAPTFORMA')]: idDe(m, 'CAPTFORMA', 'Pedido manual'),
          [dx('URGENTE')]: 1, [dx('ENVPOR')]: autor, [dx('ORCSIT')]: idDe(m, 'ORCSIT', 'Aguardando'),
        };
        return this._numerar(Number((await chamar('crm.deal.add', { fields: campos })).result));
      });
    },
    corrigirDefesa(empresaId, id, dados) {
      return umPorVez(id, async () => {
        const m = await dic(), d = await bruto(empresaId, 'casos', id);
        if (etapaDe(m, 'casos', d.STAGE_ID).nome !== 'Rascunho' || nomeDe(m, 'TESE', d[dx('TESE')]) !== DEFESA) throw erro(409, 'Só é possível alterar enquanto for rascunho.');
        await semDefesaRepetida(m, empresaId, dados.processo, id);
        await mudar(id, processoDaDefesa(m, dados));
      });
    },
    // Cada ação só vale a partir das etapas certas; fora delas é recusada.
    // extra.recusa = { motivo, detalhe, autor }: na recusa do orçamento, o motivo vai ao MOTENC e, depois de a etapa mudar, à
    // linha do tempo (comentário da parceira). Se o comentário falhar, a recusa fica (o motivo já está no campo).
    async acaoCaso(empresaId, id, acao, quando, extra = {}) {
      const m = await dic(), d = await bruto(empresaId, 'casos', id), e = etapaDe(m, 'casos', d.STAGE_ID).nome, defesa = nomeDe(m, 'TESE', d[dx('TESE')]) === DEFESA;
      const regras = {
        'enviar-defesa': { de: ['Captado · novo'], para: 'Aguardando precificação', so: 'defesa', campos: { [dx('ENVEM')]: quando } },
        'nao-reconheco': { de: ['Captado · novo'], para: 'Não reconheço', so: 'defesa' },
        arquivar: { de: ['Captado · novo'], para: 'Arquivado', so: 'defesa' },
        reabrir: { de: ['Arquivado', 'Não reconheço'], para: 'Captado · novo', so: 'defesa' },
        'aprovar-orcamento': { de: ['Orçamento para aprovar'], para: defesa && lista(m, d).some((i) => i.situacao === 'pendente') ? 'Aprovado · enviar documentos' : 'Aguardando distribuição', campos: { [dx('ORCSIT')]: idDe(m, 'ORCSIT', 'Aprovado') } },
        'recusar-orcamento': { de: ['Orçamento para aprovar'], para: 'Orçamento recusado', campos: { [dx('ORCSIT')]: idDe(m, 'ORCSIT', 'Recusado'), ...(extra.recusa ? { [dx('MOTENC')]: textoDaRecusa(extra.recusa.motivo, extra.recusa.detalhe) } : {}) } },
        'documentos-enviados': { de: ['Aprovado · enviar documentos', 'Devolvida · complementar documentos'], para: defesa && !(e.startsWith('Devolvida') && Number(d[dx('ADVOGADO')])) ? 'Aguardando distribuição' : 'Com o advogado · conferência', docs: true },
        cancelar: { de: ['Rascunho'], para: 'Cancelada' },
      };
      const r = regras[acao];
      if (!r) throw erro(400, 'Ação inválida.');
      if ((r.so === 'defesa' && !defesa) || !r.de.includes(e)) throw erro(409, 'Esta ação não está disponível na situação atual do caso.');
      if (r.docs) { const falta = lista(m, d).filter((i) => i.situacao === 'pendente').length; if (falta) throw erro(400, `Faltam ${falta} documentos: anexe o PDF ou marque "Não se aplica" com justificativa.`); }
      if (acao === 'recusar-orcamento' && !extra.recusa) throw erro(400, 'Escolha o motivo da recusa.');
      await mudar(id, { STAGE_ID: idEtapa(m, 'casos', r.para), ...(r.campos || {}) });
      if (acao === 'recusar-orcamento') {
        await comentar(id, extra.recusa.autor, `Recusou o orçamento. Motivo: ${extra.recusa.motivo}${extra.recusa.detalhe ? ` — ${extra.recusa.detalhe}` : ''}`)
          .catch((e) => console.error(new Date().toISOString(), `Portal: motivo da recusa do caso ${id} não foi para a linha do tempo —`, e.detalhe || e.message));
      }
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
    async conversaPrazo(empresaId, id) { await bruto(empresaId, 'prazos', id); return conversa(id); },
    async movimentar(empresaId, id, autor, texto) { await this._prazo(empresaId, id, ['novo', 'andamento', 'validando']); await comentar(id, autor, texto); return conversa(id); },
    async baixarDoPrazo(empresaId, id, n) { const a = ((await this._prazo(empresaId, id)).extra.itens || {})[Number(n)]; if (!a) throw new NaoPertence(); return baixar(a.id); },
    // TENTATIVAS guarda anexos e tentativas de contato juntos: uma gravação por vez no prazo, relendo dentro da vez.
    anexarPrazo(empresaId, id, n, nome, base64) {
      return umPorVez(id, async () => {
        const { d, extra } = await this._prazo(empresaId, id, ['andamento']);
        const itens = [].concat(d[dx('ITENS')] || []).filter(Boolean);
        if (!itens[n - 1]) throw erro(400, 'Item desconhecido.');
        const casoId = (await bruto(empresaId, 'casos', d[dx('CASO')])).ID;
        // a pasta do caso também é criada pelos anexos do caso: entra na vez do caso, relendo-o (a pasta pode ter acabado de nascer)
        const arq = await umPorVez(casoId, async () => enviarArquivo(await pastaDoCaso(await bruto(empresaId, 'casos', casoId), 'Retornos da parceira'), nome, base64));
        extra.itens = { ...(extra.itens || {}), [n]: arq };
        await mudar(id, { [dx('TENTATIVAS')]: JSON.stringify(extra) });
      });
    },
    // Sem lista de documentos, a entrega é a resposta escrita: ela vai para a conversa antes de o prazo mudar de etapa.
    entregar(empresaId, id, autor, texto = '') {
      return umPorVez(id, async () => {   // depois dos anexos em curso neste prazo
        const { m, d, extra } = await this._prazo(empresaId, id, ['andamento']);
        const itens = [].concat(d[dx('ITENS')] || []).filter(Boolean), falta = itens.filter((_, i) => !(extra.itens || {})[i + 1]).length;
        if (falta) throw erro(400, `Faltam ${falta} documentos pedidos pelo advogado.`);
        if (!itens.length && texto.length < 5) throw erro(400, 'Escreva a resposta ao que o advogado pediu.');
        if (texto) await comentar(id, autor, texto);
        await mudar(id, { STAGE_ID: idEtapa(m, 'prazos', 'Com o advogado · validando'), [dx('CONCLUSAO')]: idDe(m, 'CONCLUSAO', 'Entrega dos documentos'), [dx('MOTBAIXA')]: '', [dx('DECISAO')]: idDe(m, 'DECISAO', 'Pendente') });
      });
    },
    pedirBaixa(empresaId, id, autor, quando, p) {
      return umPorVez(id, async () => {
        const { m, extra } = await this._prazo(empresaId, id, ['andamento']);
        extra.tentativas = p.tentativas;
        await mudar(id, { STAGE_ID: idEtapa(m, 'prazos', 'Com o advogado · validando'), [dx('CONCLUSAO')]: idDe(m, 'CONCLUSAO', 'Pedido de baixa'), [dx('MOTBAIXA')]: idDe(m, 'MOTBAIXA', p.motivo),
          [dx('TENTATIVAS')]: JSON.stringify(extra), [dx('INFOHIST')]: p.informacoes, [dx('RISCOEM')]: quando, [dx('RISCOPOR')]: autor, [dx('DECISAO')]: idDe(m, 'DECISAO', 'Pendente') });
      });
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
      const l = await listar(empresaId, 'chamados'), nm = await nomesDe(l.map((d) => d[dx('RESPPOR')]));
      return l.map((d) => { const e = etapaDe(m, 'chamados', d.STAGE_ID); return { id: Number(d.ID), numero: d[dx('NUMERO')] || `#${d.ID}`, assunto: d.TITLE || '', destino: nomeDe(m, 'DESTINO', d[dx('DESTINO')]), casoId: Number(d[dx('CASO')]) || 0,
        abertoEm: d.DATE_CREATE || '', abertoPor: d[dx('ABERTOPOR')] || '', primeiraResposta: d[dx('RESP1EM')] || '', responsavel: nomeEm(nm, d[dx('RESPPOR')]), etapa: e.nome, etapaTipo: e.tipo }; });
    },
    async abrirChamado(empresaId, autor, p) {
      const m = await dic();
      if (p.casoId) await bruto(empresaId, 'casos', p.casoId);
      const id = Number((await chamar('crm.deal.add', { fields: { TITLE: p.assunto, CATEGORY_ID: FUNIL.chamados, STAGE_ID: idEtapa(m, 'chamados', 'Aberto'), COMPANY_ID: Number(empresaId), OPENED: 'Y', [dx('DESTINO')]: idDe(m, 'DESTINO', p.destino), [dx('CASO')]: p.casoId || '', [dx('ABERTOPOR')]: autor } })).result);
      const numero = `CH-${String(id).padStart(4, '0')}`;
      try { await mudar(id, { [dx('NUMERO')]: numero }); await comentar(id, autor, p.mensagem); } catch (e) { await desfazer(id, e); }   // chamado sem número ou sem mensagem não fica
      return { id, numero };
    },
    async conversaChamado(empresaId, id) { await bruto(empresaId, 'chamados', id); return conversa(id); },
    async responderChamado(empresaId, id, autor, texto) {
      const m = await dic(), d = await bruto(empresaId, 'chamados', id), e = etapaDe(m, 'chamados', d.STAGE_ID);
      if (e.tipo !== 'A') throw erro(409, 'Este chamado já foi encerrado. Abra um novo.');
      await comentar(id, autor, texto);
      // a mensagem já foi: se só a etapa falhar, não devolve erro (a pessoa mandaria de novo)
      if (e.nome !== 'Aberto') await mudar(id, { STAGE_ID: idEtapa(m, 'chamados', 'Aberto') }).catch((x) => console.error(new Date().toISOString(), `Portal: chamado ${id} respondido e não reaberto —`, x.detalhe || x.message));
      return conversa(id);
    },

    // ---- materiais (modelos e guias) ----
    async materiais() { return (await todos('disk.folder.getchildren', { id: IDS.drive['Materiais do portal'] })).filter((f) => String(f.TYPE) === 'file').map((f) => ({ id: Number(f.ID), nome: f.NAME, tamanho: Number(f.SIZE) || 0 })); },
    async baixarMaterial(id) { if (!(await this.materiais()).some((f) => f.id === Number(id))) throw new NaoPertence(); return baixar(id); },
    chamar,
  };
  return api;
}

module.exports = { criar, NaoPertence, FUNIL, MARCA_DEXSATA, MARCA_PARCEIRA, DEFESA, hojeBR, MOTIVOS_RECUSA, PREFIXO_RECUSA, textoDaRecusa, refMonitorado };
