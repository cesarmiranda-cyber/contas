'use strict';
// Módulo "pastas" (crm/modulos/pastas.js): #pastas (lista das pastas do funil Indicações) e #pasta/<id>/<seção> (Pasta do cliente).
// Quem entra em cada rota, o advogado só com o que é dele, a validação da entrada, o caminho feliz de cada ação conferido no
// Bitrix24 de mentira e no banco, cada recusa sem gravar nada, e a conta de chamadas que não cresce com o número de pastas.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { montar, USUARIOS } = require('./apoio');
const D = require('../dominio');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const HORA = 3600000;
const FUNIL = 'Indicações', DILIG = 'Diligências da parceira';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const RM = 'Revisa Mais Consultoria', CJ = 'Crédito Justo Assessoria';
const CNJ = '5001234-59.2026.8.21.0001';
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1'), PDF = PDF_BYTES.toString('base64');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('peça em Word')]).toString('base64');
const ha = (horas) => new Date(Date.parse(AGORA) - horas * HORA).toISOString();
const dx = (c) => `UF_CRM_DX_${c}`;

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['pastas'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
// Cala o console.error enquanto roda o que se espera que registre erro.
async function calado(fazer) {
  const original = console.error, linhas = [];
  console.error = (...a) => { linhas.push(a.map(String).join(' ')); };
  try { return { r: await fazer(), linhas }; } finally { console.error = original; }
}

let seq = 0;
// Uma pasta (negócio do funil Indicações, com cliente e parceira). `empresa: ''` é cadastro sem parceira; `cliente: ''` é defesa sem cliente.
function pasta(a, o = {}) {
  const { funil = FUNIL, etapa = 'Protocolada · processo ativo', empresa = RM, cliente = 'Marcos Vieira Teles', contato, advogado = BEATRIZ, tese = 'Revisão de veículos', ...campos } = o;
  const n = ++seq, trab = funil === 'Trabalhista';
  const quem = contato || (cliente ? a.f.contato({ nome: cliente, cpf: String(10000000000 + n) }) : 0);
  return a.f.novo(funil, etapa, {
    TITLE: `${cliente || 'Defesa'} — ${trab ? 'ação trabalhista' : tese}`, NUMERO: `${trab ? 'TRB' : 'SOL'}-2026-${String(n).padStart(4, '0')}`, TESE: trab ? 'Trabalhista' : tese,
    DATE_CREATE: ha(300 - n), ...(trab ? {} : { ENVEM: ha(299 - n) }),
    ...(quem ? { CONTACT_ID: quem } : {}), ...(empresa && !trab ? { COMPANY_ID: a.empresas[empresa] } : {}),
    ...(advogado ? { ADVOGADO: String(advogado), ASSIGNED_BY_ID: advogado } : {}), ...campos,
  });
}
// A pasta do caso no Drive, com arquivos por categoria: { 'Protocolos': ['a.pdf'] } → { raiz, ids: { 'a.pdf': id } }.
function drive(a, categorias = {}) {
  const raiz = a.f.pasta(a.f.pasta(IDS.drive.Clientes, `cliente ${++seq}`), `caso ${seq}`), ids = {};
  for (const [categoria, nomes] of Object.entries(categorias)) {
    const p = a.f.pasta(raiz, categoria);
    for (const nome of nomes) ids[nome] = a.f.arquivo(p, nome, PDF_BYTES, { em: ha(50) });
  }
  return { raiz, ids };
}
const prazoDe = (a, casoId, advogado = BEATRIZ, extra = {}) => a.db.ins('prazos', {
  caso_id: casoId, funil: FUNIL, cliente: 'Marcos Vieira Teles', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0, advogado_id: String(advogado),
  advogado_nome: USUARIOS.find((u) => u.id === String(advogado)).nome, inicio: HOJE, data_interna: '2026-12-18', data_fatal: '2026-12-22', status: 'aberto', criado_em: AGORA, ...extra,
});
function conversa(a, casoId, o = {}) {
  const { estado = 'aguarda_humano', assumidaPor, mensagens = [['cliente', 'Quero falar com a advogada', 2]] } = o;
  const quem = assumidaPor ? USUARIOS.find((u) => u.id === String(assumidaPor)) : null;
  const id = a.db.ins('ia_conversas', {
    caso_id: casoId, ia: 'caroline', cliente: 'Marcos V. Teles', telefone: '5551999990000', estado, aguarda_desde: estado === 'aguarda_humano' ? ha(2) : null,
    assumida_por_id: quem ? quem.id : null, assumida_por_nome: quem ? quem.nome : null, assumida_em: quem ? ha(1) : null, atualizado_em: ha(1),
  });
  for (const [de, texto, horas] of mensagens) a.db.ins('ia_mensagens', { conversa_id: id, de, texto, quando: ha(horas) });
  return id;
}
// Chamado que a parceira abriu no Portal sobre um caso, com a primeira mensagem dela.
function chamado(a, casoId, o = {}) {
  const { etapa = 'Aberto', numero = `CH-${String(++seq).padStart(4, '0')}`, assunto = 'Andamento do processo', empresa = RM } = o;
  const id = a.f.novo('Chamados', etapa, { TITLE: assunto, COMPANY_ID: a.empresas[empresa], DATE_CREATE: ha(5), NUMERO: numero, DESTINO: 'Dúvida técnica', ABERTOPOR: 'Ana da Revisa', ...(casoId ? { CASO: casoId } : {}) });
  a.f.comentario(id, `${D.MARCA_PARCEIRA} Ana da Revisa\nO cliente pergunta quando sai a decisão.`, { quando: ha(5) });
  return id;
}
function diligencia(a, casoId, o = {}) {
  const { etapa = 'Novo · dar ciência', titulo = 'Comprovante de renda', itens = ['Comprovante de renda'] } = o;
  return a.f.novo(DILIG, etapa, { TITLE: titulo, COMPANY_ID: a.empresas[RM], DATE_CREATE: ha(30), CASO: casoId, PEDIDO: 'Envie o comprovante de renda atualizado do cliente.', ITENS: itens, VENCE: '2026-12-21', DECISAO: 'Pendente', RECUSAS: 0 });
}

// O que uma recusa (ou uma leitura) não pode mexer: o Bitrix24 de mentira e as tabelas que o módulo alcança.
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete|uploadfile|addsubfolder)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), negocios: [...a.f.negocios.values()], comentarios: a.f.comentarios.size, arquivos: a.f.arquivos.size, pastas: a.f.pastas.size,
  banco: ['eventos', 'auditoria', 'prazos', 'ia_mensagens'].map((n) => a.db.get(`SELECT COUNT(*) AS n FROM ${n}${n === 'auditoria' ? " WHERE acao <> 'arquivo.baixado'" : ''}`).n),
  conversas: a.db.all('SELECT id, estado, assumida_por_id FROM ia_conversas ORDER BY id'),
});
const bruto = (a, id) => a.f.negocios.get(id);
const naEtapa = (a, id, nome, funil = FUNIL) => assert.equal(bruto(a, id).STAGE_ID, a.f.etapa(funil, nome), `o negócio ${id} deveria estar em "${nome}"`);
const comentariosDe = (a, id) => [...a.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id)).map((c) => c.COMMENT);
const eventosDe = (a, id) => a.db.all('SELECT tipo, titulo, texto, quem_id, quem_nome FROM eventos WHERE caso_id = ? ORDER BY id', id);
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao);
const abrir = (a, id, usuario, secao, extra = '') => a.get(`/api/pastas/abrir?id=${id}${secao ? `&secao=${secao}` : ''}${extra}`, { usuario });
async function aberta(a, id, usuario, secao, extra) {
  const r = await abrir(a, id, usuario, secao, extra);
  assert.equal(r.status, 200, `abrir ${id}/${secao || ''} como ${usuario}: ${JSON.stringify(r.corpo).slice(0, 300)}`);
  return r.corpo;
}
const transita = (a, usuario, id, acao, dados) => a.post('/api/pastas/transicao', { id, acao, dados }, { usuario });
// A ação foi aceita: resposta com a etapa nova e o negócio nela.
async function transitou(a, usuario, id, acao, dados, etapa) {
  const r = await transita(a, usuario, id, acao, dados);
  assert.equal(r.status, 200, `${acao} como ${usuario}: ${JSON.stringify(r.corpo)}`);
  assert.equal(r.corpo.ok, true);
  assert.equal(r.corpo.etapa, etapa);
  naEtapa(a, id, etapa);
  assert.equal(auditoriaDe(a, `casos.${acao}`).filter((l) => l.alvo === `caso:${id}`).pop().quem_id, String(usuario), `${acao}: faltou a auditoria`);
  return r.corpo;
}
// A chamada tem de ser recusada com o status esperado e não deixar rastro nenhum.
async function recusa(a, status, fazer, rotulo) {
  const antes = foto(a), r = await fazer();
  assert.equal(r.status, status, `${rotulo || ''}: ${JSON.stringify(r.corpo).slice(0, 300)}`);
  assert.equal(foto(a), antes, `${rotulo || 'a chamada'} foi recusada, mas gravou alguma coisa`);
  return r.corpo;
}

const GETS = (id = 1) => ['/api/pastas/lista', `/api/pastas/abrir?id=${id}`, `/api/pastas/arquivo?id=${id}&arquivo=1`, `/api/pastas/diligencia-arquivo?id=${id}&diligencia=1&n=1`];
const POSTS = (id = 1, o = {}) => [
  ['/api/pastas/transicao', { id, acao: 'movimentar', dados: { fase: 'Citação', detalhe: 'Carta de citação expedida.' } }],
  ['/api/pastas/contato', { id, telefone: '(51) 98765-4321' }],
  ['/api/pastas/prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', dataFatal: '2026-12-22' }],
  ['/api/pastas/diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda atualizado.', itens: ['Comprovante de renda'], vence: '2026-12-21' }],
  ['/api/pastas/enviar', { id, categoria: 'Peças do escritório', nome: 'peca.pdf', base64: PDF }],
  ['/api/pastas/anotar', { id, texto: 'Cliente prefere contato à tarde.' }],
  ['/api/pastas/ia-assumir', { id, conversa: o.conversa || 1 }], ['/api/pastas/ia-devolver', { id, conversa: o.conversa || 1 }], ['/api/pastas/ia-responder', { id, conversa: o.conversa || 1, texto: 'Bom dia!' }],
  ['/api/pastas/chamado-responder', { id, chamado: o.chamado || 1, texto: 'Resposta ao chamado.' }], ['/api/pastas/chamado-resolver', { id, chamado: o.chamado || 1 }],
  ['/api/pastas/mensagem-parceira', { id, texto: 'O cliente assinou a procuração ontem.' }],
];

// ---------- quem entra ----------

test('as rotas do módulo declaram quem entra: leitura por "indicacoes", ações pelos perfis que o domínio atende', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/pastas/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regras).sort(), [...GETS().map((c) => `GET ${c.split('?')[0]}`), ...POSTS().map(([c]) => `POST ${c}`)].sort());
  for (const caminho of GETS()) { const g = regras[`GET ${caminho.split('?')[0]}`]; assert.equal(g.modulo, 'indicacoes', caminho); assert.ok(!g.acao || g.acao === 'ver', caminho); }
  for (const caminho of ['enviar', 'anotar', 'diligencia-nova']) { const g = regras[`POST /api/pastas/${caminho}`]; assert.equal(g.modulo, 'indicacoes', caminho); assert.equal(g.acao, 'editar', caminho); }
  assert.equal(regras['POST /api/pastas/prazo-novo'].modulo, 'prazos');
  assert.equal(regras['POST /api/pastas/prazo-novo'].acao, 'editar');
  // As ações da pasta: os perfis que a tabela de transições deixa agir em alguma etapa do funil.
  const daTabela = [...new Set(Object.values(D.TRANSICOES[FUNIL]).filter((x) => !x.interna).flatMap((x) => x.quem).map((q) => (q === 'advogado_do_caso' ? 'advogado' : q)))].sort();
  assert.deepEqual([...regras['POST /api/pastas/transicao'].perfis].sort(), daTabela);
  assert.deepEqual(daTabela, ['advogado', 'coord_adm', 'coord_tecnico', 'diretor']);
  for (const caminho of ['ia-assumir', 'ia-devolver', 'ia-responder', 'chamado-responder', 'chamado-resolver', 'mensagem-parceira']) {
    assert.deepEqual([...regras[`POST /api/pastas/${caminho}`].perfis].sort(), ['advogado', 'coord_adm', 'coord_tecnico', 'diretor'], caminho);
  }
});

test('quem não tem perfil no CRM, o financeiro e o comercial não entram em nenhuma rota', async (t) => {
  const a = await cena(t);
  const id = pasta(a), c = conversa(a, id), ch = chamado(a, id);
  for (const usuario of [SEM_PERFIL, FINANCEIRO, COMERCIAL]) {
    for (const caminho of GETS(id)) await recusa(a, 403, () => a.get(caminho, { usuario }), `${usuario} GET ${caminho}`);
    for (const [caminho, corpo] of POSTS(id, { conversa: c, chamado: ch })) await recusa(a, 403, () => a.post(caminho, corpo, { usuario }), `${usuario} POST ${caminho}`);
  }
});

test('POST sem o cabeçalho X-DX é recusado e não grava nada', async (t) => {
  const a = await cena(t);
  const id = pasta(a), c = conversa(a, id), ch = chamado(a, id);
  for (const [caminho, corpo] of POSTS(id, { conversa: c, chamado: ch })) await recusa(a, 403, () => a.post(caminho, corpo, { usuario: DIRETOR, semXDX: true }), caminho);
});

test('coordenação administrativa só lê a pasta: não anota, não anexa, não cria prazo nem diligência, não precifica — mas registra anuência e responde chamado', async (t) => {
  const a = await cena(t);
  const id = pasta(a), ch = chamado(a, id), aguardando = pasta(a, { etapa: 'Aguardando anuência do cliente', advogado: 0, ANURESP: 'Sem resposta' });
  const precificar = pasta(a, { etapa: 'Aguardando precificação', advogado: 0, tese: 'Agronegócio' });
  const p = await aberta(a, id, COORD_ADM, 'resumo');
  assert.deepEqual(p.pode, { editar: false, prazo: false, diligencia: false, mensagem: true, contato: true });
  assert.deepEqual(p.acoes, []);
  assert.deepEqual((await aberta(a, id, COORD_ADM, 'documentos')).envio, []);
  for (const [caminho, corpo] of POSTS(id).filter(([c]) => /prazo-novo|diligencia-nova|enviar|anotar/.test(c))) await recusa(a, 403, () => a.post(caminho, corpo, { usuario: COORD_ADM }), caminho);
  await recusa(a, 403, () => transita(a, COORD_ADM, precificar, 'precificar', { valor: 1500 }), 'precificar');
  await recusa(a, 403, () => transita(a, COORD_ADM, id, 'movimentar', { fase: 'Citação' }), 'movimentar');

  assert.deepEqual((await aberta(a, aguardando, COORD_ADM, 'resumo')).acoes, ['anuencia-sim', 'anuencia-nao']);
  await transitou(a, COORD_ADM, aguardando, 'anuencia-sim', { como: 'A cliente confirmou por telefone à coordenação.' }, 'Aguardando distribuição');
  assert.equal((await a.post('/api/pastas/chamado-responder', { id, chamado: ch, texto: 'A decisão deve sair nesta semana.' }, { usuario: COORD_ADM })).status, 200);
});

// ---------- o advogado só com o que é dele ----------

test('lista: o advogado só recebe as pastas dele, o filtro por advogado não vale para ele e a lista de advogados não vai', async (t) => {
  const a = await cena(t);
  const minha = pasta(a, { cliente: 'Carla M. Ribeiro' }), outra = pasta(a, { cliente: 'Otávio B. Ramos', advogado: RENATA }), semDono = pasta(a, { cliente: 'Sem Advogado', advogado: 0, etapa: 'Aguardando distribuição' });
  const r = (await a.get(`/api/pastas/lista?advogado=${RENATA}`, { usuario: BEATRIZ })).corpo;
  assert.deepEqual(r.itens.map((i) => i.id), [minha]);
  assert.equal(r.opcoes.advogados, null);
  assert.equal(r.filtros.advogado, '');
  const todos = (await a.get('/api/pastas/lista', { usuario: COORD_TEC })).corpo;
  assert.deepEqual(todos.itens.map((i) => i.id), [semDono, outra, minha]);
  assert.deepEqual(todos.opcoes.advogados.map((x) => x.id), ['908', '910', '905', '909', '907']);       // ativos com perfil advogado, por nome
  assert.deepEqual((await a.get(`/api/pastas/lista?advogado=${RENATA}`, { usuario: COORD_TEC })).corpo.itens.map((i) => i.id), [outra]);
});

test('o advogado não abre, não baixa e não mexe na pasta de outro advogado: para ele ela não existe', async (t) => {
  const a = await cena(t);
  const d = drive(a, { Protocolos: ['protocolo.pdf'] });
  const alheia = pasta(a, { advogado: RENATA, PASTA: d.raiz }), c = conversa(a, alheia), ch = chamado(a, alheia), dil = diligencia(a, alheia);
  prazoDe(a, alheia, RENATA);
  for (const secao of ['', 'resumo', 'prazos', 'documentos', 'historico', 'ia', 'jurisprudencias', 'processo', 'chamados', 'anotacoes', 'conferir']) {
    await recusa(a, 404, () => abrir(a, alheia, BEATRIZ, secao), `abrir ${secao}`);
  }
  await recusa(a, 404, () => a.get(`/api/pastas/arquivo?id=${alheia}&arquivo=${d.ids['protocolo.pdf']}`, { usuario: BEATRIZ }), 'arquivo');
  await recusa(a, 404, () => a.get(`/api/pastas/diligencia-arquivo?id=${alheia}&diligencia=${dil}&n=1`, { usuario: BEATRIZ }), 'arquivo da diligência');
  for (const [caminho, corpo] of POSTS(alheia, { conversa: c, chamado: ch })) await recusa(a, 404, () => a.post(caminho, corpo, { usuario: BEATRIZ }), caminho);
  // a dona da pasta entra
  assert.equal((await abrir(a, alheia, RENATA)).status, 200);
  assert.equal((await a.get(`/api/pastas/arquivo?id=${alheia}&arquivo=${d.ids['protocolo.pdf']}`, { usuario: RENATA })).status, 200);
});

// ---------- validação da entrada ----------

test('lista: filtro fora da lista, identificador torto e busca curta ou longa demais são recusados', async (t) => {
  const a = await cena(t);
  pasta(a);
  const ruins = ['etapa=Inventada', 'tese=Trabalhista', 'tese=Outra%20coisa', 'advogado=abc', 'advogado=-1', 'parceira=1.5', 'parceira=0', 'busca=a', `busca=${'x'.repeat(81)}`];
  for (const q of ruins) await recusa(a, 400, () => a.get(`/api/pastas/lista?${q}`, { usuario: DIRETOR }), q);
  assert.equal((await a.get('/api/pastas/lista?busca=&etapa=&tese=&advogado=&parceira=', { usuario: DIRETOR })).status, 200);
});

test('abrir e baixar: id, seção, chamado e arquivo tortos são recusados; pasta que não existe é 404', async (t) => {
  const a = await cena(t);
  const id = pasta(a);
  for (const q of ['id=0', 'id=-3', 'id=1.5', 'id=abc', 'id=', 'secao=resumo', `id=${id}&secao=inventada`, `id=${id}&secao=chamados&chamado=x`, `id=${id}%20OR%201=1`]) {
    await recusa(a, 400, () => a.get(`/api/pastas/abrir?${q}`, { usuario: DIRETOR }), q);
  }
  await recusa(a, 404, () => a.get('/api/pastas/abrir?id=987654', { usuario: DIRETOR }), 'inexistente');
  for (const q of [`id=${id}`, `id=${id}&arquivo=0`, `id=${id}&arquivo=abc`, 'arquivo=5']) await recusa(a, 400, () => a.get(`/api/pastas/arquivo?${q}`, { usuario: DIRETOR }), q);
  for (const q of [`id=${id}&diligencia=1`, `id=${id}&diligencia=x&n=1`, `id=${id}&diligencia=1&n=0`]) await recusa(a, 400, () => a.get(`/api/pastas/diligencia-arquivo?${q}`, { usuario: DIRETOR }), q);
});

test('ações: corpo torto é recusado antes de qualquer gravação', async (t) => {
  const a = await cena(t);
  const id = pasta(a), c = conversa(a, id, { estado: 'humano', assumidaPor: DIRETOR }), ch = chamado(a, id);
  const ruins = [
    ['transicao', { id: 'x', acao: 'movimentar', dados: {} }], ['transicao', { id, acao: 'apagar', dados: {} }], ['transicao', { id, acao: 'constructor', dados: {} }],
    ['transicao', { id, acao: 'movimentar', dados: 'Citação' }], ['transicao', { id, acao: 'movimentar', dados: [] }], ['transicao', { id, acao: 'movimentar', dados: { fase: { $ne: '' } } }],
    ['transicao', { id, acao: 'movimentar', dados: { fase: 'Citação', detalhe: 'x'.repeat(5001) } }], ['transicao', { id, acao: 'movimentar', dados: { fase: 'Fase inventada' } }],
    ['prazo-novo', { id, tipo: 'Inventado', dataInterna: '2026-12-18' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-02-30' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '18/12/2026' }],
    ['prazo-novo', { id, tipo: 'Réplica' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', dataFatal: 'amanhã' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', prioridade: 'P9' }],
    ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', advogadoId: 'x' }],
    ['anotar', { id, texto: 'ab' }], ['anotar', { id, texto: 'x'.repeat(4001) }], ['anotar', { id, texto: { a: 1 } }], ['anotar', { id: 0, texto: 'Anotação válida.' }],
    ['enviar', { id, categoria: 'Indicação e termos aceitos', nome: 'termo.pdf', base64: PDF }], ['enviar', { id, categoria: 'Documentos do cliente', nome: 'rg.pdf', base64: PDF }],
    ['enviar', { id, categoria: 'Protocolos', nome: 'protocolo.pdf' }], ['enviar', { id, categoria: 'Protocolos', nome: 'protocolo.pdf', base64: Buffer.from('não é PDF').toString('base64') }],
    ['enviar', { id, categoria: 'Protocolos', nome: 'peca.docx', base64: DOCX }],
    ['diligencia-nova', { id, titulo: 'abc', pedido: 'Envie o comprovante de renda.', vence: '2026-12-21' }], ['diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'curto', vence: '2026-12-21' }],
    ['diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda.', vence: '2026-13-01' }],
    ['diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda.', vence: '2026-12-21', itens: 'Comprovante' }],
    ['diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda.', vence: '2026-12-21', itens: [{ nome: 'x' }] }],
    ['diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda.', vence: '2026-12-01' }],
    ['ia-responder', { id, conversa: c, texto: '' }], ['ia-responder', { id, conversa: c, texto: 'x'.repeat(4001) }], ['ia-assumir', { id, conversa: 'x' }],
    ['chamado-responder', { id, chamado: ch, texto: 'a' }], ['chamado-responder', { id, chamado: 0, texto: 'Resposta.' }], ['chamado-resolver', { id }],
  ];
  for (const [rota, corpo] of ruins) await recusa(a, 400, () => a.post(`/api/pastas/${rota}`, corpo, { usuario: DIRETOR }), `${rota} ${JSON.stringify(corpo).slice(0, 120)}`);
});

// ---------- a lista ----------

test('lista: uma linha por pasta, as em andamento primeiro e da mais nova para a mais antiga, com o CPF mascarado, e sem as pastas trabalhistas', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Ana Carolina Prado', cpf: '552.640.118-93' });
  const ana = pasta(a, { contato, cliente: 'Ana Carolina Prado', PROCESSO: CNJ, URGENTE: true, CHECKLIST: JSON.stringify({ procuracao: { situacao: 'enviado', arquivos: [{ id: 5, nome: 'p.pdf', tamanho: 10, em: AGORA }], justificativa: '' } }) });
  const nova = pasta(a, { cliente: 'João P. Lima', empresa: CJ, etapa: 'Aguardando distribuição', advogado: 0, tese: 'Revisão de empréstimos', LIMPROT: '2026-12-21' });
  pasta(a, { funil: 'Trabalhista', etapa: 'Novo lead', cliente: 'Pedro Trabalhista' });
  // mais novas que as outras, mas uma terminou (vai para o fim) e a outra está pendente de esclarecimento (fica entre as em andamento)
  const encerrada = pasta(a, { cliente: 'Edson R. Farias', etapa: 'Encerrada com êxito' });
  const recusada = pasta(a, { cliente: 'Maria A. Souza', etapa: 'Cliente respondeu NÃO', advogado: 0 });
  const r = await a.get('/api/pastas/lista', { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.itens.map((i) => i.id), [recusada, nova, ana, encerrada]);
  const linha = r.corpo.itens.find((i) => i.id === ana);
  assert.deepEqual(Object.keys(linha).sort(), ['advogado', 'cliente', 'cpf', 'docs', 'entrada', 'etapa', 'etapaTipo', 'id', 'limiteProtocolo', 'numero', 'parceira', 'processo', 'tese', 'titulo', 'urgente']);
  assert.equal(linha.cliente, 'Ana Carolina Prado');
  assert.equal(linha.cpf, '***.640.118-**');
  assert.equal(linha.parceira, RM);
  assert.equal(linha.advogado, 'Dra. Beatriz Lopes');
  assert.equal(linha.processo, CNJ);
  assert.equal(linha.urgente, true);
  assert.equal(linha.etapa, 'Protocolada · processo ativo');
  assert.equal(linha.docs.resolvidos, 1);
  assert.equal(r.corpo.itens.find((i) => i.id === nova).limiteProtocolo, '2026-12-21');
  assert.ok(!JSON.stringify(r.corpo).includes('55264011893'), 'o CPF inteiro não pode ir para a lista');
  assert.equal(r.corpo.cortado, false);
  assert.deepEqual(r.corpo.opcoes.parceiras.map((p) => p.nome).sort(), [CJ, RM].sort());
  assert.ok(r.corpo.opcoes.etapas.includes('Com o advogado · conferência') && !r.corpo.opcoes.teses.includes('Trabalhista'));
});

test('lista: etapa, tese, advogado e parceira são filtrados no Bitrix24, e os filtros se somam', async (t) => {
  const a = await cena(t);
  const conf = pasta(a, { cliente: 'Carla M. Ribeiro', etapa: 'Com o advogado · conferência' });
  const emp = pasta(a, { cliente: 'João P. Lima', tese: 'Revisão de empréstimos', empresa: CJ, advogado: RENATA });
  const outra = pasta(a, { cliente: 'Otávio B. Ramos', etapa: 'Com o advogado · conferência', advogado: RENATA, empresa: CJ });
  const ids = async (q) => { const r = await a.get(`/api/pastas/lista?${q}`, { usuario: DIRETOR }); assert.equal(r.status, 200, q); return r.corpo.itens.map((i) => i.id); };
  assert.deepEqual(await ids(`etapa=${encodeURIComponent('Com o advogado · conferência')}`), [outra, conf]);
  assert.deepEqual(await ids(`tese=${encodeURIComponent('Revisão de empréstimos')}`), [emp]);
  assert.deepEqual(await ids(`advogado=${RENATA}`), [outra, emp]);
  assert.deepEqual(await ids(`parceira=${a.empresas[CJ]}`), [outra, emp]);
  a.f.chamadas.length = 0;
  assert.deepEqual(await ids(`etapa=${encodeURIComponent('Com o advogado · conferência')}&advogado=${RENATA}&parceira=${a.empresas[CJ]}&tese=${encodeURIComponent('Revisão de veículos')}`), [outra]);
  const filtro = a.f.comandos().find((c) => c.metodo === 'crm.deal.list').params.filter;
  assert.equal(filtro.STAGE_ID, a.f.etapa(FUNIL, 'Com o advogado · conferência'));
  assert.equal(String(filtro[dx('ADVOGADO')]), String(RENATA));
  assert.equal(Number(filtro.COMPANY_ID), a.empresas[CJ]);
  assert.equal(String(filtro[dx('TESE')]), String(a.f.lista('TESE', 'Revisão de veículos')));
});

test('lista: a busca acha pelo nome, pelo número do caso, pelo número do processo e pelo CPF completo', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Ana Carolina Prado', cpf: '552.640.118-93' });
  const ana = pasta(a, { contato, cliente: 'Ana Carolina Prado', PROCESSO: CNJ, NUMERO: 'SOL-2026-0674' });
  const ana2 = pasta(a, { contato, cliente: 'Ana Carolina Prado', tese: 'Revisão de empréstimos', NUMERO: 'SOL-2026-0831', advogado: RENATA });
  const maria = pasta(a, { cliente: 'Maria A. Souza', NUMERO: 'SOL-2026-0772' });
  const ids = async (busca, usuario = DIRETOR, extra = '') => { const r = await a.get(`/api/pastas/lista?busca=${encodeURIComponent(busca)}${extra}`, { usuario }); assert.equal(r.status, 200, busca); return r.corpo.itens.map((i) => i.id); };
  assert.deepEqual(await ids('ana carolina'), [ana2, ana]);
  assert.deepEqual(await ids('MARIA'), [maria]);
  assert.deepEqual(await ids('0772'), [maria]);
  assert.deepEqual(await ids('SOL-2026-0674'), [ana]);
  assert.deepEqual(await ids('5001234-59'), [ana]);
  assert.deepEqual(await ids(CNJ.replace(/\D/g, '')), [ana], 'os 20 dígitos do processo, sem a máscara');
  assert.deepEqual(await ids('552.640.118-93'), [ana2, ana], 'CPF completo: todas as pastas do cliente');
  assert.deepEqual(await ids('55264011893', BEATRIZ), [ana], 'o advogado só recebe as dele, também pelo CPF');
  assert.deepEqual(await ids('55264011893', DIRETOR, `&tese=${encodeURIComponent('Revisão de empréstimos')}`), [ana2], 'a busca soma com os filtros');
  assert.deepEqual(await ids('111.222.333-44'), [], 'CPF que não é de ninguém');
  assert.deepEqual(await ids('ninguém com este nome'), []);
});

// ---------- a pasta aberta ----------

test('abrir: o caso, as ações desta pessoa, os prazos, a contagem dos documentos e o histórico vêm numa chamada — sem o CPF inteiro', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Ana Carolina Prado', cpf: '552.640.118-93', telefone: '(51) 99811-4420' });
  const d = drive(a, { 'Pedido da parceira': ['01 - Procuração.pdf', '02 - Documento.pdf'], Protocolos: ['protocolo.pdf'] });
  const id = pasta(a, { contato, cliente: 'Ana Carolina Prado', PASTA: d.raiz, PROCESSO: CNJ, TRIBUNAL: 'TJRS · 3ª Vara Cível', FASE: 'Contestação e réplica', ANURESP: 'SIM', ANUEM: ha(90), LIMPROT: '2026-12-10', PROTEM: ha(40), VLCAUSA: 48600 });
  const cumprido = prazoDe(a, id, BEATRIZ, { tipo: 'Petição inicial', status: 'cumprido', data_interna: '2026-12-08', cumprido_em: ha(40), auto: 1 }), emCurso = prazoDe(a, id);
  prazoDe(a, pasta(a), BEATRIZ);                                   // prazo de outra pasta não entra
  a.db.ins('eventos', { caso_id: id, quando: ha(30), quem_id: String(COORD_TEC), quem_nome: 'Carlos Mendes', tipo: 'coordenador', titulo: 'Orientação técnica', texto: 'Juntar o contrato original.' });

  const p = await aberta(a, id, BEATRIZ);
  assert.equal(p.secao, 'historico');
  assert.equal(p.caso.cliente, 'Ana Carolina Prado');
  assert.equal(p.caso.cpf, '***.640.118-**');
  assert.ok(!JSON.stringify(p).includes('55264011893'), 'o CPF inteiro não vai ao navegador');
  assert.ok(!Object.hasOwn(p.caso, 'pastaId') && !Object.hasOwn(p.caso, 'contatoId'));
  assert.equal(p.caso.parceira, RM);
  assert.equal(p.caso.advogado, 'Dra. Beatriz Lopes');
  assert.equal(p.caso.anuencia.resposta, 'SIM');
  assert.equal(p.caso.fase, 'Contestação e réplica');
  assert.equal(p.caso.valorCausa, 48600);
  assert.equal(p.caso.comOrcamento, false);
  assert.deepEqual(p.acoes, ['movimentar', 'encerrar', 'corrigir-processo']);
  assert.deepEqual(p.pode, { editar: true, prazo: true, diligencia: true, mensagem: true, contato: true });
  assert.deepEqual(p.apoio.fases, ['Distribuído', 'Citação', 'Contestação e réplica', 'Instrução e provas', 'Julgado procedente', 'Julgado improcedente', 'Em recurso', 'Acordo homologado', 'Arquivado']);
  assert.ok(!Object.hasOwn(p.apoio, 'advogados'), 'a carga dos advogados só vai para quem distribui');
  assert.deepEqual(p.prazos.map((x) => x.id), [emCurso, cumprido], 'em curso primeiro');
  assert.deepEqual(p.prazoEmCurso, { id: emCurso, tipo: 'Réplica' });
  assert.deepEqual(p.documentos, { total: 3, categorias: [{ categoria: 'Pedido da parceira', total: 2 }, { categoria: 'Protocolos', total: 1 }] });
  assert.ok(!Object.hasOwn(p, 'arquivos'), 'os arquivos em si só vão na seção Documentos');
  assert.equal(p.ia, null);
  const orientacao = p.historico.find((e) => e.titulo === 'Orientação técnica');
  assert.deepEqual([orientacao.tipo, orientacao.texto, orientacao.quem], ['coordenador', 'Juntar o contrato original.', 'Carlos Mendes']);
  assert.ok(p.historico.every((e, i) => i === 0 || p.historico[i - 1].quando <= e.quando), 'histórico do mais antigo para o mais novo');

  // base=0: a tela já tem as contagens; a pasta não lê o Drive de novo
  a.f.chamadas.length = 0;
  const leve = await aberta(a, id, BEATRIZ, 'ia', '&base=0');
  assert.ok(!Object.hasOwn(leve, 'documentos') && !Object.hasOwn(leve, 'jurisprudencias'));
  assert.equal(a.f.chamadas.filter((c) => c.metodo.startsWith('disk.')).length, 0);
});

test('abrir: id de pasta trabalhista manda para a tela dela — só para quem pode vê-la lá', async (t) => {
  const a = await cena(t);
  const dela = pasta(a, { funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: BEATRIZ }), deOutra = pasta(a, { funil: 'Trabalhista', etapa: 'Pasta com a advogada', advogado: RENATA });
  assert.deepEqual((await aberta(a, dela, COORD_TEC)), { trabalhista: true, id: dela });
  assert.deepEqual((await aberta(a, dela, BEATRIZ)), { trabalhista: true, id: dela });
  await recusa(a, 404, () => abrir(a, deOutra, BEATRIZ), 'trabalhista de outra advogada');
  // nenhuma ação da pasta alcança um caso de outro funil
  for (const [caminho, corpo] of POSTS(dela)) await recusa(a, 404, () => a.post(caminho, corpo, { usuario: DIRETOR }), caminho);
  await recusa(a, 404, () => a.get(`/api/pastas/arquivo?id=${dela}&arquivo=1`, { usuario: DIRETOR }), 'arquivo');
});

test('resumo: "pasta única" traz os outros casos do mesmo cliente, e o advogado só vê entre eles os que são dele', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Maria A. Souza', cpf: '11122233396' });
  const esta = pasta(a, { contato, cliente: 'Maria A. Souza' }), outraDela = pasta(a, { contato, cliente: 'Maria A. Souza', tese: 'Revisão de empréstimos', etapa: 'Encerrada com êxito' });
  const deRenata = pasta(a, { contato, cliente: 'Maria A. Souza', advogado: RENATA, tese: 'Exibição de documentos' }), trab = pasta(a, { funil: 'Trabalhista', etapa: 'Novo lead', contato, cliente: 'Maria A. Souza', advogado: 0 });
  pasta(a, { cliente: 'Outra Pessoa' });
  const dir = await aberta(a, esta, DIRETOR, 'resumo');
  assert.deepEqual(dir.outros.map((o) => [o.id, o.funil]), [[trab, 'Trabalhista'], [deRenata, FUNIL], [outraDela, FUNIL]]);
  assert.deepEqual(dir.outros[2], { id: outraDela, funil: FUNIL, numero: bruto(a, outraDela)[dx('NUMERO')], tese: 'Revisão de empréstimos', etapa: 'Encerrada com êxito', etapaTipo: 'G', advogado: 'Dra. Beatriz Lopes' });
  assert.deepEqual((await aberta(a, esta, BEATRIZ, 'resumo')).outros.map((o) => o.id), [outraDela]);
  // coordenação administrativa não tem o módulo dos leads trabalhistas... tem (ver): recebe os dois funis
  assert.deepEqual((await aberta(a, esta, COORD_ADM, 'resumo')).outros.map((o) => o.id), [trab, deRenata, outraDela]);
  // defesa sem cliente: não há "outros casos"
  const defesa = pasta(a, { cliente: '', tese: 'Defesa da empresa', etapa: 'Em defesa · processo ativo' });
  assert.deepEqual((await aberta(a, defesa, DIRETOR, 'resumo')).outros, []);
});

test('documentos e conferência: checklist item a item com os arquivos, as categorias do Drive e onde este perfil pode anexar', async (t) => {
  const a = await cena(t);
  const d = drive(a, { 'Pedido da parceira': ['01 - Procuração.pdf'], 'Juízo e decisões': ['decisao.pdf', 'despacho.pdf'] });
  const guardado = { procuracao: { situacao: 'enviado', arquivos: [{ id: d.ids['01 - Procuração.pdf'], nome: '01 - Procuração.pdf', tamanho: PDF_BYTES.length, em: ha(50) }], justificativa: '' },
    veiculo: { situacao: 'nao_aplica', arquivos: [], justificativa: 'Contrato sem garantia veicular.' } };
  const id = pasta(a, { etapa: 'Com o advogado · conferência', PASTA: d.raiz, CHECKLIST: JSON.stringify(guardado) });
  for (const secao of ['documentos', 'conferir']) {
    const p = await aberta(a, id, BEATRIZ, secao);
    assert.deepEqual(p.checklist.map((i) => i.n), p.checklist.map((_, n) => n + 1));
    assert.equal(p.checklist.length, R.checklist('revisional').length);
    const [procuracao] = p.checklist;
    assert.deepEqual(Object.keys(procuracao).sort(), ['arquivos', 'justificativa', 'n', 'nome', 'situacao']);
    assert.equal(procuracao.situacao, 'enviado');
    assert.equal(procuracao.arquivos[0].id, d.ids['01 - Procuração.pdf']);
    assert.ok(p.checklist.some((i) => i.situacao === 'nao_aplica' && i.justificativa === 'Contrato sem garantia veicular.'));
    assert.ok(p.checklist.some((i) => i.situacao === 'pendente'));
    assert.deepEqual(p.arquivos.map((c) => [c.categoria, c.arquivos.map((x) => x.nome)]), [['Pedido da parceira', ['01 - Procuração.pdf']], ['Juízo e decisões', ['decisao.pdf', 'despacho.pdf']]]);
    assert.deepEqual(p.documentos, { total: 3, categorias: [{ categoria: 'Pedido da parceira', total: 1 }, { categoria: 'Juízo e decisões', total: 2 }] });
    assert.deepEqual(p.envio, ['Pedido da parceira', 'Retornos da parceira', 'Juízo e decisões', 'Protocolos', 'Peças do escritório']);
  }
  // pasta ainda sem pasta no Drive: nada a listar, sem erro
  const semDrive = await aberta(a, pasta(a, { etapa: 'Com o advogado · conferência' }), BEATRIZ, 'conferir');
  assert.deepEqual(semDrive.arquivos, []);
  assert.deepEqual(semDrive.documentos, { total: 0, categorias: [] });
  assert.ok(semDrive.checklist.every((i) => i.situacao === 'pendente'));
});

test('conferência: a pasta mostra o limite de protocolo que o aceite vai criar — e o aceite cria exatamente esse', async (t) => {
  const a = await cena(t);
  const id = pasta(a, { etapa: 'Com o advogado · conferência' });
  const p = await aberta(a, id, BEATRIZ, 'conferir');
  assert.deepEqual(p.acoes, ['aceitar-pasta', 'devolver-pasta', 'reprovar']);
  assert.deepEqual([p.apoio.diasProtocolo, p.apoio.limitePrevisto, p.apoio.prazoDoAceite], [5, R.somaUteis(HOJE, 5), 'Petição inicial']);
  await transitou(a, BEATRIZ, id, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.equal(bruto(a, id)[dx('LIMPROT')].slice(0, 10), p.apoio.limitePrevisto);
  const prazos = a.db.all('SELECT tipo, advogado_id, data_fatal, auto FROM prazos WHERE caso_id = ?', id);
  assert.deepEqual(prazos.map((x) => [x.tipo, x.advogado_id, x.data_fatal, x.auto]), [['Petição inicial', String(BEATRIZ), p.apoio.limitePrevisto, 1]]);
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'resumo')).prazoEmCurso.tipo, 'Petição inicial');

  // parâmetro do escritório mudado: a previsão acompanha; defesa: vale o que vencer antes, o parâmetro ou o prazo da defesa
  a.db.run("INSERT INTO config (k, v) VALUES ('dias_protocolo', '3')");
  const outra = pasta(a, { etapa: 'Com o advogado · conferência' });
  assert.equal((await aberta(a, outra, BEATRIZ, 'conferir')).apoio.limitePrevisto, R.somaUteis(HOJE, 3));
  const defesa = pasta(a, { etapa: 'Com o advogado · conferência', cliente: '', tese: 'Defesa da empresa', PRZDEFESA: '2026-12-15' });
  const pd = await aberta(a, defesa, BEATRIZ, 'conferir');
  assert.deepEqual([pd.apoio.limitePrevisto, pd.apoio.prazoDoAceite], ['2026-12-15', 'Contestação']);
  await transitou(a, BEATRIZ, defesa, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.equal(bruto(a, defesa)[dx('LIMPROT')].slice(0, 10), '2026-12-15');
});

test('prazos da pasta: as diligências deste caso (só dele) e os tipos de prazo para quem pode criar', async (t) => {
  const a = await cena(t);
  const id = pasta(a), outra = pasta(a);
  const dil = diligencia(a, id, { titulo: 'Comprovante de renda · Marcos', itens: ['Comprovante de renda', 'Extrato bancário'] });
  diligencia(a, outra, { titulo: 'Da outra pasta' });
  const p = await aberta(a, id, BEATRIZ, 'prazos');
  assert.deepEqual(p.diligencias.map((g) => [g.id, g.titulo, g.etapa, g.vence]), [[dil, 'Comprovante de renda · Marcos', 'Novo · dar ciência', '2026-12-21']]);
  assert.deepEqual(p.diligencias[0].itens.map((i) => [i.n, i.nome, i.arquivo]), [[1, 'Comprovante de renda', ''], [2, 'Extrato bancário', '']]);
  assert.deepEqual(p.tiposPrazo, Object.keys(R.TIPOS_PRAZO));
  const adm = await aberta(a, id, COORD_ADM, 'prazos');
  assert.deepEqual(adm.tiposPrazo, []);
  assert.equal(adm.diligencias.length, 1);
  // quem distribui e cria prazo para os outros recebe os advogados com a carga de cada um
  prazoDe(a, id, BEATRIZ);
  prazoDe(a, outra, BEATRIZ, { data_interna: '2026-12-09', data_fatal: '2026-12-10' });
  const coord = await aberta(a, id, COORD_TEC, 'prazos');
  assert.deepEqual(coord.apoio.advogados.find((x) => x.id === String(BEATRIZ)), { id: String(BEATRIZ), nome: 'Dra. Beatriz Lopes', abertos: 2, atrasados: 1 });
  assert.deepEqual(coord.apoio.advogados.find((x) => x.id === String(RENATA)), { id: String(RENATA), nome: 'Dra. Renata Moura', abertos: 0, atrasados: 0 });
});

test('chamados da parceira: só os deste caso, com a conversa do escolhido; anotações internas: só as deste caso, da mais nova para a mais antiga', async (t) => {
  const a = await cena(t);
  const id = pasta(a), outra = pasta(a);
  const resolvido = chamado(a, id, { etapa: 'Resolvido', assunto: 'Segunda via' }), aberto = chamado(a, id, { assunto: 'Andamento do processo' }), alheio = chamado(a, outra, { assunto: 'Da outra pasta' });
  chamado(a, 0, { assunto: 'Sem caso' });
  const p = await aberta(a, id, BEATRIZ, 'chamados');
  assert.deepEqual(p.chamados.map((c) => c.id), [aberto, resolvido], 'os que esperam resposta vêm primeiro');
  assert.equal(p.chamado.id, aberto);
  assert.equal(p.chamado.emAberto, true);
  assert.deepEqual(p.chamado.conversa.map((m) => [m.de, m.quem, m.texto]), [['parceira', 'Ana da Revisa', 'O cliente pergunta quando sai a decisão.']]);
  const escolhido = await aberta(a, id, BEATRIZ, 'chamados', `&chamado=${resolvido}`);
  assert.deepEqual([escolhido.chamado.id, escolhido.chamado.emAberto], [resolvido, false]);
  // chamado de outra pasta não abre por aqui: vale o primeiro desta
  assert.equal((await aberta(a, id, BEATRIZ, 'chamados', `&chamado=${alheio}`)).chamado.id, aberto);
  const vazia = await aberta(a, pasta(a), BEATRIZ, 'chamados');
  assert.deepEqual([vazia.chamados, vazia.chamado], [[], null]);

  a.db.ins('eventos', { caso_id: id, quando: ha(30), quem_id: String(BEATRIZ), quem_nome: 'Dra. Beatriz Lopes', tipo: 'anotacao', titulo: 'Anotação interna', texto: 'Primeira.' });
  a.db.ins('eventos', { caso_id: id, quando: ha(20), quem_id: String(COORD_TEC), quem_nome: 'Carlos Mendes', tipo: 'anotacao', titulo: 'Anotação interna', texto: 'Segunda.' });
  a.db.ins('eventos', { caso_id: id, quando: ha(10), quem_id: String(COORD_TEC), quem_nome: 'Carlos Mendes', tipo: 'coordenador', titulo: 'Orientação', texto: 'Não é anotação.' });
  a.db.ins('eventos', { caso_id: outra, quando: ha(10), quem_id: String(BEATRIZ), quem_nome: 'Dra. Beatriz Lopes', tipo: 'anotacao', titulo: 'Anotação interna', texto: 'Da outra pasta.' });
  assert.deepEqual((await aberta(a, id, COORD_ADM, 'anotacoes')).anotacoes.map((n) => [n.texto, n.quem]), [['Segunda.', 'Carlos Mendes'], ['Primeira.', 'Dra. Beatriz Lopes']]);
});

test('IA Caroline na pasta: a conversa mais recente do caso, com o que esta pessoa pode fazer nela', async (t) => {
  const a = await cena(t);
  const id = pasta(a), semPrazo = pasta(a);
  prazoDe(a, id);
  const c = conversa(a, id, { mensagens: [['cliente', 'Como está meu processo?', 3], ['ia', 'A liminar foi deferida.', 2.9], ['cliente', 'Quero falar com a advogada', 2]] });
  conversa(a, semPrazo);
  const p = await aberta(a, id, BEATRIZ, 'ia');
  assert.equal(p.ia.id, c);
  assert.deepEqual([p.ia.iaNome, p.ia.estado, p.ia.aguardaDesde, p.ia.minha], ['IA Caroline', 'aguarda_humano', ha(2), false]);
  assert.deepEqual(p.ia.mensagens.map((m) => [m.de, m.texto]), [['cliente', 'Como está meu processo?'], ['ia', 'A liminar foi deferida.'], ['cliente', 'Quero falar com a advogada']]);
  assert.deepEqual(p.ia.pode, { assumir: true, devolver: false, responder: false });
  assert.ok(!JSON.stringify(p.ia).includes('5551999990000'), 'o telefone da conversa não precisa ir');
  // conversa que outra pessoa conduz: o advogado não devolve nem responde; a coordenação devolve
  a.db.run("UPDATE ia_conversas SET estado = 'humano', assumida_por_id = ?, assumida_por_nome = 'Carlos Mendes', aguarda_desde = NULL WHERE id = ?", String(COORD_TEC), c);
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'ia')).ia.pode, { assumir: false, devolver: false, responder: false });
  assert.deepEqual((await aberta(a, id, COORD_ADM, 'ia')).ia.pode, { assumir: false, devolver: true, responder: false });
  assert.deepEqual((await aberta(a, id, COORD_TEC, 'ia')).ia.pode, { assumir: false, devolver: true, responder: true });
  // pasta sem conversa
  assert.equal((await aberta(a, pasta(a), DIRETOR, 'ia')).ia, null);
});

test('jurisprudências: só a seção lê o acervo; a contagem das outras usa o que ficou guardado; quem não tem o acervo não recebe nada', async (t) => {
  const a = await cena(t);
  const raiz = IDS.drive['Jurisprudências'];
  a.f.arquivo(a.f.pasta(raiz, 'Revisão de veículos'), 'STJ · capitalização mensal.pdf', PDF_BYTES, { em: ha(400) });
  a.f.arquivo(a.f.pasta(raiz, 'Revisão de veículos'), 'TJRS · taxa média.pdf', PDF_BYTES, { em: ha(300) });
  a.f.arquivo(a.f.pasta(raiz, 'Agronegócio'), 'STJ · cédula rural.pdf', PDF_BYTES, { em: ha(300) });
  const id = pasta(a), agro = pasta(a, { tese: 'Agronegócio' });
  a.f.chamadas.length = 0;
  // M3: abrir a pasta não lê o acervo — a contagem vai sem número até alguém abrir a seção
  assert.deepEqual((await aberta(a, id, BEATRIZ)).jurisprudencias, { carregar: true });
  assert.equal(a.f.chamadas.filter((c) => c.metodo.startsWith('disk.')).length, 0, 'abrir a pasta não lê o acervo');
  const secao = await aberta(a, id, BEATRIZ, 'jurisprudencias', '&base=0');
  assert.deepEqual([secao.jurisprudencias.total, secao.jurisprudencias.itens.map((j) => j.nome).sort()], [2, ['STJ · capitalização mensal.pdf', 'TJRS · taxa média.pdf']]);
  assert.ok(a.f.chamadas.some((c) => c.metodo.startsWith('disk.')), 'a seção lê o acervo');
  a.f.chamadas.length = 0;
  assert.deepEqual((await aberta(a, id, BEATRIZ)).jurisprudencias, { total: 2 });
  assert.deepEqual((await aberta(a, agro, BEATRIZ)).jurisprudencias, { total: 1 });
  assert.equal((await aberta(a, agro, BEATRIZ, 'jurisprudencias', '&base=0')).jurisprudencias.total, 1);
  assert.equal(a.f.chamadas.filter((c) => c.metodo.startsWith('disk.folder.getchildren')).length, 0, 'as outras pastas e a seção de novo aproveitam o acervo já lido');
  // coordenação administrativa não tem o módulo "acervo"
  assert.equal((await aberta(a, id, COORD_ADM)).jurisprudencias, null);
  assert.equal((await aberta(a, id, COORD_ADM, 'jurisprudencias')).jurisprudencias, null);
});

test('jurisprudências: acervo fora do ar não derruba a pasta — ela abre e diz que não deu para ler', async (t) => {
  const a = await cena(t);
  const id = pasta(a);
  a.f.falhar('disk.folder.getchildren', 50);
  const { r, linhas } = await calado(() => abrir(a, id, DIRETOR, 'jurisprudencias'));
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.jurisprudencias, { indisponivel: true });
  assert.equal(r.corpo.caso.id, id);
  assert.ok(linhas.some((l) => l.includes('pastas: o acervo de jurisprudências não pôde ser lido')));
});

// Pedido que quem pediu larga no meio (aba fechada, tela trocada). largar() derruba a conexão e espera o servidor perceber;
// o resto da desistência (crm/bitrix.js, noPedido) são promessas que correm logo em seguida.
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function ate(condicao, oQue, ms = 4000) {
  const limite = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`${oQue}: não aconteceu em ${ms} ms`);
    await esperar(3);
  }
}
function abandonavel(a, caminho, usuario) {
  let percebeu;
  const noServidor = new Promise((ok) => { percebeu = ok; });
  const ouvir = (req, res) => res.once('close', percebeu);
  a.app.servidor.on('request', ouvir);
  const req = http.request({ host: '127.0.0.1', port: a.porta, method: 'GET', path: caminho, agent: false,
    headers: { 'x-vibe-user-id': String(usuario), 'x-vibe-user-role': 'MEMBER', accept: 'application/json' } });
  req.on('error', () => {});                       // a conexão derrubada aqui mesmo
  req.end();
  return {
    async largar() {
      req.destroy();
      await noServidor;
      a.app.servidor.removeListener('request', ouvir);
      await esperar(20);
    },
  };
}

// Quem foi embora no meio da leitura do acervo não é falha do acervo: nada vai para o registro (ARQUITETURA.md, seção 2) e
// nada fica guardado como "não deu para ler" — quem abre a pasta depois lê o acervo.
test('jurisprudências: quem abandona a pasta no meio da leitura do acervo não deixa linha no registro', async (t) => {
  const a = await cena(t);
  a.f.arquivo(a.f.pasta(IDS.drive['Jurisprudências'], 'Revisão de veículos'), 'STJ · capitalização mensal.pdf', PDF_BYTES, { em: ha(400) });
  const id = pasta(a);
  a.f.falhar('disk.folder.getchildren', 1, 'lento');          // a leitura do acervo fica no ar até quem pediu desistir
  const { linhas } = await calado(async () => {
    const pedido = abandonavel(a, `/api/pastas/abrir?id=${id}&secao=jurisprudencias&base=0`, DIRETOR);
    await ate(() => a.f.chamadas.some((c) => c.falha === 'lento'), 'a leitura do acervo');
    await pedido.largar();
  });
  assert.deepEqual(linhas, [], 'quem foi embora não é falha: nada no registro');
  assert.equal((await aberta(a, id, DIRETOR, 'jurisprudencias', '&base=0')).jurisprudencias.total, 1, 'quem abre depois lê o acervo');
});

// O prazo do GET que passa no meio da leitura do acervo é o 503 do núcleo, com a linha dele no registro (ARQUITETURA.md,
// seção 2: uma linha só). O acervo repassa o motivo do sinal do pedido: não escreve outra linha nem guarda "não deu para ler".
test('jurisprudências: o prazo do pedido que passa no meio da leitura do acervo deixa uma linha só no registro', async (t) => {
  const a = await cena(t, { prazoMs: { json: 150, arquivo: 150 } });
  a.f.arquivo(a.f.pasta(IDS.drive['Jurisprudências'], 'Revisão de veículos'), 'STJ · capitalização mensal.pdf', PDF_BYTES, { em: ha(400) });
  const id = pasta(a);
  a.f.falhar('disk.folder.getchildren', 1, 'lento');          // a leitura do acervo fica no ar até o prazo do pedido passar
  const { r, linhas } = await calado(async () => {
    const lento = await abrir(a, id, DIRETOR, 'jurisprudencias', '&base=0');
    await ate(() => a.f.chamadas.some((c) => c.falha === 'lento'), 'a leitura do acervo');
    await esperar(60);                                          // o que o módulo ainda fizesse depois do 503 já teria escrito
    return lento;
  });
  assert.deepEqual([r.status, r.corpo], [503, { erro: 'O Bitrix24 está demorando. Tente de novo em instantes.' }]);
  assert.equal(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], /GET \/api\/pastas\/abrir 503 O Bitrix24 está demorando\./);
  assert.equal((await aberta(a, id, DIRETOR, 'jurisprudencias', '&base=0')).jurisprudencias.total, 1, 'quem abre depois lê o acervo');
});

test('nenhuma rota GET altera nada: abrir todas as seções, listar e baixar não gravam no Bitrix24 nem no banco', async (t) => {
  const a = await cena(t);
  const d = drive(a, { Protocolos: ['protocolo.pdf'] });
  const id = pasta(a, { PASTA: d.raiz, etapa: 'Com o advogado · conferência' });
  prazoDe(a, id); conversa(a, id); chamado(a, id); diligencia(a, id);
  const antes = foto(a);
  for (const usuario of [DIRETOR, COORD_TEC, COORD_ADM, BEATRIZ]) {
    for (const secao of ['', 'resumo', 'prazos', 'documentos', 'historico', 'ia', 'jurisprudencias', 'processo', 'chamados', 'anotacoes', 'conferir']) await aberta(a, id, usuario, secao);
    assert.equal((await a.get('/api/pastas/lista?busca=marcos', { usuario })).status, 200);
    assert.equal((await a.get(`/api/pastas/arquivo?id=${id}&arquivo=${d.ids['protocolo.pdf']}`, { usuario })).status, 200);
  }
  assert.equal(foto(a), antes);
});

// ---------- rápida ----------

test('rápida: com o dobro de pastas, de arquivos, de prazos, de eventos e de chamados, a lista e cada seção fazem o mesmo número de chamadas ao Bitrix24', async (t) => {
  const a = await cena(t);
  const contato = a.f.contato({ nome: 'Marcos Vieira Teles', cpf: '52998224725' });
  const d = drive(a, { 'Pedido da parceira': ['a.pdf'], Protocolos: ['p.pdf'] });
  const alvo = pasta(a, { contato, PASTA: d.raiz, etapa: 'Com o advogado · conferência' });
  conversa(a, alvo);
  let n = 0;
  const semear = () => {
    for (let i = 0; i < 6; i++) {
      n += 1;
      const outra = pasta(a, { contato: i % 2 ? contato : undefined, cliente: `Cliente ${n}`, advogado: i % 2 ? BEATRIZ : RENATA, empresa: i % 2 ? RM : CJ });
      prazoDe(a, outra, i % 2 ? BEATRIZ : RENATA);
      prazoDe(a, alvo);
      a.db.ins('eventos', { caso_id: alvo, quando: ha(n), quem_id: String(BEATRIZ), quem_nome: 'Dra. Beatriz Lopes', tipo: n % 2 ? 'anotacao' : 'processo', titulo: 'Registro', texto: `Registro ${n}` });
      a.f.comentario(alvo, `${D.MARCA_PARCEIRA} Ana da Revisa\nMensagem ${n}`, { quando: ha(n) });
      a.f.arquivo(a.f.pasta(d.raiz, 'Pedido da parceira'), `doc-${n}.pdf`, PDF_BYTES, { em: ha(n) });
      chamado(a, alvo); diligencia(a, alvo);
    }
  };
  const SECOES = ['historico', 'resumo', 'prazos', 'documentos', 'ia', 'jurisprudencias', 'processo', 'chamados', 'anotacoes', 'conferir'];
  const medir = async () => {
    const conta = {};
    for (const usuario of [COORD_TEC, BEATRIZ]) {
      for (const [nome, caminho] of [['lista', '/api/pastas/lista'], ['busca', '/api/pastas/lista?busca=cliente'], ...SECOES.map((s) => [s, `/api/pastas/abrir?id=${alvo}&secao=${s}`])]) {
        const antes = a.f.chamadas.length, r = await a.get(caminho, { usuario });
        assert.equal(r.status, 200, `${usuario} ${caminho}`);
        conta[`${usuario} ${nome}`] = a.f.chamadas.length - antes;
      }
    }
    return conta;
  };
  semear();
  await medir();                                   // aquece o que o cliente do Bitrix24 e o módulo guardam (dicionário, usuários, acervo)
  const antes = await medir();
  semear();
  const depois = await medir();
  assert.deepEqual(depois, antes);
  // e a conta é pequena: nada de uma chamada por linha da lista nem por item da pasta
  assert.ok(antes[`${COORD_TEC} lista`] <= 5, `lista: ${antes[`${COORD_TEC} lista`]} chamadas`);
  for (const s of SECOES) assert.ok(antes[`${BEATRIZ} ${s}`] <= 22, `${s}: ${antes[`${BEATRIZ} ${s}`]} chamadas`);
});

// ---------- arquivos ----------

test('arquivo: só sai o que está na pasta deste caso; o de outra pasta é 404', async (t) => {
  const a = await cena(t);
  const d1 = drive(a, { Protocolos: ['protocolo.pdf'] }), d2 = drive(a, { Protocolos: ['alheio.pdf'] });
  const id = pasta(a, { PASTA: d1.raiz }), outra = pasta(a, { PASTA: d2.raiz });
  const fora = a.f.arquivo(a.f.pasta(IDS.drive.DEXSATA, 'Financeiro'), 'folha.pdf', PDF_BYTES);
  const r = await a.get(`/api/pastas/arquivo?id=${id}&arquivo=${d1.ids['protocolo.pdf']}`, { usuario: BEATRIZ });
  assert.equal(r.status, 200);
  assert.ok(r.bytes.equals(PDF_BYTES));
  assert.match(String(r.cabecalhos['content-disposition']), /protocolo\.pdf/);
  await recusa(a, 404, () => a.get(`/api/pastas/arquivo?id=${id}&arquivo=${d2.ids['alheio.pdf']}`, { usuario: DIRETOR }), 'arquivo de outra pasta');
  await recusa(a, 404, () => a.get(`/api/pastas/arquivo?id=${id}&arquivo=${fora}`, { usuario: DIRETOR }), 'arquivo de fora das pastas dos clientes');
  await recusa(a, 404, () => a.get(`/api/pastas/arquivo?id=${id}&arquivo=99999999`, { usuario: DIRETOR }), 'arquivo que não existe');
  assert.equal((await a.get(`/api/pastas/arquivo?id=${outra}&arquivo=${d2.ids['alheio.pdf']}`, { usuario: DIRETOR })).status, 200);
});

test('arquivo da diligência: o documento que a parceira entregou sai pelo número do item, e só pela pasta do caso dela', async (t) => {
  const a = await cena(t);
  const d = drive(a, { 'Retornos da parceira': ['Comprovante de renda.pdf'] });
  const id = pasta(a, { PASTA: d.raiz }), outra = pasta(a);
  const dil = diligencia(a, id, { etapa: 'Com o advogado · validando' });
  bruto(a, dil)[dx('TENTATIVAS')] = JSON.stringify({ itens: { 1: { id: d.ids['Comprovante de renda.pdf'], nome: 'Comprovante de renda.pdf', tamanho: PDF_BYTES.length, em: ha(3) } }, tentativas: [] });
  const p = await aberta(a, id, BEATRIZ, 'prazos');
  assert.deepEqual(p.diligencias[0].itens.map((i) => [i.n, i.arquivo]), [[1, 'Comprovante de renda.pdf']]);
  const r = await a.get(`/api/pastas/diligencia-arquivo?id=${id}&diligencia=${dil}&n=1`, { usuario: BEATRIZ });
  assert.equal(r.status, 200);
  assert.ok(r.bytes.equals(PDF_BYTES));
  await recusa(a, 404, () => a.get(`/api/pastas/diligencia-arquivo?id=${id}&diligencia=${dil}&n=2`, { usuario: BEATRIZ }), 'item sem arquivo');
  await recusa(a, 404, () => a.get(`/api/pastas/diligencia-arquivo?id=${outra}&diligencia=${dil}&n=1`, { usuario: BEATRIZ }), 'diligência de outra pasta');
  await recusa(a, 404, () => a.get(`/api/pastas/diligencia-arquivo?id=${id}&diligencia=${id}&n=1`, { usuario: BEATRIZ }), 'id que não é diligência');
});

// ---------- as ações da pasta (D.transicao) ----------

test('anuência registrada à mão: SIM segue para a distribuição (ou para a precificação, se a tese tem orçamento); NÃO deixa o pedido pendente', async (t) => {
  const a = await cena(t);
  const nova = (extra = {}) => pasta(a, { etapa: 'Aguardando anuência do cliente', advogado: 0, ANURESP: 'Sem resposta', ...extra });
  const simples = nova(), comOrcamento = nova({ tese: 'Agronegócio' }), recusada = nova();
  assert.deepEqual((await aberta(a, simples, COORD_TEC, 'ia')).acoes, ['anuencia-sim', 'anuencia-nao', 'cancelar']);
  await recusa(a, 400, () => transita(a, DIRETOR, simples, 'anuencia-sim', { como: 'curto' }), 'sem dizer como');
  await transitou(a, DIRETOR, simples, 'anuencia-sim', { como: 'A cliente confirmou por telefone à coordenação.' }, 'Aguardando distribuição');
  assert.equal(bruto(a, simples)[dx('ANURESP')], String(a.f.lista('ANURESP', 'SIM')));
  await transitou(a, COORD_TEC, comOrcamento, 'anuencia-sim', { como: 'Confirmou por mensagem de voz ao escritório.' }, 'Aguardando precificação');
  await transitou(a, COORD_ADM, recusada, 'anuencia-nao', { como: 'Disse que não conhece a parceira.' }, 'Cliente respondeu NÃO');
  assert.ok(eventosDe(a, recusada).length > 0, 'a resposta fica no histórico do caso');
});

test('precificar e distribuir: a coordenação técnica dá o valor do orçamento e escolhe o advogado; o advogado não faz nenhum dos dois', async (t) => {
  const a = await cena(t);
  const aPrecificar = pasta(a, { etapa: 'Aguardando precificação', advogado: 0, tese: 'Agronegócio' }), aDistribuir = pasta(a, { etapa: 'Aguardando distribuição', advogado: 0 });
  const p = await aberta(a, aPrecificar, COORD_TEC, 'resumo');
  assert.deepEqual([p.acoes, p.caso.comOrcamento], [['precificar'], true]);
  await recusa(a, 400, () => transita(a, COORD_TEC, aPrecificar, 'precificar', { valor: 0 }), 'valor zero');
  await recusa(a, 400, () => transita(a, COORD_TEC, aPrecificar, 'precificar', {}), 'sem valor');
  await transitou(a, COORD_TEC, aPrecificar, 'precificar', { valor: 2500.5 }, 'Orçamento para aprovar');
  const orcado = (await aberta(a, aPrecificar, COORD_TEC, 'resumo')).caso.orcamento;
  assert.deepEqual([orcado.valor, orcado.situacao], [2500.5, 'Enviado']);
  assert.ok(comentariosDe(a, aPrecificar).some((c) => c.startsWith(D.MARCA_DEXSATA)), 'a parceira é avisada do orçamento');

  const d = await aberta(a, aDistribuir, COORD_TEC, 'resumo');
  assert.deepEqual(d.acoes, ['distribuir', 'reprovar']);
  assert.deepEqual(d.apoio.advogados.map((x) => x.id).sort(), ['905', '907', '908', '909', '910']);
  await recusa(a, 400, () => transita(a, COORD_TEC, aDistribuir, 'distribuir', {}), 'sem advogado');
  await recusa(a, 400, () => transita(a, COORD_TEC, aDistribuir, 'distribuir', { advogadoId: String(COORD_ADM) }), 'quem não é advogado');
  await transitou(a, COORD_TEC, aDistribuir, 'distribuir', { advogadoId: String(RENATA) }, 'Com o advogado · conferência');
  assert.equal(String(bruto(a, aDistribuir)[dx('ADVOGADO')]), String(RENATA));
  assert.deepEqual((await aberta(a, aDistribuir, RENATA, 'conferir')).acoes, ['aceitar-pasta', 'devolver-pasta', 'reprovar']);
  // redistribuir: outra advogada assume; a anterior deixa de ver a pasta
  await recusa(a, 400, () => transita(a, COORD_TEC, aDistribuir, 'redistribuir', { advogadoId: String(RENATA) }), 'mesma advogada');
  await transitou(a, COORD_TEC, aDistribuir, 'redistribuir', { advogadoId: String(BEATRIZ) }, 'Com o advogado · conferência');
  assert.equal(String(bruto(a, aDistribuir)[dx('ADVOGADO')]), String(BEATRIZ));
  assert.equal((await abrir(a, aDistribuir, RENATA)).status, 404);
  // o advogado não distribui nem precifica, nem na pasta que vai ser dele
  const outra = pasta(a, { etapa: 'Aguardando distribuição', advogado: 0 });
  await recusa(a, 404, () => transita(a, BEATRIZ, outra, 'distribuir', { advogadoId: String(BEATRIZ) }), 'advogado distribuindo pasta sem dono');
  await recusa(a, 403, () => transita(a, BEATRIZ, aDistribuir, 'redistribuir', { advogadoId: String(RENATA) }), 'advogado redistribuindo a própria');
});

test('conferência do advogado: devolver com orientação para a parceira e reprovar com motivo', async (t) => {
  const a = await cena(t);
  const devolvida = pasta(a, { etapa: 'Com o advogado · conferência' }), reprovada = pasta(a, { etapa: 'Com o advogado · conferência' });
  await recusa(a, 400, () => transita(a, BEATRIZ, devolvida, 'devolver-pasta', { orientacao: 'curta' }), 'orientação curta');
  const orientacao = 'O comprovante de residência está ilegível: enviar outro, dos últimos 90 dias.';
  await transitou(a, BEATRIZ, devolvida, 'devolver-pasta', { orientacao }, 'Devolvida · complementar documentos');
  assert.ok(comentariosDe(a, devolvida).some((c) => c.startsWith(D.MARCA_DEXSATA) && c.includes(orientacao)), 'a orientação vai para a parceira');
  assert.deepEqual((await aberta(a, devolvida, BEATRIZ, 'resumo')).acoes, []);
  await recusa(a, 400, () => transita(a, BEATRIZ, reprovada, 'reprovar', {}), 'sem motivo');
  await transitou(a, BEATRIZ, reprovada, 'reprovar', { motivo: 'Contrato já quitado há mais de dez anos: pretensão prescrita.' }, 'Reprovada');
});

test('protocolar, movimentar e encerrar: o processo nasce com número do CNJ válido, muda de fase e termina com resultado', async (t) => {
  const a = await cena(t);
  const id = pasta(a, { etapa: 'Aprovada · em elaboração', LIMPROT: '2026-12-18' });
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'processo')).acoes, ['protocolar']);
  await recusa(a, 400, () => transita(a, BEATRIZ, id, 'protocolar', { processo: '5001234-58.2026.8.21.0001', tribunal: 'TJRS · 3ª Vara Cível' }), 'dígito verificador errado');
  await recusa(a, 400, () => transita(a, BEATRIZ, id, 'protocolar', { processo: CNJ }), 'sem tribunal');
  await transitou(a, BEATRIZ, id, 'protocolar', { processo: CNJ, tribunal: 'TJRS · 3ª Vara Cível de Porto Alegre' }, 'Protocolada · processo ativo');
  assert.equal(bruto(a, id)[dx('PROCESSO')], CNJ);

  const p = await aberta(a, id, BEATRIZ, 'processo');
  assert.deepEqual(p.acoes, ['movimentar', 'encerrar', 'corrigir-processo']);
  assert.deepEqual([p.caso.processo, p.caso.tribunal], [CNJ, 'TJRS · 3ª Vara Cível de Porto Alegre']);
  await transitou(a, BEATRIZ, id, 'movimentar', { fase: 'Citação', detalhe: 'Carta de citação expedida.', parteContraria: 'Banco X S.A.', valorCausa: 48600 }, 'Protocolada · processo ativo');
  const depois = await aberta(a, id, BEATRIZ, 'processo');
  assert.deepEqual([depois.caso.fase, depois.caso.faseDetalhe, depois.caso.parteContraria, depois.caso.valorCausa], ['Citação', 'Carta de citação expedida.', 'Banco X S.A.', 48600]);
  assert.ok(depois.movimentacoes.length >= 2 && depois.movimentacoes.every((m) => m.tipo === 'processo'), 'protocolo e mudança de fase aparecem nas movimentações');

  await recusa(a, 400, () => transita(a, BEATRIZ, id, 'encerrar', { exito: true, motivo: 'curto' }), 'motivo curto');
  await transitou(a, BEATRIZ, id, 'encerrar', { exito: true, motivo: 'Sentença de procedência transitada em julgado.', resultado: 'Com êxito' }, 'Encerrada com êxito');
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'resumo')).acoes, []);
});

test('ação que não cabe na etapa, ou que não é deste perfil, é recusada sem gravar nada', async (t) => {
  const a = await cena(t);
  const ativa = pasta(a), conferencia = pasta(a, { etapa: 'Com o advogado · conferência' }), semDono = pasta(a, { etapa: 'Com o advogado · conferência', advogado: 0 });
  await recusa(a, 409, () => transita(a, DIRETOR, ativa, 'aceitar-pasta', {}), 'aceitar pasta já protocolada');
  await recusa(a, 409, () => transita(a, DIRETOR, conferencia, 'protocolar', { processo: CNJ, tribunal: 'TJRS' }), 'protocolar antes do aceite');
  await recusa(a, 409, () => transita(a, DIRETOR, ativa, 'anuencia-sim', { como: 'Confirmou por telefone à coordenação.' }), 'anuência fora da etapa');
  await recusa(a, 403, () => transita(a, COORD_ADM, conferencia, 'aceitar-pasta', {}), 'coord. administrativa aceitando pasta');
  await recusa(a, 409, () => transita(a, DIRETOR, semDono, 'aceitar-pasta', {}), 'aceitar pasta sem advogado');
});

test('correções da pasta: cancelar, desfazer a anuência, corrigir o valor e o número do processo, reabrir — com o perfil, o motivo e o histórico', async (t) => {
  const a = await cena(t), motivo = 'Registrado no caso errado pela recepção.';
  const acoes = async (id, u) => (await aberta(a, id, u, 'resumo')).acoes;
  const espera = pasta(a, { etapa: 'Aguardando anuência do cliente', advogado: 0, ANURESP: 'Sem resposta' });
  assert.ok(!(await acoes(espera, COORD_ADM)).includes('cancelar'));
  await recusa(a, 403, () => transita(a, COORD_ADM, espera, 'cancelar', { motivo }), 'coordenação administrativa não cancela');
  await recusa(a, 400, () => transita(a, COORD_TEC, espera, 'cancelar', {}), 'sem motivo');
  await transitou(a, COORD_ADM, espera, 'anuencia-sim', { como: 'A cliente confirmou por telefone.' }, 'Aguardando distribuição');
  assert.ok((await acoes(espera, COORD_TEC)).includes('desfazer-anuencia'));
  await transitou(a, COORD_TEC, espera, 'desfazer-anuencia', { motivo }, 'Aguardando anuência do cliente');
  await transitou(a, COORD_TEC, espera, 'cancelar', { motivo }, 'Cancelada');
  await recusa(a, 409, () => transita(a, COORD_TEC, espera, 'cancelar', { motivo }), 'cancelar de novo');

  const orcado = pasta(a, { etapa: 'Orçamento para aprovar', advogado: 0, tese: 'Agronegócio', ORCVALOR: 2500, ORCSIT: 'Enviado' });
  assert.deepEqual(await acoes(orcado, COORD_TEC), ['corrigir-orcamento']);
  await transitou(a, COORD_TEC, orcado, 'corrigir-orcamento', { valor: 2800 }, 'Orçamento para aprovar');
  await recusa(a, 400, () => transita(a, COORD_TEC, orcado, 'corrigir-orcamento', { valor: 2800 }), 'o mesmo valor');
  assert.match(eventosDe(a, orcado).pop().texto, /valor corrigido de R\$\s2\.500,00 para R\$\s2\.800,00/);

  const ativo = pasta(a, { PROCESSO: CNJ });
  await recusa(a, 400, () => transita(a, BEATRIZ, ativo, 'corrigir-processo', { processo: '5001234-58.2026.8.21.0001' }), 'dígito errado');
  await transitou(a, BEATRIZ, ativo, 'corrigir-processo', { processo: '0005678-26.2026.8.21.0001' }, 'Protocolada · processo ativo');
  assert.match(eventosDe(a, ativo).pop().texto, new RegExp(CNJ.replace(/\./g, '\\.')));

  // encerrar: a tela recebe quantos estão em aberto; marcada a caixa, vão junto; desmarcada, ficam
  const prazo = prazoDe(a, ativo), dil = diligencia(a, ativo);
  assert.deepEqual((await aberta(a, ativo, BEATRIZ, 'processo')).apoio.emAberto, { prazos: 1, diligencias: 1 });
  await transitou(a, BEATRIZ, ativo, 'encerrar', { exito: false, motivo, cancelarPrazos: true }, 'Encerrada sem êxito');
  assert.equal(a.db.get('SELECT status FROM prazos WHERE id = ?', prazo).status, 'cancelado');
  naEtapa(a, dil, 'Cancelado', DILIG);
  await recusa(a, 403, () => transita(a, COORD_TEC, ativo, 'reabrir-caso', { motivo }), 'só a diretoria reabre');
  assert.deepEqual(await acoes(ativo, COORD_TEC), []);
  await transitou(a, DIRETOR, ativo, 'reabrir-caso', { motivo }, 'Protocolada · processo ativo');
  const outro = pasta(a, { PROCESSO: CNJ }), fica = prazoDe(a, outro);
  await transitou(a, BEATRIZ, outro, 'encerrar', { exito: false, motivo, cancelarPrazos: false }, 'Encerrada sem êxito');
  assert.equal(a.db.get('SELECT status FROM prazos WHERE id = ?', fica).status, 'aberto');
});

test('corrigir contato: o corrigido passa a ser o principal; o histórico não repete o dado; repetido não grava', async (t) => {
  const a = await cena(t), contato = a.f.contato({ nome: 'Marcos V. Teles', telefone: '51999990000', email: 'errado@exemplo.test' }), id = pasta(a, { contato });
  const corrigir = (corpo, usuario = COORD_ADM) => a.post('/api/pastas/contato', { id, ...corpo }, { usuario });
  await recusa(a, 400, () => corrigir({}), 'sem nada');
  await recusa(a, 400, () => corrigir({ telefone: '123' }), 'telefone curto');
  await recusa(a, 400, () => corrigir({ email: 'a@b?c' }), 'e-mail inválido');
  assert.deepEqual((await corrigir({ telefone: '(51) 98765-4321', email: 'Certo@Exemplo.test' })).corpo, { ok: true, mudou: true, avisos: [] });
  const c = (await aberta(a, id, COORD_ADM, 'resumo')).caso;
  assert.deepEqual([c.telefone.replace(/\D/g, ''), c.email], ['5551987654321', 'certo@exemplo.test']);
  const e = eventosDe(a, id).pop();
  assert.equal(e.titulo, 'Contato do cliente corrigido');
  assert.ok(e.texto.includes('4321') && !/98765|exemplo\.test/.test(e.texto), e.texto);
  assert.ok(!/98765|exemplo\.test/.test(JSON.stringify(auditoriaDe(a, 'pastas.contato'))));
  const antes = foto(a);
  assert.deepEqual((await corrigir({ telefone: '51987654321', email: 'certo@exemplo.test' })).corpo, { ok: true, mudou: false });
  assert.equal(foto(a), antes);
});

// ---------- prazo, diligência, anexo e anotação ----------

test('novo prazo: o advogado cria o dele na pasta dele; a coordenação escolhe o advogado; ninguém cria para quem não é advogado', async (t) => {
  const a = await cena(t);
  const id = pasta(a);
  const r = await a.post('/api/pastas/prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', dataFatal: '2026-12-22' }, { usuario: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const criado = a.db.get('SELECT * FROM prazos WHERE caso_id = ?', id);
  assert.deepEqual([criado.tipo, criado.advogado_id, criado.data_interna, criado.data_fatal, criado.status, criado.funil], ['Réplica', String(BEATRIZ), '2026-12-18', '2026-12-22', 'aberto', FUNIL]);
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'prazos')).prazos.map((p) => [p.tipo, p.dataInterna, p.status]), [['Réplica', '2026-12-18', 'aberto']]);
  await recusa(a, 403, () => a.post('/api/pastas/prazo-novo', { id, tipo: 'Provas', dataInterna: '2026-12-18', advogadoId: String(RENATA) }, { usuario: BEATRIZ }), 'advogado criando para outro');
  const c = await a.post('/api/pastas/prazo-novo', { id, tipo: 'Provas', prioridade: 'P1', dataInterna: '2026-12-21', advogadoId: String(RENATA) }, { usuario: COORD_TEC });
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  assert.deepEqual(a.db.all('SELECT tipo, advogado_id, prioridade FROM prazos WHERE caso_id = ? ORDER BY id', id).map((p) => [p.tipo, p.advogado_id, p.prioridade]).pop(), ['Provas', String(RENATA), 'P1']);
  await recusa(a, 400, () => a.post('/api/pastas/prazo-novo', { id, tipo: 'Provas', dataInterna: '2026-12-21', advogadoId: String(COORD_ADM) }, { usuario: COORD_TEC }), 'para quem não é advogado');
  await recusa(a, 400, () => a.post('/api/pastas/prazo-novo', { id, tipo: 'Provas', dataInterna: '2026-12-23', dataFatal: '2026-12-22' }, { usuario: COORD_TEC }), 'fatal antes da interna');
});

test('criar prazo para a parceira: a diligência nasce no funil dela, ligada a este caso; pasta sem parceira não tem para quem pedir', async (t) => {
  const a = await cena(t);
  const id = pasta(a), semParceira = pasta(a, { empresa: '' });
  const corpo = { id, titulo: 'Comprovante de renda · Marcos', pedido: 'Para o pedido de gratuidade, envie o comprovante de renda atualizado.', itens: ['Comprovante de renda', ' Extrato bancário ', ''], vence: '2026-12-21', prazoFatal: '2026-12-23' };
  const r = await a.post('/api/pastas/diligencia-nova', corpo, { usuario: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const nova = [...a.f.negocios.values()].filter((d) => Number(d.CATEGORY_ID) === Number(IDS.funis[DILIG]));
  assert.equal(nova.length, 1);
  assert.equal(Number(nova[0][dx('CASO')]), id);
  assert.equal(nova[0].STAGE_ID, a.f.etapa(DILIG, 'Novo · dar ciência'));
  const p = await aberta(a, id, BEATRIZ, 'prazos');
  assert.deepEqual(p.diligencias.map((g) => [g.titulo, g.vence, g.fatal, g.itens.map((i) => i.nome)]), [['Comprovante de renda · Marcos', '2026-12-21', '2026-12-23', ['Comprovante de renda', 'Extrato bancário']]]);
  assert.equal((await aberta(a, semParceira, BEATRIZ, 'prazos')).pode.diligencia, false);
  await recusa(a, 400, () => a.post('/api/pastas/diligencia-nova', { ...corpo, id: semParceira }, { usuario: BEATRIZ }), 'sem parceira');
});

test('anexar: o PDF vai para a categoria escolhida da pasta do caso, com registro no histórico; Word só em "Peças do escritório"', async (t) => {
  const a = await cena(t);
  const d = drive(a, { Protocolos: ['antigo.pdf'] });
  const id = pasta(a, { PASTA: d.raiz });
  const r = await a.post('/api/pastas/enviar', { id, categoria: 'Juízo e decisões', nome: 'Decisão liminar.pdf', base64: PDF }, { usuario: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.arquivo.nome, 'Decisão liminar.pdf');
  const p = await aberta(a, id, BEATRIZ, 'documentos');
  assert.deepEqual(p.arquivos.map((c) => [c.categoria, c.arquivos.map((x) => x.nome)]), [['Juízo e decisões', ['Decisão liminar.pdf']], ['Protocolos', ['antigo.pdf']]]);
  assert.equal(p.arquivos[0].arquivos[0].id, r.corpo.arquivo.id);
  assert.ok(eventosDe(a, id).some((e) => e.tipo === 'documento' && e.titulo === 'Documento anexado' && e.quem_id === String(BEATRIZ)));
  assert.equal(auditoriaDe(a, 'arquivos.enviar').length, 1);
  const baixado = await a.get(`/api/pastas/arquivo?id=${id}&arquivo=${r.corpo.arquivo.id}`, { usuario: BEATRIZ });
  assert.ok(baixado.bytes.equals(PDF_BYTES));
  assert.equal((await a.post('/api/pastas/enviar', { id, categoria: 'Peças do escritório', nome: 'Réplica.docx', base64: DOCX }, { usuario: COORD_TEC })).status, 200);
});

test('anotação interna: fica no histórico do caso com a marca interna — nunca com a marca que o Portal mostra à parceira', async (t) => {
  const a = await cena(t);
  const id = pasta(a);
  const texto = `${D.MARCA_DEXSATA} Cliente pediu para não ligar de manhã.\nPrefere mensagem.`;
  const r = await a.post('/api/pastas/anotar', { id, texto }, { usuario: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(eventosDe(a, id).map((e) => [e.tipo, e.titulo, e.texto, e.quem_id]), [['anotacao', 'Anotação interna', texto, String(BEATRIZ)]]);
  const copias = comentariosDe(a, id);
  assert.equal(copias.length, 1);
  assert.ok(copias[0].startsWith(D.historico.MARCA_INTERNA), 'a cópia na linha do tempo do Bitrix24 começa pela marca interna');
  assert.ok(!copias[0].startsWith(D.MARCA_DEXSATA) && !copias[0].startsWith(D.MARCA_PARCEIRA));
  assert.deepEqual(auditoriaDe(a, 'pastas.anotar').map((l) => [l.quem_id, l.alvo]), [[String(BEATRIZ), `caso:${id}`]]);
  const p = await aberta(a, id, COORD_TEC, 'anotacoes');
  assert.deepEqual(p.anotacoes.map((n) => [n.texto, n.quem]), [[texto, 'Dra. Beatriz Lopes']]);
  const h = (await aberta(a, id, COORD_TEC, 'historico')).historico.filter((e) => e.tipo === 'anotacao');
  assert.deepEqual(h.map((e) => [e.texto, e.paraParceira]), [[texto, false]]);
});

test('mensagem para a parceira: responde no caso o que ela escreveu pelo Portal — com a marca do Portal, no histórico e na auditoria', async (t) => {
  const a = await cena(t);
  const id = pasta(a), semParceira = pasta(a, { empresa: '' }), outra = pasta(a, { advogado: RENATA });
  a.f.comentario(id, `${D.MARCA_PARCEIRA} Ana da Revisa\nO cliente pode assinar a procuração digitalmente?`, { quando: ha(4) });
  // antes: a última mensagem é dela, a pasta mostra que ela espera resposta
  const antes = await aberta(a, id, BEATRIZ, 'historico');
  assert.equal(antes.pode.mensagem, true);
  assert.deepEqual([antes.conversaParceira.comParceira, antes.conversaParceira.aguarda, antes.conversaParceira.total], [true, true, 1]);
  assert.deepEqual([antes.conversaParceira.ultima.quem, antes.conversaParceira.ultima.daParceira], ['Ana da Revisa', true]);
  assert.match(antes.conversaParceira.ultima.texto, /assinar a procuração/);

  const texto = 'Pode sim: a assinatura pelo gov.br vale. Anexe o PDF assinado no Portal.';
  const r = await a.post('/api/pastas/mensagem-parceira', { id, texto }, { usuario: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  // o comentário é a entrega: começa com a marca que o Portal mostra à parceira
  assert.ok(comentariosDe(a, id).includes(`${D.MARCA_DEXSATA} ${texto}`), 'a mensagem foi para a linha do tempo com a marca do Portal');
  assert.deepEqual(eventosDe(a, id).map((e) => [e.tipo, e.titulo, e.texto, e.quem_id]), [['parceira', 'Mensagem para a parceira', texto, String(BEATRIZ)]]);
  assert.equal(auditoriaDe(a, 'pastas.mensagem-parceira').length, 1);
  assert.equal(auditoriaDe(a, 'historico.paraParceira').length, 1);
  const depois = await aberta(a, id, COORD_TEC, 'historico');
  assert.deepEqual([depois.conversaParceira.aguarda, depois.conversaParceira.total, depois.conversaParceira.ultima.daParceira], [false, 2, false]);
  assert.ok(depois.historico.some((e) => e.paraParceira && e.texto === texto), 'no histórico, marcada como mensagem para a parceira');

  // o clique repetido não manda de novo; caso sem parceira não tem para quem mandar; pasta de outra advogada não existe para ela
  const foto0 = foto(a);
  await recusa(a, 409, () => a.post('/api/pastas/mensagem-parceira', { id, texto }, { usuario: BEATRIZ }), 'a mesma mensagem logo em seguida');
  await recusa(a, 409, () => a.post('/api/pastas/mensagem-parceira', { id: semParceira, texto: 'Mensagem sem parceira.' }, { usuario: DIRETOR }), 'caso sem parceira');
  await recusa(a, 404, () => a.post('/api/pastas/mensagem-parceira', { id: outra, texto: 'Mensagem na pasta da outra.' }, { usuario: BEATRIZ }), 'pasta de outra advogada');
  await recusa(a, 400, () => a.post('/api/pastas/mensagem-parceira', { id, texto: ' \u200b ' }, { usuario: BEATRIZ }), 'mensagem só com invisíveis');
  assert.equal(foto(a), foto0, 'nada gravado nas recusas');
  assert.deepEqual((await aberta(a, semParceira, DIRETOR, 'historico')).conversaParceira.comParceira, false);
  assert.equal((await aberta(a, semParceira, DIRETOR, 'historico')).pode.mensagem, false);
  // a coordenação administrativa (que só lê a pasta) também responde à parceira, como responde chamado
  assert.equal((await a.post('/api/pastas/mensagem-parceira', { id, texto: 'Recebemos o documento, obrigado.' }, { usuario: COORD_ADM })).status, 200);
});

// ---------- IA Caroline e chamados ----------

test('conversa da IA na pasta: assumir pausa a IA, responder fica no histórico da conversa, devolver religa — e conversa de outro caso não entra', async (t) => {
  const a = await cena(t);
  const id = pasta(a), outra = pasta(a);
  prazoDe(a, id); prazoDe(a, outra);
  const c = conversa(a, id), alheia = conversa(a, outra);
  for (const rota of ['ia-assumir', 'ia-devolver', 'ia-responder']) {
    await recusa(a, 404, () => a.post(`/api/pastas/${rota}`, { id, conversa: alheia, texto: 'Olá!' }, { usuario: BEATRIZ }), `${rota} com conversa de outra pasta`);
    await recusa(a, 404, () => a.post(`/api/pastas/${rota}`, { id, conversa: 98765, texto: 'Olá!' }, { usuario: BEATRIZ }), `${rota} com conversa que não existe`);
  }
  await recusa(a, 409, () => a.post('/api/pastas/ia-responder', { id, conversa: c, texto: 'Olá!' }, { usuario: BEATRIZ }), 'responder sem assumir');

  const assumida = await a.post('/api/pastas/ia-assumir', { id, conversa: c }, { usuario: BEATRIZ });
  assert.deepEqual([assumida.status, assumida.corpo.estado], [200, 'humano']);
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'ia')).ia.pode, { assumir: false, devolver: true, responder: true });
  await recusa(a, 409, () => a.post('/api/pastas/ia-assumir', { id, conversa: c }, { usuario: COORD_TEC }), 'assumir conversa que já tem dono');
  const resposta = await a.post('/api/pastas/ia-responder', { id, conversa: c, texto: 'Bom dia! A liminar foi deferida ontem.' }, { usuario: BEATRIZ });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  const p = await aberta(a, id, BEATRIZ, 'ia');
  assert.deepEqual(p.ia.mensagens.map((m) => [m.de, m.texto]).pop(), ['humano', 'Bom dia! A liminar foi deferida ontem.']);
  assert.deepEqual([p.ia.estado, p.ia.minha, p.ia.assumidaPorNome], ['humano', true, 'Dra. Beatriz Lopes']);
  const devolvida = await a.post('/api/pastas/ia-devolver', { id, conversa: c }, { usuario: BEATRIZ });
  assert.deepEqual([devolvida.status, devolvida.corpo.estado], [200, 'ativa']);
  assert.equal(a.db.get('SELECT estado FROM ia_conversas WHERE id = ?', c).estado, 'ativa');
  assert.equal(a.db.get('SELECT estado FROM ia_conversas WHERE id = ?', alheia).estado, 'aguarda_humano');
});

test('conversa da IA na pasta da advogada dona do caso, ainda sem prazo nele: ela vê, assume, responde e devolve — o caso conferido vai ao domínio', async (t) => {
  const a = await cena(t);
  const id = pasta(a, { etapa: 'Com o advogado · conferência' }), outra = pasta(a), daRenata = pasta(a, { advogado: RENATA });
  const c = conversa(a, id, { mensagens: [['cliente', 'Recebi o contrato, e agora?', 3], ['cliente', 'Quero falar com a advogada', 2]] });
  const alheia = conversa(a, outra), deRenata = conversa(a, daRenata);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos').n, 0, 'nenhum prazo liga a advogada a estas conversas');
  const p = await aberta(a, id, BEATRIZ, 'ia');
  assert.equal(p.ia.id, c);
  assert.deepEqual(p.ia.mensagens.map((m) => m.texto), ['Recebi o contrato, e agora?', 'Quero falar com a advogada']);
  assert.deepEqual(p.ia.pode, { assumir: true, devolver: false, responder: false });
  // a conversa de outra pasta dela não entra por esta; a pasta da colega nem abre para ela
  for (const rota of ['ia-assumir', 'ia-devolver', 'ia-responder']) {
    await recusa(a, 404, () => a.post(`/api/pastas/${rota}`, { id, conversa: alheia, texto: 'Olá!' }, { usuario: BEATRIZ }), `${rota} com a conversa de outra pasta`);
    await recusa(a, 404, () => a.post(`/api/pastas/${rota}`, { id: daRenata, conversa: deRenata, texto: 'Olá!' }, { usuario: BEATRIZ }), `${rota} na pasta da colega`);
  }
  const assumida = await a.post('/api/pastas/ia-assumir', { id, conversa: c }, { usuario: BEATRIZ });
  assert.deepEqual([assumida.status, assumida.corpo.estado], [200, 'humano'], JSON.stringify(assumida.corpo));
  const resposta = await a.post('/api/pastas/ia-responder', { id, conversa: c, texto: 'Bom dia! Vou conferir a sua pasta hoje.' }, { usuario: BEATRIZ });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  const depois = await aberta(a, id, BEATRIZ, 'ia');
  assert.deepEqual([depois.ia.estado, depois.ia.minha, depois.ia.pode], ['humano', true, { assumir: false, devolver: true, responder: true }]);
  assert.deepEqual(depois.ia.mensagens.map((m) => [m.de, m.texto]).pop(), ['humano', 'Bom dia! Vou conferir a sua pasta hoje.']);
  const devolvida = await a.post('/api/pastas/ia-devolver', { id, conversa: c }, { usuario: BEATRIZ });
  assert.deepEqual([devolvida.status, devolvida.corpo.estado], [200, 'ativa']);
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Conversa da IA Caroline assumida (IA em pausa)', 'Resposta ao cliente na conversa da IA Caroline', 'Conversa devolvida à IA Caroline']);
  assert.deepEqual(a.db.all('SELECT id, estado FROM ia_conversas WHERE id IN (?, ?) ORDER BY id', alheia, deRenata).map((x) => x.estado), ['aguarda_humano', 'aguarda_humano']);
  // a coordenação continua vendo a conversa de qualquer pasta
  assert.equal((await aberta(a, daRenata, COORD_TEC, 'ia')).ia.id, deRenata);
});

test('histórico e processo: a pasta lê o negócio uma vez só — o histórico usa o que já foi lido', async (t) => {
  const a = await cena(t);
  const id = pasta(a, { PROCESSO: CNJ, FASE: 'Citação', FASEEM: ha(20), FASEDET: 'Carta de citação expedida.' });
  a.db.ins('eventos', { caso_id: id, quando: ha(30), quem_id: String(COORD_TEC), quem_nome: 'Carlos Mendes', tipo: 'coordenador', titulo: 'Orientação técnica', texto: 'Juntar o contrato original.' });
  a.f.comentario(id, `${D.MARCA_PARCEIRA} Ana da Revisa\nO cliente mandou o contrato.`, { quando: ha(10) });
  for (const [secao, confere] of [
    ['historico', (p) => ['Indicação recebida', 'Orientação técnica', 'Mensagem da parceira', 'Fase do processo: Citação'].every((titulo) => p.historico.some((e) => e.titulo === titulo))],
    ['processo', (p) => p.movimentacoes.some((e) => e.titulo === 'Fase do processo: Citação' && e.texto === 'Carta de citação expedida.')],
  ]) {
    const antes = a.f.chamadas.length;
    const p = await aberta(a, id, BEATRIZ, secao);
    assert.ok(confere(p), `${secao}: ${JSON.stringify(p.historico || p.movimentacoes).slice(0, 400)}`);
    assert.deepEqual(a.f.chamadas.slice(antes).filter((c) => c.metodo === 'crm.deal.get').map((c) => Number(c.params.id)), [id], `${secao}: o caso é lido uma vez`);
  }
});

test('chamado da parceira na pasta: responder manda a mensagem para ela, resolver fecha — e chamado de outro caso não entra', async (t) => {
  const a = await cena(t);
  const id = pasta(a), outra = pasta(a);
  const ch = chamado(a, id), alheio = chamado(a, outra), semCaso = chamado(a, 0);
  for (const errado of [alheio, semCaso, id, 98765]) {
    await recusa(a, 404, () => a.post('/api/pastas/chamado-responder', { id, chamado: errado, texto: 'Resposta.' }, { usuario: BEATRIZ }), `responder ${errado}`);
    await recusa(a, 404, () => a.post('/api/pastas/chamado-resolver', { id, chamado: errado }, { usuario: BEATRIZ }), `resolver ${errado}`);
  }
  const r = await a.post('/api/pastas/chamado-responder', { id, chamado: ch, texto: 'A decisão deve sair até sexta-feira.' }, { usuario: BEATRIZ });
  assert.deepEqual([r.status, r.corpo.etapa], [200, 'Respondido']);
  assert.ok(comentariosDe(a, ch).some((c) => c === `${D.MARCA_DEXSATA} A decisão deve sair até sexta-feira.`), 'a resposta vai com a marca que o Portal mostra à parceira');
  const p = await aberta(a, id, BEATRIZ, 'chamados');
  assert.deepEqual(p.chamado.conversa.map((m) => [m.de, m.texto]), [['parceira', 'O cliente pergunta quando sai a decisão.'], ['dexsata', 'A decisão deve sair até sexta-feira.']]);
  assert.deepEqual([p.chamado.etapa, p.chamado.emAberto], ['Respondido', true]);
  const f = await a.post('/api/pastas/chamado-resolver', { id, chamado: ch }, { usuario: BEATRIZ });
  assert.deepEqual([f.status, f.corpo.etapa], [200, 'Resolvido']);
  naEtapa(a, ch, 'Resolvido', 'Chamados');
  await recusa(a, 409, () => a.post('/api/pastas/chamado-responder', { id, chamado: ch, texto: 'Mais uma resposta.' }, { usuario: BEATRIZ }), 'responder chamado resolvido');
  assert.equal((await aberta(a, id, BEATRIZ, 'chamados')).chamado.emAberto, false);
});

// ---------- modo de exemplo ----------

test('modo de exemplo: a pasta da vitrine abre para a advogada com o que a página 13 mostra; em modo real, tudo vazio sem erro', async (t) => {
  const Demo = require('../demo');
  const a = await cena(t, { relogio: undefined, demo: { criar: (o) => Demo.criar({ ...o, extensoes: ['pastas'] }) } });
  const id = Demo.VITRINE.casoId;
  const r = await a.get(`/api/pastas/abrir?id=${id}`, { usuario: DIRETOR, demo: true, persona: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo).slice(0, 300));
  const p = r.corpo;
  assert.equal(p.caso.cliente, 'Ana Carolina Prado');
  assert.equal(p.caso.parceira, RM);
  assert.equal(p.caso.advogado, 'Dra. Beatriz Lopes');
  assert.equal(p.caso.fase, 'Contestação e réplica');
  assert.equal(p.prazoEmCurso.tipo, 'Réplica');
  assert.equal(p.ia.estado, 'aguarda_humano');
  assert.deepEqual(p.jurisprudencias, { carregar: true }, 'o acervo só é lido na seção Jurisprudências');
  assert.equal((await a.get(`/api/pastas/abrir?id=${id}&secao=jurisprudencias`, { usuario: DIRETOR, demo: true, persona: BEATRIZ })).corpo.jurisprudencias.total, 6);
  assert.deepEqual(Object.fromEntries(p.documentos.categorias.map((c) => [c.categoria, c.total])), { 'Pedido da parceira': 21, 'Retornos da parceira': 2, 'Juízo e decisões': 4, Protocolos: 3, 'Peças do escritório': 5, 'Indicação e termos aceitos': 4 });
  for (const titulo of ['Indicação recebida', 'Reagendamento', 'Movimentação do processo']) assert.ok(p.historico.some((e) => e.titulo === titulo), titulo);
  assert.equal((await a.get('/api/pastas/lista', { usuario: DIRETOR, demo: true, persona: COMERCIAL })).status, 403);
  assert.equal((await a.get(`/api/pastas/abrir?id=${Demo.VITRINE.casoTrabId}`, { usuario: DIRETOR, demo: true, persona: COORD_TEC })).corpo.trabalhista, true);

  // modo real, Bitrix24 vazio
  const vazia = await a.get('/api/pastas/lista', { usuario: BEATRIZ });
  assert.equal(vazia.status, 200);
  assert.deepEqual([vazia.corpo.itens, vazia.corpo.cortado], [[], false]);
  assert.equal((await a.get(`/api/pastas/abrir?id=${id}`, { usuario: BEATRIZ })).status, 404, 'a pasta de exemplo não existe no modo real');
});

// ---------- revisão: cada rota com cada perfil, entrada maliciosa, Bitrix24 falhando, clique duplo, meia-noite ----------

// Cada perfil numa cena nova (o que um grava não muda o que o próximo encontra): uma pasta da Dra. Beatriz com arquivo no
// Drive, diligência com documento entregue, conversa da IA esperando alguém e chamado aberto pela parceira.
test('tabela de acesso: cada rota com cada perfil, com a outra advogada, sem perfil e sem identidade do Gateway', async (t) => {
  const SIM = 200, NAO = 403, SUMIU = 404, ANONIMO = 401;
  const COLUNAS = [DIRETOR, COORD_TEC, COORD_ADM, FINANCEIRO, BEATRIZ, COMERCIAL, RENATA, SEM_PERFIL, null];
  const TABELA = {
    //                          diretor coord.téc coord.adm financeiro dona  comercial outra  sem perfil sem identidade
    'GET lista':               [SIM, SIM, SIM, NAO, SIM, NAO, SIM, NAO, ANONIMO],
    'GET abrir':               [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'GET arquivo':             [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'GET diligencia-arquivo':  [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    // movimentar é dos técnicos: a coordenação administrativa passa pela rota e o domínio recusa
    'POST transicao':          [SIM, SIM, NAO, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST contato':            [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST prazo-novo':         [SIM, SIM, NAO, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST diligencia-nova':    [SIM, SIM, NAO, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST enviar':             [SIM, SIM, NAO, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST anotar':             [SIM, SIM, NAO, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST ia-assumir':         [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST ia-responder':       [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST ia-devolver':        [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST chamado-responder':  [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST chamado-resolver':   [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
    'POST mensagem-parceira':  [SIM, SIM, SIM, NAO, SIM, NAO, SUMIU, NAO, ANONIMO],
  };
  for (const [i, usuario] of COLUNAS.entries()) {
    const a = await montar({ modulos: ['pastas'], relogio: () => new Date(AGORA) });
    try {
      if (i === 0) {
        const doModulo = a.app.rotas.filter((r) => r.caminho.startsWith('/api/pastas/')).map((r) => `${r.metodo} ${r.caminho.slice('/api/pastas/'.length)}`);
        assert.deepEqual(Object.keys(TABELA).sort(), doModulo.sort(), 'a tabela tem todas as rotas do módulo, e só elas');
      }
      const d = drive(a, { Protocolos: ['protocolo.pdf'], 'Retornos da parceira': ['Comprovante de renda.pdf'] });
      const id = pasta(a, { PASTA: d.raiz }), c = conversa(a, id), ch = chamado(a, id), dil = diligencia(a, id, { etapa: 'Com o advogado · validando' });
      bruto(a, dil)[dx('TENTATIVAS')] = JSON.stringify({ itens: { 1: { id: d.ids['Comprovante de renda.pdf'], nome: 'Comprovante de renda.pdf', tamanho: PDF_BYTES.length, em: ha(3) } }, tentativas: [] });
      const o = { usuario };
      const pedidos = {
        'GET lista': () => a.get('/api/pastas/lista', o),
        'GET abrir': () => a.get(`/api/pastas/abrir?id=${id}`, o),
        'GET arquivo': () => a.get(`/api/pastas/arquivo?id=${id}&arquivo=${d.ids['protocolo.pdf']}`, o),
        'GET diligencia-arquivo': () => a.get(`/api/pastas/diligencia-arquivo?id=${id}&diligencia=${dil}&n=1`, o),
        'POST transicao': () => a.post('/api/pastas/transicao', { id, acao: 'movimentar', dados: { fase: 'Citação', detalhe: 'Carta de citação expedida.' } }, o),
        'POST contato': () => a.post('/api/pastas/contato', { id, telefone: `(51) 98765-432${i}` }, o),
        'POST prazo-novo': () => a.post('/api/pastas/prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', dataFatal: '2026-12-22' }, o),
        'POST diligencia-nova': () => a.post('/api/pastas/diligencia-nova', { id, titulo: 'Extrato do financiamento', pedido: 'Envie o extrato atualizado do financiamento.', itens: ['Extrato'], vence: '2026-12-21' }, o),
        'POST enviar': () => a.post('/api/pastas/enviar', { id, categoria: 'Peças do escritório', nome: 'peca.pdf', base64: PDF }, o),
        'POST anotar': () => a.post('/api/pastas/anotar', { id, texto: 'Cliente prefere contato à tarde.' }, o),
        'POST ia-assumir': () => a.post('/api/pastas/ia-assumir', { id, conversa: c }, o),
        'POST ia-responder': () => a.post('/api/pastas/ia-responder', { id, conversa: c, texto: 'Bom dia! Aqui é do escritório.' }, o),
        'POST ia-devolver': () => a.post('/api/pastas/ia-devolver', { id, conversa: c }, o),
        'POST chamado-responder': () => a.post('/api/pastas/chamado-responder', { id, chamado: ch, texto: 'A decisão deve sair nesta semana.' }, o),
        'POST chamado-resolver': () => a.post('/api/pastas/chamado-resolver', { id, chamado: ch }, o),
        // texto diferente por perfil: a mesma mensagem de novo em menos de 10 minutos é o clique repetido (409)
        'POST mensagem-parceira': () => a.post('/api/pastas/mensagem-parceira', { id, texto: `A audiência foi marcada (aviso ${i}).` }, o),
      };
      for (const [rota, fazer] of Object.entries(pedidos)) {
        const esperado = TABELA[rota][i], rotulo = `${rota} como ${usuario === null ? 'ninguém' : usuario}`;
        if (esperado !== SIM) { await recusa(a, esperado, fazer, rotulo); continue; }
        const r = await fazer();
        assert.equal(r.status, SIM, `${rotulo}: ${JSON.stringify(r.corpo).slice(0, 300)}`);
        if (rota === 'GET lista') assert.equal(r.corpo.itens.some((x) => x.id === id), usuario !== RENATA, `${rotulo}: a pasta da Dra. Beatriz só não aparece para a outra advogada`);
        // cada seção chama outra parte do domínio: quem abre a pasta abre todas
        if (rota === 'GET abrir') {
          for (const secao of ['resumo', 'prazos', 'documentos', 'ia', 'jurisprudencias', 'processo', 'chamados', 'anotacoes', 'conferir']) {
            const s = await a.get(`/api/pastas/abrir?id=${id}&secao=${secao}`, o);
            assert.equal(s.status, SIM, `${rotulo}, seção ${secao}: ${JSON.stringify(s.corpo).slice(0, 200)}`);
          }
        }
        if (rota === 'GET arquivo' || rota === 'GET diligencia-arquivo') assert.ok(r.bytes.equals(PDF_BYTES), `${rotulo}: o PDF inteiro`);
      }
    } finally { await a.fechar(); }
  }
});

test('entrada maliciosa: protótipo, lista ou objeto no lugar de número e texto, texto invisível, data absurda, base64 torto e arquivo ou corpo grandes demais', async (t) => {
  const a = await cena(t);
  const id = pasta(a), c = conversa(a, id, { estado: 'humano', assumidaPor: DIRETOR }), ch = chamado(a, id);
  const movimentar = { fase: 'Citação', detalhe: 'Carta de citação expedida.' };
  const prototipo = JSON.parse('{"__proto__": {"fase": "Citação"}, "constructor": {"prototype": {"fase": "Citação"}}}');
  const diligenciaOk = { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda atualizado.', vence: '2026-12-21' };
  const ruins = [
    ['transicao', { id: [id], acao: 'movimentar', dados: movimentar }], ['transicao', { id: { id }, acao: 'movimentar', dados: movimentar }],
    ['transicao', { id: -id, acao: 'movimentar', dados: movimentar }], ['transicao', { id: 1e21, acao: 'movimentar', dados: movimentar }],
    ['transicao', { id: `0x${id.toString(16)}`, acao: 'movimentar', dados: movimentar }], ['transicao', { id: true, acao: 'movimentar', dados: movimentar }],
    ['transicao', { id, acao: '__proto__', dados: {} }], ['transicao', { id, acao: 'toString', dados: {} }], ['transicao', { id, acao: ['movimentar'], dados: movimentar }],
    ['transicao', { id, acao: 'movimentar', dados: prototipo }], ['transicao', { id, acao: 'movimentar', dados: { fase: ['Citação'] } }],
    ['transicao', { id, acao: 'movimentar', dados: { fase: 'Citação', detalhe: { toString: 'x' } } }],
    ['prazo-novo', { id, tipo: '__proto__', dataInterna: '2026-12-18' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: ['2026-12-18'] }],
    ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18T10:00' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '+02026-12-18' }],
    ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '1900-01-01' }], ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', dataFatal: '9999-12-31' }],
    ['prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18', advogadoId: -BEATRIZ }],
    ['anotar', { id, texto: ['Cliente', 'prefere', 'tarde'] }], ['anotar', { id, texto: '​​​​' }], ['anotar', { id, texto: '‮‮‮ab' }],
    ['enviar', { id, categoria: 'Protocolos', nome: 'protocolo.pdf', base64: '%%% isto não é base64 %%%' }], ['enviar', { id, categoria: '__proto__', nome: 'x.pdf', base64: PDF }],
    ['enviar', { id, categoria: 'Protocolos', nome: ['x.pdf'], base64: PDF }], ['enviar', { id, categoria: 'Protocolos', nome: 'x.pdf', base64: { a: 1 } }],
    ['enviar', { id, categoria: 'Protocolos', nome: 'x.pdf.exe', base64: PDF }],
    ['diligencia-nova', { ...diligenciaOk, itens: Array.from({ length: 21 }, (_, n) => `Item ${n + 1}`) }], ['diligencia-nova', { ...diligenciaOk, titulo: { $gt: '' } }],
    ['diligencia-nova', { ...diligenciaOk, vence: '2100-01-01' }], ['diligencia-nova', { ...diligenciaOk, itens: ['​​'] }],
    ['ia-responder', { id, conversa: c, texto: '​⁠' }], ['ia-responder', { id, conversa: [c], texto: 'Bom dia!' }],
    ['chamado-responder', { id, chamado: ch, texto: ['Resposta ao chamado'] }], ['chamado-resolver', { id, chamado: [ch] }], ['chamado-resolver', { id, chamado: `${ch}; DROP TABLE eventos` }],
  ];
  for (const [rota, corpo] of ruins) await recusa(a, 400, () => a.post(`/api/pastas/${rota}`, corpo, { usuario: DIRETOR }), `${rota} ${JSON.stringify(corpo).slice(0, 120)}`);
  // o texto que não se vê não conta: a anotação só de caracteres invisíveis é "em branco" pela regra do domínio (D.texto)
  assert.match((await a.post('/api/pastas/anotar', { id, texto: '​​​​' }, { usuario: DIRETOR })).corpo.erro, /Anotação: preencha/);
  for (const q of ['busca=a%E2%80%8B', 'busca=%E2%80%AEa', 'etapa=__proto__', 'tese=constructor', 'advogado=905%20OR%201=1', 'parceira=__proto__']) {
    await recusa(a, 400, () => a.get(`/api/pastas/lista?${q}`, { usuario: DIRETOR }), q);
  }
  for (const q of [`id=${id}&secao=__proto__`, `id=${id}&secao=constructor`, `id=${id}&secao=toString`, `id[]=${id}`]) await recusa(a, 400, () => a.get(`/api/pastas/abrir?${q}`, { usuario: DIRETOR }), q);

  // texto enorme: o corpo passa do limite da rota e é recusado inteiro, sem chegar ao módulo
  await recusa(a, 413, () => a.post('/api/pastas/anotar', { id, texto: 'x'.repeat(300000) }, { usuario: DIRETOR }), 'anotação de 300 mil caracteres');
  // PDF acima de 10 MB: o corpo cabe no limite da rota de envio, e o domínio recusa o arquivo
  const grande = Buffer.concat([PDF_BYTES, Buffer.alloc(10 * 1024 * 1024 + 4096, 0x20)]).toString('base64');
  const r = await recusa(a, 413, () => a.post('/api/pastas/enviar', { id, categoria: 'Protocolos', nome: 'grande.pdf', base64: grande }, { usuario: DIRETOR }), 'PDF de 10 MB e pouco');
  assert.match(r.erro, /passa de 10 MB/);
  await recusa(a, 413, () => a.post('/api/pastas/enviar', { id, categoria: 'Protocolos', nome: 'enorme.pdf', base64: 'A'.repeat(15_000_000) }, { usuario: DIRETOR }), 'corpo acima do limite da rota');
  // nome de arquivo com caminho: vira nome simples (sem barra), dentro da pasta deste caso
  const ok = await a.post('/api/pastas/enviar', { id, categoria: 'Protocolos', nome: '../../Financeiro/folha.pdf', base64: PDF }, { usuario: DIRETOR });
  assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
  assert.ok(!/[\\/]/.test(ok.corpo.arquivo.nome), ok.corpo.arquivo.nome);
  assert.deepEqual((await aberta(a, id, DIRETOR, 'documentos')).arquivos.map((x) => [x.categoria, x.arquivos.map((f) => f.nome)]), [['Protocolos', [ok.corpo.arquivo.nome]]]);
});

// O que mudou no banco, no Bitrix24 de mentira e no negócio do caso — sem contar a chamada que falhou (não gravou nada) e a
// preparação da pasta do caso no Drive (achar ou criar a pasta é refeito igual na próxima tentativa).
const rastro = (a, ids) => JSON.stringify({
  banco: ['eventos', 'auditoria', 'prazos', 'ia_mensagens'].map((n) => a.db.get(`SELECT COUNT(*) AS n FROM ${n}${n === 'auditoria' ? " WHERE acao <> 'arquivo.baixado'" : ''}`).n),
  bitrix: a.f.chamadas.filter((c) => !c.falha && /\.(add|update|delete|complete|uploadfile)$/.test(c.metodo) && !(c.metodo === 'crm.deal.update' && Object.keys(c.params.fields || {}).every((k) => k === dx('PASTA')))).length,
  comentarios: a.f.comentarios.size, arquivos: [...a.f.arquivos.values()].filter((f) => f.TYPE !== 'folder').length, negocios: a.f.negocios.size,
  casos: ids.map((id) => (({ [dx('PASTA')]: _p, DATE_MODIFY: _m, ...resto }) => resto)(bruto(a, id))),
});

test('Bitrix24 falhando no meio da ação: erro claro, nada gravado pela metade — e a mesma ação passa quando ele volta', async (t) => {
  const a = await cena(t);
  const id = pasta(a), ch = chamado(a, id), conferencia = pasta(a, { etapa: 'Com o advogado · conferência' });
  const casos = [
    ['crm.deal.update', '/api/pastas/transicao', { id, acao: 'movimentar', dados: { fase: 'Citação', detalhe: 'Carta de citação expedida.' } }],
    ['crm.deal.update', '/api/pastas/transicao', { id: conferencia, acao: 'aceitar-pasta', dados: {} }],
    ['disk.folder.uploadfile', '/api/pastas/enviar', { id, categoria: 'Peças do escritório', nome: 'peca.pdf', base64: PDF }],
    ['crm.timeline.comment.add', '/api/pastas/chamado-responder', { id, chamado: ch, texto: 'A decisão deve sair nesta semana.' }],
    ['crm.deal.add', '/api/pastas/diligencia-nova', { id, titulo: 'Comprovante de renda', pedido: 'Envie o comprovante de renda atualizado.', itens: ['Comprovante'], vence: '2026-12-21' }],
    ['crm.deal.get', '/api/pastas/prazo-novo', { id, tipo: 'Réplica', dataInterna: '2026-12-18' }],
  ];
  for (const [metodo, rota, corpo] of casos) {
    const rotulo = `${rota} com ${metodo} falhando`, antes = rastro(a, [id, ch, conferencia]);
    a.f.falhar(metodo, 1);
    const { r } = await calado(() => a.post(rota, corpo, { usuario: BEATRIZ }));
    assert.equal(r.status, 502, `${rotulo}: ${JSON.stringify(r.corpo)}`);
    assert.match(r.corpo.erro, /Bitrix24 não respondeu/, rotulo);
    assert.equal(rastro(a, [id, ch, conferencia]), antes, `${rotulo}: ficou alguma coisa pela metade`);
    // de novo, com o Bitrix24 de volta: nada ficou preso (nem a trava de uma ação por vez no caso)
    const s = await a.post(rota, corpo, { usuario: BEATRIZ });
    assert.equal(s.status, 200, `${rotulo}, na segunda tentativa: ${JSON.stringify(s.corpo)}`);
  }
  naEtapa(a, conferencia, 'Aprovada · em elaboração');
  assert.equal(a.db.all('SELECT id FROM prazos WHERE caso_id = ?', conferencia).length, 1, 'o aceite que falhou não deixou prazo; o que passou criou um');
  // a leitura também: a pasta não abre pela metade, diz que o Bitrix24 não respondeu
  a.f.falhar('crm.timeline.comment.list', 1);
  const { r: lida } = await calado(() => abrir(a, id, BEATRIZ, 'historico'));
  assert.deepEqual([lida.status, /Bitrix24 não respondeu/.test(lida.corpo.erro)], [502, true]);
});

test('clique duplo: a mesma ação enviada duas vezes ao mesmo tempo passa uma vez só', async (t) => {
  const a = await cena(t);
  const id = pasta(a, { etapa: 'Com o advogado · conferência' }), aceita = pasta(a, { etapa: 'Aguardando anuência do cliente', advogado: 0, ANURESP: 'Sem resposta' });
  const dois = (fazer) => Promise.all([fazer(), fazer()]).then((rs) => rs.map((r) => r.status).sort());
  assert.deepEqual(await dois(() => transita(a, BEATRIZ, id, 'aceitar-pasta', {})), [200, 409]);
  naEtapa(a, id, 'Aprovada · em elaboração');
  assert.equal(a.db.all('SELECT id FROM prazos WHERE caso_id = ?', id).length, 1, 'um prazo só');
  assert.equal(auditoriaDe(a, 'casos.aceitar-pasta').length, 1, 'uma auditoria só');
  assert.deepEqual(await dois(() => transita(a, COORD_ADM, aceita, 'anuencia-sim', { como: 'A cliente confirmou por telefone à coordenação.' })), [200, 409]);
  assert.equal(auditoriaDe(a, 'casos.anuencia-sim').length, 1);
});

test('perto da meia-noite: a conferência prevê o limite pelo dia de Brasília, e o aceite grava esse mesmo dia', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2026-12-15T02:30:00.000Z') });      // 23h30 de segunda-feira, 14/12, em Brasília
  const id = pasta(a, { etapa: 'Com o advogado · conferência' });
  const p = await aberta(a, id, BEATRIZ, 'conferir');
  assert.equal(p.apoio.limitePrevisto, R.somaUteis('2026-12-14', 5));
  await transitou(a, BEATRIZ, id, 'aceitar-pasta', {}, 'Aprovada · em elaboração');
  assert.equal(bruto(a, id)[dx('LIMPROT')].slice(0, 10), p.apoio.limitePrevisto);
  assert.equal(a.db.get('SELECT inicio FROM prazos WHERE caso_id = ?', id).inicio, '2026-12-14');
});

test('marcação HTML e marcas de direção: a anotação, a resposta e a diligência guardam o texto como foi escrito, sem as marcas de direção', async (t) => {
  const a = await cena(t);
  const id = pasta(a), ch = chamado(a, id);
  const xss = '<img src=x onerror=alert(1)> "><script>alert(1)</script>';
  assert.equal((await a.post('/api/pastas/anotar', { id, texto: `${xss} ‮fdp.exe` }, { usuario: BEATRIZ })).status, 200);
  assert.deepEqual((await aberta(a, id, BEATRIZ, 'anotacoes')).anotacoes.map((x) => x.texto), [`${xss} fdp.exe`]);
  assert.equal((await a.post('/api/pastas/chamado-responder', { id, chamado: ch, texto: `${xss} ⁦ok⁩` }, { usuario: BEATRIZ })).status, 200);
  assert.ok(comentariosDe(a, ch).includes(`${D.MARCA_DEXSATA} ${xss} ok`), 'a parceira recebe o texto sem as marcas de direção');
  const r = await a.post('/api/pastas/diligencia-nova', { id, titulo: `${xss}‮`, pedido: `Envie o documento. ${xss}`, itens: [xss], vence: '2026-12-21' }, { usuario: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(bruto(a, r.corpo.diligencia).TITLE, xss);
});

test('conferência: os dias até o protocolo vêm marcados como padrão enquanto a diretoria não os grava, e a defesa que vence antes é apontada', async (t) => {
  const a = await cena(t);
  const id = pasta(a, { etapa: 'Com o advogado · conferência' });
  const perto = pasta(a, { etapa: 'Com o advogado · conferência', cliente: '', tese: 'Defesa da empresa', PRZDEFESA: '2026-12-15' });
  const longe = pasta(a, { etapa: 'Com o advogado · conferência', cliente: '', tese: 'Defesa da empresa', PRZDEFESA: '2027-01-29' });
  const previsao = async (caso) => { const x = (await aberta(a, caso, BEATRIZ, 'conferir')).apoio; return [x.diasProtocolo, x.diasDefinido, x.limitePrevisto, x.pelaDefesa]; };
  assert.deepEqual(await previsao(id), [5, false, R.somaUteis(HOJE, 5), false]);
  assert.deepEqual(await previsao(perto), [5, false, '2026-12-15', true]);
  assert.deepEqual(await previsao(longe), [5, false, R.somaUteis(HOJE, 5), false]);
  a.db.run("INSERT INTO config (k, v) VALUES ('dias_protocolo', '5')");
  assert.deepEqual(await previsao(id), [5, true, R.somaUteis(HOJE, 5), false], 'gravado pela diretoria, mesmo igual ao padrão, deixa de ser marcado');
});

test('IA Caroline: a resposta fica registrada na conversa, e a resposta da rota diz que ela não foi enviada ao cliente', async (t) => {
  const a = await cena(t);
  const id = pasta(a), c = conversa(a, id, { estado: 'humano', assumidaPor: BEATRIZ });
  const r = await a.post('/api/pastas/ia-responder', { id, conversa: c, texto: 'Bom dia! A réplica sai nesta semana.' }, { usuario: BEATRIZ });
  assert.deepEqual([r.status, r.corpo.ok, r.corpo.enviada], [200, true, false]);
  const ultima = a.db.all('SELECT de, texto FROM ia_mensagens WHERE conversa_id = ? ORDER BY id', c).pop();
  assert.deepEqual({ ...ultima }, { de: 'humano', texto: 'Bom dia! A réplica sai nesta semana.' });
});
