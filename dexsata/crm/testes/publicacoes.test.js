'use strict';
// Módulo "publicacoes" (crm/modulos/publicacoes.js): #publicacoes (Publicações e distribuição, página 14 do layout).
// Quem entra em cada rota, a validação da entrada, o caminho feliz de cada ação conferido no Bitrix24 de mentira e no banco,
// cada recusa sem gravar nada, a sugestão por regra, a automação com relógio e o número de chamadas ao Bitrix24.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const R = require('../../lib/regras');
const { sugerir } = require('../modulos/publicacoes');

const AGORA = '2026-12-15T15:00:00.000Z';        // terça-feira, 12h em Brasília
const HOJE = '2026-12-15';
const DIRETOR = 901, COORD = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, ANDRE = 908, JULIANA = 909, RODRIGO = 910, SEM_PERFIL = 999;
const IND = 'Indicações', TRAB = 'Trabalhista', PUB = 'Publicações';
const ATIVA = 'Protocolada · processo ativo', LIVRE = 'Aguardando distribuição', CONFERENCIA = 'Com o advogado · conferência';
const REPLICA = 'Intime-se a parte autora para, no prazo de 15 dias, apresentar réplica à contestação.';
const JUNTADA = 'Ato ordinatório: certifico a juntada do aviso de recebimento aos autos.';
const dx = (c) => `UF_CRM_DX_${c}`;
const dia = (n) => R.somaDias(HOJE, n);
const as = (d, hora) => new Date(`${d}T${hora}:00-03:00`).toISOString();
// Número único válido (dígito verificador pelo módulo 97), para o servidor aceitar e achar o caso.
function cnj(seq) {
  const n = String(seq).padStart(7, '0'), resto = '20268210001';
  const dv = String(98n - (BigInt(`${n}${resto}00`) % 97n)).padStart(2, '0');
  return `${n}-${dv}.2026.8.21.0001`;
}

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['publicacoes'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

let serie = 0;
function caso(a, o = {}) {
  const n = ++serie;
  const { funil = IND, etapa = ATIVA, cliente = `Cliente ${n}`, advogado = BEATRIZ, empresa = 'Revisa Mais Consultoria', tese = 'Revisão de veículos', urgente, mov, criado } = o;
  const processo = o.processo === undefined ? cnj(5000000 + n) : o.processo;
  const id = a.f.novo(funil, etapa, {
    TITLE: `${cliente} — ${tese}`, COMPANY_ID: empresa ? a.empresas[empresa] : undefined, CONTACT_ID: a.f.contato({ nome: cliente }), NUMERO: `SOL-2026-${String(n).padStart(4, '0')}`,
    TESE: funil === TRAB ? 'Trabalhista' : tese, PROCESSO: processo || undefined, TRIBUNAL: processo ? 'TJRS' : undefined, ADVOGADO: advogado ? String(advogado) : undefined,
    URGENTE: urgente ? true : undefined, ULTMOVEM: mov, DATE_CREATE: criado,
  });
  return { id, processo, cliente };
}
function pub(a, o = {}) {
  const { etapa = 'Pendente', fonte = 'DJE-RS', data = HOJE, texto = REPLICA, processo = cnj(9000000 + ++serie), casoId } = o;
  return a.f.novo(PUB, etapa, { TITLE: `${fonte} · ${processo}`, FONTE: fonte, PUBEM: data, PROCESSO: processo, TEXTO: texto, CASO: casoId });
}
function prazo(a, o = {}) {
  return a.db.ins('prazos', {
    caso_id: o.casoId || 1, funil: IND, cliente: o.cliente || 'Cliente', tipo: o.tipo || 'Réplica', nivel: o.nivel || 'N2', prioridade: o.prioridade || 'P2',
    advogado_id: String(o.advogado || BEATRIZ), advogado_nome: o.nome || 'Dra. Beatriz Lopes', inicio: o.inicio || dia(-3), data_interna: o.interna === undefined ? dia(5) : o.interna,
    data_fatal: o.fatal === undefined ? dia(8) : o.fatal, status: o.status || 'aberto', revisao: o.revisao || '', revisao_nome: o.revisaoNome || null, revisao_em: o.revisao ? AGORA : null,
    publicacao_id: o.publicacaoId || null, cumprido_em: o.cumpridoEm || null, criado_em: o.criadoEm || AGORA,
  });
}
function consulta(a, o = {}) {
  const id = a.db.ins('consultas', { prazo_id: o.prazoId || null, caso_id: o.casoId || null, autor_id: String(o.autor || BEATRIZ), autor_nome: 'Dra. Beatriz Lopes', assunto: o.assunto || 'Apelação · Cliente', status: o.status || 'aguardando', criado_em: AGORA });
  a.db.ins('consulta_msgs', { consulta_id: id, autor_id: String(o.autor || BEATRIZ), autor_nome: 'Dra. Beatriz Lopes', texto: o.texto || 'Recorro só de um ponto?', quando: AGORA });
  return id;
}
const ligar = (a, chave, valor) => a.db.run('INSERT OR REPLACE INTO config (k, v) VALUES (?, ?)', chave, JSON.stringify(valor));

const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), prazos: a.db.all('SELECT * FROM prazos ORDER BY id'), eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao <> 'arquivo.baixado'").n,
  avisos: a.db.all('SELECT * FROM avisos ORDER BY id'), consultas: a.db.all('SELECT * FROM consultas ORDER BY id'), mensagens: a.db.get('SELECT COUNT(*) AS n FROM consulta_msgs').n,
});
const bruto = (a, id) => a.f.negocios.get(id);
const etapaDe = (a, funil, id) => { const e = require('../../bitrix/etapas.json')[funil].find((x) => x.id === bruto(a, id).STAGE_ID); return e ? e.nome : ''; };
const eventosDe = (a, id) => a.db.all('SELECT tipo, titulo, texto, quem_nome, prazo_id FROM eventos WHERE caso_id = ? ORDER BY id', id);
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao);
const painel = async (a, o = {}) => { const r = await a.get(`/api/publicacoes/painel${o.periodo ? `?periodo=${o.periodo}` : ''}`, { usuario: o.usuario || COORD }); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
// Recusa: o status esperado, a mensagem (trecho) e nada gravado.
async function recusa(a, caminho, corpo, status, trecho, o = {}) {
  const antes = foto(a);
  const r = await a.post(caminho, corpo, { usuario: COORD, ...o });
  assert.equal(r.status, status, `${caminho} ${JSON.stringify(corpo)} → ${JSON.stringify(r.corpo)}`);
  if (trecho) assert.match(String(r.corpo.erro || r.corpo.mensagem || JSON.stringify(r.corpo)), trecho);
  assert.equal(foto(a), antes, `${caminho} ${JSON.stringify(corpo)}: a recusa não grava`);
  return r;
}

const POSTS = [
  ['/api/publicacoes/registrar', { fonte: 'DJEN', data: HOJE, processo: cnj(1), texto: REPLICA }], ['/api/publicacoes/corrigir-processo', { id: 1, processo: cnj(2) }],
  ['/api/publicacoes/distribuir', { id: 1 }], ['/api/publicacoes/ciente', { id: 1 }], ['/api/publicacoes/reabrir', { id: 1, motivo: 'Marcada como ciente por engano.' }], ['/api/publicacoes/corrigir-orcamento', { id: 1, valor: '1.500,00' }], ['/api/publicacoes/aceitar-todas', {}], ['/api/publicacoes/precificar', { id: 1, valor: '1.500,00' }],
  ['/api/publicacoes/revisao', { id: 1, decisao: 'validar', nota: '' }], ['/api/publicacoes/andamento', { id: 1, data: dia(5) }], ['/api/publicacoes/chamado-responder', { id: 1, texto: 'Resposta.' }],
  ['/api/publicacoes/distribuir-pasta', { id: 1, advogadoId: String(BEATRIZ) }], ['/api/publicacoes/prazo-transferir', { id: 1, advogadoId: String(RENATA) }], ['/api/publicacoes/prazo-urgente', { id: 1 }],
  ['/api/publicacoes/consulta-responder', { id: 1, texto: 'Recorra dos dois.' }], ['/api/publicacoes/consulta-validar', { id: 1 }], ['/api/publicacoes/aviso', { texto: 'Priorizar as réplicas.', alvo: 'equipe' }],
  ['/api/publicacoes/aviso-encerrar', { id: 1 }],
];
const GETS = ['/api/publicacoes/painel', '/api/publicacoes/peca?id=1', '/api/publicacoes/chamado?id=1'];

// ---------- quem entra ----------

test('todas as rotas do módulo são só da diretoria e da coordenação técnica', async (t) => {
  const a = await cena(t);
  const rotas = a.app.rotas.filter((r) => r.caminho.startsWith('/api/publicacoes/'));
  assert.deepEqual(rotas.map((r) => `${r.metodo} ${r.caminho}`).sort(), [...GETS.map((g) => `GET ${g.split('?')[0]}`), ...POSTS.map(([p]) => `POST ${p}`)].sort());
  for (const r of rotas) assert.deepEqual([...r.regra.perfis].sort(), ['coord_tecnico', 'diretor'], r.caminho);
  assert.ok(a.app.selos.includes('publicacoes'));
  assert.deepEqual(a.app.rotinas.filter((r) => r.nome.startsWith('publicacoes.')), [{ nome: 'publicacoes.distribuir', cadaMin: 15 }, { nome: 'publicacoes.andamento', cadaMin: 60 }]);
});

test('quem não tem perfil, perfil sem acesso e "ver como" não entram em nenhuma rota, e a recusa não grava', async (t) => {
  const a = await cena(t), c = caso(a);
  pub(a, { processo: c.processo });
  const antes = foto(a);
  for (const o of [{ usuario: SEM_PERFIL }, { usuario: COORD_ADM }, { usuario: FINANCEIRO }, { usuario: BEATRIZ }, { usuario: COMERCIAL }, { usuario: DIRETOR, como: 'advogado' }, { usuario: DIRETOR, como: 'coord_adm' }]) {
    for (const g of GETS) assert.equal((await a.get(g, o)).status, 403, `${JSON.stringify(o)} GET ${g}`);
    for (const [p, corpo] of POSTS) assert.equal((await a.post(p, corpo, o)).status, 403, `${JSON.stringify(o)} POST ${p}`);
  }
  for (const g of GETS) assert.equal((await a.get(g, { usuario: null })).status, 401, `sem identidade GET ${g}`);
  assert.equal(foto(a), antes);
  assert.equal((await a.get('/api/selos', { usuario: BEATRIZ })).corpo.publicacoes, 0, 'o selo não conta para quem não vê a tela');
});

test('POST sem o cabeçalho X-DX é recusado em todas as rotas e não grava', async (t) => {
  const a = await cena(t), c = caso(a);
  pub(a, { processo: c.processo });
  const antes = foto(a);
  for (const [p, corpo] of POSTS) assert.equal((await a.post(p, corpo, { usuario: COORD, semXDX: true })).status, 403, p);
  assert.equal(foto(a), antes);
});

// ---------- painel ----------

test('painel vazio: zeros, listas vazias e os parâmetros do escritório (o que não foi definido vem nulo)', async (t) => {
  const a = await cena(t);
  for (const usuario of [COORD, DIRETOR]) {
    const d = await painel(a, { usuario });
    assert.deepEqual(d.indicadores, { publicacoes: { total: 0, distribuidas: 0, cientes: 0, pendentes: 0, deAntes: 0 }, prazosDoPeriodo: 0, emAtraso: 0, vencem48h: 0, pastas: 0, automatico: { ligado: false, hora: 7, quando: dia(1) } });
    assert.deepEqual([d.caixa.total, d.caixa.itens, d.pastas.itens, d.atrasados, d.consultas.itens, d.avisos], [0, [], [], [], [], []]);
    assert.deepEqual([d.cartoes.precificar.total, d.cartoes.validar.total, d.cartoes.parados.total, d.cartoes.esperando.totalChamados, d.cartoes.esperando.totalIa], [0, 0, 0, 0, 0]);
    assert.deepEqual([d.cartoes.parados.dias, d.cartoes.parados.diasAndamento], [60, null]);
    assert.deepEqual(d.fontes, ['DJE-RS', 'DJE-SC', 'DJEN', 'Outro']);
    assert.deepEqual(d.tipos, Object.keys(R.TIPOS_PRAZO));
    assert.deepEqual(d.advogados.map((x) => x.id).sort(), ['905', '907', '908', '909', '910']);
    assert.equal(d.tempo.linhas.length, 5);
  }
  assert.equal((await a.get('/api/publicacoes/painel?periodo=ano', { usuario: COORD })).status, 400);
});

test('indicadores: publicações do período pela data e pela etapa, prazos do período, atrasados e os que vencem em 48h', async (t) => {
  const a = await cena(t), c = caso(a);
  pub(a, { processo: c.processo });
  pub(a, { processo: c.processo, etapa: 'Distribuída · prazo criado' });
  pub(a, { processo: c.processo, etapa: 'Ciente · sem prazo' });
  pub(a, { processo: c.processo, data: dia(-1) });                                       // ontem, ainda na caixa
  pub(a, { processo: c.processo, data: dia(-1), etapa: 'Distribuída · prazo criado' });
  pub(a, { processo: c.processo, data: '2026-12-01', etapa: 'Ciente · sem prazo' });      // no mês, fora da semana
  prazo(a, { interna: HOJE, fatal: dia(1) });
  prazo(a, { interna: dia(-1), fatal: dia(2) });                                         // atrasado e vence em 48h
  prazo(a, { interna: dia(1), fatal: dia(3) });
  prazo(a, { interna: dia(-1), fatal: dia(-1), status: 'cumprido' });                    // cumprido não atrasa, mas conta no período
  prazo(a, { interna: HOJE, fatal: HOJE, status: 'cancelado' });
  const d = await painel(a);
  assert.deepEqual(d.indicadores.publicacoes, { total: 3, distribuidas: 1, cientes: 1, pendentes: 1, deAntes: 1 });
  assert.deepEqual([d.indicadores.prazosDoPeriodo, d.indicadores.emAtraso, d.indicadores.vencem48h], [1, 1, 2]);
  assert.equal(d.caixa.total, 2);
  const semana = await painel(a, { periodo: 'semana' });
  assert.deepEqual([semana.de, semana.ate], ['2026-12-14', '2026-12-20']);
  assert.deepEqual(semana.indicadores.publicacoes, { total: 5, distribuidas: 2, cientes: 1, pendentes: 2, deAntes: 0 });
  assert.equal(semana.indicadores.prazosDoPeriodo, 4);
  const mes = await painel(a, { periodo: 'mes' });
  assert.deepEqual([mes.de, mes.ate, mes.indicadores.publicacoes.total, mes.indicadores.publicacoes.cientes], ['2026-12-01', '2026-12-31', 6, 2]);
});

test('os quatro cartões: pedidos a precificar, peças enviadas, processos parados e quem espera resposta', async (t) => {
  const a = await cena(t);
  const defesa = caso(a, { etapa: 'Aguardando precificação', tese: 'Defesa da empresa', processo: '', advogado: null, criado: as(HOJE, '09:10') });
  caso(a, { etapa: 'Orçamento para aprovar', tese: 'Revisão de imóveis', processo: '', advogado: null });
  const enviado = prazo(a, { tipo: 'Apelação', status: 'com_supervisor', revisao: 'enviada', revisaoNome: 'apelacao.docx', fatal: dia(6) });
  prazo(a, { status: 'com_supervisor', revisao: 'ajuste' });
  const parado = caso(a, { mov: dia(-90) }), noLimite = caso(a, { mov: dia(-60), funil: TRAB, advogado: RENATA });
  caso(a, { mov: dia(-59) });                                                           // ainda não completou os 60 dias
  caso(a, { mov: dia(-200), etapa: CONFERENCIA });                                      // sem processo ativo não conta
  const peticionado = caso(a, { mov: dia(-70) });
  prazo(a, { casoId: parado.id, tipo: 'Dar andamento', nivel: 'N3' });
  prazo(a, { casoId: peticionado.id, tipo: 'Dar andamento', nivel: 'N3', status: 'cumprido', cumpridoEm: AGORA });
  prazo(a, { casoId: noLimite.id, tipo: 'Dar andamento', nivel: 'N3', status: 'cancelado' });
  const chamado = a.f.novo('Chamados', 'Aberto', { TITLE: 'Dúvida sobre a fatura', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], NUMERO: 'CH-0007', DATE_CREATE: as(HOJE, '08:00') });
  a.f.novo('Chamados', 'Respondido', { TITLE: 'Já respondido', NUMERO: 'CH-0006' });
  const conversa = a.db.ins('ia_conversas', { ia: 'caroline', cliente: 'Ana C. Prado', estado: 'aguarda_humano', aguarda_desde: as(HOJE, '08:20'), atualizado_em: AGORA });
  a.db.ins('ia_conversas', { ia: 'caroline', cliente: 'Outro', estado: 'ativa', atualizado_em: AGORA });

  const c = (await painel(a)).cartoes;
  assert.deepEqual(c.precificar.itens.map((x) => [x.id, x.teseCurta, x.defesa, x.empresa, x.desde]), [[defesa.id, 'Defesa', true, 'Revisa Mais Consultoria', as(HOJE, '09:10')]]);
  assert.deepEqual(c.validar.itens.map((x) => [x.id, x.tipo, x.arquivo, x.dataFatal]), [[enviado, 'Apelação', 'apelacao.docx', dia(6)]]);
  assert.deepEqual(c.parados.itens.map((x) => [x.id, x.dias, x.andamento && x.andamento.situacao]), [[parado.id, 90, 'com_advogado'], [peticionado.id, 70, 'peticionado'], [noLimite.id, 60, null]]);
  assert.deepEqual([c.parados.total, c.parados.comAdvogado, c.parados.peticionados, c.parados.semPrazo, c.parados.maisAntigo], [3, 1, 1, 1, 90]);
  assert.deepEqual(c.esperando.chamados.map((x) => [x.id, x.numero, x.abertoEm]), [[chamado, 'CH-0007', as(HOJE, '08:00')]]);
  assert.deepEqual(c.esperando.ia.map((x) => [x.id, x.cliente, x.desde]), [[conversa, 'Ana C. Prado', as(HOJE, '08:20')]]);
});

// ---------- a sugestão por regra ----------

const ADVS = [{ id: '905', nome: 'Dra. Beatriz Lopes', carga: 9 }, { id: '907', nome: 'Dra. Renata Moura', carga: 2 }, { id: '908', nome: 'Dr. André Melo', carga: 4 }];
const CASO = { id: 10, advogadoId: '905', urgente: false, defesa: false };
const regra = (texto, o = {}) => sugerir({ texto, publicadaEm: o.em || HOJE }, o.caso === undefined ? CASO : o.caso, o.advs || ADVS, o.hoje || HOJE, o.forcar);

test('sugestão por regra: o tipo sai das palavras do texto, com o nível e a prioridade do tipo', () => {
  const casos = [
    [REPLICA, 'Réplica', 'N2', 'P2', 15, true],
    ['Vistos. Julgo improcedentes os pedidos. Publique-se. Intimem-se.', 'Apelação', 'N2', 'P1', 15, false],
    ['Intimem-se as partes para especificarem as provas que pretendem produzir, em 5 dias.', 'Provas', 'N3', 'P2', 5, true],
    ['Intime-se o apelado para apresentar contrarrazões no prazo legal de 15 (quinze) dias.', 'Contrarrazões', 'N2', 'P2', 15, true],
    ['Intime-se a parte autora para emendar a inicial, juntando o comprovante de residência.', 'Emenda à inicial', 'N3', 'P2', 15, false],
    ['Intime-se o embargado para se manifestar sobre os embargos de declaração, em 5 dias.', 'Embargos de declaração', 'N3', 'P2', 5, true],
    ['Intime-se a parte autora para se manifestar sobre o laudo, no prazo de 10 dias.', 'Manifestação', 'N3', 'P3', 10, true],
  ];
  for (const [texto, tipo, nivel, prioridade, dias, doTexto] of casos) {
    const s = regra(texto);
    assert.deepEqual([s.semPrazo, s.tipo, s.nivel, s.prioridade, s.dias, s.diasDoTexto, s.completa], [false, tipo, nivel, prioridade, dias, doTexto, true], texto);
    assert.equal(s.dataFatal, R.somaProcessuais(HOJE, dias), texto);
  }
  assert.equal(regra('Julgo procedente o pedido.').titulo, 'Sentença de procedência');
  assert.equal(regra('Julgo improcedentes os pedidos.').titulo, 'Sentença de improcedência');
  assert.equal(regra('Cite-se a ré para contestar, sob pena de revelia.', { caso: { ...CASO, defesa: true } }).tipo, 'Contestação');
});

test('sugestão por regra: o recesso para o prazo; com urgência vale a data mais curta e alguém confirma', () => {
  const comum = regra(REPLICA);
  assert.deepEqual([comum.recesso, comum.completa], ['suspende', true]);
  for (const s of [regra(REPLICA, { caso: { ...CASO, urgente: true } }), regra(`Deferida a tutela. ${REPLICA}`)]) {
    assert.deepEqual([s.recesso, s.dataFatal, s.completa], ['corre', R.somaUteis(HOJE, 15), false]);
    assert.match(s.falta, /corre no recesso/);
  }
  assert.equal(regra(REPLICA, { caso: { ...CASO, urgente: true, defesa: true } }).recesso, 'suspende', 'defesa nasce urgente: não muda a conta');
  assert.equal(regra('Intime-se para manifestação no prazo de 2 dias.').recesso, '');
});

test('sugestão por regra: sem intimação nem prazo no texto, a publicação é só para ciência', () => {
  for (const texto of [JUNTADA, 'Certidão: decorrido o prazo sem manifestação da parte ré.', '']) {
    const s = regra(texto);
    assert.deepEqual([s.semPrazo, s.tipo, s.completa, s.dataFatal, s.advogadoId], [true, '', false, '', ''], texto);
    assert.match(s.falta, /não encontrou intimação nem prazo/);
  }
  assert.equal(regra(JUNTADA).titulo, 'Ato ordinatório: ciência de juntada');
});

test('sugestão por regra: datas — fatal em dias úteis a partir da publicação, interna com a folga do nível e nunca no passado', () => {
  const s = regra(REPLICA);                                                             // N2: dois dias úteis antes do fatal
  assert.deepEqual([s.inicio, s.dataFatal, s.dataInterna, s.folga], [HOJE, '2027-02-05', '2027-02-03', 2]);   // 3 dias até 18/12, recesso, mais 12 a partir de 21/01
  const provas = regra('Intimem-se para especificar provas em 5 dias.', { em: '2026-12-09' });     // N3: um dia útil antes
  assert.deepEqual([provas.dataFatal, provas.dataInterna], ['2026-12-16', '2026-12-15']);
  const curta = regra('Intime-se para manifestação no prazo de 1 dias.');               // a folga cairia antes de hoje
  assert.deepEqual([curta.dataFatal, curta.dataInterna], ['2026-12-16', HOJE]);
  const vencida = regra('Intime-se para manifestação no prazo de 2 dias.', { em: '2026-12-08' });   // fatal já passou: a interna não passa dele
  assert.deepEqual([vencida.dataFatal, vencida.dataInterna], ['2026-12-10', '2026-12-10']);
  const audiencia = regra('Designo audiência de conciliação para o dia 20/01/2027, às 14h. Intimem-se.');
  assert.deepEqual([audiencia.tipo, audiencia.dataFatal, audiencia.dataInterna, audiencia.completa], ['Audiência', '2027-01-20', '2027-01-20', true]);
  const semData = regra('Intimem-se as partes da audiência designada.');
  assert.deepEqual([semData.tipo, semData.completa], ['Audiência', false]);
  assert.match(semData.falta, /ajuste as datas/);
});

test('sugestão por regra: prioridade sobe para P1 com "sob pena de" ou caso urgente; advogado é o do caso ou o de menor carga', () => {
  const pena = regra('Intime-se o autor para regularizar a representação em 5 dias, sob pena de extinção.');
  assert.deepEqual([pena.prioridade, pena.motivoPrioridade], ['P1', 'o texto traz "sob pena de"']);
  assert.equal(regra(REPLICA, { caso: { ...CASO, urgente: true } }).prioridade, 'P1');
  assert.deepEqual([regra(REPLICA).advogadoId, regra(REPLICA).motivoAdvogado], ['905', 'já atua no caso']);
  assert.equal(regra(REPLICA, { caso: { ...CASO, advogadoId: '907' } }).motivoAdvogado, 'menor carga e já atua no caso');
  const semDono = regra(REPLICA, { caso: { ...CASO, advogadoId: '' } });
  assert.deepEqual([semDono.advogadoId, semDono.motivoAdvogado, semDono.completa], ['907', 'menor carga (2 em curso)', true]);
  const inativo = regra(REPLICA, { caso: { ...CASO, advogadoId: '910' } });               // o advogado do caso saiu da lista de ativos
  assert.deepEqual([inativo.advogadoId, inativo.motivoAdvogado], ['907', 'menor carga (2 em curso); o advogado do caso não está ativo']);
  const semCaso = regra(REPLICA, { caso: null });
  assert.deepEqual([semCaso.completa, semCaso.tipo], [false, 'Réplica']);
  assert.match(semCaso.falta, /Processo não encontrado/);
  assert.match(regra(REPLICA, { advs: [] }).falta, /Não há advogado ativo/);
  assert.deepEqual([regra(JUNTADA, { forcar: { tipo: 'Manifestação' } }).tipo, regra(JUNTADA, { forcar: { tipo: 'Manifestação' } }).dias], ['Manifestação', 5]);
});

test('sugestão por regra: caso trabalhista é sempre incompleto, sem data pelo padrão do tipo; a escrita em dias no texto aparece para conferir', () => {
  const trab = { ...CASO, trabalhista: true };
  const s = regra('Julgo improcedentes os pedidos. Intimem-se.', { caso: trab });
  assert.deepEqual([s.completa, s.semPrazo, s.dias, s.dataFatal, s.dataInterna], [false, false, null, '', '']);
  assert.match(s.falta, /^Caso trabalhista: confira o tipo e o prazo\.$/);
  const comDias = regra('Intime-se o reclamante para se manifestar no prazo de 8 dias.', { caso: trab });
  assert.deepEqual([comDias.completa, comDias.dias, comDias.dataFatal], [false, 8, R.somaProcessuais(HOJE, 8)]);
});

test('sugestão por regra: prazo em horas, "dia" no singular ou por extenso deixa a sugestão incompleta; o número com o extenso entre parênteses é lido', () => {
  for (const texto of ['Intime-se o autor para juntar a procuração no prazo de 48 horas.', 'Intime-se para manifestação em 24h.', 'Intime-se para manifestação no prazo de 1 dia.', 'Intime-se o autor para réplica no prazo de quinze dias.',
    'Intime-se o autor para réplica no prazo legal de quinze (15) dias.', 'Manifeste-se a parte em cinco dias.', 'Fica a parte ciente do prazo de quarenta e oito horas para o depósito.', 'Intime-se: prazo de 15 (quinze) dias para réplica e prazo de 48 horas para as custas.']) {
    const s = regra(texto);
    assert.deepEqual([s.completa, s.semPrazo, s.dataFatal], [false, false, ''], texto);
    assert.match(s.falta, /O texto traz um prazo que a regra não leu/, texto);
  }
  for (const texto of ['Intime-se o autor para réplica no prazo de 15 (quinze) dias.', 'Intime-se para manifestação no prazo comum de 10 dias úteis.', 'Intimem-se para especificar provas em 5 dias. Audiência às 14 horas.', 'Intime-se o autor para réplica no prazo legal.']) assert.equal(regra(texto).conferir, '', texto);
  assert.equal(regra('Certidão: decorrido o prazo sem manifestação da parte ré.').semPrazo, true);
});

test('caso trabalhista e prazo não lido ficam fora do "Aceitar todas" e só são distribuídos com as datas informadas', async (t) => {
  const a = await cena(t), tr = caso(a, { funil: TRAB }), ind = caso(a), p1 = pub(a, { processo: tr.processo, texto: REPLICA }), p2 = pub(a, { processo: ind.processo, texto: 'Intime-se o autor para réplica no prazo de quinze dias.' });
  const r = await a.post('/api/publicacoes/aceitar-todas', {}, { usuario: COORD });
  assert.equal(r.corpo.distribuidas, 0);
  assert.deepEqual(r.corpo.fora.map((x) => x.id).sort(), [p1, p2].sort());
  await recusa(a, '/api/publicacoes/distribuir', { id: p1 }, 409, /Caso trabalhista/);
  await recusa(a, '/api/publicacoes/distribuir', { id: p2 }, 409, /regra não leu/);
  const ok = await a.post('/api/publicacoes/distribuir', { id: p1, tipo: 'Manifestação', advogadoId: String(BEATRIZ), inicio: HOJE, dataInterna: dia(5), dataFatal: dia(7), prioridade: 'P2' }, { usuario: COORD });
  assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
});

test('distribuir grava a data da publicação como última movimentação do caso, só se for mais nova', async (t) => {
  const a = await cena(t), velho = caso(a, { mov: dia(-90) }), novo = caso(a, { mov: HOJE });
  const p1 = pub(a, { processo: velho.processo, data: dia(-3) }), p2 = pub(a, { processo: novo.processo, data: dia(-3) });
  for (const id of [p1, p2]) assert.equal((await a.post('/api/publicacoes/distribuir', { id }, { usuario: COORD })).status, 200);
  assert.deepEqual([velho.id, novo.id].map((id) => String(bruto(a, id)[dx('ULTMOVEM')]).slice(0, 10)), [dia(-3), HOJE]);
});

test('reabrir publicação: ciente ou distribuída volta para a caixa com motivo; com prazo em curso é recusada; o prazo cumprido não é reaproveitado', async (t) => {
  const a = await cena(t), c = caso(a), p = pub(a, { processo: c.processo }), motivo = 'Marcada como ciente por engano.';
  await recusa(a, '/api/publicacoes/reabrir', { id: p, motivo }, 409, /já está na caixa/);
  await a.post('/api/publicacoes/ciente', { id: p }, { usuario: COORD });
  await recusa(a, '/api/publicacoes/reabrir', { id: p, motivo: 'curto' }, 400, /Motivo/);
  assert.deepEqual((await painel(a)).tratadas.map((x) => [x.id, x.etapa, x.prazoEmCurso]), [[p, 'Ciente · sem prazo', 0]]);
  const dois = await Promise.all([1, 2].map(() => a.post('/api/publicacoes/reabrir', { id: p, motivo }, { usuario: COORD })));
  assert.deepEqual(dois.map((r) => r.status).sort(), [200, 409]);
  assert.equal(etapaDe(a, PUB, p), 'Pendente');
  const d = (await a.post('/api/publicacoes/distribuir', { id: p }, { usuario: COORD })).corpo;
  await recusa(a, '/api/publicacoes/reabrir', { id: p, motivo }, 409, /prazo em curso/);
  assert.equal((await painel(a)).tratadas[0].prazoEmCurso, d.prazoId);
  a.db.run("UPDATE prazos SET status = 'cumprido' WHERE id = ?", d.prazoId);
  assert.equal((await a.post('/api/publicacoes/reabrir', { id: p, motivo }, { usuario: DIRETOR })).status, 200);
  const outra = (await a.post('/api/publicacoes/distribuir', { id: p }, { usuario: COORD })).corpo;
  assert.deepEqual([outra.reaproveitado, outra.prazoId === d.prazoId], [false, false]);
  assert.equal(eventosDe(a, c.id).filter((e) => e.titulo === 'Publicação reaberta').length, 2);
  assert.equal(auditoriaDe(a, 'publicacoes.reabrir').length, 2);
});

test('corrigir o valor do orçamento que está com a parceira: a lista mostra, a parceira é avisada e o histórico guarda os dois valores', async (t) => {
  const a = await cena(t), c = caso(a, { etapa: 'Orçamento para aprovar' });
  bruto(a, c.id)[dx('ORCVALOR')] = '1500|BRL';
  assert.deepEqual((await painel(a)).cartoes.precificar.orcados.map((x) => [x.id, x.valor]), [[c.id, 1500]]);
  await recusa(a, '/api/publicacoes/corrigir-orcamento', { id: c.id, valor: '1.500,00' }, 400, /já tem/);
  await recusa(a, '/api/publicacoes/corrigir-orcamento', { id: c.id, valor: '' }, 400);
  assert.equal((await a.post('/api/publicacoes/corrigir-orcamento', { id: c.id, valor: '1.800,00' }, { usuario: COORD })).status, 200);
  assert.match(eventosDe(a, c.id).pop().texto, /valor corrigido de R\$\s1\.500,00 para R\$\s1\.800,00/);
});

test('caixa: ordem de chegada, o caso achado pelo campo ou pelo número do processo, e a carga que cada sugestão soma', async (t) => {
  const a = await cena(t);
  const c1 = caso(a, { advogado: BEATRIZ }), semDono = caso(a, { advogado: null }), outroSemDono = caso(a, { advogado: null });
  const encerrado = caso(a, { etapa: 'Encerrada com êxito', advogado: RENATA }), ativo = caso(a, { processo: encerrado.processo, advogado: ANDRE });
  prazo(a, { advogado: RENATA }); prazo(a, { advogado: RENATA }); prazo(a, { advogado: ANDRE }); prazo(a, { advogado: JULIANA }); prazo(a, { advogado: JULIANA }); prazo(a, { advogado: JULIANA });
  caso(a, { etapa: CONFERENCIA, advogado: RODRIGO, processo: '' });                                            // pasta em conferência também é carga
  const p1 = pub(a, { processo: c1.processo.replace(/\D/g, '') });                                             // só os dígitos: acha o caso do mesmo jeito
  const p2 = pub(a, { processo: cnj(7777777), casoId: c1.id });                                                // o campo CASO vale mais que o número
  const p3 = pub(a, { processo: semDono.processo }), p4 = pub(a, { processo: outroSemDono.processo });
  const p5 = pub(a, { processo: encerrado.processo }), p6 = pub(a, { processo: cnj(8888888) }), p7 = pub(a, { processo: c1.processo, texto: JUNTADA });
  const d = await painel(a), itens = d.caixa.itens;
  assert.deepEqual(itens.map((x) => x.id), [p1, p2, p3, p4, p5, p6, p7]);
  assert.deepEqual(itens.map((x) => x.caso && x.caso.id), [c1.id, c1.id, semDono.id, outroSemDono.id, ativo.id, null, c1.id]);
  assert.deepEqual(itens[0].caso, { id: c1.id, funil: IND, numero: itens[0].caso.numero, cliente: c1.cliente, empresa: 'Revisa Mais Consultoria' });
  // cargas: Beatriz 0, Renata 2, André 1, Juliana 3, Rodrigo 1 (a pasta em conferência)
  assert.deepEqual(d.advogados.map((x) => [x.id, x.carga]).sort(), [['905', 0], ['907', 2], ['908', 1], ['909', 3], ['910', 1]]);
  assert.deepEqual(itens.slice(0, 5).map((x) => x.sugestao.advogadoId), ['905', '905', '908', '910', '908']);     // 2 para Beatriz; depois André (1→2), Rodrigo (1→2), e o caso ativo é do André
  assert.deepEqual(itens.map((x) => x.sugestao.completa), [true, true, true, true, true, false, false]);
  assert.deepEqual([d.caixa.total, d.caixa.completas], [7, 5]);
  assert.equal(itens[6].sugestao.semPrazo, true);
});

// ---------- registrar e corrigir ----------

test('registrar publicação: entra como Pendente, com o processo na máscara e ligada ao caso do mesmo número', async (t) => {
  const a = await cena(t), c = caso(a);
  const r = await a.post('/api/publicacoes/registrar', { fonte: 'DJEN', data: dia(-1), processo: c.processo.replace(/\D/g, ''), texto: `  ${REPLICA}  ` }, { usuario: COORD });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const d = bruto(a, r.corpo.id);
  assert.equal(etapaDe(a, PUB, r.corpo.id), 'Pendente');
  assert.deepEqual([d[dx('PROCESSO')], d[dx('TEXTO')], String(d[dx('PUBEM')]).slice(0, 10), Number(d[dx('CASO')]), d[dx('TRIBUNAL')], Number(d.COMPANY_ID)], [c.processo, REPLICA, dia(-1), c.id, 'TJRS', a.empresas['Revisa Mais Consultoria']]);
  assert.equal(d[dx('FONTE')], a.f.lista('FONTE', 'DJEN'));
  assert.equal(d.TITLE, `DJEN · ${c.processo} · ${c.cliente}`);
  assert.deepEqual(auditoriaDe(a, 'publicacoes.registrar').map((x) => [x.quem_id, x.alvo]), [['902', `publicacao:${r.corpo.id}`]]);
  const semCaso = await a.post('/api/publicacoes/registrar', { fonte: 'Outro', data: HOJE, processo: cnj(4242), texto: JUNTADA }, { usuario: DIRETOR });
  assert.deepEqual([semCaso.status, semCaso.corpo.casoId, bruto(a, semCaso.corpo.id)[dx('CASO')]], [200, 0, '']);
  await recusa(a, '/api/publicacoes/registrar', { fonte: 'DJEN', data: dia(-1), processo: c.processo, texto: REPLICA }, 409, /já foi registrada/);
  assert.equal((await painel(a)).caixa.total, 2);
});

test('registrar publicação: fonte fora da lista, data que não existe ou futura, processo inválido e texto curto ou longo demais não gravam', async (t) => {
  const a = await cena(t), bom = { fonte: 'DJE-RS', data: HOJE, processo: cnj(31), texto: REPLICA };
  for (const [troca, trecho] of [
    [{ fonte: 'Diário do Zé' }, /Fonte/], [{ fonte: 7 }, /Fonte/], [{ data: '2026-02-30' }, /Data da publicação/], [{ data: dia(1) }, /futura/], [{ data: '15/12/2026' }, /Data da publicação/],
    [{ data: '2020-01-01' }, /confira o ano/], [{ processo: '5001234-00.2026.8.21.0001' }, /Nº do processo/], [{ processo: '123' }, /Nº do processo/], [{ processo: { a: 1 } }, /Nº do processo/],
    [{ texto: 'curto' }, /pelo menos 10/], [{ texto: 'x'.repeat(4001) }, /no máximo 4000/], [{ texto: ['a'] }, /Texto/], [{ texto: undefined }, /Texto/],
  ]) await recusa(a, '/api/publicacoes/registrar', { ...bom, ...troca }, 400, trecho);
});

test('marcas de direção (U+202A–U+202E, U+2066–U+2069) saem do texto digitado: a publicação e o aviso gravam limpos, e elas não contam no limite', async (t) => {
  const a = await cena(t), c = caso(a);
  const texto = `${REPLICA}${' Prazo comum às partes.'.repeat(200)}`.slice(0, 3999) + '.';
  assert.equal(texto.length, 4000);
  const r = await a.post('/api/publicacoes/registrar', { fonte: 'DJEN', data: dia(-1), processo: c.processo, texto: `\u202E${texto}\u202C\u2066` }, { usuario: COORD });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(bruto(a, r.corpo.id)[dx('TEXTO')], texto);
  // Sem as marcas é a mesma publicação; passou de 4000 com o que se lê, recusada como antes.
  await recusa(a, '/api/publicacoes/registrar', { fonte: 'DJEN', data: dia(-1), processo: c.processo, texto }, 409, /já foi registrada/);
  await recusa(a, '/api/publicacoes/registrar', { fonte: 'DJEN', data: dia(-2), processo: c.processo, texto: `\u2067${texto}x\u2069` }, 400, /no máximo 4000/);
  const aviso = await a.post('/api/publicacoes/aviso', { texto: '\u2067Priorizar\u2069 as réplicas.\u202A', alvo: 'equipe' }, { usuario: COORD });
  assert.equal(aviso.status, 200, JSON.stringify(aviso.corpo));
  assert.deepEqual(auditoriaDe(a, 'publicacoes.aviso').map((l) => JSON.parse(l.detalhe).texto), ['Priorizar as réplicas.']);
  await recusa(a, '/api/publicacoes/aviso', { texto: '\u202E\u202Eoi\u202C\u202C', alvo: 'equipe' }, 400, /pelo menos 5/);
});

test('corrigir o número do processo: a publicação passa a achar o caso; número inválido e publicação fora da caixa são recusados', async (t) => {
  const a = await cena(t), c = caso(a), p = pub(a, { processo: cnj(5151) }), distribuida = pub(a, { etapa: 'Distribuída · prazo criado' });
  assert.equal((await painel(a)).caixa.itens[0].caso, null);
  await recusa(a, '/api/publicacoes/corrigir-processo', { id: p, processo: '5001234-00.2026.8.21.0001' }, 400, /Nº do processo/);
  await recusa(a, '/api/publicacoes/corrigir-processo', { id: 'x', processo: c.processo }, 400, /inválido/);
  await recusa(a, '/api/publicacoes/corrigir-processo', { id: distribuida, processo: c.processo }, 409, /já foi distribuída/);
  await recusa(a, '/api/publicacoes/corrigir-processo', { id: c.id, processo: c.processo }, 404);                     // id de um caso não é publicação
  const r = await a.post('/api/publicacoes/corrigir-processo', { id: p, processo: c.processo }, { usuario: COORD });
  assert.deepEqual([r.status, r.corpo.casoId], [200, c.id]);
  assert.deepEqual([bruto(a, p)[dx('PROCESSO')], Number(bruto(a, p)[dx('CASO')])], [c.processo, c.id]);
  const item = (await painel(a)).caixa.itens[0];
  assert.deepEqual([item.caso.id, item.sugestao.completa], [c.id, true]);
});

// ---------- distribuir, ciente, aceitar todas ----------

test('distribuir pela sugestão: cria o prazo com a publicação, move para "Distribuída · prazo criado" e registra no caso', async (t) => {
  const a = await cena(t), c = caso(a, { advogado: BEATRIZ }), p = pub(a, { processo: c.processo });
  const r = await a.post('/api/publicacoes/distribuir', { id: p }, { usuario: COORD });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const linha = a.db.get('SELECT * FROM prazos WHERE id = ?', r.corpo.prazoId), fatal = R.somaProcessuais(HOJE, 15);
  assert.deepEqual([linha.caso_id, linha.tipo, linha.nivel, linha.prioridade, linha.advogado_id, linha.inicio, linha.data_interna, linha.data_fatal, linha.status, linha.publicacao_id, linha.criado_por],
    [c.id, 'Réplica', 'N2', 'P2', '905', HOJE, '2027-02-03', fatal, 'aberto', p, 'Carlos Mendes']);
  const d = bruto(a, p);
  assert.equal(etapaDe(a, PUB, p), 'Distribuída · prazo criado');
  assert.deepEqual([Number(d[dx('PRZCRIADO')]), String(d[dx('ADVOGADO')]), String(d[dx('PRZFATAL')]).slice(0, 10), Number(d[dx('CASO')]), String(d.ASSIGNED_BY_ID)], [linha.id, '905', fatal, c.id, '905']);
  assert.equal(new Date(d[dx('DISTEM')]).toISOString(), AGORA);
  const eventos = eventosDe(a, c.id);
  assert.deepEqual(eventos.map((e) => [e.tipo, e.titulo, e.prazo_id]), [['prazo', 'Prazo criado', linha.id], ['processo', 'Publicação distribuída', linha.id]]);
  assert.match(eventos[1].texto, /DJE-RS · publicada em 15\/12\/2026 · .*\nIntime-se a parte autora/);
  const auditoria = auditoriaDe(a, 'publicacoes.distribuir');
  assert.deepEqual([auditoria.length, auditoria[0].alvo, JSON.parse(auditoria[0].detalhe).porRegra], [1, `publicacao:${p}`, true]);
  assert.equal(a.f.chamadas.filter((x) => x.metodo === 'tasks.task.add').length, 1, 'a tarefa espelho do prazo');
  const depois = await painel(a);
  assert.deepEqual([depois.caixa.total, depois.indicadores.publicacoes.distribuidas], [0, 1]);
  await recusa(a, '/api/publicacoes/distribuir', { id: p }, 409, /já foi distribuída/);
});

test('distribuir com ajuste: vale o que a coordenação escolheu, inclusive sem prazo fatal', async (t) => {
  const a = await cena(t), c = caso(a, { advogado: BEATRIZ }), p = pub(a, { processo: c.processo }), semPrazo = pub(a, { processo: c.processo, texto: JUNTADA });
  const r = await a.post('/api/publicacoes/distribuir', { id: p, tipo: 'Apelação', advogadoId: String(RENATA), inicio: dia(1), dataInterna: dia(6), dataFatal: dia(9), prioridade: 'P1' }, { usuario: DIRETOR });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const linha = a.db.get('SELECT * FROM prazos WHERE id = ?', r.corpo.prazoId);
  assert.deepEqual([linha.tipo, linha.nivel, linha.prioridade, linha.advogado_id, linha.inicio, linha.data_interna, linha.data_fatal], ['Apelação', 'N2', 'P1', '907', dia(1), dia(6), dia(9)]);
  assert.deepEqual([String(bruto(a, p)[dx('ADVOGADO')]), JSON.parse(auditoriaDe(a, 'publicacoes.distribuir')[0].detalhe).porRegra], ['907', false]);
  // publicação que a regra deu como "sem prazo": com tipo e data escolhidos à mão vira prazo, sem fatal
  const r2 = await a.post('/api/publicacoes/distribuir', { id: semPrazo, tipo: 'Manifestação', advogadoId: String(ANDRE), dataInterna: dia(4), dataFatal: '', prioridade: 'P3' }, { usuario: COORD });
  assert.equal(r2.status, 200, JSON.stringify(r2.corpo));
  const linha2 = a.db.get('SELECT * FROM prazos WHERE id = ?', r2.corpo.prazoId);
  assert.deepEqual([linha2.tipo, linha2.advogado_id, linha2.data_interna, linha2.data_fatal, bruto(a, semPrazo)[dx('PRZFATAL')]], ['Manifestação', '908', dia(4), null, '']);
});

test('distribuir: entrada inválida e publicação que não pode virar prazo são recusadas sem gravar nada', async (t) => {
  const a = await cena(t), c = caso(a), p = pub(a, { processo: c.processo });
  const semCaso = pub(a, { processo: cnj(6161) }), semPrazo = pub(a, { processo: c.processo, texto: JUNTADA }), ciente = pub(a, { processo: c.processo, etapa: 'Ciente · sem prazo' });
  for (const [corpo, status, trecho] of [
    [{ id: 0 }, 400, /inválido/], [{ id: '1; DROP' }, 400, /inválido/], [{}, 400, /inválido/], [{ id: p, tipo: 'Tipo que não existe' }, 400, /Tipo/], [{ id: p, prioridade: 'P9' }, 400, /Prioridade/],
    [{ id: p, advogadoId: 'abc' }, 400, /Advogado/], [{ id: p, dataInterna: '2026-13-01' }, 400, /Data limite interna/], [{ id: p, inicio: 'ontem' }, 400, /Início/], [{ id: p, dataFatal: '31/12/2026' }, 400, /Prazo fatal/],
    [{ id: p, inicio: dia(9), dataInterna: dia(3), dataFatal: dia(10) }, 400, /antes do início/], [{ id: p, dataInterna: dia(9), dataFatal: dia(3) }, 400, /não pode passar do prazo fatal/],
    [{ id: p, advogadoId: String(COORD) }, 400, /[Aa]dvogado/], [{ id: semCaso }, 409, /não foi encontrado entre os casos/], [{ id: semPrazo }, 409, /não encontrou prazo/], [{ id: ciente }, 409, /já foi distribuída ou marcada/],
    [{ id: c.id }, 404], [{ id: 987654 }, 404],
  ]) await recusa(a, '/api/publicacoes/distribuir', corpo, status, trecho);
  assert.equal(etapaDe(a, PUB, p), 'Pendente');
});

test('distribuir: o clique dobrado cria um prazo só, e a tentativa que parou no meio aproveita o prazo que já existe', async (t) => {
  const a = await cena(t), c = caso(a), p = pub(a, { processo: c.processo }), p2 = pub(a, { processo: c.processo });
  const [r1, r2] = await Promise.all([a.post('/api/publicacoes/distribuir', { id: p }, { usuario: COORD }), a.post('/api/publicacoes/distribuir', { id: p }, { usuario: DIRETOR })]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', p).n, 1);
  // o Bitrix24 falha na hora de mover a publicação: o prazo ficou criado; na segunda tentativa nada é criado de novo
  a.f.falhar('crm.deal.update', 5);
  const falhou = await calado(() => a.post('/api/publicacoes/distribuir', { id: p2 }, { usuario: COORD }));
  assert.ok(falhou.status >= 500, JSON.stringify(falhou.corpo));
  a.f.falhar('crm.deal.update', 0);
  const criado = a.db.all('SELECT id FROM prazos WHERE publicacao_id = ?', p2);
  assert.equal(criado.length, 1);
  assert.equal(etapaDe(a, PUB, p2), 'Pendente');
  let de_novo;
  for (let i = 0; i < 6 && (!de_novo || de_novo.status !== 200); i++) de_novo = await calado(() => a.post('/api/publicacoes/distribuir', { id: p2, advogadoId: String(RENATA) }, { usuario: COORD }));
  assert.equal(de_novo.status, 200, JSON.stringify(de_novo.corpo));
  assert.deepEqual([de_novo.corpo.prazoId, de_novo.corpo.advogadoId, a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', p2).n], [criado[0].id, '905', 1]);
  assert.deepEqual([etapaDe(a, PUB, p2), Number(bruto(a, p2)[dx('PRZCRIADO')]), String(bruto(a, p2)[dx('ADVOGADO')])], ['Distribuída · prazo criado', criado[0].id, '905']);
});

test('marcar ciente: vai para "Ciente · sem prazo" sem criar prazo, com registro no caso quando há caso', async (t) => {
  const a = await cena(t), c = caso(a), p = pub(a, { processo: c.processo, texto: JUNTADA }), semCaso = pub(a, { processo: cnj(7171), texto: JUNTADA });
  const r = await a.post('/api/publicacoes/ciente', { id: p }, { usuario: COORD });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([etapaDe(a, PUB, p), Number(bruto(a, p)[dx('CASO')]), new Date(bruto(a, p)[dx('DISTEM')]).toISOString(), a.db.get('SELECT COUNT(*) AS n FROM prazos').n], ['Ciente · sem prazo', c.id, AGORA, 0]);
  assert.deepEqual(eventosDe(a, c.id).map((e) => [e.tipo, e.titulo]), [['processo', 'Publicação sem prazo: ciente']]);
  assert.equal((await a.post('/api/publicacoes/ciente', { id: semCaso }, { usuario: DIRETOR })).status, 200);
  assert.deepEqual([etapaDe(a, PUB, semCaso), auditoriaDe(a, 'publicacoes.ciente').length], ['Ciente · sem prazo', 2]);
  await recusa(a, '/api/publicacoes/ciente', { id: p }, 409, /já foi distribuída ou marcada/);
  await recusa(a, '/api/publicacoes/ciente', { id: -3 }, 400, /inválido/);
  await recusa(a, '/api/publicacoes/ciente', { id: c.id }, 404);
});

test('aceitar todas: distribui as sugestões completas e diz quantas ficaram de fora e por quê', async (t) => {
  const a = await cena(t), c1 = caso(a, { advogado: BEATRIZ }), c2 = caso(a, { advogado: null });
  const p1 = pub(a, { processo: c1.processo }), p2 = pub(a, { processo: c2.processo, texto: 'Intimem-se as partes para especificarem provas, em 5 dias.' });
  const semPrazo = pub(a, { processo: c1.processo, texto: JUNTADA }), semCaso = pub(a, { processo: cnj(8181) });
  const r = await a.post('/api/publicacoes/aceitar-todas', {}, { usuario: COORD });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.distribuidas, 2);
  assert.deepEqual(r.corpo.fora.map((x) => x.id), [semPrazo, semCaso]);
  assert.match(r.corpo.fora[0].motivo, /Sem prazo no texto/);
  assert.match(r.corpo.fora[1].motivo, /Processo não encontrado/);
  assert.deepEqual([p1, p2, semPrazo, semCaso].map((id) => etapaDe(a, PUB, id)), ['Distribuída · prazo criado', 'Distribuída · prazo criado', 'Pendente', 'Pendente']);
  const prazos = a.db.all('SELECT publicacao_id, tipo, advogado_id, caso_id FROM prazos ORDER BY id');
  assert.deepEqual(prazos.map((x) => [x.publicacao_id, x.tipo, x.caso_id]), [[p1, 'Réplica', c1.id], [p2, 'Provas', c2.id]]);
  assert.equal(prazos[0].advogado_id, '905');
  assert.notEqual(prazos[1].advogado_id, '905', 'o caso sem advogado vai para quem tem menos carga');
  const denovo = await a.post('/api/publicacoes/aceitar-todas', {}, { usuario: COORD });
  assert.deepEqual([denovo.corpo.distribuidas, denovo.corpo.fora.length, a.db.get('SELECT COUNT(*) AS n FROM prazos').n], [0, 2, 2]);
});

// M4: a caixa cheia não vira um POST de minutos — cada rodada distribui no máximo 10 e diz quantas restam; a tela chama de
// novo com os ids já vistos (os que ficaram de fora), até zerar.
test('aceitar todas em rodadas: no máximo 10 por POST, "restantes" e "vistos" até zerar, sem repetir quem ficou de fora', async (t) => {
  const a = await cena(t), c = caso(a, { advogado: BEATRIZ });
  const boas = Array.from({ length: 23 }, () => pub(a, { processo: c.processo }));
  const semPrazo = pub(a, { processo: c.processo, texto: JUNTADA });
  const rodadas = [];
  let vistos = [];
  for (let i = 0; i < 5; i++) {
    const r = await a.post('/api/publicacoes/aceitar-todas', { vistos }, { usuario: COORD });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    rodadas.push([r.corpo.distribuidas, r.corpo.restantes, r.corpo.fora.map((x) => x.id)]);
    vistos = vistos.concat(r.corpo.vistos);
    if (!r.corpo.restantes) break;
  }
  assert.deepEqual(rodadas, [[10, 13, [semPrazo]], [10, 3, []], [3, 0, []]]);
  assert.ok(boas.every((id) => etapaDe(a, PUB, id) === 'Distribuída · prazo criado'));
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos').n, 23);
  await recusa(a, '/api/publicacoes/aceitar-todas', { vistos: 'x' }, 400, /já vistas/);
  await recusa(a, '/api/publicacoes/aceitar-todas', { vistos: [1, -2] }, 400, /já vistas/);
});

// ---------- cartões: precificar, revisão, andamento, chamados ----------

test('precificar: o valor vai para o caso e o pedido segue para "Orçamento para aprovar"; valor ruim e etapa errada não gravam', async (t) => {
  const a = await cena(t), c = caso(a, { etapa: 'Aguardando precificação', tese: 'Defesa da empresa', processo: '', advogado: null }), outro = caso(a, { etapa: ATIVA });
  for (const valor of ['', 'abc', '-5', 0, { v: 1 }, 'x'.repeat(31)]) await recusa(a, '/api/publicacoes/precificar', { id: c.id, valor }, 400, /Valor do orçamento/);
  await recusa(a, '/api/publicacoes/precificar', { id: outro.id, valor: '900' }, 409);
  await recusa(a, '/api/publicacoes/precificar', { id: 424242, valor: '900' }, 404);
  await recusa(a, '/api/publicacoes/precificar', { id: 'a', valor: '900' }, 400, /inválido/);
  const r = await a.post('/api/publicacoes/precificar', { id: c.id, valor: 'R$ 2.500,00' }, { usuario: COORD });
  assert.deepEqual([r.status, r.corpo.etapa], [200, 'Orçamento para aprovar']);
  assert.deepEqual([etapaDe(a, IND, c.id), Number.parseFloat(bruto(a, c.id)[dx('ORCVALOR')])], ['Orçamento para aprovar', 2500]);
  assert.equal((await painel(a)).cartoes.precificar.total, 0);
});

test('revisão da peça: validar e pedir ajuste devolvem o prazo ao advogado; nota curta, decisão estranha e prazo fora da revisão são recusados', async (t) => {
  const a = await cena(t), c = caso(a);
  const p1 = prazo(a, { casoId: c.id, status: 'com_supervisor', revisao: 'enviada' }), p2 = prazo(a, { casoId: c.id, status: 'com_supervisor', revisao: 'enviada' }), aberto = prazo(a, { casoId: c.id });
  await recusa(a, '/api/publicacoes/revisao', { id: p1, decisao: 'aprovar', nota: '' }, 400, /Decisão/);
  await recusa(a, '/api/publicacoes/revisao', { id: p1, decisao: 'ajuste', nota: 'curta' }, 400, /pelo menos 10/);
  await recusa(a, '/api/publicacoes/revisao', { id: p1, decisao: 'validar', nota: 'x'.repeat(2001) }, 400, /no máximo 2000/);
  await recusa(a, '/api/publicacoes/revisao', { id: aberto, decisao: 'validar', nota: '' }, 409, /não está com o supervisor/);
  await recusa(a, '/api/publicacoes/revisao', { id: 9999, decisao: 'validar', nota: '' }, 404);
  const ok = await a.post('/api/publicacoes/revisao', { id: p1, decisao: 'validar', nota: '' }, { usuario: COORD });
  assert.deepEqual([ok.status, ok.corpo.revisao], [200, 'validada']);
  const ajuste = await a.post('/api/publicacoes/revisao', { id: p2, decisao: 'ajuste', nota: 'Rever o pedido subsidiário.' }, { usuario: DIRETOR });
  assert.deepEqual([ajuste.status, ajuste.corpo.revisao], [200, 'ajuste']);
  assert.deepEqual(a.db.all('SELECT status, revisao, revisao_nota, revisao_por FROM prazos WHERE id IN (?, ?) ORDER BY id', p1, p2),
    [{ status: 'aberto', revisao: 'validada', revisao_nota: '', revisao_por: 'Carlos Mendes' }, { status: 'aberto', revisao: 'ajuste', revisao_nota: 'Rever o pedido subsidiário.', revisao_por: 'Diretoria' }]);
  assert.equal((await a.get(`/api/publicacoes/peca?id=${aberto}`, { usuario: COORD })).status, 404, 'prazo sem peça enviada');
  assert.equal((await a.get('/api/publicacoes/peca?id=abc', { usuario: COORD })).status, 400);
});

test('processo parado: cria o prazo "Dar andamento" para o advogado do caso; fora da regra, nada é criado', async (t) => {
  const a = await cena(t), parado = caso(a, { mov: dia(-80), advogado: RENATA }), recente = caso(a, { mov: dia(-10) }), semDono = caso(a, { mov: dia(-80), advogado: null });
  const inativo = caso(a, { mov: dia(-80), etapa: CONFERENCIA }), trabalhista = caso(a, { mov: dia(-61), funil: TRAB, advogado: ANDRE });
  await recusa(a, '/api/publicacoes/andamento', { id: parado.id }, 400, /ainda não foram definidos/);                      // sem [DIAS] em Parâmetros, a data é obrigatória
  await recusa(a, '/api/publicacoes/andamento', { id: parado.id, data: dia(-1) }, 400, /de hoje em diante/);
  await recusa(a, '/api/publicacoes/andamento', { id: parado.id, data: '2026-02-31' }, 400, /Data limite interna/);
  await recusa(a, '/api/publicacoes/andamento', { id: recente.id, data: dia(5) }, 409, /movimentação recente/);
  await recusa(a, '/api/publicacoes/andamento', { id: semDono.id, data: dia(5) }, 409, /sem advogado/);
  await recusa(a, '/api/publicacoes/andamento', { id: inativo.id, data: dia(5) }, 409, /processo ativo/);
  await recusa(a, '/api/publicacoes/andamento', { id: 555555, data: dia(5) }, 404);
  const r = await a.post('/api/publicacoes/andamento', { id: parado.id, data: dia(7) }, { usuario: COORD });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const linha = a.db.get('SELECT * FROM prazos WHERE id = ?', r.corpo.prazoId);
  assert.deepEqual([linha.caso_id, linha.tipo, linha.nivel, linha.prioridade, linha.advogado_id, linha.data_interna, linha.data_fatal], [parado.id, 'Dar andamento', 'N3', 'P2', '907', dia(7), null]);
  await recusa(a, '/api/publicacoes/andamento', { id: parado.id, data: dia(7) }, 409, /já tem um prazo/);
  ligar(a, 'dias_andamento', 3);                                                                                              // com [DIAS] definido, a data sai da regra
  const r2 = await a.post('/api/publicacoes/andamento', { id: trabalhista.id }, { usuario: DIRETOR });
  assert.equal(r2.status, 200, JSON.stringify(r2.corpo));
  assert.deepEqual(a.db.get('SELECT funil, advogado_id, data_interna FROM prazos WHERE id = ?', r2.corpo.prazoId), { funil: TRAB, advogado_id: '908', data_interna: R.somaUteis(HOJE, 3) });
  const c = (await painel(a)).cartoes.parados;
  assert.deepEqual([c.diasAndamento, c.total, c.comAdvogado, c.semPrazo], [3, 3, 2, 1]);
});

test('chamado da parceira: a conversa abre e a resposta fica no chamado, que passa a "Respondido"', async (t) => {
  const a = await cena(t), id = a.f.novo('Chamados', 'Aberto', { TITLE: 'Dúvida sobre a fatura', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], NUMERO: 'CH-0009' });
  const aberto = await a.get(`/api/publicacoes/chamado?id=${id}`, { usuario: COORD });
  assert.deepEqual([aberto.status, aberto.corpo.chamado.numero, aberto.corpo.chamado.assunto, Array.isArray(aberto.corpo.conversa)], [200, 'CH-0009', 'Dúvida sobre a fatura', true]);
  await recusa(a, '/api/publicacoes/chamado-responder', { id, texto: 'x' }, 400, /Resposta/);
  await recusa(a, '/api/publicacoes/chamado-responder', { id, texto: 'y'.repeat(4001) }, 400, /no máximo 4000/);
  await recusa(a, '/api/publicacoes/chamado-responder', { id: 0, texto: 'Resposta completa.' }, 400, /inválido/);
  assert.equal((await a.get('/api/publicacoes/chamado?id=999999', { usuario: COORD })).status, 404);
  const r = await a.post('/api/publicacoes/chamado-responder', { id, texto: 'A segunda via segue hoje.' }, { usuario: COORD });
  assert.deepEqual([r.status, r.corpo.etapa, etapaDe(a, 'Chamados', id)], [200, 'Respondido', 'Respondido']);
  assert.ok([...a.f.comentarios.values()].some((c) => Number(c.ENTITY_ID) === id && c.COMMENT.includes('A segunda via segue hoje.')));
  assert.equal((await painel(a)).cartoes.esperando.totalChamados, 0);
});

// ---------- pastas, prazos em atraso, consultas e avisos ----------

test('distribuir pasta: vai para o advogado escolhido, em conferência; a lista sugere o de menor carga, urgente primeiro', async (t) => {
  const a = await cena(t);
  const antiga = caso(a, { etapa: LIVRE, advogado: null, processo: '', criado: as(dia(-2), '10:00') }), nova = caso(a, { etapa: LIVRE, advogado: null, processo: '', criado: as(HOJE, '09:00') });
  const urgente = caso(a, { etapa: LIVRE, advogado: null, processo: '', urgente: true, criado: as(HOJE, '10:00') });
  for (const adv of [BEATRIZ, BEATRIZ, RENATA, ANDRE, JULIANA, JULIANA, RODRIGO, RODRIGO]) prazo(a, { advogado: adv });
  const d = await painel(a);
  // cargas: André 1, Renata 1, os outros 2; no empate vale a ordem alfabética do nome (sem o Dr./Dra.)
  assert.deepEqual(d.pastas.itens.map((x) => [x.id, x.sugestao.advogadoId, x.sugestao.carga]), [[urgente.id, '908', 1], [antiga.id, '907', 1], [nova.id, '908', 2]]);
  assert.deepEqual([d.indicadores.pastas, d.indicadores.automatico], [3, { ligado: false, hora: 7, quando: HOJE }]);
  await recusa(a, '/api/publicacoes/distribuir-pasta', { id: antiga.id, advogadoId: String(COORD) }, 400);
  await recusa(a, '/api/publicacoes/distribuir-pasta', { id: antiga.id, advogadoId: '' }, 400, /Advogado/);
  await recusa(a, '/api/publicacoes/distribuir-pasta', { id: 313131, advogadoId: String(RENATA) }, 404);
  const r = await a.post('/api/publicacoes/distribuir-pasta', { id: antiga.id, advogadoId: String(RENATA) }, { usuario: COORD });
  assert.deepEqual([r.status, r.corpo.etapa], [200, CONFERENCIA]);
  assert.deepEqual([etapaDe(a, IND, antiga.id), String(bruto(a, antiga.id)[dx('ADVOGADO')])], [CONFERENCIA, '907']);
  assert.deepEqual(eventosDe(a, antiga.id).map((e) => [e.titulo, e.quem_nome]), [['Pasta distribuída', 'Carlos Mendes']]);
  await recusa(a, '/api/publicacoes/distribuir-pasta', { id: antiga.id, advogadoId: String(ANDRE) }, 409);
  assert.equal((await a.get('/api/selos', { usuario: COORD })).corpo.publicacoes, 2);
});

test('prazo em atraso: transferir troca o advogado e marcar urgente põe P1', async (t) => {
  const a = await cena(t), c = caso(a), p = prazo(a, { casoId: c.id, interna: dia(-2), fatal: dia(1) });
  assert.deepEqual((await painel(a)).atrasados.map((x) => [x.id, x.advogadoId, x.prioridade, x.dataInterna]), [[p, '905', 'P2', dia(-2)]]);
  await recusa(a, '/api/publicacoes/prazo-transferir', { id: p, advogadoId: String(COORD) }, 400);
  await recusa(a, '/api/publicacoes/prazo-transferir', { id: p, advogadoId: 'x' }, 400, /Advogado/);
  await recusa(a, '/api/publicacoes/prazo-transferir', { id: 4040, advogadoId: String(RENATA) }, 404);
  await recusa(a, '/api/publicacoes/prazo-urgente', { id: 4040 }, 404);
  await recusa(a, '/api/publicacoes/prazo-urgente', { id: null }, 400, /inválido/);
  const r = await a.post('/api/publicacoes/prazo-transferir', { id: p, advogadoId: String(RENATA) }, { usuario: COORD });
  assert.deepEqual([r.status, r.corpo.advogado], [200, 'Dra. Renata Moura']);
  const u = await a.post('/api/publicacoes/prazo-urgente', { id: p }, { usuario: DIRETOR });
  assert.deepEqual([u.status, u.corpo.prioridade], [200, 'P1']);
  assert.deepEqual(a.db.get('SELECT advogado_id, advogado_nome, prioridade FROM prazos WHERE id = ?', p), { advogado_id: '907', advogado_nome: 'Dra. Renata Moura', prioridade: 'P1' });
});

test('consultas dos advogados: responder deixa "respondida" na lista até validar; validada sai e não aceita mais nada', async (t) => {
  const a = await cena(t), c = caso(a), p = prazo(a, { casoId: c.id, fatal: dia(6) }), id = consulta(a, { prazoId: p, casoId: c.id });
  const antes = (await painel(a)).consultas;
  assert.deepEqual([antes.aguardando, antes.itens.map((x) => [x.id, x.status, x.pergunta, x.dataFatal, x.mensagens.length])], [1, [[id, 'aguardando', 'Recorro só de um ponto?', dia(6), 1]]]);
  await recusa(a, '/api/publicacoes/consulta-responder', { id, texto: '' }, 400);
  await recusa(a, '/api/publicacoes/consulta-responder', { id: 7777, texto: 'Recorra dos dois pontos.' }, 404);
  await recusa(a, '/api/publicacoes/consulta-validar', { id: 'um' }, 400, /inválido/);
  const r = await a.post('/api/publicacoes/consulta-responder', { id, texto: 'Recorra dos dois pontos.' }, { usuario: COORD });
  assert.deepEqual([r.status, r.corpo.status], [200, 'respondida']);
  const meio = (await painel(a)).consultas;
  assert.deepEqual([meio.aguardando, meio.itens.map((x) => [x.status, x.mensagens.map((m) => m.deQuem)])], [0, [['respondida', ['advogado', 'supervisor']]]]);
  const v = await a.post('/api/publicacoes/consulta-validar', { id }, { usuario: COORD });
  assert.deepEqual([v.status, v.corpo.status, a.db.get('SELECT status FROM consultas WHERE id = ?', id).status], [200, 'validada', 'validada']);
  assert.deepEqual((await painel(a)).consultas.itens, []);
  await recusa(a, '/api/publicacoes/consulta-validar', { id }, 409);
  await recusa(a, '/api/publicacoes/consulta-responder', { id, texto: 'Mais uma coisa.' }, 409);
});

test('avisos de prioridade: publicar para a equipe ou para um advogado ativo e encerrar; o resto é recusado', async (t) => {
  const a = await cena(t);
  for (const [corpo, trecho] of [[{ texto: 'oi', alvo: 'equipe' }, /pelo menos 5/], [{ texto: 'x'.repeat(501), alvo: 'equipe' }, /no máximo 500/], [{ texto: 'Priorizar as réplicas.', alvo: String(COORD) }, /advogado ativo/],
    [{ texto: 'Priorizar as réplicas.', alvo: 'todos' }, /Para/], [{ texto: 'Priorizar as réplicas.', alvo: '905 OR 1=1' }, /Para/], [{ alvo: 'equipe' }, /Aviso/]]) await recusa(a, '/api/publicacoes/aviso', corpo, 400, trecho);
  const equipe = await a.post('/api/publicacoes/aviso', { texto: '  Priorizar as réplicas.  ', alvo: 'equipe' }, { usuario: COORD });
  const pessoal = await a.post('/api/publicacoes/aviso', { texto: 'Beatriz, a audiência mudou de sala.', alvo: String(BEATRIZ) }, { usuario: DIRETOR });
  assert.deepEqual([equipe.status, pessoal.status], [200, 200]);
  assert.deepEqual(a.db.all('SELECT autor_id, autor_nome, alvo, texto, ativo, criado_em FROM avisos ORDER BY id'), [
    { autor_id: '902', autor_nome: 'Carlos Mendes', alvo: 'equipe', texto: 'Priorizar as réplicas.', ativo: 1, criado_em: AGORA },
    { autor_id: '901', autor_nome: 'Diretoria', alvo: '905', texto: 'Beatriz, a audiência mudou de sala.', ativo: 1, criado_em: AGORA }]);
  assert.deepEqual((await painel(a)).avisos.map((x) => [x.id, x.alvo, x.alvoNome, x.autor]), [[pessoal.corpo.id, '905', 'Dra. Beatriz Lopes', 'Diretoria'], [equipe.corpo.id, 'equipe', '', 'Carlos Mendes']]);
  // gravado pelo domínio (D.avisos.criar, com a auditoria avisos.criar); a auditoria do módulo fica junto, apontando o mesmo aviso
  const detalhes = (acao) => auditoriaDe(a, acao).map((l) => [l.quem_id, l.alvo, JSON.parse(l.detalhe)]);
  const criados = [['902', `aviso:${equipe.corpo.id}`, { alvo: 'equipe', texto: 'Priorizar as réplicas.' }], ['901', `aviso:${pessoal.corpo.id}`, { alvo: '905', texto: 'Beatriz, a audiência mudou de sala.' }]];
  assert.deepEqual([detalhes('avisos.criar'), detalhes('publicacoes.aviso')], [criados, criados]);
  await recusa(a, '/api/publicacoes/aviso-encerrar', { id: 99 }, 404, /Aviso não encontrado/);
  await recusa(a, '/api/publicacoes/aviso-encerrar', { id: '1a' }, 400, /inválido/);
  assert.equal((await a.post('/api/publicacoes/aviso-encerrar', { id: equipe.corpo.id }, { usuario: COORD })).status, 200);
  assert.deepEqual([a.db.get('SELECT ativo FROM avisos WHERE id = ?', equipe.corpo.id).ativo, (await painel(a)).avisos.map((x) => x.id)], [0, [pessoal.corpo.id]]);
  assert.deepEqual([detalhes('avisos.encerrar'), detalhes('publicacoes.aviso-encerrar')], [[['902', `aviso:${equipe.corpo.id}`, null]], [['902', `aviso:${equipe.corpo.id}`, null]]]);
  await recusa(a, '/api/publicacoes/aviso-encerrar', { id: equipe.corpo.id }, 409, /já foi encerrado/);
});

test('avisos no painel: os 50 mais novos, e o nome de quem recebe continua lá depois que a pessoa sai do escritório', async (t) => {
  const a = await cena(t);
  for (let i = 1; i <= 52; i++) a.db.ins('avisos', { autor_id: '902', autor_nome: 'Carlos Mendes', alvo: i % 2 ? 'equipe' : String(BEATRIZ), texto: `Aviso ${i}.`, ativo: i === 52 ? 0 : 1, criado_em: AGORA });
  const d = await painel(a);
  assert.deepEqual([d.avisos.length, d.avisos[0].texto, d.avisos[49].texto], [50, 'Aviso 51.', 'Aviso 2.'], 'o encerrado não aparece; dos ativos, os 50 mais novos');
  a.db.run('UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = ?', String(BEATRIZ));
  assert.deepEqual((await painel(a)).avisos.slice(0, 2).map((x) => [x.alvo, x.alvoNome]), [['equipe', ''], ['905', 'Dra. Beatriz Lopes']]);
});

// ---------- selo, automação, velocidade, modo de exemplo ----------

test('selo do menu: publicações pendentes mais pastas aguardando distribuição', async (t) => {
  const a = await cena(t), c = caso(a);
  assert.equal((await a.get('/api/selos', { usuario: COORD })).corpo.publicacoes, 0);
  pub(a, { processo: c.processo }); pub(a, { processo: c.processo, data: dia(-3) }); pub(a, { processo: c.processo, etapa: 'Ciente · sem prazo' });
  caso(a, { etapa: LIVRE, advogado: null, processo: '' }); caso(a, { etapa: CONFERENCIA, processo: '' });
  assert.equal((await a.get('/api/selos', { usuario: COORD })).corpo.publicacoes, 3);
  assert.equal((await a.get('/api/selos', { usuario: DIRETOR })).corpo.publicacoes, 3);
});

// M2: o selo é pedido de tempos em tempos por toda tela aberta: só a contagem (o total da 1ª página, só o ID), guardada por
// um minuto para todos, e descartada quando o CRM grava no Bitrix24.
test('selo do menu: só conta (1 página, só o ID), fica guardado um minuto para todos e gravar descarta', async (t) => {
  const relogio = { ms: Date.parse(`${HOJE}T15:00:00.000Z`) };
  const a = await cena(t, { relogio: () => new Date(relogio.ms) }), c = caso(a);
  for (let i = 0; i < 120; i++) pub(a, { processo: c.processo });
  caso(a, { etapa: LIVRE, advogado: null, processo: '' });
  const listas = (de) => a.f.comandos(de).filter((x) => x.metodo === 'crm.deal.list');
  const selo = async (usuario = COORD) => (await a.get('/api/selos', { usuario })).corpo.publicacoes;
  let de = a.f.chamadas.length;
  assert.equal(await selo(), 121);
  const lidas = listas(de);
  assert.equal(lidas.length, 2, lidas.map((x) => x.metodo).join(', '));
  assert.ok(lidas.every((x) => Number(x.params.start) === 0 && JSON.stringify(Object.values(x.params.select)) === '["ID"]'), JSON.stringify(lidas.map((x) => x.params)));
  de = a.f.chamadas.length;
  assert.equal(await selo(DIRETOR), 121);
  relogio.ms += 50000;
  assert.equal(await selo(), 121);
  assert.equal(listas(de).length, 0, 'dentro do minuto, para qualquer um, a contagem guardada');
  relogio.ms += 11000;
  assert.equal(await selo(), 121);
  assert.equal(listas(de).length, 2, 'passado o minuto, conta de novo');
  assert.equal(a.f.chamadas.slice(de).filter((x) => x.metodo === 'batch' || x.metodo === 'crm.deal.list').length, 1, 'as contagens numa ida só');
  // o CRM gravou no Bitrix24: a contagem é lida de novo na hora
  de = a.f.chamadas.length;
  await a.f.bx.mudarNegocio(c.id, { TITLE: 'gravado pelo CRM' });
  assert.equal(await selo(), 121);
  assert.equal(listas(de).length, 2);
});

test('automação: só com o parâmetro ligado, em dia útil a partir das 7h, e só as pastas livres desde antes de hoje — para o advogado de menor carga', async (t) => {
  const relogio = { agora: '2026-12-14T21:00:00.000Z' };                                      // segunda-feira, 18h
  const a = await cena(t, { relogio: () => new Date(relogio.agora) });
  for (const adv of [BEATRIZ, BEATRIZ, RENATA, ANDRE, ANDRE, JULIANA, JULIANA, RODRIGO, RODRIGO]) prazo(a, { advogado: adv });   // Renata tem a menor carga
  const p1 = caso(a, { etapa: LIVRE, advogado: null, processo: '', criado: '2026-12-14T19:00:00.000Z' }), p2 = caso(a, { etapa: LIVRE, advogado: null, processo: '', criado: '2026-12-14T20:00:00.000Z' });
  const livres = () => [p1, p2].map((p) => etapaDe(a, IND, p.id));
  assert.deepEqual([(await a.rotina('publicacoes.distribuir')).motivo, livres()], ['desligada', [LIVRE, LIVRE]]);
  ligar(a, 'auto_distribuir', true);
  assert.deepEqual([(await a.rotina('publicacoes.distribuir')).feitas, livres()], [[], [LIVRE, LIVRE]], 'no dia em que ficou livre, a pasta espera');
  relogio.agora = '2026-12-15T09:59:00.000Z';                                                 // terça, 06:59 em Brasília
  assert.deepEqual([(await a.rotina('publicacoes.distribuir')).motivo, livres()], ['fora do horário', [LIVRE, LIVRE]]);
  relogio.agora = '2026-12-15T10:00:00.000Z';                                                 // terça, 07:00
  const deHoje = caso(a, { etapa: LIVRE, advogado: null, processo: '', criado: '2026-12-15T09:30:00.000Z' });
  const antes = escritas(a), r = await a.rotina('publicacoes.distribuir');
  assert.deepEqual(r.feitas, [{ id: p1.id, advogadoId: '907' }, { id: p2.id, advogadoId: '908' }], 'a mais antiga primeiro; depois da primeira, Renata e André empatam em 2 e vale a ordem do nome');
  assert.deepEqual([livres(), etapaDe(a, IND, deHoje.id)], [[CONFERENCIA, CONFERENCIA], LIVRE]);
  assert.deepEqual([String(bruto(a, p1.id)[dx('ADVOGADO')]), String(bruto(a, p1.id).ASSIGNED_BY_ID)], ['907', '907']);
  const historico = eventosDe(a, p1.id);
  assert.deepEqual(historico.map((e) => [e.tipo, e.titulo, e.quem_nome]), [['coordenador', 'Pasta distribuída', 'Automação'], ['sistema', 'Distribuição automática', 'Automação']]);
  assert.match(historico[1].texto, /livre desde 14\/12\/2026.*Dra\. Renata Moura.*menor carga \(1 em curso\)/);
  assert.ok(escritas(a) > antes);
  const depois = escritas(a), denovo = await a.rotina('publicacoes.distribuir');             // rodar de novo não repete nada
  assert.deepEqual([denovo.feitas, escritas(a), eventosDe(a, p1.id).length], [[], depois, 2]);
  relogio.agora = '2026-12-19T15:00:00.000Z';                                                 // sábado: a pasta de terça continua esperando
  assert.deepEqual([(await a.rotina('publicacoes.distribuir')).motivo, etapaDe(a, IND, deHoje.id)], ['fora do horário', LIVRE]);
  relogio.agora = '2026-12-21T10:05:00.000Z';                                                 // segunda seguinte, 07:05
  assert.deepEqual([(await a.rotina('publicacoes.distribuir')).feitas.map((x) => x.id), etapaDe(a, IND, deHoje.id)], [[deHoje.id], CONFERENCIA]);
});

test('automação: sem advogado ativo nada é distribuído, e o painel diz quando a próxima rodada acontece', async (t) => {
  const relogio = { agora: AGORA };
  const a = await cena(t, { relogio: () => new Date(relogio.agora) });
  ligar(a, 'auto_distribuir', true);
  const antiga = caso(a, { etapa: LIVRE, advogado: null, processo: '', criado: as(dia(-1), '16:00') });
  assert.deepEqual((await painel(a)).indicadores.automatico, { ligado: true, hora: 7, quando: HOJE });
  a.db.run("UPDATE colaboradores SET ativo = 0 WHERE perfil = 'advogado'");
  assert.deepEqual([(await a.rotina('publicacoes.distribuir')).motivo, etapaDe(a, IND, antiga.id)], ['sem advogado ativo', LIVRE]);
  assert.equal((await painel(a)).pastas.itens[0].sugestao, null);
  a.db.run("UPDATE colaboradores SET ativo = 1 WHERE perfil = 'advogado'");
  relogio.agora = '2026-12-18T23:00:00.000Z';                                                 // sexta, 20h: a pasta que chegar agora só sai na segunda
  a.f.negocios.get(antiga.id).MOVED_TIME = '2026-12-19T02:00:00+03:00';
  assert.equal((await painel(a)).indicadores.automatico.quando, '2026-12-21');
});

// ---------- automação do prazo "Dar andamento" (rotina publicacoes.andamento) ----------

test('automação "Dar andamento": desligada, sem os dias do prazo em Parâmetros ou com dias que passam de um ano, nada é criado', async (t) => {
  const a = await cena(t), c = caso(a, { mov: dia(-80), advogado: RENATA });
  const antes = foto(a), roda = () => a.rotina('publicacoes.andamento');
  assert.deepEqual(await roda(), { motivo: 'desligada', criados: [], pulados: [] });
  ligar(a, 'dias_andamento', 3);
  assert.equal((await roda()).motivo, 'desligada', 'os dias definidos não bastam: a automação tem de estar ligada');
  ligar(a, 'auto_andamento', true);
  a.db.run("DELETE FROM config WHERE k = 'dias_andamento'");
  assert.deepEqual(await roda(), { motivo: 'sem dias_andamento', criados: [], pulados: [] });
  ligar(a, 'dias_andamento', 0);                                                       // como na rota manual, zero não define os dias
  assert.equal((await roda()).motivo, 'sem dias_andamento');
  ligar(a, 'dias_andamento', 400);
  assert.equal((await roda()).motivo, 'dias_andamento passa de um ano');
  ligar(a, 'dias_andamento', 3);
  ligar(a, 'parado_dias', 0);
  assert.equal((await roda()).motivo, 'sem parado_dias');
  assert.equal(foto(a), antes, 'nada gravado no banco nem no Bitrix24');
  a.db.run("DELETE FROM config WHERE k = 'parado_dias'");                              // volta ao padrão: 60 dias
  ligar(a, 'auto_andamento', false);
  assert.equal((await roda()).motivo, 'desligada');
  ligar(a, 'auto_andamento', true);
  assert.deepEqual((await roda()).criados.map((x) => x.casoId), [c.id], 'ligada e com os dias definidos, cria');
});

test('automação "Dar andamento": um prazo por processo parado, para o advogado do caso, com data interna em [DIAS] dias úteis; rodar de novo não repete', async (t) => {
  const a = await cena(t);
  const parado = caso(a, { mov: dia(-80), advogado: RENATA, cliente: 'Lia F. Couto' }), semDono = caso(a, { mov: dia(-80), advogado: null }), saiu = caso(a, { mov: dia(-70), advogado: JULIANA });
  const trabalhista = caso(a, { mov: dia(-61), funil: TRAB, advogado: ANDRE }), noLimite = caso(a, { mov: dia(-60) }), quase = caso(a, { mov: dia(-59) });
  const naoAtivo = caso(a, { mov: dia(-90), etapa: CONFERENCIA }), semMovimentacao = caso(a, { mov: undefined });
  a.db.run('UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = ?', String(JULIANA));                                     // a advogada do caso saiu do escritório
  ligar(a, 'auto_andamento', true);
  ligar(a, 'dias_andamento', 3);
  const interna = R.somaUteis(HOJE, 3), tarefasAntes = a.f.tarefas.size;
  const r = await a.rotina('publicacoes.andamento');
  assert.equal(r.motivo, '');
  assert.deepEqual(r.criados.map((x) => [x.casoId, x.advogadoId]), [[parado.id, '907'], [trabalhista.id, '908'], [noLimite.id, '905']], 'do mais parado para o menos; 60 dias contam');
  assert.deepEqual(r.pulados.map((x) => x.casoId), [semDono.id, saiu.id]);
  assert.match(r.pulados[0].motivo, /sem advogado responsável/);
  assert.match(r.pulados[1].motivo, /advogado ativo/);
  for (const x of [quase, naoAtivo, semMovimentacao, semDono, saiu]) assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ?', x.id).n, 0, `caso ${x.id} sem prazo`);
  assert.deepEqual(a.db.all('SELECT caso_id, funil, tipo, nivel, prioridade, auto, advogado_id, advogado_nome, inicio, data_interna, data_fatal, status, publicacao_id, criado_por FROM prazos ORDER BY id'), [
    { caso_id: parado.id, funil: IND, tipo: 'Dar andamento', nivel: 'N3', prioridade: 'P2', auto: 1, advogado_id: '907', advogado_nome: 'Dra. Renata Moura', inicio: HOJE, data_interna: interna, data_fatal: null, status: 'aberto', publicacao_id: null, criado_por: 'Automação' },
    { caso_id: trabalhista.id, funil: TRAB, tipo: 'Dar andamento', nivel: 'N3', prioridade: 'P2', auto: 1, advogado_id: '908', advogado_nome: 'Dr. André Melo', inicio: HOJE, data_interna: interna, data_fatal: null, status: 'aberto', publicacao_id: null, criado_por: 'Automação' },
    { caso_id: noLimite.id, funil: IND, tipo: 'Dar andamento', nivel: 'N3', prioridade: 'P2', auto: 1, advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: HOJE, data_interna: interna, data_fatal: null, status: 'aberto', publicacao_id: null, criado_por: 'Automação' }]);
  assert.deepEqual(r.criados.map((x) => x.prazoId), a.db.all('SELECT id FROM prazos ORDER BY id').map((l) => l.id));
  // o mesmo rastro da rota manual: histórico do caso, auditoria em nome da Automação e a tarefa-espelho do advogado no Bitrix24
  const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  assert.deepEqual(eventosDe(a, parado.id).map((e) => [e.tipo, e.titulo, e.texto, e.quem_nome]), [['prazo', 'Prazo criado', `Dar andamento para Dra. Renata Moura · data interna ${br(interna)} · criado automaticamente`, 'Automação']]);
  assert.deepEqual(auditoriaDe(a, 'prazos.criar').map((l) => [l.quem_id, JSON.parse(l.detalhe).casoId, JSON.parse(l.detalhe).auto]), [['0', parado.id, true], ['0', trabalhista.id, true], ['0', noLimite.id, true]]);
  assert.equal(a.f.tarefas.size, tarefasAntes + 3);
  const c = (await painel(a)).cartoes.parados;
  assert.deepEqual([c.total, c.comAdvogado, c.semPrazo], [5, 3, 2]);
  // rodar de novo (a rotina roda a cada hora) não repete nada; quem foi pulado continua pulado, sem gravar
  const meio = foto(a), denovo = await a.rotina('publicacoes.andamento');
  assert.deepEqual([denovo.motivo, denovo.criados, denovo.pulados.map((x) => x.casoId), foto(a)], ['', [], [semDono.id, saiu.id], meio]);
  // o botão do cartão segue a mesma regra: o caso que a automação já atendeu não ganha outro prazo
  await recusa(a, '/api/publicacoes/andamento', { id: parado.id }, 409, /já tem um prazo/);
});

test('automação "Dar andamento": o caso que já teve o prazo desde que parou não ganha outro, e o clique durante a rodada não duplica', async (t) => {
  const a = await cena(t), andamento = { tipo: 'Dar andamento', nivel: 'N3', fatal: null };
  const aberto = caso(a, { mov: dia(-80) }), cumprido = caso(a, { mov: dia(-80) }), cancelado = caso(a, { mov: dia(-80) }), deOutraVez = caso(a, { mov: dia(-75) }), clicado = caso(a, { mov: dia(-70) });
  prazo(a, { ...andamento, casoId: aberto.id, criadoEm: as(dia(-100), '09:00') });                                         // em aberto, de antes de parar
  prazo(a, { ...andamento, casoId: cumprido.id, status: 'cumprido', cumpridoEm: as(dia(-5), '10:00'), criadoEm: as(dia(-10), '07:00') });   // já peticionado
  prazo(a, { ...andamento, casoId: cancelado.id, status: 'cancelado', criadoEm: as(dia(-3), '07:00') });                  // a coordenação cancelou
  prazo(a, { ...andamento, casoId: deOutraVez.id, status: 'cumprido', criadoEm: as(dia(-200), '07:00') });                 // de quando parou da outra vez
  ligar(a, 'auto_andamento', true);
  ligar(a, 'dias_andamento', 5);
  // Como no Bitrix24 de verdade, ler o caso leva um instante: o clique chega enquanto a rodada ainda está criando os prazos.
  const lerCaso = a.f.bx.negocio;
  a.f.bx.negocio = async (...args) => { await new Promise((ok) => setTimeout(ok, 5)); return lerCaso.apply(a.f.bx, args); };
  const [manual, r] = await Promise.all([a.post('/api/publicacoes/andamento', { id: clicado.id }, { usuario: COORD }), a.rotina('publicacoes.andamento')]);
  const quantos = (x) => a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ?', x.id).n;
  assert.deepEqual([aberto, cumprido, cancelado, deOutraVez, clicado].map(quantos), [1, 1, 1, 2, 1]);
  assert.deepEqual(r.criados.map((x) => x.casoId).filter((id) => id !== clicado.id), [deOutraVez.id]);
  assert.equal(Number(manual.status === 200) + r.criados.filter((x) => x.casoId === clicado.id).length, 1, 'o botão ou a automação, nunca os dois');
  assert.deepEqual(a.db.get('SELECT auto, data_interna FROM prazos WHERE caso_id = ? ORDER BY id DESC LIMIT 1', deOutraVez.id), { auto: 1, data_interna: R.somaUteis(HOJE, 5) });
  // a automação não refaz o prazo cancelado, mas a coordenação pode criar de novo pelo botão
  const outra = await a.rotina('publicacoes.andamento');
  assert.deepEqual([outra.criados, quantos(cancelado)], [[], 1]);
  const refeito = await a.post('/api/publicacoes/andamento', { id: cancelado.id }, { usuario: COORD });
  assert.equal(refeito.status, 200, JSON.stringify(refeito.corpo));
  assert.deepEqual(a.db.get('SELECT auto, criado_por FROM prazos WHERE id = ?', refeito.corpo.prazoId), { auto: 0, criado_por: 'Carlos Mendes' });
  // o clique dobrado no botão também cria um prazo só
  const novo = caso(a, { mov: dia(-90) });
  const dois = await Promise.all([a.post('/api/publicacoes/andamento', { id: novo.id }, { usuario: COORD }), a.post('/api/publicacoes/andamento', { id: novo.id }, { usuario: DIRETOR })]);
  assert.deepEqual([dois.map((x) => x.status).sort(), quantos(novo)], [[200, 409], 1]);
});

test('velocidade: com o dobro de publicações, pastas e casos, o painel faz o mesmo número de chamadas ao Bitrix24', async (t) => {
  const chamadasCom = async (n) => {
    const a = await cena(t);
    for (let i = 0; i < n; i++) {
      const c = caso(a, { mov: dia(-90 - i), advogado: [BEATRIZ, RENATA, ANDRE][i % 3] });
      pub(a, { processo: c.processo }); pub(a, { processo: c.processo, casoId: c.id, etapa: i % 2 ? 'Pendente' : 'Distribuída · prazo criado' });
      caso(a, { etapa: LIVRE, advogado: null, processo: '' }); caso(a, { etapa: 'Aguardando precificação', advogado: null, processo: '' });
      a.f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}`, COMPANY_ID: a.empresas['Crédito Justo Assessoria'], NUMERO: `CH-${i}` });
      prazo(a, { casoId: c.id, interna: dia(-1) }); consulta(a, { casoId: c.id });
    }
    await painel(a);                                                   // a primeira leitura enche os caches (etapas, listas, usuários)
    const antes = a.f.chamadas.length, d = await painel(a);
    assert.equal(d.cartoes.parados.total, n);
    return { total: a.f.chamadas.length - antes, metodos: a.f.chamadas.slice(antes).map((c) => c.metodo).sort().join(' ') };
  };
  const pouco = await chamadasCom(5), dobro = await chamadasCom(10);
  assert.deepEqual(dobro, pouco);
  assert.ok(pouco.total <= 20, `o painel fez ${pouco.total} chamadas: ${pouco.metodos}`);
});

test('modo de exemplo: a persona do coordenador vê a caixa com as sugestões e mexe só na cópia de exemplo', async (t) => {
  const a = await cena(t, { relogio: undefined, demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['publicacoes'] }) } });
  const exemplo = { usuario: DIRETOR, demo: true, persona: COORD };
  const r = await a.get('/api/publicacoes/painel', exemplo);
  assert.equal(r.status, 200, JSON.stringify(r.corpo).slice(0, 300));
  const d = r.corpo, primeira = d.caixa.itens[0];
  assert.equal(d.caixa.total, 6);
  assert.deepEqual(d.indicadores.publicacoes, { total: 23, distribuidas: 17, cientes: 0, pendentes: 6, deAntes: 0 }, 'como a página 14: 23 hoje, 17 distribuídas, faltam 6');
  assert.deepEqual([primeira.fonte, primeira.caso.cliente, primeira.sugestao.tipo, primeira.sugestao.dias, primeira.sugestao.advogado, primeira.sugestao.completa], ['DJE-RS', 'Maria A. Souza', 'Réplica', 15, 'Dra. Beatriz Lopes', true]);
  assert.deepEqual(d.caixa.itens.map((x) => x.sugestao.tipo), ['Réplica', 'Apelação', 'Provas', '', 'Contrarrazões', 'Manifestação']);
  assert.deepEqual([d.indicadores.pastas, d.indicadores.emAtraso, d.consultas.aguardando, d.cartoes.esperando.totalChamados, d.cartoes.esperando.totalIa, d.indicadores.automatico.ligado], [8, 3, 2, 3, 2, true]);
  assert.equal((await a.get('/api/publicacoes/painel', { usuario: DIRETOR, demo: true, persona: BEATRIZ })).status, 403, 'a persona da advogada não entra');
  const peca = await a.get(`/api/publicacoes/peca?id=${d.cartoes.validar.itens[0].id}`, exemplo);
  assert.deepEqual([peca.status, peca.bytes.length > 0, /attachment/.test(peca.cabecalhos['content-disposition'] || '')], [200, true, true]);
  const ciente = await a.post('/api/publicacoes/ciente', { id: d.caixa.itens[3].id }, exemplo);
  assert.equal(ciente.status, 200, JSON.stringify(ciente.corpo));
  assert.equal((await a.get('/api/publicacoes/painel', exemplo)).corpo.caixa.total, 5);
  assert.deepEqual([escritas(a), a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, (await painel(a)).caixa.total], [0, 0, 0], 'nada chegou ao Bitrix24 nem ao banco de verdade');
});

// ---------- revisão: tabela de acesso, GET sem efeito, a peça só da pasta do caso, Bitrix24 fora do ar, envio dobrado ----------

test('tabela de acesso: cada rota com os seis perfis, sem perfil, bloqueado e sem identidade', async (t) => {
  const a = await cena(t), c = caso(a);
  pub(a, { processo: c.processo });
  a.db.ins('colaboradores', { bitrix_id: '911', nome: 'Coordenadora bloqueada', perfil: 'coord_tecnico', ativo: 0, criado_em: AGORA, criado_por: 'Diretoria' });
  const QUEM_ENTRA = { [DIRETOR]: true, [COORD]: true, [COORD_ADM]: false, [FINANCEIRO]: false, [BEATRIZ]: false, [COMERCIAL]: false, [SEM_PERFIL]: false, 911: false };
  for (const [usuario, entra] of Object.entries(QUEM_ENTRA)) {
    const o = { usuario: Number(usuario) };
    for (const g of GETS) {
      const r = await a.get(g, o);
      if (entra) assert.ok(![401, 403].includes(r.status), `${usuario} GET ${g} → ${r.status}`); else assert.equal(r.status, 403, `${usuario} GET ${g}`);
    }
    for (const [p, corpo] of POSTS) {
      const r = await a.post(p, corpo, o);
      if (entra) assert.ok(![401, 403].includes(r.status), `${usuario} POST ${p} → ${r.status} ${JSON.stringify(r.corpo)}`); else assert.equal(r.status, 403, `${usuario} POST ${p}`);
    }
  }
  const antes = foto(a);
  for (const g of GETS) assert.equal((await a.get(g, { usuario: null })).status, 401, `sem identidade GET ${g}`);
  for (const [p, corpo] of POSTS) assert.equal((await a.post(p, corpo, { usuario: null })).status, 401, `sem identidade POST ${p}`);
  assert.equal(foto(a), antes, 'sem identidade nada é gravado');
});

test('GET não altera nada: painel nos três períodos, a peça, o chamado e o selo', async (t) => {
  const a = await cena(t), c = caso(a, { mov: dia(-90) });
  pub(a, { processo: c.processo });
  caso(a, { etapa: LIVRE, advogado: null, processo: '' });
  const pasta = a.f.pasta(a.f.pasta(require('../../bitrix/ids.json').drive.Clientes, 'Cliente com peça'), 'SOL-2026-7001');
  a.f.negocios.get(c.id).UF_CRM_DX_PASTA = String(pasta);
  const arquivo = a.f.arquivo(pasta, 'replica.pdf', '%PDF-1.4 peça');
  const p = prazo(a, { casoId: c.id, status: 'com_supervisor', revisao: 'enviada', revisaoNome: 'replica.pdf' });
  a.db.run('UPDATE prazos SET revisao_arquivo = ? WHERE id = ?', arquivo, p);
  const chamado = a.f.novo('Chamados', 'Aberto', { TITLE: 'Dúvida', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], NUMERO: 'CH-0101' });
  ligar(a, 'auto_distribuir', true);
  await painel(a);                                                       // a primeira leitura enche os caches
  const antes = foto(a);
  for (const periodo of ['', 'semana', 'mes']) await painel(a, { periodo });
  assert.equal((await a.get(`/api/publicacoes/peca?id=${p}`, { usuario: COORD })).status, 200);
  assert.equal((await a.get(`/api/publicacoes/chamado?id=${chamado}`, { usuario: DIRETOR })).status, 200);
  assert.equal((await a.get('/api/selos', { usuario: COORD })).status, 200);
  assert.equal(foto(a), antes, 'nenhum GET grava no banco nem no Bitrix24');
  assert.equal(etapaDe(a, 'Chamados', chamado), 'Aberto');
});

test('a peça para validar só sai da pasta do caso do prazo: arquivo de outro caso, sumido ou sem peça → 404', async (t) => {
  const a = await cena(t), CLIENTES = require('../../bitrix/ids.json').drive.Clientes;
  const meu = caso(a), outro = caso(a);
  const pastaMeu = a.f.pasta(a.f.pasta(CLIENTES, 'Cliente A'), 'SOL-2026-7002'), pastaOutro = a.f.pasta(a.f.pasta(CLIENTES, 'Cliente B'), 'SOL-2026-7003');
  a.f.negocios.get(meu.id).UF_CRM_DX_PASTA = String(pastaMeu);
  a.f.negocios.get(outro.id).UF_CRM_DX_PASTA = String(pastaOutro);
  const pecas = a.f.pasta(pastaMeu, 'Peças do escritório');
  const certo = a.f.arquivo(pecas, 'apelacao.docx', 'PK peça do caso'), alheio = a.f.arquivo(pastaOutro, 'sigilo.pdf', '%PDF-1.4 de outro cliente');
  const revisao = (arquivo, nome) => { const id = prazo(a, { casoId: meu.id, status: 'com_supervisor', revisao: 'enviada', revisaoNome: nome }); a.db.run('UPDATE prazos SET revisao_arquivo = ? WHERE id = ?', arquivo, id); return id; };
  const ok = await a.get(`/api/publicacoes/peca?id=${revisao(certo, 'apelacao.docx')}`, { usuario: COORD });
  assert.deepEqual([ok.status, ok.bytes.toString(), /attachment/.test(ok.cabecalhos['content-disposition'] || ''), /wordprocessingml/.test(ok.cabecalhos['content-type'] || '')], [200, 'PK peça do caso', true, true]);
  assert.equal((await a.get(`/api/publicacoes/peca?id=${revisao(alheio, 'sigilo.pdf')}`, { usuario: COORD })).status, 404, 'arquivo de outro caso');
  assert.equal((await a.get(`/api/publicacoes/peca?id=${revisao(987654, 'sumiu.pdf')}`, { usuario: COORD })).status, 404, 'arquivo que não existe');
  assert.equal((await a.get(`/api/publicacoes/peca?id=${prazo(a, { casoId: meu.id })}`, { usuario: COORD })).status, 404, 'prazo sem peça enviada');
  for (const q of ['-1', '0', '1.5', 'abc', '%5B1%5D', '']) assert.equal((await a.get(`/api/publicacoes/peca?id=${q}`, { usuario: COORD })).status, 400, `id ${q}`);
});

test('Bitrix24 fora do ar: o painel avisa sem gravar; a distribuição que parou diz que o prazo ficou criado, e o retorno o aproveita', async (t) => {
  const a = await cena(t), c = caso(a, { advogado: BEATRIZ }), p = pub(a, { processo: c.processo });
  a.f.falhar('crm.deal.list', 1);
  const antes = foto(a), r = await calado(() => a.get('/api/publicacoes/painel', { usuario: COORD }));
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /Bitrix24/);
  assert.equal(foto(a), antes);
  // a publicação não sai da caixa: o prazo já existe, e a mensagem diz isso e o que fazer
  a.f.falhar('crm.deal.update', 1);
  const parou = await calado(() => a.post('/api/publicacoes/distribuir', { id: p }, { usuario: COORD }));
  assert.equal(parou.status, 502, JSON.stringify(parou.corpo));
  assert.match(parou.corpo.erro, /O prazo foi criado \(Réplica para Dra\. Beatriz Lopes\).*Clique em "Distribuir" de novo/);
  assert.deepEqual([etapaDe(a, PUB, p), a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', p).n], ['Pendente', 1]);
  // "ciente · sem prazo" seria falso: recusado, sem gravar
  await recusa(a, '/api/publicacoes/ciente', { id: p }, 409, /já tem um prazo \(Réplica para Dra\. Beatriz Lopes\)/);
  // de novo, com outra escolha: o prazo que existe vale, e quem distribui fica sabendo
  const denovo = await a.post('/api/publicacoes/distribuir', { id: p, tipo: 'Apelação', advogadoId: String(RENATA), dataInterna: dia(4), dataFatal: dia(6), prioridade: 'P1' }, { usuario: COORD });
  assert.equal(denovo.status, 200, JSON.stringify(denovo.corpo));
  assert.deepEqual([denovo.corpo.reaproveitado, denovo.corpo.tipo, denovo.corpo.advogadoId, denovo.corpo.advogado], [true, 'Réplica', '905', 'Dra. Beatriz Lopes']);
  assert.match(denovo.corpo.avisos.join(' '), /tentativa anterior já tinha criado o prazo desta publicação \(Réplica para Dra\. Beatriz Lopes/);
  assert.deepEqual([etapaDe(a, PUB, p), a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', p).n, String(bruto(a, p)[dx('ADVOGADO')])], ['Distribuída · prazo criado', 1, '905']);
  assert.deepEqual(JSON.parse(auditoriaDe(a, 'publicacoes.distribuir')[0].detalhe).tipo, 'Réplica', 'a auditoria registra o prazo que valeu');
});

test('aceitar todas com o Bitrix24 caindo no meio: para, diz o que ficou de fora e por quê, e a segunda rodada termina sem duplicar', async (t) => {
  const a = await cena(t), c = caso(a, { advogado: BEATRIZ });
  const ps = [pub(a, { processo: c.processo }), pub(a, { processo: c.processo, texto: 'Intimem-se as partes para especificarem provas, em 5 dias.' }), pub(a, { processo: c.processo, texto: 'Julgo improcedentes os pedidos. Intimem-se.' })];
  a.f.falhar('crm.deal.update', 1);
  const r = await calado(() => a.post('/api/publicacoes/aceitar-todas', {}, { usuario: COORD }));
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.distribuidas, r.corpo.fora.map((x) => x.id)], [0, ps]);
  assert.match(r.corpo.fora[0].motivo, /O prazo foi criado/);
  assert.match(r.corpo.fora[1].motivo, /Não processada/);
  assert.deepEqual(ps.map((id) => etapaDe(a, PUB, id)), ['Pendente', 'Pendente', 'Pendente']);
  const segunda = await a.post('/api/publicacoes/aceitar-todas', {}, { usuario: COORD });
  assert.deepEqual([segunda.status, segunda.corpo.distribuidas, segunda.corpo.fora], [200, 3, []]);
  assert.deepEqual(ps.map((id) => a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', id).n), [1, 1, 1], 'um prazo por publicação, o primeiro aproveitado');
});

test('registrar: o mesmo envio duas vezes ao mesmo tempo cria uma publicação só', async (t) => {
  const a = await cena(t), c = caso(a), corpo = { fonte: 'DJEN', data: HOJE, processo: c.processo, texto: REPLICA };
  // Como no Bitrix24 de verdade, criar o negócio leva um instante: o segundo envio confere a caixa antes de o primeiro aparecer nela.
  const criar = a.f.bx.criarNegocio;
  a.f.bx.criarNegocio = async (...args) => { await new Promise((ok) => setTimeout(ok, 20)); return criar.apply(a.f.bx, args); };
  const [r1, r2] = await Promise.all([a.post('/api/publicacoes/registrar', corpo, { usuario: COORD }), a.post('/api/publicacoes/registrar', corpo, { usuario: DIRETOR })]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal([...a.f.negocios.values()].filter((d) => String(d[dx('TEXTO')] || '') === REPLICA).length, 1);
  assert.equal(auditoriaDe(a, 'publicacoes.registrar').length, 1);
});

test('sugestão por regra: "citação" só como palavra inteira — "explicitar" e "solicitação" não viram contestação nem citação', () => {
  const defesa = { caso: { ...CASO, defesa: true } };
  assert.equal(regra('Intime-se a parte ré para explicitar os cálculos apresentados, em 5 dias.', defesa).tipo, 'Manifestação');
  assert.equal(regra('Intime-se a ré da solicitação de vista dos autos, em 5 dias.', defesa).tipo, 'Manifestação');
  assert.equal(regra('Cite-se a ré para contestar no prazo legal.', defesa).tipo, 'Contestação');
  assert.equal(regra('Citem-se os réus.', defesa).tipo, 'Contestação');
  const semOrdem = regra('Ato ordinatório: os autos aguardam a solicitação de pauta.');
  assert.deepEqual([semOrdem.semPrazo, semOrdem.titulo], [true, 'Ato sem prazo para o escritório']);
  assert.equal(regra('Cite-se a parte ré.').titulo, 'Citação da parte contrária');
});

test('distribuir: a publicação apagada no Bitrix24 no meio da distribuição — 404 que diz que o prazo ficou criado, sem mandar clicar de novo', async (t) => {
  const a = await cena(t), c = caso(a, { advogado: BEATRIZ }), p = pub(a, { processo: c.processo });
  // Apaga a publicação logo depois de o prazo ser criado, antes de ela sair da caixa.
  const campos = a.f.bx.campos;
  a.f.bx.campos = async (o) => { if (o && o.PRZCRIADO) a.f.negocios.delete(p); return campos.call(a.f.bx, o); };
  const r = await calado(() => a.post('/api/publicacoes/distribuir', { id: p }, { usuario: COORD }));
  assert.equal(r.status, 404, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /^O prazo foi criado \(Réplica para Dra\. Beatriz Lopes\), mas a publicação não foi encontrada no Bitrix24/);
  assert.doesNotMatch(r.corpo.erro, /Clique em "Distribuir" de novo/);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', p).n, 1);
});

test('mensagem à parceira: só o orçamento (precificar) e a resposta do chamado; as outras ações da tela não escrevem no Portal', async (t) => {
  const a = await cena(t), MARCAS = ['[Para a parceira]', '[Portal do Parceiro]'];
  const c = caso(a), pedido = caso(a, { etapa: 'Aguardando precificação', tese: 'Defesa da empresa', processo: '', advogado: null });
  const livre = caso(a, { etapa: LIVRE, advogado: null, processo: '' }), parado = caso(a, { mov: dia(-90) });
  const replica = pub(a, { processo: c.processo }), juntada = pub(a, { processo: c.processo, texto: JUNTADA });
  const atrasado = prazo(a, { casoId: c.id, interna: dia(-2), fatal: dia(1) }), q = consulta(a, { prazoId: atrasado, casoId: c.id });
  const chamado = a.f.novo('Chamados', 'Aberto', { TITLE: 'Dúvida sobre a fatura', COMPANY_ID: a.empresas['Revisa Mais Consultoria'], NUMERO: 'CH-0310' });
  const ok = async (caminho, corpo) => { const r = await a.post(caminho, corpo, { usuario: COORD }); assert.equal(r.status, 200, `${caminho}: ${JSON.stringify(r.corpo)}`); return r.corpo; };
  await ok('/api/publicacoes/registrar', { fonte: 'DJEN', data: HOJE, processo: c.processo, texto: 'Intime-se a parte autora para se manifestar sobre o laudo, no prazo de 15 dias.' });
  await ok('/api/publicacoes/distribuir', { id: replica });
  await ok('/api/publicacoes/ciente', { id: juntada });
  await ok('/api/publicacoes/aceitar-todas', {});
  await ok('/api/publicacoes/andamento', { id: parado.id, data: dia(7) });
  await ok('/api/publicacoes/distribuir-pasta', { id: livre.id, advogadoId: String(RENATA) });
  await ok('/api/publicacoes/prazo-transferir', { id: atrasado, advogadoId: String(RENATA) });
  await ok('/api/publicacoes/prazo-urgente', { id: atrasado });
  await ok('/api/publicacoes/consulta-responder', { id: q, texto: 'Recorra dos dois pontos.' });
  await ok('/api/publicacoes/consulta-validar', { id: q });
  const aviso = await ok('/api/publicacoes/aviso', { texto: 'Priorizar as réplicas.', alvo: 'equipe' });
  await ok('/api/publicacoes/aviso-encerrar', { id: aviso.id });
  const doPortal = () => [...a.f.comentarios.values()].filter((x) => MARCAS.some((m) => String(x.COMMENT).startsWith(m)));
  assert.deepEqual(doPortal(), [], 'nenhuma dessas ações escreve no Portal');
  await ok('/api/publicacoes/precificar', { id: pedido.id, valor: '1.500,00' });
  await ok('/api/publicacoes/chamado-responder', { id: chamado, texto: 'A segunda via segue hoje.' });
  assert.deepEqual(doPortal().map((x) => [Number(x.ENTITY_ID), x.COMMENT]), [
    [pedido.id, '[Para a parceira] O orçamento deste caso está disponível: R$ 1.500,00. Aprove ou recuse o orçamento no Portal para o caso seguir.'],
    [chamado, '[Para a parceira] A segunda via segue hoje.'],
  ]);
});

test('virada do dia em Brasília: às 23h30 de terça (02h30 UTC de quarta) ainda é terça; à meia-noite de Brasília o prazo de terça passa a atrasado', async (t) => {
  const relogio = { agora: '2026-12-16T02:30:00.000Z' };                                      // terça, 23:30 em Brasília
  const a = await cena(t, { relogio: () => new Date(relogio.agora) });
  const c = caso(a);
  pub(a, { processo: c.processo, data: HOJE });
  const pr = prazo(a, { casoId: c.id, interna: HOJE, fatal: dia(2) });
  let d = await painel(a);
  assert.deepEqual([d.hoje, d.indicadores.publicacoes.total, d.indicadores.publicacoes.deAntes, d.indicadores.prazosDoPeriodo, d.indicadores.emAtraso, d.caixa.itens[0].sugestao.inicio],
    [HOJE, 1, 0, 1, 0, HOJE]);
  await recusa(a, '/api/publicacoes/registrar', { fonte: 'DJEN', data: dia(1), processo: c.processo, texto: REPLICA }, 400, /não pode ser futura/);
  relogio.agora = '2026-12-16T03:00:00.000Z';                                                 // quarta, 00:00 em Brasília
  d = await painel(a);
  assert.deepEqual([d.hoje, d.indicadores.publicacoes.total, d.indicadores.publicacoes.deAntes, d.indicadores.prazosDoPeriodo, d.indicadores.emAtraso, d.atrasados.map((x) => x.id), d.caixa.itens[0].sugestao.inicio],
    [dia(1), 0, 1, 0, 1, [pr], dia(1)]);
});

test('clique dobrado em "Aceitar todas" e "Distribuir" junto com "Marcar ciente": cada publicação termina com um prazo ou nenhum, nunca dois', async (t) => {
  const a = await cena(t), c = caso(a), conta = (p) => a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE publicacao_id = ?', p).n;
  const pubs = [pub(a, { processo: c.processo }), pub(a, { processo: c.processo, texto: 'Intime-se a parte autora para se manifestar sobre o laudo, no prazo de 15 dias.' })];
  const [r1, r2] = await Promise.all([a.post('/api/publicacoes/aceitar-todas', {}, { usuario: COORD }), a.post('/api/publicacoes/aceitar-todas', {}, { usuario: DIRETOR })]);
  assert.deepEqual([r1.status, r2.status, r1.corpo.distribuidas + r2.corpo.distribuidas], [200, 200, 2], JSON.stringify([r1.corpo, r2.corpo]));
  for (const p of pubs) assert.deepEqual([etapaDe(a, PUB, p), conta(p)], ['Distribuída · prazo criado', 1]);
  const outra = pub(a, { processo: c.processo, texto: 'Intime-se a parte ré para apresentar contrarrazões, no prazo de 15 dias.' });
  const [d, ci] = await Promise.all([a.post('/api/publicacoes/distribuir', { id: outra }, { usuario: COORD }), a.post('/api/publicacoes/ciente', { id: outra }, { usuario: DIRETOR })]);
  assert.deepEqual([d.status, ci.status].sort(), [200, 409]);
  assert.ok([['Distribuída · prazo criado', 1], ['Ciente · sem prazo', 0]].some((x) => x[0] === etapaDe(a, PUB, outra) && x[1] === conta(outra)), `${etapaDe(a, PUB, outra)} com ${conta(outra)} prazo(s)`);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos').n, 2 + conta(outra));
});

test('identificador estranho em cada rota: negativo, zero, fração, texto, lista, objeto, booleano, grande demais e "__proto__" — 400 sem gravar', async (t) => {
  const a = await cena(t), c = caso(a);
  pub(a, { processo: c.processo });
  const ESTRANHOS = [-1, 0, 1.5, '1.5', '-3', 'abc', '1e3', '0x10', ' ', [1], { id: 1 }, null, true, '__proto__', 'constructor', '9'.repeat(16)];
  const comId = POSTS.filter(([, corpo]) => 'id' in corpo);
  assert.equal(comId.length, 15, 'as rotas que recebem o id de um registro');
  for (const [caminho, corpo] of comId) {
    for (const id of ESTRANHOS) await recusa(a, caminho, { ...corpo, id }, 400, /inválido/);
    const { id, ...resto } = corpo;
    const restoJson = JSON.stringify(resto).slice(1, -1);
    // "__proto__" e "constructor" chegam como chaves do JSON: o id não pode vir do protótipo
    await recusa(a, caminho, JSON.parse(`{"__proto__":{"id":${id}},"constructor":{"prototype":{"id":${id}}}${restoJson ? `,${restoJson}` : ''}}`), 400);
  }
  assert.equal(({}).id, undefined, 'nenhum pedido mexeu no protótipo dos objetos');
  for (const g of ['/api/publicacoes/peca', '/api/publicacoes/chamado']) {
    for (const q of ['-1', '0', '1.5', 'abc', '%5B1%5D', '__proto__', '', '9'.repeat(16)]) assert.equal((await a.get(`${g}?id=${q}`, { usuario: COORD })).status, 400, `${g}?id=${q}`);
  }
});

test('tela: HTML só por DX.H, link só por DX.rota e pedido só para /api/publicacoes/', () => {
  const fonte = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/telas/publicacoes.js'), 'utf8');
  assert.doesNotMatch(fonte, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|javascript:/);
  const links = [...fonte.matchAll(/href:\s*([^,})]+)/g)].map((m) => m[1].trim());
  assert.ok(links.length >= 6, links.join(' | '));
  for (const l of links) assert.match(l, /^(DX\.rota\(|rotaDoCaso\()/, l);
  assert.match(fonte, /const rotaDoCaso = \(funil, id\) => DX\.rota\(/);
  const pedidos = [...fonte.matchAll(/DX\.(?:api|url)\(\s*(['`])([^'`]*)\1/g)].map((m) => m[2]);
  assert.ok(pedidos.length >= 19, pedidos.join(' | '));
  for (const p of pedidos) assert.match(p, /^\/api\/publicacoes\/[a-z-]+$/, p);
});
