'use strict';
// Conferência do cliente e do Bitrix24 de mentira contra o Bitrix24 DE VERDADE. Não entra no `node --test`: roda só à mão.
//
//   DX_BITRIX_WEBHOOK=… node crm/testes/real.js              roda o MESMO roteiro no falso e no real e compara o FORMATO das respostas
//   node crm/testes/real.js --so-falso                        ensaio do roteiro, sem rede
//   DX_BITRIX_WEBHOOK=… node crm/testes/real.js --limpar      só procura e apaga sobras com a marca de teste
//   … --salvar <arquivo.json>    guarda as formas vistas no real (sem dado de pessoa)
//   … --contra <arquivo.json>    compara o falso com formas guardadas, sem rede
//
// É o CRM de produção de um cliente. Por isso:
//   - só cria registro com título ou nome começando por "[TESTE AUTOMÁTICO - pode apagar]" (pasta: "_teste automatico <n>" dentro de Clientes);
//   - a GUARDA abaixo confere CADA pedido antes de sair: método fora da lista não passa, e alteração ou exclusão só em registro criado por este roteiro;
//   - nada de empresa, campo, etapa ou usuário: só leitura;
//   - tudo que cria, apaga num finally; no fim procura sobras pela marca e imprime LIMPO ou a lista.
// Nunca imprime o endereço do webhook nem valor de registro de pessoa: de dado que já estava no portal só sai o formato.
// O que este roteiro NÃO confere: gravação de empresa; e paginação acima de 50 só quando o portal já tem mais de 50 contatos
// (lê os ids deles; carga o roteiro não cria).
const fs = require('node:fs');
const Bitrix = require('../bitrix');
const Falso = require('../bitrix-falso');
const IDS = require('../../bitrix/ids.json');
const CAMPOS = require('../../bitrix/campos.json');
const { dx, dia, FUNIS } = require('../dominio/base');

const MARCA = '[TESTE AUTOMÁTICO - pode apagar]';
const MARCA_PASTA = '_teste automatico';
const RESPONSAVEL = 11;
const CLIENTES = IDS.drive.Clientes;
const INTERVALO = 600;                         // ms entre pedidos ao portal: abaixo do que ele repõe (2 por segundo)
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const TIPO_REST = { texto: 'string', 'texto longo': 'string', lista: 'enumeration', dinheiro: 'money', inteiro: 'integer', 'número': 'double', data: 'date', 'data e hora': 'datetime', 'sim/não': 'boolean', 'funcionário': 'employee', arquivo: 'file' };
const DO_PROJETO = (campo) => String(campo).startsWith('UF_CRM_DX_') || Object.values(IDS.camposReaproveitados).includes(campo);
const arg = (nome) => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] || '' : ''; };
const tem = (nome) => process.argv.includes(nome);

// ---------- nada de endereço na saída ----------
const webhook = String(process.env.DX_BITRIX_WEBHOOK || '').trim();
const chave = (/\/rest\/\d+\/([^/]+)/.exec(webhook) || [])[1] || '';
const semEndereco = (t) => { let s = String(t ?? '').replace(/https?:\/\/[^\s"'<>)\]]+/gi, '[endereço]').replace(/\/rest\/\d+\/[A-Za-z0-9_-]+/g, '/rest/[oculto]'); if (chave.length >= 8) s = s.split(chave).join('[chave]'); return s; };
const diz = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? semEndereco(x) : x)));
// Falha esperada (conferir que algo já não existe) não precisa do aviso do cliente no console.
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

// ---------- forma de um valor: tipo e padrão, nunca o valor (salvo o que é do próprio roteiro) ----------
function classe(v) {
  if (v === null) return 'nulo';
  if (v === undefined) return 'ausente';
  if (typeof v === 'boolean') return 'booleano';
  if (typeof v === 'number') return Number.isInteger(v) ? 'número inteiro' : 'número decimal';
  if (typeof v !== 'string') return typeof v;
  if (v === '') return 'texto vazio';
  if (/^-?\d+$/.test(v)) return 'texto inteiro';
  if (/^-?\d+\.\d+$/.test(v)) return `texto decimal (${v.split('.')[1].length} casas)`;
  if (/^-?\d+(\.\d+)?\|[A-Z]{3}$/.test(v)) return 'texto dinheiro N|MOEDA';
  if (/^\d{4}-\d{2}-\d{2}T03:00:00\+03:00$/.test(v)) return 'texto data AAAA-MM-DDT03:00:00+03:00';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/.test(v)) return 'texto instante +03:00';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return 'texto instante (outro fuso)';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return 'texto AAAA-MM-DD';
  if (v === 'Y' || v === 'N') return 'texto Y/N';
  if (/^https?:\/\//.test(v)) return 'texto endereço';
  if (v.startsWith('/')) return 'texto caminho';
  return 'texto';
}
// Registro criado pelo roteiro: dele dá para comparar o valor, não só a forma.
const meu = (o) => [o.TITLE, o.title, o.NAME, o.COMMENT].some((t) => typeof t === 'string' && (t.startsWith(MARCA) || t.startsWith(MARCA_PASTA) || t === MARCA.split(' ')[0]));
const TEMPOS = /^(DATE_CREATE|DATE_MODIFY|MOVED_TIME|LAST_ACTIVITY_TIME|LAST_COMMUNICATION_TIME|BEGINDATE|CLOSEDATE|CREATE_TIME|UPDATE_TIME|DELETE_TIME|CREATED|quando|em)$|Date$/;
const IDENT = /^(ID|id|guid|FILE_ID|REAL_OBJECT_ID|PARENT_ID|STORAGE_ID|ENTITY_ID|GLOBAL_CONTENT_VERSION|autorId|paiId|ufCrmTask|UF_CRM_TASK|CONTACT_IDS)$|_ID$|Id$|_BY$|By$/;
function muda(nome, v) {
  if (TEMPOS.test(nome) || nome === 'guid') return true;
  if (IDENT.test(nome) && (Array.isArray(v) || /^\d+$/.test(String(v)))) return true;
  if (typeof v === 'string' && /^(https?:\/\/|\/bitrix\/|\/company\/)/.test(v)) return true;
  const def = nome.startsWith('UF_CRM_DX_') ? CAMPOS.negocio[nome.slice(10)] : null;
  return !!def && (def.tipo === 'lista' || def.tipo === 'arquivo') && v !== null && v !== false && v !== '';
}
function achatar(v, caminho, saida, opcoes, nome = '', dono = false) {
  const por = (texto) => { (saida[caminho] = saida[caminho] || new Set()).add(texto); };
  const literal = opcoes.literal || (dono && !muda(nome, v));
  const marca = dono || opcoes.literal ? '' : '~';      // ~ = dado que já estava no portal: varia de registro para registro
  if (Array.isArray(v)) {
    if (!v.length) return por(`${marca}lista vazia`);
    if (v.every((x) => x === null || typeof x !== 'object')) return por(literal ? `= ${JSON.stringify(v)}` : `${marca}lista de ${[...new Set(v.map(classe))].sort().join(' | ')}`);
    return v.forEach((x) => achatar(x, `${caminho}[]`, saida, opcoes, nome, false));
  }
  if (v && typeof v === 'object') {
    const chaves = Object.keys(v), dele = meu(v);
    if (!chaves.length) return por(`${marca}objeto vazio`);
    for (const k of chaves) if (!/^UF_(?!CRM_DX_|CRM_HUB_CPF$|CRM_CNPJ$|CRM_TASK$)/.test(k)) achatar(v[k], `${caminho}.${k}`, saida, opcoes, k, dele);
    return undefined;
  }
  return por(literal ? `= ${JSON.stringify(v)}` : `${marca}${classe(v)}`);
}
const formaDe = (v, opcoes = {}) => { const saida = {}; achatar(v, '', saida, opcoes); return Object.fromEntries(Object.entries(saida).map(([k, s]) => [k || '.', [...s].sort()])); };
const somar = (a, b) => { for (const [k, l] of Object.entries(b)) a[k] = [...new Set([...(a[k] || []), ...l])].sort(); return a; };

// ---------- registro de um ambiente: cada resposta bruta e cada resultado do cliente, por passo ----------
function novoRegistro() {
  const r = { passo: 'início', chamadas: {}, notas: {}, observacoes: {}, contagem: {}, lugares: new Map(), erros: [], semComparar: false };
  r.nota = (nome, valor, opcoes) => { r.notas[`${r.passo} › ${nome}`] = formaDe(valor, opcoes); };
  // Onde o falso é mais rígido que o real de propósito, ou onde a resposta depende do que o portal já tem: fica anotado, mas não entra na comparação.
  r.observa = async (nome, fazer) => { r.semComparar = true; try { r.observacoes[`${r.passo} › ${nome}`] = await calado(fazer); } finally { r.semComparar = false; } };
  return r;
}
function gravador(buscar, reg) {
  return async (url, o = {}) => {
    if (reg.semComparar) return buscar(url, o);
    const u = new URL(String(url)), baixa = (o.method || 'GET') === 'GET';
    const metodo = baixa ? 'download' : u.pathname.split('/').filter(Boolean).pop();
    // páginas e novas tentativas do mesmo pedido ficam no mesmo lugar: as formas se somam
    const pedido = `${reg.passo}\n${metodo}\n${baixa ? '' : String(o.body || '').replace(/,?"start":-?\d+/, '')}`;
    let nome = reg.lugares.get(pedido);
    if (!nome) { const k = `${reg.passo} › ${metodo}`; reg.contagem[k] = (reg.contagem[k] || 0) + 1; nome = `${k} #${reg.contagem[k]}`; reg.lugares.set(pedido, nome); }
    const r = await buscar(url, o);
    let forma;
    if (baixa) forma = formaDe({ status: r.status }, { literal: true });
    else {
      let d = null;
      try { d = await (typeof r.clone === 'function' ? r.clone() : r).json(); } catch { d = null; }
      if (r.status === 503 || (d && d.error === 'QUERY_LIMIT_EXCEEDED')) return r;      // o cliente tenta de novo
      let corpo = d && typeof d === 'object' ? d : { semJson: true };
      // o portal tem campos de outros aplicativos; aqui só interessam os do projeto
      if (/\.userfield\.list$/.test(metodo) && Array.isArray(corpo.result)) corpo = { ...corpo, result: corpo.result.filter((f) => DO_PROJETO(f.FIELD_NAME)) };
      const descricao = typeof corpo.error_description === 'string' ? semEndereco(corpo.error_description).replace(/\d+/g, 'N').slice(0, 200) : corpo.error_description;
      forma = { ...formaDe({ status: r.status, error: corpo.error, error_description: descricao, semJson: corpo.semJson }, { literal: true }), ...formaDe({ result: corpo.result, next: corpo.next, total: corpo.total }) };
    }
    reg.chamadas[nome] = somar(reg.chamadas[nome] || {}, forma);
    return r;
  };
}

// ---------- guarda: nenhum pedido sai sem conferir que só toca no que é do roteiro ----------
const LEITURA = new Set(['server.time', 'user.get', 'crm.status.list', 'crm.deal.userfield.list', 'crm.company.userfield.list', 'crm.contact.userfield.list', 'crm.deal.list', 'crm.deal.get', 'crm.contact.list', 'crm.contact.get',
  'crm.company.list', 'crm.company.get', 'crm.timeline.comment.list', 'disk.folder.get', 'disk.folder.getchildren', 'disk.file.get', 'tasks.task.get', 'tasks.task.list']);
function guarda(buscar, hostPermitido) {
  const nosso = { negocio: new Set(), contato: new Set(), pasta: new Set(), arquivo: new Set(), tarefa: new Set() };
  const recusar = (porque) => { g.violacoes.push(porque); throw new Error(`GUARDA: pedido barrado antes de sair — ${porque}`); };
  const dono = (tipo, id, metodo) => { if (!nosso[tipo].has(Number(id))) recusar(`${metodo} em ${tipo} que não foi criado por este roteiro`); };
  const anota = (tipo) => (id) => { const n = Number(id); if (Number.isInteger(n) && n > 0) nosso[tipo].add(n); };
  function conferir(metodo, p) {
    if (LEITURA.has(metodo)) return null;
    const f = p.fields || {};
    switch (metodo) {
      case 'crm.deal.add':
        if (!String(f.TITLE || '').startsWith(MARCA)) recusar('negócio sem a marca de teste no título');
        if (Number(f.COMPANY_ID)) recusar('negócio de teste ligado a empresa');
        return anota('negocio');
      case 'crm.deal.update':
        if (Number(f.COMPANY_ID)) recusar('negócio de teste ligado a empresa');
        if (f.TITLE !== undefined && !String(f.TITLE).startsWith(MARCA)) recusar('negócio de teste perderia a marca');
        return dono('negocio', p.id, metodo), null;
      case 'crm.deal.delete': return dono('negocio', p.id, metodo), null;
      case 'crm.contact.add':
        if (`${f.NAME} ${f.LAST_NAME}`.slice(0, MARCA.length) !== MARCA) recusar('contato sem a marca de teste no nome');
        return anota('contato');
      case 'crm.contact.delete': return dono('contato', p.id, metodo), null;
      case 'crm.timeline.comment.add':
        if (!String(f.COMMENT || '').startsWith(MARCA)) recusar('comentário sem a marca de teste');
        return dono('negocio', f.ENTITY_ID, metodo), null;
      case 'disk.folder.addsubfolder':
        if (!String((p.data || {}).NAME || '').startsWith(`${MARCA_PASTA} `)) recusar('pasta sem a marca de teste no nome');
        if (Number(p.id) !== CLIENTES && !nosso.pasta.has(Number(p.id))) recusar('pasta fora da pasta de teste');
        return (r) => anota('pasta')(r && r.ID);
      case 'disk.folder.uploadfile': dono('pasta', p.id, metodo); return (r) => anota('arquivo')(r && r.ID);
      case 'disk.folder.deletetree': return dono('pasta', p.id, metodo), null;
      case 'disk.file.markdeleted': case 'disk.file.delete': return dono('arquivo', p.id, metodo), null;
      case 'tasks.task.add':
        if (!String(f.TITLE || '').startsWith(MARCA) || Number(f.RESPONSIBLE_ID) !== RESPONSAVEL) recusar('tarefa sem a marca ou com outro responsável');
        return (r) => anota('tarefa')(r && r.task ? r.task.id : r);
      case 'tasks.task.update':
        if (f.RESPONSIBLE_ID !== undefined && Number(f.RESPONSIBLE_ID) !== RESPONSAVEL) recusar('tarefa de teste para outro responsável');
        if (f.TITLE !== undefined && !String(f.TITLE).startsWith(MARCA)) recusar('tarefa de teste perderia a marca');
        return dono('tarefa', p.taskId, metodo), null;
      case 'tasks.task.complete': case 'tasks.task.delete': return dono('tarefa', p.taskId, metodo), null;
      default: return recusar(`método fora da lista do roteiro: ${String(metodo).slice(0, 60)}`);
    }
  }
  const g = async (url, o = {}) => {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' || u.host !== hostPermitido) recusar('pedido para fora do portal');
    if ((o.method || 'GET') === 'GET') return buscar(url, o);         // download: leitura
    const metodo = u.pathname.split('/').filter(Boolean).pop();
    let p = {};
    try { p = JSON.parse(o.body || '{}'); } catch { recusar('corpo que não é JSON'); }
    const depois = conferir(metodo, p);
    const r = await buscar(url, o);
    if (depois && r.ok) {
      let d = null;
      try { d = await (typeof r.clone === 'function' ? r.clone() : r).json(); } catch { d = null; }     // sem JSON: o cliente relata a falha
      if (d && d.result !== undefined && d.result !== null && !d.error) depois(d.result);
    }
    return r;
  };
  g.violacoes = [];
  // Sobra achada pela busca só entra na lista do que pode ser apagado se tiver mesmo a marca.
  g.adotar = (tipo, id, nome) => { const t = String(nome || ''); if (tipo === 'pasta' ? !t.startsWith(`${MARCA_PASTA} `) : !t.startsWith(MARCA)) throw new Error('GUARDA: registro sem a marca de teste não é adotado.'); nosso[tipo].add(Number(id)); };
  return g;
}
function ritmo(buscar, ms) {
  let livre = 0;
  return async (url, o) => { const agora = Date.now(), espera = Math.max(0, livre - agora); livre = Math.max(agora, livre) + ms; if (espera) await new Promise((ok) => setTimeout(ok, espera)); return buscar(url, o); };
}

// ---------- sobras: tudo que tem a marca ----------
async function sobras(bx) {
  const achadas = [];
  for (const d of await bx.todos('crm.deal.list', { filter: { '%TITLE': 'TESTE AUTOMÁTICO - pode apagar' }, select: ['ID', 'TITLE'] }, 500)) if (String(d.TITLE).startsWith(MARCA)) achadas.push({ tipo: 'negocio', id: Number(d.ID), nome: d.TITLE });
  for (const c of await bx.todos('crm.contact.list', { filter: { NAME: MARCA.split(' ')[0], '%LAST_NAME': 'pode apagar]' }, select: ['ID', 'NAME', 'LAST_NAME'] }, 500)) if (`${c.NAME} ${c.LAST_NAME}`.startsWith(MARCA)) achadas.push({ tipo: 'contato', id: Number(c.ID), nome: `${c.NAME} ${c.LAST_NAME}` });
  // Tarefa de teste é sempre do mesmo responsável; se o filtro por pedaço do título não valer, a lista continua pequena.
  for (const t of await bx.todos('tasks.task.list', { filter: { '%TITLE': 'TESTE AUTOMÁTICO - pode apagar', RESPONSIBLE_ID: RESPONSAVEL }, select: ['ID', 'TITLE'] }, 500)) if (String(t.title).startsWith(MARCA)) achadas.push({ tipo: 'tarefa', id: Number(t.id), nome: t.title });
  // No Drive o filtro por pedaço do nome pode não valer: confere o nome de cada item e olha no máximo 500.
  for (const f of await bx.todos('disk.folder.getchildren', { id: CLIENTES, filter: { '%NAME': MARCA_PASTA } }, 500)) if (String(f.NAME).startsWith(`${MARCA_PASTA} `) && String(f.TYPE) === 'folder') achadas.push({ tipo: 'pasta', id: Number(f.ID), nome: f.NAME });
  return achadas;
}
// Arquivo e pasta que o roteiro criou: nem na lixeira do Drive pode ter ficado.
async function sobrasNoDrive(bx, criados) {
  const achadas = [];
  for (const [tipo, metodo, ids] of [['arquivo', 'disk.file.get', criados.todosArquivos], ['pasta', 'disk.folder.get', criados.todasPastas]]) {
    for (const id of ids) {
      try { if (await calado(() => bx.chamar(metodo, { id }))) achadas.push({ tipo, id, nome: 'ainda existe (pode estar na lixeira do Drive)' }); }
      catch (e) { if (!/NOT_FOUND/.test(String(e && e.codigo))) achadas.push({ tipo, id, nome: 'não foi possível conferir' }); }
    }
  }
  return achadas;
}
async function apagar(bx, item) {
  if (item.tipo === 'negocio') await bx.chamar('crm.deal.delete', { id: item.id });
  else if (item.tipo === 'contato') await bx.chamar('crm.contact.delete', { id: item.id });
  else if (item.tipo === 'tarefa') await bx.chamar('tasks.task.delete', { taskId: item.id });
  else if (item.tipo === 'pasta') await bx.chamar('disk.folder.deletetree', { id: item.id });
  else if (item.tipo === 'arquivo') await bx.chamar('disk.file.delete', { id: item.id });
}
// O modo --limpar: procura o que tem a marca, apaga e devolve o que ainda sobrou. A guarda só adota o que tem mesmo a marca.
async function limpar(bx, g, avisar = () => {}) {
  const achadas = await sobras(bx);
  if (!achadas.length) return [];
  for (const item of achadas) { g.adotar(item.tipo, item.id, item.nome); await apagar(bx, item); avisar(`apagado: ${item.tipo} ${item.id}`); }
  return sobras(bx);
}

// ---------- o roteiro (o mesmo para o falso e para o real) ----------
// CPF de teste com o último dígito verificador errado de propósito: não é o CPF de ninguém.
function cpfDeTeste(n) {
  const d = `70${String(n).padStart(7, '0')}`.slice(0, 9).split('').map(Number);
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); d.push(((s * 10) % 11) % 10); }
  d[10] = (d[10] + 1) % 10;
  return d.join('');
}
async function roteiro({ bx, limpeza, reg, n, cru, criados, avisar }) {
  const falhou = (e) => ({ status: (e && e.status) || 0, codigo: (e && e.codigo) || '', mensagem: e && !e.status ? semEndereco(e.message).slice(0, 200) : '' });
  const tenta = async (fazer) => { try { await calado(fazer); return 'deu certo'; } catch (e) { return falhou(e); } };
  async function passo(nome, fazer, essencial) {
    reg.passo = nome;
    avisar(nome);
    try { await fazer(); } catch (e) {
      reg.nota('PASSO INTERROMPIDO', falhou(e), { literal: true });
      reg.erros.push(`${nome}: ${semEndereco((e && e.message) || e).slice(0, 200)}`);
      if (essencial) throw new Error(`O passo "${nome}" é a base dos outros: o roteiro para aqui.`);
    }
  }
  const titulo = (funil) => `${MARCA} ${funil} ${n}`;
  const cpf = cpfDeTeste(n);
  const vivos = () => Object.values(criados.negocios);

  try {
    await passo('dic', async () => {
      const m = await bx.dic();
      reg.nota('etapas', m.etapas, { literal: true });
      reg.nota('nomes das listas', Object.fromEntries(Object.entries(m.listas).map(([c, l]) => [c, l.map((x) => x.nome)])), { literal: true });
      reg.nota('ids das listas', Object.values(m.listas).flat().map((x) => x.id));
      reg.nota('nomes das listas de empresa', Object.fromEntries(Object.entries(m.listasEmpresa).map(([c, l]) => [c, l.map((x) => x.nome)])), { literal: true });
      reg.nota('etapa por nome', await bx.etapa('Indicações', 'Aguardando distribuição'), { literal: true });
      reg.nota('nome da etapa', await bx.nomeEtapa('Trabalhista', 'C21:APOLOGY'), { literal: true });
      reg.nota('nome do item de lista', await bx.nomeLista('TESE', await bx.lista('TESE', 'Defesa da empresa')), { literal: true });
    }, true);
    await passo('campos do portal', async () => {
      // bitrix/campos.json diz a verdade? Cada campo do projeto tem de existir no portal com o mesmo tipo e a mesma multiplicidade.
      for (const [entidade, nome] of [['negocio', 'deal'], ['empresa', 'company'], ['contato', 'contact']]) {
        const reais = new Map((await bx.todos(`crm.${nome}.userfield.list`, { order: { ID: 'ASC' } })).map((f) => [f.FIELD_NAME, f]));
        const problemas = [];
        for (const [codigo, def] of Object.entries(CAMPOS[entidade])) {
          const f = reais.get(dx(codigo));
          if (!f) problemas.push(`${codigo}: não existe no portal`);
          else if (f.USER_TYPE_ID !== TIPO_REST[def.tipo] || (f.MULTIPLE === 'Y') !== !!def.varios) problemas.push(`${codigo}: no portal é ${f.USER_TYPE_ID}${f.MULTIPLE === 'Y' ? ' (vários)' : ''}`);
        }
        reg.nota(`campos de ${entidade} que diferem de bitrix/campos.json`, problemas, { literal: true });
        // a configuração (SETTINGS) que o portal guarda para cada tipo de campo do projeto: não é dado de ninguém, sai inteira
        const porTipo = {};
        for (const f of reais.values()) if (DO_PROJETO(f.FIELD_NAME)) (porTipo[`${f.USER_TYPE_ID}${f.MULTIPLE === 'Y' ? ' (vários)' : ''}`] ||= new Set()).add(JSON.stringify(f.SETTINGS));
        reg.nota(`configuração por tipo de campo de ${entidade}`, Object.fromEntries(Object.entries(porTipo).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, [...v].sort()])), { literal: true });
        reg.nota(`campos DX de ${entidade} no portal que não estão em bitrix/campos.json`, [...reais.keys()].filter((k) => k.startsWith('UF_CRM_DX_') && !Object.hasOwn(CAMPOS[entidade], k.slice(10))).sort(), { literal: true });
      }
    });
    await passo('usuarios', async () => {
      const l = await bx.usuarios();
      reg.nota('lista', l);
      reg.nota('o responsável de teste existe e está ativo', l.some((u) => u.id === String(RESPONSAVEL)), { literal: true });
      reg.nota('nome por id', (await bx.nomeUsuario(RESPONSAVEL)) !== '', { literal: true });
      reg.nota('nome de quem não existe', await bx.nomeUsuario(999999999), { literal: true });
    });
    await passo('contato', async () => {
      reg.nota('CPF de teste ainda não cadastrado', (await bx.contatoPorDoc(cpf)) === null, { literal: true });
      criados.contato = await bx.criarContato({ nome: `${MARCA} Contato ${n}`, cpf, telefone: '(51) 90000-0000', email: `teste-automatico-${n}@dexsata.invalid` });
      reg.nota('id criado', criados.contato);
      const mapa = await bx.contatos([criados.contato, String(criados.contato)]);
      reg.nota('contatos', [...mapa.values()].map(({ id, ...c }) => ({ ...c, idCerto: id === criados.contato })), { literal: true });
      const achado = await bx.contatoPorDoc(cpf);
      reg.nota('por documento acha o mesmo', !!achado && achado.id === criados.contato, { literal: true });
      await bx.chamar('crm.contact.get', { id: criados.contato });
      // Páginas acima de 50: só há o que conferir se o portal já tiver mais de 50 contatos. Lê só os ids; não cria nada.
      await reg.observa('páginas da lista de contatos (só ids)', async () => {
        const l = await bx.todos('crm.contact.list', { select: ['ID'], order: { ID: 'ASC' } }, 120), ids = l.map((c) => Number(c.ID));
        return { lidos: ids.length > 100 ? 'mais de 100' : ids.length > 50 ? 'de 51 a 100' : 'até 50', crescentes: ids.every((x, i) => !i || x > ids[i - 1]), soIds: l.every((c) => Object.keys(c).join() === 'ID') };
      });
    });
    await passo('empresas (só leitura)', async () => {
      const l = await bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira }, { max: 50 });
      reg.nota('lista', l);
      reg.nota('uma', l.length ? await bx.empresa(l[0].id) : null);
      reg.nota('a que não existe', await bx.empresa(999999999), { literal: true });
    });
    await passo('criar negócios', async () => {
      for (const funil of FUNIS) {
        const magro = funil === 'Publicações';            // um dos sete nasce sem os campos opcionais, para ver o campo nunca gravado
        const uf = await bx.campos(magro ? { NUMERO: `TESTE-${n}` } : {
          NUMERO: `TESTE-${n}`, RESUMO: 'Linha 1\nLinha 2 com acento: ação, coração.', TESE: 'Revisão de veículos', ORCVALOR: 2500.5, VLCAUSA: 100000, LEMBRETES: 3, ACPERC: 30.5,
          LIMPROT: '2026-12-20', ENVEM: '2026-12-10T14:30:15Z', REUNIAOEM: '2026-12-21T09:15', URGENTE: true, AUDIENCIA: false, ADVOGADO: String(RESPONSAVEL), ITENS: ['Extrato', 'Comprovante de renda'],
          TIPOPED: ['Horas extras', 'FGTS'], PASTA: 123456, [FUNIS.indexOf(funil) % 2 ? 'COMPROV' : 'REPCOMP']: { nome: `comprovante ${n}.pdf`, base64: PDF.toString('base64') },
        });
        criados.negocios[funil] = await bx.criarNegocio(funil, (await bx.dic()).etapas[funil][0].nome, {
          TITLE: titulo(funil), ASSIGNED_BY_ID: RESPONSAVEL, ...(funil === 'Indicações' || funil === 'Trabalhista' ? { CONTACT_ID: criados.contato } : {}),
          ...(funil === 'Faturas' || funil === 'Despesas' ? { OPPORTUNITY: 1234.5 } : {}), ...uf,
        });
      }
      reg.nota('ids criados', vivos());
    });
    await passo('ler', async () => {
      for (const funil of FUNIS) await bx.negocio(criados.negocios[funil], funil);
      const d = await bx.negocio(criados.negocios['Indicações']);
      reg.nota('sem dizer o funil', d.TITLE === titulo('Indicações'), { literal: true });
      reg.nota('pedido como se fosse de outro funil', await tenta(() => bx.negocio(criados.negocios['Indicações'], 'Trabalhista')), { literal: true });
      reg.nota('aceita lista de funis', await tenta(() => bx.negocio(criados.negocios.Faturas, ['Despesas', 'Faturas'])), { literal: true });
    });
    await passo('listar', async () => {
      const todosIds = vivos(), meus = { ID: todosIds };
      const conta = async (filtro) => { try { return (await bx.todos('crm.deal.list', { filter: filtro, select: ['ID'] }, 500)).length; } catch (e) { return falhou(e); } };
      const nota = async (nome, filtro) => reg.nota(nome, await conta(filtro), { literal: true });
      const l = await bx.negocios('Indicações', { '%TITLE': `Indicações ${n}` });
      reg.nota('negocios() por pedaço do título', l.length, { literal: true });
      const semSelect = await bx.chamar('crm.deal.list', { filter: meus });
      reg.nota('ordem quando não se pede', semSelect.map((d) => Number(d.ID)).join() === [...todosIds].sort((a, b) => a - b).join() ? 'ID crescente' : 'outra', { literal: true });
      await bx.chamar('crm.deal.list', { filter: meus, select: ['TITLE', dx('NUMERO')] });
      await bx.chamar('crm.deal.list', { filter: meus, select: ['ID', 'TITLE', 'UF_*'] });
      const desc = await bx.chamar('crm.deal.list', { filter: meus, select: ['ID'], order: { ID: 'DESC' } });
      reg.nota('ordem ID DESC', desc.map((d) => Number(d.ID)).join() === [...todosIds].sort((a, b) => b - a).join(), { literal: true });
      const porTitulo = await bx.chamar('crm.deal.list', { filter: meus, select: ['ID', 'TITLE'], order: { TITLE: 'ASC' } });
      reg.nota('ordem por TITLE', porTitulo.map((d) => d.TITLE).join('|') === FUNIS.map(titulo).sort((a, b) => a.localeCompare(b, 'pt-BR')).join('|'), { literal: true });
      await nota('por funcionário', { ...meus, [dx('ADVOGADO')]: RESPONSAVEL });
      await nota('por sim/não', { ...meus, [dx('URGENTE')]: 1 });
      await nota('por sim/não falso', { ...meus, [dx('URGENTE')]: 0 });
      await nota('por item de lista', { ...meus, [dx('TESE')]: await bx.lista('TESE', 'Revisão de veículos') });
      await nota('por lista de vários', { ...meus, [dx('TIPOPED')]: await bx.lista('TIPOPED', 'FGTS') });
      await nota('data <=', { ...meus, [`<=${dx('LIMPROT')}`]: '2026-12-20' });
      await nota('data <', { ...meus, [`<${dx('LIMPROT')}`]: '2026-12-20' });
      // ENVEM foi gravado como 2026-12-10T14:30:15Z = 11:30:15 em Brasília (fuso de quem chama) = 17:30:15 no fuso do portal
      const envem = `>=${dx('ENVEM')}`;
      // com fuso, o filtro de campo de data e hora do projeto não acha nada no real (o falso recusa); o cliente reescreve na hora de Brasília
      await reg.observa('instante >= o próprio, escrito em -03:00', () => conta({ ...meus, [envem]: '2026-12-10T11:30:15-03:00' }));
      await reg.observa('instante >= o próprio, escrito em +03:00', () => conta({ ...meus, [envem]: '2026-12-10T17:30:15+03:00' }));
      await reg.observa('instante >= seis horas antes, escrito em Z', () => conta({ ...meus, [envem]: '2026-12-10T08:30:15Z' }));
      await nota('instante >= o próprio, sem fuso (hora de Brasília)', { ...meus, [envem]: '2026-12-10T11:30:15' });
      await nota('instante >= um segundo depois, sem fuso', { ...meus, [envem]: '2026-12-10T11:30:16' });
      await nota('instante igual ao próprio, sem fuso', { ...meus, [dx('ENVEM')]: '2026-12-10T11:30:15' });
      reg.nota('negocios() com instante em Z: o cliente reescreve', (await bx.negocios('Indicações', { ...meus, [envem]: '2026-12-10T14:30:15Z' })).length, { literal: true });
      reg.nota('negocios() com instante um segundo depois, em +03:00', (await bx.negocios('Indicações', { ...meus, [envem]: '2026-12-10T17:30:16+03:00' })).length, { literal: true });
      reg.nota('negocios() com lista de ids vazia', (await bx.negocios('Indicações', { ID: [] })).length, { literal: true });
      await nota('instante >= o dia', { ...meus, [envem]: '2026-12-10' });
      await nota('instante > o dia', { ...meus, [`>${dx('ENVEM')}`]: '2026-12-10' });
      await nota('instante >= o dia seguinte', { ...meus, [envem]: '2026-12-11' });
      const hora = (h, fuso) => { const t = Date.now() + h * 3600000; return fuso === 'Z' ? `${new Date(t).toISOString().slice(0, 19)}Z` : `${new Date(t + (fuso === '+03:00' ? 3 : -3) * 3600000).toISOString().slice(0, 19)}${fuso}`; };
      await nota('criado há menos de uma hora, em -03:00', { ...meus, '>=DATE_CREATE': hora(-1, '-03:00') });
      await nota('criado há menos de uma hora, em Z', { ...meus, '>=DATE_CREATE': hora(-1, 'Z') });
      await nota('criado há menos de uma hora, em +03:00', { ...meus, '>=DATE_CREATE': hora(-1, '+03:00') });
      await nota('criado há menos de sete horas, em Z', { ...meus, '>=DATE_CREATE': hora(-7, 'Z') });
      await nota('criado daqui a uma hora, em -03:00', { ...meus, '>=DATE_CREATE': hora(1, '-03:00') });
      // Sem fuso, o campo padrão não é lido na hora de Brasília ("daqui a três horas em Brasília" já teria passado no fuso do portal):
      // o falso recusa; do portal, pedido direto, só se anota o que ele faz…
      const ontem = dia(new Date(Date.now() - 86400000)), depoisDeAmanha = dia(new Date(Date.now() + 2 * 86400000));
      await reg.observa('criado há menos de uma hora, sem fuso, direto', () => conta({ ...meus, '>=DATE_CREATE': hora(-1, '') }));
      await reg.observa('criado daqui a três horas (hora de Brasília), sem fuso, direto', () => conta({ ...meus, '>=DATE_CREATE': hora(3, '') }));
      await reg.observa('criado depois de 2099, sem fuso, direto', () => conta({ ...meus, '>=DATE_CREATE': '2099-01-01T00:00:00' }));
      await reg.observa('criado desde ontem, só o dia, direto', () => conta({ ...meus, '>=DATE_CREATE': ontem }));
      await reg.observa('criado depois de amanhã, só o dia, direto', () => conta({ ...meus, '>DATE_CREATE': depoisDeAmanha }));
      // …e pelo cliente, que escreve o fuso de Brasília no pedido, o filtro vale
      const pelo = async (filtro) => (await bx.negocios('Indicações', { ...meus, ...filtro })).length;
      reg.nota('negocios() criados há menos de uma hora, sem fuso', await pelo({ '>=DATE_CREATE': hora(-1, '') }), { literal: true });
      reg.nota('negocios() criados daqui a três horas, sem fuso', await pelo({ '>=DATE_CREATE': hora(3, '') }), { literal: true });
      reg.nota('negocios() criados desde ontem, só o dia', await pelo({ '>=DATE_CREATE': ontem }), { literal: true });
      reg.nota('negocios() criados depois de amanhã, só o dia', await pelo({ '>DATE_CREATE': depoisDeAmanha }), { literal: true });
      // os outros instantes padrão respeitam o fuso escrito, como DATE_CREATE?
      for (const [nome, campo] of [['mudado', 'DATE_MODIFY'], ['movido de etapa', 'MOVED_TIME'], ['com atividade', 'LAST_ACTIVITY_TIME']]) {
        await reg.observa(`${nome} há menos de uma hora, em -03:00`, () => conta({ ...meus, [`>=${campo}`]: hora(-1, '-03:00') }));
        await reg.observa(`${nome} daqui a uma hora, em -03:00`, () => conta({ ...meus, [`>=${campo}`]: hora(1, '-03:00') }));
      }
      await nota('valor >', { ...meus, '>OPPORTUNITY': 1000 });
      await reg.observa('dinheiro em campo do projeto >', () => conta({ ...meus, [`>${dx('ORCVALOR')}`]: 2000 }));
      await reg.observa('dinheiro em campo do projeto <', () => conta({ ...meus, [`<${dx('ORCVALOR')}`]: 10000 }));
      await nota('inteiro em campo do projeto >=', { ...meus, [`>=${dx('LEMBRETES')}`]: 3 });
      await nota('diferente de', { ...meus, '!CATEGORY_ID': IDS.funis.Faturas });
      await nota('fora da lista', { ...meus, '!CATEGORY_ID': [IDS.funis.Faturas, IDS.funis.Despesas] });
      await nota('texto igual sem olhar maiúsculas', { ...meus, [dx('NUMERO')]: `teste-${n}` });
      await reg.observa('texto vazio com ""', () => conta({ ...meus, [dx('RESUMO')]: '' }));
      await reg.observa('texto vazio com null', () => conta({ ...meus, [dx('RESUMO')]: null }));
      await nota('texto vazio com false', { ...meus, [dx('RESUMO')]: false });
      await nota('texto não vazio com ""', { ...meus, [`!${dx('RESUMO')}`]: '' });
      await nota('texto não vazio com false', { ...meus, [`!${dx('RESUMO')}`]: false });
      await reg.observa('lista vazia com ""', () => conta({ ...meus, [dx('TESE')]: '' }));
      await nota('lista vazia com false', { ...meus, [dx('TESE')]: false });
      await nota('lista de vários vazia com false', { ...meus, [dx('TIPOPED')]: false });
      await nota('data vazia com false', { ...meus, [dx('LIMPROT')]: false });
      await nota('instante vazio com false', { ...meus, [dx('ENVEM')]: false });
      await nota('dinheiro vazio com false', { ...meus, [dx('ORCVALOR')]: false });
      await nota('inteiro vazio com false', { ...meus, [dx('LEMBRETES')]: false });
      await nota('funcionário vazio com false', { ...meus, [dx('ADVOGADO')]: false });
      await nota('funcionário não vazio com false', { ...meus, [`!${dx('ADVOGADO')}`]: false });
      await nota('sem contato', { ...meus, CONTACT_ID: 0 });
      await nota('etapa aberta', { ...meus, STAGE_SEMANTIC_ID: 'P' });
      await reg.observa('lista de ids vazia no filtro', () => conta({ '%TITLE': `pode apagar] Indicações ${n}`, ID: [] }));
      await reg.observa('campo que não existe no filtro', () => conta({ ...meus, UF_CRM_DX_NAO_EXISTE: 1 }));
    });
    await passo('mudar', async () => {
      const magro = criados.negocios.Publicações, alvo = criados.negocios.Despesas;
      // 22h de Brasília do dia 10 já é dia 11 no fuso do portal: para saber de que lado fica o filtro por dia
      await bx.mudarNegocio(magro, await bx.campos({ ACPERC: 12, TIPOPED: ['Outro'], ORCVALOR: 1999.99, VLCAUSA: 0.1, URGENTE: true, ENVEM: '2026-12-10T22:00:00-03:00' }));
      await bx.negocio(magro, 'Publicações');
      const conta = async (filtro) => { try { return (await bx.todos('crm.deal.list', { filter: { ID: magro, ...filtro }, select: ['ID'] }, 50)).length; } catch (e) { return falhou(e); } };
      reg.nota('22h de Brasília do dia 10: antes do dia 11', await conta({ [`<${dx('ENVEM')}`]: '2026-12-11' }), { literal: true });
      reg.nota('22h de Brasília do dia 10: desde o dia 11', await conta({ [`>=${dx('ENVEM')}`]: '2026-12-11' }), { literal: true });
      reg.nota('22h de Brasília do dia 10: até o dia 10', await conta({ [`<=${dx('ENVEM')}`]: '2026-12-10' }), { literal: true });
      // limpar cada tipo: como fica o campo vazio depois de ter tido valor
      await bx.mudarNegocio(alvo, await bx.campos({ NUMERO: '', RESUMO: null, TESE: '', ORCVALOR: '', LEMBRETES: null, ACPERC: '', LIMPROT: '', ENVEM: null, URGENTE: false, ADVOGADO: '', ITENS: [], TIPOPED: null, PASTA: '', COMPROV: '', REPCOMP: '' }));
      const d = await bx.negocio(alvo, 'Despesas');
      reg.nota('campo de arquivo depois de limpar com texto vazio', [dx('COMPROV'), dx('REPCOMP')].every((k) => d[k] === undefined || d[k] === null || d[k] === '' || d[k] === false) ? 'limpou' : 'continua', { literal: true });
      await bx.chamar('crm.deal.list', { filter: { ID: [alvo, magro] }, select: ['ID', 'TITLE', 'UF_*'] });       // o campo limpo, visto pela listagem
      await bx.mudarNegocio(alvo, { TITLE: `${titulo('Despesas')} (mudado)`, OPPORTUNITY: 10, COMMENTS: 'observação' });
      await bx.negocio(alvo, 'Despesas');
      reg.nota('mudar sem campos não chama', await tenta(() => bx.mudarNegocio(alvo, {})), { literal: true });
    });
    await passo('mover de etapa', async () => {
      const ind = criados.negocios['Indicações'], trb = criados.negocios.Trabalhista;
      await bx.moverNegocio(ind, 'Indicações', 'Aguardando distribuição', await bx.campos({ DISTEM: '2026-12-11T10:00:00-03:00' }));
      await bx.negocio(ind, 'Indicações');
      await bx.moverNegocio(ind, 'Indicações', 'Encerrada com êxito');
      await bx.negocio(ind, 'Indicações');
      // No portal, o outro negócio do mesmo contato vira "cliente que volta" no instante em que este é ganho, sem ser gravado.
      await reg.observa('negócio do mesmo contato logo depois de o outro ser ganho', async () => (await bx.chamar('crm.deal.get', { id: trb })).IS_RETURN_CUSTOMER);
      await bx.mudarNegocio(trb, { STAGE_ID: await bx.etapa('Trabalhista', 'Desqualificado'), ...(await bx.campos({ MOTDESQ: 'Outro' })) });
      await bx.negocio(trb, 'Trabalhista');
      await bx.moverNegocio(trb, 'Trabalhista', 'Em qualificação');       // reabre: de perda para andamento
      await bx.negocio(trb, 'Trabalhista');
      const fechados = await bx.todos('crm.deal.list', { filter: { ID: vivos(), CLOSED: 'Y' }, select: ['ID'] }, 500);
      reg.nota('filtro por CLOSED', fechados.length, { literal: true });
      // Negócio de outro funil: o cliente confere antes e responde 404, sem gravar nada (o comentário de "mudar" continua lá).
      const desp = criados.negocios.Despesas;
      reg.nota('moverNegocio com o funil errado', await tenta(() => bx.moverNegocio(desp, 'Indicações', 'Aguardando distribuição', { COMMENTS: 'não pode gravar' })), { literal: true });
      reg.nota('moverNegocio com o funil errado não grava nada', (await bx.negocio(desp, 'Despesas')).COMMENTS, { literal: true });
      // Direto no update, etapa de outro funil e troca de funil: o falso recusa de propósito; do portal só se anota o que ele faz.
      const fat = criados.negocios.Faturas, deOutro = (await bx.dic()).etapas['Indicações'][0].id;
      const ficou = async () => { const d = await bx.chamar('crm.deal.get', { id: fat }); return { funil: Number(d.CATEGORY_ID), etapa: String(d.STAGE_ID), comentario: d.COMMENTS }; };
      await reg.observa('etapa de outro funil no update', async () => ({ resposta: await tenta(() => bx.chamar('crm.deal.update', { id: fat, fields: { STAGE_ID: deOutro } })), ficou: await ficou() }));
      await reg.observa('etapa de outro funil junto com outro campo', async () => ({ resposta: await tenta(() => bx.chamar('crm.deal.update', { id: fat, fields: { STAGE_ID: deOutro, COMMENTS: 'gravado junto' } })), ficou: await ficou() }));
      await reg.observa('troca de funil pelo update', async () => ({ resposta: await tenta(() => bx.chamar('crm.deal.update', { id: fat, fields: { CATEGORY_ID: IDS.funis['Indicações'] } })), ficou: await ficou() }));
    });
    await passo('comentários', async () => {
      const id = criados.negocios.Chamados;
      reg.nota('id', await bx.comentar(id, `${MARCA} primeiro\nsegunda linha <b>negrito</b> & "aspas" [b]bb[/b]`));
      await bx.comentar(id, `${MARCA} segundo`);
      const l = await bx.comentarios(id);
      reg.nota('lista', l);
      reg.nota('textos', l.map((c) => c.texto), { literal: true });
      reg.nota('sem comentário', await bx.comentarios(criados.negocios.Despesas), { literal: true });
      reg.nota('comentário vazio', await tenta(() => bx.comentar(id, '   ')), { literal: true });
    });
    await passo('Drive', async () => {
      for (const nome of ['DEXSATA', 'Clientes', 'Acervo', 'Materiais do portal', 'Jurisprudências', 'Modelos de peça']) {
        const p = await bx.pasta(IDS.drive[nome]);
        reg.nota(`pasta ${nome}`, p && { nome: p.nome, pai: Object.keys(IDS.drive).find((k) => IDS.drive[k] === p.paiId) || 'fora de ids.json' }, { literal: true });
      }
      criados.pasta = await bx.subpasta(CLIENTES, `${MARCA_PASTA} ${n}`);
      criados.todasPastas.push(criados.pasta);
      reg.nota('subpasta cria', criados.pasta);
      reg.nota('subpasta acha a que existe', (await bx.subpasta(CLIENTES, `${MARCA_PASTA} ${n}`)) === criados.pasta, { literal: true });
      const sub = await bx.subpasta(criados.pasta, `${MARCA_PASTA} categoria: com / barra`);
      criados.todasPastas.push(sub);
      const envia = async (pastaId, nome) => { const r = await bx.enviar(pastaId, nome, PDF.toString('base64')); criados.arquivos.push(r.id); criados.todosArquivos.push(r.id); return r; };
      const a = await envia(criados.pasta, `${MARCA_PASTA} arquivo.pdf`);
      const b = await envia(criados.pasta, `${MARCA_PASTA} arquivo.pdf`);
      const c = await envia(sub, `${MARCA_PASTA} interno.pdf`);
      reg.nota('enviar', [a, b, c].map(({ nome, tamanho, ...r }) => r));
      reg.nota('nomes e tamanhos', [a, b, c].map(({ nome, tamanho }) => ({ nome, tamanho })), { literal: true });
      const l = await bx.filhos(criados.pasta);
      reg.nota('filhos', l.map(({ nome, tipo, tamanho, ...r }) => r));
      reg.nota('filhos (nome, tipo, tamanho)', l.map(({ nome, tipo, tamanho, paiId }) => ({ nome, tipo, tamanho, paiCerto: paiId === criados.pasta })).sort((x, y) => x.nome.localeCompare(y.nome)), { literal: true });
      const comFiltro = async (filtro) => (await bx.chamar('disk.folder.getchildren', { id: criados.pasta, filter: filtro })).length;
      reg.nota('filhos com filtro pelo nome exato', await comFiltro({ NAME: `${MARCA_PASTA} categoria com barra` }), { literal: true });
      reg.nota('filhos com filtro por pedaço do nome', await comFiltro({ '%NAME': 'arquivo' }), { literal: true });
      reg.nota('criar pasta com nome que já existe', await tenta(async () => { const r = await bx.chamar('disk.folder.addsubfolder', { id: criados.pasta, data: { NAME: `${MARCA_PASTA} categoria com barra` } }); criados.todasPastas.push(Number(r.ID)); }), { literal: true });
      const p = await bx.pasta(sub);
      reg.nota('pasta()', p && { nome: p.nome, paiCerto: p.paiId === criados.pasta, idCerto: p.id === sub }, { literal: true });
      reg.nota('dentroDe: arquivo na pasta', await bx.dentroDe(a.id, criados.pasta), { literal: true });
      reg.nota('dentroDe: arquivo de subpasta', await bx.dentroDe(c.id, criados.pasta), { literal: true });
      reg.nota('dentroDe: arquivo e a raiz Clientes', await bx.dentroDe(c.id, CLIENTES), { literal: true });
      reg.nota('dentroDe: fora (Jurisprudências)', await bx.dentroDe(a.id, IDS.drive['Jurisprudências']), { literal: true });
      reg.nota('dentroDe: arquivo de cima não está na subpasta', await bx.dentroDe(a.id, sub), { literal: true });
      reg.nota('dentroDe: pasta', await bx.dentroDe(sub, criados.pasta, 'pasta'), { literal: true });
      reg.nota('dentroDe: pasta pedida como arquivo', await bx.dentroDe(sub, criados.pasta), { literal: true });
      const baixado = await bx.baixar(a.id);
      reg.nota('baixar', { nome: baixado.nome, conteudoIgual: Buffer.compare(baixado.bytes, PDF) === 0 }, { literal: true });
      // como é o endereço de download (sem mostrá-lo) e se ele manda para outro lugar
      const bruto = await bx.chamar('disk.file.get', { id: a.id }), u = new URL(bruto.DOWNLOAD_URL);
      reg.nota('endereço de download', { https: u.protocol === 'https:', caminho: u.pathname.replace(/\/rest\/\d+\/[^/]+\//, '/rest/N/CHAVE/'), parametros: [...u.searchParams.keys()].sort() }, { literal: true });
      const direto = await cru(bruto.DOWNLOAD_URL, { method: 'GET', redirect: 'manual' });
      let destino = 'não redireciona';
      if (direto.status >= 300 && direto.status < 400) { try { const para = new URL(direto.headers.get('location'), u); destino = para.host === u.host ? 'o próprio portal' : `outro host (…${para.host.split('.').slice(-3).join('.')})`; } catch { destino = 'endereço ilegível'; } }
      try { await direto.arrayBuffer(); } catch { /* resposta sem corpo: nada a soltar */ }
      reg.nota('download sem seguir redirecionamento', { status: direto.status, destino }, { literal: true });
      await bx.apagarArquivo(b.id);
      reg.nota('depois de apagar: filhos', (await bx.filhos(criados.pasta)).length, { literal: true });
      reg.nota('depois de apagar: dentroDe', await bx.dentroDe(b.id, criados.pasta), { literal: true });
      reg.nota('depois de apagar: baixar', await tenta(() => bx.baixar(b.id)), { literal: true });
      reg.nota('depois de apagar: apagar de novo', await tenta(() => bx.apagarArquivo(b.id)), { literal: true });
      await bx.chamar('disk.file.get', { id: b.id });
    });
    await passo('tarefas', async () => {
      const ver = async (nome) => {
        const t = (await bx.chamar('tasks.task.get', { taskId: criados.tarefa, select: ['ID', 'TITLE', 'DESCRIPTION', 'DEADLINE', 'STATUS', 'RESPONSIBLE_ID', 'CREATED_BY', 'UF_CRM_TASK'] })).task;
        reg.nota(nome, { titulo: t.title, prazo: t.deadline, status: t.status, responsavel: t.responsibleId, negocio: [].concat(t.ufCrmTask || []).join() === `D_${criados.negocios['Indicações']}` }, { literal: true });
      };
      criados.tarefa = await bx.criarTarefa({ titulo: `${MARCA} tarefa ${n}`, descricao: 'Tarefa criada pelo roteiro de conferência.', responsavelId: RESPONSAVEL, prazo: '2026-12-30', negocioId: criados.negocios['Indicações'] });
      reg.nota('id', criados.tarefa);
      await ver('criada');
      const achadas = (await bx.chamar('tasks.task.list', { filter: { '%TITLE': 'TESTE AUTOMÁTICO - pode apagar', RESPONSIBLE_ID: RESPONSAVEL }, select: ['ID', 'TITLE'] })).tasks;
      reg.nota('lista por pedaço do título e responsável', achadas.filter((t) => Number(t.id) === criados.tarefa && String(t.title).startsWith(MARCA)).length, { literal: true });
      await bx.mudarTarefa(criados.tarefa, { titulo: `${MARCA} tarefa ${n} (mudada)`, prazo: '2026-12-31T10:00:00-03:00' });
      await ver('mudada');
      await bx.mudarTarefa(criados.tarefa, { DEADLINE: '2026-12-31T16:00:00Z' });            // o mesmo instante das 13h de Brasília, escrito em outro fuso
      await ver('prazo escrito em UTC');
      await bx.concluirTarefa(criados.tarefa);
      await ver('concluída');
      reg.nota('concluir de novo', await tenta(() => bx.concluirTarefa(criados.tarefa)), { literal: true });
      await bx.chamar('tasks.task.get', { taskId: criados.tarefa });
      const id = criados.tarefa;
      await bx.apagarTarefa(id);
      criados.tarefa = 0;
      reg.nota('ler a apagada', await tenta(() => bx.chamar('tasks.task.get', { taskId: id, select: ['ID', 'STATUS'] })), { literal: true });
      reg.nota('apagar de novo', await tenta(() => bx.apagarTarefa(id)), { literal: true });
      reg.nota('mudar a apagada', await tenta(() => bx.mudarTarefa(id, { titulo: `${MARCA} x` })), { literal: true });
      reg.nota('concluir a apagada', await tenta(() => bx.concluirTarefa(id)), { literal: true });
    });
    await passo('apagar tudo', async () => {
      const morto = criados.negocios['Indicações'];
      for (const funil of FUNIS) { await bx.apagarNegocio(criados.negocios[funil]); delete criados.negocios[funil]; }
      reg.nota('ler o apagado', await tenta(() => bx.negocio(morto, 'Indicações')), { literal: true });
      reg.nota('mudar o apagado', await tenta(() => bx.mudarNegocio(morto, { TITLE: `${MARCA} x` })), { literal: true });
      reg.nota('apagar o apagado', await tenta(() => bx.apagarNegocio(morto)), { literal: true });
      reg.nota('comentários do apagado', await tenta(() => bx.comentarios(morto)), { literal: true });
      reg.nota('chamar direto o apagado', await tenta(() => bx.chamar('crm.deal.get', { id: morto })), { literal: true });
      const contato = criados.contato;
      await bx.chamar('crm.contact.delete', { id: contato });
      criados.contato = 0;
      reg.nota('contato apagado', (await bx.contatos([contato])).size, { literal: true });
      // o arquivo que foi para a lixeira sai dela de vez; os outros somem com a árvore da pasta
      await bx.chamar('disk.file.delete', { id: criados.arquivos[1] });
      const pasta = criados.pasta, arquivo = criados.arquivos[0];
      await bx.chamar('disk.folder.deletetree', { id: pasta });
      criados.pasta = 0; criados.arquivos = [];
      reg.nota('pasta apagada', await bx.pasta(pasta), { literal: true });
      reg.nota('filhos da apagada', await tenta(() => bx.filhos(pasta)), { literal: true });
      reg.nota('baixar da apagada', await tenta(() => bx.baixar(arquivo)), { literal: true });
      reg.nota('dentroDe na apagada', await bx.dentroDe(arquivo, CLIENTES), { literal: true });
      reg.nota('pasta que nunca existiu', await bx.pasta(999999999), { literal: true });
    });
  } finally {
    // Garantia: o que ainda existir do que este roteiro criou é apagado aqui, tenha o roteiro terminado ou não.
    reg.passo = 'limpeza';
    avisar('limpeza');
    const pendentes = [...vivos().map((id) => ({ tipo: 'negocio', id })), { tipo: 'contato', id: criados.contato }, { tipo: 'tarefa', id: criados.tarefa },
      ...criados.arquivos.map((id) => ({ tipo: 'arquivo', id })), { tipo: 'pasta', id: criados.pasta }].filter((x) => x.id);
    for (const item of pendentes) { try { await apagar(limpeza, item); } catch (e) { reg.erros.push(`limpeza de ${item.tipo} ${item.id}: ${semEndereco((e && e.message) || e).slice(0, 120)}`); } }
  }
}

// ---------- montagem dos dois ambientes ----------
function ambienteFalso(n) {
  const f = Falso.criar(), reg = novoRegistro(), g = guarda(f.buscar, 'falso.invalid');
  // Parecido com o portal de hoje: ninguém tem cargo preenchido e as parceiras só têm o código.
  for (const [id, nome] of [[1, 'Dono do Webhook'], [RESPONSAVEL, 'Responsável de Teste'], [12, 'Outra Pessoa']]) f.usuario({ id, nome });
  f.usuario({ id: 13, nome: 'Quem Saiu', ativo: false });
  f.empresa({ nome: 'Parceira de exemplo', codigo: 'P-001' });
  f.empresa({ nome: 'Parceira nova', codigo: 'P-002' });
  return { nome: 'falso', n, reg, guarda: g, bx: Bitrix.criar(Falso.BASE, gravador(g, reg)), limpeza: Bitrix.criar(Falso.BASE, g), cru: g };
}
function ambienteReal(n) {
  const reg = novoRegistro(), g = guarda(ritmo((url, o) => fetch(url, o), INTERVALO), new URL(webhook).host);
  return { nome: 'real', n, reg, guarda: g, bx: Bitrix.criar(webhook, gravador(g, reg)), limpeza: Bitrix.criar(webhook, g), cru: g };
}
async function rodar(amb) {
  const criados = { negocios: {}, contato: 0, pasta: 0, arquivos: [], tarefa: 0, todosArquivos: [], todasPastas: [] };
  const avisar = amb.nome === 'real' ? (nome) => process.stderr.write(`  real: ${nome}…\n`) : () => {};
  try { await roteiro({ bx: amb.bx, limpeza: amb.limpeza, reg: amb.reg, n: amb.n, cru: amb.cru, criados, avisar }); } catch (e) { amb.reg.erros.push(semEndereco((e && e.message) || e).slice(0, 200)); }
  let resto;
  try { resto = [...await sobras(amb.limpeza), ...await sobrasNoDrive(amb.limpeza, criados)]; } catch (e) { resto = [{ tipo: 'conferência', id: 0, nome: `não foi possível conferir as sobras (${semEndereco((e && e.message) || e).slice(0, 120)})` }]; }
  return { chamadas: amb.reg.chamadas, notas: amb.reg.notas, observacoes: amb.reg.observacoes, erros: amb.reg.erros, sobras: resto, violacoes: amb.guarda.violacoes };
}

// ---------- comparação ----------
function comparar(falso, real) {
  const linhas = [];
  for (const parte of ['notas', 'chamadas']) {
    for (const nome of [...new Set([...Object.keys(falso[parte]), ...Object.keys(real[parte])])]) {
      const a = falso[parte][nome], b = real[parte][nome];
      if (!a || !b) { linhas.push(`${parte === 'notas' ? 'resultado' : 'pedido'} só no ${a ? 'falso' : 'real'}: ${nome}`); continue; }
      for (const caminho of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        const x = a[caminho], y = b[caminho];
        if (x && y && x.join(' | ') === y.join(' | ')) continue;
        // dado que já estava no portal varia de registro para registro: basta o falso não inventar forma que o real não mostra
        if (x && y && x.every((s) => s.startsWith('~')) && x.every((s) => y.includes(s))) continue;
        linhas.push(`${nome}  ${caminho}\n      falso: ${x ? x.join(' | ') : '(não tem)'}\n      real:  ${y ? y.join(' | ') : '(não tem)'}`);
      }
    }
  }
  return linhas;
}

async function principal() {
  if (tem('--limpar')) {
    if (!webhook) throw new Error('Defina DX_BITRIX_WEBHOOK para limpar o portal.');
    const g = guarda(ritmo((url, o) => fetch(url, o), INTERVALO), new URL(webhook).host), bx = Bitrix.criar(webhook, g);
    const resto = await limpar(bx, g, diz);
    diz(resto.length ? `SOBROU: ${resto.map((x) => `${x.tipo} ${x.id}`).join(', ')}` : 'LIMPO');
    process.exitCode = resto.length ? 1 : 0;
    return;
  }
  const guardado = arg('--contra') ? JSON.parse(fs.readFileSync(arg('--contra'), 'utf8')) : null;
  const n = guardado ? guardado.n : Number(String(Date.now()).slice(-7));
  const falso = await rodar(ambienteFalso(n));
  if (falso.erros.length) diz('Passos interrompidos no falso:\n  ' + falso.erros.join('\n  '));
  if (falso.sobras.length || falso.violacoes.length) throw new Error(`O roteiro não ficou limpo nem no falso (${falso.sobras.length} sobras, ${falso.violacoes.length} pedidos barrados): corrija antes de ir ao portal.`);
  if (tem('--so-falso')) {
    diz(`Roteiro no falso: ${Object.keys(falso.chamadas).length} pedidos, ${Object.keys(falso.notas).length} resultados, ${falso.erros.length} passos interrompidos.`);
    diz('LIMPO');
    process.exitCode = falso.erros.length ? 1 : 0;
    return;
  }
  let real = guardado;
  if (!real) {
    if (!webhook) throw new Error('Defina DX_BITRIX_WEBHOOK (ou use --so-falso / --contra).');
    if (falso.erros.length) throw new Error('O roteiro tem passo interrompido no falso: corrija antes de ir ao portal.');
    real = { n, ...(await rodar(ambienteReal(n))) };
    if (arg('--salvar')) fs.writeFileSync(arg('--salvar'), JSON.stringify(real, null, 1));
  }
  if (real.erros.length) diz('Passos interrompidos no real:\n  ' + real.erros.join('\n  '));
  if (real.violacoes.length) diz('PEDIDOS BARRADOS PELA GUARDA:\n  ' + real.violacoes.join('\n  '));
  const rigidos = Object.keys(real.observacoes || {}).filter((k) => JSON.stringify(real.observacoes[k]) !== JSON.stringify(falso.observacoes[k]));
  if (rigidos.length) diz('Fora da comparação — onde o falso é mais rígido que o real de propósito, ou onde o portal tem dados que o falso não tem:\n  ' + rigidos.map((k) => `${k}\n      falso: ${JSON.stringify(falso.observacoes[k])}\n      real:  ${JSON.stringify(real.observacoes[k])}`).join('\n  ') + '\n');
  const diferencas = comparar(falso, real);
  diz(diferencas.length ? `${diferencas.length} DIFERENÇAS DE FORMATO entre o falso e o real:\n\n  ${diferencas.join('\n\n  ')}\n` : `FORMATOS IGUAIS (${Object.keys(real.chamadas).length} pedidos e ${Object.keys(real.notas).length} resultados conferidos).`);
  diz(real.sobras.length ? `SOBROU: ${real.sobras.map((x) => `${x.tipo} ${x.id} ${x.nome || ''}`).join(', ')}  (rode de novo com --limpar)` : 'LIMPO');
  process.exitCode = diferencas.length || real.sobras.length || real.erros.length || real.violacoes.length ? 1 : 0;
}

// Só roda quando chamado à mão. Dentro do `node --test` (que marca NODE_TEST_CONTEXT) não faz nada: suíte automática não toca no portal.
if (require.main === module && !process.env.NODE_TEST_CONTEXT) principal().catch((e) => { console.error(semEndereco((e && e.stack) || e)); process.exitCode = 1; });
else module.exports = { guarda, limpar, formaDe, comparar, MARCA, MARCA_PASTA, RESPONSAVEL };
