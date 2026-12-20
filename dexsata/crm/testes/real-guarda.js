'use strict';
// TRAVA da banca de validação contra o Bitrix24 de verdade (crm/testes/real-processos.js).
//
//   const g = criarGuarda({ buscar: fetch, host: 'portal.bitrix24.com.br', responsaveis: [11], raizes: [3, 35, …] });
//   Bitrix.criar(webhook, g)      // CRM e Portal falam com o Bitrix24 SÓ por g
//
// g é uma função com a mesma assinatura do fetch. Antes de cada pedido sair, confere:
//   - só https, só para o host permitido (e, se dado, só abaixo do prefixo /rest/<n>/<chave>/), sem usuário/senha na URL;
//   - GET só para download (último trecho do caminho "download" ou "download.json"), sem corpo;
//   - POST: um único trecho depois do prefixo (o método), sem query string, Content-Type application/json (um só),
//     corpo JSON de objeto, e sai sempre com redirect "error" (nada é reenviado para fora da trava);
//   - sem prefixo, o caminho tem de ser /rest/<n>/<chave>/<método> (GET: /rest/<n>/<chave>/download ou /rest/download.json);
//   - método de leitura conhecido passa; método de escrita só com a regra de posse abaixo; `batch` só passa se todos os comandos forem leituras conhecidas; qualquer outro é barrado;
//   - parâmetros e campos são lidos sem diferença de maiúsculas (o Bitrix24 também não diferencia): a mesma chave
//     escrita de dois jeitos no mesmo pedido é barrada;
//   - id só vale como inteiro positivo ou texto só de dígitos; lista, objeto ou texto com outra coisa no lugar de um id é barrado.
// Gente real: responsável, observador, participante, autor, campo "funcionário" e menção [USER=n] só para ids da lista
// (o dono do webhook vale em campo "funcionário" e AUTHOR_ID: é quem grava); GROUP_ID e REGISTER_SONET_EVENT barrados.
// E-mail em qualquer texto gravado e telefone em PHONE/IM/WhatsApp só de teste (também no formato {n0:{VALUE}} e em FM).
// Posse: a trava anota o que nasceu nesta rodada lendo a resposta de cada criação (empresa, contato, negócio, tarefa,
// pasta, arquivo, comentário). Alterar, apagar ou ligar algo só a registro da rodada.
// Pedido barrado não sai: vira uma resposta 403 { error: 'GUARDA_BARROU' } (os dois apps tratam como recusa do Bitrix24,
// sem nova tentativa) e entra em g.violacoes. Quem roda a banca registra o passo como BARRADO PELA TRAVA.
const MARCA = '[TESTE AUTOMÁTICO - pode apagar]';

const LEITURA = new Set([
  'server.time', 'user.current', 'user.get', 'profile', 'scope', 'methods', 'app.info',
  'crm.status.list', 'crm.status.get', 'crm.category.list', 'crm.category.get', 'crm.dealcategory.list', 'crm.dealcategory.stage.list',
  'crm.deal.list', 'crm.deal.get', 'crm.deal.fields', 'crm.deal.userfield.list', 'crm.deal.userfield.get', 'crm.deal.contact.items.get', 'crm.deal.contact.fields',
  'crm.contact.list', 'crm.contact.get', 'crm.contact.fields', 'crm.contact.userfield.list', 'crm.contact.company.items.get',
  'crm.company.list', 'crm.company.get', 'crm.company.fields', 'crm.company.userfield.list', 'crm.company.contact.items.get',
  'crm.timeline.comment.list', 'crm.timeline.comment.get', 'crm.timeline.comment.fields',
  'disk.storage.get', 'disk.storage.getlist', 'disk.storage.getchildren', 'disk.folder.get', 'disk.folder.getchildren', 'disk.folder.getfields', 'disk.file.get', 'disk.file.getfields',
  'tasks.task.get', 'tasks.task.list', 'tasks.task.getfields',
]);

const normal = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
const temMarca = (t, marca = MARCA) => String(t ?? '').includes(marca);
const objeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Id: inteiro positivo ou texto só de dígitos. Qualquer outra coisa → null (e quem confere posse barra).
function idDe(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && /^\d{1,15}$/.test(v) && Number(v) > 0) return Number(v);
  return null;
}
// Valor "vazio" de um campo de ligação (desligar não é apontar para registro alheio).
const vazio = (v) => v === null || v === '' || v === 0 || v === '0' || v === false || (Array.isArray(v) && v.length === 0);
const EMAIL_TESTE = /^[^@\s]+@(example\.(com|net|org)|[a-z0-9.-]+\.(invalid|test|example))$/i;
// Telefone fictício: DDD + (9) + 0000 + 4 dígitos, com ou sem +55 — faixa que a Anatel não atribui a assinante.
const TEL_TESTE = /^(55)?\d{2}9?0000\d{4}$/;

// Todos os textos de um valor (objeto/lista em qualquer fundura), com o caminho de chaves.
function textos(v, onde = '', fora = new Set(), saida = [], fundo = 0) {
  if (fundo > 20) return saida;
  if (typeof v === 'string') saida.push([onde, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => textos(x, `${onde}[${i}]`, fora, saida, fundo + 1));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!fora.has(k.toLowerCase())) textos(x, onde ? `${onde}.${k}` : k, fora, saida, fundo + 1); }
  return saida;
}
const EMAIL_EM_TEXTO = /[A-Z0-9._%+-]+@[A-Z0-9-]+(\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const MENCAO = /\[\s*user\s*=\s*"?\s*([^\]\s"]*)/gi;

class Barrado extends Error { constructor(motivo) { super(motivo); this.barrado = true; } }

function criarGuarda(opcoes = {}) {
  const { buscar, host } = opcoes;
  if (typeof buscar !== 'function') throw new Error('criarGuarda: buscar (fetch) é obrigatório.');
  if (!host || typeof host !== 'string') throw new Error('criarGuarda: host permitido é obrigatório.');
  const marca = opcoes.marca || MARCA;
  const prefixo = opcoes.prefixo ? String(opcoes.prefixo) : '';
  const responsaveis = new Set((opcoes.responsaveis || []).map(idDe).filter(Boolean));
  const raizes = new Set((opcoes.raizes || []).map(idDe).filter(Boolean));
  const emailOk = opcoes.emailOk || ((e) => EMAIL_TESTE.test(String(e).trim()));
  const telefoneOk = opcoes.telefoneOk || ((t) => TEL_TESTE.test(String(t).replace(/\D/g, '')));
  // Quem grava (o usuário do webhook, tirado do prefixo /rest/<n>/…): vale em campo "funcionário" e AUTHOR_ID.
  const dono = idDe(opcoes.usuarioWebhook ?? (/^\/rest\/(\d{1,15})\//.exec(prefixo) || [])[1]);
  const camposFuncionario = new Set((opcoes.camposFuncionario || ['UF_CRM_DX_ADVOGADO', 'UF_CRM_DX_ASSUMIDA', 'UF_CRM_DX_COMERCIAL', 'UF_CRM_DX_RESPPOR']).map((n) => String(n).toUpperCase()));
  const camposEmail = new Set((opcoes.camposEmail || ['UF_CRM_DX_FINEMAIL']).map((n) => String(n).toUpperCase()));
  const camposTelefone = new Set((opcoes.camposTelefone || ['UF_CRM_DX_FINWHATS']).map((n) => String(n).toUpperCase()));
  const criados = { empresa: new Set(), contato: new Set(), negocio: new Set(), tarefa: new Set(), pasta: new Set(), arquivo: new Set(), comentario: new Set() };
  const violacoes = [];
  const barrar = (motivo) => { throw new Barrado(motivo); };

  // ---------- leitura sem diferença de maiúsculas ----------
  function pega(o, nome, onde) {
    if (!objeto(o)) return undefined;
    const achadas = Object.keys(o).filter((k) => k.toLowerCase() === nome.toLowerCase());
    if (achadas.length > 1) barrar(`chave "${nome}" repetida com outra caixa em ${onde}`);
    return achadas.length ? o[achadas[0]] : undefined;
  }
  const tem = (o, nome, onde) => pega(o, nome, onde) !== undefined;
  // Confere que nenhuma chave aparece duas vezes com caixas diferentes (mesmo as que a trava não lê).
  function semRepetidas(o, onde) {
    if (!objeto(o)) return;
    const vistas = new Set();
    for (const k of Object.keys(o)) { const l = k.toLowerCase(); if (vistas.has(l)) barrar(`chave "${k}" repetida com outra caixa em ${onde}`); vistas.add(l); }
  }
  const campos = (p, metodo) => {
    const f = pega(p, 'fields', metodo);
    if (f === undefined) return {};
    if (!objeto(f)) barrar(`${metodo}: "fields" não é um objeto`);
    semRepetidas(f, `${metodo}.fields`);
    return f;
  };
  const da = (tipo, v, contexto) => {
    const id = idDe(v);
    if (!id) barrar(`${contexto}: id inválido (${typeof v === 'string' ? 'texto' : Array.isArray(v) ? 'lista' : typeof v})`);
    if (tipo === 'pasta' && raizes.has(id)) barrar(`${contexto}: pasta ${id} é raiz do app`);
    if (!criados[tipo].has(id)) barrar(`${contexto}: ${tipo} ${id} não é desta rodada`);
    return id;
  };
  // Campo de ligação: ausente, vazio (desligar) ou registro da rodada. Lista: cada item.
  function ligacao(f, nome, tipo, metodo) {
    const v = pega(f, nome, metodo);
    if (v === undefined || vazio(v)) return [];
    const itens = Array.isArray(v) ? v : [v];
    return itens.map((x) => da(tipo, x, `${metodo} ${nome}`));
  }
  function responsavel(f, nome, metodo, obrigatorio) {
    const v = pega(f, nome, metodo);
    if (v === undefined) { if (obrigatorio) barrar(`${metodo}: ${nome} ausente`); return; }
    const itens = Array.isArray(v) ? v : [v];
    for (const x of itens) {
      if (vazio(x) && !obrigatorio) continue;
      const id = idDe(x);
      if (!id || !responsaveis.has(id)) barrar(`${metodo}: ${nome} fora da lista de responsáveis permitidos`);
    }
  }
  function contatoDeTeste(f, metodo) {
    if (tem(f, 'FM', metodo) && !vazio(pega(f, 'FM', metodo))) barrar(`${metodo}: campo FM (multicampo cru) não é aceito`);
    // IM (mensageiros: WhatsApp, Telegram…) não é usado pelos apps: valor novo ali é barrado.
    const multi = [['EMAIL', emailOk], ['PHONE', telefoneOk], ['IM', () => false]];
    for (const [nome, ok] of multi) {
      const v = pega(f, nome, metodo);
      if (v === undefined || v === null) continue;
      // Item: texto/número, objeto com VALUE, objeto só de ID/DELETE/VALUE_TYPE (apagar/apontar), ou objeto que guarda itens ({n0:{VALUE}}).
      const ver = (x, fundo) => {
        if (fundo > 4) barrar(`${metodo}: ${nome} fundo demais`);
        if (Array.isArray(x)) { x.forEach((y) => ver(y, fundo + 1)); return; }
        if (objeto(x)) {
          semRepetidas(x, `${metodo} ${nome}`);
          const valor = pega(x, 'VALUE', `${metodo} ${nome}`);
          if (valor === undefined) {
            for (const [k, y] of Object.entries(x)) {
              if (y !== null && typeof y === 'object') ver(y, fundo + 1);
              else if (!['id', 'delete', 'value_type', 'type_id'].includes(k.toLowerCase())) barrar(`${metodo}: ${nome} com chave que a trava não conhece (${k.slice(0, 20)})`);
            }
            return;
          }
          x = valor;
        }
        if (typeof x !== 'string' && typeof x !== 'number') barrar(`${metodo}: ${nome} com valor que não é texto`);
        if (String(x).trim() === '') return;
        if (!ok(String(x))) barrar(`${metodo}: ${nome} que não é de teste`);
      };
      ver(v, 0);
    }
    for (const [k, v] of Object.entries(f)) {
      const K = k.toUpperCase();
      if (camposTelefone.has(K)) for (const [, t] of textos(v)) if (t.trim() && !telefoneOk(t)) barrar(`${metodo}: ${K} com telefone que não é de teste`);
      if (camposEmail.has(K)) for (const [, t] of textos(v)) if (t.trim() && !emailOk(t)) barrar(`${metodo}: ${K} com e-mail que não é de teste`);
    }
  }
  // Varredura de todo pedido de escrita: e-mail em qualquer texto só de teste; menção [USER=n] só para a lista.
  function semGenteReal(p, metodo) {
    for (const [onde, t] of textos(p, '', new Set(['filecontent']))) {
      for (const m of t.matchAll(EMAIL_EM_TEXTO)) if (!emailOk(m[0])) barrar(`${metodo}: e-mail que não é de teste em ${onde.slice(0, 60)}`);
      for (const m of t.matchAll(MENCAO)) { const id = idDe(m[1]); if (!id || !responsaveis.has(id)) barrar(`${metodo}: menção [USER=${String(m[1]).slice(0, 15)}] fora da lista de responsáveis (notificaria alguém)`); }
    }
  }
  // Campos de gente nos registros do CRM.
  function genteDoCrm(f, p, metodo) {
    for (const n of ['OBSERVER_IDS', 'OBSERVER_ID', 'OBSERVERS']) responsavel(f, n, metodo);
    for (const [k, v] of Object.entries(f)) {
      if (!camposFuncionario.has(k.toUpperCase())) continue;
      for (const x of Array.isArray(v) ? v : [v]) {
        if (vazio(x)) continue;
        const id = idDe(x);
        if (!id || !(responsaveis.has(id) || id === dono)) barrar(`${metodo}: ${k.toUpperCase()} (funcionário) fora da lista de responsáveis`);
      }
    }
    const params = pega(p, 'params', metodo);
    if (params !== undefined && objeto(params)) {
      const sonet = pega(params, 'REGISTER_SONET_EVENT', metodo);
      if (sonet !== undefined && !vazio(sonet) && normal(sonet) !== 'n') barrar(`${metodo}: REGISTER_SONET_EVENT publicaria no Feed de todo mundo`);
    } else if (params !== undefined && !vazio(params)) barrar(`${metodo}: params que não é objeto`);
  }
  function autor(f, metodo) {
    const v = pega(f, 'AUTHOR_ID', metodo);
    if (v === undefined || vazio(v)) return;
    const id = idDe(v);
    if (!id || !(responsaveis.has(id) || id === dono)) barrar(`${metodo}: AUTHOR_ID fora da lista de responsáveis`);
  }
  const nomeDoContato = (f, metodo) => [pega(f, 'NAME', metodo), pega(f, 'SECOND_NAME', metodo), pega(f, 'LAST_NAME', metodo)].filter((x) => x !== undefined && x !== null).map(String).join(' ');
  // Pasta da rodada: sob pasta criada nesta rodada, ou sob uma raiz do app com a marca no nome
  // (ou "teste automatico", ou "Empresa <id>" de empresa desta rodada — o nome que CRM e Portal dão à pasta de defesa).
  function nomeDePastaOk(nome) {
    const t = String(nome ?? '');
    if (temMarca(t, marca) || normal(t).includes('teste automatico')) return true;
    const m = /^Empresa (\d{1,15})$/.exec(t.trim());
    return !!(m && criados.empresa.has(Number(m[1])));
  }

  // batch: só passa se TODOS os comandos forem leituras conhecidas (o cliente do CRM lê as páginas de uma lista assim).
  // Qualquer escrita, batch dentro de batch ou comando que a trava não entende → barrado.
  function loteDeLeitura(p) {
    const cmd = pega(p, 'cmd', 'batch');
    const lista = Array.isArray(cmd) ? cmd : objeto(cmd) ? Object.values(cmd) : null;
    if (!lista || !lista.length) barrar('batch sem comandos');
    for (const c of lista) {
      if (typeof c !== 'string') barrar('batch com comando que não é texto');
      const m = c.split('?')[0].trim().toLowerCase().replace(/\.json$/, '');
      if (!/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/.test(m) || !LEITURA.has(m)) barrar(`batch com comando que não é leitura: ${m.slice(0, 60)}`);
    }
  }

  // ---------- regra de cada método. Devolve a função que anota o que nasceu (ou null) ----------
  function conferir(metodo, p) {
    semRepetidas(p, metodo);
    if (LEITURA.has(metodo)) return null;
    if (metodo === 'batch') { loteDeLeitura(p); return null; }
    semGenteReal(p, metodo);
    const anota = (tipo, ler) => (r) => { const id = idDe(ler(r)); if (id && !(tipo === 'pasta' && raizes.has(id))) criados[tipo].add(id); };
    const resultado = (r) => (objeto(r) ? (pega(r, 'ID', 'resposta') ?? pega(r, 'id', 'resposta')) : r);
    switch (metodo) {
      // ---- empresa ----
      case 'crm.company.add': {
        const f = campos(p, metodo);
        if (!temMarca(pega(f, 'TITLE', metodo), marca)) barrar('crm.company.add sem a marca no TITLE');
        responsavel(f, 'ASSIGNED_BY_ID', metodo); contatoDeTeste(f, metodo); genteDoCrm(f, p, metodo);
        ligacao(f, 'CONTACT_ID', 'contato', metodo); ligacao(f, 'CONTACT_IDS', 'contato', metodo);
        return anota('empresa', resultado);
      }
      case 'crm.company.update': {
        da('empresa', pega(p, 'id', metodo), metodo);
        const f = campos(p, metodo);
        if (tem(f, 'TITLE', metodo) && !temMarca(pega(f, 'TITLE', metodo), marca)) barrar('crm.company.update tiraria a marca do TITLE');
        responsavel(f, 'ASSIGNED_BY_ID', metodo); contatoDeTeste(f, metodo); genteDoCrm(f, p, metodo);
        ligacao(f, 'CONTACT_ID', 'contato', metodo); ligacao(f, 'CONTACT_IDS', 'contato', metodo);
        return null;
      }
      case 'crm.company.delete': da('empresa', pega(p, 'id', metodo), metodo); return null;
      // ---- contato ----
      case 'crm.contact.add': {
        const f = campos(p, metodo);
        if (!temMarca(nomeDoContato(f, metodo), marca)) barrar('crm.contact.add sem a marca em NAME/LAST_NAME');
        responsavel(f, 'ASSIGNED_BY_ID', metodo); contatoDeTeste(f, metodo); genteDoCrm(f, p, metodo);
        ligacao(f, 'COMPANY_ID', 'empresa', metodo); ligacao(f, 'COMPANY_IDS', 'empresa', metodo);
        return anota('contato', resultado);
      }
      case 'crm.contact.update': {
        da('contato', pega(p, 'id', metodo), metodo);
        const f = campos(p, metodo);
        if ((tem(f, 'NAME', metodo) || tem(f, 'LAST_NAME', metodo)) && !temMarca(nomeDoContato(f, metodo), marca)) barrar('crm.contact.update tiraria a marca do nome');
        responsavel(f, 'ASSIGNED_BY_ID', metodo); contatoDeTeste(f, metodo); genteDoCrm(f, p, metodo);
        ligacao(f, 'COMPANY_ID', 'empresa', metodo); ligacao(f, 'COMPANY_IDS', 'empresa', metodo);
        return null;
      }
      case 'crm.contact.delete': da('contato', pega(p, 'id', metodo), metodo); return null;
      // ---- negócio ----
      case 'crm.deal.add': {
        const f = campos(p, metodo);
        const empresas = ligacao(f, 'COMPANY_ID', 'empresa', metodo);
        const contatos = [...ligacao(f, 'CONTACT_ID', 'contato', metodo), ...ligacao(f, 'CONTACT_IDS', 'contato', metodo)];
        if (!empresas.length && !contatos.length && !temMarca(pega(f, 'TITLE', metodo), marca)) barrar('crm.deal.add sem empresa/contato da rodada e sem a marca no TITLE');
        responsavel(f, 'ASSIGNED_BY_ID', metodo); genteDoCrm(f, p, metodo); contatoDeTeste(f, metodo);
        return anota('negocio', resultado);
      }
      case 'crm.deal.update': {
        da('negocio', pega(p, 'id', metodo), metodo);
        const f = campos(p, metodo);
        ligacao(f, 'COMPANY_ID', 'empresa', metodo); ligacao(f, 'CONTACT_ID', 'contato', metodo); ligacao(f, 'CONTACT_IDS', 'contato', metodo);
        responsavel(f, 'ASSIGNED_BY_ID', metodo); genteDoCrm(f, p, metodo); contatoDeTeste(f, metodo);
        return null;
      }
      case 'crm.deal.delete': da('negocio', pega(p, 'id', metodo), metodo); return null;
      // ---- ligações entre registros: dono e alvo da rodada ----
      case 'crm.deal.contact.add': case 'crm.deal.contact.delete': {
        da('negocio', pega(p, 'id', metodo), metodo);
        const f = campos(p, metodo);
        da('contato', pega(f, 'CONTACT_ID', metodo), `${metodo} CONTACT_ID`);
        return null;
      }
      case 'crm.deal.contact.items.set': case 'crm.deal.contact.items.delete': {
        da('negocio', pega(p, 'id', metodo), metodo);
        const itens = pega(p, 'items', metodo);
        if (itens !== undefined && !Array.isArray(itens)) barrar(`${metodo}: items não é lista`);
        for (const i of itens || []) { if (!objeto(i)) barrar(`${metodo}: item que não é objeto`); da('contato', pega(i, 'CONTACT_ID', metodo), `${metodo} CONTACT_ID`); }
        return null;
      }
      case 'crm.company.contact.add': case 'crm.company.contact.delete': {
        da('empresa', pega(p, 'id', metodo), metodo);
        da('contato', pega(campos(p, metodo), 'CONTACT_ID', metodo), `${metodo} CONTACT_ID`);
        return null;
      }
      case 'crm.company.contact.items.set': case 'crm.company.contact.items.delete': {
        da('empresa', pega(p, 'id', metodo), metodo);
        const itens = pega(p, 'items', metodo);
        if (itens !== undefined && !Array.isArray(itens)) barrar(`${metodo}: items não é lista`);
        for (const i of itens || []) { if (!objeto(i)) barrar(`${metodo}: item que não é objeto`); da('contato', pega(i, 'CONTACT_ID', metodo), `${metodo} CONTACT_ID`); }
        return null;
      }
      case 'crm.contact.company.add': case 'crm.contact.company.delete': {
        da('contato', pega(p, 'id', metodo), metodo);
        da('empresa', pega(campos(p, metodo), 'COMPANY_ID', metodo), `${metodo} COMPANY_ID`);
        return null;
      }
      case 'crm.contact.company.items.set': case 'crm.contact.company.items.delete': {
        da('contato', pega(p, 'id', metodo), metodo);
        const itens = pega(p, 'items', metodo);
        if (itens !== undefined && !Array.isArray(itens)) barrar(`${metodo}: items não é lista`);
        for (const i of itens || []) { if (!objeto(i)) barrar(`${metodo}: item que não é objeto`); da('empresa', pega(i, 'COMPANY_ID', metodo), `${metodo} COMPANY_ID`); }
        return null;
      }
      // ---- comentário na linha do tempo ----
      case 'crm.timeline.comment.add': {
        const f = campos(p, metodo);
        const tipo = normal(pega(f, 'ENTITY_TYPE', metodo));
        const alvo = { deal: 'negocio', contact: 'contato', company: 'empresa' }[tipo];
        if (!alvo) barrar(`${metodo}: ENTITY_TYPE que a trava não conhece`);
        da(alvo, pega(f, 'ENTITY_ID', metodo), `${metodo} ENTITY_ID`);
        autor(f, metodo);
        return anota('comentario', (r) => r);
      }
      case 'crm.timeline.comment.update': case 'crm.timeline.comment.delete': da('comentario', pega(p, 'id', metodo), metodo); autor(campos(p, metodo), metodo); return null;
      // ---- tarefa ----
      case 'tasks.task.add': case 'tasks.task.update': {
        const novo = metodo === 'tasks.task.add';
        if (!novo) da('tarefa', pega(p, 'taskId', metodo), metodo);
        const f = campos(p, metodo);
        responsavel(f, 'RESPONSIBLE_ID', metodo, novo);
        for (const n of ['CREATED_BY', 'CHANGED_BY', 'ACCOMPLICES', 'AUDITORS']) responsavel(f, n, metodo);
        if (tem(f, 'GROUP_ID', metodo) && !vazio(pega(f, 'GROUP_ID', metodo))) barrar(`${metodo}: GROUP_ID publicaria a tarefa num grupo (notifica os membros)`);
        const uf = pega(f, 'UF_CRM_TASK', metodo);
        let ligada = false;
        if (uf !== undefined && !vazio(uf)) {
          for (const x of Array.isArray(uf) ? uf : [uf]) {
            const m = /^(D|C|CO)_(\d{1,15})$/.exec(typeof x === 'string' ? x : '');
            if (!m) barrar(`${metodo}: UF_CRM_TASK com valor que a trava não conhece`);
            da({ D: 'negocio', C: 'contato', CO: 'empresa' }[m[1]], m[2], `${metodo} UF_CRM_TASK`);
            if (m[1] === 'D') ligada = true;
          }
        }
        if (novo && !ligada && !temMarca(pega(f, 'TITLE', metodo), marca)) barrar('tasks.task.add sem negócio da rodada e sem a marca no título');
        return novo ? anota('tarefa', (r) => (objeto(r) && objeto(pega(r, 'task', 'resposta')) ? pega(pega(r, 'task', 'resposta'), 'id', 'resposta') : r)) : null;
      }
      case 'tasks.task.complete': case 'tasks.task.renew': case 'tasks.task.delete': case 'tasks.task.start': case 'tasks.task.pause':
      case 'tasks.task.defer': case 'tasks.task.approve': case 'tasks.task.disapprove':
        da('tarefa', pega(p, 'taskId', metodo), metodo); return null;
      // ---- Drive ----
      case 'disk.folder.addsubfolder': {
        const pai = idDe(pega(p, 'id', metodo));
        if (!pai) barrar(`${metodo}: id inválido`);
        const dados = pega(p, 'data', metodo);
        if (!objeto(dados)) barrar(`${metodo}: data não é objeto`);
        semRepetidas(dados, `${metodo}.data`);
        if (!criados.pasta.has(pai)) {
          if (!raizes.has(pai)) barrar(`${metodo}: pasta ${pai} não é desta rodada nem raiz do app`);
          if (!nomeDePastaOk(pega(dados, 'NAME', metodo))) barrar(`${metodo}: pasta nova na raiz do app sem a marca no nome`);
        }
        return anota('pasta', resultado);
      }
      case 'disk.folder.uploadfile': {
        da('pasta', pega(p, 'id', metodo), metodo);
        return anota('arquivo', resultado);
      }
      case 'disk.folder.deletetree': case 'disk.folder.markdeleted': case 'disk.folder.delete':
        da('pasta', pega(p, 'id', metodo), metodo); return null;
      case 'disk.file.markdeleted': case 'disk.file.delete':
        da('arquivo', pega(p, 'id', metodo), metodo); return null;
      default:
        return barrar(`método fora da lista da trava: ${String(metodo).slice(0, 60)}`);
    }
  }

  function bloqueio(motivo, metodo) {
    violacoes.push({ metodo: String(metodo || '?').slice(0, 60), motivo: String(motivo).slice(0, 300), em: new Date().toISOString() });
    return new Response(JSON.stringify({ error: 'GUARDA_BARROU', error_description: `TRAVA: ${motivo}` }), { status: 403, headers: { 'content-type': 'application/json' } });
  }

  async function g(url, o = {}) {
    let metodo = '?';
    let depois = null;
    try {
      let u;
      try { u = new URL(String(url)); } catch { barrar('URL inválida'); }
      if (u.protocol !== 'https:') barrar('pedido que não é https');
      if (u.host !== host) barrar('pedido para outro host');
      if (u.username || u.password || u.hash) barrar('URL com usuário, senha ou fragmento');
      // (o download do Drive pode vir como /rest/download.json?token=…, fora do prefixo: só ele, e só por GET)
      if (prefixo && !u.pathname.startsWith(prefixo) && !(String(o.method || 'GET').toUpperCase() === 'GET' && /^\/rest\/download(\.json)?\/?$/i.test(u.pathname))) barrar('caminho fora do prefixo do webhook');
      const verbo = String(o.method || 'GET').toUpperCase();
      const ultimo = u.pathname.split('/').filter(Boolean).pop() || '';
      // Formato do caminho: com prefixo, o que vem depois dele; sem prefixo, /rest/<n>/<chave>/<um trecho>.
      const trechos = u.pathname.split('/').filter(Boolean);
      const depoisDoPrefixo = prefixo ? u.pathname.slice(prefixo.length) : (trechos.length === 4 && trechos[0] === 'rest' && /^\d+$/.test(trechos[1]) ? trechos[3] + (u.pathname.endsWith('/') ? '/' : '') : null);
      if (verbo === 'GET') {
        metodo = 'download';
        // download: <prefixo>download[/] ou /rest/download[.json][/] — nada pendurado depois de outro método
        const ehDownload = /^\/rest\/download(\.json)?\/?$/i.test(u.pathname) || (depoisDoPrefixo !== null && /^download(\.json)?\/?$/i.test(depoisDoPrefixo));
        if (!ehDownload) barrar('GET que não é download');
        if (o.body !== undefined && o.body !== null) barrar('GET com corpo');
        return await buscar(url, o);
      }
      if (verbo !== 'POST') barrar(`verbo HTTP ${verbo.slice(0, 10)} não permitido`);
      if (u.search) barrar('POST com query string');
      if (depoisDoPrefixo === null) barrar('caminho que não é /rest/<n>/<chave>/<método>');
      const resto = depoisDoPrefixo;
      if (resto.includes('/')) barrar('caminho com mais de um trecho depois do prefixo');
      // O Bitrix24 lê o corpo conforme o Content-Type: JSON enviado como formulário seria lido de outro jeito (id=… escondido num texto).
      let tipo = null;
      try { tipo = new Headers(o.headers || {}).get('content-type'); } catch { barrar('cabeçalhos inválidos'); }
      if (!tipo || !/^application\/json\s*(;\s*charset=utf-8\s*)?$/i.test(tipo)) barrar('POST sem Content-Type application/json (um só)');
      metodo = resto.toLowerCase().replace(/\.json$/, '');
      if (!/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/.test(metodo)) barrar('nome de método inválido');
      if (typeof o.body !== 'string') barrar('corpo que não é texto JSON');
      let p;
      try { p = JSON.parse(o.body); } catch { barrar('corpo que não é JSON'); }
      if (!objeto(p)) barrar('corpo JSON que não é objeto');
      depois = conferir(metodo, p);
    } catch (e) {
      if (e && e.barrado) return bloqueio(e.message, metodo);
      throw e;
    }
    const r = await buscar(url, { ...o, redirect: 'error' });
    if (depois && r && r.ok) {
      let d = null;
      try { d = await (typeof r.clone === 'function' ? r.clone() : r).json(); } catch { d = null; }
      if (objeto(d) && d.result !== undefined && d.result !== null && !d.error) { try { depois(d.result); } catch { /* resposta estranha: nada anotado */ } }
    }
    return r;
  }

  // Sobra achada numa busca: só entra na posse se o nome tiver a marca (pasta: marca ou "teste automatico").
  // ligado (negócio e tarefa): o registro lido no Bitrix24 — entra sem a marca se a empresa ou um contato dele (negócio),
  // ou o negócio em UF_CRM_TASK (tarefa), já for da rodada.
  g.adotar = (tipo, id, nome, ligado) => {
    if (!criados[tipo]) throw new Error(`GUARDA: tipo desconhecido "${tipo}".`);
    const n = idDe(id);
    if (!n) throw new Error('GUARDA: id inválido para adotar.');
    if (tipo === 'pasta' && raizes.has(n)) throw new Error('GUARDA: pasta raiz do app não é adotada.');
    const daRodada = (t, v) => [].concat(v ?? []).some((x) => criados[t].has(idDe(x)));
    const viaLigacao = objeto(ligado) && ((tipo === 'negocio'
      && (daRodada('empresa', ligado.COMPANY_ID) || daRodada('contato', ligado.CONTACT_ID) || daRodada('contato', ligado.CONTACT_IDS)))
      || (tipo === 'tarefa' && [].concat(ligado.UF_CRM_TASK ?? []).some((x) => { const m = /^D_(\d{1,15})$/.exec(String(x)); return m && criados.negocio.has(Number(m[1])); })));
    const ok = viaLigacao || (tipo === 'pasta' ? nomeDePastaOk(nome) : temMarca(nome, marca));
    if (!ok) throw new Error('GUARDA: registro sem a marca de teste não é adotado.');
    criados[tipo].add(n);
    return n;
  };
  g.pertence = (tipo, id) => !!(criados[tipo] && criados[tipo].has(idDe(id)));
  g.criados = criados;
  g.violacoes = violacoes;
  g.responsaveis = responsaveis;
  return g;
}

module.exports = { criarGuarda, MARCA, LEITURA, idDe, EMAIL_TESTE, TEL_TESTE };
