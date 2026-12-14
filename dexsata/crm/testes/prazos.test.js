'use strict';
// Módulo "prazos" (#prazos, "Meus prazos", página 11 do layout): quem entra em cada rota; o que cada perfil vê (o advogado,
// só o dele; diretoria e coordenação técnica, todos, com o filtro por advogado); a validação da entrada; cada ação no caminho
// feliz, conferida no Bitrix24 de mentira e no banco; a recusa que não grava nada; o arquivo .ics; a calculadora; o modo de
// exemplo; e o número de chamadas ao Bitrix24, que não cresce com o número de casos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const Falso = require('../bitrix-falso');
const Portal = require('../../portal/bitrix');
const IDS = require('../../bitrix/ids.json');
const { dx } = require('../dominio/base');
const Demo = require('../demo');

const AGORA = '2026-12-10T15:00:00.000Z';        // quinta-feira, meio-dia em Brasília
const HOJE = '2026-12-10', ONTEM = '2026-12-09', AMANHA = '2026-12-11', SEGUNDA = '2026-12-14', TERCA = '2026-12-15', QUARTA = '2026-12-16';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, ANDRE = 908, SEM_PERFIL = 999;
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1'), PDF = PDF_BYTES.toString('base64');
const DILIG = 'Diligências da parceira';
const TABELAS = ['auditoria', 'eventos', 'consultas', 'consulta_msgs', 'agenda', 'prazos', 'ia_conversas', 'ia_mensagens'];
const DILIGENCIA = { titulo: 'Documentos do veículo', pedido: 'Precisamos do CRLV e do contrato de financiamento assinado.', itens: ['CRLV', 'Contrato de financiamento'], vence: TERCA, prazoFatal: '2026-12-18' };

const GETS = ['/api/prazos/painel', '/api/prazos/diligencia?id=1', '/api/prazos/diligencia-arquivo?id=1&n=1', `/api/prazos/calcular?inicio=${HOJE}&dias=5&tipo=uteis`,
  '/api/prazos/casos', '/api/prazos/anotacoes?caso=1', '/api/prazos/agenda-ics'];
const POSTS = [
  ['/api/prazos/ciencia', { id: 1 }], ['/api/prazos/pasta-ciencia', { id: 1 }], ['/api/prazos/diligencia-ciencia', { id: 1 }], ['/api/prazos/diligencia-criar', { casoId: 1, ...DILIGENCIA }],
  ['/api/prazos/diligencia-decidir', { id: 1, decisao: 'validar' }], ['/api/prazos/diligencia-prorrogar', { id: 1, vence: QUARTA }],
  ['/api/prazos/diligencia-comentar', { id: 1, texto: 'Precisamos do documento até amanhã.' }],
  ['/api/prazos/compromisso', { titulo: 'Reunião com o cliente', data: AMANHA, hora: '10:00' }], ['/api/prazos/compromisso-apagar', { id: 1 }],
  ['/api/prazos/consulta-abrir', { prazoId: 1, texto: 'Posso pedir a perícia contábil já na réplica?' }], ['/api/prazos/consulta-responder', { id: 1, texto: 'Pode, sim.' }],
  ['/api/prazos/delegar', { responsavelId: ANDRE, titulo: 'Juntar a procuração', prazo: AMANHA }], ['/api/prazos/anotacao', { casoId: 1, texto: 'Cliente pediu retorno por telefone.' }],
];

// Sobe o CRM só com o módulo "prazos", no relógio fixo, com ajudantes para montar casos (Bitrix24 de mentira) e prazos (banco).
async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['prazos'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  const f = a.f, RM = a.empresas['Revisa Mais Consultoria'];
  let seq = 0;
  function novoCaso({ funil = 'Indicações', etapa = 'Protocolada · processo ativo', empresa = RM, advogado = BEATRIZ, cliente = 'Marcos V. Teles', telefone, ...resto } = {}) {
    const n = ++seq, cpf = String(10000000000 + n), numero = `${funil === 'Trabalhista' ? 'TRB' : 'SOL'}-2026-9${String(n).padStart(3, '0')}`;
    const contato = f.contato({ nome: cliente, cpf, ...(telefone ? { telefone } : {}) });
    const pasta = f.pasta(f.pasta(IDS.drive.Clientes, `${cpf} - ${cliente}`), numero);
    const id = f.novo(funil, etapa, {
      TITLE: `${cliente} — caso ${n}`, CONTACT_ID: contato, NUMERO: numero, PASTA: pasta, ...(empresa && funil === 'Indicações' ? { COMPANY_ID: empresa } : {}),
      ...(advogado ? { ADVOGADO: String(advogado), ASSIGNED_BY_ID: advogado } : {}), ...resto,
    });
    return { id, numero, cliente, funil };
  }
  const NOMES = { [BEATRIZ]: 'Dra. Beatriz Lopes', [RENATA]: 'Dra. Renata Moura', [ANDRE]: 'Dr. André Melo' };
  const novoPrazo = (caso, extra = {}) => {
    const advogado = String(extra.advogado_id || BEATRIZ);
    return a.db.ins('prazos', {
      caso_id: caso.id, funil: caso.funil || 'Indicações', cliente: caso.cliente, tipo: 'Petição inicial', nivel: 'N2', prioridade: 'P2', advogado_id: advogado, advogado_nome: NOMES[advogado] || '',
      inicio: ONTEM, data_interna: HOJE, data_fatal: '2026-12-18', status: 'aberto', criado_em: AGORA, ...extra,
    });
  };
  // Tudo o que uma ação poderia gravar: negócios, linha do tempo e tarefas do Bitrix24, e as tabelas do banco.
  const foto = () => {
    const partes = { negocios: [...f.negocios.values()], comentarios: [...f.comentarios.values()], arquivos: [...f.arquivos.keys()], tarefas: [...f.tarefas.values()] };
    for (const n of TABELAS) partes[n] = a.db.all(`SELECT * FROM ${n} ORDER BY 1`);
    return Object.fromEntries(Object.entries(partes).map(([nome, v]) => [nome, JSON.stringify(v)]));
  };
  const mudou = (antes) => { const depois = foto(); return Object.keys(antes).filter((k) => antes[k] !== depois[k]); };
  // A ação tem de ser recusada com o status esperado e não deixar rastro: nem no Bitrix24, nem no banco.
  async function recusa(status, usuario, caminho, corpo, o = {}) {
    const antes = foto(), r = await a.post(caminho, corpo, { usuario, ...o });
    assert.equal(r.status, status, `${caminho} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    assert.deepEqual(mudou(antes), [], `${caminho} foi recusada, mas gravou alguma coisa`);
    return r.corpo && r.corpo.erro;
  }
  async function ok(usuario, caminho, corpo) {
    const r = await a.post(caminho, corpo, { usuario });
    assert.equal(r.status, 200, `${caminho} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  }
  async function painel(usuario, consulta = '') {
    const r = await a.get(`/api/prazos/painel${consulta}`, { usuario });
    assert.equal(r.status, 200, `painel${consulta} como ${usuario}: ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  }
  return {
    a, f, db: a.db, RM, novoCaso, novoPrazo, foto, mudou, recusa, ok, painel,
    portal: Portal.criar(Falso.BASE, f.buscar),
    auditoria: (acao) => a.db.all('SELECT * FROM auditoria WHERE acao = ? ORDER BY id', acao).map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe || 'null') })),
    eventos: (casoId) => a.db.all('SELECT * FROM eventos WHERE caso_id = ? ORDER BY id', casoId),
    comentariosDe: (id) => [...f.comentarios.values()].filter((k) => Number(k.ENTITY_ID) === Number(id)).map((k) => k.COMMENT),
    naEtapa: (id, funil, nome) => assert.equal(f.negocios.get(id).STAGE_ID, f.etapa(funil, nome), `o negócio ${id} deveria estar em "${nome}"`),
  };
}
// Diligência pedida pela Dra. Beatriz no caso e entregue pela parceira pelo Portal (com os dois documentos).
async function diligenciaEntregue(c, caso) {
  const { id } = await c.ok(BEATRIZ, '/api/prazos/diligencia-criar', { casoId: caso.id, ...DILIGENCIA });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);
  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv.pdf', PDF);
  await c.portal.anexarPrazo(c.RM, id, 2, 'contrato.pdf', PDF);
  await c.portal.entregar(c.RM, id);
  return id;
}

// ---------- quem entra ----------

test('as rotas do módulo: leitura com "prazos" em ver e cada ação com "prazos" em editar, uma rota POST por ação', async (t) => {
  const c = await cena(t);
  const regras = Object.fromEntries(c.a.app.rotas.filter((r) => r.caminho.startsWith('/api/prazos/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  const esperadas = [...GETS.map((g) => `GET ${g.split('?')[0]}`), ...POSTS.map(([p]) => `POST ${p}`)].sort();
  assert.deepEqual(Object.keys(regras).sort(), esperadas);
  for (const [chave, regra] of Object.entries(regras)) assert.deepEqual(regra, { modulo: 'prazos', acao: chave.startsWith('GET') ? 'ver' : 'editar' }, chave);
  assert.deepEqual(c.a.app.selos, ['prazos']);
});

test('sem perfil no CRM (999) e financeiro (sem o módulo) não entram em rota nenhuma e não gravam nada', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso();
  c.novoPrazo(caso);
  for (const usuario of [SEM_PERFIL, FINANCEIRO]) {
    const antes = c.foto();
    for (const caminho of GETS) assert.equal((await c.a.get(caminho, { usuario })).status, 403, `${caminho} como ${usuario}`);
    for (const [caminho, corpo] of POSTS) assert.equal((await c.a.post(caminho, corpo, { usuario })).status, 403, `${caminho} como ${usuario}`);
    assert.deepEqual(c.mudou(antes), []);
  }
  const selos = await c.a.get('/api/selos', { usuario: FINANCEIRO });
  assert.equal(selos.status, 200);
  assert.equal(selos.corpo.prazos, 0);
});

test('POST sem o cabeçalho X-DX é recusado (403) em toda ação, mesmo com o pedido válido, e não grava nada', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso();
  const prazo = c.novoPrazo(caso);
  const validos = {
    '/api/prazos/ciencia': { id: prazo }, '/api/prazos/compromisso': { titulo: 'Reunião com o cliente', data: AMANHA, hora: '10:00' },
    '/api/prazos/consulta-abrir': { prazoId: prazo, texto: 'Posso pedir a perícia contábil já na réplica?' }, '/api/prazos/anotacao': { casoId: caso.id, texto: 'Cliente pediu retorno.' },
    '/api/prazos/diligencia-criar': { casoId: caso.id, ...DILIGENCIA }, '/api/prazos/delegar': { responsavelId: ANDRE, titulo: 'Juntar a procuração', prazo: AMANHA },
  };
  for (const [caminho, corpo] of POSTS) await c.recusa(403, BEATRIZ, caminho, validos[caminho] || corpo, { semXDX: true });
});

// O comercial só alcança os casos do funil Trabalhista (o perfil dele não tem Indicações): o prazo de Indicações não existe
// para ele (D.prazos, revisão de segurança da base).
test('coordenação administrativa e comercial só leem: a tela abre sem ações e todo POST é recusado sem gravar', async (t) => {
  const c = await cena(t);
  const indicacao = c.novoCaso(), trabalhista = c.novoCaso({ funil: 'Trabalhista', cliente: 'Rui T. Campos' });
  const doIndicacoes = c.novoPrazo(indicacao), doTrabalhista = c.novoPrazo(trabalhista);
  for (const [usuario, caso, prazo, outro] of [[COORD_ADM, indicacao, doIndicacoes, doTrabalhista], [COMERCIAL, trabalhista, doTrabalhista, null]]) {
    const p = await c.painel(usuario);
    assert.equal(p.pode.editar, false, `${usuario}`);
    assert.equal(p.consultas, null, `${usuario}: consulta ao supervisor é do advogado e do supervisor`);
    const esperados = [[prazo, false], ...(outro ? [[outro, false]] : [])].sort((x, y) => x[0] - y[0]);
    assert.deepEqual(p.prazos.map((x) => [x.id, x.daCiencia]).sort((x, y) => x[0] - y[0]), esperados, `${usuario} vê o prazo e não dá ciência por ninguém`);
    if (usuario === COMERCIAL) assert.ok(!p.prazos.some((x) => x.id === doIndicacoes), 'o comercial não vê o prazo de Indicações');
    await c.recusa(403, usuario, '/api/prazos/ciencia', { id: prazo });
    await c.recusa(403, usuario, '/api/prazos/compromisso', { titulo: 'Reunião', data: AMANHA });
    await c.recusa(403, usuario, '/api/prazos/anotacao', { casoId: caso.id, texto: 'Cliente pediu retorno.' });
    await c.recusa(403, usuario, '/api/prazos/delegar', { responsavelId: ANDRE, titulo: 'Juntar a procuração', prazo: AMANHA });
  }
});

test('nenhuma leitura (GET) grava: ciência, histórico e auditoria só saem das rotas POST', async (t) => {
  const c = await cena(t);
  const caso = c.novoCaso();
  c.novoPrazo(caso);
  const dil = await diligenciaEntregue(c, caso);
  const antes = c.foto();
  for (const caminho of ['/api/prazos/painel', '/api/prazos/painel?periodo=mes', `/api/prazos/diligencia?id=${dil}`, `/api/prazos/diligencia-arquivo?id=${dil}&n=1`,
    `/api/prazos/calcular?inicio=${HOJE}&dias=5&tipo=uteis`, '/api/prazos/casos', `/api/prazos/anotacoes?caso=${caso.id}`, '/api/prazos/agenda-ics']) {
    assert.equal((await c.a.get(caminho, { usuario: BEATRIZ })).status, 200, caminho);
  }
  assert.equal((await c.a.get('/api/selos', { usuario: BEATRIZ })).status, 200);
  assert.deepEqual(c.mudou(antes), []);
});

// ---------- o que cada um vê ----------

test('advogado vê só o dele: o filtro por advogado é ignorado e o que é de outro advogado não existe para ele', async (t) => {
  const c = await cena(t);
  const dela = c.novoCaso({ cliente: 'Ana C. Prado' }), daRenata = c.novoCaso({ cliente: 'Paulo R. Antunes', advogado: RENATA });
  const meu = c.novoPrazo(dela, { tipo: 'Réplica', prioridade: 'P1' }), outro = c.novoPrazo(daRenata, { advogado_id: String(RENATA) });
  c.db.ins('agenda', { usuario_id: String(RENATA), data: AMANHA, hora: '09:00', titulo: 'Reunião da Renata', tipo: 'reuniao', criado_em: AGORA });

  for (const consulta of ['', `?advogado=${RENATA}`]) {
    const p = await c.painel(BEATRIZ, consulta);
    assert.deepEqual(p.prazos.map((x) => x.id), [meu], consulta);
    assert.deepEqual(p.dono, { id: String(BEATRIZ), nome: 'Dra. Beatriz Lopes' });
    assert.equal(p.filtros.advogado, '');
    assert.deepEqual(p.advogados, [], 'o advogado não recebe a lista do filtro');
    assert.equal(p.pode.todos, false);
    assert.ok(!JSON.stringify(p.agenda).includes('Reunião da Renata'), 'a agenda é só a dele');
  }
  await c.recusa(404, BEATRIZ, '/api/prazos/ciencia', { id: outro });
  await c.recusa(404, BEATRIZ, '/api/prazos/anotacao', { casoId: daRenata.id, texto: 'Anotação no caso da colega.' });
  await c.recusa(404, BEATRIZ, '/api/prazos/consulta-abrir', { prazoId: outro, texto: 'Consulta sobre o prazo da colega.' });
  await c.recusa(404, BEATRIZ, '/api/prazos/diligencia-criar', { casoId: daRenata.id, ...DILIGENCIA });
  assert.equal((await c.a.get(`/api/prazos/anotacoes?caso=${daRenata.id}`, { usuario: BEATRIZ })).status, 404);
  const casos = await c.a.get('/api/prazos/casos', { usuario: BEATRIZ });
  assert.deepEqual(casos.corpo.casos.map((k) => k.id), [dela.id]);
});

test('coordenação técnica vê todos os advogados e filtra por um; advogado fora da lista é recusado', async (t) => {
  const c = await cena(t);
  const dela = c.novoCaso({ cliente: 'Ana C. Prado' }), daRenata = c.novoCaso({ cliente: 'Paulo R. Antunes', advogado: RENATA });
  const meu = c.novoPrazo(dela, { prioridade: 'P1' }), outro = c.novoPrazo(daRenata, { advogado_id: String(RENATA) });

  const todos = await c.painel(COORD_TEC);
  assert.deepEqual(todos.prazos.map((x) => [x.id, x.advogado]), [[meu, 'Dra. Beatriz Lopes'], [outro, 'Dra. Renata Moura']]);
  assert.equal(todos.dono, null);
  assert.equal(todos.pode.todos, true);
  assert.equal(todos.pode.supervisor, true);
  assert.deepEqual(todos.advogados.map((x) => x.nome), ['Dr. André Melo', 'Dr. Rodrigo Pires', 'Dra. Beatriz Lopes', 'Dra. Juliana Reis', 'Dra. Renata Moura']);
  assert.deepEqual(todos.prazos.map((x) => x.daCiencia), [false, false], 'coordenação não dá ciência pelo advogado');

  const daRenataSo = await c.painel(COORD_TEC, `?advogado=${RENATA}`);
  assert.deepEqual(daRenataSo.prazos.map((x) => x.id), [outro]);
  assert.deepEqual(daRenataSo.dono, { id: String(RENATA), nome: 'Dra. Renata Moura' });
  assert.equal(daRenataSo.filtros.advogado, String(RENATA));

  for (const ruim of [COORD_ADM, 'abc', 123456]) assert.equal((await c.a.get(`/api/prazos/painel?advogado=${ruim}`, { usuario: COORD_TEC })).status, 400, String(ruim));
  assert.equal((await c.a.get(`/api/prazos/painel?advogado=${RENATA}`, { usuario: DIRETOR })).status, 200);
});

test('a tabela vem por prioridade (P1, P2, automático, P3) e os períodos Hoje, Semana, Mês e o dia escolhido mudam a lista', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso();
  const p2 = c.novoPrazo(k, { tipo: 'Emenda à inicial', prioridade: 'P2' });
  const p1 = c.novoPrazo(k, { tipo: 'Réplica', prioridade: 'P1', processo: '5001234-59.2026.8.21.0001', data_fatal: AMANHA });
  const auto = c.novoPrazo(k, { tipo: 'Dar andamento', prioridade: 'P2', auto: 1, data_fatal: null });
  const atrasado = c.novoPrazo(k, { tipo: 'Provas', prioridade: 'P3', data_interna: ONTEM });
  const amanha = c.novoPrazo(k, { tipo: 'Contrarrazões', prioridade: 'P1', data_interna: AMANHA });
  const noMes = c.novoPrazo(k, { tipo: 'Apelação', prioridade: 'P2', data_interna: '2026-12-28', data_fatal: '2027-01-05' });
  c.novoPrazo(k, { tipo: 'Recurso especial', prioridade: 'P1', data_interna: '2027-02-10', data_fatal: '2027-02-20' });       // além do mês
  c.novoPrazo(k, { tipo: 'Manifestação', status: 'cumprido', cumprido_em: '2026-12-09T18:00:00.000Z' });
  c.novoPrazo(k, { tipo: 'Manifestação antiga', status: 'cumprido', cumprido_em: '2026-11-20T18:00:00.000Z' });
  c.novoPrazo(k, { tipo: 'Cancelado', status: 'cancelado' });

  const hoje = await c.painel(BEATRIZ);
  assert.deepEqual(hoje.prazos.map((x) => [x.id, x.etiqueta]), [[p1, 'P1'], [p2, 'P2'], [auto, 'Auto'], [atrasado, 'P3']]);
  assert.deepEqual(hoje.prazos.map((x) => x.atrasado), [false, false, false, true]);
  assert.equal(hoje.prazos[0].sub, '5001234-59.2026.8.21.0001');
  assert.equal(hoje.prazos[0].daCiencia, true);
  assert.deepEqual(hoje.indicadores, { hoje: 3, atraso: 1, semana: 4, cumpridosMes: 1, clientes: 0 });
  assert.deepEqual(hoje.proximos, [{ dia: HOJE, total: 3 }, { dia: AMANHA, total: 1 }, { dia: SEGUNDA, total: 0 }, { dia: TERCA, total: 0 }, { dia: QUARTA, total: 0 }]);
  assert.deepEqual(hoje.parametros, { diasAndamento: null, paradoDias: hoje.parametros.paradoDias }, 'sem parâmetro definido a tela mostra o colchete');

  assert.deepEqual((await c.painel(BEATRIZ, '?periodo=semana')).prazos.map((x) => x.id), [p1, amanha, p2, auto, atrasado]);
  assert.deepEqual((await c.painel(BEATRIZ, '?periodo=mes')).prazos.map((x) => x.id), [p1, amanha, p2, noMes, auto, atrasado]);
  assert.deepEqual((await c.painel(BEATRIZ, `?dia=${AMANHA}`)).prazos.map((x) => x.id), [amanha]);
  const proxima = await c.painel(BEATRIZ, '?periodo=semana&semana=1');
  assert.deepEqual(proxima.semana, { de: '2026-12-17', ate: '2026-12-23' });
  assert.deepEqual(proxima.prazos.map((x) => x.id), []);
});

test('o painel valida período, semana, dia e advogado (400) e não grava nada', async (t) => {
  const c = await cena(t);
  c.novoPrazo(c.novoCaso());
  const antes = c.foto();
  for (const consulta of ['?periodo=ano', '?periodo=HOJE', '?semana=4', '?semana=-1', '?semana=x', '?dia=2026-02-30', '?dia=10/12/2026', `?dia=${ONTEM}`, '?dia=2027-03-01']) {
    const r = await c.a.get(`/api/prazos/painel${consulta}`, { usuario: BEATRIZ });
    assert.equal(r.status, 400, consulta);
    assert.ok(typeof r.corpo.erro === 'string' && r.corpo.erro.length > 5, consulta);
  }
  assert.deepEqual(c.mudou(antes), []);
});

test('novas pastas distribuídas: as da conferência de Indicações e as trabalhistas com a advogada, só as dela', async (t) => {
  const c = await cena(t);
  const conferir = c.novoCaso({ cliente: 'Carla M. Ribeiro', etapa: 'Com o advogado · conferência' });
  const trabalhista = c.novoCaso({ cliente: 'Diego S. Rocha', funil: 'Trabalhista', etapa: 'Pasta com a advogada' });
  c.novoCaso({ cliente: 'Caso de outra', etapa: 'Com o advogado · conferência', advogado: RENATA });
  c.novoCaso({ cliente: 'Já protocolado' });

  const p = await c.painel(BEATRIZ);
  assert.deepEqual(p.pastas.map((x) => [x.id, x.funil, x.cliente, x.empresa]).sort((a, b) => a[0] - b[0]),
    [[conferir.id, 'Indicações', 'Carla M. Ribeiro', 'Revisa Mais Consultoria'], [trabalhista.id, 'Trabalhista', 'Diego S. Rocha', '']]);
  for (const x of p.pastas) assert.ok(Number.isInteger(x.docs.total) && Number.isInteger(x.docs.pendentes), 'contagem de documentos sem undefined');
  assert.deepEqual((await c.painel(RENATA)).pastas.map((x) => x.cliente), ['Caso de outra']);
});

test('agenda da semana: prazos pela data interna, audiência do caso, vencimento da parceira e compromissos de quem pede', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Vera L. Campos', AUDIENCIA: true, AUDEM: '2026-12-14T13:00:00.000Z' });        // segunda, 10h em Brasília
  const prazo = c.novoPrazo(k, { tipo: 'Réplica', prioridade: 'P1', data_interna: TERCA });
  const { id: dil } = await c.ok(BEATRIZ, '/api/prazos/diligencia-criar', { casoId: k.id, ...DILIGENCIA, vence: QUARTA });
  const { id: meu } = await c.ok(BEATRIZ, '/api/prazos/compromisso', { titulo: 'Retorno à cliente', detalhe: 'Explicar a emenda', data: AMANHA, hora: '14:00' });
  c.db.ins('agenda', { usuario_id: String(RENATA), data: AMANHA, hora: '09:00', titulo: 'Compromisso da Renata', tipo: 'compromisso', criado_em: AGORA });

  const p = await c.painel(BEATRIZ);
  const dia = (d) => p.agenda.dias.find((x) => x.dia === d).itens;
  assert.deepEqual(p.agenda.dias.map((x) => x.dia), [HOJE, AMANHA, SEGUNDA, TERCA, QUARTA]);
  assert.deepEqual(dia(AMANHA), [{ tipo: 'compromisso', agendaId: meu, hora: '14:00', titulo: 'Retorno à cliente', detalhe: 'Explicar a emenda', apaga: true }]);
  assert.deepEqual(dia(SEGUNDA).map((x) => [x.tipo, x.hora, x.casoId]), [['audiencia', '10:00', k.id]]);
  assert.deepEqual(dia(TERCA).map((x) => [x.tipo, x.id]), [['prazo', prazo]]);
  assert.deepEqual(dia(QUARTA).map((x) => [x.tipo, x.id, x.titulo]), [['parceira', dil, 'Prazo da parceira vence']]);
  assert.deepEqual(p.comParceira.map((x) => x.id), [dil]);
  // A audiência que ela lançou à mão no caso substitui a do caso e continua levando à pasta, com a lixeira.
  const aMao = c.db.ins('agenda', { usuario_id: String(BEATRIZ), data: SEGUNDA, hora: '10:00', titulo: 'Audiência de instrução', detalhe: 'Videoconferência', tipo: 'audiencia', caso_id: k.id, criado_em: AGORA });
  assert.deepEqual((await c.painel(BEATRIZ)).agenda.dias.find((x) => x.dia === SEGUNDA).itens,
    [{ tipo: 'audiencia', agendaId: aMao, hora: '10:00', titulo: 'Audiência de instrução', detalhe: 'Videoconferência', apaga: true, casoId: k.id, funil: 'Indicações' }]);

  // A coordenação técnica, filtrando pela advogada, vê a agenda dela e não apaga o compromisso de outra pessoa.
  const coord = await c.painel(COORD_TEC, `?advogado=${BEATRIZ}`);
  assert.equal(coord.agenda.dono, 'Dra. Beatriz Lopes');
  assert.deepEqual(coord.agenda.dias.find((x) => x.dia === AMANHA).itens.map((x) => [x.titulo, x.apaga]), [['Retorno à cliente', false]]);
  // Outra semana: o seletor vai até a quarta semana, de cinco em cinco dias úteis (25/12 e 1º/1 não contam).
  assert.deepEqual((await c.painel(BEATRIZ, '?semana=2')).semana, { de: '2026-12-24', ate: '2026-12-31' });
  assert.deepEqual((await c.painel(BEATRIZ, '?semana=3')).semana, { de: '2027-01-01', ate: '2027-01-08' });
});

test('clientes aguardando: as conversas da IA que pedem um humano nos casos do advogado (e do filtro, para a coordenação)', async (t) => {
  const c = await cena(t);
  const dela = c.novoCaso({ cliente: 'Ana C. Prado' }), daRenata = c.novoCaso({ cliente: 'Paulo R. Antunes', advogado: RENATA });
  c.novoPrazo(dela);
  c.novoPrazo(daRenata, { advogado_id: String(RENATA) });
  const conversa = (caso, estado, desde) => c.db.ins('ia_conversas', { caso_id: caso.id, ia: 'caroline', cliente: caso.cliente, estado, aguarda_desde: desde, atualizado_em: desde });
  const ana = conversa(dela, 'aguarda_humano', '2026-12-10T13:20:00.000Z');
  conversa(daRenata, 'aguarda_humano', '2026-12-10T14:00:00.000Z');
  conversa(dela, 'ativa', null);

  const p = await c.painel(BEATRIZ);
  assert.equal(p.indicadores.clientes, 1);
  assert.deepEqual(p.alertas.clientes, { total: 1, itens: [{ id: ana, cliente: 'Ana C. Prado', desde: '2026-12-10T13:20:00.000Z' }] });
  assert.equal(p.pode.ia, true);
  assert.equal((await c.painel(COORD_TEC)).indicadores.clientes, 2);
  assert.deepEqual((await c.painel(COORD_TEC, `?advogado=${BEATRIZ}`)).alertas.clientes.itens.map((x) => x.cliente), ['Ana C. Prado']);
  assert.deepEqual((await c.painel(COORD_TEC, `?advogado=${ANDRE}`)).alertas.clientes.itens, []);
});

test('selo do menu: prazos em curso com data interna até hoje — os dele para o advogado, de todos para a coordenação', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso(), r = c.novoCaso({ advogado: RENATA });
  c.novoPrazo(k);
  c.novoPrazo(k, { data_interna: ONTEM, status: 'com_supervisor' });
  c.novoPrazo(k, { data_interna: AMANHA });
  c.novoPrazo(k, { status: 'cumprido', cumprido_em: AGORA });
  c.novoPrazo(r, { advogado_id: String(RENATA) });
  const selo = async (usuario) => (await c.a.get('/api/selos', { usuario })).corpo.prazos;
  assert.equal(await selo(BEATRIZ), 2);
  assert.equal(await selo(RENATA), 1);
  assert.equal(await selo(COORD_TEC), 3);
});

test('real e vazio: o painel de quem ainda não tem nada vem com zeros e listas vazias, nunca undefined ou NaN', async (t) => {
  const c = await cena(t);
  const p = await c.painel(BEATRIZ);
  assert.deepEqual(p.indicadores, { hoje: 0, atraso: 0, semana: 0, cumpridosMes: 0, clientes: 0 });
  assert.deepEqual([p.prazos, p.pastas, p.retornos, p.comParceira, p.alertas.clientes.itens, p.alertas.coordenacao.pecas, p.alertas.coordenacao.avisos], [[], [], [], [], [], [], []]);
  assert.deepEqual(p.agenda.dias.map((x) => x.itens.length), [0, 0, 0, 0, 0]);
  assert.deepEqual(p.consultas, { aguardando: 0, respondidas: 0, itens: [], prazos: [] });
  assert.ok(!/undefined|NaN/.test(JSON.stringify(p)));
});

// ---------- ações ----------

test('"Abrir" dá ciência do prazo uma vez só, quando quem abre é o advogado; coordenação abre sem dar ciência por ele', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso(), prazo = c.novoPrazo(k, { tipo: 'Réplica' });
  assert.deepEqual(await c.ok(COORD_TEC, '/api/prazos/ciencia', { id: prazo }), { ok: true, cienciaEm: '' });
  assert.equal(c.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', prazo).ciencia_em, null);

  const r = await c.ok(BEATRIZ, '/api/prazos/ciencia', { id: prazo });
  assert.equal(r.cienciaEm, AGORA);
  assert.equal(c.db.get('SELECT ciencia_em FROM prazos WHERE id = ?', prazo).ciencia_em, AGORA);
  assert.deepEqual(c.eventos(k.id).map((e) => [e.tipo, e.titulo, e.prazo_id]), [['prazo', 'Ciência do prazo', prazo]]);
  assert.equal(c.auditoria('prazos.ciencia').length, 1);
  assert.equal((await c.painel(BEATRIZ)).prazos[0].daCiencia, false);

  await c.recusa(200, BEATRIZ, '/api/prazos/ciencia', { id: prazo });          // de novo: nada a gravar
  for (const id of [0, -1, 'x', '1; DROP', 99999]) await c.recusa(id === 99999 ? 404 : 400, BEATRIZ, '/api/prazos/ciencia', { id });
});

test('"Criar prazo para parceira": a diligência nasce no funil dela, ligada ao caso; entrada ruim e caso sem parceira não gravam', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Maria A. Souza' }), semParceira = c.novoCaso({ cliente: 'Cadastro manual', empresa: null });
  const { id } = await c.ok(BEATRIZ, '/api/prazos/diligencia-criar', { casoId: k.id, ...DILIGENCIA });
  const d = c.f.negocios.get(id);
  c.naEtapa(id, DILIG, 'Novo · dar ciência');
  assert.equal(d.TITLE, DILIGENCIA.titulo);
  assert.equal(Number(d.COMPANY_ID), c.RM);
  assert.equal(Number(d[dx('CASO')]), k.id);
  assert.ok(String(d[dx('VENCE')]).startsWith(TERCA));
  assert.deepEqual(c.auditoria('diligencias.criar').map((l) => l.alvo), [`diligencia:${id}`]);
  assert.deepEqual(c.eventos(k.id).map((e) => e.titulo), ['Diligência pedida à parceira']);

  const ruins = [{ titulo: 'Doc' }, { pedido: 'curto' }, { vence: ONTEM }, { vence: '2026-13-01' }, { prazoFatal: AMANHA }, { itens: ['CRLV', 'crlv'] }, { itens: 'CRLV' }, { casoId: 'x' }];
  for (const ruim of ruins) await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-criar', { casoId: k.id, ...DILIGENCIA, ...ruim });
  assert.match(await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-criar', { casoId: semParceira.id, ...DILIGENCIA }), /não tem empresa parceira/);
  await c.recusa(404, BEATRIZ, '/api/prazos/diligencia-criar', { casoId: 987654, ...DILIGENCIA });
  await c.recusa(403, COORD_ADM, '/api/prazos/diligencia-criar', { casoId: k.id, ...DILIGENCIA });
});

test('retorno da parceira: aparece para validar, "Abrir e dar ciência" registra uma vez no histórico e o documento baixa', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'José P. Lima' });
  const id = await diligenciaEntregue(c, k);

  const p = await c.painel(BEATRIZ);
  assert.deepEqual(p.retornos.map((r) => [r.id, r.cliente, r.entregues, r.daCiencia, r.ciencia]), [[id, 'José P. Lima', ['CRLV', 'Contrato de financiamento'], true, '']]);
  assert.deepEqual([p.alertas.retornos.total, p.alertas.retornos.documentos, p.alertas.retornos.baixas], [1, 2, 0]);

  // A coordenação abre o retorno sem dar ciência pela advogada.
  const coord = await c.ok(COORD_TEC, '/api/prazos/diligencia-ciencia', { id });
  assert.equal(coord.ciencia, '');
  assert.equal(c.auditoria('prazos.diligencia-ciencia').length, 0);

  const aberto = await c.ok(BEATRIZ, '/api/prazos/diligencia-ciencia', { id });
  assert.equal(aberto.ciencia, AGORA);
  assert.equal(aberto.pedido, DILIGENCIA.pedido);
  assert.deepEqual(aberto.itens.map((i) => [i.n, i.nome, !!i.arquivo]), [[1, 'CRLV', true], [2, 'Contrato de financiamento', true]]);
  assert.deepEqual(aberto.pode, { decidir: true, prorrogar: false, responder: true });
  const ciencias = () => c.eventos(k.id).filter((e) => e.titulo === 'Ciência do retorno da parceira');
  assert.deepEqual(ciencias().map((e) => e.texto), [`${DILIGENCIA.titulo} (diligência nº ${id}, retorno 1)`]);
  await c.ok(BEATRIZ, '/api/prazos/diligencia-ciencia', { id });
  assert.equal(ciencias().length, 1, 'a ciência do mesmo retorno não se repete');
  assert.equal(c.auditoria('prazos.diligencia-ciencia').length, 1);
  assert.equal((await c.painel(BEATRIZ)).retornos[0].daCiencia, false);

  const arquivo = await c.a.get(`/api/prazos/diligencia-arquivo?id=${id}&n=2`, { usuario: BEATRIZ });
  assert.equal(arquivo.status, 200);
  assert.deepEqual(arquivo.bytes, PDF_BYTES);
  assert.match(arquivo.cabecalhos['content-disposition'], /^attachment; filename="contrato\.pdf"/);
  for (const n of [0, 21, 'x']) assert.equal((await c.a.get(`/api/prazos/diligencia-arquivo?id=${id}&n=${n}`, { usuario: BEATRIZ })).status, 400, String(n));
  assert.equal((await c.a.get(`/api/prazos/diligencia-arquivo?id=${id}&n=1`, { usuario: RENATA })).status, 404, 'de caso de outro advogado');
  assert.equal((await c.a.get(`/api/prazos/diligencia?id=${id}`, { usuario: RENATA })).status, 404);
});

test('validar e recusar com orientação: o Bitrix24 recebe a decisão; recusa sem orientação ou decisão estranha não grava', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso();
  const id = await diligenciaEntregue(c, k);
  await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'recusar' });
  await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'recusar', orientacao: 'curta' });
  await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'aprovar' });
  await c.recusa(404, RENATA, '/api/prazos/diligencia-decidir', { id, decisao: 'validar' });
  await c.recusa(403, COMERCIAL, '/api/prazos/diligencia-decidir', { id, decisao: 'validar' });

  const orientacao = 'O CRLV está ilegível: envie nova digitalização, frente e verso.';
  assert.deepEqual(await c.ok(BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'recusar', orientacao }), { ok: true, etapa: 'Em andamento' });
  c.naEtapa(id, DILIG, 'Em andamento');
  assert.equal(c.f.negocios.get(id)[dx('ORIENT')], orientacao);
  assert.deepEqual(c.comentariosDe(id), [`${Portal.MARCA_DEXSATA} ${orientacao}`]);

  await c.portal.anexarPrazo(c.RM, id, 1, 'crlv-novo.pdf', PDF);
  await c.portal.entregar(c.RM, id);
  assert.deepEqual(await c.ok(BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'validar' }), { ok: true, etapa: 'Cumprido e baixado' });
  c.naEtapa(id, DILIG, 'Cumprido e baixado');
  await c.recusa(409, BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'validar' });
  assert.deepEqual((await c.painel(BEATRIZ)).retornos, []);
});

test('prorrogar e responder à parceira: novo vencimento até o prazo fatal e mensagem com a marca do escritório', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso();
  const { id } = await c.ok(BEATRIZ, '/api/prazos/diligencia-criar', { casoId: k.id, ...DILIGENCIA });
  await c.portal.ciencia(c.RM, id, 'Ana da Revisa', AGORA);

  await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-prorrogar', { id, vence: '2026-12-21' });        // além do prazo fatal (18/12)
  await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-prorrogar', { id, vence: 'amanhã' });
  await c.recusa(409, BEATRIZ, '/api/prazos/diligencia-decidir', { id, decisao: 'validar' });             // ainda com a parceira
  assert.deepEqual(await c.ok(BEATRIZ, '/api/prazos/diligencia-prorrogar', { id, vence: QUARTA, resposta: 'Pode ser até quarta.' }), { ok: true, vence: QUARTA });
  assert.ok(String(c.f.negocios.get(id)[dx('VENCE')]).startsWith(QUARTA));

  await c.recusa(400, BEATRIZ, '/api/prazos/diligencia-comentar', { id, texto: '' });
  await c.recusa(404, RENATA, '/api/prazos/diligencia-comentar', { id, texto: 'Mensagem de outra advogada.' });
  const texto = 'Por favor, envie também o comprovante de residência.';
  await c.ok(BEATRIZ, '/api/prazos/diligencia-comentar', { id, texto });
  assert.ok(c.comentariosDe(id).includes(`${Portal.MARCA_DEXSATA} ${texto}`));
  assert.ok(c.auditoria('diligencias.comentar').length === 1);
});

test('"+ Compromisso": entra na agenda de quem pede; entrada ruim não grava; só o dono apaga', async (t) => {
  const c = await cena(t);
  const { id } = await c.ok(BEATRIZ, '/api/prazos/compromisso', { titulo: '  Reunião   com o cliente ', detalhe: 'Levar a minuta', data: AMANHA, hora: '10:30', tipo: 'reuniao' });
  const linha = c.db.get('SELECT usuario_id, data, hora, titulo, detalhe, tipo FROM agenda WHERE id = ?', id);
  assert.deepEqual({ ...linha }, { usuario_id: String(BEATRIZ), data: AMANHA, hora: '10:30', titulo: 'Reunião com o cliente', detalhe: 'Levar a minuta', tipo: 'reuniao' });
  assert.deepEqual(c.auditoria('prazos.compromisso').map((l) => l.alvo), [`agenda:${id}`]);

  const ruins = [{ titulo: 'x' }, { titulo: 'y'.repeat(121) }, { data: ONTEM }, { data: '2026-02-30' }, { data: '2029-01-01' }, { hora: '24:00' }, { hora: '9h' }, { tipo: 'festa' }, { detalhe: 'z'.repeat(301) }, { titulo: ['lista'] }];
  for (const ruim of ruins) await c.recusa(400, BEATRIZ, '/api/prazos/compromisso', { titulo: 'Reunião', data: AMANHA, hora: '10:00', ...ruim });

  await c.recusa(404, RENATA, '/api/prazos/compromisso-apagar', { id });
  await c.recusa(404, COORD_TEC, '/api/prazos/compromisso-apagar', { id });
  await c.ok(BEATRIZ, '/api/prazos/compromisso-apagar', { id });
  assert.equal(c.db.get('SELECT COUNT(*) AS n FROM agenda').n, 0);
  assert.equal(c.auditoria('prazos.compromisso-apagar').length, 1);
  await c.recusa(404, BEATRIZ, '/api/prazos/compromisso-apagar', { id });
});

test('consulta ao supervisor: o advogado abre num prazo em curso dele, o supervisor responde e a tela mostra a conversa', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Joana L. Mota' }), r = c.novoCaso({ advogado: RENATA });
  const prazo = c.novoPrazo(k, { tipo: 'Apelação' }), cumprido = c.novoPrazo(k, { status: 'cumprido', cumprido_em: AGORA }), daRenata = c.novoPrazo(r, { advogado_id: String(RENATA) });

  await c.recusa(400, BEATRIZ, '/api/prazos/consulta-abrir', { prazoId: prazo, texto: 'curta' });
  await c.recusa(409, BEATRIZ, '/api/prazos/consulta-abrir', { prazoId: cumprido, texto: 'Consulta sobre um prazo já cumprido.' });
  await c.recusa(404, BEATRIZ, '/api/prazos/consulta-abrir', { prazoId: daRenata, texto: 'Consulta sobre o prazo da colega.' });

  const texto = '@Carlos Mendes a sentença não analisou a capitalização de juros. Recorro só desse ponto?';
  const { id } = await c.ok(BEATRIZ, '/api/prazos/consulta-abrir', { prazoId: prazo, texto });
  assert.deepEqual({ ...c.db.get('SELECT prazo_id, caso_id, autor_id, assunto, status FROM consultas WHERE id = ?', id) },
    { prazo_id: prazo, caso_id: k.id, autor_id: String(BEATRIZ), assunto: 'Apelação · Joana L. Mota', status: 'aguardando' });
  assert.deepEqual(c.db.all('SELECT texto FROM consulta_msgs WHERE consulta_id = ?', id).map((m) => m.texto), [texto]);
  assert.equal((await c.painel(BEATRIZ)).consultas.aguardando, 1);

  await c.recusa(404, RENATA, '/api/prazos/consulta-responder', { id, texto: 'Resposta de outra advogada.' });
  assert.deepEqual(await c.ok(COORD_TEC, '/api/prazos/consulta-responder', { id, texto: 'Recorra também dos honorários.' }), { ok: true, status: 'respondida' });
  const p = await c.painel(BEATRIZ);
  assert.equal(p.alertas.coordenacao.respondidas, 1);
  assert.deepEqual(p.consultas.itens.map((x) => [x.id, x.status, x.mensagens.map((m) => [m.autor, m.meu])]), [[id, 'respondida', [['Dra. Beatriz Lopes', true], ['Carlos Mendes', false]]]]);
  assert.deepEqual(p.consultas.prazos.map((x) => x.id), [prazo], 'só prazos em curso dela no seletor');
  assert.deepEqual(await c.ok(BEATRIZ, '/api/prazos/consulta-responder', { id, texto: 'Obrigada, vou incluir.' }), { ok: true, status: 'aguardando' });
});

test('consultas no painel: o supervisor filtra pelo advogado escolhido; o advogado vê só as dele, mesmo pedindo o de outro', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Joana L. Mota' }), r = c.novoCaso({ cliente: 'Paulo R. Antunes', advogado: RENATA });
  const doPrazo = c.novoPrazo(k, { tipo: 'Apelação' }), daRenata = c.novoPrazo(r, { advogado_id: String(RENATA) });
  const { id: daBeatriz } = await c.ok(BEATRIZ, '/api/prazos/consulta-abrir', { prazoId: doPrazo, texto: 'Consulta da Beatriz sobre a apelação da Joana.' });
  const { id: aRenata } = await c.ok(RENATA, '/api/prazos/consulta-abrir', { prazoId: daRenata, texto: 'Consulta da Renata sobre o prazo do Paulo.' });
  await c.ok(COORD_TEC, '/api/prazos/consulta-responder', { id: aRenata, texto: 'Pode seguir com a réplica.' });
  const consultas = async (usuario, q = '') => { const p = await c.painel(usuario, q); return [p.consultas.itens.map((x) => x.id).sort((a, b) => a - b), p.consultas.aguardando, p.consultas.respondidas]; };

  assert.deepEqual(await consultas(COORD_TEC), [[daBeatriz, aRenata], 1, 1]);
  assert.deepEqual(await consultas(COORD_TEC, `?advogado=${RENATA}`), [[aRenata], 0, 1]);
  assert.deepEqual(await consultas(DIRETOR, `?advogado=${BEATRIZ}`), [[daBeatriz], 1, 0]);
  assert.deepEqual(await consultas(COORD_TEC, `?advogado=${ANDRE}`), [[], 0, 0]);
  assert.deepEqual(await consultas(BEATRIZ), [[daBeatriz], 1, 0]);
  assert.deepEqual(await consultas(BEATRIZ, `?advogado=${RENATA}`), [[daBeatriz], 1, 0], 'o filtro de outro advogado não vale para o advogado');
  assert.deepEqual(await consultas(RENATA), [[aRenata], 0, 1]);
});

test('avisos da coordenação no painel: os da equipe e os de quem abre a tela, só os ativos, do mais novo ao mais antigo, até 20', async (t) => {
  const c = await cena(t);
  const aviso = (alvo, texto, ativo = 1) => c.db.ins('avisos', { autor_id: String(COORD_TEC), autor_nome: 'Carlos Mendes', alvo: String(alvo), texto, ativo, criado_em: AGORA });
  const equipe = aviso('equipe', 'Reunião geral às 18h.');
  const daBeatriz = aviso(BEATRIZ, 'Priorize a réplica da Joana.');
  const daRenata = aviso(RENATA, 'Confira a pasta do Paulo.');
  aviso(BEATRIZ, 'Aviso já encerrado.', 0);
  const avisos = async (usuario, q = '') => (await c.painel(usuario, q)).alertas.coordenacao.avisos.map((a) => [a.id, a.autor, a.paraMim, a.texto]);

  assert.deepEqual(await avisos(BEATRIZ), [[daBeatriz, 'Carlos Mendes', true, 'Priorize a réplica da Joana.'], [equipe, 'Carlos Mendes', false, 'Reunião geral às 18h.']]);
  assert.deepEqual(await avisos(RENATA), [[daRenata, 'Carlos Mendes', true, 'Confira a pasta do Paulo.'], [equipe, 'Carlos Mendes', false, 'Reunião geral às 18h.']]);
  // os avisos são de quem abre a tela: o filtro por advogado da coordenação não traz os avisos do advogado escolhido
  assert.deepEqual(await avisos(COORD_TEC, `?advogado=${BEATRIZ}`), [[equipe, 'Carlos Mendes', false, 'Reunião geral às 18h.']]);
  for (let i = 1; i <= 25; i++) aviso('equipe', `Aviso ${i}.`);
  const muitos = await avisos(BEATRIZ);
  assert.equal(muitos.length, 20);
  assert.deepEqual([muitos[0][3], muitos[19][3]], ['Aviso 25.', 'Aviso 6.']);
});

test('calculadora de prazos: dias úteis pulam fim de semana e feriado; dias corridos que caem em dia sem expediente vão ao próximo útil', async (t) => {
  const c = await cena(t);
  const calc = async (q) => { const r = await c.a.get(`/api/prazos/calcular?${q}`, { usuario: BEATRIZ }); return r.status === 200 ? r.corpo : r.status; };
  assert.deepEqual(await calc('inicio=2026-12-18&dias=5&tipo=uteis'),
    { inicio: '2026-12-18', dias: 5, tipo: 'uteis', fim: '2026-12-28', vence: '2026-12-28', prorrogado: false, feriados: ['2026-12-25'], uteis: 5, corridos: 10 });
  const sabado = await calc(`inicio=${HOJE}&dias=2&tipo=corridos`);
  assert.deepEqual([sabado.fim, sabado.vence, sabado.prorrogado], ['2026-12-12', SEGUNDA, true]);
  const natal = await calc('inicio=2026-12-15&dias=10&tipo=corridos');
  assert.deepEqual([natal.fim, natal.vence, natal.prorrogado, natal.feriados], ['2026-12-25', '2026-12-28', true, ['2026-12-25']]);
  for (const ruim of ['inicio=2026-12-10&dias=0&tipo=uteis', 'inicio=2026-12-10&dias=3651&tipo=uteis', 'inicio=2026-12-10&dias=5&tipo=semanas', 'inicio=2026-13-01&dias=5&tipo=uteis', 'dias=5&tipo=uteis', 'inicio=2026-12-10&dias=1.5&tipo=uteis']) {
    assert.equal(await calc(ruim), 400, ruim);
  }
  assert.equal((await c.a.get('/api/prazos/calcular?inicio=2026-12-10&dias=5&tipo=uteis', { usuario: COMERCIAL })).status, 200, 'quem só lê também calcula');
});

test('casos para as ferramentas: os ativos de quem pede, com o número para o WhatsApp, e os colaboradores ativos para delegar', async (t) => {
  const c = await cena(t);
  const ana = c.novoCaso({ cliente: 'Ana C. Prado', telefone: '(51) 99999-0001' });
  const trab = c.novoCaso({ cliente: 'Diego S. Rocha', funil: 'Trabalhista', etapa: 'Documentos pendentes', telefone: '5133334444' });
  c.novoCaso({ cliente: 'Encerrado', etapa: 'Encerrada com êxito' });
  c.novoCaso({ cliente: 'Da Renata', advogado: RENATA });
  c.f.usuario({ id: '920', nome: 'Estagiário que saiu', ativo: false });

  const r = await c.a.get('/api/prazos/casos', { usuario: BEATRIZ });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.casos.map((k) => [k.id, k.funil, k.cliente, k.whats, k.comParceira]),
    [[ana.id, 'Indicações', 'Ana C. Prado', '5551999990001', true], [trab.id, 'Trabalhista', 'Diego S. Rocha', '555133334444', false]]);
  assert.equal(r.corpo.cortado, false);
  const ids = r.corpo.colaboradores.map((u) => u.id);
  assert.ok(!ids.includes(String(BEATRIZ)) && !ids.includes('920') && ids.includes(String(ANDRE)));
  assert.equal((await c.a.get(`/api/prazos/casos?advogado=${RENATA}`, { usuario: COORD_TEC })).corpo.casos.map((k) => k.cliente).join(), 'Da Renata');
});

test('"Delegar ao assistente": tarefa no Bitrix24 para colaborador ativo, com prazo e caso, auditada e no histórico', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Ana C. Prado' }), r = c.novoCaso({ advogado: RENATA });
  c.f.usuario({ id: '920', nome: 'Estagiário que saiu', ativo: false });
  const base = { responsavelId: ANDRE, titulo: 'Juntar a procuração atualizada', descricao: 'Pegar a via assinada na pasta do caso.', prazo: AMANHA };

  for (const ruim of [{ responsavelId: 920 }, { responsavelId: 123456 }, { responsavelId: 'x' }, { prazo: ONTEM }, { prazo: '2029-01-01' }, { titulo: 'Abc' }, { descricao: 'd'.repeat(2001) }]) {
    await c.recusa(400, BEATRIZ, '/api/prazos/delegar', { ...base, ...ruim });
  }
  await c.recusa(404, BEATRIZ, '/api/prazos/delegar', { ...base, casoId: r.id });
  c.f.falhar('tasks.task.add');
  await c.recusa(502, BEATRIZ, '/api/prazos/delegar', { ...base, casoId: k.id });

  const feito = await c.ok(BEATRIZ, '/api/prazos/delegar', { ...base, casoId: k.id });
  assert.deepEqual([feito.responsavel, feito.avisos], ['Dr. André Melo', []]);
  const [tarefa] = [...c.f.tarefas.values()];
  assert.equal(c.f.tarefas.size, 1);
  assert.deepEqual([tarefa.id, tarefa.title, tarefa.responsibleId], [String(feito.tarefa), base.titulo, String(ANDRE)]);
  assert.ok(tarefa.deadline.startsWith(AMANHA));
  assert.ok(tarefa.ufCrmTask.includes(`D_${k.id}`));
  assert.match(tarefa.description, /Pegar a via assinada[\s\S]*Tarefa delegada por Dra\. Beatriz Lopes/);
  assert.deepEqual(c.auditoria('prazos.delegar').map((l) => [l.alvo, l.detalhe.responsavelId, l.detalhe.casoId]), [[`tarefa:${feito.tarefa}`, String(ANDRE), k.id]]);
  assert.deepEqual(c.eventos(k.id).map((e) => [e.tipo, e.titulo]), [['sistema', 'Tarefa delegada a Dr. André Melo']]);
});

test('"Anotações do caso": nota interna no histórico do caso dele, que a leitura devolve; texto curto e caso alheio não gravam', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Ana C. Prado' }), r = c.novoCaso({ advogado: RENATA });
  await c.recusa(400, BEATRIZ, '/api/prazos/anotacao', { casoId: k.id, texto: 'curt' });
  await c.recusa(404, BEATRIZ, '/api/prazos/anotacao', { casoId: r.id, texto: 'Anotação no caso da colega.' });
  await c.recusa(400, BEATRIZ, '/api/prazos/anotacao', { casoId: 'abc', texto: 'Anotação válida no caso.' });

  const texto = 'Cliente ligou: prefere contato à tarde.\nConfirmar o endereço novo.';
  const { id } = await c.ok(BEATRIZ, '/api/prazos/anotacao', { casoId: k.id, titulo: 'Contato', texto });
  assert.deepEqual(c.eventos(k.id).map((e) => [e.id, e.tipo, e.titulo, e.texto, e.quem_id]), [[id, 'anotacao', 'Contato', texto, String(BEATRIZ)]]);
  assert.deepEqual(c.auditoria('prazos.anotacao').map((l) => l.alvo), [`caso:${k.id}`]);
  assert.ok(c.comentariosDe(k.id).every((x) => !x.startsWith(Portal.MARCA_DEXSATA)), 'a nota não vai para a parceira');

  const lidas = await c.a.get(`/api/prazos/anotacoes?caso=${k.id}`, { usuario: BEATRIZ });
  assert.deepEqual(lidas.corpo.notas.map((n) => [n.id, n.titulo, n.texto, n.quem]), [[id, 'Contato', texto, 'Dra. Beatriz Lopes']]);
  assert.deepEqual(lidas.corpo.caso, { id: k.id, numero: k.numero, cliente: 'Ana C. Prado' });
});

test('"Baixar agenda (.ics)": iCalendar válido (CRLF, linhas dobradas, texto escapado, UID estável) só com o que é de quem pede', async (t) => {
  const c = await cena(t);
  const k = c.novoCaso({ cliente: 'Vera L. Campos', AUDIENCIA: true, AUDEM: '2026-12-14T13:00:00.000Z' });
  const prazo = c.novoPrazo(k, { tipo: 'Réplica', prioridade: 'P1', processo: '5001234-59.2026.8.21.0001', data_interna: TERCA, data_fatal: '2026-12-18' });
  c.novoPrazo(k, { data_interna: '2027-02-01', data_fatal: '2027-02-05' });                                      // depois das quatro semanas
  c.novoPrazo(c.novoCaso({ advogado: RENATA }), { advogado_id: String(RENATA), tipo: 'Prazo da Renata' });
  const longo = 'Reunião sobre ação revisional; juros, tarifas e seguro \\ cliente pediu explicação detalhada de cada cobrança indevida';
  const { id: compromisso } = await c.ok(BEATRIZ, '/api/prazos/compromisso', { titulo: longo.slice(0, 120), data: AMANHA, hora: '10:00' });

  const r = await c.a.get('/api/prazos/agenda-ics', { usuario: BEATRIZ });
  assert.equal(r.status, 200);
  assert.match(r.cabecalhos['content-type'], /^text\/calendar; charset=utf-8/, 'o celular e o Outlook abrem direto no calendário');
  assert.match(r.cabecalhos['content-disposition'], /^attachment; filename="agenda-dexsata-2026-12-10\.ics"/);
  const texto = r.bytes.toString('utf8');
  assert.ok(texto.endsWith('\r\n') && !/[^\r]\n/.test(texto), 'toda linha termina em CRLF');
  const fisicas = texto.slice(0, -2).split('\r\n');
  for (const l of fisicas) assert.ok(Buffer.byteLength(l) <= 75, `linha com mais de 75 octetos: ${l}`);
  const linhas = texto.replace(/\r\n /g, '').slice(0, -2).split('\r\n');
  assert.equal(linhas[0], 'BEGIN:VCALENDAR');
  assert.equal(linhas[linhas.length - 1], 'END:VCALENDAR');
  assert.equal(linhas.filter((l) => l === 'BEGIN:VEVENT').length, linhas.filter((l) => l === 'END:VEVENT').length);
  const uids = linhas.filter((l) => l.startsWith('UID:')).sort();
  assert.deepEqual(uids, [`UID:agenda-${compromisso}@crm.dexsata`, `UID:audiencia-${k.id}-20261214@crm.dexsata`, `UID:prazo-${prazo}@crm.dexsata`].sort());
  assert.ok(linhas.includes('DTSTART;VALUE=DATE:20261215') && linhas.includes('DTEND;VALUE=DATE:20261216'), 'prazo é evento de dia inteiro');
  assert.ok(linhas.includes('DTSTART:20261211T130000Z'), 'compromisso às 10h de Brasília');
  assert.ok(linhas.includes('DTSTART:20261214T130000Z'), 'audiência às 10h de Brasília');
  const resumo = longo.slice(0, 120).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
  assert.ok(linhas.includes(`SUMMARY:${resumo}`), 'título escapado e inteiro depois de desdobrar');
  assert.ok(linhas.includes('DESCRIPTION:Prazo fatal: 18/12/2026\\nProcesso 5001234-59.2026.8.21.0001'), 'quebra de linha vira \\n');
  assert.ok(!texto.includes('Prazo da Renata'));

  const deNovo = (await c.a.get('/api/prazos/agenda-ics', { usuario: BEATRIZ })).bytes.toString('utf8');
  assert.deepEqual(deNovo.split('\r\n').filter((l) => l.startsWith('UID:')).sort(), uids, 'o mesmo UID a cada download: importar de novo atualiza');
});

// ---------- desempenho e modo de exemplo ----------

test('o painel e o .ics fazem o mesmo número de chamadas ao Bitrix24 com o dobro de casos (nenhuma por item)', async (t) => {
  const c = await cena(t);
  let n = 0;
  const lote = (quantos) => {
    for (let i = 0; i < quantos; i++) {
      n++;
      const etapa = n % 3 === 0 ? 'Com o advogado · conferência' : 'Protocolada · processo ativo';
      const k = c.novoCaso({ cliente: `Cliente ${String(n).padStart(2, '0')}`, etapa, ...(n % 2 ? { AUDIENCIA: true, AUDEM: `2026-12-1${4 + (n % 3)}T13:00:00.000Z` } : {}) });
      c.novoPrazo(k, { prioridade: ['P1', 'P2', 'P3'][n % 3], data_interna: [HOJE, AMANHA, TERCA][n % 3] });
      c.novoPrazo(k, { tipo: 'Dar andamento', auto: 1, prioridade: 'P3' });
    }
  };
  const chamadas = async (caminho, usuario) => {
    const antes = c.f.chamadas.length, r = await c.a.get(caminho, { usuario });
    assert.equal(r.status, 200, caminho);
    return c.f.chamadas.slice(antes).map((x) => x.metodo).sort();
  };
  lote(6);
  for (const u of [BEATRIZ, COORD_TEC]) await chamadas('/api/prazos/painel', u);          // aquece o dicionário e as etapas
  const antes = { beatriz: await chamadas('/api/prazos/painel', BEATRIZ), coord: await chamadas('/api/prazos/painel?periodo=mes', COORD_TEC), ics: await chamadas('/api/prazos/agenda-ics', BEATRIZ) };
  lote(6);
  const depois = { beatriz: await chamadas('/api/prazos/painel', BEATRIZ), coord: await chamadas('/api/prazos/painel?periodo=mes', COORD_TEC), ics: await chamadas('/api/prazos/agenda-ics', BEATRIZ) };
  assert.deepEqual(depois, antes);
  assert.ok(antes.beatriz.length <= 12, `painel com ${antes.beatriz.length} chamadas: ${antes.beatriz.join(', ')}`);
  assert.equal((await c.painel(BEATRIZ, '?periodo=mes')).prazos.length, 24);
});

test('modo de exemplo: a Dra. Beatriz vê a página 11 (com o segundo cliente aguardando) e o que faz fica no exemplo', async (t) => {
  let exemplo = null;
  const a = await montar({ modulos: ['prazos'], demo: { criar: async (o) => (exemplo = await Demo.criar({ ...o, extensoes: ['prazos'] })) } });
  t.after(() => a.fechar());
  const r = await a.get('/api/prazos/painel', { demo: true, persona: BEATRIZ });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(exemplo.falhas, []);
  const p = r.corpo, V = Demo.VITRINE;
  assert.deepEqual(p.dono, { id: String(BEATRIZ), nome: 'Dra. Beatriz Lopes' });
  assert.deepEqual(p.alertas.clientes.itens.map((k) => k.cliente), ['Ana C. Prado', 'Luana T. Freitas']);
  assert.equal(p.prazos[0].id, V.prazoId);
  assert.deepEqual(p.prazos.slice(0, 2).map((x) => [x.etiqueta, x.tipo, x.cliente]), [['P1', 'Réplica', 'Ana C. Prado'], ['P1', 'Petição inicial', 'Luana T. Freitas']]);
  assert.ok(p.prazos.some((x) => x.id === V.prazoAutoId && x.etiqueta === 'Auto'));
  assert.deepEqual(p.pastas.map((x) => x.id).sort(), [V.casoConferenciaId, V.casoUrgenteId].sort());
  assert.deepEqual(p.retornos.map((x) => x.id).sort(), [V.diligenciaId, V.diligenciaEntregueId].sort());
  assert.ok(p.retornos.find((x) => x.id === V.diligenciaId).baixa);
  assert.equal(p.consultas.aguardando, 1);
  assert.ok(p.agenda.dias.flatMap((d) => d.itens).some((x) => x.tipo === 'compromisso'));

  const linhaDemo = () => exemplo.db.get("SELECT COUNT(*) AS n FROM agenda WHERE titulo = 'Compromisso no exemplo'").n;
  const criado = await a.post('/api/prazos/compromisso', { titulo: 'Compromisso no exemplo', data: p.hoje, hora: '18:00' }, { demo: true, persona: BEATRIZ });
  assert.equal(criado.status, 200, JSON.stringify(criado.corpo));
  assert.equal(linhaDemo(), 1);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM agenda').n, 0, 'nada no banco de verdade');
  assert.equal(exemplo.db.get("SELECT estado FROM ia_conversas WHERE cliente = 'Luana T. Freitas'").estado, 'aguarda_humano');
});
