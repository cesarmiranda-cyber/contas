'use strict';
// Módulo "anuencias" (crm/modulos/anuencias.js): #anuencias, a página 15 do layout. Quem entra em cada rota, a validação da
// entrada, o painel montado dos dados (indicadores, listas e a agenda de providências com as chaves estáveis), o caminho feliz
// de cada ação conferido no Bitrix24 de mentira e no banco, cada recusa sem gravar nada e o número de chamadas ao Bitrix24.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const R = require('../../lib/regras');
const B = require('../dominio/base');
const D = require('../dominio');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const HORA = 3600000;
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const CJ = 'Crédito Justo Assessoria', RM = 'Revisa Mais Consultoria';
const TITULO_AVISO = 'Aviso à parceira: cliente sem anuência', TITULO_DOCS = 'Cobrança à parceira: documentos pendentes';
const ha = (horas) => new Date(Date.parse(AGORA) - horas * HORA).toISOString();
const dia = (n) => R.somaDias(HOJE, n);

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['anuencias'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

// ---------- dados no Bitrix24 de mentira ----------
function pedido(a, o = {}) {
  const { etapa = 'Aguardando anuência do cliente', empresa = CJ, cliente = 'João P. Lima', telefone = '51999990000', tese = 'Revisão de empréstimos',
    numero = 'SOL-2026-0986', msg1Ha, lembretes, entrouHa = 80, advogado } = o;
  const contato = cliente ? a.f.contato({ nome: cliente, telefone: telefone || undefined }) : undefined;
  return a.f.novo('Indicações', etapa, {
    TITLE: `${cliente || 'Sem cliente'} — ${tese}`, COMPANY_ID: empresa ? a.empresas[empresa] : undefined, CONTACT_ID: contato, DATE_CREATE: ha(entrouHa), MOVED_TIME: ha(entrouHa),
    NUMERO: numero, TESE: tese, ENVEM: ha(entrouHa), ANURESP: 'Sem resposta',
    ...(msg1Ha === undefined ? {} : { MSG1EM: ha(msg1Ha) }), ...(lembretes === undefined ? {} : { LEMBRETES: lembretes }), ...(advogado ? { ADVOGADO: String(advogado) } : {}),
  });
}
function trabalhista(a, o = {}) {
  const { etapa = 'Contrato enviado', cliente = 'Diego F. Lima', advogado, reclamada = 'Reclamada Alfa Ltda.' } = o;
  return a.f.novo('Trabalhista', etapa, {
    TITLE: `${cliente} — trabalhista`, CONTACT_ID: a.f.contato({ nome: cliente, telefone: '51988887777' }), DATE_CREATE: ha(200), RECLAMADA: reclamada,
    ...(advogado ? { ADVOGADO: String(advogado) } : {}),
  });
}
function fatura(a, o = {}) {
  const { etapa = 'Vencida', tipo = 'Pacote mensal', empresa = CJ, vence = dia(-13), valor = 1000, caso, parcela, recebido, titulo = 'Pacote mensal · novembro' } = o;
  return a.f.novo('Faturas', etapa, {
    TITLE: titulo, COMPANY_ID: empresa ? a.empresas[empresa] : undefined, OPPORTUNITY: valor, CURRENCY_ID: 'BRL', FATTIPO: tipo, VENCE: vence,
    ...(caso ? { CASO: caso } : {}), ...(parcela ? { PARCELA: parcela } : {}), ...(recebido ? { RECEBEM: recebido, PAGOEM: recebido, VLPAGO: valor } : {}),
  });
}
const chamado = (a, o = {}) => a.f.novo('Chamados', o.etapa || 'Aberto', {
  TITLE: o.assunto || 'Boleto com valor diferente', COMPANY_ID: a.empresas[o.empresa || CJ], DATE_CREATE: ha(o.horas ?? 5), NUMERO: o.numero || 'CH-0234', DESTINO: 'Financeiro', ...(o.caso ? { CASO: o.caso } : {}),
});
const diligencia = (a, caso, o = {}) => a.f.novo('Diligências da parceira', o.etapa || 'Em andamento', {
  TITLE: o.titulo || 'Extratos da conta', COMPANY_ID: a.empresas[o.empresa || CJ], DATE_CREATE: ha(100), CASO: caso, PEDIDO: 'Precisamos dos extratos dos últimos 12 meses.', ITENS: ['Extratos'], VENCE: o.vence || dia(1),
});
function followup(a, o = {}) {
  const { quando = `${dia(-3)}T12:00:00.000Z`, responsavel = COMERCIAL, casoId = null, cliente = 'Flávia L. Azevedo', oque = 'Cobrar assinatura', status = 'aberto' } = o;
  return a.db.ins('followups', { caso_id: casoId, cliente, quando, oque, responsavel_id: String(responsavel), responsavel_nome: responsavel === COMERCIAL ? 'Lúcia Andrade' : 'Dra. Renata Moura', canal: 'WhatsApp', status, criado_em: ha(300) });
}

// ---------- o que uma recusa não pode mexer ----------
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const conta = (a, tabela) => a.db.get(`SELECT COUNT(*) AS n FROM ${tabela}`).n;
const foto = (a) => JSON.stringify({ bitrix: escritas(a), eventos: conta(a, 'eventos'), auditoria: conta(a, 'auditoria'), avisos: conta(a, 'avisos'), providencias: conta(a, 'providencias') });
const bruto = (a, id) => a.f.negocios.get(id);
const comentariosDe = (a, id) => [...a.f.comentarios.values()].filter((c) => Number(c.ENTITY_ID) === Number(id)).map((c) => c.COMMENT);
const eventosDe = (a, id) => a.db.all('SELECT tipo, titulo, texto, quem_id FROM eventos WHERE caso_id = ? ORDER BY id', id);
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao);
const painel = async (a, o = {}) => {
  const r = await a.get(`/api/anuencias/painel${o.periodo ? `?periodo=${o.periodo}` : ''}`, { usuario: o.usuario || COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
};
const item = (p, chave) => p.agenda.itens.find((i) => i.chave === chave);

const POSTS = [
  ['/api/anuencias/providencia', { chave: 'anuencia:1:2026-12-14', feito: true }], ['/api/anuencias/anuencia', { id: 1, resposta: 'nao', como: '' }],
  ['/api/anuencias/mensagem-enviada', { id: 1, envios: 0 }], ['/api/anuencias/avisar-parceira', { id: 1, assunto: 'anuencia', texto: 'Por favor, falem com o cliente.' }],
  ['/api/anuencias/cobrar-comercial', { id: 1, texto: 'Por favor, retome hoje.' }], ['/api/anuencias/avisar-advogado', { id: 1, texto: 'A parcela não foi paga.' }],
  ['/api/anuencias/responder-chamado', { id: 1, texto: 'Bom dia!' }], ['/api/anuencias/resolver-chamado', { id: 1 }],
];
const GETS = ['/api/anuencias/painel', '/api/anuencias/mensagem?id=1', '/api/anuencias/chamado?id=1'];

// ---------- quem entra ----------

test('as rotas declaram quem entra: a tela para diretoria e coordenação administrativa; a anuência também para a coordenação técnica', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/anuencias/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regras).sort(), [
    'GET /api/anuencias/chamado', 'GET /api/anuencias/mensagem', 'GET /api/anuencias/painel',
    'POST /api/anuencias/anuencia', 'POST /api/anuencias/avisar-advogado', 'POST /api/anuencias/avisar-parceira', 'POST /api/anuencias/cancelar', 'POST /api/anuencias/cobrar-comercial',
    'POST /api/anuencias/mensagem-enviada', 'POST /api/anuencias/providencia', 'POST /api/anuencias/resolver-chamado', 'POST /api/anuencias/responder-chamado',
  ]);
  for (const [chave, regra] of Object.entries(regras)) {
    const esperado = /cancelar$/.test(chave) ? ['coord_tecnico', 'diretor'] : /anuencia$|mensagem/.test(chave) ? ['coord_adm', 'coord_tecnico', 'diretor'] : ['coord_adm', 'diretor'];
    assert.deepEqual([...regra.perfis].sort(), esperado, chave);
  }
});

test('quem não tem perfil, financeiro, advogado e comercial não entram em rota nenhuma e nada é gravado', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 });
  const antes = foto(a);
  for (const usuario of [SEM_PERFIL, FINANCEIRO, BEATRIZ, COMERCIAL]) {
    for (const caminho of GETS) assert.equal((await a.get(caminho.replace('id=1', `id=${id}`), { usuario })).status, 403, `${usuario} ${caminho}`);
    for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id }, { usuario })).status, 403, `${usuario} ${caminho}`);
  }
  assert.equal(foto(a), antes);
});

test('a coordenação técnica não abre a tela, mas registra a resposta do cliente (tabela de transições)', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30 });
  assert.equal((await a.get('/api/anuencias/painel', { usuario: COORD_TEC })).status, 403);
  assert.equal((await a.post('/api/anuencias/providencia', { chave: `anuencia:${id}:${HOJE}`, feito: true }, { usuario: COORD_TEC })).status, 403);
  const r = await a.post('/api/anuencias/anuencia', { id, resposta: 'sim', como: 'Respondeu "1" no WhatsApp do escritório às 9h12.' }, { usuario: COORD_TEC });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Aguardando distribuição');
});

test('POST sem o cabeçalho X-DX é recusado em todas as ações, sem gravar nada', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 });
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id }, { usuario: DIRETOR, semXDX: true })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

test('validação da entrada: período, chave, feito, nota, resposta, textos, identificadores e envios', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 });
  const antes = foto(a);
  const recusa = async (caminho, corpo) => { const r = await a.post(caminho, corpo, { usuario: COORD_ADM }); assert.equal(r.status, 400, `${caminho} ${JSON.stringify(corpo)} → ${r.status} ${JSON.stringify(r.corpo)}`); };
  assert.equal((await a.get('/api/anuencias/painel?periodo=ano', { usuario: COORD_ADM })).status, 400);
  assert.equal((await a.get('/api/anuencias/mensagem?id=abc', { usuario: COORD_ADM })).status, 400);
  assert.equal((await a.get('/api/anuencias/chamado?id=-1', { usuario: COORD_ADM })).status, 400);
  for (const chave of ['', 'anuencia', `outra:${id}:${HOJE}`, `anuencia:0:${HOJE}`, `anuencia:${id}:14/12/2026`, `anuencia:${id}:${HOJE};x`, 7]) await recusa('/api/anuencias/providencia', { chave, feito: true });
  for (const feito of ['sim', 1, null, undefined]) await recusa('/api/anuencias/providencia', { chave: `anuencia:${id}:${HOJE}`, feito });
  await recusa('/api/anuencias/providencia', { chave: `anuencia:${id}:${HOJE}`, feito: true, nota: 'x'.repeat(501) });
  await recusa('/api/anuencias/anuencia', { id, resposta: 'talvez', como: 'Respondeu pelo WhatsApp.' });
  await recusa('/api/anuencias/anuencia', { id, resposta: 'sim', como: 'curto' });
  await recusa('/api/anuencias/anuencia', { id, resposta: 'sim', como: '​'.repeat(12) });
  await recusa('/api/anuencias/anuencia', { id: 'um', resposta: 'nao' });
  await recusa('/api/anuencias/mensagem-enviada', { id, envios: -1 });
  await recusa('/api/anuencias/mensagem-enviada', { id, envios: 'dois' });
  await recusa('/api/anuencias/avisar-parceira', { id, assunto: 'outro', texto: 'Por favor, falem com o cliente.' });
  await recusa('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: 'curto' });
  await recusa('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: 'x'.repeat(1001) });
  await recusa('/api/anuencias/cobrar-comercial', { id: 1, texto: 'oi' });
  await recusa('/api/anuencias/cobrar-comercial', { id: 1, texto: { a: 1 } });
  await recusa('/api/anuencias/avisar-advogado', { id: 1.5, texto: 'A parcela não foi paga.' });
  await recusa('/api/anuencias/responder-chamado', { id: 1, texto: 'x' });
  await recusa('/api/anuencias/resolver-chamado', { id: '' });
  assert.equal(foto(a), antes);
});

// Cada rota, com cada um dos seis perfis do escritório e com quem não tem perfil. Nenhum dos perfis que entram tem "só os
// próprios" nestes módulos: advogado e comercial (os perfis de "proprios") ficam de fora já na regra da rota, e por id direto
// também não alcançam nada. Sem a identidade do Gateway, 401.
test('tabela de acesso: cada rota com os seis perfis e sem perfil; quem é barrado não grava nada', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 }), ch = chamado(a, { horas: 3 });
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: '3/10', vence: dia(-2) });
  const fup = followup(a, { casoId: caso });
  const TELA = ['diretor', 'coord_adm'], ANUENCIA = ['diretor', 'coord_adm', 'coord_tecnico'];
  const rotas = [
    ['GET', '/api/anuencias/painel', null, TELA], ['GET', '/api/anuencias/painel?periodo=mes', null, TELA],
    ['GET', `/api/anuencias/mensagem?id=${id}`, null, ANUENCIA], ['GET', `/api/anuencias/chamado?id=${ch}`, null, TELA],
    ['POST', '/api/anuencias/providencia', { chave: `anuencia:${id}:${HOJE}`, feito: true }, TELA],
    ['POST', '/api/anuencias/mensagem-enviada', { id, envios: 1 }, ANUENCIA],
    ['POST', '/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: 'Por favor, falem com o cliente ainda hoje.' }, TELA],
    ['POST', '/api/anuencias/cobrar-comercial', { id: fup, texto: 'Por favor, retome o contato hoje.' }, TELA],
    ['POST', '/api/anuencias/avisar-advogado', { id: parcela, texto: 'A reclamada não pagou a parcela 3/10.' }, TELA],
    ['POST', '/api/anuencias/responder-chamado', { id: ch, texto: 'Conferimos e respondemos por aqui.' }, TELA],
    ['POST', '/api/anuencias/resolver-chamado', { id: ch }, TELA],
    ['POST', '/api/anuencias/anuencia', { id, resposta: 'nao', como: '' }, ANUENCIA],
    ['POST', '/api/anuencias/cancelar', { id, motivo: 'O cliente não quer a ação.' }, ['diretor', 'coord_tecnico']],
  ];
  const perfis = { [DIRETOR]: 'diretor', [COORD_TEC]: 'coord_tecnico', [COORD_ADM]: 'coord_adm', [FINANCEIRO]: 'financeiro', [BEATRIZ]: 'advogado', [COMERCIAL]: 'comercial', [SEM_PERFIL]: '' };
  // os barrados primeiro: o que eles tentam não pode ter gravado nada quando a vez de quem entra chegar
  const ordem = Object.entries(perfis).sort(([, x], [, y]) => (TELA.includes(x) ? 1 : 0) - (TELA.includes(y) ? 1 : 0));
  for (const [metodo, caminho, corpo, entram] of rotas) {
    for (const [usuario, perfil] of ordem) {
      const antes = foto(a);
      const r = metodo === 'GET' ? await a.get(caminho, { usuario: Number(usuario) }) : await a.post(caminho, corpo, { usuario: Number(usuario) });
      if (entram.includes(perfil)) assert.ok(r.status !== 403 && r.status < 500, `${perfil} ${metodo} ${caminho} → ${r.status} ${JSON.stringify(r.corpo)}`);
      else {
        assert.equal(r.status, 403, `${perfil || 'sem perfil'} ${metodo} ${caminho}`);
        assert.equal(foto(a), antes, `${perfil || 'sem perfil'} ${metodo} ${caminho}: nada gravado`);
      }
    }
    const antes = foto(a);
    const r = metodo === 'GET' ? await a.get(caminho, { usuario: null }) : await a.post(caminho, corpo, { usuario: null });
    assert.equal(r.status, 401, `sem identidade ${metodo} ${caminho}`);
    assert.equal(foto(a), antes);
  }
  // a diretoria "vendo como" advogado também fica de fora
  assert.equal((await a.get('/api/anuencias/painel', { usuario: DIRETOR, como: 'advogado' })).status, 403);
});

test('validação: id negativo, zero, fracionário, gigante, em texto, em lista, em objeto e por __proto__; listas fora dos valores; texto gigante — 400 sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 });
  const antes = foto(a);
  const ruins = [-1, 0, 1.5, '1.5', ' ', '1e3', '0x10', 'NaN', 1e16, '9'.repeat(16), [id], { id }, null, true, '__proto__', `${id} OR 1=1`];
  const comId = [
    ['/api/anuencias/anuencia', { resposta: 'nao' }], ['/api/anuencias/mensagem-enviada', { envios: 1 }],
    ['/api/anuencias/avisar-parceira', { assunto: 'anuencia', texto: 'Por favor, falem com o cliente.' }],
    ['/api/anuencias/cobrar-comercial', { texto: 'Por favor, retome o contato hoje.' }], ['/api/anuencias/avisar-advogado', { texto: 'A parcela não foi paga.' }],
    ['/api/anuencias/responder-chamado', { texto: 'Bom dia!' }], ['/api/anuencias/resolver-chamado', {}],
  ];
  for (const v of ruins) {
    for (const [caminho, corpo] of comId) {
      const r = await a.post(caminho, { ...corpo, id: v }, { usuario: COORD_ADM });
      assert.equal(r.status, 400, `${caminho} id=${JSON.stringify(v)} → ${r.status} ${JSON.stringify(r.corpo)}`);
    }
    for (const caminho of ['/api/anuencias/mensagem', '/api/anuencias/chamado']) {
      const r = await a.get(`${caminho}?id=${encodeURIComponent(typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v))}`, { usuario: COORD_ADM });
      assert.equal(r.status, 400, `${caminho} id=${JSON.stringify(v)} → ${r.status}`);
    }
  }
  const recusa = async (caminho, corpo) => { const r = await a.post(caminho, corpo, { usuario: COORD_ADM }); assert.equal(r.status, 400, `${caminho} ${String(corpo).slice(0, 80)} → ${r.status} ${JSON.stringify(r.corpo)}`); };
  // "__proto__" no corpo não passa nada adiante (o núcleo tira a chave): o campo que ele carregaria continua faltando
  await recusa('/api/anuencias/providencia', `{"__proto__":{"feito":true},"chave":"anuencia:${id}:${HOJE}"}`);
  await recusa('/api/anuencias/anuencia', `{"__proto__":{"id":${id}},"resposta":"nao"}`);
  await recusa('/api/anuencias/mensagem-enviada', `{"id":${id},"envios":{"__proto__":{"valueOf":1}}}`);
  // listas fechadas e tipos
  for (const resposta of ['SIM', 'Sim', 'yes', '', null, ['sim'], { sim: true }]) await recusa('/api/anuencias/anuencia', { id, resposta, como: 'Respondeu "1" no WhatsApp do escritório.' });
  for (const assunto of ['ANUENCIA', 'documento', '', ['anuencia'], '__proto__', 'constructor']) await recusa('/api/anuencias/avisar-parceira', { id, assunto, texto: 'Por favor, falem com o cliente.' });
  for (const periodo of ['semana', 'MES', '__proto__', 'constructor', 'toString']) assert.equal((await a.get(`/api/anuencias/painel?periodo=${periodo}`, { usuario: COORD_ADM })).status, 400, periodo);
  for (const chave of [`anuencia:${id}:2026-02-30`, `anuencia:${id}:2026-13-01`, `anuencia:${id}:2026-00-10`, `__proto__:${id}:${HOJE}`, `constructor:${id}:${HOJE}`, `anuencia:${'9'.repeat(16)}:${HOJE}`, ['anuencia', id, HOJE]]) {
    await recusa('/api/anuencias/providencia', { chave, feito: true });
  }
  // textos gigantes, em lista ou em objeto
  await recusa('/api/anuencias/anuencia', { id, resposta: 'sim', como: 'R'.repeat(1001) });
  await recusa('/api/anuencias/anuencia', { id, resposta: 'sim', como: ['Respondeu pelo WhatsApp.'] });
  await recusa('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: { texto: 'Por favor, falem com o cliente.' } });
  await recusa('/api/anuencias/cobrar-comercial', { id: 1, texto: 'x'.repeat(351) });
  await recusa('/api/anuencias/responder-chamado', { id: 1, texto: 'x'.repeat(4001) });
  await recusa('/api/anuencias/providencia', { chave: `anuencia:${id}:${HOJE}`, feito: true, nota: ['Liguei.'] });
  assert.equal(foto(a), antes);
});

test('os três GET só leem: painel (hoje e mês), mensagem 1 e chamado não gravam nada no banco nem no Bitrix24', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 }), ch = chamado(a, { horas: 3 });
  a.f.comentario(ch, `${B.MARCA_PARCEIRA} Crédito Justo\nO boleto veio com valor diferente.`, { quando: ha(3) });
  const antes = foto(a);
  for (const caminho of ['/api/anuencias/painel', '/api/anuencias/painel?periodo=mes', `/api/anuencias/mensagem?id=${id}`, `/api/anuencias/chamado?id=${ch}`]) {
    const r = await a.get(caminho, { usuario: COORD_ADM });
    assert.equal(r.status, 200, `${caminho}: ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes);
  assert.equal(bruto(a, ch).STAGE_ID, a.f.etapa('Chamados', 'Aberto'));
});

// Bitrix24 fora do ar no meio do caminho: a tela recebe a mensagem clara do núcleo, e a ação que falha não deixa metade gravada.
test('Bitrix24 fora do ar: o painel responde com a mensagem clara; "Marquei como enviada", o aviso à parceira e a resposta do cliente não gravam pela metade', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 80 });
  // o pedido que falhou também fica em f.chamadas: aqui vale o que ficou gravado (banco, campos e comentários do negócio)
  const foto = (x) => JSON.stringify({ eventos: conta(x, 'eventos'), auditoria: conta(x, 'auditoria'), avisos: conta(x, 'avisos'), providencias: conta(x, 'providencias'), negocio: bruto(x, id), comentarios: comentariosDe(x, id) });
  await painel(a);
  a.f.falhar('crm.deal.list');
  let r = await calado(() => a.get('/api/anuencias/painel', { usuario: COORD_ADM }));
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /Bitrix24/);
  assert.doesNotMatch(JSON.stringify(r.corpo), /crm\.deal|FALSO|stack/i);
  const antes = foto(a);
  a.f.falhar('crm.deal.update');
  r = await calado(() => a.post('/api/anuencias/mensagem-enviada', { id, envios: 1 }, { usuario: COORD_ADM }));
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.equal(foto(a), antes, 'sem o Bitrix24, nada de auditoria nem histórico de um envio que não ficou gravado');
  assert.ok(!Number(bruto(a, id).UF_CRM_DX_LEMBRETES));
  a.f.falhar('crm.timeline.comment.add');
  r = await calado(() => a.post('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: 'Por favor, falem com o cliente ainda hoje.' }, { usuario: COORD_ADM }));
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.equal(foto(a), antes, 'a mensagem que não chegou à parceira não aparece como enviada');
  assert.deepEqual(comentariosDe(a, id), []);
  a.f.falhar('crm.deal.update');
  r = await calado(() => a.post('/api/anuencias/anuencia', { id, resposta: 'sim', como: 'Respondeu "1" no WhatsApp do escritório.' }, { usuario: COORD_ADM }));
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.equal(bruto(a, id).STAGE_ID, a.f.etapa('Indicações', 'Aguardando anuência do cliente'));
  assert.equal(foto(a), antes);
  // de volta, o envio entra uma vez só
  r = await a.post('/api/anuencias/mensagem-enviada', { id, envios: 1 }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(Number(bruto(a, id).UF_CRM_DX_LEMBRETES), 1);
});

// ---------- o painel ----------

test('painel sem dados: indicadores zerados, listas e agenda vazias, nada gravado', async (t) => {
  const a = await cena(t);
  const antes = foto(a);
  const p = await painel(a);
  assert.deepEqual(p.indicadores, { semAnuencia: 0, contratosSemAssinatura: 0, pastasIncompletas: 0, parcelasAtrasadas: 0, parceirasEmDebito: 0 });
  assert.deepEqual(p.agenda, { itens: [], contagem: { hoje: 0, amanha: 0, depois: 0, feitas: 0 } });
  for (const lista of ['anuencias', 'followups', 'cobrancas', 'documentos', 'chamados']) assert.deepEqual(p[lista], [], lista);
  assert.equal(p.hoje, HOJE);
  assert.equal(p.periodo, 'hoje');
  assert.equal(p.ate, dia(2));
  assert.equal(p.financeiroLeitura, true);
  assert.equal((await painel(a, { usuario: DIRETOR })).financeiroLeitura, false);
  assert.equal(foto(a), antes);
});

test('anuências pendentes: horas desde a mensagem 1, lembretes, na agenda, o que passou de anuencia_aviso_h, a mensagem 1 por enviar e o NÃO a esclarecer', async (t) => {
  const a = await cena(t);
  const joao = pedido(a, { msg1Ha: 75, lembretes: 2 });
  const bruno = pedido(a, { cliente: 'Bruno C. Viana', empresa: RM, numero: 'SOL-2026-0983', msg1Ha: 26, lembretes: 1 });
  const lia = pedido(a, { cliente: 'Lia S. Prates', numero: 'SOL-2026-0990', etapa: 'Cliente respondeu NÃO', msg1Ha: 100 });
  const semMsg = pedido(a, { cliente: 'Carla M. Dias', numero: 'SOL-2026-0991', empresa: null, entrouHa: 90 });
  a.db.ins('ia_conversas', { caso_id: joao, ia: 'caroline', cliente: 'João P. Lima', estado: 'ativa', atualizado_em: ha(75) });
  const p = await painel(a);
  assert.deepEqual(p.anuencias.map((x) => [x.id, x.horas, x.lembretes, x.nao]), [[semMsg, 90, 0, false], [joao, 75, 2, false], [bruno, 26, 1, false], [lia, 100, 0, true]]);
  assert.equal(p.anuencias[1].parceira, CJ);
  assert.equal(p.indicadores.semAnuencia, 4);
  // 75h atrás + 72h = 3h atrás, hoje. Sem a mensagem 1, entra no dia em que o pedido chegou (90h atrás), sem esperar as 72h. Bruno (26h) não entra.
  const iJoao = item(p, `anuencia:${joao}:${HOJE}`), iSem = item(p, `anuencia:${semMsg}:${D.dia(new Date(ha(90)))}`);
  assert.ok(iJoao && iSem, JSON.stringify(p.agenda.itens.map((i) => i.chave)));
  assert.equal(p.agenda.itens.filter((i) => i.tipo === 'anuencia').length, 2);
  assert.deepEqual([iJoao.titulo, iJoao.cliente, iJoao.origem, iJoao.acao], ['Indicação sem anuência há 75h', 'João P. Lima', `IA Caroline · ${CJ}`, { tipo: 'avisar', rotulo: 'Avisar parceira', id: joao }]);
  // Sem parceira não há quem avisar: a ação é mandar a mensagem ao cliente.
  assert.deepEqual(iSem.acao, { tipo: 'mensagem', rotulo: 'Enviar mensagem', id: semMsg });
  assert.equal(iSem.titulo, 'Enviar mensagem 1');
  // O NÃO entra no dia útil seguinte ao da resposta.
  const iLia = p.agenda.itens.find((i) => i.tipo === 'resposta-nao');
  assert.deepEqual([iLia.titulo, iLia.cliente, iLia.acao], ['Cliente respondeu NÃO: esclarecer ou cancelar', 'Lia S. Prates', { tipo: 'anuencia', rotulo: 'Esclarecer', id: lia }]);
  assert.equal(iJoao.casoIds, undefined);
  assert.deepEqual(p.agenda.contagem, { hoje: 3, amanha: 0, depois: 0, feitas: 0 });
});

test('anuencia_aviso_h vem dos parâmetros: com 24h o Bruno também entra na agenda', async (t) => {
  const a = await cena(t);
  pedido(a, { msg1Ha: 75 });
  const bruno = pedido(a, { cliente: 'Bruno C. Viana', empresa: RM, msg1Ha: 26 });
  a.db.run("INSERT INTO config (k, v) VALUES ('anuencia_aviso_h', '24')");
  const p = await painel(a);
  assert.equal(p.parametros.avisoH, 24);
  assert.ok(item(p, `anuencia:${bruno}:${HOJE}`));
  assert.equal(p.agenda.itens.filter((i) => i.tipo === 'anuencia').length, 2);
});

test('documentos com a parceira: pedidos devolvidos ou à espera dos documentos vencem no dia seguinte; diligência aberta vence no dia dela', async (t) => {
  const a = await cena(t);
  const devolvida = pedido(a, { etapa: 'Devolvida · complementar documentos', cliente: 'Gilberto C. Azevedo', entrouHa: 24 * 5 + 2 });
  const aprovado = pedido(a, { etapa: 'Aprovado · enviar documentos', cliente: 'Gustavo H. Teixeira', empresa: RM, entrouHa: 2 });
  const comDilig = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Yasmin N. Martins' });
  const g = diligencia(a, comDilig, { titulo: 'Extratos da conta · Yasmin N. Martins', vence: dia(1) });
  diligencia(a, comDilig, { etapa: 'Com o advogado · validando', vence: dia(1) });
  const p = await painel(a);
  assert.deepEqual(p.documentos.map((d) => [d.tipo, d.id]).sort(), [['caso', aprovado], ['caso', devolvida], ['diligencia', g]].sort());
  const iDev = item(p, `documentos:${devolvida}:${R.somaDias(dia(-5), 1)}`);
  assert.ok(iDev, JSON.stringify(p.agenda.itens.map((i) => i.chave)));
  assert.equal(iDev.titulo, 'Documentos com a parceira há 5 dias');
  assert.deepEqual(iDev.acao, { tipo: 'documentos', rotulo: 'Cobrar parceira', id: devolvida });
  assert.ok(item(p, `documentos:${aprovado}:${dia(1)}`));
  const iDil = item(p, `diligencia:${g}:${dia(1)}`);
  assert.equal(iDil.titulo, 'Diligência vence: Extratos da conta');
  assert.equal(iDil.cliente, 'Yasmin N. Martins');
  assert.deepEqual(iDil.acao, { tipo: 'documentos', rotulo: 'Cobrar parceira', id: comDilig });
  assert.deepEqual(p.agenda.contagem, { hoje: 1, amanha: 2, depois: 0, feitas: 0 });
});

test('pedido sem nome de cliente no cadastro aparece na agenda e na lista pelo número do pedido', async (t) => {
  const a = await cena(t);
  const semNome = pedido(a, { etapa: 'Aprovado · enviar documentos', cliente: '', numero: 'SOL-2026-0976', entrouHa: 30 });
  const p = await painel(a);
  const i = p.agenda.itens.find((x) => x.tipo === 'documentos' && x.acao && x.acao.id === semNome);
  assert.ok(i, JSON.stringify(p.agenda.itens));
  assert.equal(i.cliente, 'SOL-2026-0976');
  assert.equal(p.documentos.find((g) => g.id === semNome).numero, 'SOL-2026-0976');
});

test('follow-ups atrasados do comercial, com a ação de cobrar; o de hoje que ainda não chegou e o feito ficam de fora', async (t) => {
  const a = await cena(t);
  const atrasado = followup(a);
  const deOutro = followup(a, { responsavel: RENATA, cliente: 'Marcos A. Silva', oque: 'Enviar pasta', quando: `${dia(-1)}` });
  followup(a, { quando: `${HOJE}T20:00:00.000Z`, cliente: 'Paula R. Dias' });
  followup(a, { status: 'feito', quando: `${dia(-5)}T12:00:00.000Z` });
  const p = await painel(a);
  assert.deepEqual(p.followups.map((l) => [l.id, l.dias, l.comercial]), [[atrasado, 3, true], [deOutro, 1, false]]);
  assert.deepEqual(item(p, `followup:${atrasado}:${dia(-3)}`).acao, { tipo: 'followup', rotulo: 'Cobrar comercial', id: atrasado });
  assert.equal(item(p, `followup:${atrasado}:${dia(-3)}`).origem, 'Comercial · Lúcia Andrade');
  assert.equal(item(p, `followup:${deOutro}:${dia(-1)}`).acao.rotulo, 'Cobrar responsável');
});

test('cobranças: faturas vencidas pela data, parcelas de acordo, parceiras em débito, encargos só com multa e juros definidos', async (t) => {
  const a = await cena(t);
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const pacote = fatura(a, { vence: dia(-13), valor: 1000 });
  const atrasadaNaEtapa = fatura(a, { etapa: 'A vencer', empresa: RM, vence: dia(-2), titulo: 'Orçamento · defesa', tipo: 'Orçamento' });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: '3/10', vence: dia(-2), titulo: 'Parcela 3/10 · Marcos A. Silva' });
  fatura(a, { etapa: 'A vencer', vence: dia(10) });
  fatura(a, { etapa: 'Paga', vence: dia(-20) });
  let p = await painel(a);
  assert.deepEqual(p.cobrancas.map((f) => [f.id, f.dias]), [[pacote, 13], [atrasadaNaEtapa, 2], [parcela, 2]]);
  assert.deepEqual(p.indicadores, { semAnuencia: 0, contratosSemAssinatura: 0, pastasIncompletas: 0, parcelasAtrasadas: 1, parceirasEmDebito: 2 });
  const iParcela = item(p, `parcela:${parcela}:${dia(-1)}`), iPacote = item(p, `fatura:${pacote}:${dia(-12)}`);
  assert.deepEqual([iParcela.titulo, iParcela.cliente, iParcela.origem, iParcela.acao], ['Parcela de acordo não paga', 'Marcos A. Silva', 'Trabalhista · Reclamada Alfa Ltda.', { tipo: 'parcela', rotulo: 'Avisar advogada', id: parcela }]);
  assert.deepEqual([iPacote.titulo, iPacote.cliente, iPacote.origem, iPacote.acao.rotulo], ['Fatura vencida há 13 dias', CJ, 'Financeiro', 'Cobrar ou suspender']);
  // Sem multa e juros nos parâmetros não há encargo a mostrar (a tela põe os colchetes do layout).
  assert.equal(p.cobrancas[0].encargos, null);
  assert.deepEqual([p.parametros.multaPct, p.parametros.jurosDiaPct], [null, null]);
  a.db.run("INSERT INTO config (k, v) VALUES ('multa_pct', '2'), ('juros_dia_pct', '0.1')");
  p = await painel(a);
  assert.deepEqual(p.cobrancas[0].encargos, { dias: 13, multa: 20, juros: 13, jurosDia: 1, total: 1033 });
});

// O e-mail vai para um link mailto: na tela, e lá "?", "&", "=", "%", "#", "/" e "," virariam cópia oculta, assunto ou outro
// destinatário. O campo vem do Bitrix24 (gravado por quem tiver acesso lá): o que não é um endereço comum não vai para a tela.
test('e-mail do financeiro da parceira que mudaria o link mailto: não vai para a tela (termos e cobranças)', async (t) => {
  const a = await cena(t);
  const agro = a.f.empresa({ nome: 'Agro Direito Consultoria', termosVenc: dia(1), finEmail: 'financeiro@agro.example?bcc=espiao%40fora.example&x=', finWhats: '(51) 98765-4321' });
  const ponte = a.f.empresa({ nome: 'Ponte Revisional', termosVenc: dia(2), finEmail: 'Fin.Ponte+cobranca@ponte-revisional.com.br' });
  const zeta = a.f.empresa({ nome: 'Zeta Revisões', termosVenc: dia(2), finEmail: 'fin,espiao%40fora.example@zeta.example' });
  Object.assign(a.empresas, { Agro: agro, Ponte: ponte });
  const fa = fatura(a, { empresa: 'Agro', vence: dia(-5) }), fp = fatura(a, { empresa: 'Ponte', vence: dia(-6) });
  const p = await painel(a);
  assert.deepEqual([[agro, 1], [ponte, 2], [zeta, 2]].map(([id, n]) => item(p, `termos:${id}:${dia(n)}`).empresa.email), ['', 'Fin.Ponte+cobranca@ponte-revisional.com.br', '']);
  const contato = (id) => p.cobrancas.find((f) => f.id === id).contato;
  assert.deepEqual(contato(fa), { email: '', whats: '5551987654321' });
  assert.equal(contato(fp).email, 'Fin.Ponte+cobranca@ponte-revisional.com.br');
});

test('chamados abertos entram na agenda no dia em que chegaram; repasses se juntam por dia; termos de conformidade a vencer', async (t) => {
  const a = await cena(t);
  const aberto = chamado(a, { horas: 30 }), respondido = chamado(a, { etapa: 'Respondido', numero: 'CH-0231' });
  const c1 = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Camila B. Leal' }), c2 = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Sérgio T. Lima' });
  fatura(a, { etapa: 'Recebida · aguardando repasse', tipo: 'Parcela de acordo', empresa: null, caso: c1, recebido: dia(-4), vence: dia(-4) });
  fatura(a, { etapa: 'Recebida · aguardando repasse', tipo: 'Parcela de acordo', empresa: null, caso: c2, recebido: dia(-4), vence: dia(-4) });
  const agro = a.f.empresa({ nome: 'Agro Direito Consultoria', termosVenc: dia(1), finEmail: 'financeiro@agro.example', finWhats: '(51) 98765-4321' });
  a.f.empresa({ nome: 'Ponte Revisional', termosVenc: dia(20) });
  let p = await painel(a);
  assert.deepEqual(p.chamados.map((h) => h.id), [aberto, respondido]);
  assert.deepEqual(item(p, `chamado:${aberto}:${dia(-1)}`).acao, { tipo: 'chamado', rotulo: 'Responder', id: aberto });
  assert.equal(p.agenda.itens.filter((i) => i.tipo === 'chamado').length, 1);
  const repasse = item(p, `repasse:${dia(1).replace(/-/g, '')}:${dia(1)}`);
  assert.deepEqual([repasse.titulo, repasse.acao], ['Repasse a 2 clientes trabalhistas', { tipo: 'link', rotulo: 'Conferir lista', href: '#acordos' }]);
  const termos = item(p, `termos:${agro}:${dia(1)}`);
  assert.equal(termos.titulo, 'Termos de conformidade da Agro Direito Consultoria vencem');
  assert.deepEqual(termos.empresa, { id: agro, nome: 'Agro Direito Consultoria', termosVenc: dia(1), email: 'financeiro@agro.example', whats: '5551987654321' });
  assert.equal(p.agenda.itens.filter((i) => i.tipo === 'termos').length, 1);
  // "Mês" olha 30 dias à frente: os termos da Ponte Revisional (daqui a 20 dias) entram.
  p = await painel(a, { periodo: 'mes' });
  assert.equal(p.ate, dia(30));
  assert.equal(p.agenda.itens.filter((i) => i.tipo === 'termos').length, 2);
});

test('indicadores do trabalhista: contratos sem assinatura e pastas incompletas', async (t) => {
  const a = await cena(t);
  trabalhista(a);
  trabalhista(a, { cliente: 'Renata S. Costa' });
  trabalhista(a, { etapa: 'Documentos pendentes', cliente: 'Rebeca L. Souza' });
  trabalhista(a, { etapa: 'Assinado · reunião', cliente: 'Paula R. Dias' });
  const p = await painel(a);
  assert.equal(p.indicadores.contratosSemAssinatura, 2);
  assert.equal(p.indicadores.pastasIncompletas, 1);
});

test('a agenda vem ordenada pelo vencimento, e o GET não grava nada', async (t) => {
  const a = await cena(t);
  pedido(a, { msg1Ha: 75 });
  followup(a);
  fatura(a, { vence: dia(-13) });
  chamado(a, { horas: 1 });
  const antes = foto(a);
  const p = await painel(a);
  const vencimentos = p.agenda.itens.map((i) => i.vence);
  assert.deepEqual(vencimentos, [...vencimentos].sort());
  assert.deepEqual(p.agenda.itens.map((i) => i.tipo), ['fatura', 'followup', 'anuencia', 'chamado']);
  assert.equal(foto(a), antes);
});

test('o número de chamadas ao Bitrix24 não cresce com o número de negócios', async (t) => {
  const a = await cena(t);
  const lote = (n) => {
    for (let i = 0; i < n; i++) {
      const c = pedido(a, { cliente: `Cliente A${i} Silva`, msg1Ha: 80 + i, numero: `SOL-2026-1${i}` });
      pedido(a, { cliente: `Cliente B${i} Souza`, etapa: 'Devolvida · complementar documentos', entrouHa: 50 });
      diligencia(a, c);
      const tr = trabalhista(a, { cliente: `Cliente T${i} Lima`, etapa: i % 2 ? 'Contrato enviado' : 'Documentos pendentes' });
      fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso: tr, vence: dia(-3) });
      fatura(a, { vence: dia(-5) });
      fatura(a, { etapa: 'Recebida · aguardando repasse', tipo: 'Parcela de acordo', empresa: null, caso: tr, recebido: dia(-1), vence: dia(-1) });
      chamado(a, { caso: c, numero: `CH-1${i}` });
      followup(a, { casoId: c });
    }
  };
  const medir = async () => { const antes = a.f.chamadas.length; await painel(a); return a.f.chamadas.length - antes; };
  lote(4);
  await painel(a);                          // dicionário e usuários entram no cache
  const com4 = await medir();
  lote(4);
  const com8 = await medir();
  assert.ok(com4 > 0);
  assert.equal(com8, com4);
});

// Os casos das parcelas e dos repasses que estão em etapas que o painel não lista (processo ativo) entram numa leitura por
// funil, pelos ids: o advogado e a reclamada de cada parcela saem dela, e o número de chamadas continua o mesmo com o dobro.
test('chamadas ao Bitrix24: casos de parcelas, repasses, chamados e diligências fora das etapas listadas são lidos em lote', async (t) => {
  const a = await cena(t);
  const lote = (n, de) => {
    for (let i = de; i < de + n; i++) {
      const tr = trabalhista(a, { cliente: `Cliente P${i} Prado`, etapa: 'Protocolada · processo ativo', advogado: RENATA, reclamada: `Reclamada ${i} Ltda.` });
      const ind = pedido(a, { cliente: `Cliente Q${i} Lima`, etapa: 'Protocolada · processo ativo', numero: `SOL-2026-2${i}` });
      fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso: tr, vence: dia(-3), parcela: `${i}/10` });
      fatura(a, { etapa: 'Recebida · aguardando repasse', tipo: 'Parcela de acordo', empresa: null, caso: ind, recebido: dia(-1), vence: dia(-1) });
      chamado(a, { caso: ind, numero: `CH-2${i}` });
      diligencia(a, ind);
    }
  };
  const medir = async () => { const antes = a.f.chamadas.length; const p = await painel(a); return [a.f.chamadas.length - antes, p]; };
  lote(3, 0);
  await painel(a);
  const [com3, p3] = await medir();
  lote(3, 3);
  const [com6, p6] = await medir();
  assert.equal(com6, com3);
  assert.equal(p6.cobrancas.length, 2 * p3.cobrancas.length);
  // o caso de cada parcela veio na leitura em lote: a advogada e a reclamada aparecem
  assert.ok(p6.cobrancas.every((f) => f.advogadoId === String(RENATA) && /^Reclamada \d Ltda\.$/.test(f.reclamada)), JSON.stringify(p6.cobrancas.map((f) => [f.advogadoId, f.reclamada])));
});

// ---------- a agenda "Hoje" conta dias úteis ----------
// A página 15 mostra "Vence hoje", "Amanhã" e "Em 2 dias": a agenda do dia vai até o segundo dia útil seguinte. Na sexta-feira e
// na véspera de feriado, o que vence no primeiro e no segundo dia útil seguintes continua na agenda de quem fecha o dia.
for (const [nome, agora, dentro, fora] of [
  ['numa sexta-feira', '2026-12-18T15:00:00.000Z', ['2026-12-21', '2026-12-22'], '2026-12-23'],
  ['na véspera de feriado (24/12; o Natal cai na sexta)', '2026-12-24T15:00:00.000Z', ['2026-12-28', '2026-12-29'], '2026-12-30'],
  ['numa véspera de feriado no meio da semana (quinta, 19/11; Consciência Negra na sexta)', '2026-11-19T15:00:00.000Z', ['2026-11-23', '2026-11-24'], '2026-11-25'],
]) {
  test(`"Hoje" vai até o segundo dia útil seguinte ${nome}`, async (t) => {
    const a = await cena(t, { relogio: () => new Date(agora) });
    const caso = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Yasmin N. Martins' });
    const ids = [...dentro, fora].map((vence) => diligencia(a, caso, { vence, titulo: `Extratos ${vence}` }));
    const p = await painel(a);
    assert.equal(p.ate, dentro[1]);
    assert.deepEqual(p.agenda.itens.map((i) => i.chave), dentro.map((v, i) => `diligencia:${ids[i]}:${v}`));
    // a coluna "Quando" diz "Em N dias" (dias corridos): o primeiro dia útil seguinte não é "amanhã" no chip da agenda
    assert.deepEqual(p.agenda.contagem, { hoje: 0, amanha: 0, depois: 2, feitas: 0 });
    // o "Mês" (30 dias corridos) tem as três, e marcar a do terceiro dia útil vale (a chave é conferida contra o mês)
    const m = await painel(a, { periodo: 'mes' });
    assert.ok(item(m, `diligencia:${ids[2]}:${fora}`));
    const r = await a.post('/api/anuencias/providencia', { chave: `diligencia:${ids[2]}:${fora}`, feito: true }, { usuario: COORD_ADM });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
  });
}

test('virada do dia em Brasília: às 23h30 (já é o dia seguinte em UTC) o "hoje" e os vencimentos são os de Brasília', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2026-12-15T02:30:00.000Z') });       // 14/12 às 23h30 em Brasília
  // mensagem 1 em 11/12 às 23h (02h UTC de 12/12): as 72h fecham em 14/12 às 23h de Brasília
  const id = pedido(a, { msg1Ha: 61 });
  const ch = a.f.novo('Chamados', 'Aberto', { TITLE: 'Dúvida sobre o boleto', COMPANY_ID: a.empresas[CJ], DATE_CREATE: '2026-12-15T02:00:00.000Z', NUMERO: 'CH-0300', DESTINO: 'Financeiro' });
  const p = await painel(a);
  assert.equal(p.hoje, HOJE);
  assert.ok(item(p, `anuencia:${id}:${HOJE}`), JSON.stringify(p.agenda.itens.map((i) => i.chave)));
  assert.ok(item(p, `chamado:${ch}:${HOJE}`), JSON.stringify(p.agenda.itens.map((i) => i.chave)));
  assert.deepEqual(p.agenda.contagem, { hoje: 2, amanha: 0, depois: 0, feitas: 0 });
});

// ---------- marcar providência ----------

test('marcar e desmarcar uma providência: grava quem e quando, registra no histórico do caso e na auditoria', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 75 });
  const chave = `anuencia:${id}:${HOJE}`;
  const r = await a.post('/api/anuencias/providencia', { chave, feito: true, nota: 'Liguei para a parceira.' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { ok: true, chave, feito: true, avisos: [] });
  const linha = a.db.get('SELECT * FROM providencias WHERE chave = ?', chave);
  assert.deepEqual([linha.feito_em, linha.feito_por_id, linha.feito_por_nome, linha.nota], [AGORA, '903', 'Patrícia Rocha', 'Liguei para a parceira.']);
  assert.deepEqual(eventosDe(a, id).map((e) => [e.tipo, e.titulo, e.texto, e.quem_id]), [['coordenador', 'Providência feita: Indicação sem anuência há 75h', 'Liguei para a parceira.', '903']]);
  assert.equal(auditoriaDe(a, 'anuencias.providencia').length, 1);
  let p = await painel(a);
  assert.deepEqual(item(p, chave).feito, { em: AGORA, por: 'Patrícia Rocha', nota: 'Liguei para a parceira.' });
  assert.deepEqual(p.agenda.contagem, { hoje: 0, amanha: 0, depois: 0, feitas: 1 });
  // Marcar de novo é recusado sem gravar; desmarcar apaga a marca e também fica no histórico.
  const antes = foto(a);
  assert.equal((await a.post('/api/anuencias/providencia', { chave, feito: true }, { usuario: DIRETOR })).status, 409);
  assert.equal(foto(a), antes);
  const d = await a.post('/api/anuencias/providencia', { chave, feito: false }, { usuario: DIRETOR });
  assert.equal(d.status, 200);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM providencias').n, 0);
  assert.equal(eventosDe(a, id).at(-1).titulo, 'Providência reaberta: Indicação sem anuência há 75h');
  assert.equal(auditoriaDe(a, 'anuencias.providenciaReaberta').length, 1);
  p = await painel(a);
  assert.equal(item(p, chave).feito, null);
  assert.equal((await a.post('/api/anuencias/providencia', { chave, feito: false }, { usuario: DIRETOR })).status, 409);
});

test('marcas de direção (U+202A–U+202E, U+2066–U+2069) saem do texto digitado: a nota grava limpa e as marcas não contam no tamanho', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 75 });
  const chave = `anuencia:${id}:${HOJE}`, limpa = 'Liguei para a parceira às 10h.';
  const r = await a.post('/api/anuencias/providencia', { chave, feito: true, nota: '\u202ELiguei para a parceira\u202C às \u206610h\u2069.\u2067' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(a.db.get('SELECT nota FROM providencias WHERE chave = ?', chave).nota, limpa);
  assert.equal(JSON.parse(auditoriaDe(a, 'anuencias.providencia')[0].detalhe).nota, limpa);
  assert.deepEqual(item(await painel(a), chave).feito, { em: AGORA, por: 'Patrícia Rocha', nota: limpa });
  // O limite é o mesmo (1000 caracteres para a parceira): as marcas em volta de uma mensagem de 1000 não fazem passar dele.
  const longa = `Olá! ${'O cliente ainda não respondeu. '.repeat(40)}`.slice(0, 1000);
  const m = await a.post('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: `\u202B${longa}\u202C\u2068` }, { usuario: COORD_ADM });
  assert.equal(m.status, 200, JSON.stringify(m.corpo));
  assert.deepEqual(comentariosDe(a, id).filter((c) => c.startsWith(B.MARCA_DEXSATA)), [`${B.MARCA_DEXSATA} ${longa.trim()}`]);
  assert.equal((await a.post('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto: `\u202B${longa}x` }, { usuario: COORD_ADM })).status, 400);
});

test('providência que não está na agenda de agora (outro dia, outro tipo, caso que saiu da etapa) é recusada sem gravar', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 75 }), outro = pedido(a, { msg1Ha: 10, cliente: 'Bruno C. Viana' });
  const antes = foto(a);
  for (const chave of [`anuencia:${id}:${dia(-1)}`, `documentos:${id}:${HOJE}`, `anuencia:${outro}:${HOJE}`, `anuencia:${id + 1000}:${HOJE}`]) {
    assert.equal((await a.post('/api/anuencias/providencia', { chave, feito: true }, { usuario: COORD_ADM })).status, 404, chave);
  }
  assert.equal(foto(a), antes);
});

test('repasse marcado como feito vai para o histórico de cada caso do dia', async (t) => {
  const a = await cena(t);
  const c1 = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Camila B. Leal' }), c2 = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Sérgio T. Lima' });
  fatura(a, { etapa: 'Recebida · aguardando repasse', tipo: 'Parcela de acordo', empresa: null, caso: c1, recebido: dia(-5), vence: dia(-5) });
  fatura(a, { etapa: 'Recebida · aguardando repasse', tipo: 'Parcela de acordo', empresa: null, caso: c2, recebido: dia(-5), vence: dia(-5) });
  const r = await a.post('/api/anuencias/providencia', { chave: `repasse:${HOJE.replace(/-/g, '')}:${HOJE}`, feito: true }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  for (const c of [c1, c2]) assert.deepEqual(eventosDe(a, c).map((e) => e.titulo), ['Providência feita: Repasse a 2 clientes trabalhistas']);
});

// ---------- anuência ----------

test('registrar SIM leva o pedido adiante pela tabela de transições; NÃO avisa a parceira; caso que já saiu da etapa é recusado', async (t) => {
  const a = await cena(t);
  const sim = pedido(a, { msg1Ha: 30 }), nao = pedido(a, { msg1Ha: 30, cliente: 'Lia S. Prates' });
  const r = await a.post('/api/anuencias/anuencia', { id: sim, resposta: 'sim', como: 'Respondeu "1" no WhatsApp do escritório às 9h12.' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { ok: true, etapa: 'Aguardando distribuição', avisos: [] });
  assert.equal(bruto(a, sim).STAGE_ID, a.f.etapa('Indicações', 'Aguardando distribuição'));
  assert.equal(eventosDe(a, sim)[0].titulo, 'Anuência do cliente: SIM');
  const n = await a.post('/api/anuencias/anuencia', { id: nao, resposta: 'nao', como: '' }, { usuario: COORD_ADM });
  assert.equal(n.corpo.etapa, 'Cliente respondeu NÃO');
  assert.ok(comentariosDe(a, nao).some((c) => c.startsWith(B.MARCA_DEXSATA)));
  const antes = foto(a);
  assert.equal((await a.post('/api/anuencias/anuencia', { id: sim, resposta: 'sim', como: 'Respondeu de novo pelo WhatsApp.' }, { usuario: COORD_ADM })).status, 409);
  assert.equal((await a.post('/api/anuencias/anuencia', { id: 999999, resposta: 'sim', como: 'Respondeu pelo WhatsApp.' }, { usuario: COORD_ADM })).status, 404);
  assert.equal(foto(a), antes);
});

test('mensagem 1 por enviar entra na agenda no próprio dia; o NÃO vence no dia útil seguinte à resposta', async (t) => {
  const a = await cena(t);
  const novo = pedido(a, { cliente: 'Carla M. Dias', entrouHa: 1 }), nao = pedido(a, { cliente: 'Lia S. Prates', etapa: 'Cliente respondeu NÃO', msg1Ha: 100 });
  bruto(a, nao)[D.dx('ANUEM')] = `${HOJE}T12:00:00.000Z`;
  const p = await painel(a);
  assert.equal(item(p, `anuencia:${novo}:${HOJE}`).titulo, 'Enviar mensagem 1');
  const chave = `resposta-nao:${nao}:${R.somaUteis(HOJE, 1)}`;
  assert.ok(item(p, chave), JSON.stringify(p.agenda.itens.map((i) => i.chave)));
  assert.equal((await a.post('/api/anuencias/providencia', { chave, feito: true }, { usuario: COORD_ADM })).status, 200);
});

test('cancelar o pedido: motivo obrigatório, etapa "Cancelada", mensagem à parceira; repetido ou fora da etapa é recusado', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30, etapa: 'Cliente respondeu NÃO' }), antes = foto(a);
  assert.equal((await a.post('/api/anuencias/cancelar', { id, motivo: 'não' }, { usuario: DIRETOR })).status, 400);
  assert.equal((await a.post('/api/anuencias/cancelar', { id, motivo: 'O cliente não quer a ação.' }, { usuario: COORD_ADM })).status, 403);
  assert.equal(foto(a), antes);
  const dois = await Promise.all([1, 2].map(() => a.post('/api/anuencias/cancelar', { id, motivo: 'O cliente não quer a ação.' }, { usuario: COORD_TEC })));
  assert.deepEqual(dois.map((r) => r.status).sort(), [200, 409]);
  assert.equal(bruto(a, id).STAGE_ID, a.f.etapa('Indicações', 'Cancelada'));
  assert.equal(comentariosDe(a, id).filter((c) => c.startsWith(B.MARCA_DEXSATA) && c.includes('O cliente não quer a ação.')).length, 1);
});

// ---------- mensagem 1 ----------

test('a mensagem 1 sai com os nomes do cliente e da parceira e o número para o wa.me; o GET não grava nada', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 30, lembretes: 1, telefone: '(51) 99999-0000' });
  const antes = foto(a);
  const r = await a.get(`/api/anuencias/mensagem?id=${id}`, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.telefone, '5551999990000');
  assert.equal(r.corpo.envios, 2);
  assert.ok(r.corpo.texto.startsWith('Olá, João! Tudo bem?'));
  assert.ok(r.corpo.texto.includes(`A empresa ${CJ} indicou o seu caso`));
  assert.ok(r.corpo.texto.includes('*ação judicial de revisão de contrato*'));
  assert.ok(r.corpo.texto.includes('[ADVOGADO(A)]'));
  assert.equal(foto(a), antes);
  const fora = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Outro Cliente' });
  assert.equal((await a.get(`/api/anuencias/mensagem?id=${fora}`, { usuario: COORD_ADM })).status, 409);
});

test('a mensagem 1 é a mesma de #ia: o texto, a ação de cada tese, o primeiro nome e o número do wa.me vêm dos textos do módulo ia', async (t) => {
  const { textos } = require('../modulos/ia');
  const a = await cena(t);
  const casos = [
    ['Revisão de veículos', 'Ana Paula Prado', '(51) 99999-0000', CJ], ['Exibição de documentos', '  Bruno   C. Viana ', '055 51 3333-4444', RM],
    ['Busca e apreensão', 'Carla M. Dias', '+55 (51) 98888-7777', null], ['Trabalhista', 'Diego F. Lima', '123', CJ],
  ];
  for (const [tese, cliente, telefone, empresa] of casos) {
    const id = pedido(a, { tese, cliente, telefone, empresa, numero: `SOL-2026-0${900 + casos.findIndex((c) => c[0] === tese)}` });
    const r = await a.get(`/api/anuencias/mensagem?id=${id}`, { usuario: COORD_ADM });
    assert.equal(r.status, 200, `${tese}: ${JSON.stringify(r.corpo)}`);
    const nome = cliente.trim().replace(/\s+/g, ' ');
    assert.equal(r.corpo.telefone, textos.whats(telefone), `${tese}: telefone`);
    assert.equal(r.corpo.texto, textos.mensagem1({ nome: textos.primeiroNome(nome), parceira: empresa || '', acao: textos.ACAO_DA_TESE[tese] || 'uma *ação judicial*', advogados: ['[ADVOGADO(A)]'] }), tese);
  }
  // A tabela das teses é a de #ia, não uma cópia: o que muda lá aparece aqui.
  const original = textos.ACAO_DA_TESE['Exibição de documentos'];
  textos.ACAO_DA_TESE['Exibição de documentos'] = 'uma *ação de teste*';
  try {
    const id = pedido(a, { tese: 'Exibição de documentos', cliente: 'Elisa R. Gomes', numero: 'SOL-2026-0950' });
    assert.ok((await a.get(`/api/anuencias/mensagem?id=${id}`, { usuario: COORD_ADM })).corpo.texto.includes('para uma *ação de teste*.'));
  } finally { textos.ACAO_DA_TESE['Exibição de documentos'] = original; }
});

test('"Marquei como enviada": o primeiro envio grava MSG1EM, o reenvio soma 1 em LEMBRETES; histórico diz que foi envio manual', async (t) => {
  const a = await cena(t);
  const id = pedido(a, {});
  let r = await a.post('/api/anuencias/mensagem-enviada', { id, envios: 0 }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.msg1Em, r.corpo.lembretes], [AGORA, 0]);
  assert.equal(new Date(bruto(a, id)['UF_CRM_DX_MSG1EM']).toISOString(), AGORA);
  assert.ok(!Number(bruto(a, id)['UF_CRM_DX_LEMBRETES']));
  r = await a.post('/api/anuencias/mensagem-enviada', { id, envios: 1 }, { usuario: COORD_ADM });
  assert.equal(r.corpo.lembretes, 1);
  assert.equal(Number(bruto(a, id)['UF_CRM_DX_LEMBRETES']), 1);
  assert.deepEqual(eventosDe(a, id).map((e) => [e.tipo, e.titulo]), [
    ['cliente', 'Mensagem 1 enviada ao cliente (envio manual)'], ['cliente', 'Mensagem 1 reenviada ao cliente (lembrete 1, envio manual)'],
  ]);
  assert.equal(auditoriaDe(a, 'anuencias.mensagem').length, 2);
  // A tela mostrava 1 envio, mas já são 2: o clique não entra em dobro.
  const antes = foto(a);
  assert.equal((await a.post('/api/anuencias/mensagem-enviada', { id, envios: 1 }, { usuario: COORD_ADM })).status, 409);
  assert.equal(foto(a), antes);
});

test('clique duplo (dois pedidos ao mesmo tempo): "Marquei como enviada", marcar a providência e registrar a resposta gravam uma vez só', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 75 }), outro = pedido(a, { msg1Ha: 75, cliente: 'Bruno C. Viana', numero: 'SOL-2026-0987' });
  const status = (rs) => rs.map((r) => r.status).sort().join(',');
  // Os dois viram 1 envio na tela: um registra o lembrete 1, o outro é recusado depois de ver o envio do primeiro.
  // O Bitrix24 de mentira responde na hora e um pedido nunca cruzaria com o outro: aqui a leitura do caso demora um pouco depois
  // de feita, como na rede de verdade (o mesmo teste de #ia), para os dois lerem o mesmo estado antes de qualquer gravação.
  const lerCaso = D.casoPorId;
  D.casoPorId = async (...args) => { const r = await lerCaso(...args); await new Promise((ok) => setTimeout(ok, 25)); return r; };
  let rs;
  try {
    rs = await Promise.all([1, 1].map((envios) => a.post('/api/anuencias/mensagem-enviada', { id, envios }, { usuario: COORD_ADM })));
  } finally { D.casoPorId = lerCaso; }
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.equal(Number(bruto(a, id)['UF_CRM_DX_LEMBRETES']), 1);
  assert.equal(eventosDe(a, id).filter((e) => e.titulo.startsWith('Mensagem 1 reenviada')).length, 1);
  assert.equal(auditoriaDe(a, 'anuencias.mensagem').length, 1);
  const chave = `anuencia:${outro}:${HOJE}`;
  assert.ok(item(await painel(a), chave), 'o pedido do Bruno está na agenda de hoje');
  rs = await Promise.all([0, 1].map(() => a.post('/api/anuencias/providencia', { chave, feito: true }, { usuario: COORD_ADM })));
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.equal(conta(a, 'providencias'), 1);
  assert.equal(eventosDe(a, outro).filter((e) => e.titulo.startsWith('Providência feita')).length, 1);
  rs = await Promise.all([0, 1].map(() => a.post('/api/anuencias/anuencia', { id: outro, resposta: 'nao', como: 'Respondeu "2" no WhatsApp.' }, { usuario: COORD_ADM })));
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.equal(bruto(a, outro).STAGE_ID, a.f.etapa('Indicações', 'Cliente respondeu NÃO'));
  assert.equal(eventosDe(a, outro).filter((e) => e.titulo.startsWith('Anuência do cliente')).length, 1, JSON.stringify(eventosDe(a, outro)));
  assert.equal(comentariosDe(a, outro).filter((c) => c.startsWith(B.MARCA_DEXSATA)).length, 1, 'a parceira recebe um aviso só');
});

// As mensagens: o mesmo pedido duas vezes (clique dobrado, duas abas) manda a mensagem uma vez só — à parceira pelo Portal, ao
// comercial e ao advogado pelos avisos, a resposta do chamado. O segundo é recusado (409) e não grava nada; logo depois, o mesmo
// pedido continua recusado, um texto diferente sai, e passados os minutos da sequência curta o mesmo texto sai de novo.
test('clique duplo nas mensagens: avisar a parceira, cobrar o comercial, avisar o advogado e responder o chamado saem uma vez só', async (t) => {
  const relogio = { agora: Date.parse(AGORA) };
  const a = await cena(t, { relogio: () => new Date(relogio.agora) });
  const id = pedido(a, { msg1Ha: 75 });
  const trab = trabalhista(a, { cliente: 'Flávia L. Azevedo' }), fup = followup(a, { casoId: trab });
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: '3/10', vence: dia(-2) });
  const ch = chamado(a, { horas: 3 });
  const status = (rs) => rs.map((r) => r.status).sort().join(',');
  const doPortal = (negocio) => comentariosDe(a, negocio).filter((c) => c.startsWith(B.MARCA_DEXSATA));
  const dobrado = (caminho, corpo) => Promise.all([0, 1].map(() => a.post(caminho, corpo, { usuario: COORD_ADM })));
  // Como no Bitrix24 de verdade, o comentário que leva a mensagem ao Portal leva um instante: o segundo pedido confere o que já
  // saiu enquanto o primeiro ainda entrega a mensagem. Sem o "um de cada vez por item", os dois passariam na conferência.
  const comentar = a.f.bx.comentar;
  a.f.bx.comentar = async (...args) => { await new Promise((ok) => setTimeout(ok, 20)); return comentar.apply(a.f.bx, args); };

  const aviso = { id, assunto: 'anuencia', texto: 'Olá! O cliente ainda não respondeu à mensagem do escritório. Por favor, falem com ele.' };
  let rs = await dobrado('/api/anuencias/avisar-parceira', aviso);
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.match(rs.find((r) => r.status === 409).corpo.erro, /já foi enviada à parceira/);
  assert.equal(doPortal(id).length, 1, 'a parceira recebe a mensagem uma vez só');
  assert.equal(eventosDe(a, id).filter((e) => e.titulo === TITULO_AVISO).length, 1);

  const cobranca = { id: fup, texto: 'Por favor, retome o contato hoje.' };
  rs = await dobrado('/api/anuencias/cobrar-comercial', cobranca);
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM avisos WHERE alvo = ?', String(COMERCIAL)).n, 1, 'o comercial recebe um aviso só');
  assert.equal(auditoriaDe(a, 'anuencias.cobrarComercial').length, 1);
  assert.equal(eventosDe(a, trab).length, 1);

  const doAdvogado = { id: parcela, texto: 'A reclamada não pagou a parcela 3/10.' };
  rs = await dobrado('/api/anuencias/avisar-advogado', doAdvogado);
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM avisos WHERE alvo = ?', String(RENATA)).n, 1, 'o advogado recebe um aviso só');
  assert.equal(auditoriaDe(a, 'anuencias.avisarAdvogado').length, 1);
  assert.equal(eventosDe(a, caso).length, 1);

  rs = await dobrado('/api/anuencias/responder-chamado', { id: ch, texto: 'Conferimos: o excedente é de 3 indicações de novembro.' });
  assert.equal(status(rs), '200,409', JSON.stringify(rs.map((r) => r.corpo)));
  assert.equal(doPortal(ch).length, 1, 'a resposta do chamado sai uma vez só');

  // Logo depois, o mesmo pedido continua sendo o mesmo: recusado, sem gravar nada. Texto diferente é outra mensagem.
  const antes = foto(a);
  for (const [caminho, corpo] of [['/api/anuencias/avisar-parceira', aviso], ['/api/anuencias/cobrar-comercial', cobranca], ['/api/anuencias/avisar-advogado', doAdvogado]]) {
    const r = await a.post(caminho, corpo, { usuario: DIRETOR });
    assert.equal(r.status, 409, `${caminho}: ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes, 'o pedido repetido não gravou nada');
  assert.equal((await a.post('/api/anuencias/avisar-parceira', { ...aviso, texto: `${aviso.texto} Obrigado!` }, { usuario: COORD_ADM })).status, 200);
  assert.equal(doPortal(id).length, 2);
  // Passada a sequência curta, a mesma mensagem sai de novo (é um novo lembrete).
  relogio.agora += 11 * 60000;
  for (const [caminho, corpo] of [['/api/anuencias/avisar-parceira', aviso], ['/api/anuencias/cobrar-comercial', cobranca], ['/api/anuencias/avisar-advogado', doAdvogado]]) {
    const r = await a.post(caminho, corpo, { usuario: COORD_ADM });
    assert.equal(r.status, 200, `${caminho}: ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(doPortal(id).length, 3);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM avisos').n, 4);
});

test('o que é interno não vai à parceira: providência com nota, envio manual, cobrança ao comercial, aviso ao advogado e o "como" do NÃO ficam fora do Portal', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 75 });
  const trab = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso: trab, parcela: '3/10', vence: dia(-2) });
  const fup = followup(a, { casoId: id });
  const doPortal = (casoId) => comentariosDe(a, casoId).filter((c) => c.startsWith(B.MARCA_DEXSATA));
  const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.corpo));
  ok(await a.post('/api/anuencias/providencia', { chave: `anuencia:${id}:${HOJE}`, feito: true, nota: 'Nota interna: liguei para a gerente.' }, { usuario: COORD_ADM }));
  ok(await a.post('/api/anuencias/mensagem-enviada', { id, envios: 1 }, { usuario: COORD_ADM }));
  ok(await a.post('/api/anuencias/cobrar-comercial', { id: fup, texto: 'Interno: retome o contato hoje.' }, { usuario: COORD_ADM }));
  ok(await a.post('/api/anuencias/avisar-advogado', { id: parcela, texto: 'Interno: a reclamada não pagou.' }, { usuario: COORD_ADM }));
  assert.equal(eventosDe(a, id).length, 3, JSON.stringify(eventosDe(a, id)));
  assert.equal(eventosDe(a, trab).length, 1);
  assert.deepEqual([doPortal(id), doPortal(trab)], [[], []]);
  // O aviso à parceira leva só a mensagem escrita, com a marca do Portal.
  const texto = 'Olá! O cliente ainda não respondeu à mensagem do escritório. Por favor, fale com ele.';
  ok(await a.post('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto }, { usuario: COORD_ADM }));
  assert.deepEqual(doPortal(id), [`${B.MARCA_DEXSATA} ${texto}`]);
  // No NÃO a parceira recebe o texto da transição; como o cliente respondeu é registro interno.
  ok(await a.post('/api/anuencias/anuencia', { id, resposta: 'nao', como: 'Respondeu 2 no WhatsApp; anotação interna.' }, { usuario: COORD_ADM }));
  const portal = doPortal(id);
  assert.equal(portal.length, 2, JSON.stringify(portal));
  assert.ok(!portal.some((c) => c.includes('anotação interna') || c.includes('Nota interna') || c.includes('Interno:')), JSON.stringify(portal));
});

// ---------- avisos à parceira, ao comercial e ao advogado ----------

test('avisar a parceira da anuência: comentário com a marca do Portal no caso e o evento que #ia também lê', async (t) => {
  const a = await cena(t);
  const id = pedido(a, { msg1Ha: 75 });
  const texto = 'Olá! O cliente João P. Lima ainda não respondeu à nossa mensagem. Por favor, falem com ele.';
  const r = await a.post('/api/anuencias/avisar-parceira', { id, assunto: 'anuencia', texto }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(comentariosDe(a, id), [`${B.MARCA_DEXSATA} ${texto}`]);
  assert.deepEqual(eventosDe(a, id).map((e) => [e.tipo, e.titulo]), [['parceira', TITULO_AVISO]]);
  const p = await painel(a);
  assert.equal(p.anuencias[0].avisadaEm, AGORA);
});

test('cobrar a parceira pelos documentos: só com o caso parado com ela ou com diligência aberta; sem parceira é recusado', async (t) => {
  const a = await cena(t);
  const devolvida = pedido(a, { etapa: 'Devolvida · complementar documentos' });
  const comDilig = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Yasmin N. Martins' });
  diligencia(a, comDilig);
  const semNada = pedido(a, { etapa: 'Aguardando distribuição', cliente: 'Outro Cliente' });
  const semParceira = pedido(a, { etapa: 'Devolvida · complementar documentos', empresa: null, cliente: 'Sem Parceira' });
  const texto = 'Por favor, enviem os documentos que faltam pelo Portal.';
  for (const id of [devolvida, comDilig]) {
    const r = await a.post('/api/anuencias/avisar-parceira', { id, assunto: 'documentos', texto }, { usuario: COORD_ADM });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), [TITULO_DOCS]);
    assert.equal(comentariosDe(a, id).length, 1);
  }
  const antes = foto(a);
  assert.equal((await a.post('/api/anuencias/avisar-parceira', { id: semNada, assunto: 'documentos', texto }, { usuario: COORD_ADM })).status, 409);
  assert.equal((await a.post('/api/anuencias/avisar-parceira', { id: semParceira, assunto: 'documentos', texto }, { usuario: COORD_ADM })).status, 409);
  assert.equal((await a.post('/api/anuencias/avisar-parceira', { id: devolvida, assunto: 'anuencia', texto }, { usuario: COORD_ADM })).status, 409);
  assert.equal(foto(a), antes);
});

test('cobrar o comercial: aviso para o responsável, registro no caso e auditoria; follow-up que não está atrasado é recusado', async (t) => {
  const a = await cena(t);
  const caso = trabalhista(a, { cliente: 'Flávia L. Azevedo' });
  const atrasado = followup(a, { casoId: caso }), deHoje = followup(a, { quando: `${HOJE}T20:00:00.000Z` });
  const r = await a.post('/api/anuencias/cobrar-comercial', { id: atrasado, texto: 'Por favor, retome o contato hoje.' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const aviso = a.db.get('SELECT * FROM avisos WHERE id = ?', r.corpo.avisoId);
  assert.deepEqual([aviso.autor_id, aviso.alvo, aviso.ativo, aviso.texto], ['903', String(COMERCIAL), 1, 'Follow-up atrasado: Cobrar assinatura · Flávia L. Azevedo. Por favor, retome o contato hoje.']);
  assert.deepEqual(eventosDe(a, caso).map((e) => [e.tipo, e.titulo]), [['coordenador', 'Follow-up atrasado cobrado de Lúcia Andrade']]);
  assert.equal(auditoriaDe(a, 'anuencias.cobrarComercial')[0].alvo, `followup:${atrasado}`);
  const antes = foto(a);
  assert.equal((await a.post('/api/anuencias/cobrar-comercial', { id: deHoje, texto: 'Por favor, retome o contato hoje.' }, { usuario: COORD_ADM })).status, 409);
  assert.equal((await a.post('/api/anuencias/cobrar-comercial', { id: 9999, texto: 'Por favor, retome o contato hoje.' }, { usuario: COORD_ADM })).status, 404);
  assert.equal(foto(a), antes);
});

test('avisar o advogado da parcela de acordo vencida; fatura que não é parcela ou que não venceu é recusada', async (t) => {
  const a = await cena(t);
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: '3/10', vence: dia(-2) });
  const r = await a.post('/api/anuencias/avisar-advogado', { id: parcela, texto: 'A reclamada não pagou a parcela 3/10.' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const aviso = a.db.get('SELECT * FROM avisos WHERE id = ?', r.corpo.avisoId);
  assert.deepEqual([aviso.alvo, aviso.texto], [String(RENATA), 'Parcela de acordo 3/10 em atraso · Marcos A. Silva. A reclamada não pagou a parcela 3/10.']);
  assert.deepEqual(eventosDe(a, caso).map((e) => e.titulo), ['Parcela de acordo em atraso: Dra. Renata Moura avisado(a)']);
  const antes = foto(a);
  const pacote = fatura(a, { vence: dia(-2) }), futura = fatura(a, { etapa: 'A vencer', tipo: 'Parcela de acordo', empresa: null, caso, vence: dia(5) });
  for (const id of [pacote, futura]) assert.equal((await a.post('/api/anuencias/avisar-advogado', { id, texto: 'A reclamada não pagou a parcela.' }, { usuario: COORD_ADM })).status, 409);
  assert.equal(foto(a), antes);
});

test('os dois avisos saem pelo domínio (D.avisos.criar): a auditoria avisos.criar vem junto com a da rota, que guarda o motivo', async (t) => {
  const a = await cena(t);
  const trab = trabalhista(a, { cliente: 'Flávia L. Azevedo' }), atrasado = followup(a, { casoId: trab });
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: '3/10', vence: dia(-2) });
  const r1 = await a.post('/api/anuencias/cobrar-comercial', { id: atrasado, texto: 'Por favor, retome o contato hoje.' }, { usuario: COORD_ADM });
  const r2 = await a.post('/api/anuencias/avisar-advogado', { id: parcela, texto: 'A reclamada não pagou a parcela 3/10.' }, { usuario: DIRETOR });
  assert.deepEqual([r1.status, r2.status], [200, 200], JSON.stringify([r1.corpo, r2.corpo]));
  const doDominio = auditoriaDe(a, 'avisos.criar').map((l) => [l.quem_id, l.alvo, JSON.parse(l.detalhe).alvo]);
  assert.deepEqual(doDominio, [['903', `aviso:${r1.corpo.avisoId}`, String(COMERCIAL)], ['901', `aviso:${r2.corpo.avisoId}`, String(RENATA)]]);
  assert.deepEqual(auditoriaDe(a, 'anuencias.cobrarComercial').map((l) => [l.alvo, JSON.parse(l.detalhe)]), [[`followup:${atrasado}`, { aviso: r1.corpo.avisoId, para: String(COMERCIAL) }]]);
  assert.deepEqual(auditoriaDe(a, 'anuencias.avisarAdvogado').map((l) => [l.alvo, JSON.parse(l.detalhe)]), [[`fatura:${parcela}`, { aviso: r2.corpo.avisoId, para: String(RENATA) }]]);
  assert.deepEqual(a.db.all('SELECT autor_id, autor_nome, alvo, ativo FROM avisos ORDER BY id'), [
    { autor_id: '903', autor_nome: 'Patrícia Rocha', alvo: String(COMERCIAL), ativo: 1 }, { autor_id: '901', autor_nome: 'Diretoria', alvo: String(RENATA), ativo: 1 }]);
});

test('aviso para quem não tem acesso ativo ao CRM (bloqueado ou fora de colaboradores) é recusado antes, com o motivo, sem gravar nada', async (t) => {
  const a = await cena(t);
  const trab = trabalhista(a, { cliente: 'Flávia L. Azevedo' });
  const daRenata = followup(a, { casoId: trab, responsavel: RENATA }), deFora = followup(a, { casoId: trab });
  a.db.run('UPDATE followups SET responsavel_id = ?, responsavel_nome = ? WHERE id = ?', '950', 'Ex-comercial', deFora);
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: '3/10', vence: dia(-2) });
  const semCadastro = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: 'Rui T. Pena', advogado: 950 });
  const parcelaSem = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso: semCadastro, parcela: '1/5', vence: dia(-3) });
  a.db.run('UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = ?', String(RENATA));
  const antes = foto(a);
  const recusa = async (caminho, id, trecho) => {
    const r = await a.post(caminho, { id, texto: 'Por favor, veja isso ainda hoje.' }, { usuario: COORD_ADM });
    assert.equal(r.status, 409, `${caminho} ${id}: ${JSON.stringify(r.corpo)}`);
    assert.match(r.corpo.erro, trecho);
    assert.match(r.corpo.erro, /não tem acesso ativo ao CRM, e o aviso não chegaria a ninguém/);
  };
  await recusa('/api/anuencias/cobrar-comercial', daRenata, /^Dra\. Renata Moura não tem/);
  await recusa('/api/anuencias/cobrar-comercial', deFora, /^Ex-comercial não tem/);
  await recusa('/api/anuencias/avisar-advogado', parcela, /^Dra\. Renata Moura não tem/);
  await recusa('/api/anuencias/avisar-advogado', parcelaSem, /^O advogado responsável por este caso não tem/);
  assert.equal(foto(a), antes);
  // de volta ao CRM, o aviso sai
  a.db.run('UPDATE colaboradores SET ativo = 1 WHERE bitrix_id = ?', String(RENATA));
  assert.equal((await a.post('/api/anuencias/avisar-advogado', { id: parcela, texto: 'Por favor, veja isso ainda hoje.' }, { usuario: COORD_ADM })).status, 200);
});

test('o aviso cabe nos 500 caracteres do domínio: a mensagem (até 350) vai inteira e os nomes longos do começo entram cortados', async (t) => {
  const a = await cena(t);
  const oque = `Cobrar ${'documentos '.repeat(17)}`.trim(), clienteLongo = `Maria ${'Aparecida '.repeat(12)}Souza`;
  const trab = trabalhista(a, { cliente: 'Flávia L. Azevedo' });
  const atrasado = followup(a, { casoId: trab, oque, cliente: clienteLongo });
  const caso = trabalhista(a, { etapa: 'Protocolada · processo ativo', cliente: clienteLongo, advogado: RENATA });
  const parcela = fatura(a, { tipo: 'Parcela de acordo', empresa: null, caso, parcela: `3/10 ${'x'.repeat(40)}`, vence: dia(-2) });
  const mensagem = `Por favor, retome o contato hoje ${'e confira a pasta '.repeat(17)}e me avise.`;
  assert.equal(mensagem.length, 350);
  const antes = foto(a);
  for (const [caminho, id] of [['/api/anuencias/cobrar-comercial', atrasado], ['/api/anuencias/avisar-advogado', parcela]]) {
    const r = await a.post(caminho, { id, texto: `${mensagem}!` }, { usuario: COORD_ADM });
    assert.equal(r.status, 400, caminho);
    assert.match(r.corpo.erro, /Mensagem: no máximo 350 caracteres/);
  }
  assert.equal(foto(a), antes, 'a mensagem longa demais não grava nada');
  const r1 = await a.post('/api/anuencias/cobrar-comercial', { id: atrasado, texto: mensagem }, { usuario: COORD_ADM });
  const r2 = await a.post('/api/anuencias/avisar-advogado', { id: parcela, texto: mensagem }, { usuario: COORD_ADM });
  assert.deepEqual([r1.status, r2.status], [200, 200], JSON.stringify([r1.corpo, r2.corpo]));
  const t1 = a.db.get('SELECT texto FROM avisos WHERE id = ?', r1.corpo.avisoId).texto, t2 = a.db.get('SELECT texto FROM avisos WHERE id = ?', r2.corpo.avisoId).texto;
  for (const texto of [t1, t2]) {
    assert.ok(texto.length <= 500, `${texto.length} caracteres`);
    assert.ok(texto.endsWith(`. ${mensagem}`), 'a mensagem vai inteira, no fim');
  }
  assert.ok(t1.startsWith(`Follow-up atrasado: ${oque.slice(0, 59).trimEnd()}… · Maria Aparecida`), t1);
  assert.match(t1, /^Follow-up atrasado: [^·]{1,60} · [^.]{1,60}\. /);
  assert.ok(t2.startsWith('Parcela de acordo 3/10 xxxxxxxxxxxxxx… em atraso · Maria Aparecida'), t2);
  // o histórico do caso continua com a mensagem inteira
  assert.ok(eventosDe(a, caso).some((e) => e.texto === mensagem));
});

// ---------- chamados ----------

test('chamado: a conversa abre, a resposta vai para a parceira e o chamado resolve', async (t) => {
  const a = await cena(t);
  const id = chamado(a, { horas: 3 });
  const c = await a.get(`/api/anuencias/chamado?id=${id}`, { usuario: COORD_ADM });
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  assert.equal(c.corpo.chamado.numero, 'CH-0234');
  const r = await a.post('/api/anuencias/responder-chamado', { id, texto: 'Conferimos: o excedente é de 3 indicações de novembro.' }, { usuario: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Respondido');
  assert.equal(bruto(a, id).STAGE_ID, a.f.etapa('Chamados', 'Respondido'));
  assert.ok(comentariosDe(a, id).some((x) => x.includes('Conferimos')));
  const s = await a.post('/api/anuencias/resolver-chamado', { id }, { usuario: COORD_ADM });
  assert.equal(s.corpo.etapa, 'Resolvido');
  const antes = foto(a);
  assert.equal((await a.post('/api/anuencias/resolver-chamado', { id }, { usuario: COORD_ADM })).status, 409);
  assert.equal(foto(a), antes);
});

// ---------- modo de exemplo ----------

test('no modo de exemplo a coordenadora administrativa vê os números dos dados de exemplo', async (t) => {
  const a = await calado(() => cena(t, { demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['anuencias'] }) } }));
  const r = await a.get('/api/anuencias/painel', { usuario: DIRETOR, demo: true, persona: COORD_ADM });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.ok(r.corpo.indicadores.semAnuencia > 0);
  assert.ok(r.corpo.agenda.itens.length > 0);
  assert.ok(r.corpo.agenda.itens.some((i) => i.feito), 'a extensão deixa uma providência marcada');
  assert.ok(r.corpo.cobrancas.length > 0 && r.corpo.chamados.length > 0 && r.corpo.documentos.length > 0);
});

test('o que vai ao navegador não leva link do Drive, endereço do Bitrix24 nem o webhook', async (t) => {
  const a = await calado(() => cena(t, { demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['anuencias'] }) } }));
  const como = { usuario: DIRETOR, demo: true, persona: COORD_ADM };
  const p = (await a.get('/api/anuencias/painel?periodo=mes', como)).corpo;
  const pendente = p.anuencias.find((x) => !x.nao), ch = p.chamados[0];
  for (const caminho of ['/api/anuencias/painel?periodo=mes', `/api/anuencias/mensagem?id=${pendente.id}`, `/api/anuencias/chamado?id=${ch.id}`]) {
    const r = await a.get(caminho, como);
    assert.equal(r.status, 200, caminho);
    assert.doesNotMatch(JSON.stringify(r.corpo), /drive\.google|docs\.google|googleapis|bitrix24\.(com|net|ru|br)|\/rest\/\d+\/|webhook/i, caminho);
  }
});
