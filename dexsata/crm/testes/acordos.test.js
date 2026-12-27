'use strict';
// Módulo "acordos" (crm/modulos/acordos.js): #acordos — acordos, repasses e remuneração (página 20 do layout).
// Quem entra em cada rota, o que cada perfil vê, a validação da entrada, o caminho feliz de cada ação conferido no Bitrix24
// de mentira e no banco, cada recusa sem gravar nada e as contas do painel.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const ATIVO = 'Protocolada · processo ativo', ENCERRADO = 'Encerrada com êxito ou acordo';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const COMPROVANTE = { nome: 'pix repasse.pdf', base64: PDF.toString('base64') };
const dx = (c) => `UF_CRM_DX_${c}`;

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['acordos'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
// Cala o console.error enquanto roda o que se espera que registre erro.
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}

// Caso trabalhista. acordo: [valor, parcelas, percentual] gravados no caso.
function caso(a, o = {}) {
  const { cliente = 'Ana P. Souza', etapa = ATIVO, advogado = RENATA, comercial = COMERCIAL, reclamada = 'Padaria Pão Quente Ltda.', acordo, funil = 'Trabalhista', numero } = o;
  return a.f.novo(funil, etapa, {
    TITLE: `${cliente} × ${reclamada}`, CONTACT_ID: a.f.contato({ nome: cliente }), RECLAMADA: reclamada,
    ...(advogado ? { ADVOGADO: String(advogado) } : {}), ...(comercial ? { COMERCIAL: String(comercial) } : {}), ...(numero ? { NUMERO: numero } : {}),
    ...(acordo ? { ACVALOR: acordo[0], ACPARC: acordo[1], ACPERC: acordo[2] } : {}),
  });
}
// Parcela de acordo no funil Faturas. pago: dia do recebimento; repasse: dia do repasse ao cliente.
function parcela(a, casoId, o) {
  const { p, de, valor, vence, honor = Math.round(valor * 30) / 100, pago, repasse, cancelada } = o;
  const etapa = cancelada ? 'Cancelada' : repasse ? 'Paga' : pago ? 'Recebida · aguardando repasse' : vence < HOJE ? 'Vencida' : 'A vencer';
  return a.f.novo('Faturas', etapa, {
    TITLE: `Parcela ${p}/${de}`, OPPORTUNITY: valor, CURRENCY_ID: 'BRL', FATTIPO: 'Parcela de acordo', CASO: casoId, PARCELA: `${p}/${de}`,
    VENCE: vence, HONOR: honor, COMPET: vence.slice(0, 7),
    ...(pago ? { PAGOEM: pago, RECEBEM: pago, VLPAGO: valor } : {}), ...(repasse ? { REPEM: repasse, REPVALOR: Math.round((valor - honor) * 100) / 100 } : {}),
  });
}
// Cenário das contas: A e D são da Renata, B da Beatriz; o comercial é a Lúcia em todos; C ainda não tem acordo.
function cenario(a) {
  const A = caso(a, { cliente: 'Ana P. Souza', reclamada: 'Padaria Pão Quente Ltda.', acordo: [12000, 4, 30], numero: 'TRB-2026-0101' });
  const B = caso(a, { cliente: 'Bruno C. Reis', advogado: BEATRIZ, reclamada: 'Transportes Delta S/A', acordo: [6000, 2, 30], numero: 'TRB-2026-0102' });
  const C = caso(a, { cliente: 'Carla M. Dutra', reclamada: 'Hotel Serra Azul Ltda.', numero: 'TRB-2026-0103' });
  const D = caso(a, { cliente: 'Davi L. Nunes', etapa: ENCERRADO, reclamada: 'Metalúrgica Forte Ltda.', acordo: [9000, 1, 30], numero: 'TRB-2026-0104' });
  const p = {
    a1: parcela(a, A, { p: 1, de: 4, valor: 3000, vence: '2026-11-10', pago: '2026-11-10', repasse: '2026-11-12' }),
    a2: parcela(a, A, { p: 2, de: 4, valor: 3000, vence: '2026-12-10' }),
    a3: parcela(a, A, { p: 3, de: 4, valor: 3000, vence: '2027-01-10' }),
    a4: parcela(a, A, { p: 4, de: 4, valor: 3000, vence: '2027-02-10' }),
    b1: parcela(a, B, { p: 1, de: 2, valor: 3000, vence: '2026-12-05', pago: '2026-12-05' }),
    b2: parcela(a, B, { p: 2, de: 2, valor: 3000, vence: '2026-12-20' }),
    d1: parcela(a, D, { p: 1, de: 1, valor: 9000, vence: '2026-12-01', pago: '2026-12-01', repasse: '2026-12-03' }),
    cancelada: parcela(a, A, { p: 2, de: 4, valor: 3000, vence: '2026-12-10', cancelada: true }),
  };
  return { A, B, C, D, p };
}

// O que uma recusa não pode mexer: gravações no Bitrix24 de mentira e as tabelas que o módulo alcança.
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|upload|uploadfile|addsubfolder)$/i.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a),
  auditoria: a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao <> 'arquivo.baixado'").n, eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n,
  avisos: a.db.get('SELECT COUNT(*) AS n FROM avisos').n, anexos: a.db.get('SELECT COUNT(*) AS n FROM anexos').n,
});
const bruto = (a, id) => a.f.negocios.get(Number(id)) || a.f.negocios.get(String(id));
const etapaDe = (a, id) => bruto(a, id).STAGE_ID;
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao).map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe || 'null') }));
const painel = async (a, usuario = FINANCEIRO, q = '') => {
  const r = await a.get(`/api/acordos/painel${q}`, { usuario });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
};

const POSTS = [
  ['/api/acordos/registrar', { casoId: 1, valor: '1.000,00', parcelas: 2, primeiroVencimento: '2027-01-10' }],
  ['/api/acordos/receber', { id: 1, valorPago: '100,00' }],
  ['/api/acordos/repassar', { id: 1, valor: '70,00', comprovante: COMPROVANTE }],
  ['/api/acordos/avisar', { id: 1 }], ['/api/acordos/cancelar', { casoId: 1, motivo: 'Registrado com o valor errado.' }],
  ['/api/acordos/desfazer-recebimento', { id: 1, motivo: 'Registrado por engano.' }], ['/api/acordos/desfazer-repasse', { id: 1, motivo: 'Registrado por engano.' }],
  ['/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' }],
];

// ---------- quem entra ----------

test('as rotas do módulo declaram o módulo "acordos": leitura para quem tem o módulo, ações só para quem tem acesso total', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/acordos/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regras).sort(), [
    'GET /api/acordos/comprovante', 'GET /api/acordos/painel',
    'POST /api/acordos/avisar', 'POST /api/acordos/cancelar', 'POST /api/acordos/desfazer-recebimento', 'POST /api/acordos/desfazer-repasse', 'POST /api/acordos/receber', 'POST /api/acordos/registrar', 'POST /api/acordos/remuneracao', 'POST /api/acordos/repassar',
  ]);
  for (const chave of ['GET /api/acordos/painel', 'GET /api/acordos/comprovante']) assert.equal(regras[chave].modulo, 'acordos', chave);
  for (const [chave, regra] of Object.entries(regras).filter(([k]) => k.startsWith('POST'))) assert.deepEqual([regra.modulo, regra.acao], ['acordos', 'total'], chave);
});

test('quem não tem perfil no CRM não entra em nenhuma rota e nada é gravado', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const antes = foto(a);
  assert.equal((await a.get('/api/acordos/painel', { usuario: SEM_PERFIL })).status, 403);
  assert.equal((await a.get(`/api/acordos/comprovante?id=${p.d1}`, { usuario: SEM_PERFIL })).status, 403);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, corpo, { usuario: SEM_PERFIL })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

test('coordenações leem tudo, mas nenhuma ação: o painel vem sem permissões e as rotas de ação recusam sem gravar', async (t) => {
  const a = await cena(t);
  const { A, p } = cenario(a);
  const antes = foto(a);
  for (const usuario of [COORD_TEC, COORD_ADM]) {
    const d = await painel(a, usuario);
    assert.equal(d.proprios, false);
    assert.deepEqual(d.pode, { registrar: false, receber: false, repassar: false, avisar: false, lancar: false });
    assert.equal(d.acordos.length, 3);
    assert.deepEqual(d.casosSemAcordo, []);
    const corpos = { registrar: { casoId: A }, receber: { id: p.a2, valorPago: '3.000,00' }, repassar: { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }, avisar: { id: p.a2 } };
    for (const [caminho, corpo] of POSTS) {
      const nome = caminho.split('/').pop();
      assert.equal((await a.post(caminho, { ...corpo, ...(corpos[nome] || {}) }, { usuario })).status, 403, `${usuario} ${caminho}`);
    }
  }
  assert.equal(foto(a), antes);
});

test('advogada e comercial não fazem nenhuma ação, nem nos próprios casos', async (t) => {
  const a = await cena(t);
  const { A, p } = cenario(a);
  const antes = foto(a);
  for (const usuario of [RENATA, COMERCIAL]) {
    assert.equal((await a.post('/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }, { usuario })).status, 403);
    assert.equal((await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario })).status, 403);
    assert.equal((await a.post('/api/acordos/registrar', { casoId: A, valor: '1.000,00', parcelas: 1, primeiroVencimento: '2027-01-10' }, { usuario })).status, 403);
    assert.equal((await a.post('/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' }, { usuario })).status, 403);
  }
  assert.equal(foto(a), antes);
});

test('POST sem o cabeçalho X-DX é recusado em todas as ações, sem gravar', async (t) => {
  const a = await cena(t);
  const { A, p } = cenario(a);
  const antes = foto(a);
  const corpos = [
    ['/api/acordos/registrar', { casoId: A, valor: '1.000,00', parcelas: 1, primeiroVencimento: '2027-01-10' }],
    ['/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }], ['/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }],
    ['/api/acordos/avisar', { id: p.a2 }], ['/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' }],
  ];
  for (const [caminho, corpo] of corpos) assert.equal((await a.post(caminho, corpo, { usuario: FINANCEIRO, semXDX: true })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

// Tabela de acesso: cada rota com cada perfil e sem perfil. Os pedidos de ação apontam para registro que não existe (ou para
// pessoa sem honorários): quem passa pela regra recebe 404/409 da própria rota, quem não passa recebe 403 — e nada é gravado.
test('regra de acesso, rota a rota e perfil a perfil (6 perfis e sem perfil): 403 para quem não pode, nada gravado', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  assert.equal((await a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }, { usuario: FINANCEIRO })).status, 200);
  const NAO = 987654;
  const acao = (permitido) => ({ [DIRETOR]: permitido, [COORD_TEC]: 403, [COORD_ADM]: 403, [FINANCEIRO]: permitido, [BEATRIZ]: 403, [COMERCIAL]: 403, [RENATA]: 403, [SEM_PERFIL]: 403 });
  const tabela = [
    ['GET', '/api/acordos/painel', null, { [DIRETOR]: 200, [COORD_TEC]: 200, [COORD_ADM]: 200, [FINANCEIRO]: 200, [BEATRIZ]: 200, [COMERCIAL]: 200, [RENATA]: 200, [SEM_PERFIL]: 403 }],
    // b1 é do caso da Dra. Beatriz, com a Lúcia de comercial: a Dra. Renata não enxerga.
    ['GET', `/api/acordos/comprovante?id=${p.b1}`, null, { [DIRETOR]: 200, [COORD_TEC]: 200, [COORD_ADM]: 200, [FINANCEIRO]: 200, [BEATRIZ]: 200, [COMERCIAL]: 200, [RENATA]: 404, [SEM_PERFIL]: 403 }],
    ['POST', '/api/acordos/registrar', { casoId: NAO, valor: '1.000,00', parcelas: 1, primeiroVencimento: '2027-01-10' }, acao(404)],
    ['POST', '/api/acordos/receber', { id: NAO, valorPago: '100,00' }, acao(404)],
    ['POST', '/api/acordos/repassar', { id: NAO, valor: '10,00', comprovante: COMPROVANTE }, acao(404)],
    ['POST', '/api/acordos/avisar', { id: NAO }, acao(404)],
    ['POST', '/api/acordos/cancelar', { casoId: NAO, motivo: 'Registrado com o valor errado.' }, acao(404)],
    ['POST', '/api/acordos/desfazer-recebimento', { id: NAO, motivo: 'Registrado por engano.' }, acao(404)],
    ['POST', '/api/acordos/desfazer-repasse', { id: NAO, motivo: 'Registrado por engano.' }, acao(404)],
    ['POST', '/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '908', vence: '2027-01-05' }, acao(409)],
  ];
  const antes = foto(a);
  for (const [metodo, caminho, corpo, esperado] of tabela) {
    for (const [usuario, status] of Object.entries(esperado)) {
      const r = metodo === 'GET' ? await a.get(caminho, { usuario: Number(usuario) }) : await a.post(caminho, corpo, { usuario: Number(usuario) });
      assert.equal(r.status, status, `${metodo} ${caminho} como ${usuario}: ${JSON.stringify(r.corpo).slice(0, 120)}`);
    }
  }
  assert.equal(foto(a), antes);
  // Método trocado não acha rota: GET numa ação e POST no painel não fazem nada.
  assert.equal((await a.get(`/api/acordos/receber?id=${p.a2}&valorPago=3000`, { usuario: FINANCEIRO })).status, 404);
  assert.equal((await a.post('/api/acordos/painel', {}, { usuario: FINANCEIRO })).status, 404);
  assert.equal(foto(a), antes);
});

test('"proprios" por id direto: o comercial não abre nem baixa caso em que não é o comercial; a advogada, caso de outra', async (t) => {
  const a = await cena(t);
  cenario(a);
  const semLucia = caso(a, { cliente: 'Hugo S. Prado', advogado: BEATRIZ, comercial: null, reclamada: 'Laticínios Vale Ltda.', acordo: [4000, 1, 30] });
  const h1 = parcela(a, semLucia, { p: 1, de: 1, valor: 4000, vence: '2026-12-02', pago: '2026-12-02' });
  assert.equal((await a.post('/api/acordos/repassar', { id: h1, valor: '2.800,00', comprovante: COMPROVANTE }, { usuario: FINANCEIRO })).status, 200);
  for (const usuario of [COMERCIAL, RENATA]) {
    assert.equal((await a.get(`/api/acordos/painel?caso=${semLucia}`, { usuario })).status, 404, `${usuario} painel`);
    assert.equal((await a.get(`/api/acordos/comprovante?id=${h1}`, { usuario })).status, 404, `${usuario} comprovante`);
    assert.ok(!JSON.stringify(await painel(a, usuario)).includes('Hugo S. Prado'), `${usuario}: o caso não aparece em lista nenhuma`);
  }
  // A dona do caso abre e baixa.
  assert.equal((await painel(a, BEATRIZ, `?caso=${semLucia}`)).foco.caso.id, semLucia);
  assert.equal((await a.get(`/api/acordos/comprovante?id=${h1}`, { usuario: BEATRIZ })).status, 200);
});

test('entrada estranha em cada ação (lista, objeto, __proto__, texto gigante, data impossível, valor fora da lista) é 400 e nada é gravado', async (t) => {
  const a = await cena(t);
  const { C, p } = cenario(a);
  const gigante = '9'.repeat(200000);
  const tabela = [
    ['/api/acordos/registrar', { casoId: C, valor: '1.000,00', parcelas: 1, primeiroVencimento: '2027-01-10' }, [
      { casoId: [C] }, { casoId: { id: C } }, { casoId: gigante }, { casoId: '__proto__' }, { valor: { v: 1 } }, { valor: [1000] }, { valor: gigante },
      { parcelas: [2] }, { parcelas: gigante }, { primeiroVencimento: '2027-13-01' }, { primeiroVencimento: '2026-02-29' }, { primeiroVencimento: gigante },
      { primeiroVencimento: ['2027-01-10'] }, { honorariosPct: { v: 30 } }, { honorariosPct: [30] }, { honorariosPct: gigante },
    ]],
    ['/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }, [
      { id: [p.a2] }, { id: { id: p.a2 } }, { id: -p.a2 }, { id: gigante }, { id: '1e3' }, { pagoEm: '2026-11-31' }, { pagoEm: gigante }, { valorPago: { v: 1 } }, { valorPago: gigante },
    ]],
    ['/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }, [
      { id: [p.b1] }, { id: 0 }, { repasseEm: '2026-12-32' }, { repasseEm: gigante }, { valor: [2100] }, { comprovante: [COMPROVANTE] }, { comprovante: 'pix.pdf' }, { comprovante: null },
    ]],
    ['/api/acordos/avisar', { id: p.a2 }, [{ id: [p.a2] }, { id: {} }, { id: null }, { id: true }, { id: gigante }, { id: `${p.a2} ` + 'x' }]],
    ['/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' }, [
      { mes: ['2026-12'] }, { mes: gigante }, { mes: '2026-00' }, { papel: ['advogado'] }, { papel: 'constructor' }, { papel: '__proto__' }, { papel: 'toString' },
      { papel: 'Advogado' }, { pessoaId: ['907'] }, { pessoaId: -907 }, { pessoaId: gigante }, { vence: '2027-02-29' }, { vence: gigante },
    ]],
  ];
  const antes = foto(a);
  for (const [caminho, certo, ruins] of tabela) {
    for (const ruim of ruins) {
      const r = await a.post(caminho, { ...certo, ...ruim }, { usuario: FINANCEIRO });
      assert.equal(r.status, 400, `${caminho} ${JSON.stringify(ruim).slice(0, 80)}: ${JSON.stringify(r.corpo).slice(0, 120)}`);
    }
  }
  // "__proto__" como chave do JSON cru vira propriedade comum, não protótipo: o pedido continua sem caso.
  const cru = `{"__proto__": {"casoId": ${C}, "valor": "1.000,00", "parcelas": 1, "primeiroVencimento": "2027-01-10"}}`;
  const r = await a.pedir('POST', '/api/acordos/registrar', { usuario: FINANCEIRO, corpo: cru });
  assert.deepEqual([r.status, r.corpo.erro], [400, 'Caso: identificador inválido.']);
  for (const corpo of ['null', '[]', '"texto"', '42']) assert.equal((await a.pedir('POST', '/api/acordos/avisar', { usuario: FINANCEIRO, corpo })).status, 400, corpo);
  assert.equal(foto(a), antes);
});

test('comprovante do repasse: PDF falso, base64 inválido, nome que não é PDF e arquivo grande são recusados; o nome baixado sai limpo', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const ruins = [
    [{ nome: 'pix.pdf', base64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') }, 400],
    [{ nome: 'pix.pdf', base64: 'isto não é base64 !!' }, 400],
    [{ nome: 'pix.exe', base64: PDF.toString('base64') }, 400],
    [{ nome: 'pix.pdf', base64: '' }, 400],
    [{ nome: 'pix.pdf' }, 400],
    [{ nome: ['pix.pdf'], base64: PDF.toString('base64') }, 400],
    [{ nome: 'pix.pdf', base64: Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024 + 1)]).toString('base64') }, 413],
  ];
  const antes = foto(a);
  for (const [comprovante, status] of ruins) {
    const r = await a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante }, { usuario: FINANCEIRO });
    assert.equal(r.status, status, `${JSON.stringify(comprovante.nome)}: ${JSON.stringify(r.corpo).slice(0, 120)}`);
  }
  assert.equal(foto(a), antes);
  assert.equal(etapaDe(a, p.b1), a.f.etapa('Faturas', 'Recebida · aguardando repasse'));
  // Nome hostil: o arquivo entra com nome limpo e o download não quebra o cabeçalho.
  const hostil = { nome: '"><img src=x onerror=alert(1)>\r\nX-Mal: 1.pdf', base64: PDF.toString('base64') };
  assert.equal((await a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: hostil }, { usuario: FINANCEIRO })).status, 200);
  const b = await a.get(`/api/acordos/comprovante?id=${p.b1}`, { usuario: FINANCEIRO });
  assert.equal(b.status, 200);
  assert.match(String(b.cabecalhos['content-disposition']), /^attachment; filename="[^"\\<>\r\n]*\.pdf"; filename\*=UTF-8''[^\s"<>]*\.pdf$/);
  assert.equal(b.cabecalhos['x-mal'], undefined);
  assert.ok(b.bytes.equals(PDF));
});

test('GET não grava nada: painel (mês, caso, "proprios") e download do comprovante não escrevem no Bitrix24 nem no banco', async (t) => {
  const a = await cena(t);
  const { A, p } = cenario(a);
  assert.equal((await a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }, { usuario: FINANCEIRO })).status, 200);
  const antes = foto(a), arquivos = a.f.arquivos.size, pastas = a.f.pastas.size;
  await painel(a);
  await painel(a, FINANCEIRO, `?caso=${A}`);
  await painel(a, FINANCEIRO, '?mes=2026-11');
  await painel(a, RENATA);
  await painel(a, COMERCIAL);
  for (const usuario of [FINANCEIRO, COORD_ADM, COMERCIAL]) assert.equal((await a.get(`/api/acordos/comprovante?id=${p.b1}`, { usuario })).status, 200);
  assert.equal(foto(a), antes);
  assert.deepEqual([a.f.arquivos.size, a.f.pastas.size], [arquivos, pastas]);
});

test('Bitrix24 fora do ar: o painel responde 502 com mensagem clara; recebimento e repasse que falham não gravam pela metade', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  a.f.falhar('crm.deal.list', 3);
  const r = await calado(() => a.get('/api/acordos/painel', { usuario: FINANCEIRO }));
  assert.deepEqual([r.status, r.corpo.erro], [502, 'O Bitrix24 não respondeu. Tente de novo em instantes.']);
  assert.equal((await painel(a)).indicadores.atrasadas, 1, 'de volta o Bitrix24, o painel volta');
  // Recebimento: a gravação no Bitrix24 falha → a parcela continua vencida, sem auditoria nem histórico.
  const eventos = a.db.get('SELECT COUNT(*) AS n FROM eventos').n;
  a.f.falhar('crm.deal.update', 1);
  const r2 = await calado(() => a.post('/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }, { usuario: FINANCEIRO }));
  assert.equal(r2.status, 502);
  assert.equal(etapaDe(a, p.a2), a.f.etapa('Faturas', 'Vencida'));
  // Repasse: o comprovante sobe, a mudança de etapa falha → nada em anexos e a parcela segue aguardando o repasse.
  a.f.falhar('crm.deal.update', 1);
  const r3 = await calado(() => a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }, { usuario: FINANCEIRO }));
  assert.equal(r3.status, 502);
  assert.equal(etapaDe(a, p.b1), a.f.etapa('Faturas', 'Recebida · aguardando repasse'));
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM anexos').n, 0);
  assert.deepEqual(auditoriaDe(a, 'faturas.receber').concat(auditoriaDe(a, 'faturas.repassar')), []);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM eventos').n, eventos);
  // E a nova tentativa passa.
  assert.equal((await a.post('/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }, { usuario: FINANCEIRO })).status, 200);
});

test('virada do dia em Brasília: às 23h30 do dia 14 (já 15 em UTC) "hoje" é 14, o dia 15 ainda não vale e o aviso diário vira à meia-noite de Brasília', async (t) => {
  let agora = '2026-12-15T02:30:00.000Z';
  const a = await cena(t, { relogio: () => new Date(agora) });
  const { p } = cenario(a);
  const d = await painel(a);
  assert.deepEqual([d.hoje, d.calendario.find((x) => x.id === p.a2).diasAtraso], ['2026-12-14', 4]);
  const r = await a.post('/api/acordos/receber', { id: p.a2, pagoEm: '2026-12-15', valorPago: '3.000,00' }, { usuario: FINANCEIRO });
  assert.deepEqual([r.status, r.corpo.erro], [400, 'Recebido em: a data ainda não chegou.']);
  assert.equal((await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario: FINANCEIRO })).status, 200);
  agora = '2026-12-15T02:59:00.000Z';                                     // 23h59 em Brasília: ainda o mesmo dia
  assert.equal((await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario: FINANCEIRO })).status, 409);
  agora = '2026-12-15T03:01:00.000Z';                                     // 00h01 do dia 15 em Brasília
  assert.equal((await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario: FINANCEIRO })).status, 200);
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM avisos WHERE alvo = '907'").n, 2);
});

// ---------- o que cada um vê ----------

test('painel do financeiro: indicadores, calendário do mês, acordos, remuneração e repasses com as contas certas', async (t) => {
  const a = await cena(t);
  const { A, B, C, D, p } = cenario(a);
  const d = await painel(a);
  assert.deepEqual([d.mes, d.mesAtual, d.mesAnterior, d.mesSeguinte, d.hoje, d.proprios], ['2026-12', '2026-12', '2026-11', '2027-01', HOJE, false]);
  assert.deepEqual(d.pode, { registrar: true, receber: true, repassar: true, avisar: true, lancar: true });
  // aReceber: abertas que vencem no mês (A 2/4 e B 2/2); repasse e honorários: recebidas no mês (B 1/2 e D 1/1).
  assert.deepEqual(d.indicadores, { acordosAtivos: 2, aReceber: 6000, repasse: 8400, honorarios: 3600, atrasadas: 1 });
  assert.deepEqual(d.calendario.map((x) => [x.id, x.situacao]), [[p.d1, 'paga'], [p.b1, 'aguardando_repasse'], [p.a2, 'vencida'], [p.b2, 'a_vencer']]);
  const a2 = d.calendario.find((x) => x.id === p.a2);
  assert.deepEqual([a2.cliente, a2.reclamada, a2.parcela, a2.valor, a2.honorarios, a2.repasse, a2.diasAtraso, a2.acordo], ['Ana P. Souza', 'Padaria Pão Quente Ltda.', '2/4', 3000, 900, 2100, 4, { valor: 12000, parcelas: 4, perc: 30 }]);
  const b1 = d.calendario.find((x) => x.id === p.b1);
  assert.deepEqual([b1.recebidoEm, b1.prazoRepasse, b1.repasseAtrasado, b1.repasse], ['2026-12-05', '2026-12-10', 4, 2100]);
  assert.deepEqual(d.acordos.map((x) => [x.casoId, x.situacao, `${x.recebidas}/${x.parcelas}`, x.proxima && x.proxima.id]), [[A, 'atrasado', '1/4', p.a2], [B, 'repasse', '1/2', p.b2], [D, 'quitado', '1/1', null]]);
  assert.deepEqual(d.remuneracao.linhas.map((l) => [l.papel, l.pessoaId, l.nome, l.rotulo, l.base, l.pct, l.valor, l.validar]), [
    ['advogado', '905', 'Dra. Beatriz Lopes', 'advogada', 900, 20, 180, true],
    ['advogado', '907', 'Dra. Renata Moura', 'advogada', 2700, 20, 540, true],
    ['comercial', '906', 'Lúcia Andrade', 'comercial', 3600, 10, 360, true],
  ]);
  assert.deepEqual([d.remuneracao.base, d.remuneracao.escritorio], [3600, 2520]);
  assert.deepEqual(d.repasses.pendentes.map((x) => x.id), [p.b1]);
  assert.deepEqual(d.repasses.feitos.map((x) => x.id), [p.d1]);
  assert.deepEqual(d.casosSemAcordo.map((x) => x.id), [C]);
  assert.ok(!JSON.stringify(d).includes(String(p.cancelada)), 'parcela cancelada fica de fora');
  // Mês anterior: só o que venceu e foi recebido em novembro.
  const nov = await painel(a, FINANCEIRO, '?mes=2026-11');
  assert.deepEqual(nov.calendario.map((x) => x.id), [p.a1]);
  assert.deepEqual([nov.indicadores.honorarios, nov.indicadores.repasse, nov.indicadores.aReceber], [900, 2100, 0]);
});

test('parâmetros do escritório: sem nada gravado vale o padrão e o percentual vem marcado para validar; gravado, vale o do escritório', async (t) => {
  const a = await cena(t);
  cenario(a);
  let d = await painel(a);
  assert.deepEqual([d.parametros.honorariosPct, d.parametros.honorariosDefinido, d.parametros.remAdvogadaDefinido, d.parametros.repasseDias], [30, false, false, 5]);
  for (const [k, v] of [['rem_advogada_pct', 25], ['rem_comercial_pct', 5], ['repasse_dias', 3], ['honorarios_pct', 35]]) a.db.ins('config', { k, v: JSON.stringify(v) });
  d = await painel(a);
  assert.deepEqual([d.parametros.honorariosPct, d.parametros.honorariosDefinido, d.parametros.remAdvogadaPct, d.parametros.remComercialPct], [35, true, 25, 5]);
  assert.deepEqual(d.remuneracao.linhas.map((l) => [l.nome, l.pct, l.valor, l.validar]), [['Dra. Beatriz Lopes', 25, 225, false], ['Dra. Renata Moura', 25, 675, false], ['Lúcia Andrade', 5, 180, true]]);
  assert.equal(d.calendario.find((x) => x.situacao === 'aguardando_repasse').prazoRepasse, '2026-12-08');
});

test('parâmetros do escritório: valor gravado fora do formato não conta como definido — vale o padrão e o percentual continua para validar', async (t) => {
  const a = await cena(t);
  cenario(a);
  // Percentual acima de 100, texto no lugar do número e dias quebrados: nada disso vale (D.paramDefinido). O comercial gravado certo vale.
  for (const [k, v] of [['honorarios_pct', 150], ['rem_advogada_pct', 'vinte'], ['rem_comercial_pct', 5], ['repasse_dias', 2.5]]) a.db.ins('config', { k, v: JSON.stringify(v) });
  const P = (await painel(a)).parametros;
  assert.deepEqual([P.honorariosPct, P.honorariosDefinido, P.remAdvogadaPct, P.remAdvogadaDefinido, P.remComercialPct, P.remComercialDefinido, P.repasseDias, P.repasseDefinido], [30, false, 20, false, 5, true, 5, false]);
  const d = await painel(a);
  assert.deepEqual(d.remuneracao.linhas.map((l) => [l.nome, l.pct, l.valor, l.definido, l.validar]), [['Dra. Beatriz Lopes', 20, 180, false, true], ['Dra. Renata Moura', 20, 540, false, true], ['Lúcia Andrade', 5, 180, true, true]]);
  assert.equal(d.calendario.find((x) => x.situacao === 'aguardando_repasse').prazoRepasse, '2026-12-10');
});

test('advogada vê só os casos dela e só a própria remuneração', async (t) => {
  const a = await cena(t);
  const { A, B, D, p } = cenario(a);
  const renata = await painel(a, RENATA);
  assert.equal(renata.proprios, true);
  assert.deepEqual(renata.pode, { registrar: false, receber: false, repassar: false, avisar: false, lancar: false });
  assert.deepEqual(renata.acordos.map((x) => x.casoId).sort(), [A, D].sort());
  assert.ok(!renata.calendario.some((x) => x.casoId === B));
  assert.deepEqual(renata.remuneracao.linhas.map((l) => [l.pessoaId, l.valor]), [['907', 540]]);
  assert.equal(renata.remuneracao.escritorio, null);
  assert.deepEqual(renata.repasses.pendentes, []);
  assert.deepEqual(renata.indicadores, { acordosAtivos: 1, aReceber: 3000, repasse: 6300, honorarios: 2700, atrasadas: 1 });
  const beatriz = await painel(a, BEATRIZ);
  assert.deepEqual(beatriz.acordos.map((x) => x.casoId), [B]);
  assert.deepEqual(beatriz.remuneracao.linhas.map((l) => [l.pessoaId, l.valor]), [['905', 180]]);
  // O caso e o comprovante de outra advogada não existem para ela.
  assert.equal((await a.get(`/api/acordos/painel?caso=${A}`, { usuario: BEATRIZ })).status, 404);
  assert.equal((await a.get(`/api/acordos/comprovante?id=${p.a1}`, { usuario: BEATRIZ })).status, 404);
});

test('comercial vê os casos em que é o comercial e só a própria remuneração', async (t) => {
  const a = await cena(t);
  const { A, B, D } = cenario(a);
  const outro = caso(a, { cliente: 'Elias R. Prado', comercial: null, acordo: [3000, 1, 30] });
  parcela(a, outro, { p: 1, de: 1, valor: 3000, vence: '2026-12-02', pago: '2026-12-02' });
  const d = await painel(a, COMERCIAL);
  assert.deepEqual(d.acordos.map((x) => x.casoId).sort(), [A, B, D].sort());
  assert.deepEqual(d.remuneracao.linhas.map((l) => [l.papel, l.pessoaId, l.base, l.valor]), [['comercial', '906', 3600, 360]]);
  assert.equal(d.remuneracao.escritorio, null);
});

test('foco num caso (?caso=): as parcelas do acordo; caso sem acordo diz se pode registrar; id ruim é 400 e caso de fora é 404', async (t) => {
  const a = await cena(t);
  const { A, C } = cenario(a);
  const d = await painel(a, FINANCEIRO, `?caso=${A}`);
  assert.equal(d.foco.caso.id, A);
  assert.deepEqual(d.foco.parcelas.map((x) => x.parcela), ['1/4', '2/4', '3/4', '4/4']);
  assert.equal(d.foco.podeRegistrar, false);
  const semAcordo = await painel(a, FINANCEIRO, `?caso=${C}`);
  assert.deepEqual([semAcordo.foco.acordo, semAcordo.foco.parcelas, semAcordo.foco.podeRegistrar], [null, [], true]);
  assert.equal((await painel(a, COORD_ADM, `?caso=${C}`)).foco.podeRegistrar, false);
  const indicacao = a.f.novo('Indicações', 'Aguardando anuência do cliente', { TITLE: 'Outro funil' });
  for (const [q, status] of [['?caso=abc', 400], ['?caso=0', 400], ['?caso=-3', 400], ['?caso=999999', 404], [`?caso=${indicacao}`, 404]]) {
    assert.equal((await a.get(`/api/acordos/painel${q}`, { usuario: FINANCEIRO })).status, status, q);
  }
});

test('painel: mês fora do formato é 400', async (t) => {
  const a = await cena(t);
  for (const mes of ['2026-13', '2026-1', '12-2026', 'dezembro', '1999-12', '2026-12-01']) {
    assert.equal((await a.get(`/api/acordos/painel?mes=${encodeURIComponent(mes)}`, { usuario: FINANCEIRO })).status, 400, mes);
  }
});

test('modo real sem nenhum dado: painel vazio, com zeros e listas vazias (nada inventado)', async (t) => {
  const a = await cena(t);
  const d = await painel(a, DIRETOR);
  assert.deepEqual(d.indicadores, { acordosAtivos: 0, aReceber: 0, repasse: 0, honorarios: 0, atrasadas: 0 });
  assert.deepEqual([d.calendario, d.acordos, d.remuneracao.linhas, d.repasses.pendentes, d.repasses.feitos, d.casosSemAcordo, d.foco], [[], [], [], [], [], [], null]);
  assert.deepEqual([d.remuneracao.base, d.remuneracao.escritorio], [0, 0]);
});

test('o painel não faz mais pedidos ao Bitrix24 com o dobro de acordos (tudo em lote)', async (t) => {
  const a = await cena(t);
  const lote = (n, de) => {
    for (let i = 0; i < n; i++) {
      const k = caso(a, { cliente: `Cliente ${de + i} Teste`, reclamada: `Empresa ${de + i} Ltda.`, acordo: [6000, 2, 30], advogado: i % 2 ? RENATA : BEATRIZ });
      parcela(a, k, { p: 1, de: 2, valor: 3000, vence: '2026-12-03', pago: '2026-12-03' });
      parcela(a, k, { p: 2, de: 2, valor: 3000, vence: '2027-01-03' });
    }
  };
  const contar = async (usuario) => { const antes = a.f.chamadas.length; await painel(a, usuario); return a.f.chamadas.slice(antes).map((c) => c.metodo).sort(); };
  lote(6, 0);
  await painel(a);                                                 // aquece o dicionário e os usuários, guardados por minutos
  const poucos = await contar(FINANCEIRO), poucosRenata = await contar(RENATA);
  lote(6, 100);
  assert.deepEqual(await contar(FINANCEIRO), poucos);
  assert.deepEqual(await contar(RENATA), poucosRenata);
  assert.equal((await painel(a)).acordos.length, 12);
});

// ---------- registrar acordo ----------

test('registrar acordo: grava o acordo no caso e cria as N parcelas mensais, com a sobra dos centavos na última', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  const r = await a.post('/api/acordos/registrar', { casoId: C, valor: '10.000,00', parcelas: '3', primeiroVencimento: '2027-01-31', honorariosPct: '30' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.parcelas.length, 3);
  const k = bruto(a, C);
  assert.deepEqual([k[dx('ACVALOR')], Number(k[dx('ACPARC')]), Number(k[dx('ACPERC')])], ['10000|BRL', 3, 30]);
  const fs = r.corpo.parcelas.map((id) => bruto(a, id));
  assert.deepEqual(fs.map((f) => [f.TITLE, Number(f.OPPORTUNITY), f[dx('PARCELA')], String(f[dx('VENCE')]).slice(0, 10), f[dx('HONOR')], Number(f[dx('CASO')]), f[dx('COMPET')]]), [
    ['Parcela 1/3 · Carla M. Dutra × Hotel Serra Azul', 3333.33, '1/3', '2027-01-31', '1000|BRL', C, '2027-01'],
    ['Parcela 2/3 · Carla M. Dutra × Hotel Serra Azul', 3333.33, '2/3', '2027-02-28', '1000|BRL', C, '2027-02'],
    ['Parcela 3/3 · Carla M. Dutra × Hotel Serra Azul', 3333.34, '3/3', '2027-03-31', '1000|BRL', C, '2027-03'],
  ]);
  for (const f of fs) assert.equal(f.STAGE_ID, a.f.etapa('Faturas', 'A vencer'));
  assert.equal(fs[0][dx('FATTIPO')], a.f.lista('FATTIPO', 'Parcela de acordo'));
  const aud = auditoriaDe(a, 'acordos.registrar');
  assert.deepEqual(aud.map((l) => [l.quem_id, l.alvo, l.detalhe.valor, l.detalhe.parcelas, l.detalhe.perc]), [['904', `caso:${C}`, 10000, 3, 30]]);
  assert.ok(a.db.get("SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND titulo = 'Acordo registrado'", C).n === 1);
  const d = await painel(a, FINANCEIRO, `?caso=${C}`);
  assert.deepEqual([d.foco.acordo.valor, d.foco.acordo.parcelas, d.foco.acordo.perc, d.foco.parcelas.length], [10000, 3, 30, 3]);
  assert.ok(!d.casosSemAcordo.some((x) => x.id === C));
  // Segundo registro no mesmo caso: recusado, sem gravar.
  const antes = foto(a);
  const de2 = await a.post('/api/acordos/registrar', { casoId: C, valor: '5.000,00', parcelas: 1, primeiroVencimento: '2027-01-31' }, { usuario: DIRETOR });
  assert.equal(de2.status, 409);
  assert.equal(foto(a), antes);
});

test('parcela de acordo é do cliente: no caso que veio de parceira, as faturas não levam a empresa (não aparecem no Portal dela)', async (t) => {
  const a = await cena(t);
  const parceira = a.empresas['Revisa Mais Consultoria'];
  const k = a.f.novo('Trabalhista', ATIVO, { TITLE: 'Ana P. Souza × Padaria', COMPANY_ID: parceira, CONTACT_ID: a.f.contato({ nome: 'Ana P. Souza' }), RECLAMADA: 'Padaria Pão Quente Ltda.', ADVOGADO: String(RENATA), COMERCIAL: String(COMERCIAL) });
  const r = await a.post('/api/acordos/registrar', { casoId: k, valor: '6.000,00', parcelas: 2, primeiroVencimento: '2027-01-10', honorariosPct: 30 }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(Number(bruto(a, k).COMPANY_ID), parceira);
  assert.equal(r.corpo.parcelas.length, 2);
  for (const id of r.corpo.parcelas) assert.ok(!Number(bruto(a, id).COMPANY_ID), `fatura ${id} ficou com a empresa ${bruto(a, id).COMPANY_ID}`);
});

test('registrar acordo sem percentual usa o padrão do escritório (Parâmetros); parcela única', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  a.db.ins('config', { k: 'honorarios_pct', v: JSON.stringify(25) });
  const r = await a.post('/api/acordos/registrar', { casoId: C, valor: 'R$ 8.000', parcelas: 1, primeiroVencimento: '2026-12-20' }, { usuario: DIRETOR });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const f = bruto(a, r.corpo.parcelas[0]);
  assert.deepEqual([Number(f.OPPORTUNITY), f[dx('HONOR')], f[dx('PARCELA')]], [8000, '2000|BRL', '1/1']);
  assert.equal(Number(bruto(a, C)[dx('ACPERC')]), 25);
});

test('registrar acordo: entrada inválida é 400 e nada é gravado', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  const certo = { casoId: C, valor: '1.000,00', parcelas: 2, primeiroVencimento: '2027-01-10', honorariosPct: 30 };
  const antes = foto(a);
  const ruins = [
    { casoId: 'abc' }, { casoId: 0 }, { casoId: -1 }, { casoId: 1.5 }, { casoId: null },
    { valor: '' }, { valor: 'mil' }, { valor: '0' }, { valor: '-5' }, { valor: 2e9 }, { valor: '1.000,001' }, { valor: [] },
    { parcelas: 0 }, { parcelas: 121 }, { parcelas: 'dez' }, { parcelas: 2.5 }, { parcelas: '' },
    { primeiroVencimento: '2027-02-30' }, { primeiroVencimento: '' }, { primeiroVencimento: '10/01/2027' }, { primeiroVencimento: 20270110 },
    { honorariosPct: 0 }, { honorariosPct: 101 }, { honorariosPct: 'trinta' }, { honorariosPct: -3 },
    { valor: '0,01', parcelas: 3 },
  ];
  for (const ruim of ruins) {
    const r = await a.post('/api/acordos/registrar', { ...certo, ...ruim }, { usuario: FINANCEIRO });
    assert.equal(r.status, 400, JSON.stringify(ruim));
  }
  // Dinheiro lido por D.reais: só espaços é valor não informado; negativo e acima de R$ 1 bilhão são valor inválido.
  for (const [valor, msg] of [['   ', 'Valor do acordo: informe o valor.'], [-5, 'Valor do acordo: valor inválido.'], ['1.000.000.000,01', 'Valor do acordo: valor inválido.'], ['R$ 2.000.000.000', 'Valor do acordo: valor inválido.']]) {
    const r = await a.post('/api/acordos/registrar', { ...certo, valor }, { usuario: FINANCEIRO });
    assert.deepEqual([r.status, r.corpo.erro], [400, msg], JSON.stringify(valor));
  }
  for (const [valorPago, msg] of [['  ', 'Valor recebido: informe o valor.'], ['1.000.000.000,01', 'Valor recebido: valor inválido.']]) {
    const r = await a.post('/api/acordos/receber', { id: 1, valorPago }, { usuario: FINANCEIRO });
    assert.deepEqual([r.status, r.corpo.erro], [400, msg], JSON.stringify(valorPago));
  }
  assert.equal(foto(a), antes);
});

// O CRM é um processo só: expressão de custo quadrático sobre texto sem limite (o corpo aceita até 256 KB; o campo do Bitrix24,
// o que alguém gravar lá) para todo mundo enquanto roda.
test('percentual enorme é 400 na hora, sem travar o servidor; "27,5 %" continua valendo', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  const certo = { casoId: C, valor: '1.000,00', parcelas: 2, primeiroVencimento: '2027-01-10' };
  const antes = foto(a);
  for (const honorariosPct of [`1${' '.repeat(100000)}1`, `1${'\t'.repeat(100000)}x`, `30${' '.repeat(100000)}%`]) {
    const t0 = Date.now();
    const r = await a.post('/api/acordos/registrar', { ...certo, honorariosPct }, { usuario: FINANCEIRO });
    const ms = Date.now() - t0;
    assert.deepEqual([r.status, r.corpo.erro], [400, 'Honorários: informe um percentual de 0,01 a 100.'], JSON.stringify(honorariosPct.slice(-3)));
    assert.ok(ms < 2000, `o percentual de ${honorariosPct.length} caracteres levou ${ms} ms`);
  }
  assert.equal(foto(a), antes);
  const r = await a.post('/api/acordos/registrar', { ...certo, honorariosPct: ' 27,5 % ' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(Number(bruto(a, C)[dx('ACPERC')]), 27.5);
});

test('reclamada enorme gravada no Bitrix24 não trava o registro: o sufixo societário sai em tempo linear', async (t) => {
  const a = await cena(t);
  const longo = caso(a, { cliente: 'Eva R. Lima', reclamada: `Comércio Alfa${', '.repeat(40000)}x` });
  const t0 = Date.now();
  const r = await a.post('/api/acordos/registrar', { casoId: longo, valor: '1.000,00', parcelas: 1, primeiroVencimento: '2027-01-10', honorariosPct: 30 }, { usuario: FINANCEIRO });
  const ms = Date.now() - t0;
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.ok(ms < 2000, `levou ${ms} ms`);
  assert.equal(bruto(a, r.corpo.parcelas[0]).TITLE, `Parcela 1/1 · Eva R. Lima × Comércio Alfa${', '.repeat(40000)}x`.slice(0, 200));
});

test('registrar acordo recusa caso fora do processo ativo, caso que já tem acordo ou parcelas, e caso que não existe', async (t) => {
  const a = await cena(t);
  const { A, D } = cenario(a);
  const semValor = caso(a, { cliente: 'Fábio G. Rocha' });
  parcela(a, semValor, { p: 1, de: 1, valor: 1000, vence: '2027-01-10' });          // parcela lançada à mão, sem o acordo no caso
  const pasta = caso(a, { cliente: 'Gabi H. Lins', etapa: 'Pasta com a advogada' });
  const indicacao = a.f.novo('Indicações', 'Aguardando anuência do cliente', { TITLE: 'Outro funil' });
  const corpo = { valor: '1.000,00', parcelas: 1, primeiroVencimento: '2027-01-10' };
  const antes = foto(a);
  for (const [casoId, status] of [[A, 409], [D, 409], [semValor, 409], [pasta, 409], [indicacao, 404], [987654, 404]]) {
    const r = await a.post('/api/acordos/registrar', { ...corpo, casoId }, { usuario: FINANCEIRO });
    assert.equal(r.status, status, `${casoId}: ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes);
});

test('registrar acordo: parcela que falha no Bitrix24 desfaz o que foi lançado e a mensagem diz quais parcelas foram criadas', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  // Falha só na segunda criação de negócio (o Bitrix24 de mentira aceita qualquer RegExp em f.falhar).
  class NaSegunda extends RegExp {
    constructor() { super('^crm\\.deal\\.add$'); this.vistas = 0; }
    test(s) { if (!super.test(s)) return false; this.vistas += 1; return this.vistas === 2; }
  }
  a.f.falhar(new NaSegunda(), 1);
  const r = await calado(() => a.post('/api/acordos/registrar', { casoId: C, valor: '9.000,00', parcelas: 3, primeiroVencimento: '2027-01-10' }, { usuario: FINANCEIRO }));
  assert.equal(r.status, 502);
  assert.match(r.corpo.erro, /parcela 2\/3 não foi lançada/);
  assert.match(r.corpo.erro, /\(1\/3\) foram canceladas/);
  assert.match(r.corpo.erro, /O acordo não ficou registrado/);
  const k = bruto(a, C);
  assert.ok(!k[dx('ACVALOR')] && !k[dx('ACPARC')], 'o acordo sai do caso');
  const lancadas = [...a.f.negocios.values()].filter((d) => Number(d[dx('CASO')]) === C);
  assert.deepEqual(lancadas.map((d) => [d[dx('PARCELA')], d.STAGE_ID]), [['1/3', a.f.etapa('Faturas', 'Cancelada')]]);
  const aud = auditoriaDe(a, 'acordos.registrar');
  assert.deepEqual([aud.length, aud[0].detalhe.interrompido, aud[0].detalhe.parcelaQueFalhou, aud[0].detalhe.naoCanceladas], [1, true, '2/3', []]);
  // Tentando de novo, o acordo entra inteiro.
  const deNovo = await a.post('/api/acordos/registrar', { casoId: C, valor: '9.000,00', parcelas: 3, primeiroVencimento: '2027-01-10' }, { usuario: FINANCEIRO });
  assert.equal(deNovo.status, 200, JSON.stringify(deNovo.corpo));
  const d = await painel(a, FINANCEIRO, `?caso=${C}`);
  assert.deepEqual(d.foco.parcelas.map((x) => x.parcela), ['1/3', '2/3', '3/3']);
});

test('dois registros ao mesmo tempo no mesmo caso: só um passa', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  const corpo = { casoId: C, valor: '4.000,00', parcelas: 2, primeiroVencimento: '2027-01-10' };
  const rs = await Promise.all([a.post('/api/acordos/registrar', corpo, { usuario: FINANCEIRO }), a.post('/api/acordos/registrar', corpo, { usuario: DIRETOR })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  assert.equal([...a.f.negocios.values()].filter((d) => Number(d[dx('CASO')]) === C).length, 2);
});

// ---------- receber, repassar, comprovante ----------

test('registrar recebimento: a parcela fica aguardando o repasse; valor em reais como a tela manda', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const r = await a.post('/api/acordos/receber', { id: p.a2, pagoEm: '2026-12-14', valorPago: '3.000,00' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Recebida · aguardando repasse');
  const f = bruto(a, p.a2);
  assert.deepEqual([f.STAGE_ID, f[dx('VLPAGO')], String(f[dx('RECEBEM')]).slice(0, 10)], [a.f.etapa('Faturas', 'Recebida · aguardando repasse'), '3000|BRL', HOJE]);
  const d = await painel(a);
  assert.equal(d.indicadores.atrasadas, 0);
  assert.ok(d.repasses.pendentes.some((x) => x.id === p.a2 && x.prazoRepasse === '2026-12-19'));
  const antes = foto(a);
  assert.equal((await a.post('/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }, { usuario: FINANCEIRO })).status, 409);
  assert.equal(foto(a), antes);
});

test('registrar recebimento: entrada inválida, parcela de fora ou que não é de acordo são recusadas sem gravar', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const pacote = a.f.novo('Faturas', 'Vencida', { TITLE: 'Pacote mensal', OPPORTUNITY: 500, CURRENCY_ID: 'BRL', FATTIPO: 'Pacote mensal', VENCE: '2026-12-01', COMPET: '2026-12' });
  const antes = foto(a);
  const casos = [
    [{ id: 'x', valorPago: '100,00' }, 400], [{ id: p.a2, valorPago: 'cem' }, 400], [{ id: p.a2, valorPago: '0,00' }, 400],
    [{ id: p.a2, valorPago: '100,00', pagoEm: '2026-12-15' }, 400], [{ id: p.a2, valorPago: '100,00', pagoEm: '2026-02-31' }, 400],
    [{ id: pacote, valorPago: '500,00' }, 404], [{ id: 987654, valorPago: '100,00' }, 404],
  ];
  for (const [corpo, status] of casos) assert.equal((await a.post('/api/acordos/receber', corpo, { usuario: FINANCEIRO })).status, status, JSON.stringify(corpo));
  assert.equal(foto(a), antes);
});

test('registrar repasse com comprovante em PDF: parcela paga, comprovante no Drive e em anexos; o download sai pela rota do módulo', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const antes = foto(a);
  for (const corpo of [{ id: p.b1, valor: '2.100,00' }, { id: p.b1, valor: '2.100,00', comprovante: { nome: 'foto.jpg', base64: Buffer.from('GIF89a').toString('base64') } }, { id: p.b1, valor: '9.999,00', comprovante: COMPROVANTE }, { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE, repasseEm: '2026-12-04' }]) {
    assert.equal((await a.post('/api/acordos/repassar', corpo, { usuario: FINANCEIRO })).status, 400, JSON.stringify(corpo).slice(0, 80));
  }
  assert.equal(foto(a), antes);
  const r = await a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', repasseEm: HOJE, comprovante: COMPROVANTE }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Paga');
  const f = bruto(a, p.b1);
  assert.deepEqual([f.STAGE_ID, f[dx('REPVALOR')], String(f[dx('REPEM')]).slice(0, 10)], [a.f.etapa('Faturas', 'Paga'), '2100|BRL', HOJE]);
  assert.deepEqual(a.db.all('SELECT tipo, negocio_id FROM anexos'), [{ tipo: 'comprovante_repasse', negocio_id: p.b1 }]);
  const d = await painel(a);
  const feito = d.repasses.feitos.find((x) => x.id === p.b1);
  assert.deepEqual([feito.comprovante, feito.repasseEm], [true, HOJE]);
  // Download: quem vê a parcela no módulo baixa, mesmo sem o módulo de faturas (coordenação técnica, advogada e comercial do caso).
  for (const usuario of [FINANCEIRO, COORD_TEC, BEATRIZ, COMERCIAL]) {
    const b = await a.get(`/api/acordos/comprovante?id=${p.b1}`, { usuario });
    assert.equal(b.status, 200, `${usuario}`);
    assert.match(String(b.cabecalhos['content-type']), /application\/pdf/);
    assert.ok(b.bytes.equals(PDF));
  }
  assert.equal((await a.get(`/api/acordos/comprovante?id=${p.b1}`, { usuario: RENATA })).status, 404);
  assert.equal((await a.get(`/api/acordos/comprovante?id=${p.a3}`, { usuario: FINANCEIRO })).status, 404);
  assert.equal((await a.get('/api/acordos/comprovante?id=abc', { usuario: FINANCEIRO })).status, 400);
});

// ---------- aviso à advogada ----------

test('avisar a advogada da parcela atrasada: aviso em "Meus prazos", histórico do caso e auditoria; uma vez por dia', async (t) => {
  const a = await cena(t);
  const { A, p } = cenario(a);
  const r = await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const aviso = a.db.get('SELECT autor_id, alvo, texto, ativo FROM avisos');
  assert.deepEqual([aviso.autor_id, aviso.alvo, aviso.ativo], ['904', '907', 1]);
  assert.match(aviso.texto, /^Parcela 2\/4 do acordo de Ana P\. Souza × Padaria Pão Quente em atraso há 4 dias \(venceu em 10\/12\/2026, R\$ 3\.000,00\)\. Avalie pedir a execução do acordo\.$/);
  assert.deepEqual(auditoriaDe(a, 'acordos.avisarAdvogada').map((l) => [l.alvo, l.detalhe.para]), [[`fatura:${p.a2}`, '907']]);
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND tipo = 'coordenador'", A).n, 1);
  const d = await painel(a);
  assert.ok(d.calendario.find((x) => x.id === p.a2).avisadaEm);
  const antes = foto(a);
  assert.equal((await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario: DIRETOR })).status, 409);
  for (const id of [p.a3, p.b1, p.d1]) assert.equal((await a.post('/api/acordos/avisar', { id }, { usuario: FINANCEIRO })).status, 409, `${id}`);
  assert.equal((await a.post('/api/acordos/avisar', { id: 'um' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal(foto(a), antes);
});

test('avisar a advogada: o aviso passa pela auditoria dos avisos e, com nomes compridos, sai cortado em até 500 caracteres sem perder o pedido', async (t) => {
  const a = await cena(t, { modulos: ['acordos', 'prazos'] });
  const cliente = `Ana ${'Paula '.repeat(60)}Souza`, reclamada = `Indústria ${'Reunida '.repeat(60)}Ltda.`;
  const K = caso(a, { cliente, reclamada, acordo: [6000, 2, 30] });
  const k1 = parcela(a, K, { p: 1, de: 2, valor: 3000, vence: '2026-12-01' });
  const r = await a.post('/api/acordos/avisar', { id: k1 }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const aviso = a.db.get('SELECT id, autor_id, alvo, texto, ativo FROM avisos');
  assert.deepEqual([aviso.autor_id, aviso.alvo, aviso.ativo], ['904', '907', 1]);
  assert.ok(aviso.texto.length <= 500, `${aviso.texto.length} caracteres`);
  assert.match(aviso.texto, /^Parcela 1\/2 do acordo de Ana Paula Paula [^×]{100,}… × Indústria Reunida [^×]{100,}… em atraso há 13 dias \(venceu em 01\/12\/2026, R\$ 3\.000,00\)\. Avalie pedir a execução do acordo\.$/);
  // D.avisos.criar audita o aviso (avisos.criar); o módulo audita o motivo (acordos.avisarAdvogada), apontando o mesmo aviso.
  assert.deepEqual(auditoriaDe(a, 'avisos.criar').map((l) => [l.quem_id, l.alvo, l.detalhe.alvo, l.detalhe.texto]), [['904', `aviso:${aviso.id}`, '907', aviso.texto]]);
  assert.deepEqual(auditoriaDe(a, 'acordos.avisarAdvogada').map((l) => [l.alvo, l.detalhe.aviso, l.detalhe.para, l.detalhe.dias]), [[`fatura:${k1}`, aviso.id, '907', 13]]);
  // O aviso aparece em "Meus prazos" da advogada, inteiro, como dela.
  const meus = await a.get('/api/prazos/painel', { usuario: RENATA });
  assert.equal(meus.status, 200, JSON.stringify(meus.corpo));
  assert.deepEqual(meus.corpo.alertas.coordenacao.avisos.map((x) => [x.id, x.autor, x.paraMim, x.texto]), [[aviso.id, 'Setor financeiro', true, aviso.texto]]);
});

test('avisar a advogada: quem não tem acesso ativo ao CRM (bloqueada ou sem perfil) não recebe aviso — 409 explicado e nada é gravado', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const K = caso(a, { cliente: 'Elisa F. Prado', advogado: SEM_PERFIL, reclamada: 'Construtora Sol Ltda.', acordo: [6000, 2, 30] });
  const k1 = parcela(a, K, { p: 1, de: 2, valor: 3000, vence: '2026-12-01' });
  a.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = '907'");
  const antes = foto(a);
  for (const [id, quem] of [[p.a2, 'Dra. Renata Moura'], [k1, 'Usuário sem perfil']]) {
    const r = await a.post('/api/acordos/avisar', { id }, { usuario: FINANCEIRO });
    assert.deepEqual([r.status, r.corpo.erro], [409, `${quem} não tem acesso ativo ao CRM, e o aviso não chegaria a ninguém. Peça à coordenação que confira a advogada responsável pelo caso.`]);
  }
  assert.equal(foto(a), antes);
  // Desbloqueada, o aviso sai.
  a.db.run("UPDATE colaboradores SET ativo = 1 WHERE bitrix_id = '907'");
  assert.equal((await a.post('/api/acordos/avisar', { id: p.a2 }, { usuario: FINANCEIRO })).status, 200);
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM avisos WHERE alvo = '907'").n, 1);
});

// ---------- remuneração ----------

test('lançar remuneração como despesa: valor recalculado no servidor, categoria e favorecido certos, sem duplicar', async (t) => {
  const a = await cena(t);
  cenario(a);
  const r = await a.post('/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' }, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.valor, 540);
  const x = bruto(a, r.corpo.id);
  assert.deepEqual([x.TITLE, Number(x.OPPORTUNITY), x[dx('DESPCAT')], x[dx('FAVOREC')], x[dx('COMPET')], x[dx('DESPORIG')], String(x[dx('VENCE')]).slice(0, 10), x.STAGE_ID], [
    'Remuneração da advogada · honorários de dezembro de 2026', 540, a.f.lista('DESPCAT', 'Remuneração sobre honorários'), 'Dra. Renata Moura', '2026-12',
    '20% dos honorários de acordos recebidos em dezembro de 2026', '2027-01-05', a.f.etapa('Despesas', 'A pagar'),
  ]);
  assert.deepEqual(auditoriaDe(a, 'acordos.remuneracao').map((l) => [l.alvo, l.detalhe.valor, l.detalhe.pessoaId]), [[`despesa:${r.corpo.id}`, 540, '907']]);
  const d = await painel(a);
  assert.equal(d.remuneracao.linhas.find((l) => l.pessoaId === '907').despesa.id, r.corpo.id);
  assert.equal(d.remuneracao.linhas.find((l) => l.pessoaId === '906').despesa, null);
  const antes = foto(a);
  assert.equal((await a.post('/api/acordos/remuneracao', { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-06' }, { usuario: DIRETOR })).status, 409);
  assert.equal(foto(a), antes);
  const comercial = await a.post('/api/acordos/remuneracao', { mes: '2026-12', papel: 'comercial', pessoaId: '906', vence: '2027-01-05' }, { usuario: DIRETOR });
  assert.deepEqual([comercial.status, comercial.corpo.valor, bruto(a, comercial.corpo.id).TITLE], [200, 360, 'Remuneração do comercial · honorários de dezembro de 2026']);
});

test('remuneração já lançada e parcela recebida depois no mesmo mês: o painel mostra o que falta e só a diferença vira despesa', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const linha = async (id) => (await painel(a)).remuneracao.linhas.find((x) => x.pessoaId === id);
  const corpo = { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' };
  const r1 = await a.post('/api/acordos/remuneracao', corpo, { usuario: FINANCEIRO });
  assert.deepEqual([r1.status, r1.corpo.valor, r1.corpo.complemento], [200, 540, false]);
  let l = await linha('907');
  assert.deepEqual([l.valor, l.lancado, l.falta, l.despesa.id], [540, 540, 0, r1.corpo.id]);
  assert.deepEqual([(await linha('906')).despesa, (await linha('906')).lancado, (await linha('906')).falta], [null, 0, 360]);
  // A parcela 2/4 do caso da Dra. Renata é recebida depois do lançamento: a remuneração do mês sobe de 540 para 720.
  assert.equal((await a.post('/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }, { usuario: FINANCEIRO })).status, 200);
  l = await linha('907');
  assert.deepEqual([l.base, l.valor, l.lancado, l.falta], [3600, 720, 540, 180]);
  const r2 = await a.post('/api/acordos/remuneracao', { ...corpo, vence: '2027-01-08' }, { usuario: DIRETOR });
  assert.deepEqual([r2.status, r2.corpo.valor, r2.corpo.complemento], [200, 180, true]);
  const x = bruto(a, r2.corpo.id);
  assert.deepEqual([x.TITLE, Number(x.OPPORTUNITY), x[dx('FAVOREC')], x[dx('DESPCAT')], x[dx('DESPORIG')]], [
    'Remuneração da advogada · honorários de dezembro de 2026 · complemento', 180, 'Dra. Renata Moura', a.f.lista('DESPCAT', 'Remuneração sobre honorários'),
    'Diferença de 20% dos honorários de dezembro de 2026: R$ 540,00 já lançados',
  ]);
  assert.deepEqual(auditoriaDe(a, 'acordos.remuneracao').map((y) => [y.detalhe.valor, y.detalhe.total, y.detalhe.jaLancado]), [[540, 540, undefined], [180, 720, 540]]);
  l = await linha('907');
  assert.deepEqual([l.valor, l.lancado, l.falta], [720, 720, 0]);
  // Tudo lançado: mais nada sai, nem com dois cliques.
  const antes = foto(a);
  const dobro = await Promise.all([a.post('/api/acordos/remuneracao', corpo, { usuario: FINANCEIRO }), a.post('/api/acordos/remuneracao', corpo, { usuario: DIRETOR })]);
  assert.deepEqual(dobro.map((r) => r.status), [409, 409]);
  assert.equal(foto(a), antes);
});

test('lançar remuneração duas vezes ao mesmo tempo (clique dobrado): só uma despesa', async (t) => {
  const a = await cena(t);
  cenario(a);
  const corpo = { mes: '2026-12', papel: 'comercial', pessoaId: '906', vence: '2027-01-05' };
  const rs = await Promise.all([a.post('/api/acordos/remuneracao', corpo, { usuario: FINANCEIRO }), a.post('/api/acordos/remuneracao', corpo, { usuario: FINANCEIRO })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  assert.equal([...a.f.negocios.values()].filter((d) => /^Remuneração do comercial/.test(d.TITLE)).length, 1);
});

test('clique dobrado em avisar, receber e repassar: o segundo pedido é 409, nada sai em dobro e não sobra arquivo no Drive', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const dois = (rota, corpo) => Promise.all([a.post(rota, corpo, { usuario: FINANCEIRO }), a.post(rota, corpo, { usuario: FINANCEIRO })]).then((rs) => rs.map((r) => r.status).sort());
  assert.deepEqual(await dois('/api/acordos/avisar', { id: p.a2 }), [200, 409]);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM avisos').n, 1);
  assert.deepEqual(await dois('/api/acordos/receber', { id: p.a2, valorPago: '3.000,00' }), [200, 409]);
  assert.equal(auditoriaDe(a, 'faturas.receber').length, 1);
  const arquivos = a.f.arquivos.size;
  assert.deepEqual(await dois('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }), [200, 409]);
  assert.deepEqual([auditoriaDe(a, 'faturas.repassar').length, a.db.get('SELECT COUNT(*) AS n FROM anexos').n, a.f.arquivos.size - arquivos], [1, 1, 1]);
  assert.equal(etapaDe(a, p.b1), a.f.etapa('Faturas', 'Paga'));
});

test('lançar remuneração: entrada inválida é 400; pessoa sem honorários no mês é 409; nada é gravado', async (t) => {
  const a = await cena(t);
  cenario(a);
  const certo = { mes: '2026-12', papel: 'advogado', pessoaId: '907', vence: '2027-01-05' };
  const antes = foto(a);
  for (const ruim of [{ mes: '2026-13' }, { mes: '' }, { papel: 'diretor' }, { papel: '' }, { pessoaId: 'x' }, { pessoaId: 0 }, { vence: '2027-02-30' }, { vence: '' }]) {
    assert.equal((await a.post('/api/acordos/remuneracao', { ...certo, ...ruim }, { usuario: FINANCEIRO })).status, 400, JSON.stringify(ruim));
  }
  for (const outro of [{ pessoaId: '908' }, { papel: 'comercial', pessoaId: '907' }, { mes: '2026-10' }]) {
    assert.equal((await a.post('/api/acordos/remuneracao', { ...certo, ...outro }, { usuario: FINANCEIRO })).status, 409, JSON.stringify(outro));
  }
  assert.equal(foto(a), antes);
});

// ---------- modo de exemplo ----------

test('modo de exemplo: o financeiro vê os acordos da vitrine; a Dra. Beatriz, que não tem acordo, vê a tela vazia', async (t) => {
  const a = await cena(t, { demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['acordos'] }) } });
  const r = await a.get('/api/acordos/painel', { usuario: DIRETOR, demo: true, persona: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.ok(r.corpo.acordos.length >= 5);
  assert.ok(r.corpo.calendario.some((x) => x.situacao === 'vencida'));
  assert.ok(r.corpo.repasses.pendentes.length >= 1);
  assert.equal(r.corpo.remuneracao.linhas.length, 2);
  const beatriz = (await a.get('/api/acordos/painel', { usuario: DIRETOR, demo: true, persona: BEATRIZ })).corpo;
  assert.deepEqual([beatriz.acordos, beatriz.calendario, beatriz.remuneracao.linhas], [[], [], []]);
});

// ---------- cancelar o acordo, valor a menor e desfazer ----------
const MOTIVO = 'Registrado com o valor errado.';

test('cancelar acordo sem parcela recebida: cancela as parcelas, limpa o caso e deixa registrar de novo; clique repetido é 409', async (t) => {
  const a = await cena(t);
  const { C } = cenario(a);
  const corpo = { casoId: C, valor: '10.000,00', parcelas: 3, primeiroVencimento: '2027-01-10', honorariosPct: 30 };
  const r = await a.post('/api/acordos/registrar', corpo, { usuario: FINANCEIRO });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal((await painel(a, FINANCEIRO, `?caso=${C}`)).foco.podeCancelar, true);
  assert.equal((await painel(a, COORD_TEC, `?caso=${C}`)).foco.podeCancelar, false);
  const antes = foto(a);
  assert.equal((await a.post('/api/acordos/cancelar', { casoId: C, motivo: 'erro' }, { usuario: FINANCEIRO })).status, 400);
  assert.equal(foto(a), antes);
  const dois = await Promise.all([1, 2].map(() => a.post('/api/acordos/cancelar', { casoId: C, motivo: MOTIVO }, { usuario: FINANCEIRO })));
  assert.deepEqual(dois.map((x) => x.status).sort(), [200, 409]);
  for (const id of r.corpo.parcelas) assert.equal(etapaDe(a, id), a.f.etapa('Faturas', 'Cancelada'));
  for (const c of ['ACVALOR', 'ACPARC', 'ACPERC']) assert.ok(!bruto(a, C)[dx(c)], c);
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM eventos WHERE caso_id = ? AND titulo = 'Acordo cancelado'", C).n, 1);
  assert.equal(auditoriaDe(a, 'acordos.cancelar').length, 1);
  assert.equal((await a.post('/api/acordos/registrar', corpo, { usuario: FINANCEIRO })).status, 200, 'dá para registrar de novo');
});

test('cancelar acordo com parcela recebida é recusado com a explicação; falha no meio diz o que ficou e repetir termina', async (t) => {
  const a = await cena(t);
  const { A, D, C } = cenario(a);
  const antes = foto(a);
  const r = await a.post('/api/acordos/cancelar', { casoId: A, motivo: MOTIVO }, { usuario: FINANCEIRO });
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /já tem parcela recebida \(1\/4\).*desfaça-o antes/);
  assert.equal((await a.post('/api/acordos/cancelar', { casoId: D, motivo: MOTIVO }, { usuario: FINANCEIRO })).status, 409);
  assert.equal((await a.post('/api/acordos/cancelar', { casoId: C, motivo: MOTIVO }, { usuario: FINANCEIRO })).status, 409);
  assert.equal(foto(a), antes);
  const E = caso(a, { cliente: 'Edu Lima', acordo: [2000, 2, 30] });
  parcela(a, E, { p: 1, de: 2, valor: 1000, vence: '2027-01-10' }); parcela(a, E, { p: 2, de: 2, valor: 1000, vence: '2027-02-10' });
  a.f.falhar('crm.deal.update');
  const meio = await calado(() => a.post('/api/acordos/cancelar', { casoId: E, motivo: MOTIVO }, { usuario: FINANCEIRO }));
  assert.equal(meio.status, 502);
  assert.ok(bruto(a, E)[dx('ACVALOR')], 'o acordo continua no caso enquanto não termina');
  assert.equal((await a.post('/api/acordos/cancelar', { casoId: E, motivo: MOTIVO }, { usuario: FINANCEIRO })).status, 200);
  assert.ok(!bruto(a, E)[dx('ACVALOR')]);
});

test('parcela recebida a menor e repasse a menor: avisam o que falta, exigem confirmação e motivo, e não mexem nos honorários', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  const receber = (o) => a.post('/api/acordos/receber', { id: p.a2, valorPago: '2.500,10', ...o }, { usuario: FINANCEIRO });
  const antes = foto(a), r = await receber({});
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /^Falta R\$\s499,90 para o valor da parcela .*repasse ao cliente fica em R\$\s1\.600,10/);
  assert.equal((await receber({ confirmaMenor: true, motivo: 'curto' })).status, 400);
  assert.equal((await receber({ confirmaMenor: 'sim', motivo: 'A reclamada pagou menos.' })).status, 409);
  assert.equal(foto(a), antes);
  assert.equal((await receber({ confirmaMenor: true, motivo: 'A reclamada pagou menos.' })).corpo.etapa, 'Recebida · aguardando repasse');
  assert.equal(Number(String(bruto(a, p.a2)[dx('HONOR')]).split('|')[0]), 900);
  assert.equal(auditoriaDe(a, 'faturas.receber')[0].detalhe.aMenor, 499.9);
  const repassar = (o) => a.post('/api/acordos/repassar', { id: p.a2, valor: '1.600,00', comprovante: COMPROVANTE, ...o }, { usuario: FINANCEIRO });
  const s = await repassar({});
  assert.equal(s.status, 409);
  assert.match(s.corpo.erro, /^Falta R\$\s0,10 para o valor devido ao cliente/);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM anexos').n, 0);
  assert.equal((await repassar({ confirmaMenor: true, motivo: 'Tarifa bancária descontada.' })).status, 200);
});

test('desfazer: primeiro o repasse, depois o recebimento; a parcela volta à etapa da data e a remuneração já lançada vira aviso', async (t) => {
  const a = await cena(t);
  const { p } = cenario(a);
  assert.equal((await a.post('/api/acordos/repassar', { id: p.b1, valor: '2.100,00', comprovante: COMPROVANTE }, { usuario: FINANCEIRO })).status, 200);
  assert.equal((await a.post('/api/acordos/remuneracao', { mes: '2026-12', papel: 'comercial', pessoaId: '906', vence: '2027-01-05' }, { usuario: DIRETOR })).status, 200);
  const chamar = (rota, corpo) => a.post(`/api/acordos/${rota}`, { id: p.b1, motivo: 'Registrado na parcela errada.', ...corpo }, { usuario: FINANCEIRO });
  assert.equal((await chamar('desfazer-recebimento')).status, 409, 'com o repasse feito, não');
  assert.equal((await chamar('desfazer-repasse')).corpo.etapa, 'Recebida · aguardando repasse');
  assert.equal((await chamar('desfazer-repasse')).status, 409);
  assert.deepEqual([bruto(a, p.b1)[dx('REPEM')] || '', bruto(a, p.b1)[dx('REPVALOR')] || ''], ['', '']);
  assert.equal((await a.get(`/api/acordos/comprovante?id=${p.b1}`, { usuario: FINANCEIRO })).status, 404);
  const r = await chamar('desfazer-recebimento');
  assert.equal(r.corpo.etapa, 'Vencida');
  assert.match(r.corpo.avisos.join(' '), /remuneração de .* já foi lançada como despesa/);
  for (const c of ['PAGOEM', 'RECEBEM', 'VLPAGO', 'MULTA']) assert.ok(!bruto(a, p.b1)[dx(c)], c);
  assert.equal((await painel(a)).calendario.find((x) => x.id === p.b1).situacao, 'vencida');
});
