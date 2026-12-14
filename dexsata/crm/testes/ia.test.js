'use strict';
// Módulo "ia" (crm/modulos/ia.js): #ia (fila de conversas, conversa aberta, pedidos aguardando anuência) e #simulacao.
// Quem entra em cada rota, o que cada perfil vê, a validação da entrada, o caminho feliz de cada ação conferido no Bitrix24
// de mentira e no banco, e cada recusa sem gravar nada.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar, USUARIOS } = require('./apoio');
const D = require('../dominio');
const R = require('../../lib/regras');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HORA = 3600000;
const FUNIL = 'Indicações', ETAPA = 'Aguardando anuência do cliente';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const TELA = ['advogado', 'coord_adm', 'coord_tecnico', 'diretor'], ANUENCIA = ['coord_adm', 'coord_tecnico', 'diretor'];
const TITULO_AVISO = 'Aviso à parceira: cliente sem anuência';
const ha = (horas) => new Date(Date.parse(AGORA) - horas * HORA).toISOString();
const dx = (c) => `UF_CRM_DX_${c}`;

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['ia'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
// Cala o console.error enquanto roda o que se espera que registre erro.
async function calado(fazer) {
  const original = console.error, linhas = [];
  console.error = (...a) => { linhas.push(a.map(String).join(' ')); };
  try { return { r: await fazer(), linhas }; } finally { console.error = original; }
}

// Um pedido no funil Indicações. msg1Ha: há quantas horas a mensagem 1 saiu (sem ele, ainda não saiu).
function pedido(a, o = {}) {
  const { etapa = ETAPA, funil = FUNIL, empresa = 'Crédito Justo Assessoria', cliente = 'João P. Lima', telefone = '51999990000', tese = 'Revisão de empréstimos',
    numero = 'SOL-2026-0986', msg1Ha, lembretes, enviadoHa = 80, advogado, respondeuHa } = o;
  const contato = cliente ? a.f.contato({ nome: cliente, telefone: telefone || undefined }) : undefined;
  return a.f.novo(funil, etapa, {
    TITLE: `${cliente || 'Sem cliente'} — ${tese}`, COMPANY_ID: empresa ? a.empresas[empresa] : undefined, CONTACT_ID: contato, DATE_CREATE: ha(enviadoHa + 1),
    NUMERO: numero, TESE: tese, ENVEM: ha(enviadoHa),
    ...(funil === FUNIL ? { ANURESP: etapa === 'Cliente respondeu NÃO' ? 'NÃO' : 'Sem resposta' } : {}), ...(respondeuHa === undefined ? {} : { ANUEM: ha(respondeuHa) }),
    ...(msg1Ha === undefined ? {} : { MSG1EM: ha(msg1Ha) }), ...(lembretes === undefined ? {} : { LEMBRETES: lembretes }), ...(advogado ? { ADVOGADO: String(advogado) } : {}),
  });
}
// Uma conversa direto no banco (é o que a integração do WhatsApp gravaria). mensagens: [de, texto, há quantas horas].
function conversa(a, o = {}) {
  const { casoId = null, ia = 'caroline', cliente = 'Cliente', telefone = '5551999990000', estado = 'ativa', aguardaHa, assumidaPor, mexidaHa = 1, mensagens = [['cliente', 'Olá', mexidaHa]] } = o;
  const quem = assumidaPor ? USUARIOS.find((u) => u.id === String(assumidaPor)) : null;
  const id = a.db.ins('ia_conversas', {
    caso_id: casoId, ia, cliente, telefone, estado, aguarda_desde: aguardaHa === undefined ? null : ha(aguardaHa),
    assumida_por_id: quem ? quem.id : null, assumida_por_nome: quem ? quem.nome : null, assumida_em: quem ? ha(mexidaHa) : null, atualizado_em: ha(mexidaHa),
  });
  for (const [de, texto, horas] of mensagens) a.db.ins('ia_mensagens', { conversa_id: id, de, texto, quando: ha(horas) });
  return id;
}
const prazoDe = (a, casoId, advogado) => a.db.ins('prazos', { caso_id: casoId, funil: FUNIL, tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', advogado_id: String(advogado), advogado_nome: 'Advogado', status: 'aberto', criado_em: AGORA });

// O que uma recusa não pode mexer: gravações no Bitrix24 de mentira e as tabelas que o módulo alcança.
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a),
  eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: a.db.get('SELECT COUNT(*) AS n FROM auditoria').n,
  mensagens: a.db.get('SELECT COUNT(*) AS n FROM ia_mensagens').n, conversas: a.db.all('SELECT id, estado, assumida_por_id, atualizado_em FROM ia_conversas ORDER BY id'),
});
const bruto = (a, id) => a.f.negocios.get(id);
const comentariosDe = (a, id) => [...a.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id)).map((c) => c.COMMENT);
const eventosDe = (a, id) => a.db.all('SELECT tipo, titulo, texto, quem_id, quem_nome, quando FROM eventos WHERE caso_id = ? ORDER BY id', id);
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao);
const etapaDe = (a, id) => bruto(a, id).STAGE_ID;

const POSTS = [
  ['/api/ia/assumir', { id: 1 }], ['/api/ia/devolver', { id: 1 }], ['/api/ia/responder', { id: 1, texto: 'Bom dia!' }],
  ['/api/ia/msg1-enviada', { id: 1, envios: 0 }], ['/api/ia/avisar-parceira', { id: 1, texto: 'Por favor, falem com o cliente.' }], ['/api/ia/resposta-cliente', { id: 1, resposta: 'nao', como: '' }],
];
const GETS = ['/api/ia/painel', '/api/ia/mensagem1?id=1', '/api/ia/simulacao'];

// ---------- quem entra ----------

test('as rotas do módulo declaram quem entra: a tela para diretoria, coordenações e advogado; a anuência só para quem a tabela de transições deixa', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/ia/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  const perfis = (chave) => [...regras[chave].perfis].sort();
  assert.deepEqual(Object.keys(regras).sort(), [
    'GET /api/ia/mensagem1', 'GET /api/ia/painel', 'GET /api/ia/simulacao',
    'POST /api/ia/assumir', 'POST /api/ia/avisar-parceira', 'POST /api/ia/devolver', 'POST /api/ia/msg1-enviada', 'POST /api/ia/responder', 'POST /api/ia/resposta-cliente',
  ]);
  for (const chave of ['GET /api/ia/painel', 'POST /api/ia/assumir', 'POST /api/ia/devolver', 'POST /api/ia/responder']) assert.deepEqual(perfis(chave), TELA, chave);
  for (const chave of ['GET /api/ia/mensagem1', 'POST /api/ia/msg1-enviada', 'POST /api/ia/avisar-parceira', 'POST /api/ia/resposta-cliente']) assert.deepEqual(perfis(chave), ANUENCIA, chave);
  assert.deepEqual(regras['GET /api/ia/simulacao'], { livre: true });
  // O bloco de pedidos aparece para os mesmos perfis que a tabela de transições deixa registrar a resposta do cliente.
  for (const acao of ['anuencia-sim', 'anuencia-nao']) assert.deepEqual([...D.TRANSICOES[FUNIL][acao].quem].sort(), ANUENCIA, acao);
});

test('quem não tem perfil no CRM não entra em nenhuma rota, nem na simulação', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  for (const caminho of GETS) assert.equal((await a.get(caminho, { usuario: SEM_PERFIL })).status, 403, caminho);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, corpo, { usuario: SEM_PERFIL })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

test('financeiro e comercial não entram em #ia nem mexem em conversa ou anuência, mas veem a simulação', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30 }), c = conversa(a, { casoId: id, estado: 'aguarda_humano', aguardaHa: 2 });
  const antes = foto(a);
  for (const usuario of [FINANCEIRO, COMERCIAL]) {
    assert.equal((await a.get('/api/ia/painel', { usuario })).status, 403);
    assert.equal((await a.get(`/api/ia/mensagem1?id=${id}`, { usuario })).status, 403);
    for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id: caminho.includes('msg1') || caminho.includes('parceira') || caminho.includes('resposta') ? id : c }, { usuario })).status, 403, `${usuario} ${caminho}`);
    assert.equal((await a.get('/api/ia/simulacao', { usuario })).status, 200);
  }
  assert.equal(foto(a), antes);
});

test('advogado vê as conversas, mas não os pedidos sem anuência: o painel vem sem o bloco e as rotas da anuência recusam sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30, advogado: BEATRIZ });
  const antes = foto(a);
  const painel = await a.get('/api/ia/painel', { usuario: BEATRIZ });
  assert.equal(painel.status, 200);
  assert.equal(painel.corpo.anuencias, null);
  assert.equal((await a.get(`/api/ia/mensagem1?id=${id}`, { usuario: BEATRIZ })).status, 403);
  assert.equal((await a.post('/api/ia/msg1-enviada', { id, envios: 1 }, { usuario: BEATRIZ })).status, 403);
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: 'Por favor, falem com o cliente.' }, { usuario: BEATRIZ })).status, 403);
  assert.equal((await a.post('/api/ia/resposta-cliente', { id, resposta: 'sim', como: 'Respondeu 1 no WhatsApp.' }, { usuario: BEATRIZ })).status, 403);
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, ETAPA));
});

test('POST sem o cabeçalho X-DX é recusado e não grava nada', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30 }), c = conversa(a, { casoId: id, estado: 'humano', assumidaPor: DIRETOR });
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS) {
    const alvo = caminho.includes('msg1') || caminho.includes('parceira') || caminho.includes('resposta') ? id : c;
    assert.equal((await a.post(caminho, { ...corpo, id: alvo }, { usuario: DIRETOR, semXDX: true })).status, 403, caminho);
  }
  assert.equal(foto(a), antes);
});

// ---------- painel: fila e conversa aberta ----------

test('fila: quem aguarda uma pessoa vem primeiro (o mais antigo antes), depois com a equipe, com a IA e encerradas; a primeira abre sozinha', async (t) => {
  const a = await cena(t);
  const ativa = conversa(a, { cliente: 'Ativa', mexidaHa: 0.5 });
  const espera2 = conversa(a, { cliente: 'Espera há 2h', ia: 'fernanda', estado: 'aguarda_humano', aguardaHa: 2, mexidaHa: 2 });
  const encerrada = conversa(a, { cliente: 'Encerrada', ia: 'fernanda', estado: 'encerrada', mexidaHa: 0.1 });
  const espera5 = conversa(a, { cliente: 'Espera há 5h', estado: 'aguarda_humano', aguardaHa: 5, mexidaHa: 5, mensagens: [['cliente', 'Quero falar com a advogada', 5.1], ['ia', 'Claro! Já avisei a *Dra. Beatriz*.', 5]] });
  const comEquipe = conversa(a, { cliente: 'Com a equipe', estado: 'humano', assumidaPor: COORD_ADM, mexidaHa: 3 });
  const r = await a.get('/api/ia/painel', { usuario: DIRETOR });
  assert.equal(r.status, 200);
  const p = r.corpo;
  assert.deepEqual(p.conversas.map((c) => c.id), [espera5, espera2, comEquipe, ativa, encerrada]);
  assert.deepEqual(p.contagem, { total: 5, ia: { todas: 5, caroline: 3, fernanda: 2 }, estado: { todos: 5, aguarda_humano: 2, humano: 1, ativa: 1, encerrada: 1 } });
  assert.deepEqual(p.filtros, { ia: '', estado: '' });
  assert.equal(p.foraDaFila, 0);
  const primeira = p.conversas[0];
  assert.deepEqual({ ...primeira }, {
    id: espera5, ia: 'caroline', iaNome: 'IA Caroline', cliente: 'Espera há 5h', estado: 'aguarda_humano', aguardaDesde: ha(5), assumidaPorNome: '', minha: false, atualizadoEm: ha(5),
    ultima: { de: 'ia', texto: 'Claro! Já avisei a Dra. Beatriz.', quando: ha(5) },          // a prévia não leva os asteriscos do negrito
  });
  assert.equal(p.conversas[1].iaNome, 'IA Fernanda');
  assert.equal(p.conversas[2].assumidaPorNome, 'Patrícia Rocha');
  // A conversa aberta é a primeira da fila, com todas as mensagens e o que a pessoa pode fazer nela.
  assert.equal(p.aberta.id, espera5);
  assert.equal(p.aberta.telefone, '5551999990000');
  assert.deepEqual(p.aberta.mensagens, [{ de: 'cliente', texto: 'Quero falar com a advogada', quando: ha(5.1) }, { de: 'ia', texto: 'Claro! Já avisei a *Dra. Beatriz*.', quando: ha(5) }]);
  assert.deepEqual(p.aberta.pode, { assumir: true, devolver: false, responder: false });
  assert.equal(p.aberta.caso, null);
});

test('filtros por IA e por estado: cada contagem diz quantas conversas aparecem com aquele filtro, mantendo o outro', async (t) => {
  const a = await cena(t);
  conversa(a, { cliente: 'C ativa' });
  const cEspera = conversa(a, { cliente: 'C espera', estado: 'aguarda_humano', aguardaHa: 1 });
  const fEspera = conversa(a, { cliente: 'F espera', ia: 'fernanda', estado: 'aguarda_humano', aguardaHa: 3 });
  conversa(a, { cliente: 'F encerrada', ia: 'fernanda', estado: 'encerrada' });
  const porIa = (await a.get('/api/ia/painel?ia=fernanda', { usuario: COORD_ADM })).corpo;
  assert.deepEqual(porIa.conversas.map((c) => c.cliente), ['F espera', 'F encerrada']);
  assert.deepEqual(porIa.contagem, { total: 4, ia: { todas: 4, caroline: 2, fernanda: 2 }, estado: { todos: 2, aguarda_humano: 1, humano: 0, ativa: 0, encerrada: 1 } });
  assert.equal(porIa.aberta.id, fEspera);
  const porEstado = (await a.get('/api/ia/painel?estado=aguarda_humano', { usuario: COORD_ADM })).corpo;
  assert.deepEqual(porEstado.conversas.map((c) => c.id), [fEspera, cEspera]);
  assert.deepEqual(porEstado.contagem.ia, { todas: 2, caroline: 1, fernanda: 1 });
  const osDois = (await a.get('/api/ia/painel?ia=caroline&estado=humano', { usuario: COORD_ADM })).corpo;
  assert.deepEqual(osDois.conversas, []);
  assert.equal(osDois.aberta, null);
  assert.equal(osDois.contagem.total, 4);
  assert.deepEqual(osDois.filtros, { ia: 'caroline', estado: 'humano' });
});

test('painel recusa filtro e conversa fora do formato (400); conversa que não existe cai na primeira da fila', async (t) => {
  const a = await cena(t);
  const c = conversa(a, { cliente: 'Única' });
  for (const consulta of ['ia=claudia', 'estado=pausada', 'estado=ativa,humano', 'conversa=abc', 'conversa=-1', 'conversa=1.5', 'conversa=0', 'conversa=1%20OR%201']) {
    assert.equal((await a.get(`/api/ia/painel?${consulta}`, { usuario: DIRETOR })).status, 400, consulta);
  }
  const r = await a.get('/api/ia/painel?conversa=9999', { usuario: DIRETOR });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.aberta.id, c);
});

test('conversa pedida: o que a pessoa pode fazer segue o estado e quem assumiu', async (t) => {
  const a = await cena(t);
  const minha = conversa(a, { cliente: 'Minha', estado: 'humano', assumidaPor: COORD_ADM, mexidaHa: 2 });
  const deOutra = conversa(a, { cliente: 'De outra', estado: 'humano', assumidaPor: BEATRIZ, mexidaHa: 3 });
  const encerrada = conversa(a, { cliente: 'Encerrada', estado: 'encerrada' });
  const abrir = async (id, usuario) => (await a.get(`/api/ia/painel?conversa=${id}`, { usuario })).corpo.aberta;
  const m = await abrir(minha, COORD_ADM);
  assert.deepEqual([m.id, m.minha, m.assumidaPorNome, m.assumidaEm], [minha, true, 'Patrícia Rocha', ha(2)]);
  assert.deepEqual(m.pode, { assumir: false, devolver: true, responder: true });
  // A coordenação devolve a conversa que está com outra pessoa, mas só quem assumiu responde.
  assert.deepEqual((await abrir(deOutra, COORD_ADM)).pode, { assumir: false, devolver: true, responder: false });
  assert.deepEqual((await abrir(deOutra, BEATRIZ)).pode, { assumir: false, devolver: true, responder: true });
  assert.deepEqual((await abrir(encerrada, DIRETOR)).pode, { assumir: false, devolver: false, responder: false });
});

test('advogado só vê as conversas dos casos dele (ou as que assumiu); a de outro caso não abre nem pelo endereço', async (t) => {
  const a = await cena(t);
  const meuCaso = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado', numero: 'SOL-2026-0674', advogado: BEATRIZ });
  const casoAlheio = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Lia F. Couto', numero: 'SOL-2026-0700', advogado: RENATA });
  prazoDe(a, meuCaso, BEATRIZ);
  prazoDe(a, casoAlheio, RENATA);
  const minha = conversa(a, { casoId: meuCaso, cliente: 'Ana C. Prado', estado: 'aguarda_humano', aguardaHa: 3 });
  const alheia = conversa(a, { casoId: casoAlheio, cliente: 'Lia F. Couto', estado: 'aguarda_humano', aguardaHa: 9 });
  const assumida = conversa(a, { casoId: casoAlheio, cliente: 'Lia F. Couto (outra)', estado: 'humano', assumidaPor: BEATRIZ });
  const p = (await a.get(`/api/ia/painel?conversa=${alheia}`, { usuario: BEATRIZ })).corpo;
  assert.deepEqual(p.conversas.map((c) => c.id), [minha, assumida]);
  assert.equal(p.contagem.total, 2);
  assert.equal(p.aberta.id, minha);
  assert.deepEqual(p.aberta.caso, { id: meuCaso, numero: 'SOL-2026-0674', funil: FUNIL, etapa: 'Protocolada · processo ativo', advogado: 'Dra. Beatriz Lopes' });
  // A conversa que ela assumiu é de um caso de outra advogada: abre, mas sem o atalho para a pasta.
  const outra = (await a.get(`/api/ia/painel?conversa=${assumida}`, { usuario: BEATRIZ })).corpo.aberta;
  assert.equal(outra.id, assumida);
  assert.equal(outra.caso, null);
  // Nas ações, a conversa alheia não existe para ela.
  const antes = foto(a);
  assert.equal((await a.post('/api/ia/assumir', { id: alheia }, { usuario: BEATRIZ })).status, 404);
  assert.equal((await a.post('/api/ia/responder', { id: alheia, texto: 'Olá' }, { usuario: BEATRIZ })).status, 404);
  assert.equal((await a.post('/api/ia/devolver', { id: alheia }, { usuario: BEATRIZ })).status, 404);
  assert.equal(foto(a), antes);
  // A diretoria vê as três.
  assert.equal((await a.get('/api/ia/painel', { usuario: DIRETOR })).corpo.contagem.total, 3);
});

// Páginas 13, 19 e 24: a advogada conversa com o cliente da pasta dela. A pasta que acabou de chegar (Carla M. Ribeiro, cenário
// A da página 24, distribuída hoje à Dra. Beatriz) ainda não tem prazo: a conversa entra na fila pelo dono do caso no Bitrix24.
test('advogada: a conversa do caso em que ela é a responsável no Bitrix24 entra na fila antes do primeiro prazo; a do caso de outra advogada não', async (t) => {
  const a = await cena(t);
  const daBeatriz = pedido(a, { etapa: 'Com o advogado · conferência', cliente: 'Carla M. Ribeiro', numero: 'SOL-2026-0981', advogado: BEATRIZ, msg1Ha: 30, respondeuHa: 29 });
  const daRenata = pedido(a, { etapa: 'Com o advogado · conferência', cliente: 'Lia F. Couto', numero: 'SOL-2026-0982', advogado: RENATA, msg1Ha: 30, respondeuHa: 29 });
  const trabDaRenata = pedido(a, { funil: 'Trabalhista', etapa: 'Pasta com a advogada', empresa: '', cliente: 'Marcos A. Silva', tese: 'Trabalhista', numero: 'TRB-2026-0015', advogado: RENATA });
  const semDono = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Bruno C. Viana', numero: 'SOL-2026-0983', msg1Ha: 40, respondeuHa: 39 });
  const carla = conversa(a, { casoId: daBeatriz, cliente: 'Carla M. Ribeiro', mexidaHa: 2 });
  const lia = conversa(a, { casoId: daRenata, cliente: 'Lia F. Couto', estado: 'aguarda_humano', aguardaHa: 1 });
  const marcos = conversa(a, { casoId: trabDaRenata, ia: 'fernanda', cliente: 'Marcos A. Silva', mexidaHa: 3 });
  const bruno = conversa(a, { casoId: semDono, cliente: 'Bruno C. Viana', mexidaHa: 4 });

  const pB = (await a.get('/api/ia/painel', { usuario: BEATRIZ })).corpo;
  assert.deepEqual([pB.contagem.total, pB.conversas.map((c) => c.id)], [1, [carla]]);
  assert.equal(pB.aberta.id, carla);
  assert.deepEqual(pB.aberta.caso, { id: daBeatriz, numero: 'SOL-2026-0981', funil: FUNIL, etapa: 'Com o advogado · conferência', advogado: 'Dra. Beatriz Lopes' });
  assert.doesNotMatch(JSON.stringify(pB), /Lia F\. Couto|Marcos A\. Silva|Bruno C\. Viana/);
  const pR = (await a.get('/api/ia/painel', { usuario: RENATA })).corpo;
  assert.deepEqual(pR.conversas.map((c) => c.id).sort((x, y) => x - y), [lia, marcos].sort((x, y) => x - y));
  assert.doesNotMatch(JSON.stringify(pR), /Carla M\. Ribeiro|Bruno C\. Viana/);

  // A da outra advogada não abre pelo endereço nem nas ações; a dela, sim.
  for (const id of [lia, marcos, bruno]) assert.notEqual((await a.get(`/api/ia/painel?conversa=${id}`, { usuario: BEATRIZ })).corpo.aberta.id, id);
  const antes = foto(a);
  for (const id of [lia, marcos, bruno]) {
    assert.equal((await a.post('/api/ia/assumir', { id }, { usuario: BEATRIZ })).status, 404, `assumir ${id}`);
    assert.equal((await a.post('/api/ia/responder', { id, texto: 'Olá' }, { usuario: BEATRIZ })).status, 404, `responder ${id}`);
    assert.equal((await a.post('/api/ia/devolver', { id }, { usuario: BEATRIZ })).status, 404, `devolver ${id}`);
  }
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/ia/assumir', { id: carla }, { usuario: BEATRIZ })).status, 200);
  assert.equal((await a.post('/api/ia/responder', { id: carla, texto: 'Olá, Carla! Sou a Dra. Beatriz.' }, { usuario: BEATRIZ })).status, 200);
  assert.equal((await a.post('/api/ia/devolver', { id: carla }, { usuario: BEATRIZ })).status, 200);
  assert.equal((await a.post('/api/ia/assumir', { id: marcos }, { usuario: RENATA })).status, 200);

  // Uma leitura por funil, só dos casos dela, e só quando há conversa que o banco não liga a ela; a coordenação não lê nada a mais.
  const pelaDona = async (x, usuario) => {
    const antes = x.f.chamadas.length;
    assert.equal((await x.get('/api/ia/painel', { usuario })).status, 200);
    return x.f.chamadas.slice(antes).filter((c) => c.metodo === 'crm.deal.list' && JSON.stringify(c.params).includes(dx('ADVOGADO'))).map((c) => c.params.filter[dx('ADVOGADO')]);
  };
  assert.deepEqual(await pelaDona(a, BEATRIZ), [String(BEATRIZ), String(BEATRIZ)]);
  assert.deepEqual(await pelaDona(a, COORD_TEC), []);
  // Quando o banco já liga a ela todas as conversas que existem (prazo dela no caso), nada é lido a mais.
  const b = await cena(t), comPrazo = pedido(b, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado', advogado: BEATRIZ });
  prazoDe(b, comPrazo, BEATRIZ);
  const ana = conversa(b, { casoId: comPrazo, cliente: 'Ana C. Prado' });
  assert.deepEqual(await pelaDona(b, BEATRIZ), []);
  assert.deepEqual((await b.get('/api/ia/painel', { usuario: BEATRIZ })).corpo.conversas.map((c) => c.id), [ana]);
});

test('a conversa aberta traz o caso (número, funil e etapa) para o atalho da pasta, também no funil Trabalhista', async (t) => {
  const a = await cena(t);
  const lead = pedido(a, { funil: 'Trabalhista', etapa: 'Em qualificação', empresa: '', cliente: 'Juliana A. Neves', tese: 'Trabalhista', numero: 'TRB-2026-0015' });
  const c = conversa(a, { casoId: lead, ia: 'fernanda', cliente: 'Juliana A. Neves', estado: 'aguarda_humano', aguardaHa: 2 });
  const orfa = conversa(a, { casoId: 987654, cliente: 'Caso apagado' });
  const aberta = (await a.get(`/api/ia/painel?conversa=${c}`, { usuario: COORD_TEC })).corpo.aberta;
  assert.deepEqual(aberta.caso, { id: lead, numero: 'TRB-2026-0015', funil: 'Trabalhista', etapa: 'Em qualificação', advogado: '' });
  // Caso que não existe mais no Bitrix24: a conversa abre do mesmo jeito.
  const semCaso = (await a.get(`/api/ia/painel?conversa=${orfa}`, { usuario: COORD_TEC })).corpo.aberta;
  assert.deepEqual([semCaso.id, semCaso.caso], [orfa, null]);
});

test('CRM sem conversa e sem pedido: o painel vem vazio, com a régua dos parâmetros do escritório', async (t) => {
  const a = await cena(t);
  const r = await a.get('/api/ia/painel', { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, {
    filtros: { ia: '', estado: '' },
    contagem: { total: 0, ia: { todas: 0, caroline: 0, fernanda: 0 }, estado: { todos: 0, aguarda_humano: 0, humano: 0, ativa: 0, encerrada: 0 } },
    conversas: [], foraDaFila: 0, aberta: null,
    anuencias: { avisoH: 72, lembretesH: [24, 48], itens: [] },
  });
});

// ---------- painel: pedidos aguardando anuência ----------

test('pedidos aguardando anuência: os da etapa e, por último, os que responderam NÃO (pendentes até o esclarecimento), com horas de espera, lembretes, próximo passo e a conversa do pedido', async (t) => {
  const a = await cena(t);
  const joao = pedido(a, { msg1Ha: 72.5, lembretes: 2 });
  const bruno = pedido(a, { cliente: 'Bruno C. Viana', empresa: 'Revisa Mais Consultoria', tese: 'Revisão de veículos', numero: 'SOL-2026-0902', msg1Ha: 26, lembretes: 1 });
  const nova = pedido(a, { cliente: 'Helena R. Duarte', empresa: 'Revisa Mais Consultoria', numero: 'SOL-2026-0990', enviadoHa: 3.2 });
  const atrasada = pedido(a, { cliente: 'Caio S. Nunes', numero: 'SOL-2026-0991', msg1Ha: 30, lembretes: 0 });
  pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Vitória N. Lacerda', numero: 'SOL-2026-0905', msg1Ha: 40 });
  const lia = pedido(a, { etapa: 'Cliente respondeu NÃO', cliente: 'Lia S. Prates', numero: 'SOL-2026-0910', msg1Ha: 60, respondeuHa: 20 });
  pedido(a, { etapa: 'Cancelada', cliente: 'Rui A. Teles', numero: 'SOL-2026-0911', msg1Ha: 300 });
  const cJoao = conversa(a, { casoId: joao, cliente: 'João P. Lima', estado: 'ativa' });
  const p = (await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias;
  assert.deepEqual([p.avisoH, p.lembretesH], [72, [24, 48]]);
  // Primeiro o pedido que nem recebeu a mensagem 1; depois, quem espera há mais tempo; o NÃO, que aguarda o esclarecimento, por último.
  assert.deepEqual(p.itens.map((i) => i.id), [nova, joao, atrasada, bruno, lia]);
  const [iNova, iJoao, iAtrasada, iBruno, iLia] = p.itens;
  assert.deepEqual(iJoao, {
    id: joao, numero: 'SOL-2026-0986', cliente: 'João P. Lima', parceira: 'Crédito Justo Assessoria', tese: 'Revisão de empréstimos', nao: false, respondeuEm: '',
    msg1Em: ha(72.5), lembretes: 2, horas: 72, avisadaEm: '', conversa: { id: cJoao, estado: 'ativa' }, tom: 'vermelho', proximo: 'avisar a parceira', aviso: iJoao.aviso,
  });
  // O NÃO não encerra o pedido (contrato, seção 4): ele fica no bloco, com a hora da resposta, e o aviso à parceira pede que ela converse com o cliente.
  assert.deepEqual([iLia.nao, Date.parse(iLia.respondeuEm), iLia.msg1Em, iLia.horas, iLia.tom, iLia.proximo, iLia.parceira, iLia.conversa],
    [true, Date.parse(ha(20)), ha(60), 60, 'vermelho', 'aguardar o esclarecimento do cliente', 'Crédito Justo Assessoria', null]);
  assert.match(iLia.aviso, /^Olá! O cliente Lia S\. Prates \(SOL-2026-0910\) respondeu NÃO à mensagem de confirmação do escritório\..*o pedido segue pendente até ser esclarecido ou cancelado por vocês\.$/);
  assert.ok([iNova, iJoao, iAtrasada, iBruno].every((i) => i.nao === false && i.respondeuEm === ''));
  assert.match(iJoao.aviso, /João P\. Lima \(SOL-2026-0986\).*há 72h/);
  assert.deepEqual([iBruno.horas, iBruno.lembretes, iBruno.tom, iBruno.proximo, iBruno.conversa, iBruno.parceira], [26, 1, 'laranja', 'lembrete 2 às 48h', null, 'Revisa Mais Consultoria']);
  assert.deepEqual([iAtrasada.horas, iAtrasada.proximo], [30, 'enviar o lembrete 1']);
  // Sem mensagem 1, as horas contam desde que o pedido chegou.
  assert.deepEqual([iNova.msg1Em, iNova.horas, iNova.tom, iNova.proximo], ['', 3, 'vermelho', 'enviar a mensagem 1']);
});

test('a régua segue o parâmetro anuencia_aviso_h: com 36h o lembrete de 48h some e o aviso à parceira chega antes', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30, lembretes: 1 });
  const semParceira = pedido(a, { cliente: 'Helena R. Duarte', empresa: '', numero: 'SOL-2026-0990', msg1Ha: 80, lembretes: 2 });
  let p = (await a.get('/api/ia/painel', { usuario: DIRETOR })).corpo.anuencias;
  assert.deepEqual(p.itens.map((i) => [i.id, i.proximo, i.tom]), [[semParceira, 'aguardar a resposta do cliente', 'vermelho'], [id, 'lembrete 2 às 48h', 'laranja']]);
  assert.deepEqual([p.itens[0].parceira, p.itens[0].aviso], ['', '']);
  a.db.run("INSERT INTO config (k, v) VALUES ('anuencia_aviso_h', '36') ON CONFLICT(k) DO UPDATE SET v = excluded.v");
  p = (await a.get('/api/ia/painel', { usuario: DIRETOR })).corpo.anuencias;
  assert.deepEqual([p.avisoH, p.lembretesH], [36, [24]]);
  assert.deepEqual(p.itens.find((i) => i.id === id).proximo, 'aviso à parceira às 36h');
});

test('rápida e sem efeito: o painel não faz chamada por pedido (o dobro de pedidos custa as mesmas chamadas) e GET não grava nada', async (t) => {
  const a = await cena(t);
  const encher = (de, ate) => {
    for (let i = de; i < ate; i++) {
      const id = pedido(a, { cliente: `Cliente ${i}`, numero: `SOL-2026-${String(1000 + i)}`, empresa: i % 2 ? 'Revisa Mais Consultoria' : 'Crédito Justo Assessoria', msg1Ha: 10 + i, lembretes: i % 3 });
      conversa(a, { casoId: id, cliente: `Cliente ${i}`, estado: i % 4 === 0 ? 'aguarda_humano' : 'ativa', aguardaHa: i % 4 === 0 ? i + 1 : undefined });
    }
  };
  const medir = async () => {
    await a.get('/api/ia/painel', { usuario: COORD_ADM });                 // a primeira chamada aquece o dicionário e a lista de usuários
    const antes = a.f.chamadas.length, fotoAntes = foto(a);
    const r = await a.get('/api/ia/painel', { usuario: COORD_ADM });
    assert.equal(r.status, 200);
    assert.equal(foto(a), fotoAntes);
    return { chamadas: a.f.chamadas.length - antes, metodos: a.f.chamadas.slice(antes).map((c) => c.metodo), itens: r.corpo.anuencias.itens.length, conversas: r.corpo.conversas.length };
  };
  encher(0, 12);
  const com12 = await medir();
  encher(12, 24);
  const com24 = await medir();
  assert.deepEqual([com12.itens, com12.conversas, com24.itens, com24.conversas], [12, 12, 24, 24]);
  assert.equal(com24.chamadas, com12.chamadas, `12 pedidos: ${com12.metodos.join(', ')} · 24 pedidos: ${com24.metodos.join(', ')}`);
  // Negócios da etapa, contatos e empresas: uma leitura de cada, em lote.
  assert.ok(com24.chamadas <= 3, `chamadas ao Bitrix24 no painel: ${com24.metodos.join(', ')}`);
  // A conversa aberta de um caso que não está no bloco custa uma leitura a mais desse caso (com contato e empresa), e só.
  const fora = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado', numero: 'SOL-2026-0100' });
  const deFora = conversa(a, { casoId: fora, cliente: 'Ana C. Prado' });
  const antes = a.f.chamadas.length;
  assert.equal((await a.get(`/api/ia/painel?conversa=${deFora}`, { usuario: COORD_ADM })).corpo.aberta.caso.numero, 'SOL-2026-0100');
  assert.ok(a.f.chamadas.length - antes <= 6, `com a conversa de outro caso aberta: ${a.f.chamadas.slice(antes).map((c) => c.metodo).join(', ')}`);
  for (const caminho of ['/api/ia/simulacao', `/api/ia/mensagem1?id=${[...a.f.negocios.keys()][0]}`]) {
    const fotoAntes = foto(a);
    assert.equal((await a.get(caminho, { usuario: COORD_ADM })).status, 200, caminho);
    assert.equal(foto(a), fotoAntes, caminho);
  }
});

// ---------- mensagem 1 ----------

test('mensagem 1: o texto do layout com os nomes do pedido, o telefone para o WhatsApp e o que conferir antes de enviar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { cliente: 'Carla M. Ribeiro', empresa: 'Revisa Mais Consultoria', tese: 'Revisão de veículos', numero: 'SOL-2026-0981', telefone: '(51) 99820-1144' });
  const r = await a.get(`/api/ia/mensagem1?id=${id}`, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  const m = r.corpo;
  assert.deepEqual([m.id, m.numero, m.cliente, m.telefone, m.msg1Em, m.lembretes, m.reenvio, m.envios], [id, 'SOL-2026-0981', 'Carla M. Ribeiro', '5551998201144', '', 0, false, 0]);
  const paragrafos = m.texto.split('\n\n');
  assert.equal(paragrafos[0], 'Olá, Carla! Tudo bem?');
  assert.equal(paragrafos[1], 'Meu nome é Caroline, sou a assistente virtual do escritório DEXSATA. 😊');
  assert.equal(paragrafos[2], 'A empresa Revisa Mais Consultoria indicou o seu caso ao nosso escritório para uma *ação judicial de revisão de contrato*.');
  assert.equal(paragrafos[4], '*1 - SIM*\n*2 - NÃO*');
  assert.equal(paragrafos[5], '*ADVOGADOS RESPONSÁVEIS PELO SEU PROCESSO:*');
  // Advogados e telefones não têm cadastro: ficam entre colchetes e a tela manda conferir.
  assert.equal(paragrafos[7], '- [ADVOGADO(A)] – Contato: [TELEFONE]');
  assert.equal(paragrafos[8], '⚠️ *IMPORTANTE – SEGURANÇA:*');
  assert.equal(paragrafos.at(-1), 'Estamos à disposição para auxiliá-lo(a)!');
  assert.equal(paragrafos.length, 13);
  assert.equal(m.conferir.length, 1);
  assert.match(m.conferir[0], /advogados responsáveis/);
});

test('mensagem 1: reenvio, pedido sem parceira, defesa em busca e apreensão e telefone que não dá para reconhecer', async (t) => {
  const a = await cena(t);
  const reenvio = pedido(a, { msg1Ha: 30, lembretes: 1, telefone: '5551999990000' });
  const m1 = (await a.get(`/api/ia/mensagem1?id=${reenvio}`, { usuario: DIRETOR })).corpo;
  assert.deepEqual([m1.reenvio, m1.msg1Em, m1.lembretes, m1.envios, m1.telefone], [true, ha(30), 1, 2, '5551999990000']);
  assert.match(m1.texto, /^Olá, João! Tudo bem\?\n\n/);
  assert.match(m1.texto, /A empresa Crédito Justo Assessoria indicou o seu caso/);
  const semParceira = pedido(a, { cliente: 'Otávio B. Ramos', empresa: '', tese: 'Busca e apreensão', numero: 'SOL-2026-0979', telefone: '9999' });
  const m2 = (await a.get(`/api/ia/mensagem1?id=${semParceira}`, { usuario: COORD_TEC })).corpo;
  assert.equal(m2.telefone, '');
  assert.match(m2.texto, /\n\nO seu caso chegou ao nosso escritório para a sua \*defesa na ação de busca e apreensão\*\.\n\n/);
  assert.equal(m2.conferir.length, 3);
  const outra = pedido(a, { cliente: 'Renato V. Guimarães', tese: 'Outra', numero: 'SOL-2026-0995', telefone: '' });
  const m3 = (await a.get(`/api/ia/mensagem1?id=${outra}`, { usuario: COORD_ADM })).corpo;
  assert.match(m3.texto, /para uma \*ação judicial\*\./);
  assert.ok(m3.conferir.some((c) => c.includes('"Outra"')));
  assert.equal(m3.telefone, '');
});

test('mensagem 1 e as ações da anuência recusam id fora do formato (400), pedido que não existe ou de outro funil (404) e pedido que já saiu da etapa (409), sem gravar', async (t) => {
  const a = await cena(t);
  const distribuido = pedido(a, { etapa: 'Aguardando distribuição', msg1Ha: 40 });
  const lead = pedido(a, { funil: 'Trabalhista', etapa: 'Novo lead', empresa: '', tese: 'Trabalhista', numero: 'TRB-2026-0001' });
  const texto = 'Por favor, falem com o cliente e expliquem a contratação.';
  const antes = foto(a);
  for (const ruim of ['', 'abc', '0', '-3', '1.5', '1e3', ' 12x']) {
    assert.equal((await a.get(`/api/ia/mensagem1?id=${encodeURIComponent(ruim)}`, { usuario: DIRETOR })).status, 400, `mensagem1 ${ruim}`);
  }
  assert.equal((await a.get('/api/ia/mensagem1', { usuario: DIRETOR })).status, 400);
  for (const ruim of [undefined, null, '', 'abc', 0, -1, 1.5, true, [1], { id: 1 }]) {
    assert.equal((await a.post('/api/ia/msg1-enviada', { id: ruim, envios: 0 }, { usuario: DIRETOR })).status, 400, `msg1-enviada ${JSON.stringify(ruim)}`);
    assert.equal((await a.post('/api/ia/avisar-parceira', { id: ruim, texto }, { usuario: DIRETOR })).status, 400, `avisar ${JSON.stringify(ruim)}`);
    assert.equal((await a.post('/api/ia/resposta-cliente', { id: ruim, resposta: 'nao' }, { usuario: DIRETOR })).status, 400, `resposta ${JSON.stringify(ruim)}`);
  }
  for (const [id, status] of [[999999, 404], [lead, 404], [distribuido, 409]]) {
    assert.equal((await a.get(`/api/ia/mensagem1?id=${id}`, { usuario: DIRETOR })).status, status, `mensagem1 ${id}`);
    assert.equal((await a.post('/api/ia/msg1-enviada', { id, envios: 0 }, { usuario: DIRETOR })).status, status, `msg1-enviada ${id}`);
    assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto }, { usuario: DIRETOR })).status, status, `avisar ${id}`);
  }
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, distribuido), a.f.etapa(FUNIL, 'Aguardando distribuição'));
});

// ---------- "Marquei como enviada" ----------

test('marquei como enviada, primeiro envio: grava a hora da mensagem 1 no Bitrix24, o histórico do caso e a auditoria', async (t) => {
  const a = await cena(t);
  const id = pedido(a, {});
  assert.equal(bruto(a, id)[dx('MSG1EM')] || '', '');
  const r = await a.post('/api/ia/msg1-enviada', { id, envios: 0 }, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, msg1Em: AGORA, lembretes: 0, avisos: [] });
  assert.equal(Date.parse(bruto(a, id)[dx('MSG1EM')]), Date.parse(AGORA));
  assert.equal(Number(bruto(a, id)[dx('LEMBRETES')] || 0), 0);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, ETAPA));
  const eventos = eventosDe(a, id);
  assert.equal(eventos.length, 1);
  assert.deepEqual([eventos[0].tipo, eventos[0].titulo, eventos[0].quem_id, eventos[0].quem_nome, eventos[0].quando], ['cliente', 'Mensagem 1 enviada ao cliente (envio manual)', '903', 'Patrícia Rocha', AGORA]);
  assert.match(eventos[0].texto, /WhatsApp do escritório/);
  const auditoria = auditoriaDe(a, 'ia.msg1');
  assert.equal(auditoria.length, 1);
  assert.deepEqual([auditoria[0].quem_id, auditoria[0].alvo, JSON.parse(auditoria[0].detalhe)], ['903', `caso:${id}`, { primeira: true, lembretes: 0 }]);
  // O painel passa a contar as horas desde a mensagem 1.
  const item = (await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens[0];
  assert.deepEqual([item.msg1Em, item.horas, item.proximo], [AGORA, 0, 'lembrete 1 às 24h']);
});

test('marquei como enviada, reenvio: conta um lembrete a mais e não mexe na hora da mensagem 1', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 50, lembretes: 1 });
  const hora = bruto(a, id)[dx('MSG1EM')];
  const r = await a.post('/api/ia/msg1-enviada', { id: String(id), envios: '2' }, { usuario: DIRETOR });          // como vêm do atributo do botão: texto
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, msg1Em: ha(50), lembretes: 2, avisos: [] });
  assert.equal(Number(bruto(a, id)[dx('LEMBRETES')]), 2);
  assert.equal(bruto(a, id)[dx('MSG1EM')], hora);
  assert.equal(eventosDe(a, id)[0].titulo, 'Mensagem 1 reenviada ao cliente (lembrete 2, envio manual)');
  assert.deepEqual(JSON.parse(auditoriaDe(a, 'ia.msg1')[0].detalhe), { primeira: false, lembretes: 2 });
  const item = (await a.get('/api/ia/painel', { usuario: DIRETOR })).corpo.anuencias.itens[0];
  assert.deepEqual([item.lembretes, item.proximo], [2, 'aviso à parceira às 72h']);
});

test('marquei como enviada: se o Bitrix24 recusa a gravação, nada entra no histórico nem na auditoria', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 50, lembretes: 1 });
  const antes = { eventos: eventosDe(a, id).length, auditoria: auditoriaDe(a, 'ia.msg1').length };
  a.f.falhar('crm.deal.update', 5);
  const { r } = await calado(() => a.post('/api/ia/msg1-enviada', { id, envios: 2 }, { usuario: DIRETOR }));
  assert.ok(r.status >= 500, `status ${r.status}`);
  assert.equal(Number(bruto(a, id)[dx('LEMBRETES')]), 1);
  assert.deepEqual({ eventos: eventosDe(a, id).length, auditoria: auditoriaDe(a, 'ia.msg1').length }, antes);
});

test('marquei como enviada: se o histórico falha depois de o Bitrix24 gravar, o envio vale e a pendência volta na resposta e fica na auditoria', async (t) => {
  const a = await cena(t);
  const id = pedido(a, {});
  // O histórico do domínio falha só durante este pedido (os testes do arquivo rodam um de cada vez).
  const original = D.historico.registrar;
  D.historico.registrar = async () => { throw new Error('banco indisponível'); };
  let r, linhas;
  try { ({ r, linhas } = await calado(() => a.post('/api/ia/msg1-enviada', { id, envios: 0 }, { usuario: COORD_ADM }))); } finally { D.historico.registrar = original; }
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, msg1Em: AGORA, lembretes: 0, avisos: ['O registro no histórico do caso não foi gravado.'] });
  assert.equal(Date.parse(bruto(a, id)[dx('MSG1EM')]), Date.parse(AGORA));
  assert.deepEqual(JSON.parse(auditoriaDe(a, 'ia.msg1')[0].detalhe), { primeira: true, lembretes: 0, semHistorico: true });
  assert.ok(linhas.some((l) => l.includes(`histórico da mensagem 1 do caso ${id}`)), linhas.join(' | '));
  assert.deepEqual(eventosDe(a, id), []);
  // O pedido continua contando o envio: o próximo passo já é o lembrete.
  assert.equal((await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens[0].proximo, 'lembrete 1 às 24h');
});

test('marquei como enviada não conta em dobro: a tela diz quantos envios mostrava e, se outra pessoa registrou um nesse meio-tempo, é recusado (409) sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 50, lembretes: 1 });
  const m = (await a.get(`/api/ia/mensagem1?id=${id}`, { usuario: COORD_ADM })).corpo;
  assert.equal(m.envios, 2);
  // A diretoria registra o lembrete 2 enquanto a coordenação ainda está com a mensagem aberta.
  assert.equal((await a.post('/api/ia/msg1-enviada', { id, envios: m.envios }, { usuario: DIRETOR })).status, 200);
  const antes = foto(a);
  const r = await a.post('/api/ia/msg1-enviada', { id, envios: m.envios }, { usuario: COORD_ADM });
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /Outra pessoa registrou um envio/);
  for (const envios of [undefined, null, '', 'dois', -1, 1.5, true, [2], { n: 2 }, 12345]) {
    assert.equal((await a.post('/api/ia/msg1-enviada', { id, envios }, { usuario: COORD_ADM })).status, 400, String(JSON.stringify(envios)));
  }
  assert.equal(foto(a), antes);
  assert.equal(Number(bruto(a, id)[dx('LEMBRETES')]), 2);
  // Com a tela atualizada, o registro entra.
  const depois = await a.post('/api/ia/msg1-enviada', { id, envios: 3 }, { usuario: COORD_ADM });
  assert.deepEqual([depois.status, depois.corpo.lembretes], [200, 3]);
});

test('marquei como enviada, duas pessoas no mesmo instante: só um registro entra; o outro é recusado (409) e a fila do pedido segue livre', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30 }), outro = pedido(a, { numero: 'SOL-2026-0990', cliente: 'Bruno C. Viana', msg1Ha: 30 });
  // O Bitrix24 de mentira responde na hora e um pedido nunca cruzaria com o outro: aqui a leitura do caso demora um pouco
  // depois de feita, como na rede de verdade, para os dois pedidos lerem o mesmo estado antes de qualquer gravação.
  const original = D.casoPorId;
  D.casoPorId = async (...args) => { const r = await original(...args); await new Promise((ok) => setTimeout(ok, 25)); return r; };
  let x, y, z;
  try {
    [x, y, z] = await Promise.all([
      a.post('/api/ia/msg1-enviada', { id, envios: 1 }, { usuario: COORD_ADM }),
      a.post('/api/ia/msg1-enviada', { id, envios: 1 }, { usuario: DIRETOR }),
      // o registro de outro pedido não é recusado por causa deste
      a.post('/api/ia/msg1-enviada', { id: outro, envios: 1 }, { usuario: COORD_TEC }),
    ]);
  } finally { D.casoPorId = original; }
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  assert.match((x.status === 409 ? x : y).corpo.erro, /Outra pessoa registrou um envio/);
  assert.deepEqual([z.status, z.corpo.lembretes], [200, 1]);
  assert.equal(Number(bruto(a, id)[dx('LEMBRETES')]), 1);
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Mensagem 1 reenviada ao cliente (lembrete 1, envio manual)']);
  assert.equal(auditoriaDe(a, 'ia.msg1').filter((l) => l.alvo === `caso:${id}`).length, 1);
  // Depois de uma recusa (inclusive de pedido que não existe), o próximo registro do mesmo pedido entra normalmente.
  assert.equal((await a.post('/api/ia/msg1-enviada', { id: 987654, envios: 0 }, { usuario: COORD_ADM })).status, 404);
  const depois = await a.post('/api/ia/msg1-enviada', { id, envios: 2 }, { usuario: DIRETOR });
  assert.deepEqual([depois.status, depois.corpo.lembretes], [200, 2]);
});

// ---------- "Avisar parceira agora" ----------

test('avisar parceira: a mensagem vai para a conversa do pedido com a marca que o Portal lê, entra no histórico e o pedido não muda de etapa', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 73, lembretes: 2 });
  const texto = 'Olá! O cliente João P. Lima ainda não respondeu à nossa mensagem.\nPor favor, falem com ele.';
  const r = await a.post('/api/ia/avisar-parceira', { id, texto: `  ${texto}\r\n ` }, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true });
  const comentarios = comentariosDe(a, id);
  assert.equal(comentarios.length, 1);
  assert.ok(comentarios[0].startsWith(D.MARCA_DEXSATA), comentarios[0]);
  assert.ok(comentarios[0].includes(texto), comentarios[0]);
  const eventos = eventosDe(a, id);
  assert.equal(eventos.length, 1);
  assert.deepEqual([eventos[0].tipo, eventos[0].titulo, eventos[0].texto, eventos[0].quem_id], ['parceira', TITULO_AVISO, texto, '903']);
  // O domínio audita o envio à parceira junto com o evento; o módulo não repete o registro.
  const auditoria = auditoriaDe(a, 'historico.paraParceira');
  assert.deepEqual([auditoria.length, auditoria[0].quem_id, auditoria[0].alvo], [1, '903', `caso:${id}`]);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 1);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, ETAPA));
  // No painel, o pedido passa a mostrar quando a parceira foi avisada, e o próximo passo deixa de ser avisá-la.
  const item = (await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens[0];
  assert.deepEqual([item.avisadaEm, item.proximo], [AGORA, 'aguardar a resposta do cliente']);
});

test('avisar parceira recusa texto curto, longo ou que não é texto (400) e pedido sem empresa parceira (409), sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 73 }), semParceira = pedido(a, { cliente: 'Helena R. Duarte', empresa: '', numero: 'SOL-2026-0990', msg1Ha: 80 });
  const antes = foto(a);
  for (const texto of [undefined, null, '', '   ', 'curto', 'x'.repeat(1001), 12345678901, ['Por favor, falem com o cliente.'], { texto: 'Por favor, falem com o cliente.' }]) {
    assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto }, { usuario: DIRETOR })).status, 400, String(JSON.stringify(texto)).slice(0, 40));
  }
  const r = await a.post('/api/ia/avisar-parceira', { id: semParceira, texto: 'Por favor, falem com o cliente.' }, { usuario: DIRETOR });
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /não veio de uma empresa parceira/);
  assert.equal(foto(a), antes);
  assert.deepEqual([comentariosDe(a, id), comentariosDe(a, semParceira)], [[], []]);
  // No limite, passa.
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: 'x'.repeat(1000) }, { usuario: DIRETOR })).status, 200);
});

// O mesmo aviso duas vezes (duas abas, duas pessoas) não chega em dobro à parceira: a regra de #anuencias (seção 9 do contrato),
// com o mesmo título de evento — o aviso que acabou de sair por uma tela também conta na outra.
test('avisar parceira: o mesmo aviso duas vezes ao mesmo tempo sai uma vez só; logo depois continua recusado, também depois de sair por #anuencias; texto diferente sai; passados 10 minutos, sai de novo', async (t) => {
  const relogio = { agora: Date.parse(AGORA) };
  const a = await cena(t, { modulos: ['ia', 'anuencias'], relogio: () => new Date(relogio.agora) });
  const id = pedido(a, { msg1Ha: 73 }), outro = pedido(a, { cliente: 'Bruno C. Viana', numero: 'SOL-2026-0987', msg1Ha: 80 });
  // Como no Bitrix24 de verdade, o comentário que leva a mensagem ao Portal leva um instante: o segundo pedido confere o que já
  // saiu enquanto o primeiro ainda entrega a mensagem.
  const comentar = a.f.bx.comentar;
  a.f.bx.comentar = async (...args) => { await new Promise((ok) => setTimeout(ok, 20)); return comentar.apply(a.f.bx, args); };
  const texto = 'Olá! O cliente João P. Lima ainda não respondeu à nossa mensagem. Por favor, falem com ele.';
  const rs = await Promise.all([COORD_ADM, DIRETOR].map((usuario) => a.post('/api/ia/avisar-parceira', { id, texto }, { usuario })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409], JSON.stringify(rs.map((r) => r.corpo)));
  assert.match(rs.find((r) => r.status === 409).corpo.erro, /já foi enviada à parceira há instantes/);
  assert.deepEqual([comentariosDe(a, id).length, eventosDe(a, id).length], [1, 1], 'a parceira recebe a mensagem uma vez só');
  const antes = foto(a);
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: `  ${texto}\r\n` }, { usuario: COORD_TEC })).status, 409);
  assert.equal(foto(a), antes, 'o pedido repetido não grava nada');
  // O mesmo aviso que acabou de sair por #anuencias (mesmo pedido, mesmo título) também não sai de novo por aqui.
  const outroTexto = 'Olá! O cliente Bruno C. Viana ainda não respondeu à nossa mensagem. Por favor, falem com ele.';
  assert.equal((await a.post('/api/anuencias/avisar-parceira', { id: outro, assunto: 'anuencia', texto: outroTexto }, { usuario: COORD_ADM })).status, 200);
  assert.equal((await a.post('/api/ia/avisar-parceira', { id: outro, texto: outroTexto }, { usuario: COORD_ADM })).status, 409);
  assert.equal(comentariosDe(a, outro).length, 1);
  // Texto diferente é outra mensagem; passados os 10 minutos, a mesma sai de novo (é um novo lembrete).
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: `${texto} Obrigado!` }, { usuario: COORD_ADM })).status, 200);
  relogio.agora += 11 * 60000;
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: `${texto} Obrigado!` }, { usuario: COORD_ADM })).status, 200);
  assert.equal(comentariosDe(a, id).length, 3);
});

// ---------- "Registrar resposta do cliente" ----------

test('resposta SIM: o pedido segue para a distribuição com a resposta, a hora e o "como respondeu" no histórico, e sai do bloco', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 20 });
  const como = 'Respondeu "1" no WhatsApp do escritório às 9h12; print salvo na pasta.';
  const r = await a.post('/api/ia/resposta-cliente', { id, resposta: 'sim', como }, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, etapa: 'Aguardando distribuição', avisos: [] });
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Aguardando distribuição'));
  assert.equal(bruto(a, id)[dx('ANURESP')], a.f.lista('ANURESP', 'SIM'));
  assert.equal(Date.parse(bruto(a, id)[dx('ANUEM')]), Date.parse(AGORA));
  const eventos = eventosDe(a, id);
  assert.deepEqual([eventos.length, eventos[0].titulo, eventos[0].texto, eventos[0].quem_nome], [1, 'Anuência do cliente: SIM', como, 'Patrícia Rocha']);
  assert.equal(auditoriaDe(a, 'casos.anuencia-sim').length, 1);
  assert.deepEqual((await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens, []);
  // Registrar de novo: o pedido já saiu da etapa.
  const antes = foto(a);
  assert.equal((await a.post('/api/ia/resposta-cliente', { id, resposta: 'nao', como: '' }, { usuario: COORD_ADM })).status, 409);
  assert.equal(foto(a), antes);
});

test('resposta SIM em tese com orçamento: o pedido vai para a precificação', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { tese: 'Revisão de imóveis', msg1Ha: 20 });
  const r = await a.post('/api/ia/resposta-cliente', { id, resposta: 'sim', como: 'Confirmou por telefone com a coordenação.' }, { usuario: COORD_TEC });
  assert.deepEqual([r.status, r.corpo.etapa], [200, 'Aguardando precificação']);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Aguardando precificação'));
});

test('resposta NÃO: o pedido para em "Cliente respondeu NÃO" e a parceira é avisada na conversa do pedido', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 20 });
  const r = await a.post('/api/ia/resposta-cliente', { id, resposta: 'nao' }, { usuario: DIRETOR });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, etapa: 'Cliente respondeu NÃO', avisos: [] });
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Cliente respondeu NÃO'));
  assert.equal(bruto(a, id)[dx('ANURESP')], a.f.lista('ANURESP', 'NÃO'));
  const comentarios = comentariosDe(a, id).filter((c) => c.startsWith(D.MARCA_DEXSATA));
  assert.equal(comentarios.length, 1);
  assert.match(comentarios[0], /respondeu NÃO/);
  assert.equal(eventosDe(a, id)[0].titulo, 'Anuência do cliente: NÃO');
});

test('resposta do cliente recusa SIM sem dizer como respondeu, resposta fora da lista e "como" longo demais (400), sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 20 });
  const antes = foto(a);
  const ruins = [
    { resposta: 'sim' }, { resposta: 'sim', como: 'curto' }, { resposta: 'sim', como: '         ' }, { resposta: 'sim', como: 'x'.repeat(1001) }, { resposta: 'sim', como: 12345678901 },
    { resposta: 'SIM', como: 'Respondeu 1 no WhatsApp.' }, { resposta: 'talvez', como: 'Respondeu 1 no WhatsApp.' }, { resposta: '', como: 'Respondeu 1 no WhatsApp.' }, { como: 'Respondeu 1 no WhatsApp.' },
    { resposta: ['sim'], como: 'Respondeu 1 no WhatsApp.' }, { resposta: true, como: 'Respondeu 1 no WhatsApp.' }, { resposta: 'nao', como: 'x'.repeat(1001) }, { resposta: 'nao', como: { a: 1 } },
  ];
  for (const corpo of ruins) assert.equal((await a.post('/api/ia/resposta-cliente', { id, ...corpo }, { usuario: DIRETOR })).status, 400, JSON.stringify(corpo).slice(0, 60));
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, ETAPA));
});

// ---------- conversas: assumir, responder, devolver ----------

test('assumir conversa: a IA fica em pausa, a conversa passa a ser de quem assumiu e isso entra no histórico e na auditoria', async (t) => {
  const a = await cena(t);
  const caso = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado', advogado: BEATRIZ });
  const c = conversa(a, { casoId: caso, cliente: 'Ana C. Prado', estado: 'aguarda_humano', aguardaHa: 3 });
  const r = await a.post('/api/ia/assumir', { id: c }, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, estado: 'humano' });
  const linha = a.db.get('SELECT estado, aguarda_desde, assumida_por_id, assumida_por_nome, assumida_em FROM ia_conversas WHERE id = ?', c);
  assert.deepEqual({ ...linha }, { estado: 'humano', aguarda_desde: null, assumida_por_id: '903', assumida_por_nome: 'Patrícia Rocha', assumida_em: AGORA });
  assert.equal(eventosDe(a, caso)[0].titulo, 'Conversa da IA Caroline assumida (IA em pausa)');
  assert.deepEqual(auditoriaDe(a, 'ia.assumir').map((l) => [l.quem_id, l.alvo]), [['903', `ia:${c}`]]);
  const aberta = (await a.get(`/api/ia/painel?conversa=${c}`, { usuario: COORD_ADM })).corpo.aberta;
  assert.deepEqual([aberta.estado, aberta.minha, aberta.pode], ['humano', true, { assumir: false, devolver: true, responder: true }]);
  // Assumir de novo não repete nada; outra pessoa não toma a conversa.
  const antes = foto(a);
  assert.equal((await a.post('/api/ia/assumir', { id: c }, { usuario: COORD_ADM })).status, 200);
  const deOutro = await a.post('/api/ia/assumir', { id: c }, { usuario: DIRETOR });
  assert.equal(deOutro.status, 409);
  assert.match(deOutro.corpo.erro, /Patrícia Rocha/);
  assert.equal(foto(a), antes);
});

test('responder: só quem assumiu; a resposta entra na conversa como mensagem da equipe e no histórico do caso', async (t) => {
  const a = await cena(t);
  const caso = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado' });
  const c = conversa(a, { casoId: caso, cliente: 'Ana C. Prado', estado: 'humano', assumidaPor: COORD_ADM });
  const r = await a.post('/api/ia/responder', { id: c, texto: '  Ana, aqui é a Patrícia.\r\nA Dra. Beatriz fala com você hoje.  ' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.ok, true);
  const mensagem = a.db.get('SELECT conversa_id, de, texto, quando FROM ia_mensagens WHERE id = ?', r.corpo.mensagemId);
  assert.deepEqual({ ...mensagem }, { conversa_id: c, de: 'humano', texto: 'Ana, aqui é a Patrícia.\nA Dra. Beatriz fala com você hoje.', quando: AGORA });
  assert.equal(eventosDe(a, caso)[0].titulo, 'Resposta ao cliente na conversa da IA Caroline');
  assert.equal(auditoriaDe(a, 'ia.responder').length, 1);
  const aberta = (await a.get(`/api/ia/painel?conversa=${c}`, { usuario: COORD_ADM })).corpo.aberta;
  assert.deepEqual(aberta.mensagens.at(-1), { de: 'humano', texto: mensagem.texto, quando: AGORA });
  // Recusas: outra pessoa, texto vazio, texto longo e texto que não é texto.
  const antes = foto(a);
  assert.equal((await a.post('/api/ia/responder', { id: c, texto: 'Bom dia!' }, { usuario: DIRETOR })).status, 409);
  for (const texto of [undefined, null, '', '  \n ', 'x'.repeat(4001), 42, ['oi'], { t: 'oi' }]) {
    assert.equal((await a.post('/api/ia/responder', { id: c, texto }, { usuario: COORD_ADM })).status, 400, String(JSON.stringify(texto)).slice(0, 30));
  }
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/ia/responder', { id: c, texto: 'x'.repeat(4000) }, { usuario: COORD_ADM })).status, 200);
});

test('responder sem assumir é recusado (409) e a conversa fica como estava', async (t) => {
  const a = await cena(t);
  const espera = conversa(a, { estado: 'aguarda_humano', aguardaHa: 1 }), ativa = conversa(a, {}), encerrada = conversa(a, { estado: 'encerrada' });
  const antes = foto(a);
  for (const id of [espera, ativa, encerrada]) assert.equal((await a.post('/api/ia/responder', { id, texto: 'Bom dia!' }, { usuario: DIRETOR })).status, 409, String(id));
  assert.equal((await a.post('/api/ia/assumir', { id: encerrada }, { usuario: DIRETOR })).status, 409);
  for (const id of [espera, ativa, encerrada]) assert.equal((await a.post('/api/ia/devolver', { id }, { usuario: DIRETOR })).status, 409, `devolver ${id}`);
  assert.equal(foto(a), antes);
});

test('devolver à IA: quem assumiu devolve; a coordenação devolve a de outra pessoa; advogado não devolve a que está com outro', async (t) => {
  const a = await cena(t);
  const caso = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado', advogado: BEATRIZ });
  prazoDe(a, caso, BEATRIZ);
  prazoDe(a, caso, RENATA);
  const minha = conversa(a, { casoId: caso, cliente: 'Ana C. Prado', estado: 'humano', assumidaPor: BEATRIZ });
  const daRenata = conversa(a, { casoId: caso, cliente: 'Ana C. Prado (2)', estado: 'humano', assumidaPor: RENATA });
  const r = await a.post('/api/ia/devolver', { id: minha }, { usuario: BEATRIZ });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, estado: 'ativa' });
  assert.deepEqual({ ...a.db.get('SELECT estado, assumida_por_id, assumida_por_nome, assumida_em FROM ia_conversas WHERE id = ?', minha) }, { estado: 'ativa', assumida_por_id: null, assumida_por_nome: null, assumida_em: null });
  assert.equal(eventosDe(a, caso).at(-1).titulo, 'Conversa devolvida à IA Caroline');
  assert.equal(auditoriaDe(a, 'ia.devolver').length, 1);
  const antes = foto(a);
  const recusa = await a.post('/api/ia/devolver', { id: daRenata }, { usuario: BEATRIZ });
  assert.equal(recusa.status, 409);
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/ia/devolver', { id: daRenata }, { usuario: COORD_TEC })).status, 200);
  assert.equal(a.db.get('SELECT estado FROM ia_conversas WHERE id = ?', daRenata).estado, 'ativa');
});

test('assumir, devolver e responder recusam id fora do formato (400) e conversa que não existe (404)', async (t) => {
  const a = await cena(t);
  conversa(a, { estado: 'humano', assumidaPor: DIRETOR });
  const antes = foto(a);
  for (const caminho of ['/api/ia/assumir', '/api/ia/devolver', '/api/ia/responder']) {
    for (const id of [undefined, null, '', 'abc', 0, -1, 1.5, '1 OR 1=1', [1], { id: 1 }]) assert.equal((await a.post(caminho, { id, texto: 'Bom dia!' }, { usuario: DIRETOR })).status, 400, `${caminho} ${JSON.stringify(id)}`);
    assert.equal((await a.post(caminho, { id: 9999, texto: 'Bom dia!' }, { usuario: DIRETOR })).status, 404, caminho);
  }
  assert.equal(foto(a), antes);
});

// ---------- simulação ----------

test('simulação: os dois roteiros do layout, passo a passo, com as falas do documento', async (t) => {
  const a = await cena(t);
  const r = await a.get('/api/ia/simulacao', { usuario: COMERCIAL });
  assert.equal(r.status, 200);
  const { parametros, cenarios } = r.corpo;
  assert.deepEqual(parametros, { diasProtocolo: 5, avisoH: 72, lembretesH: [24, 48] });
  assert.deepEqual(cenarios.map((c) => [c.id, c.tipo, c.rotulo, c.contato, c.cliente, c.passos.length]), [
    ['a', 'linha', 'Cenário A · cliente aceita', 'DEXSATA · Caroline', 'Carla M. Ribeiro', 6],
    ['b', 'pedido', 'Cenário B · cliente ainda não aceitou', 'DEXSATA · Caroline', 'João P. Lima', 3],
  ]);
  const [A, B] = cenarios;
  // 14/12/2026 é segunda: os dois últimos dias úteis seguidos antes de hoje são a quinta, 10, e a sexta, 11. O cenário A é da
  // quinta (o "D+1 07:00" cai num dia útil) e o cenário B vai da quinta à sexta.
  assert.deepEqual(A.passos.map((p) => [p.marco, p.titulo, p.tom, p.mensagens.length]), [
    ['09:00', 'Parceira envia o pedido', null, 0], ['09:05', 'Status: Aguardando anuência do cliente', 'laranja', 1], ['09:12', 'Anuência confirmada', 'verde', 2],
    ['09:13', 'Mensagens de segurança', null, 4], ['D+1 07:00', 'Enviada ao advogado', 'azul', 0], ['até 5 d.u.', 'Protocolo', 'verde', 0],
  ]);
  assert.equal(A.passos[0].texto, `SOL-2026-0981 · Revisão veicular · ${R.checklist('revisional').length} documentos conferidos`);
  const msg1 = A.passos[1].mensagens[0];
  assert.deepEqual([msg1.de, msg1.quando], ['ia', '2026-12-10T09:05:00-03:00']);
  assert.match(msg1.texto, /^Olá, Carla! Tudo bem\?\n\nMeu nome é Caroline/);
  assert.match(msg1.texto, /A empresa Revisa Mais Consultoria indicou o seu caso ao nosso escritório para uma \*ação judicial de revisão de contrato\*\./);
  assert.match(msg1.texto, /- Dra\. Beatriz Lopes – Contato: \[TELEFONE\]\n- Dr\. André Melo – Contato: \[TELEFONE\]/);
  assert.deepEqual(A.passos[2].mensagens.map((m) => [m.de, m.texto]), [['cliente', 'Oi Caroline, tudo bem? Sim, estou ciente. 1'], ['sistema', 'Anuência registrada · contrato enviado para assinatura']]);
  assert.match(A.passos[3].mensagens[0].texto, /^Perfeito! Agradecemos pela confirmação\. 😊\n\n.*\*golpe do falso advogado\*/s);
  assert.match(A.passos[3].mensagens[1].texto, /POSSÍVEL VISITA DO OFICIAL DE JUSTIÇA/);
  assert.deepEqual(A.passos[3].mensagens.slice(2).map((m) => [m.de, m.texto, m.quando.slice(11, 16)]), [
    ['cliente', 'Obrigada! Vou ficar atenta.', '09:15'], ['ia', 'Nós que agradecemos, Carla! Assim que a ação for protocolada, envio aqui o número do processo. 😊', '09:15'],
  ]);
  assert.deepEqual(A.visoes.map((v) => v.titulo), ['Parceira vê', 'Advogado vê']);
  assert.deepEqual([B.numero, B.parceira, B.nota], ['SOL-2026-0986', 'Crédito Justo', 'Não aparece para nenhum advogado até o cliente responder SIM.']);
  assert.deepEqual(B.passos.map((p) => [p.resumo, p.comData, p.quando, p.horas, p.marco]), [
    ['Mensagem 1 enviada', true, '2026-12-10T10:02:00-03:00', 0, ''], ['lembrete', true, '2026-12-11T10:02:00-03:00', 24, '24h'], ['cliente pediu esclarecimento', false, '2026-12-11T18:40:00-03:00', 32, ''],
  ]);
  assert.deepEqual(B.passos[2].mensagens.map((m) => m.de), ['cliente', 'ia', 'sistema']);
  assert.equal(B.passos[2].mensagens[0].texto, 'Quem são vocês? Não lembro de ter contratado advogado');
  assert.equal(B.passos[2].mensagens[2].texto, 'Segue aguardando anuência · Crédito Justo avisada no CRM');
  assert.match(B.passos[1].mensagens[0].texto, /com a Crédito Justo, responda:\n\n\*1 - SIM\*\n\*2 - NÃO\*$/);
  assert.match(B.mensagem1, /^Olá, João! Tudo bem\?/);
  assert.match(B.mensagem1, /A empresa Crédito Justo indicou o seu caso/);
});

test('simulação: os números vêm dos parâmetros do escritório (e viram colchete quando não há valor); nada é lido do Bitrix24 nem gravado', async (t) => {
  const a = await cena(t);
  pedido(a, { msg1Ha: 30 });
  const definir = (k, v) => a.db.run('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v));
  definir('dias_protocolo', 8);
  definir('anuencia_aviso_h', 96);
  const antes = foto(a), chamadas = a.f.chamadas.length;
  let r = await a.get('/api/ia/simulacao', { usuario: FINANCEIRO });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.parametros, { diasProtocolo: 8, avisoH: 96, lembretesH: [24, 48] });
  assert.equal(r.corpo.cenarios[0].passos.at(-1).marco, 'até 8 d.u.');
  assert.equal(foto(a), antes);
  assert.equal(a.f.chamadas.length, chamadas);
  definir('dias_protocolo', 0);
  r = await a.get('/api/ia/simulacao', { usuario: BEATRIZ });
  assert.equal(r.corpo.parametros.diasProtocolo, null);
  assert.equal(r.corpo.cenarios[0].passos.at(-1).marco, 'até [DIAS] d.u.');
});

test('simulação: as datas andam com o calendário (o roteiro é sempre dos dois últimos dias úteis seguidos antes de hoje)', async (t) => {
  // quarta-feira, 16/12/2026: os dois dias úteis anteriores são a segunda, 14, e a terça, 15.
  const a = await cena(t, { relogio: () => new Date('2026-12-16T12:00:00.000Z') });
  const [A, B] = (await a.get('/api/ia/simulacao', { usuario: DIRETOR })).corpo.cenarios;
  assert.equal(A.passos[1].mensagens[0].quando, '2026-12-14T09:05:00-03:00');
  assert.deepEqual(B.passos.map((p) => p.quando.slice(0, 10)), ['2026-12-14', '2026-12-15', '2026-12-15']);
  assert.ok(R.diaUtil('2026-12-14') && R.diaUtil('2026-12-15'));
});

// ---------- modo de exemplo ----------

test('modo de exemplo: a extensão do módulo roda sem falha e acrescenta as conversas da página 24 aos casos do exemplo', async (t) => {
  const Demo = require('../demo');
  const exemplo = await Demo.criar({ relogio: () => new Date(AGORA), extensoes: ['ia'] });
  t.after(() => exemplo.db.fechar());
  assert.deepEqual(exemplo.falhas, []);
  const conversas = exemplo.db.all('SELECT id, caso_id, ia, cliente, estado, assumida_por_nome FROM ia_conversas ORDER BY id');
  const doCaso = (id) => conversas.filter((c) => c.caso_id === id);
  // As três do exemplo-base continuam as primeiras (Demo.VITRINE aponta para elas).
  assert.deepEqual(conversas.slice(0, 3).map((c) => c.id), [Demo.VITRINE.conversaId, Demo.VITRINE.conversaTrabId, Demo.VITRINE.conversaHumanoId]);
  const joao = doCaso(Demo.VITRINE.casoAnuenciaId), carla = doCaso(Demo.VITRINE.casoConferenciaId), otavio = doCaso(Demo.VITRINE.casoUrgenteId);
  assert.deepEqual([joao.length, joao[0].cliente, joao[0].estado, joao[0].ia], [1, 'João P. Lima', 'ativa', 'caroline']);
  assert.deepEqual([carla.length, carla[0].cliente, carla[0].estado], [1, 'Carla M. Ribeiro', 'ativa']);
  assert.deepEqual([otavio.length, otavio[0].estado, otavio[0].assumida_por_nome], [1, 'humano', 'Patrícia Rocha']);
  const falas = exemplo.db.all('SELECT de, texto, quando FROM ia_mensagens WHERE conversa_id = ? ORDER BY id', joao[0].id);
  assert.deepEqual(falas.map((m) => m.de), ['ia', 'ia', 'cliente', 'ia', 'ia']);
  assert.match(falas[0].texto, /^Olá, João! Tudo bem\?\n\nMeu nome é Caroline/);
  assert.equal(falas[2].texto, 'Quem são vocês? Não lembro de ter contratado advogado');
  assert.deepEqual(falas.map((m) => m.quando), [...falas.map((m) => m.quando)].sort());
  assert.ok(falas.every((m) => m.quando <= AGORA));
  // Rodar de novo por cima não duplica conversa.
  await require('../demo/ia')({ ...exemplo, relogio: () => new Date(AGORA), P: Object.fromEntries(Demo.PERSONAS.map((p) => [p.id, p])) });
  assert.equal(exemplo.db.get('SELECT COUNT(*) AS n FROM ia_conversas').n, conversas.length);
});

test('modo de exemplo pela API: a coordenação vê a fila com quem aguarda primeiro e os dois pedidos sem anuência do documento', async (t) => {
  const a = await cena(t, { demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['ia'] }) } });
  const r = await a.get('/api/ia/painel', { usuario: DIRETOR, demo: true, persona: COORD_ADM });
  assert.equal(r.status, 200);
  const p = r.corpo;
  assert.deepEqual(p.conversas.slice(0, 3).map((c) => [c.cliente, c.estado, c.iaNome, c.minha]), [
    ['Ana C. Prado', 'aguarda_humano', 'IA Caroline', false], ['Juliana A. Neves', 'aguarda_humano', 'IA Fernanda', false], ['Otávio B. Ramos', 'humano', 'IA Caroline', true],
  ]);
  assert.equal(p.conversas.at(-1).estado, 'encerrada');
  assert.deepEqual(p.contagem.estado, { todos: 7, aguarda_humano: 2, humano: 1, ativa: 3, encerrada: 1 });
  assert.equal(p.aberta.cliente, 'Ana C. Prado');
  assert.deepEqual([p.aberta.caso.funil, p.aberta.caso.etapa, p.aberta.caso.advogado], [FUNIL, 'Protocolada · processo ativo', 'Dra. Beatriz Lopes']);
  assert.deepEqual(p.anuencias.itens.filter((i) => !i.nao).map((i) => [i.cliente, i.parceira, i.horas, i.lembretes, i.proximo, i.conversa && i.conversa.estado]), [
    ['João P. Lima', 'Crédito Justo Assessoria', 72, 2, 'avisar a parceira', 'ativa'], ['Bruno C. Viana', 'Revisa Mais Consultoria', 26, 1, 'lembrete 2 às 48h', 'ativa'],
  ]);
  // Os do exemplo que responderam NÃO vêm depois, aguardando o esclarecimento.
  const naos = p.anuencias.itens.slice(2);
  assert.ok(naos.length >= 1 && naos.every((i) => i.nao && i.proximo === 'aguardar o esclarecimento do cliente' && i.tom === 'vermelho'), JSON.stringify(naos.map((i) => [i.cliente, i.nao])));
  assert.ok(naos.some((i) => i.cliente === 'Lia S. Prates'));
  // A advogada do exemplo só vê as conversas dos casos dela, sem o bloco de pedidos.
  const adv = (await a.get('/api/ia/painel', { usuario: DIRETOR, demo: true, persona: BEATRIZ })).corpo;
  assert.equal(adv.anuencias, null);
  assert.ok(adv.conversas.length >= 1 && adv.conversas.length < p.conversas.length);
  assert.ok(adv.conversas.some((c) => c.cliente === 'Ana C. Prado'));
  // No modo de exemplo a comercial também só chega à simulação.
  assert.equal((await a.get('/api/ia/painel', { usuario: DIRETOR, demo: true, persona: COMERCIAL })).status, 403);
  assert.equal((await a.get('/api/ia/simulacao', { usuario: DIRETOR, demo: true, persona: COMERCIAL })).status, 200);
});

test('modo de exemplo: a conversa da Carla M. Ribeiro (caso 1003, distribuído hoje à Dra. Beatriz, ainda sem prazo) está na fila dela e não na da Dra. Renata', async (t) => {
  const a = await cena(t, { demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['ia'] }) } });
  const fila = async (persona) => {
    const r = await a.get('/api/ia/painel', { usuario: DIRETOR, demo: true, persona });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return r.corpo.conversas.map((c) => c.cliente);
  };
  const daBeatriz = await fila(BEATRIZ);
  assert.ok(daBeatriz.includes('Carla M. Ribeiro'), daBeatriz.join(', '));
  assert.ok(daBeatriz.includes('Ana C. Prado'), daBeatriz.join(', '));
  assert.ok(!(await fila(RENATA)).includes('Carla M. Ribeiro'));
  const carla = (await a.get('/api/ia/painel', { usuario: DIRETOR, demo: true, persona: COORD_ADM })).corpo.conversas.find((c) => c.cliente === 'Carla M. Ribeiro');
  const aberta = (await a.get(`/api/ia/painel?conversa=${carla.id}`, { usuario: DIRETOR, demo: true, persona: BEATRIZ })).corpo.aberta;
  assert.deepEqual([aberta.id, aberta.caso && aberta.caso.id, aberta.caso && aberta.caso.etapa], [carla.id, 1003, 'Com o advogado · conferência']);
});

// ====================================================================================================================
// Revisão do módulo: o que faltava travar — a tabela de acesso perfil por perfil, envio malformado, texto que não se vê,
// o Bitrix24 falhando no meio de cada ação, dados vazios, a virada do dia e o bloco com mais pedidos do que um lote.
// ====================================================================================================================

const TODOS = ['advogado', 'comercial', 'coord_adm', 'coord_tecnico', 'diretor', 'financeiro'];
const PERFIS = [['diretor', DIRETOR], ['coord_tecnico', COORD_TEC], ['coord_adm', COORD_ADM], ['financeiro', FINANCEIRO], ['advogado', BEATRIZ], ['comercial', COMERCIAL], ['sem perfil', SEM_PERFIL]];
// Cada rota do módulo, quem entra nela e um pedido válido (x.c: conversa do caso da Dra. Beatriz; x.id: pedido aguardando
// anuência). Na ordem em que a tela usa: a conversa é assumida, respondida e devolvida; o pedido recebe o envio, o aviso e a resposta.
const ROTAS_POR_PERFIL = [
  ['GET /api/ia/painel', TELA, (a, x, o) => a.get(`/api/ia/painel?conversa=${x.c}`, o)],
  ['GET /api/ia/simulacao', TODOS, (a, x, o) => a.get('/api/ia/simulacao', o)],
  ['GET /api/ia/mensagem1', ANUENCIA, (a, x, o) => a.get(`/api/ia/mensagem1?id=${x.id}`, o)],
  ['POST /api/ia/assumir', TELA, (a, x, o) => a.post('/api/ia/assumir', { id: x.c }, o)],
  ['POST /api/ia/responder', TELA, (a, x, o) => a.post('/api/ia/responder', { id: x.c, texto: 'Bom dia! Já vou te atender.' }, o)],
  ['POST /api/ia/devolver', TELA, (a, x, o) => a.post('/api/ia/devolver', { id: x.c }, o)],
  ['POST /api/ia/msg1-enviada', ANUENCIA, (a, x, o) => a.post('/api/ia/msg1-enviada', { id: x.id, envios: 1 }, o)],
  ['POST /api/ia/avisar-parceira', ANUENCIA, (a, x, o) => a.post('/api/ia/avisar-parceira', { id: x.id, texto: 'Por favor, falem com o cliente.' }, o)],
  ['POST /api/ia/resposta-cliente', ANUENCIA, (a, x, o) => a.post('/api/ia/resposta-cliente', { id: x.id, resposta: 'sim', como: 'Respondeu 1 no WhatsApp do escritório.' }, o)],
];
// Uma conversa que a advogada pode conduzir (caso dela, com prazo dela) e um pedido aguardando anuência com a mensagem 1 enviada.
function cenaDeAcesso(a) {
  const caso = pedido(a, { etapa: 'Protocolada · processo ativo', cliente: 'Ana C. Prado', numero: 'SOL-2026-0674', advogado: BEATRIZ });
  prazoDe(a, caso, BEATRIZ);
  return { caso, c: conversa(a, { casoId: caso, cliente: 'Ana C. Prado', estado: 'aguarda_humano', aguardaHa: 3 }), id: pedido(a, { msg1Ha: 30 }) };
}

test('tabela de acesso: cada rota com cada um dos seis perfis e sem perfil — entra quem a regra diz (200) e os outros recebem 403 sem gravar', async (t) => {
  const vazio = await cena(t);
  // Rota nova no módulo sem linha na tabela faz este teste falhar.
  assert.deepEqual(vazio.app.rotas.filter((r) => r.caminho.startsWith('/api/ia/')).map((r) => `${r.metodo} ${r.caminho}`).sort(), ROTAS_POR_PERFIL.map(([rota]) => rota).sort());
  assert.deepEqual(PERFIS.map(([p]) => p).filter((p) => p !== 'sem perfil').sort(), [...TODOS].sort());
  assert.deepEqual(Object.keys(R.PERFIS).filter((p) => p !== 'parceira').sort(), [...TODOS].sort());
  for (const [perfil, usuario] of PERFIS) {
    const a = await cena(t), x = cenaDeAcesso(a);
    for (const [rota, quem, pedir] of ROTAS_POR_PERFIL) {
      const antes = foto(a);
      const r = await pedir(a, x, { usuario });
      if (quem.includes(perfil)) {
        assert.equal(r.status, 200, `${perfil} entra em ${rota}: ${JSON.stringify(r.corpo).slice(0, 200)}`);
      } else {
        assert.equal(r.status, 403, `${perfil} não entra em ${rota}`);
        assert.equal(foto(a), antes, `${perfil} em ${rota}: a recusa não grava`);
      }
    }
    // Quem entrou em tudo deixou o rastro esperado; quem não entra em nada não deixou nenhum.
    const feito = { etapa: a.f.negocios.get(x.id).STAGE_ID !== a.f.etapa(FUNIL, ETAPA), conversa: a.db.get('SELECT COUNT(*) AS n FROM ia_mensagens WHERE conversa_id = ? AND de = ?', x.c, 'humano').n };
    assert.deepEqual(feito, { etapa: ANUENCIA.includes(perfil), conversa: TELA.includes(perfil) ? 1 : 0 }, perfil);
  }
});

test('sem identidade (pedido que não veio pelo Bitrix24) nenhuma rota responde: 401 sem gravar', async (t) => {
  const a = await cena(t), x = cenaDeAcesso(a);
  const antes = foto(a);
  for (const [rota, , pedir] of ROTAS_POR_PERFIL) assert.equal((await pedir(a, x, { usuario: null })).status, 401, rota);
  assert.equal(foto(a), antes);
});

test('cabeçalhos do modo de exemplo e do "ver como" não dão a ninguém o perfil que ele não tem', async (t) => {
  const a = await cena(t), x = cenaDeAcesso(a);
  const antes = foto(a);
  const disfarces = [{ demo: true, persona: DIRETOR }, { como: 'diretor' }, { demo: true, persona: COORD_ADM, como: 'coord_adm' }];
  for (const disfarce of disfarces) {
    const nome = JSON.stringify(disfarce);
    // comercial e financeiro continuam fora de #ia
    for (const usuario of [COMERCIAL, FINANCEIRO]) {
      assert.equal((await a.get('/api/ia/painel', { usuario, ...disfarce })).status, 403, `${usuario} ${nome}`);
      assert.equal((await a.post('/api/ia/assumir', { id: x.c }, { usuario, ...disfarce })).status, 403, `${usuario} ${nome}`);
      assert.equal((await a.post('/api/ia/resposta-cliente', { id: x.id, resposta: 'nao' }, { usuario, ...disfarce })).status, 403, `${usuario} ${nome}`);
    }
    // a advogada continua advogada: vê as conversas dela, sem o bloco de pedidos, e não chega às rotas da anuência
    const painel = await a.get('/api/ia/painel', { usuario: BEATRIZ, ...disfarce });
    assert.deepEqual([painel.status, painel.corpo.anuencias, painel.corpo.contagem.total], [200, null, 1], nome);
    assert.equal((await a.get(`/api/ia/mensagem1?id=${x.id}`, { usuario: BEATRIZ, ...disfarce })).status, 403, nome);
    assert.equal((await a.post('/api/ia/avisar-parceira', { id: x.id, texto: 'Por favor, falem com o cliente.' }, { usuario: BEATRIZ, ...disfarce })).status, 403, nome);
    assert.equal((await a.post('/api/ia/msg1-enviada', { id: x.id, envios: 1 }, { usuario: BEATRIZ, ...disfarce })).status, 403, nome);
  }
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, x.id), a.f.etapa(FUNIL, ETAPA));
});

test('"próprios": outra advogada não lê nem mexe na conversa pelo id, e conversa sem caso não aparece para advogado nenhum', async (t) => {
  const a = await cena(t), x = cenaDeAcesso(a);
  const semCaso = conversa(a, { cliente: 'Lead sem caso', ia: 'fernanda', estado: 'aguarda_humano', aguardaHa: 1, mensagens: [['cliente', 'Segredo do lead', 1]] });
  const antes = foto(a);
  for (const id of [x.c, semCaso]) {
    const p = await a.get(`/api/ia/painel?conversa=${id}`, { usuario: RENATA });
    assert.equal(p.status, 200);
    assert.deepEqual([p.corpo.contagem.total, p.corpo.conversas, p.corpo.aberta, p.corpo.anuencias], [0, [], null, null], `painel ${id}`);
    assert.doesNotMatch(JSON.stringify(p.corpo), /Ana C\. Prado|Lead sem caso|Segredo|5551999990000/);
    assert.equal((await a.post('/api/ia/assumir', { id }, { usuario: RENATA })).status, 404, `assumir ${id}`);
    assert.equal((await a.post('/api/ia/responder', { id, texto: 'Olá' }, { usuario: RENATA })).status, 404, `responder ${id}`);
    assert.equal((await a.post('/api/ia/devolver', { id }, { usuario: RENATA })).status, 404, `devolver ${id}`);
  }
  // A dona do caso também não alcança a conversa sem caso.
  assert.equal((await a.post('/api/ia/assumir', { id: semCaso }, { usuario: BEATRIZ })).status, 404);
  assert.equal(foto(a), antes);
  // Depois que a Dra. Beatriz assume a dela, a outra advogada continua sem ver; a coordenação vê as duas.
  assert.equal((await a.post('/api/ia/assumir', { id: x.c }, { usuario: BEATRIZ })).status, 200);
  assert.equal((await a.get(`/api/ia/painel?conversa=${x.c}`, { usuario: RENATA })).corpo.aberta, null);
  assert.equal((await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.contagem.total, 2);
});

// ---------- revisão: entrada do navegador ----------

test('envio malformado: lista, texto solto, JSON quebrado, tipo errado, envio gigante e __proto__ são recusados sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30 }), c = conversa(a, { casoId: id, estado: 'humano', assumidaPor: DIRETOR });
  const antes = foto(a);
  for (const [caminho] of POSTS) {
    for (const corpo of ['[1]', '"1"', '7', 'null', 'true', '{"id":', '{id:1}']) assert.equal((await a.post(caminho, corpo, { usuario: DIRETOR })).status, 400, `${caminho} ${corpo}`);
    // o que vem dentro de __proto__ não vira campo do envio (nem de objeto nenhum do servidor)
    const sujo = `{"__proto__":{"id":${caminho.includes('msg1') || caminho.includes('parceira') || caminho.includes('resposta') ? id : c},"texto":"Por favor, falem com o cliente.","envios":1,"resposta":"nao"}}`;
    assert.equal((await a.post(caminho, sujo, { usuario: DIRETOR })).status, 400, `${caminho} __proto__`);
    assert.equal((await a.post(caminho, { id: c }, { usuario: DIRETOR, tipo: 'text/plain' })).status, 415, `${caminho} text/plain`);
  }
  assert.equal({}.id, undefined);
  assert.equal({}.resposta, undefined);
  // texto gigante: o envio nem é lido inteiro
  const gigante = 'x'.repeat(400000);
  assert.equal((await a.post('/api/ia/responder', { id: c, texto: gigante }, { usuario: DIRETOR })).status, 413);
  assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: gigante }, { usuario: DIRETOR })).status, 413);
  assert.equal((await a.post('/api/ia/resposta-cliente', { id, resposta: 'sim', como: gigante }, { usuario: DIRETOR })).status, 413);
  // campo a mais no envio não muda nada: quem manda é o que a rota lê
  const extra = await a.post('/api/ia/resposta-cliente', { id, resposta: 'talvez', etapa: 'Protocolada · processo ativo', perfil: 'diretor', constructor: { prototype: { x: 1 } } }, { usuario: DIRETOR });
  assert.equal(extra.status, 400);
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, ETAPA));
  // consulta repetida ou com lista: vale um valor só, validado
  assert.equal((await a.get(`/api/ia/mensagem1?id[]=${id}`, { usuario: DIRETOR })).status, 400);
  assert.equal((await a.get(`/api/ia/mensagem1?id=${id}&id=abc`, { usuario: DIRETOR })).status, 200);
  assert.equal((await a.get('/api/ia/painel?estado[]=ativa', { usuario: DIRETOR })).status, 200);          // chave desconhecida é ignorada
  assert.equal((await a.get('/api/ia/painel?ia=__proto__', { usuario: DIRETOR })).status, 400);
  assert.equal((await a.get('/api/ia/painel?estado=constructor', { usuario: DIRETOR })).status, 400);
});

test('texto que não se vê não passa por mensagem: só caracteres de controle ou de largura zero é recusado (400) e nada chega à parceira nem à conversa', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30 }), c = conversa(a, { casoId: id, estado: 'humano', assumidaPor: COORD_ADM });
  const antes = foto(a);
  const invisiveis = ['\u0000'.repeat(12), '\u0007\u0008\u001f'.repeat(5), '​'.repeat(12), '‮​‍﻿⁠'.repeat(4), ` \u0000\n​ \t${'\u0001'.repeat(10)} `, `a${'​'.repeat(11)}`];
  for (const texto of invisiveis) {
    const nome = JSON.stringify(texto).slice(0, 40);
    assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto }, { usuario: COORD_ADM })).status, 400, `avisar ${nome}`);
    assert.equal((await a.post('/api/ia/resposta-cliente', { id, resposta: 'sim', como: texto }, { usuario: COORD_ADM })).status, 400, `resposta ${nome}`);
  }
  for (const texto of invisiveis.slice(0, 5)) assert.equal((await a.post('/api/ia/responder', { id: c, texto }, { usuario: COORD_ADM })).status, 400, `responder ${JSON.stringify(texto).slice(0, 40)}`);
  assert.equal(foto(a), antes);
  assert.deepEqual(comentariosDe(a, id), []);
  // No meio de um texto de verdade, o caractere de controle sai e o resto segue (quebra de linha e emoji ficam).
  const r = await a.post('/api/ia/avisar-parceira', { id, texto: 'Falem com o cliente\u0000\u0008,\npor favor. 👨‍👩‍👧' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.deepEqual(comentariosDe(a, id), [`${D.MARCA_DEXSATA} Falem com o cliente,\npor favor. 👨‍👩‍👧`]);
  assert.equal((await a.post('/api/ia/responder', { id: c, texto: 'Bom\u0000 dia!\u0007' }, { usuario: COORD_ADM })).status, 200);
  assert.equal(a.db.get('SELECT texto FROM ia_mensagens WHERE conversa_id = ? ORDER BY id DESC', c).texto, 'Bom dia!');
});

// ---------- revisão: o Bitrix24 falhando no meio ----------

test('Bitrix24 fora do ar: o painel, a mensagem 1 e cada ação respondem com erro claro e nada fica gravado pela metade', async (t) => {
  const casos = [
    ['painel', 'crm.deal.list', (a, x) => a.get('/api/ia/painel', { usuario: COORD_ADM })],
    ['mensagem 1', 'crm.deal.get', (a, x) => a.get(`/api/ia/mensagem1?id=${x.id}`, { usuario: COORD_ADM })],
    ['marquei como enviada (na leitura do pedido)', 'crm.deal.get', (a, x) => a.post('/api/ia/msg1-enviada', { id: x.id, envios: 1 }, { usuario: COORD_ADM })],
    ['avisar parceira (na leitura do pedido)', 'crm.deal.get', (a, x) => a.post('/api/ia/avisar-parceira', { id: x.id, texto: 'Por favor, falem com o cliente.' }, { usuario: COORD_ADM })],
    ['avisar parceira (na entrega do comentário)', 'crm.timeline.comment.add', (a, x) => a.post('/api/ia/avisar-parceira', { id: x.id, texto: 'Por favor, falem com o cliente.' }, { usuario: COORD_ADM })],
    ['resposta SIM (na gravação da etapa)', 'crm.deal.update', (a, x) => a.post('/api/ia/resposta-cliente', { id: x.id, resposta: 'sim', como: 'Respondeu 1 no WhatsApp do escritório.' }, { usuario: COORD_ADM })],
    ['resposta NÃO (na gravação da etapa)', 'crm.deal.update', (a, x) => a.post('/api/ia/resposta-cliente', { id: x.id, resposta: 'nao' }, { usuario: COORD_ADM })],
  ];
  for (const [nome, metodo, pedir] of casos) {
    const a = await cena(t), x = cenaDeAcesso(a);
    assert.equal((await a.get('/api/ia/painel', { usuario: COORD_ADM })).status, 200);          // aquece o dicionário, como no uso
    const antes = foto(a), etapa = etapaDe(a, x.id), campos = JSON.stringify(bruto(a, x.id));
    a.f.falhar(metodo, 9);
    const { r } = await calado(() => pedir(a, x));
    assert.ok(r.status >= 500, `${nome}: status ${r.status}`);
    assert.match(r.corpo.erro, /Bitrix24/, nome);
    assert.doesNotMatch(r.corpo.erro, /crm\.|Error|at \/|undefined/, nome);
    // a comparação ignora só as tentativas de gravação que o Bitrix24 de mentira recusou
    assert.equal(JSON.stringify({ ...JSON.parse(foto(a)), bitrix: 0 }), JSON.stringify({ ...JSON.parse(antes), bitrix: 0 }), nome);
    assert.deepEqual([etapaDe(a, x.id), JSON.stringify(bruto(a, x.id)), comentariosDe(a, x.id)], [etapa, campos, []], nome);
  }
});

test('resposta NÃO com a mensagem para a parceira falhando: o pedido muda de etapa e a pendência volta na resposta (a tela não pode dizer que a parceira foi avisada)', async (t) => {
  const a = await cena(t), x = cenaDeAcesso(a);
  a.f.falhar('crm.timeline.comment.add', 9);
  const { r } = await calado(() => a.post('/api/ia/resposta-cliente', { id: x.id, resposta: 'nao' }, { usuario: COORD_ADM }));
  assert.equal(r.status, 200);
  assert.equal(r.corpo.etapa, 'Cliente respondeu NÃO');
  assert.ok(r.corpo.avisos.some((aviso) => /mensagem para a parceira não foi gravada/.test(aviso)), JSON.stringify(r.corpo.avisos));
  assert.equal(etapaDe(a, x.id), a.f.etapa(FUNIL, 'Cliente respondeu NÃO'));
  assert.deepEqual(comentariosDe(a, x.id).filter((c) => c.startsWith(D.MARCA_DEXSATA)), []);
  assert.equal(eventosDe(a, x.id)[0].titulo, 'Anuência do cliente: NÃO');
});

// ---------- revisão: dados vazios, virada do dia e bloco grande ----------

test('dados vazios: pedido sem contato, sem parceira, sem número e sem tese, e conversa sem nome nem mensagem, não viram "undefined" nem NaN', async (t) => {
  const a = await cena(t);
  const nu = a.f.novo(FUNIL, ETAPA, { TITLE: 'Sem nada', DATE_CREATE: ha(5), ANURESP: 'Sem resposta' });
  const semData = a.f.novo(FUNIL, ETAPA, { TITLE: 'Hora da mensagem 1 ilegível', CONTACT_ID: a.f.contato({ nome: 'Caio S. Nunes' }), DATE_CREATE: ha(9), NUMERO: 'SOL-2026-0991', ANURESP: 'Sem resposta', LEMBRETES: 2 });
  const c = conversa(a, { casoId: nu, cliente: null, telefone: null, ia: null, estado: 'aguarda_humano', mensagens: [] });
  conversa(a, { cliente: '', ia: 'caroline', mensagens: [['cliente', null, 1]] });
  const r = await a.get('/api/ia/painel', { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  assert.doesNotMatch(JSON.stringify(r.corpo), /undefined|NaN|Invalid|\[object/);
  const p = r.corpo;
  assert.deepEqual([p.aberta.id, p.aberta.cliente, p.aberta.iaNome, p.aberta.telefone, p.aberta.aguardaDesde, p.aberta.mensagens, p.aberta.ultima], [c, '', 'IA', '', '', [], null]);
  assert.deepEqual(p.conversas[1].ultima.texto, '');
  const [iNu, iSemData] = [nu, semData].map((id) => p.anuencias.itens.find((i) => i.id === id));
  assert.deepEqual([iNu.cliente, iNu.parceira, iNu.tese, iNu.msg1Em, iNu.horas, iNu.lembretes, iNu.proximo, iNu.aviso], ['', '', '', '', 5, 0, 'enviar a mensagem 1', '']);
  assert.ok(typeof iNu.numero === 'string' && iNu.numero.length > 0, 'pedido sem número ganha um identificador para a tela');
  // lembretes sem a hora da mensagem 1: as horas contam desde a chegada e o próximo passo é enviar a mensagem 1
  assert.deepEqual([iSemData.horas, iSemData.lembretes, iSemData.proximo], [9, 2, 'enviar a mensagem 1']);
  const m = await a.get(`/api/ia/mensagem1?id=${nu}`, { usuario: COORD_ADM });
  assert.equal(m.status, 200);
  assert.doesNotMatch(JSON.stringify(m.corpo), /undefined|NaN|\[object/);
  assert.match(m.corpo.texto, /^Olá! Tudo bem\?\n\n/);
  assert.match(m.corpo.texto, /O seu caso chegou ao nosso escritório para uma \*ação judicial\*\./);
  assert.deepEqual([m.corpo.cliente, m.corpo.telefone, m.corpo.envios, m.corpo.conferir.length], ['', '', 0, 3]);
  // sem parceira, o aviso é recusado com o motivo; o registro do envio e a resposta funcionam
  assert.equal((await a.post('/api/ia/avisar-parceira', { id: nu, texto: 'Por favor, falem com o cliente.' }, { usuario: COORD_ADM })).status, 409);
  assert.equal((await a.post('/api/ia/msg1-enviada', { id: nu, envios: 0 }, { usuario: COORD_ADM })).status, 200);
  const nao = await a.post('/api/ia/resposta-cliente', { id: nu, resposta: 'nao' }, { usuario: COORD_ADM });
  assert.deepEqual([nao.status, nao.corpo.etapa, nao.corpo.avisos], [200, 'Cliente respondeu NÃO', []]);
  assert.deepEqual(comentariosDe(a, nu).filter((x) => x.startsWith(D.MARCA_DEXSATA)), []);
});

test('virada do dia em Brasília: a simulação e as horas de espera seguem o relógio de Brasília, não o UTC', async (t) => {
  // 16/12/2026 02:30 UTC ainda é terça, 15/12, 23:30 em Brasília: antes de terça, os dois dias úteis seguidos são quinta, 10, e sexta, 11.
  const antes = await cena(t, { relogio: () => new Date('2026-12-16T02:30:00.000Z') });
  let [A, B] = (await antes.get('/api/ia/simulacao', { usuario: COMERCIAL })).corpo.cenarios;
  assert.equal(A.passos[1].mensagens[0].quando, '2026-12-10T09:05:00-03:00');
  assert.deepEqual(B.passos.map((p) => p.quando.slice(0, 10)), ['2026-12-10', '2026-12-11', '2026-12-11']);
  // Uma hora depois já é quarta, 16/12, 00:30 em Brasília: segunda, 14, e terça, 15.
  const depois = await cena(t, { relogio: () => new Date('2026-12-16T03:30:00.000Z') });
  [A, B] = (await depois.get('/api/ia/simulacao', { usuario: COMERCIAL })).corpo.cenarios;
  assert.equal(A.passos[1].mensagens[0].quando, '2026-12-14T09:05:00-03:00');
  assert.deepEqual(B.passos.map((p) => [p.quando.slice(0, 10), p.horas]), [['2026-12-14', 0], ['2026-12-15', 24], ['2026-12-15', 32]]);
  // Mensagem 1 enviada às 23:50 e conferida à 00:30 do dia seguinte: 0h de espera (não 24h, nem número negativo).
  const id = depois.f.novo(FUNIL, ETAPA, { TITLE: 'Virada', CONTACT_ID: depois.f.contato({ nome: 'Lia S. Prates' }), COMPANY_ID: depois.empresas['Revisa Mais Consultoria'], DATE_CREATE: '2026-12-16T01:00:00.000Z', NUMERO: 'SOL-2026-0910', TESE: 'Revisão de veículos', ANURESP: 'Sem resposta', MSG1EM: '2026-12-16T02:50:00.000Z' });
  const futuro = depois.f.novo(FUNIL, ETAPA, { TITLE: 'Relógio adiantado', CONTACT_ID: depois.f.contato({ nome: 'Rui A. Teles' }), DATE_CREATE: '2026-12-16T01:00:00.000Z', NUMERO: 'SOL-2026-0911', ANURESP: 'Sem resposta', MSG1EM: '2026-12-16T09:00:00.000Z' });
  const itens = (await depois.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens;
  assert.deepEqual(itens.map((i) => [i.id, i.horas, i.proximo]).sort((x, y) => x[0] - y[0]), [[id, 0, 'lembrete 1 às 24h'], [futuro, 0, 'lembrete 1 às 24h']]);
});

test('bloco com mais pedidos do que um lote: todos aparecem e o "parceira avisada" não se perde na passagem de um lote para o outro', async (t) => {
  const a = await cena(t);
  const ids = [];
  for (let i = 0; i < 405; i++) ids.push(pedido(a, { cliente: `Cliente ${i}`, numero: `SOL-2026-${String(2000 + i)}`, msg1Ha: 10 + i }));
  const primeiro = ids[0], ultimo = ids.at(-1), outro = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Fora do bloco', numero: 'SOL-2026-0100', msg1Ha: 40 });
  for (const id of [primeiro, ultimo]) assert.equal((await a.post('/api/ia/avisar-parceira', { id, texto: 'Por favor, falem com o cliente.' }, { usuario: COORD_ADM })).status, 200);
  // evento de mesmo título num caso fora do bloco não entra na conta
  a.db.ins('eventos', { caso_id: outro, quando: AGORA, quem_id: '903', quem_nome: 'Patrícia Rocha', tipo: 'parceira', titulo: TITULO_AVISO, texto: 'antigo' });
  const r = await a.get('/api/ia/painel', { usuario: COORD_ADM });
  assert.equal(r.status, 200);
  const itens = r.corpo.anuencias.itens;
  assert.equal(itens.length, 405);
  assert.deepEqual(itens.filter((i) => i.avisadaEm).map((i) => i.id).sort((x, y) => x - y), [primeiro, ultimo]);
  assert.ok(itens.every((i) => i.avisadaEm === '' || i.avisadaEm === AGORA));
});

test('o telefone que vai para o endereço wa.me só tem dígitos, venha como vier do cadastro do Bitrix24', async (t) => {
  const a = await cena(t);
  const com = (valor) => a.f.novo(FUNIL, ETAPA, { TITLE: 'Telefone', CONTACT_ID: a.f.contato({ nome: 'Lia S. Prates', PHONE: [{ VALUE: valor, VALUE_TYPE: 'MOBILE' }] }), DATE_CREATE: ha(5), NUMERO: 'SOL-2026-0910', ANURESP: 'Sem resposta' });
  const casos = [
    ['+55 (51) 99876-5432"><script>alert(1)</script>', ''],          // sobra um dígito do "alert(1)": formato que não dá para reconhecer fica sem número
    ['+55 (51) 99876-5432"><b>oi</b>', '5551998765432'],
    ['(51) 99876-5432?text=oi&phone=5511999999999', ''],
    ['javascript:alert(document.domain)', ''],
    ['51 99876.5432/../../x', '5551998765432'],
    ['０５１ ９９８７６-５４３２', ''],                                   // dígitos de largura cheia não são telefone
  ];
  for (const [valor, esperado] of casos) {
    const r = await a.get(`/api/ia/mensagem1?id=${com(valor)}`, { usuario: COORD_ADM });
    assert.equal(r.status, 200, valor);
    assert.match(r.corpo.telefone, /^\d*$/, valor);
    assert.equal(r.corpo.telefone, esperado, valor);
  }
});

test('textos exportados (module.exports.textos): ACAO_DA_TESE, primeiroNome e whats saem do módulo e são os mesmos que montam a mensagem 1', async (t) => {
  const { textos } = require('../modulos/ia');
  assert.deepEqual(Object.keys(textos).sort(), ['ACAO_DA_TESE', 'MENSAGEM_2', 'MENSAGEM_3', 'REVISAO', 'mensagem1', 'primeiroNome', 'whats']);
  assert.deepEqual(Object.keys(textos.ACAO_DA_TESE), ['Revisão de veículos', 'Revisão de empréstimos', 'Revisão de imóveis', 'Exibição de documentos', 'Busca e apreensão']);
  assert.equal(textos.ACAO_DA_TESE['Revisão de imóveis'], textos.REVISAO);
  assert.equal(textos.ACAO_DA_TESE['Busca e apreensão'], 'a sua *defesa na ação de busca e apreensão*');
  assert.deepEqual(['  Carla M. Ribeiro ', 'Otávio', '', null, undefined].map((x) => textos.primeiroNome(x)), ['Carla', 'Otávio', '', '', '']);
  assert.deepEqual(['(51) 99820-1144', '051 99820-1144', '5551998201144', '+55 51 3333-4444', '9999', '', null].map((x) => textos.whats(x)),
    ['5551998201144', '5551998201144', '5551998201144', '555133334444', '', '', '']);
  // a rota usa os mesmos: a mensagem 1 de cada tese sai com a ação, o primeiro nome e o número deles
  const a = await cena(t);
  for (const tese of Object.keys(textos.ACAO_DA_TESE)) {
    const id = pedido(a, { cliente: 'Carla M. Ribeiro', tese, telefone: '(51) 99820-1144' });
    const m = (await a.get(`/api/ia/mensagem1?id=${id}`, { usuario: COORD_ADM })).corpo;
    assert.ok(m.texto.startsWith(`Olá, ${textos.primeiroNome('Carla M. Ribeiro')}! Tudo bem?`), tese);
    assert.ok(m.texto.includes(`para ${textos.ACAO_DA_TESE[tese]}.`), tese);
    assert.equal(m.telefone, textos.whats('(51) 99820-1144'), tese);
  }
});

test('simulação em qualquer dia do ano: os dois dias do roteiro são úteis, seguidos e já passaram — o "D+1 07:00" cai em dia útil e nenhuma fala tem horário no futuro', async (t) => {
  // Três semanas corridas, com fim de semana, Natal e Ano-Novo no caminho; o relógio fica logo depois da meia-noite de Brasília.
  for (let i = 0; i < 21; i++) {
    const agora = new Date(Date.parse('2026-12-18T03:05:00.000Z') + i * 24 * HORA);
    const a = await cena(t, { relogio: () => agora });
    const hoje = R.hojeBR(agora), nome = `hoje ${hoje}`;
    const [A, B] = (await a.get('/api/ia/simulacao', { usuario: COMERCIAL })).corpo.cenarios;
    const diaA = A.passos[1].mensagens[0].quando.slice(0, 10), diasB = B.passos.map((p) => p.quando.slice(0, 10));
    assert.ok(R.diaUtil(diaA) && R.diaUtil(R.somaDias(diaA, 1)), `${nome}: cenário A em ${diaA} — ele e o dia seguinte são úteis`);
    assert.deepEqual(diasB, [diaA, R.somaDias(diaA, 1), R.somaDias(diaA, 1)], nome);
    assert.ok(R.somaDias(diaA, 1) < hoje, `${nome}: o roteiro termina antes de hoje`);
    assert.ok(R.somaDias(diaA, 1) >= R.somaDias(hoje, -6), `${nome}: e não fica velho (no máximo uma semana atrás)`);
    const falas = [...A.passos, ...B.passos].flatMap((p) => p.mensagens).filter((m) => m.quando);
    assert.ok(falas.length >= 10 && falas.every((m) => Date.parse(m.quando) < agora.getTime()), `${nome}: nenhuma fala no futuro`);
    assert.deepEqual(B.passos.map((p) => p.horas), [0, 24, 32], nome);
    assert.equal(A.passos[0].texto.slice(0, 13), `SOL-${diaA.slice(0, 4)}-0981`, nome);
  }
});

test('GET não muda nada: as rotas que gravam só existem como POST — o mesmo pedido por GET, com os dados no endereço, não é atendido e não grava', async (t) => {
  const a = await cena(t), x = cenaDeAcesso(a);
  const pelaUrl = [
    `/api/ia/assumir?id=${x.c}`, `/api/ia/responder?id=${x.c}&texto=Bom+dia%21+J%C3%A1+vou+te+atender.`, `/api/ia/devolver?id=${x.c}`,
    `/api/ia/msg1-enviada?id=${x.id}&envios=1`, `/api/ia/avisar-parceira?id=${x.id}&texto=Por+favor%2C+falem+com+o+cliente.`,
    `/api/ia/resposta-cliente?id=${x.id}&resposta=sim&como=Respondeu+1+no+WhatsApp+do+escrit%C3%B3rio.`,
  ];
  // Toda rota POST do módulo está na lista: rota nova que grava entra aqui também.
  assert.deepEqual(pelaUrl.map((u) => `POST ${u.split('?')[0]}`).sort(), ROTAS_POR_PERFIL.map(([rota]) => rota).filter((r) => r.startsWith('POST ')).sort());
  const antes = foto(a), etapa = etapaDe(a, x.id);
  for (const caminho of pelaUrl) {
    for (const usuario of [DIRETOR, COORD_ADM, BEATRIZ]) {
      const r = await a.get(caminho, { usuario });
      assert.ok([404, 405].includes(r.status), `GET ${caminho} (${usuario}): veio ${r.status}`);
    }
  }
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, x.id), etapa);
  assert.deepEqual(comentariosDe(a, x.id), []);
  // E as três leituras do módulo, feitas por quem pode tudo, com conversa e pedido de verdade na base, não gravam.
  for (const caminho of [`/api/ia/painel?conversa=${x.c}`, `/api/ia/painel?ia=caroline&estado=aguarda_humano`, `/api/ia/mensagem1?id=${x.id}`, '/api/ia/simulacao']) {
    assert.equal((await a.get(caminho, { usuario: DIRETOR })).status, 200, caminho);
    assert.equal(foto(a), antes, caminho);
  }
});

// ====================================================================================================================
// Segunda revisão: o NÃO não encerra o pedido (contrato, seção 4 — "o pedido fica pendente nessa etapa até o cliente
// esclarecer (aí vale anuencia-sim) ou a parceira pedir o cancelamento") e a resposta do cliente confere o pedido antes da
// transição (contrato, seção 11).
// ====================================================================================================================

test('NÃO registrado: o pedido continua no bloco como "aguardando esclarecimento"; a mensagem 1 não sai mais (409), a parceira ainda pode ser avisada e o SIM depois do NÃO leva o pedido adiante', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30, lembretes: 1 });
  const nao = await a.post('/api/ia/resposta-cliente', { id, resposta: 'nao', como: 'Respondeu "2" no WhatsApp do escritório.' }, { usuario: COORD_ADM });
  assert.deepEqual([nao.status, nao.corpo.etapa, nao.corpo.avisos], [200, 'Cliente respondeu NÃO', []]);
  let item = (await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens.find((i) => i.id === id);
  assert.ok(item, 'o pedido que respondeu NÃO continua no bloco');
  assert.deepEqual([item.nao, Date.parse(item.respondeuEm), item.msg1Em, item.lembretes, item.tom, item.proximo], [true, Date.parse(AGORA), ha(30), 1, 'vermelho', 'aguardar o esclarecimento do cliente']);
  assert.match(item.aviso, /respondeu NÃO à mensagem de confirmação do escritório/);
  // A mensagem 1 não é mais montada nem registrada, e o NÃO não se registra duas vezes: recusas sem gravar.
  const antes = foto(a);
  const m1 = await a.get(`/api/ia/mensagem1?id=${id}`, { usuario: COORD_ADM });
  assert.equal(m1.status, 409);
  assert.match(m1.corpo.erro, /já respondeu NÃO/);
  const envio = await a.post('/api/ia/msg1-enviada', { id, envios: 2 }, { usuario: COORD_ADM });
  assert.equal(envio.status, 409);
  assert.match(envio.corpo.erro, /já respondeu NÃO/);
  assert.equal((await a.post('/api/ia/resposta-cliente', { id, resposta: 'nao' }, { usuario: DIRETOR })).status, 409);
  assert.equal(foto(a), antes);
  assert.equal(Number(bruto(a, id)[dx('LEMBRETES')]), 1);
  // "Avisar parceira agora" vale para o pedido pendente pelo NÃO: a mensagem chega ao Portal e o pedido não muda de etapa.
  const aviso = await a.post('/api/ia/avisar-parceira', { id, texto: item.aviso }, { usuario: COORD_TEC });
  assert.equal(aviso.status, 200);
  assert.ok(comentariosDe(a, id).some((c) => c === `${D.MARCA_DEXSATA} ${item.aviso}`), JSON.stringify(comentariosDe(a, id)));
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Cliente respondeu NÃO'));
  item = (await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens.find((i) => i.id === id);
  assert.deepEqual([item.nao, item.avisadaEm], [true, AGORA]);
  // O cliente esclareceu e concordou: o SIM leva o pedido para a distribuição e ele sai do bloco.
  const sim = await a.post('/api/ia/resposta-cliente', { id, resposta: 'sim', como: 'Ligou para o escritório, esclareceu a dúvida e confirmou: SIM.' }, { usuario: DIRETOR });
  assert.deepEqual([sim.status, sim.corpo.etapa], [200, 'Aguardando distribuição']);
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Aguardando distribuição'));
  assert.equal(bruto(a, id)[dx('ANURESP')], a.f.lista('ANURESP', 'SIM'));
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Anuência do cliente: NÃO', TITULO_AVISO, 'Anuência do cliente: SIM']);
  assert.deepEqual((await a.get('/api/ia/painel', { usuario: COORD_ADM })).corpo.anuencias.itens, []);
});

test('resposta do cliente confere o pedido antes da transição: o que não existe ou é de outro funil dá 404 e o que já saiu da etapa dá 409, sem gravar', async (t) => {
  const a = await cena(t);
  const distribuido = pedido(a, { etapa: 'Aguardando distribuição', msg1Ha: 40 });
  const cancelado = pedido(a, { etapa: 'Cancelada', cliente: 'Rui A. Teles', numero: 'SOL-2026-0911', msg1Ha: 300 });
  const lead = pedido(a, { funil: 'Trabalhista', etapa: 'Novo lead', empresa: '', tese: 'Trabalhista', numero: 'TRB-2026-0001' });
  const antes = foto(a);
  for (const resposta of ['sim', 'nao']) {
    const como = 'Respondeu pelo WhatsApp do escritório.';
    for (const [id, status] of [[999999, 404], [lead, 404], [distribuido, 409], [cancelado, 409]]) {
      const r = await a.post('/api/ia/resposta-cliente', { id, resposta, como }, { usuario: COORD_ADM });
      assert.equal(r.status, status, `${resposta} ${id}`);
      assert.doesNotMatch(r.corpo.erro, /undefined|Error|crm\./, `${resposta} ${id}`);
    }
  }
  assert.equal(foto(a), antes);
  assert.deepEqual([etapaDe(a, distribuido), etapaDe(a, cancelado), etapaDe(a, lead)], [a.f.etapa(FUNIL, 'Aguardando distribuição'), a.f.etapa(FUNIL, 'Cancelada'), a.f.etapa('Trabalhista', 'Novo lead')]);
});

test('os pedidos que responderam NÃO entram no bloco na mesma leitura: o dobro deles custa as mesmas chamadas ao Bitrix24', async (t) => {
  const a = await cena(t);
  const encher = (de, ate) => {
    for (let i = de; i < ate; i++) {
      pedido(a, { cliente: `Cliente ${i}`, numero: `SOL-2026-${String(3000 + i)}`, msg1Ha: 10 + i });
      pedido(a, { etapa: 'Cliente respondeu NÃO', cliente: `Cliente NÃO ${i}`, numero: `SOL-2026-${String(4000 + i)}`, msg1Ha: 40 + i, respondeuHa: 5 });
    }
  };
  const medir = async () => {
    await a.get('/api/ia/painel', { usuario: DIRETOR });
    const antes = a.f.chamadas.length;
    const r = await a.get('/api/ia/painel', { usuario: DIRETOR });
    return { chamadas: a.f.chamadas.length - antes, metodos: a.f.chamadas.slice(antes).map((c) => c.metodo), itens: r.corpo.anuencias.itens };
  };
  encher(0, 6);
  const com6 = await medir();
  encher(6, 12);
  const com12 = await medir();
  assert.deepEqual([com6.itens.length, com12.itens.length], [12, 24]);
  assert.deepEqual(com12.itens.map((i) => i.nao), [...Array(12).fill(false), ...Array(12).fill(true)]);
  assert.equal(com12.chamadas, com6.chamadas, `6+6: ${com6.metodos.join(', ')} · 12+12: ${com12.metodos.join(', ')}`);
  assert.ok(com12.chamadas <= 3, com12.metodos.join(', '));
  assert.equal(com12.metodos.filter((m) => m === 'crm.deal.list').length, 1, 'as duas etapas vêm na mesma consulta');
});
