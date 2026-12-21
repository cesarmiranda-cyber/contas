'use strict';
// Leituras independentes saem juntas: bx.juntos (crm/bitrix.js) e as telas que o usam (D.juntos).
// 1) O cliente: dentro de bx.juntos, as 1ªs páginas das listas pedidas na mesma volta saem num batch só, com o mesmo resultado
//    das chamadas avulsas; erro de um comando recusa só aquela lista; limite (QUERY_LIMIT_EXCEEDED) é repetido sozinho.
// 2) As rotas: com o Bitrix24 de mentira atrás de uma rede com latência, conta os pedidos e as RODADAS (pedidos que saem um
//    depois do outro) de cada tela com e sem bx.juntos, e confere que a resposta é a mesma, byte a byte.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Bitrix = require('../bitrix');
const Falso = require('../bitrix-falso');
const R = require('../../lib/regras');
const { criarApp } = require('../server');
const { USUARIOS, PARCEIRAS } = require('./apoio');

const FORA = 'O Bitrix24 não respondeu. Tente de novo em instantes.';
const calado = async (fazer) => { const original = console.error; console.error = () => {}; try { return await fazer(); } finally { console.error = original; } };
const cliente = (f, buscar = f.buscar, opcoes = {}) => Bitrix.criar(Falso.BASE, buscar, { esperas: [1, 2, 3], ritmo: 0, ...opcoes });
const metodos = (f, de = 0) => f.chamadas.slice(de).map((c) => c.metodo);

describe('bx.juntos: as 1ªs páginas das listas da mesma volta num batch só', () => {
  test('três listas num Promise.all viram um batch; o resultado é o mesmo das chamadas avulsas, páginas seguintes incluídas', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 120; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    for (let i = 1; i <= 3; i++) f.novo('Faturas', 'A vencer', { TITLE: `Fatura ${i}`, OPPORTUNITY: 10 * i });
    const ler = (bx) => Promise.all([bx.negocios('Chamados'), bx.negocios('Faturas', {}, { select: ['TITLE'] }), bx.negocios('Despesas')]);
    const avulso = cliente(f);
    let de = f.chamadas.length;
    const antes = await ler(avulso);
    assert.deepEqual(metodos(f, de).filter((m) => m === 'crm.deal.list').length, 3, 'fora de juntos: uma chamada por lista');
    const bx = cliente(f);
    de = f.chamadas.length;
    const depois = await bx.juntos(() => ler(bx));
    assert.deepEqual(depois, antes);
    assert.deepEqual([depois[0].length, depois[1].length, depois[2].length], [120, 3, 0]);
    // um batch com as três 1ªs páginas e, pelo total que veio nele, um batch com as duas páginas que faltam dos chamados
    assert.deepEqual(metodos(f, de), ['batch', 'batch']);
    assert.deepEqual(Object.keys(f.chamadas[de].params.cmd).length, 3);
    assert.deepEqual(f.comandos(de).map((c) => [c.metodo, Number(c.params.start)]), [['crm.deal.list', 0], ['crm.deal.list', 0], ['crm.deal.list', 0], ['crm.deal.list', 50], ['crm.deal.list', 100]]);
  });

  test('uma lista sozinha na volta sai como sempre; filtro com true/false/null sai avulso, depois do batch; fora de juntos nada muda', async () => {
    const f = Falso.criar(), bx = cliente(f);
    f.novo('Faturas', 'A vencer', { TITLE: 'Sem pagamento' });
    let de = f.chamadas.length;
    await bx.juntos(() => bx.negocios('Faturas'));
    assert.deepEqual(metodos(f, de), ['crm.deal.list']);
    de = f.chamadas.length;
    const [semData, todas, despesas] = await bx.juntos(() => Promise.all([bx.negocios('Faturas', { [bx.dx('PAGOEM')]: false }), bx.negocios('Faturas'), bx.negocios('Despesas')]));
    assert.deepEqual(metodos(f, de), ['batch', 'crm.deal.list'], 'o batch vai na frente na fila');
    assert.deepEqual([semData.length, todas.length, despesas.length], [1, 1, 0]);
    assert.equal(f.chamadas[de + 1].params.filter.UF_CRM_DX_PAGOEM, false);
    de = f.chamadas.length;
    await Promise.all([bx.negocios('Faturas'), bx.negocios('Despesas')]);
    assert.deepEqual(metodos(f, de), ['crm.deal.list', 'crm.deal.list']);
  });

  test('erro de um comando recusa só aquela lista (502); limite é repetido sozinho; o batch que cai recusa todas', async () => {
    const f = Falso.criar(), bx = cliente(f);
    f.novo('Faturas', 'A vencer', { TITLE: 'F' });
    await bx.dic();                               // as empresas usam o dicionário: já fica guardado
    f.falhar('crm.company.list', 1);
    const r = await calado(() => bx.juntos(() => Promise.allSettled([bx.negocios('Faturas'), bx.empresas({ TITLE: 'x' })])));
    assert.equal(r[0].status, 'fulfilled');
    assert.equal(r[0].value.length, 1);
    assert.deepEqual([r[1].status, r[1].reason.status, r[1].reason.message], ['rejected', 502, FORA]);
    // QUERY_LIMIT_EXCEEDED dentro do batch: aquela lista vai de novo sozinha, com as novas tentativas de sempre
    f.falhar('crm.deal.list', 1, 'limite');
    let de = f.chamadas.length;
    const [a, b] = await bx.juntos(() => Promise.all([bx.negocios('Faturas'), bx.negocios('Despesas')]));
    assert.deepEqual([a.length, b.length], [1, 0]);
    assert.deepEqual(metodos(f, de), ['batch', 'crm.deal.list']);
    // o pedido do batch que falha (o Bitrix24 fora) recusa todas as listas dele
    f.falhar('batch', 9);
    de = f.chamadas.length;
    const c = await calado(() => bx.juntos(() => Promise.allSettled([bx.negocios('Faturas'), bx.negocios('Despesas')])));
    assert.deepEqual(c.map((x) => [x.status, x.reason && x.reason.status]), [['rejected', 502], ['rejected', 502]]);
    assert.ok(metodos(f, de).every((m) => m === 'batch'));
  });

  test('pedidos diferentes não se misturam no batch; mais de `lote` listas viram mais de um batch', async () => {
    const f = Falso.criar(), bx = cliente(f);
    let de = f.chamadas.length;
    await Promise.all([1, 2].map(() => Bitrix.noPedido(null, () => bx.juntos(() => Promise.all([bx.negocios('Faturas'), bx.negocios('Despesas')])))));
    assert.deepEqual(metodos(f, de), ['batch', 'batch'], 'um batch por pedido');
    assert.ok(f.chamadas.slice(de).every((c) => Object.keys(c.params.cmd).length === 2));
    const pequeno = cliente(f, f.buscar, { lote: 3 });
    de = f.chamadas.length;
    await pequeno.juntos(() => Promise.all(['Faturas', 'Despesas', 'Chamados', 'Indicações', 'Trabalhista'].map((funil) => pequeno.negocios(funil))));
    assert.deepEqual(f.chamadas.slice(de).map((c) => Object.keys(c.params.cmd).length), [3, 2]);
  });

  test('o dicionário carregado de dentro de juntos: as 9 listas num batch só, o mesmo dicionário de fora', async () => {
    const f = Falso.criar();
    const fora = await cliente(f).dic();
    const bx = cliente(f), de = f.chamadas.length;
    assert.deepEqual(await bx.juntos(() => bx.dic()), fora);
    assert.deepEqual(metodos(f, de), ['batch']);
    assert.equal(Object.keys(f.chamadas[de].params.cmd).length, 9);
  });
});

// ---------- as rotas, com latência ----------
const LAT = 60;                                  // ms de cada pedido ao Bitrix24 de mentira (o portal de verdade: ~370)
const AGORA = '2026-12-14T15:00:00.000Z';
// Rodadas: pedidos que começam juntos (a menos de meia latência um do outro) são uma rodada.
function rodadas(inicios) {
  let n = 0, ultimo = -Infinity;
  for (const t of inicios) if (t - ultimo > LAT / 2) { n++; ultimo = t; }
  return n;
}
function pedirA(porta, caminho) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, agent: false, headers: { 'x-vibe-user-id': '901', 'x-vibe-user-role': 'ADMIN', accept: /pdf|ics/.test(caminho) ? '*/*' : 'application/json' } }, (res) => {
      const partes = [];
      res.on('data', (p) => partes.push(p));
      res.on('end', () => ok({ status: res.statusCode, corpo: Buffer.concat(partes) }));
    });
    req.on('error', falha);
    req.end();
  });
}
// Um CRM com o Bitrix24 de mentira atrás de uma rede com LAT ms. comDados: os dados do modo de exemplo; sem, os funis vazios
// (só os usuários e as parceiras), como no portal hoje. semJuntos: o mesmo cliente sem bx.juntos (as leituras de antes).
async function medir(caminho, { comDados, semJuntos }) {
  const relogio = () => new Date(AGORA);
  let f, banco = ':memory:';
  if (comDados) { const m = await require('../demo').criar({ relogio }); f = m.f; banco = m.db; } else {
    f = Falso.criar({ relogio });
    for (const u of USUARIOS) f.usuario({ id: u.id, nome: u.nome, cargo: R.PERFIS[u.perfil] || '' });
    for (const p of PARCEIRAS) f.empresa({ ...p });
  }
  let inicios = [];
  const lento = async (url, o) => { inicios.push(Date.now()); await new Promise((ok) => setTimeout(ok, LAT)); return f.buscar(url, o); };
  const bx0 = Bitrix.criar(Falso.BASE, lento, { ritmo: 0, agora: () => Date.now() });
  const bx = semJuntos ? { ...bx0, juntos: undefined } : bx0;
  const app = criarApp({ banco, bitrix: bx, dev: false, rotinas: false, demo: false, relogio });
  try {
    if (!comDados) for (const u of USUARIOS) if (u.perfil) app.db.run('INSERT OR IGNORE INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES (?, ?, ?, 1, ?, ?)', u.id, u.nome, u.perfil, AGORA, 'teste');
    await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
    const porta = app.servidor.address().port;
    // como num servidor já acordado (o dicionário guardado), menos para /api/eu, que é medida a frio
    if (caminho !== '/api/eu') { await pedirA(porta, '/api/eu'); await new Promise((ok) => setTimeout(ok, 3 * LAT)); }
    inicios = [];
    const t0 = Date.now(), r = await pedirA(porta, caminho), ms = Date.now() - t0;
    return { status: r.status, corpo: r.corpo, pedidos: inicios.length, rodadas: rodadas(inicios), ms };
  } finally { await app.fechar(); }
}

// rota → rodadas com bx.juntos, com os funis vazios (com mais, as leituras que dependem das primeiras: casos, contatos…)
const ROTAS = {
  '/api/eu': 1, '/api/dre/painel': 2, '/api/dre/pdf': 2, '/api/publicacoes/painel': 1, '/api/prazos/painel': 1, '/api/prazos/agenda-ics': 1,
  '/api/anuencias/painel': 1, '/api/funil/painel': 1, '/api/faturas/painel': 1, '/api/executiva/painel': 3,
};
describe('as telas: leituras independentes saem juntas, e a resposta é a mesma', () => {
  for (const [caminho, esperadas] of Object.entries(ROTAS)) {
    test(`${caminho}: funis vazios — ${esperadas} rodada(s), menos que sem juntos; com os dados de exemplo, menos rodadas; resposta igual`, async () => {
      const [antes, depois] = [await medir(caminho, { semJuntos: true }), await medir(caminho, {})];
      assert.equal(depois.status, 200);
      assert.ok(depois.corpo.equals(antes.corpo), 'a mesma resposta, byte a byte');
      assert.equal(depois.rodadas, esperadas, `rodadas: ${depois.rodadas} (sem juntos: ${antes.rodadas})`);
      assert.ok(depois.rodadas < antes.rodadas, `rodadas: ${depois.rodadas} com juntos, ${antes.rodadas} sem`);
      assert.ok(depois.pedidos < antes.pedidos, `pedidos: ${depois.pedidos} com juntos, ${antes.pedidos} sem`);
      const [cAntes, cDepois] = [await medir(caminho, { comDados: true, semJuntos: true }), await medir(caminho, { comDados: true })];
      assert.equal(cDepois.status, 200);
      assert.ok(cDepois.corpo.equals(cAntes.corpo), 'com dados: a mesma resposta, byte a byte');
      assert.ok(cDepois.rodadas < cAntes.rodadas, `com dados — rodadas: ${cDepois.rodadas} com juntos, ${cAntes.rodadas} sem`);
    });
  }
});
