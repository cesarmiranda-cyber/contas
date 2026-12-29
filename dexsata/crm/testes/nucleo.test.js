'use strict';
// Testes do núcleo HTTP do CRM (crm/server.js). Nenhum usa o Bitrix24 de mentira: o cliente é sempre um objeto simples
// e o modo de exemplo usa uma fábrica do próprio teste. A exceção são os testes da fila do Bitrix24 por pedido (desistência,
// prazo e raia), que precisam do cliente de verdade (crm/bitrix.js) — sobre uma rede de mentira do próprio teste.
// O que vem do contrato (mapa de permissões da página 25 do PDF, cabeçalhos da seção 2, tela inicial de cada perfil) está
// escrito aqui de novo, de propósito: o teste não copia o servidor.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const Banco = require('../banco');
const Servidor = require('../server');
const Apoio = require('./apoio');
const { Erro, VERSAO } = Servidor;
const { USUARIOS } = Apoio;

// Os testes do núcleo não dependem dos módulos de verdade (crm/modulos): sem `pastas.modulos` no próprio teste, nenhum é carregado.
// (Com os módulos reais na árvore, as contagens de rota mudariam e um modulosExtras chamado "prazos" bateria com o arquivo real.)
const SEM_MODULOS = path.join(__dirname, 'nenhum-modulo');
const isolado = (o = {}) => (o && typeof o === 'object' && !Array.isArray(o) ? { ...o, pastas: { modulos: SEM_MODULOS, ...(o.pastas || {}) } } : o);
const criarApp = (o, ...resto) => Servidor.criarApp(isolado(o), ...resto);
const montar = (o, ...resto) => Apoio.montar(isolado(o), ...resto);

// Moldura: só o portal da DEXSATA e o invólucro do Vibe (que embrulha o app quando a altura automática está ligada), por endereço exato.
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; "
  + "object-src 'none'; base-uri 'none'; form-action 'self'; " + 'frame-ancestors https://dexsata.bitrix24.com.br https://vibecode.bitrix24.com';
const SEGURANCA = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': CSP };
const GENERICO = 'Não foi possível concluir. Tente de novo.';
const SEM_ACESSO = 'Seu perfil não tem acesso a esta função.';
const MODULOS = ['indicacoes', 'leads', 'prazos', 'acervo', 'faturas', 'acordos', 'dre', 'desempenho', 'usuarios'];
const NIVEIS = {
  diretor: { indicacoes: 'total', leads: 'total', prazos: 'total', acervo: 'total', faturas: 'total', acordos: 'total', dre: 'total', desempenho: 'total', usuarios: 'total' },
  coord_tecnico: { indicacoes: 'total', leads: 'total', prazos: 'total', acervo: 'editar', faturas: '', acordos: 'ver', dre: '', desempenho: 'total', usuarios: '' },
  coord_adm: { indicacoes: 'ver', leads: 'ver', prazos: 'ver', acervo: '', faturas: 'ver', acordos: 'ver', dre: '', desempenho: 'ver', usuarios: '' },
  financeiro: { indicacoes: '', leads: '', prazos: '', acervo: '', faturas: 'total', acordos: 'total', dre: 'total', desempenho: '', usuarios: '' },
  advogado: { indicacoes: 'proprios', leads: 'proprios', prazos: 'proprios', acervo: 'ver', faturas: '', acordos: 'proprios', dre: '', desempenho: '', usuarios: '' },
  comercial: { indicacoes: '', leads: 'total', prazos: 'ver', acervo: '', faturas: '', acordos: 'proprios', dre: '', desempenho: 'proprios', usuarios: '' },
};
const PERFIS = Object.keys(NIVEIS);
const PESSOA = { diretor: 901, coord_tecnico: 902, coord_adm: 903, financeiro: 904, advogado: 905, comercial: 906 };
const PERFIL_NOME = { diretor: 'Diretoria', coord_tecnico: 'Coordenador técnico', coord_adm: 'Coordenação administrativa', financeiro: 'Financeiro', advogado: 'Advogado(a)', comercial: 'Comercial pós-venda' };
const INICIO = { diretor: '#executiva', coord_tecnico: '#publicacoes', coord_adm: '#anuencias', financeiro: '#faturas', advogado: '#prazos', comercial: '#followup' };
const PODE = {
  ver: (n) => n !== '',
  editar: (n) => ['editar', 'proprios', 'total'].includes(n),
  total: (n) => n === 'total',
};
const PERSONAS = USUARIOS.filter((u) => u.perfil).map((u) => ({ id: u.id, nome: u.nome, perfil: u.perfil, cargo: PERFIL_NOME[u.perfil] }));

// ---------- apoio local ----------

const PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-nucleo-'));
after(() => fs.rmSync(PASTA, { recursive: true, force: true }));
let serie = 0;
function pastaNova(nome) {
  const p = path.join(PASTA, `${nome}-${++serie}`);
  fs.mkdirSync(p, { recursive: true });
  return p;
}
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
function comPrazo(promessa, ms = 4000, oQue = 'a espera') {
  let h;
  const limite = new Promise((_, falha) => { h = setTimeout(() => falha(new Error(`${oQue} passou de ${ms} ms`)), ms); });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(h));
}
function adiada() {
  let ok, falha;
  const promessa = new Promise((a, b) => { ok = a; falha = b; });
  return { promessa, ok, falha };
}
function relogioDeTeste(iso = '2026-12-12T15:00:00.000Z') {
  let agora = new Date(iso).getTime();
  const r = () => new Date(agora);
  r.avancar = (ms) => { agora += ms; };
  r.por = (novo) => { agora = new Date(novo).getTime(); };
  return r;
}

// Cliente do Bitrix24 dos testes do núcleo: só o que o núcleo usa (dic e negocios) e um "gravar" para os testes de isolamento.
function bitrixSimples(o = {}) {
  const bx = {
    nome: 'real', chamadas: [], gravados: [],
    casos: { 'Indicações': [], Trabalhista: [] },
    async dic() { bx.chamadas.push('dic'); return o.dic ? o.dic() : { ok: true }; },
    async negocios(funil, filtro, opcoes) { bx.chamadas.push(['negocios', funil, filtro, opcoes]); return o.negocios ? o.negocios(funil) : bx.casos[funil]; },
    async gravar(x) { bx.gravados.push(x); },
  };
  return bx;
}
const consultasDeCasos = (bx) => bx.chamadas.filter(Array.isArray);

// Fábrica do modo de exemplo: banco em memória de verdade e um Bitrix24 que só anota.
function fabricaDeExemplo() {
  const f = { chamadas: 0, instancias: [], falhar: 0, segurar: null, recebido: [] };
  f.criar = async (o) => {
    f.chamadas++;
    f.recebido.push(o);
    if (f.segurar) await f.segurar;
    if (f.falhar > 0) { f.falhar--; throw new Error('a fábrica caiu: detalhe-interno-da-fabrica'); }
    const n = f.instancias.length + 1;
    const bx = { nome: `exemplo ${n}`, gravados: [], async gravar(x) { bx.gravados.push(x); }, async dic() { throw new Error('o Bitrix24 de exemplo não é sondado'); } };
    const inst = { bx, db: Banco.abrir(':memory:'), f: {}, personas: PERSONAS.map((p) => ({ ...p })) };
    f.instancias.push(inst);
    return inst;
  };
  return f;
}
const fechado = (db) => { try { db.get('SELECT 1 AS um'); return false; } catch { return true; } };

async function subir(t, opcoes = {}) {
  const a = await montar({ bitrix: bitrixSimples(), demo: false, ...opcoes });
  t.after(() => a.fechar());
  return a;
}

// Espera o servidor receber n pedidos (cada um já parado no seu primeiro await). Nos testes de simultaneidade é isto,
// e não um tempo de espera, que garante que todos os pedidos estavam lá na hora em que a trava é solta.
function chegadas(a) {
  let n = 0;
  a.app.servidor.on('request', () => { n++; });
  return async (quantos) => {
    const limite = Date.now() + 8000;
    while (n < quantos) {
      if (Date.now() > limite) throw new Error(`só chegaram ${n} de ${quantos} pedidos`);
      await esperar(5);
    }
  };
}

// Guarda o que o servidor mandou para console.error durante o teste (e tira do relatório os erros provocados de propósito).
function escutarErros(t) {
  const linhas = [], original = console.error;
  console.error = (...partes) => { linhas.push(partes.map((p) => (typeof p === 'string' ? p : String((p && p.stack) || p))).join(' ')); };
  t.after(() => { console.error = original; });
  return linhas;
}

// Estático com versão no endereço (?v=…) é guardado pelo navegador; sem ela, confere a cada vez (no-cache). O resto, no-store.
function conferirSeguranca(r, onde, cache = 'no-store') {
  for (const [nome, valor] of Object.entries({ ...SEGURANCA, 'cache-control': cache })) assert.equal(r.cabecalhos[nome], valor, `${onde}: ${nome}`);
}
const versaoDe = (bytes) => require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0, 12);

// Pedido escrito à mão no soquete, para o que o cliente HTTP do Node se recusa a enviar (byte nulo, linha malformada, corpo pela metade).
function bruto(porta, pedido, { esperaMs = 4000 } = {}) {
  return new Promise((ok) => {
    const s = net.connect(porta, '127.0.0.1');
    const partes = [];
    const fim = () => {
      const texto = Buffer.concat(partes).toString('latin1');
      const corte = texto.indexOf('\r\n\r\n');
      const cabeca = (corte < 0 ? texto : texto.slice(0, corte)).split('\r\n');
      const cabecalhos = {};
      for (const l of cabeca.slice(1)) { const i = l.indexOf(':'); if (i > 0) cabecalhos[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); }
      ok({ status: Number((cabeca[0] || '').split(' ')[1]) || 0, cabecalhos, corpo: corte < 0 ? '' : Buffer.from(texto.slice(corte + 4), 'latin1').toString('utf8'), texto });
    };
    s.on('data', (p) => partes.push(p));
    s.on('error', () => {});                     // conexão derrubada pelo servidor: o que chegou até ali é a resposta
    s.on('close', fim);
    s.setTimeout(esperaMs, () => s.destroy());
    s.on('connect', () => s.write(pedido));
  });
}
function pedirEm(porta, metodo, caminho, cabecalhos = {}) {
  return new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: cabecalhos, agent: false }, (res) => {
      const partes = [];
      res.on('data', (p) => partes.push(p));
      res.on('end', () => { const texto = Buffer.concat(partes).toString('utf8'); let corpo = texto; try { corpo = JSON.parse(texto); } catch { /* fica o texto */ } ok({ status: res.statusCode, corpo, cabecalhos: res.headers }); });
    });
    req.on('error', falha);
    req.end();
  });
}

// Módulo de teste: devolve o que o manipulador recebeu no ctx e grava onde o ctx mandar.
function moduloCtx() {
  return (app) => {
    app.get('/api/ctx/ver', { livre: true }, (ctx) => ({
      u: ctx.u, q: [...ctx.q.entries()], corpo: ctx.corpo, ip: ctx.ip, agora: ctx.agora(), hoje: ctx.hoje(), bx: ctx.bx.nome,
      congelado: Object.isFrozen(ctx.u), consulta: ctx.q instanceof URLSearchParams,
      prazos: [ctx.nivel('prazos'), ctx.proprios('prazos')], faturas: [ctx.nivel('faturas'), ctx.proprios('faturas')],
      sinal: ctx.sinal === null ? null : [ctx.sinal instanceof AbortSignal, ctx.sinal.aborted],
    }));
    app.post('/api/ctx/eco', { livre: true }, (ctx) => ({ corpo: ctx.corpo, chaves: Object.keys(ctx.corpo), q: [...ctx.q.entries()] }));
    app.post('/api/ctx/sinal', { livre: true }, (ctx) => ({ sinal: ctx.sinal }));
    app.post('/api/ctx/gravar', { livre: true }, async (ctx) => {
      const id = ctx.db.ins('config', { k: String(ctx.corpo.k), v: String(ctx.corpo.v) });
      await ctx.bx.gravar(ctx.corpo.k);
      const auditoria = ctx.auditar('teste.gravou', `config:${ctx.corpo.k}`, ctx.corpo.detalhe);
      return { id, auditoria, bx: ctx.bx.nome };
    });
    app.get('/api/ctx/ler', { livre: true }, (ctx) => ({ bx: ctx.bx.nome, config: ctx.db.all('SELECT k, v FROM config ORDER BY k'), auditoria: ctx.db.all('SELECT * FROM auditoria ORDER BY id') }));
    app.post('/api/ctx/exige', { livre: true }, (ctx) => { ctx.exige(ctx.corpo.modulo, ctx.corpo.acao); return { ok: true }; });
    app.post('/api/ctx/auditar', { livre: true }, (ctx) => ({ id: ctx.auditar(ctx.corpo.acao, ctx.corpo.alvo, ctx.corpo.detalhe) }));
  };
}

// Módulo de teste com uma rota para cada forma de regra de acesso; "rodou" anota todo manipulador que chegou a executar.
function moduloRegras(rodou) {
  return (app) => {
    const marca = (nome) => (ctx) => { rodou.push(nome); return { ok: true, perfil: ctx.u.perfil }; };
    app.get('/api/regras/livre', { livre: true }, marca('livre'));
    app.post('/api/regras/livre', { livre: true }, marca('livre'));
    app.get('/api/regras/gestao', { gestao: true }, marca('gestao'));
    app.post('/api/regras/gestao', { gestao: true }, marca('gestao'));
    app.get('/api/regras/tecnicos', { perfis: ['coord_tecnico', 'advogado'] }, marca('tecnicos'));
    app.post('/api/regras/tecnicos', { perfis: ['coord_tecnico', 'advogado'] }, marca('tecnicos'));
    app.get('/api/regras/so-diretor', { perfis: ['diretor'] }, marca('so-diretor'));
    for (const m of MODULOS) {
      app.get(`/api/regras/${m}`, { modulo: m }, marca(m));                          // padrão do GET: ver
      app.post(`/api/regras/${m}`, { modulo: m }, marca(m));                         // padrão do POST: editar
      for (const acao of ['ver', 'editar', 'total']) {
        app.get(`/api/regras/${m}-${acao}`, { modulo: m, acao }, marca(m));
        app.post(`/api/regras/${m}-${acao}`, { modulo: m, acao }, marca(m));
      }
    }
  };
}

// ---------- partida, saúde e opções ----------

test('saúde: responde sem identidade, com a versão', async (t) => {
  const a = await subir(t);
  const r = await a.get('/saude', { usuario: null });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, versao: '0.2.0' });
  assert.equal(VERSAO, '0.2.0');
  assert.match(r.cabecalhos['content-type'], /^application\/json/);
  conferirSeguranca(r, '/saude');
  assert.equal((await a.get('/saude?de=monitor', { usuario: null })).status, 200);
  for (const perto of ['/saude/', '/Saude', '/SAUDE', '/saude.json', '//saude', '/saude%20']) assert.equal((await a.get(perto, { usuario: null })).status, 404, perto);
  // Qualquer método, como na v0.1.0 e no Portal: a conferência da hospedagem não pode receber 405.
  for (const metodo of ['HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS']) {
    const outro = await a.pedir(metodo, '/saude', { usuario: null, corpo: metodo === 'POST' ? { a: 1 } : undefined });
    assert.equal(outro.status, 200, metodo);
    conferirSeguranca(outro, `${metodo} /saude`);
    if (metodo !== 'HEAD') assert.deepEqual(outro.corpo, { ok: true, versao: '0.2.0' }, metodo);
  }
  assert.equal((await a.pedir('HEAD', '/saude/', { usuario: null })).status, 405, 'só o endereço exato');
});

test('criarApp: devolve o servidor ainda sem escutar, o banco real e um fechar que pode ser chamado de novo', async () => {
  const app = criarApp({ banco: ':memory:', bitrix: bitrixSimples(), demo: false, dev: false });
  assert.ok(app.servidor instanceof http.Server);
  assert.equal(app.servidor.listening, false);
  assert.equal(typeof app.db.ins, 'function');
  assert.ok(app.servidor.headersTimeout >= 5000 && app.servidor.headersTimeout <= 60000, 'headersTimeout razoável');
  assert.ok(app.servidor.requestTimeout >= 30000 && app.servidor.requestTimeout <= 300000, 'requestTimeout razoável');
  assert.ok(app.servidor.headersTimeout < app.servidor.requestTimeout);
  // As rotas do próprio núcleo, com a regra de cada uma.
  assert.deepEqual(app.rotas.map((r) => `${r.metodo} ${r.caminho}`), ['GET /api/eu', 'GET /api/selos', 'POST /api/demo/restaurar']);
  assert.deepEqual(app.rotas.map((r) => r.regra), [{ livre: true }, { livre: true }, { gestao: true }]);
  const p1 = app.fechar(), p2 = app.fechar();
  assert.equal(p1, p2);
  await p1;
  assert.ok(fechado(app.db), 'fechar fecha o banco');
  assert.ok(new Erro(418, 'x') instanceof Error);
  assert.deepEqual([new Erro(418, 'mensagem').status, new Erro(418, 'mensagem').message], [418, 'mensagem']);
});

test('criarApp: banco por caminho, banco já aberto e o padrão em $DX_DATA_DIR/crm.db', async (t) => {
  const pasta = pastaNova('dados');
  const base = { bitrix: bitrixSimples(), demo: false, dev: false };
  const porCaminho = criarApp({ ...base, banco: path.join(pasta, 'a', 'crm.db') });
  porCaminho.db.ins('config', { k: 'x', v: '1' });
  await porCaminho.fechar();
  assert.ok(fs.statSync(path.join(pasta, 'a', 'crm.db')).isFile());

  const aberto = Banco.abrir(':memory:');
  const comAberto = criarApp({ ...base, banco: aberto });
  assert.equal(comAberto.db, aberto);
  await comAberto.fechar();

  const antes = process.env.DX_DATA_DIR;
  t.after(() => { if (antes === undefined) delete process.env.DX_DATA_DIR; else process.env.DX_DATA_DIR = antes; });
  process.env.DX_DATA_DIR = path.join(pasta, 'padrao');
  const padrao = criarApp(base);
  await padrao.fechar();
  assert.ok(fs.statSync(path.join(pasta, 'padrao', 'crm.db')).isFile());
});

test('criarApp: demo só aceita false ou { criar }', () => {
  for (const ruim of [true, null, {}, { criar: 'x' }, 'sim', 1, [], () => {}]) {
    assert.throws(() => criarApp({ banco: ':memory:', bitrix: bitrixSimples(), dev: false, demo: ruim }), /demo é false ou \{ criar \}/);
  }
});

// ---------- identidade ----------

test('identidade: matriz dos cabeçalhos do Gateway', async (t) => {
  const a = await subir(t, { modulosExtras: { ctx: moduloCtx() } });
  a.db.ins('colaboradores', { bitrix_id: '950', nome: 'Bloqueado da Silva', perfil: 'advogado', ativo: 0, criado_em: 'q', criado_por: '901' });
  a.db.ins('colaboradores', { bitrix_id: '951', nome: 'Perfil que não existe mais', perfil: 'estagiario', criado_em: 'q', criado_por: '901' });
  a.db.ins('colaboradores', { bitrix_id: '952', nome: 'Parceira cadastrada por engano', perfil: 'parceira', criado_em: 'q', criado_por: '901' });
  const SEM_ID = /Abra o CRM DEXSATA pelo menu do Bitrix24/, VISITANTE = /só para colaboradores com usuário no Bitrix24/;
  const BLOQUEADO = /bloqueado/, SEM_PERFIL = /ainda não tem perfil.*Peça à diretoria/;
  const SEM_PAPEL = { 'x-vibe-user-role': null };
  const casos = [
    // [o que é, opções do pedido, status, perfil esperado (200) ou mensagem (erro), admin esperado]
    ['sem cabeçalho nenhum', { usuario: null }, 401, SEM_ID],
    ['só o papel, sem id', { usuario: null, cabecalhos: { 'x-vibe-user-role': 'ADMIN' } }, 401, SEM_ID],
    ['só o nome, sem id', { usuario: null, cabecalhos: { 'x-vibe-user-name-encoded': 'Algu%C3%A9m' } }, 401, SEM_ID],
    ['id vazio', { usuario: null, cabecalhos: { 'x-vibe-user-id': '', 'x-vibe-user-role': 'ADMIN' } }, 401, SEM_ID],
    ['colaborador com perfil', { usuario: 905 }, 200, 'advogado', false],
    ['colaborador com perfil, sem o cabeçalho do papel', { usuario: 905, cabecalhos: SEM_PAPEL }, 200, 'advogado', false],
    ['diretor', { usuario: 901 }, 200, 'diretor', false],
    ['administrador do Bitrix24 que tem perfil: vale o perfil', { usuario: 905, papel: 'ADMIN' }, 200, 'advogado', true],
    ['administrador sem linha: entra como diretor', { usuario: 999, papel: 'ADMIN' }, 200, 'diretor', true],
    ['membro sem linha', { usuario: 999 }, 403, SEM_PERFIL],
    ['sem linha e sem papel', { usuario: 999, cabecalhos: SEM_PAPEL }, 403, SEM_PERFIL],
    ['papel em minúsculas não é administrador', { usuario: 999, papel: 'admin' }, 403, SEM_PERFIL],
    ['papel desconhecido', { usuario: 999, papel: 'OWNER' }, 403, SEM_PERFIL],
    ['bloqueado', { usuario: 950 }, 403, BLOQUEADO],
    ['bloqueado, mesmo sendo administrador', { usuario: 950, papel: 'ADMIN' }, 403, BLOQUEADO],
    ['linha com perfil que não existe', { usuario: 951 }, 403, SEM_PERFIL],
    ['linha com perfil que não existe, administrador', { usuario: 951, papel: 'ADMIN' }, 200, 'diretor', true],
    ['linha com perfil de parceira (não é interno)', { usuario: 952 }, 403, SEM_PERFIL],
    // A linha diz que a pessoa é de fora do escritório: o papel de administrador no Bitrix24 não a transforma em diretoria.
    ['linha com perfil de parceira, mesmo sendo administrador', { usuario: 952, papel: 'ADMIN' }, 403, SEM_PERFIL],
  ];
  // Visitante sem usuário no Bitrix24 (o Gateway manda net_…, share:…, vibe:…) e qualquer id que não seja um número de usuário.
  const ESTRANHOS = ['net_8f3a2c', 'share:12', 'vibe:77', '12a', 'a12', '-5', '5.0', '1e3', '0x1F', '9 05', '905, 901', '905;901', '0', '00', '007', '0905', '1234567890123456', '+905', '905/', '../905', "905' OR '1'='1"];
  for (const id of ESTRANHOS) {
    casos.push([`id ${JSON.stringify(id)}`, { usuario: id }, 403, VISITANTE]);
    casos.push([`id ${JSON.stringify(id)} dizendo ser administrador`, { usuario: id, papel: 'ADMIN' }, 403, VISITANTE]);
  }
  for (const [oQue, opcoes, status, esperado, admin] of casos) {
    const r = await a.get('/api/eu', opcoes);
    assert.equal(r.status, status, oQue);
    conferirSeguranca(r, oQue);
    if (status === 200) {
      assert.equal(r.corpo.perfil, esperado, oQue);
      assert.equal(r.corpo.perfilReal, esperado, oQue);
      assert.equal(r.corpo.admin, admin, oQue);
      assert.equal(r.corpo.id, String(opcoes.usuario), oQue);
    } else {
      assert.deepEqual(Object.keys(r.corpo), ['erro'], oQue);
      assert.match(r.corpo.erro, esperado, oQue);
    }
    // A mesma identidade vale para rota de módulo e para rota que não existe: ninguém sem identidade descobre o que há no servidor.
    assert.equal((await a.get('/api/ctx/ver', opcoes)).status, status, `${oQue} (rota de módulo)`);
    assert.equal((await a.get('/api/nao-existe/nada', opcoes)).status, status === 200 ? 404 : status, `${oQue} (rota que não existe)`);
  }
});

test('identidade: o nome vem do cabeçalho codificado; sem ele, do cadastro; sem os dois, "Usuário <id>"', async (t) => {
  const a = await subir(t);
  const nome = async (usuario, valor, papel) => {
    const r = await a.get('/api/eu', { usuario, papel, cabecalhos: { 'x-vibe-user-name-encoded': valor } });
    assert.equal(r.status, 200);
    return r.corpo.nome;
  };
  assert.equal((await a.get('/api/eu', { usuario: 905 })).corpo.nome, 'Dra. Beatriz Lopes');
  assert.equal(await nome(905, 'Jo%C3%A3o%20da%20Silva%20J%C3%BAnior'), 'João da Silva Júnior', 'como a v0.1.0: decodeURIComponent do cabeçalho');
  assert.equal(await nome(905, 'Maria%20%E2%9C%93%20%F0%9F%99%82'), 'Maria ✓ 🙂');
  assert.equal(await nome(905, 'Sem codificar'), 'Sem codificar');
  assert.equal(await nome(905, null), 'Dra. Beatriz Lopes', 'sem o cabeçalho: nome do cadastro');
  assert.equal(await nome(905, ''), 'Dra. Beatriz Lopes');
  assert.equal(await nome(905, '%20%20%09'), 'Dra. Beatriz Lopes', 'só espaço não é nome');
  assert.equal(await nome(905, '%E0%A4%A'), 'Dra. Beatriz Lopes', 'codificação quebrada não derruba o pedido');
  assert.equal(await nome(905, '%FF%FE'), 'Dra. Beatriz Lopes');
  assert.equal(await nome(999, null, 'ADMIN'), 'Usuário 999');
  assert.equal(await nome(999, 'Administradora%20Nova', 'ADMIN'), 'Administradora Nova');
  // O nome vai para a auditoria e para a tela: uma linha só, sem caractere de controle, com tamanho limitado.
  assert.equal(await nome(905, 'Linha%201%0D%0ALinha%202%09fim%00%1B'), 'Linha 1 Linha 2 fim');
  assert.equal((await nome(905, 'A'.repeat(300))).length, 120);
});

test('identidade de desenvolvimento: só quando o pedido não traz nenhum cabeçalho do Gateway', async (t) => {
  const a = await subir(t, { dev: true });
  const semNada = await a.get('/api/eu', { usuario: null });
  assert.equal(semNada.status, 200);
  assert.deepEqual([semNada.corpo.id, semNada.corpo.nome, semNada.corpo.admin, semNada.corpo.perfil, semNada.corpo.gestao], ['1', 'Desenvolvimento', true, 'diretor', true]);
  // Chegou cabeçalho do Gateway: vale o Gateway, por inteiro.
  const comId = await a.get('/api/eu', { usuario: 905 });
  assert.deepEqual([comId.status, comId.corpo.id, comId.corpo.perfil, comId.corpo.admin], [200, '905', 'advogado', false]);
  assert.equal((await a.get('/api/eu', { usuario: 999 })).status, 403);
  assert.equal((await a.get('/api/eu', { usuario: 'net_1' })).status, 403);
  assert.equal((await a.get('/api/eu', { usuario: null, cabecalhos: { 'x-vibe-user-role': 'MEMBER' } })).status, 401);
  assert.equal((await a.get('/api/eu', { usuario: null, cabecalhos: { 'x-vibe-user-name-encoded': 'Fulano' } })).status, 401);
  assert.equal((await a.get('/api/eu', { usuario: null, cabecalhos: { 'x-vibe-user-id': '' } })).status, 401);
  assert.equal((await a.get('/api/eu', { usuario: null, cabecalhos: { 'x-vibe-outro': 'qualquer' } })).status, 401);

  const b = await subir(t);                                     // dev: false
  assert.equal((await b.get('/api/eu', { usuario: null })).status, 401);
});

test('identidade de desenvolvimento: DX_DEV=1 liga quando opcoes.dev não vem; opcoes.dev manda quando vem', async (t) => {
  const antes = process.env.DX_DEV;
  t.after(() => { if (antes === undefined) delete process.env.DX_DEV; else process.env.DX_DEV = antes; });
  process.env.DX_DEV = '1';
  const peloAmbiente = await subir(t, { dev: undefined });
  assert.equal((await peloAmbiente.get('/api/eu', { usuario: null })).corpo.nome, 'Desenvolvimento');
  const desligado = await subir(t, { dev: false });
  assert.equal((await desligado.get('/api/eu', { usuario: null })).status, 401);
  for (const valor of ['0', 'true', '', undefined]) {
    if (valor === undefined) delete process.env.DX_DEV; else process.env.DX_DEV = valor;
    const semDev = await subir(t, { dev: undefined });
    assert.equal((await semDev.get('/api/eu', { usuario: null })).status, 401, `DX_DEV=${valor}`);
  }
});

// ---------- regra de acesso ----------

test('regra de acesso: cada forma, para cada perfil — e o manipulador nunca roda quando a regra nega', async (t) => {
  const rodou = [];
  const a = await subir(t, { modulosExtras: { regras: moduloRegras(rodou) } });
  // Devolve true/false (200/403) e confere que o manipulador rodou exatamente quando a resposta foi 200.
  async function passa(metodo, caminho, opcoes, oQue) {
    rodou.length = 0;
    const r = await a.pedir(metodo, caminho, { ...opcoes, corpo: metodo === 'POST' ? {} : undefined });
    assert.ok(r.status === 200 || r.status === 403, `${oQue}: ${r.status}`);
    assert.equal(rodou.length, r.status === 200 ? 1 : 0, `${oQue}: o manipulador só roda com acesso`);
    if (r.status === 403) assert.deepEqual(r.corpo, { erro: caminho.endsWith('/gestao') ? 'Somente a diretoria tem acesso a esta função.' : SEM_ACESSO }, oQue);
    return r.status === 200;
  }
  for (const perfil of PERFIS) {
    const o = { usuario: PESSOA[perfil] };
    for (const metodo of ['GET', 'POST']) {
      assert.equal(await passa(metodo, '/api/regras/livre', o, `${perfil} livre`), true, `${perfil}: livre vale para qualquer perfil`);
      assert.equal(await passa(metodo, '/api/regras/gestao', o, `${perfil} gestao`), perfil === 'diretor', `${perfil}: gestao`);
      assert.equal(await passa(metodo, '/api/regras/tecnicos', o, `${perfil} perfis`), ['coord_tecnico', 'advogado'].includes(perfil), `${perfil}: lista fechada de perfis`);
    }
    assert.equal(await passa('GET', '/api/regras/so-diretor', o, `${perfil} so-diretor`), perfil === 'diretor');
    for (const m of MODULOS) {
      const n = NIVEIS[perfil][m];
      assert.equal(await passa('GET', `/api/regras/${m}`, o, `${perfil} GET ${m}`), PODE.ver(n), `${perfil} (${m}: ${n || 'sem acesso'}): GET sem ação pede "ver"`);
      assert.equal(await passa('POST', `/api/regras/${m}`, o, `${perfil} POST ${m}`), PODE.editar(n), `${perfil} (${m}: ${n || 'sem acesso'}): POST sem ação pede "editar"`);
      for (const acao of ['ver', 'editar', 'total']) {
        for (const metodo of ['GET', 'POST']) {
          assert.equal(await passa(metodo, `/api/regras/${m}-${acao}`, o, `${perfil} ${metodo} ${m} ${acao}`), PODE[acao](n), `${perfil} (${m}: ${n || 'sem acesso'}): ${metodo} com ação "${acao}"`);
        }
      }
    }
  }
  // Os outros advogados do escritório têm o mesmo perfil da 905.
  for (const id of [907, 908, 909, 910]) assert.equal(await passa('GET', '/api/regras/tecnicos', { usuario: id }, `advogado ${id}`), true);
});

test('regra de acesso: quem não tem perfil não passa em nenhuma forma; administrador passa em gestao mesmo com outro perfil', async (t) => {
  const rodou = [];
  const a = await subir(t, { modulosExtras: { regras: moduloRegras(rodou) } });
  for (const caminho of ['/api/regras/livre', '/api/regras/gestao', '/api/regras/tecnicos', '/api/regras/prazos', '/api/regras/prazos-ver']) {
    for (const metodo of ['GET', 'POST']) {
      const r = await a.pedir(metodo, caminho, { usuario: 999, corpo: metodo === 'POST' ? {} : undefined });
      assert.equal(r.status, 403, `${metodo} ${caminho}`);
      assert.match(r.corpo.erro, /Peça à diretoria/);
    }
  }
  assert.deepEqual(rodou, []);
  // Administrador do Bitrix24 sem linha: é diretoria em tudo.
  for (const caminho of ['/api/regras/livre', '/api/regras/gestao', '/api/regras/so-diretor', '/api/regras/usuarios-total']) {
    assert.equal((await a.get(caminho, { usuario: 999, papel: 'ADMIN' })).status, 200, caminho);
  }
  assert.equal((await a.get('/api/regras/tecnicos', { usuario: 999, papel: 'ADMIN' })).status, 403, 'lista fechada continua fechada');
  // Administrador cadastrado como advogado: nas rotas de módulo vale o perfil; gestao é "diretoria ou administrador".
  const adv = { usuario: 905, papel: 'ADMIN' };
  assert.equal((await a.get('/api/regras/gestao', adv)).status, 200);
  assert.equal((await a.get('/api/regras/faturas', adv)).status, 403);
  assert.equal((await a.get('/api/regras/so-diretor', adv)).status, 403);
  assert.equal((await a.get('/api/regras/tecnicos', adv)).status, 200);
});

test('ordem num pedido de API: identidade → a rota existe → regra de acesso → corpo → manipulador', async (t) => {
  const rodou = [];
  const a = await subir(t, { modulosExtras: { regras: moduloRegras(rodou) } });
  const ruim = { corpo: '{isto não é json', semXDX: true, tipo: 'text/plain' };
  // 1. Sem identidade, nem dá para saber se a rota existe.
  assert.equal((await a.pedir('POST', '/api/regras/faturas', { ...ruim, usuario: null })).status, 401);
  assert.equal((await a.pedir('POST', '/api/nao/existe', { ...ruim, usuario: null })).status, 401);
  assert.equal((await a.pedir('POST', '/api/regras/faturas', { ...ruim, usuario: 999 })).status, 403);
  // 2. Com identidade, rota que não existe é 404 (em JSON), antes de olhar X-DX, tipo ou corpo.
  const nao = await a.pedir('POST', '/api/nao/existe', { ...ruim, usuario: 905 });
  assert.deepEqual([nao.status, nao.corpo], [404, { erro: 'Endereço não encontrado.' }]);
  assert.match(nao.cabecalhos['content-type'], /^application\/json/);
  // Método errado para o caminho também é "não existe".
  assert.equal((await a.pedir('POST', '/api/regras/so-diretor', { usuario: 901, corpo: {} })).status, 404);
  assert.equal((await a.get('/api/demo/restaurar', { usuario: 901 })).status, 404);
  // 3. A regra de acesso vem antes de X-DX, do tipo e do corpo: quem não tem acesso recebe sempre o mesmo 403.
  const semAcesso = await a.pedir('POST', '/api/regras/faturas', { ...ruim, usuario: 905 });
  assert.deepEqual([semAcesso.status, semAcesso.corpo], [403, { erro: SEM_ACESSO }]);
  // 4. Com acesso: X-DX, depois o tipo, depois o corpo.
  const fin = { usuario: 904 };
  const semXDX = await a.pedir('POST', '/api/regras/faturas', { ...fin, corpo: '{isto não é json', semXDX: true, tipo: 'text/plain' });
  assert.deepEqual([semXDX.status, semXDX.corpo], [403, { erro: 'Requisição recusada.' }]);
  const semTipo = await a.pedir('POST', '/api/regras/faturas', { ...fin, corpo: '{isto não é json', tipo: 'text/plain' });
  assert.equal(semTipo.status, 415);
  const jsonRuim = await a.pedir('POST', '/api/regras/faturas', { ...fin, corpo: '{isto não é json' });
  assert.deepEqual([jsonRuim.status, jsonRuim.corpo], [400, { erro: 'JSON inválido.' }]);
  assert.deepEqual(rodou, [], 'nenhum manipulador rodou até aqui');
  // 5. Tudo certo: roda.
  assert.equal((await a.post('/api/regras/faturas', { ok: 1 }, fin)).status, 200);
  assert.deepEqual(rodou, ['faturas']);
});

test('caminho de API é comparado exato: sem barra final, maiúscula, barra dupla ou codificação', async (t) => {
  const a = await subir(t, { modulosExtras: { ctx: moduloCtx() } });
  assert.equal((await a.get('/api/ctx/ver')).status, 200);
  assert.equal((await a.get('/api/ctx/ver?')).status, 200);
  const perto = [
    '/api/ctx/ver/', '/api/ctx/Ver', '/api/CTX/ver', '/API/ctx/ver', '/api//ctx/ver', '/api/ctx//ver', '/api/ctx/ver%20', '/api/ctx/%76er', '/api/ctx/ver;x=1',
    '/api/ctx/./ver', '/api/ctx/../ctx/ver', '/api/ctx/ver/..', '/api/ctx/ver%2F', '/api/ctx%2Fver', '/api/ctx/ver.json', '/api/ctx/ver\\', '/api/ctx', '/api/ctx/',
    '/api/eu/', '/api/EU', '/api/eu.json', '/api/selos/', '/api/', '/api/eu%00',
  ];
  for (const caminho of perto) {
    const r = await a.get(caminho);
    assert.equal(r.status, 404, caminho);
    assert.deepEqual(r.corpo, { erro: 'Endereço não encontrado.' }, caminho);
  }
  for (const fora of ['/api', '//api/ctx/ver', '/x/api/ctx/ver', '/apix/ctx/ver']) assert.equal((await a.get(fora)).status, 404, fora);
});

test('métodos: só GET e POST; o resto é 405, com ou sem identidade', async (t) => {
  const a = await subir(t);
  for (const metodo of ['PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD']) {
    for (const caminho of ['/api/eu', '/api/demo/restaurar', '/', '/index.html', '/base.css', '/nao-existe']) {
      for (const usuario of [901, null]) {
        const r = await a.pedir(metodo, caminho, { usuario });
        assert.equal(r.status, 405, `${metodo} ${caminho}`);
        assert.equal(r.cabecalhos.allow, 'GET, POST');
        conferirSeguranca(r, `${metodo} ${caminho}`);
        if (metodo !== 'HEAD') assert.deepEqual(r.corpo, { erro: 'Método não aceito.' });
      }
    }
  }
  const estranho = await bruto(a.porta, 'PROPFIND /api/eu HTTP/1.1\r\nHost: x\r\nConnection: close\r\nx-vibe-user-id: 901\r\n\r\n');
  assert.equal(estranho.status, 405);
});

// ---------- ver como, modo de exemplo e persona ----------

test('"ver como": só para quem é diretor de verdade; as rotas de módulo obedecem o perfil escolhido, gestao continua olhando o real', async (t) => {
  const rodou = [], fab = fabricaDeExemplo();
  const a = await subir(t, { demo: fab, modulosExtras: { regras: moduloRegras(rodou), ctx: moduloCtx() } });
  for (const perfil of PERFIS.filter((p) => p !== 'diretor')) {
    const eu = (await a.get('/api/eu', { como: perfil })).corpo;
    assert.deepEqual(
      [eu.id, eu.nome, eu.perfil, eu.perfilNome, eu.perfilReal, eu.como, eu.demo, eu.persona, eu.gestao, eu.podeDemo, eu.inicio],
      ['901', 'Diretoria', perfil, PERFIL_NOME[perfil], 'diretor', true, false, '', true, true, INICIO[perfil]], perfil,
    );
    assert.deepEqual(eu.niveis, NIVEIS[perfil], `níveis de ${perfil}`);
    for (const m of MODULOS) {
      const n = NIVEIS[perfil][m];
      assert.equal((await a.get(`/api/regras/${m}`, { como: perfil })).status, PODE.ver(n) ? 200 : 403, `diretor vendo como ${perfil}: ver ${m}`);
      assert.equal((await a.post(`/api/regras/${m}`, {}, { como: perfil })).status, PODE.editar(n) ? 200 : 403, `diretor vendo como ${perfil}: editar ${m}`);
    }
    assert.equal((await a.get('/api/regras/so-diretor', { como: perfil })).status, 403, 'lista de perfis obedece o perfil escolhido');
    assert.equal((await a.get('/api/regras/tecnicos', { como: perfil })).status, ['coord_tecnico', 'advogado'].includes(perfil) ? 200 : 403);
    assert.equal((await a.get('/api/regras/gestao', { como: perfil })).status, 200, 'gestao olha o perfil verdadeiro: dá para sair do modo');
    const ctx = (await a.get('/api/ctx/ver', { como: perfil })).corpo;
    assert.deepEqual(ctx.u, { id: '901', nome: 'Diretoria', admin: false, perfil, perfilReal: 'diretor', demo: false, como: true, persona: '' });
    assert.deepEqual(ctx.prazos, [NIVEIS[perfil].prazos, NIVEIS[perfil].prazos === 'proprios']);
  }
  // Valor que não é perfil interno (ou é o próprio perfil) não muda nada e não é erro.
  for (const valor of ['diretor', 'parceira', 'chefe', 'DIRETOR', 'Advogado', 'advogado x', 'advogado,financeiro', '1', 'undefined', '__proto__', 'constructor']) {
    const eu = await a.get('/api/eu', { cabecalhos: { 'x-dx-como': valor } });
    assert.equal(eu.status, 200, valor);
    assert.deepEqual([eu.corpo.perfil, eu.corpo.como, eu.corpo.perfilReal], ['diretor', false, 'diretor'], JSON.stringify(valor));
  }
  // Administrador sem linha é diretor de verdade.
  const adm = (await a.get('/api/eu', { usuario: 999, papel: 'ADMIN', como: 'financeiro' })).corpo;
  assert.deepEqual([adm.perfil, adm.perfilReal, adm.como, adm.admin, adm.gestao], ['financeiro', 'diretor', true, true, true]);
  assert.equal(fab.chamadas, 0, 'ver como não liga o modo de exemplo');
});

test('"ver como", modo de exemplo e persona pedidos por quem não é diretor: ignorados em silêncio', async (t) => {
  const rodou = [], fab = fabricaDeExemplo(), bx = bitrixSimples();
  const a = await subir(t, { demo: fab, bitrix: bx, modulosExtras: { regras: moduloRegras(rodou), ctx: moduloCtx() } });
  const pedidos = [
    { como: 'diretor' }, { demo: true }, { demo: true, persona: 901 }, { persona: 901 }, { como: 'diretor', demo: true, persona: 901 },
    { como: 'financeiro' }, { cabecalhos: { 'x-dx-como': 'diretor', 'x-dx-demo': '1', 'x-dx-persona': '901' } },
  ];
  const pessoas = [...PERFIS.filter((p) => p !== 'diretor').map((p) => ({ usuario: PESSOA[p], perfil: p })), { usuario: 905, papel: 'ADMIN', perfil: 'advogado' }];
  for (const { perfil, ...quem } of pessoas) {
    for (const extra of pedidos) {
      const o = { ...quem, ...extra }, oQue = `${perfil}${quem.papel ? ' (administrador)' : ''} ${JSON.stringify(extra)}`;
      const eu = await a.get('/api/eu', o);
      assert.equal(eu.status, 200, oQue);
      assert.deepEqual(
        [eu.corpo.id, eu.corpo.perfil, eu.corpo.perfilReal, eu.corpo.como, eu.corpo.demo, eu.corpo.persona, eu.corpo.personas, eu.corpo.podeDemo],
        [String(quem.usuario), perfil, perfil, false, false, '', [], false], oQue,
      );
      assert.deepEqual(eu.corpo.niveis, NIVEIS[perfil], oQue);
      assert.equal((await a.get('/api/regras/so-diretor', o)).status, 403, oQue);
      assert.equal((await a.get('/api/regras/usuarios', o)).status, 403, oQue);
      const ctx = (await a.get('/api/ctx/ver', o)).corpo;
      assert.deepEqual([ctx.u.demo, ctx.u.como, ctx.u.persona, ctx.u.perfil, ctx.bx], [false, false, '', perfil, 'real'], oQue);
    }
  }
  assert.equal(fab.chamadas, 0, 'a fábrica do modo de exemplo nem foi chamada');
  // E gravar com o cabeçalho do modo de exemplo, sem ser diretor, grava no banco real (o cabeçalho não existe para essa pessoa).
  const g = await a.post('/api/ctx/gravar', { k: 'do-advogado', v: '1' }, { usuario: 905, demo: true });
  assert.deepEqual([g.status, g.corpo.bx], [200, 'real']);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM config').n, 1);
  assert.equal(fab.chamadas, 0);
});

test('modo de exemplo e persona, pedidos pelo diretor', async (t) => {
  const fab = fabricaDeExemplo(), bx = bitrixSimples(), relogio = relogioDeTeste();
  const a = await subir(t, { demo: fab, bitrix: bx, relogio, modulosExtras: { regras: moduloRegras([]), ctx: moduloCtx() } });
  const eu = (await a.get('/api/eu', { demo: true })).corpo;
  assert.deepEqual([eu.id, eu.perfil, eu.perfilReal, eu.demo, eu.como, eu.persona, eu.gestao, eu.podeDemo], ['901', 'diretor', 'diretor', true, false, '', true, true]);
  assert.deepEqual(eu.personas, PERSONAS.map((p) => ({ id: p.id, nome: p.nome, perfil: p.perfil, perfilNome: PERFIL_NOME[p.perfil] })));
  assert.deepEqual([eu.conexoes.bitrix, eu.vazio], [true, false], 'no exemplo: Bitrix24 "conectado" e nunca vazio');
  assert.deepEqual(bx.chamadas, [], 'nenhuma consulta ao Bitrix24 real');
  assert.equal(fab.chamadas, 1);
  assert.equal(fab.recebido[0].relogio, relogio, 'a fábrica recebe o relógio do app');

  // Persona: id, nome e perfil dela; perfilReal continua o do diretor.
  for (const p of PERSONAS) {
    const r = (await a.get('/api/eu', { demo: true, persona: p.id })).corpo;
    assert.deepEqual(
      [r.id, r.nome, r.perfil, r.perfilNome, r.perfilReal, r.admin, r.demo, r.como, r.persona, r.gestao, r.podeDemo, r.inicio],
      [p.id, p.nome, p.perfil, PERFIL_NOME[p.perfil], 'diretor', false, true, false, p.id, true, true, INICIO[p.perfil]], p.nome,
    );
    assert.deepEqual(r.niveis, NIVEIS[p.perfil]);
    assert.equal(r.personas.length, 10);
  }
  const ctx = (await a.get('/api/ctx/ver', { demo: true, persona: 905 })).corpo;
  assert.deepEqual(ctx.u, { id: '905', nome: 'Dra. Beatriz Lopes', admin: false, perfil: 'advogado', perfilReal: 'diretor', demo: true, como: false, persona: '905' });
  assert.equal(ctx.bx, 'exemplo 1');
  assert.deepEqual(ctx.prazos, ['proprios', true]);
  // As rotas de módulo obedecem o perfil da persona; gestao continua olhando quem a pessoa é de verdade.
  assert.equal((await a.get('/api/regras/faturas', { demo: true, persona: 905 })).status, 403);
  assert.equal((await a.get('/api/regras/prazos', { demo: true, persona: 905 })).status, 200);
  assert.equal((await a.get('/api/regras/so-diretor', { demo: true, persona: 905 })).status, 403);
  assert.equal((await a.get('/api/regras/gestao', { demo: true, persona: 905 })).status, 200);

  // Persona que a fábrica não tem: ignorada. Persona fora do modo de exemplo: não existe.
  for (const p of ['123', '999', 'abc', '905 x', '905,906', '0', '9050', '0905', '__proto__']) {
    const r = (await a.get('/api/eu', { demo: true, cabecalhos: { 'x-dx-persona': p } })).corpo;
    assert.deepEqual([r.id, r.perfil, r.persona, r.demo], ['901', 'diretor', '', true], JSON.stringify(p));
  }
  const fora = (await a.get('/api/eu', { persona: 905 })).corpo;
  assert.deepEqual([fora.id, fora.perfil, fora.persona, fora.demo, fora.personas], ['901', 'diretor', '', false, []]);
  // Persona e "ver como" juntos: vale a persona. Exemplo e "ver como" (sem persona): os dois.
  const juntos = (await a.get('/api/eu', { demo: true, persona: 905, como: 'financeiro' })).corpo;
  assert.deepEqual([juntos.id, juntos.perfil, juntos.como, juntos.persona], ['905', 'advogado', false, '905']);
  const demoComo = (await a.get('/api/eu', { demo: true, como: 'financeiro' })).corpo;
  assert.deepEqual([demoComo.id, demoComo.perfil, demoComo.perfilReal, demoComo.como, demoComo.demo, demoComo.persona], ['901', 'financeiro', 'diretor', true, true, '']);
  // X-DX-Demo só liga com o valor 1.
  for (const valor of ['0', 'true', 'sim', '11', '']) {
    const r = (await a.get('/api/eu', { cabecalhos: { 'x-dx-demo': valor } })).corpo;
    assert.equal(r.demo, false, JSON.stringify(valor));
  }
  // Administrador sem linha também pode.
  const adm = (await a.get('/api/eu', { usuario: 999, papel: 'ADMIN', demo: true, persona: 906 })).corpo;
  assert.deepEqual([adm.id, adm.perfil, adm.perfilReal, adm.demo, adm.admin], ['906', 'comercial', 'diretor', true, false]);
  assert.equal(fab.chamadas, 1, 'tudo isso com uma única criação dos dados de exemplo');
  assert.deepEqual(bx.chamadas.filter((c) => c !== 'dic' && c[0] !== 'negocios'), []);
});

test('modo de exemplo: isolamento — o que se grava nele não chega ao banco nem ao Bitrix24 reais, e vice-versa', async (t) => {
  const fab = fabricaDeExemplo(), bx = bitrixSimples();
  const a = await subir(t, { demo: fab, bitrix: bx, modulosExtras: { ctx: moduloCtx() } });
  // Grava no exemplo.
  const g = await a.post('/api/ctx/gravar', { k: 'no-exemplo', v: '1', detalhe: { nota: 'feito no exemplo' } }, { demo: true });
  assert.deepEqual([g.status, g.corpo.bx], [200, 'exemplo 1']);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM config').n, 0, 'banco real sem a gravação');
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 0, 'auditoria real sem o registro');
  assert.deepEqual(bx.gravados, [], 'Bitrix24 real sem a gravação');
  assert.deepEqual(bx.chamadas, [], 'Bitrix24 real nem foi consultado');
  const ex = fab.instancias[0];
  assert.deepEqual(ex.db.all('SELECT k, v FROM config'), [{ k: 'no-exemplo', v: '1' }]);
  assert.deepEqual(ex.bx.gravados, ['no-exemplo']);
  const aud = ex.db.all('SELECT quem_id, quem_nome, acao, alvo, detalhe FROM auditoria');
  assert.deepEqual(aud, [{ quem_id: '901', quem_nome: 'Diretoria', acao: 'teste.gravou', alvo: 'config:no-exemplo', detalhe: '{"nota":"feito no exemplo"}' }]);

  // Grava no real.
  const gr = await a.post('/api/ctx/gravar', { k: 'no-real', v: '2' });
  assert.deepEqual([gr.status, gr.corpo.bx], [200, 'real']);
  assert.deepEqual(a.db.all('SELECT k, v FROM config'), [{ k: 'no-real', v: '2' }]);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 1);
  assert.deepEqual(bx.gravados, ['no-real']);
  assert.deepEqual(ex.db.all('SELECT k, v FROM config'), [{ k: 'no-exemplo', v: '1' }], 'exemplo sem a gravação do real');
  assert.deepEqual(ex.bx.gravados, ['no-exemplo']);
  assert.equal(ex.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 1);

  // Cada modo lê só o que é seu.
  const lerEx = (await a.get('/api/ctx/ler', { demo: true })).corpo, lerReal = (await a.get('/api/ctx/ler')).corpo;
  assert.deepEqual([lerEx.bx, lerEx.config.map((c) => c.k)], ['exemplo 1', ['no-exemplo']]);
  assert.deepEqual([lerReal.bx, lerReal.config.map((c) => c.k)], ['real', ['no-real']]);

  // Como persona: grava no exemplo, e a auditoria (do exemplo) guarda a pessoa real, com a persona no detalhe.
  const gp = await a.post('/api/ctx/gravar', { k: 'da-persona', v: '3', detalhe: { nota: 'x' } }, { demo: true, persona: 905 });
  assert.equal(gp.status, 200);
  const linha = ex.db.get('SELECT quem_id, quem_nome, detalhe FROM auditoria WHERE alvo = ?', 'config:da-persona');
  assert.deepEqual([linha.quem_id, linha.quem_nome], ['901', 'Diretoria']);
  assert.deepEqual(JSON.parse(linha.detalhe), { nota: 'x', vendoComo: { persona: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado' } });
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 1, 'auditoria real continua com um registro só');
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM config').n, 1);
});

test('modo de exemplo: a fábrica roda uma vez por dia de Brasília e pedidos simultâneos esperam a mesma criação', async (t) => {
  const fab = fabricaDeExemplo(), relogio = relogioDeTeste('2026-12-12T15:00:00.000Z');
  const a = await subir(t, { demo: fab, relogio, modulosExtras: { ctx: moduloCtx() } });
  const trava = adiada(), chegaram = chegadas(a);
  fab.segurar = trava.promessa;
  const pedidos = [
    a.get('/api/eu', { demo: true }), a.get('/api/ctx/ver', { demo: true, persona: 905 }), a.get('/api/selos', { demo: true }),
    a.post('/api/ctx/gravar', { k: 'a', v: '1' }, { demo: true }), a.get('/api/eu', { demo: true, como: 'advogado' }), a.get('/api/ctx/ler', { demo: true }),
  ];
  await chegaram(6);
  assert.equal(fab.chamadas, 1, 'seis pedidos, uma criação em curso');
  fab.segurar = null;
  trava.ok();
  const respostas = await Promise.all(pedidos);
  assert.deepEqual(respostas.map((r) => r.status), [200, 200, 200, 200, 200, 200]);
  assert.equal(fab.chamadas, 1);
  assert.equal(fab.instancias.length, 1);

  // O dia de Brasília ainda é o mesmo às 23:59 (02:59 UTC do dia seguinte): mesma instância.
  relogio.por('2026-12-13T02:59:00.000Z');
  assert.equal((await a.get('/api/ctx/ler', { demo: true })).corpo.config.length, 1);
  assert.equal(fab.chamadas, 1);
  // Virou o dia em Brasília: os dados são refeitos (as datas do exemplo são relativas a hoje) e o banco antigo é fechado.
  relogio.por('2026-12-13T03:00:30.000Z');
  const novo = (await a.get('/api/ctx/ler', { demo: true })).corpo;
  assert.deepEqual([novo.bx, novo.config], ['exemplo 2', []]);
  assert.equal(fab.chamadas, 2);
  assert.ok(fechado(fab.instancias[0].db), 'o banco de exemplo de ontem foi fechado');
  assert.ok(!fechado(fab.instancias[1].db));
  for (let i = 0; i < 5; i++) await a.get('/api/eu', { demo: true });
  assert.equal(fab.chamadas, 2);
});

test('modo de exemplo: falha da fábrica vira 503, não fica guardada e não vaza o detalhe', async (t) => {
  const erros = escutarErros(t);
  const fab = fabricaDeExemplo();
  const a = await subir(t, { demo: fab, modulosExtras: { ctx: moduloCtx() } });
  fab.falhar = 1;
  const trava = adiada(), chegaram = chegadas(a);
  fab.segurar = trava.promessa;
  const juntos = [a.get('/api/eu', { demo: true }), a.get('/api/ctx/ver', { demo: true }), a.post('/api/ctx/gravar', { k: 'a', v: '1' }, { demo: true })];
  await chegaram(3);
  fab.segurar = null;
  trava.ok();
  for (const r of await Promise.all(juntos)) {
    assert.deepEqual([r.status, r.corpo], [503, { erro: 'Dados de exemplo indisponíveis.' }]);
    conferirSeguranca(r, '503');
  }
  assert.equal(fab.chamadas, 1);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM config').n, 0, 'pedido recusado no exemplo não cai no banco real');
  assert.match(erros.join('\n'), /dados de exemplo: a criação falhou.*detalhe-interno-da-fabrica/s);
  // Fora do modo de exemplo o CRM segue normal.
  assert.equal((await a.get('/api/eu')).status, 200);
  // A próxima tentativa chama a fábrica de novo e funciona.
  const depois = await a.get('/api/eu', { demo: true });
  assert.deepEqual([depois.status, depois.corpo.demo], [200, true]);
  assert.equal(fab.chamadas, 2);
});

test('modo de exemplo: fábrica que devolve coisa errada também é 503', async (t) => {
  const erros = escutarErros(t);
  const boa = () => ({ bx: {}, db: Banco.abrir(':memory:'), personas: [] });
  const ruins = [
    () => ({}), () => null, () => 'dados', () => ({ ...boa(), db: null }), () => ({ ...boa(), bx: null }), () => ({ ...boa(), personas: 'x' }),
    () => ({ ...boa(), personas: [{ id: 'abc', nome: 'X', perfil: 'advogado' }] }), () => ({ ...boa(), personas: [{ id: '905', nome: 'X', perfil: 'parceira' }] }),
    () => ({ ...boa(), personas: [{ id: '905', nome: '  ', perfil: 'advogado' }] }), () => ({ ...boa(), personas: [{ id: '0', nome: 'Automação', perfil: 'diretor' }] }),
    () => ({ ...boa(), personas: [null] }), () => { throw new Error('síncrono'); },
  ];
  for (const [i, criar] of ruins.entries()) {
    const a = await subir(t, { demo: { criar } });
    const r = await a.get('/api/eu', { demo: true });
    assert.deepEqual([r.status, r.corpo], [503, { erro: 'Dados de exemplo indisponíveis.' }], `fábrica ruim ${i + 1}`);
    assert.equal((await a.get('/api/eu')).status, 200);
  }
  assert.equal(erros.filter((l) => l.includes('dados de exemplo: a criação falhou')).length, ruins.length);
  // Persona com id numérico (em vez de texto) serve.
  const a = await subir(t, { demo: { criar: () => ({ ...boa(), personas: [{ id: 905, nome: ' Dra. Beatriz Lopes ', perfil: 'advogado' }] }) } });
  const r = (await a.get('/api/eu', { demo: true, persona: 905 })).corpo;
  assert.deepEqual([r.id, r.nome, r.persona], ['905', 'Dra. Beatriz Lopes', '905']);
});

test('modo de exemplo desligado (demo: false): o diretor que pede recebe 503 — nunca os dados reais por engano', async (t) => {
  const erros = escutarErros(t);
  const bx = bitrixSimples();
  const a = await subir(t, { demo: false, bitrix: bx, modulosExtras: { ctx: moduloCtx() } });
  const eu = (await a.get('/api/eu')).corpo;
  assert.deepEqual([eu.podeDemo, eu.gestao, eu.demo], [false, true, false]);
  for (const pedido of [() => a.get('/api/eu', { demo: true }), () => a.get('/api/ctx/ler', { demo: true }), () => a.post('/api/ctx/gravar', { k: 'a', v: '1' }, { demo: true }), () => a.post('/api/demo/restaurar', {}, { demo: true })]) {
    const r = await pedido();
    assert.deepEqual([r.status, r.corpo], [503, { erro: 'Dados de exemplo indisponíveis.' }]);
  }
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM config').n, 0);
  assert.deepEqual(bx.gravados, []);
  assert.equal(erros.filter((l) => / 503 Dados de exemplo indisponíveis\.$/.test(l)).length, 4, 'cada recusa fica no registro');
  // Quem não é diretor nem percebe: o cabeçalho não existe para ele.
  assert.equal((await a.get('/api/eu', { usuario: 905, demo: true })).status, 200);
  assert.equal(erros.length, 4);
});

test('modo de exemplo: crm/demo.js só é carregado quando alguém liga o modo — sem ele o CRM sobe e responde 503 só a quem pediu', async (t) => {
  const erros = escutarErros(t);
  const pasta = pastaNova('demo');
  const base = { demo: undefined, modulosExtras: { ctx: moduloCtx() } };
  // 1. O arquivo não existe.
  const semArquivo = await subir(t, { ...base, pastas: { demo: path.join(pasta, 'nao-existe.js') } });
  assert.equal((await semArquivo.get('/api/eu')).corpo.podeDemo, true);
  const r1 = await semArquivo.get('/api/eu', { demo: true });
  assert.deepEqual([r1.status, r1.corpo], [503, { erro: 'Dados de exemplo indisponíveis.' }]);
  assert.match(erros.join('\n'), /dados de exemplo: demo\.js não carregou/);
  // 2. O arquivo existe e quebra ao carregar: o CRM subiu do mesmo jeito.
  fs.writeFileSync(path.join(pasta, 'quebrado.js'), "'use strict';\nthrow new Error('demo quebrado ao carregar');\n");
  const quebrado = await subir(t, { ...base, pastas: { demo: path.join(pasta, 'quebrado.js') } });
  assert.equal((await quebrado.get('/api/eu')).status, 200);
  assert.equal((await quebrado.get('/api/eu', { demo: true })).status, 503);
  // 3. O arquivo não exporta criar().
  fs.writeFileSync(path.join(pasta, 'sem-criar.js'), "'use strict';\nmodule.exports = { PERSONAS: [] };\n");
  const semCriar = await subir(t, { ...base, pastas: { demo: path.join(pasta, 'sem-criar.js') } });
  assert.equal((await semCriar.get('/api/eu', { demo: true })).status, 503);
  assert.match(erros.join('\n'), /demo\.js não exporta criar\(\)/);
  // 4. O arquivo certo: carregado na primeira vez que alguém liga o modo de exemplo.
  const marca = `__dxDemoCarregado${serie}`;
  fs.writeFileSync(path.join(pasta, 'bom.js'), `'use strict';
const Banco = require(${JSON.stringify(path.join(__dirname, '..', 'banco.js'))});
globalThis.${marca} = (globalThis.${marca} || 0) + 1;
exports.criar = async () => ({ bx: { nome: 'do arquivo' }, db: Banco.abrir(':memory:'), personas: [{ id: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado' }] });
`);
  t.after(() => { delete globalThis[marca]; });
  const bom = await subir(t, { ...base, pastas: { demo: path.join(pasta, 'bom.js') } });
  assert.equal((await bom.get('/api/eu')).status, 200);
  assert.equal(globalThis[marca], undefined, 'ainda não carregado');
  const r4 = await bom.get('/api/ctx/ver', { demo: true, persona: 905 });
  assert.deepEqual([r4.status, r4.corpo.bx, r4.corpo.u.id], [200, 'do arquivo', '905']);
  assert.equal(globalThis[marca], 1);
});

test('POST /api/demo/restaurar: refaz os dados de exemplo — só a gestão, só dentro do modo de exemplo', async (t) => {
  const fab = fabricaDeExemplo();
  const a = await subir(t, { demo: fab, modulosExtras: { ctx: moduloCtx() } });
  await a.post('/api/ctx/gravar', { k: 'antes', v: '1' }, { demo: true });
  await a.post('/api/ctx/gravar', { k: 'real', v: '1' });
  assert.deepEqual((await a.get('/api/ctx/ler', { demo: true })).corpo.config.map((c) => c.k), ['antes']);

  const fora = await a.post('/api/demo/restaurar', {});
  assert.deepEqual([fora.status, fora.corpo], [409, { erro: 'Os dados de exemplo só são refeitos dentro do modo de exemplo.' }]);
  for (const usuario of [902, 903, 904, 905, 906]) {
    const r = await a.post('/api/demo/restaurar', {}, { usuario, demo: true });
    assert.deepEqual([r.status, r.corpo], [403, { erro: 'Somente a diretoria tem acesso a esta função.' }], String(usuario));
  }
  assert.equal((await a.post('/api/demo/restaurar', {}, { demo: true, semXDX: true })).status, 403);
  assert.equal((await a.post('/api/demo/restaurar', {}, { usuario: null })).status, 401);
  assert.equal(fab.chamadas, 1, 'nada disso refez os dados');

  const r = await a.post('/api/demo/restaurar', {}, { demo: true });
  assert.deepEqual([r.status, r.corpo], [200, { ok: true }]);
  assert.equal(fab.chamadas, 2);
  const depois = (await a.get('/api/ctx/ler', { demo: true })).corpo;
  assert.deepEqual([depois.bx, depois.config], ['exemplo 2', []], 'o que tinha sido gravado no exemplo sumiu');
  assert.ok(fechado(fab.instancias[0].db), 'o banco de exemplo anterior foi fechado');
  assert.deepEqual(a.db.all('SELECT k FROM config'), [{ k: 'real' }], 'o banco real não foi tocado');
  // Quem está como persona (ou vendo como outro perfil) também consegue restaurar: a regra olha o perfil verdadeiro.
  assert.equal((await a.post('/api/demo/restaurar', {}, { demo: true, persona: 905 })).status, 200);
  assert.equal((await a.post('/api/demo/restaurar', {}, { demo: true, como: 'comercial' })).status, 200);
  assert.equal(fab.chamadas, 4);
});

test('modo de exemplo: a instância trocada só fecha quando termina o último pedido que a usava', async (t) => {
  const fab = fabricaDeExemplo(), comecou = adiada(), trava = adiada();
  const a = await subir(t, { demo: fab, modulosExtras: { lento: (app) => {
    app.post('/api/lento/gravar', { livre: true }, async (ctx) => {
      comecou.ok();
      await trava.promessa;
      return { id: ctx.db.ins('config', { k: 'tardio', v: '1' }), bx: ctx.bx.nome };
    });
  } } });
  const lento = a.post('/api/lento/gravar', {}, { demo: true });
  await comPrazo(comecou.promessa, 4000, 'o começo do pedido lento');
  assert.equal((await a.post('/api/demo/restaurar', {}, { demo: true })).status, 200);
  assert.equal(fab.instancias.length, 2);
  assert.ok(!fechado(fab.instancias[0].db), 'ainda em uso pelo pedido lento');
  trava.ok();
  const r = await lento;
  assert.deepEqual([r.status, r.corpo.bx], [200, 'exemplo 1'], 'o pedido lento terminou na instância em que começou');
  await esperar(20);
  assert.ok(fechado(fab.instancias[0].db), 'agora fechou');
  assert.equal(fab.instancias[1].db.get('SELECT COUNT(*) AS n FROM config').n, 0);
});

// ---------- ctx ----------

test('ctx: o que o manipulador recebe', async (t) => {
  const relogio = relogioDeTeste('2026-12-12T02:30:00.000Z');       // 23:30 do dia 11 em Brasília
  const a = await subir(t, { relogio, modulosExtras: { ctx: moduloCtx() } });
  const r = await a.get('/api/ctx/ver?a=1&a=2&nome=Jo%C3%A3o+Silva&vazio=&q=%26%3D', { usuario: 905, cabecalhos: { 'x-forwarded-for': '198.51.100.1, 203.0.113.7', 'x-real-ip': '203.0.113.7' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.u, { id: '905', nome: 'Dra. Beatriz Lopes', admin: false, perfil: 'advogado', perfilReal: 'advogado', demo: false, como: false, persona: '' });
  assert.equal(r.corpo.congelado, true, 'ctx.u não pode ser alterado por um manipulador');
  assert.equal(r.corpo.consulta, true);
  assert.deepEqual(r.corpo.q, [['a', '1'], ['a', '2'], ['nome', 'João Silva'], ['vazio', ''], ['q', '&=']]);
  assert.deepEqual(r.corpo.corpo, {}, 'GET: corpo vazio');
  assert.equal(r.corpo.ip, '203.0.113.7');
  assert.equal(r.corpo.agora, '2026-12-12T02:30:00.000Z');
  assert.equal(r.corpo.hoje, '2026-12-11', 'hoje é o dia de Brasília, não o de UTC');
  assert.equal(r.corpo.bx, 'real');
  assert.deepEqual(r.corpo.prazos, ['proprios', true]);
  assert.deepEqual(r.corpo.faturas, ['', false]);
  // ctx.sinal: o do GET (dispara quando quem pediu vai embora ou o prazo passa; seção 2); POST não desiste: null.
  assert.deepEqual(r.corpo.sinal, [true, false]);
  assert.deepEqual((await a.post('/api/ctx/sinal', {}, { usuario: 905 })).corpo, { sinal: null });
  const dir = (await a.get('/api/ctx/ver')).corpo;
  assert.deepEqual([dir.prazos, dir.faturas, dir.q, dir.ip], [['total', false], ['total', false], [], '127.0.0.1']);

  // GET não lê corpo: mesmo que venha um, o manipulador recebe {}.
  const comCorpo = await a.pedir('GET', '/api/ctx/ver', { corpo: '{"a":1}', cabecalhos: { 'content-length': '7' } });
  assert.deepEqual([comCorpo.status, comCorpo.corpo.corpo], [200, {}]);

  // ctx.exige: 403 para quem não pode; ação padrão "ver"; módulo ou ação que não existem são defeito do módulo (500).
  const exige = (corpo, usuario) => a.post('/api/ctx/exige', corpo, { usuario });
  assert.equal((await exige({ modulo: 'prazos' }, 905)).status, 200);
  assert.equal((await exige({ modulo: 'prazos', acao: 'editar' }, 905)).status, 200);
  const semTotal = await exige({ modulo: 'prazos', acao: 'total' }, 905);
  assert.deepEqual([semTotal.status, semTotal.corpo], [403, { erro: SEM_ACESSO }]);
  assert.equal((await exige({ modulo: 'faturas' }, 905)).status, 403);
  assert.equal((await exige({ modulo: 'faturas', acao: 'total' }, 904)).status, 200);
  assert.equal((await exige({ modulo: 'prazos', acao: 'editar' }, 903)).status, 403, 'coord_adm só vê');
  const erros = escutarErros(t);
  for (const ruim of [{ modulo: 'processos' }, { modulo: 'prazos', acao: 'apagar' }, {}, { modulo: 'toString' }]) {
    const x = await exige(ruim, 901);
    assert.deepEqual([x.status, x.corpo], [500, { erro: GENERICO }], JSON.stringify(ruim));
  }
  assert.equal(erros.length, 4);
});

test('ctx.auditar: grava a pessoa real; "ver como" e persona entram no detalhe', async (t) => {
  const relogio = relogioDeTeste('2026-12-12T15:00:00.000Z');
  const a = await subir(t, { relogio, modulosExtras: { ctx: moduloCtx() } });
  const auditar = async (corpo, o) => {
    const r = await a.post('/api/ctx/auditar', corpo, o);
    assert.equal(r.status, 200, JSON.stringify(corpo));
    return a.db.get('SELECT * FROM auditoria WHERE id = ?', r.corpo.id);
  };
  const simples = await auditar({ acao: 'prazo.cumprido', alvo: 'prazo:12', detalhe: { protocolo: 'p.pdf', minutos: 40 } }, { usuario: 905 });
  assert.deepEqual(simples, { id: 1, quando: '2026-12-12T15:00:00.000Z', quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', acao: 'prazo.cumprido', alvo: 'prazo:12', detalhe: '{"protocolo":"p.pdf","minutos":40}' });
  const semDetalhe = await auditar({ acao: 'tela.aberta' }, { usuario: 905 });
  assert.deepEqual([semDetalhe.id, semDetalhe.alvo, semDetalhe.detalhe], [2, null, null]);
  const alvoNumero = await auditar({ acao: 'x', alvo: 905, detalhe: 'texto solto' }, { usuario: 904 });
  assert.deepEqual([alvoNumero.alvo, alvoNumero.detalhe, alvoNumero.quem_nome], ['905', '"texto solto"', 'Setor financeiro']);

  // Diretor vendo como advogado: quem fez foi o diretor; o detalhe diz como ele estava vendo.
  const como = await auditar({ acao: 'prazo.reagendado', alvo: 'prazo:12', detalhe: { motivo: 'x' } }, { como: 'advogado' });
  assert.deepEqual([como.quem_id, como.quem_nome], ['901', 'Diretoria']);
  assert.deepEqual(JSON.parse(como.detalhe), { motivo: 'x', vendoComo: { perfil: 'advogado' } });
  assert.deepEqual(JSON.parse((await auditar({ acao: 'y' }, { como: 'advogado' })).detalhe), { vendoComo: { perfil: 'advogado' } });
  assert.deepEqual(JSON.parse((await auditar({ acao: 'z', detalhe: [1, 2] }, { como: 'financeiro' })).detalhe), { valor: [1, 2], vendoComo: { perfil: 'financeiro' } });

  // Detalhe enorme não entope a auditoria: fica o começo, marcado como cortado, e continua sendo JSON.
  const grande = await auditar({ acao: 'grande', detalhe: { texto: 'x'.repeat(30000) } }, { usuario: 905 });
  const lido = JSON.parse(grande.detalhe);
  assert.equal(lido.cortado, true);
  assert.ok(grande.detalhe.length < 6000 && lido.inicio.startsWith('{"texto":"xxx'));
  // Ação vazia é defeito de quem chamou, não vira linha.
  const erros = escutarErros(t);
  const antes = a.db.get('SELECT COUNT(*) AS n FROM auditoria').n;
  for (const acao of ['', '   ', null, 5]) assert.equal((await a.post('/api/ctx/auditar', { acao })).status, 500);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, antes);
  assert.equal(erros.length, 4);
  // E o que já foi auditado não muda nem some.
  assert.throws(() => a.db.run('DELETE FROM auditoria WHERE id = 1'), /somente inclusão/);
});

// ---------- POST: X-DX, tipo e corpo ----------

test('POST exige X-DX: 1 e Content-Type application/json', async (t) => {
  const rodou = [];
  const a = await subir(t, { modulosExtras: { regras: moduloRegras(rodou), ctx: moduloCtx() } });
  const semXDX = await a.post('/api/regras/livre', { a: 1 }, { semXDX: true });
  assert.deepEqual([semXDX.status, semXDX.corpo], [403, { erro: 'Requisição recusada.' }]);
  conferirSeguranca(semXDX, 'sem X-DX');
  for (const valor of ['0', 'true', '11', 'sim', '1,1', '']) {
    assert.equal((await a.post('/api/regras/livre', { a: 1 }, { cabecalhos: { 'x-dx': valor } })).status, 403, `X-DX: ${JSON.stringify(valor)}`);
  }
  // Formulário comum de outro site (o que um navegador envia sem pedir licença) nunca chega ao manipulador.
  const tipos = [null, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/jsonx', 'text/json', 'application/xml',
    'text/plain; application/json', 'application/json-patch+json', 'json', '*/*'];
  for (const tipo of tipos) {
    const r = await a.post('/api/regras/livre', '{"a":1}', { tipo });
    assert.deepEqual([r.status, r.corpo], [415, { erro: 'Formato não aceito: o envio tem de ser JSON.' }], `tipo ${tipo}`);
  }
  assert.deepEqual(rodou, []);
  for (const tipo of ['application/json', 'application/json; charset=utf-8', 'application/json;charset=UTF-8', 'Application/JSON', ' application/json ']) {
    assert.equal((await a.post('/api/regras/livre', '{"a":1}', { tipo })).status, 200, `tipo ${tipo}`);
  }
  assert.equal(rodou.length, 5);
  // O GET não precisa de nenhum dos dois.
  assert.equal((await a.get('/api/regras/livre')).status, 200);
});

test('POST: corpo tem de ser um objeto JSON', async (t) => {
  const a = await subir(t, { modulosExtras: { ctx: moduloCtx() } });
  const eco = (corpo, o) => a.post('/api/ctx/eco', corpo, o);
  const ok = await eco({ nome: 'João', lista: [1, 2, { x: null }], n: 1.5, sim: true, 'chave com espaço': 'ç' });
  assert.deepEqual([ok.status, ok.corpo.corpo], [200, { nome: 'João', lista: [1, 2, { x: null }], n: 1.5, sim: true, 'chave com espaço': 'ç' }]);
  assert.deepEqual((await eco('')).corpo, { corpo: {}, chaves: [], q: [] }, 'corpo vazio vale {}');
  assert.deepEqual((await eco('  {"a" : 1}\n')).corpo.corpo, { a: 1 });
  assert.deepEqual((await a.post('/api/ctx/eco?x=1&y=2', { a: 1 })).corpo.q, [['x', '1'], ['y', '2']], 'POST também recebe a consulta');
  for (const ruim of ['{', '{"a":1', "{'a':1}", '{a:1}', '{"a":1}}', '[1,', 'undefined', 'NaN', '{"a":1}{"b":2}', '\u0000', '{"a":"\n"}', Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x3a, 0x31, 0x7d])]) {
    const r = await eco(ruim);
    assert.deepEqual([r.status, r.corpo], [400, { erro: 'JSON inválido.' }], String(ruim));
  }
  for (const naoObjeto of ['[]', '[{"a":1}]', '"texto"', '5', 'null', 'true', 'false', '0']) {
    const r = await eco(naoObjeto);
    assert.deepEqual([r.status, r.corpo], [400, { erro: 'O envio tem de ser um objeto JSON.' }], naoObjeto);
  }
  // "__proto__" vindo de fora não entra no objeto (um Object.assign com o corpo trocaria o protótipo do destino).
  const proto = await eco('{"__proto__": {"admin": true}, "a": 1, "dentro": {"__proto__": {"x": 1}, "b": 2}, "constructor": 3}');
  assert.equal(proto.status, 200);
  assert.deepEqual(proto.corpo.chaves, ['a', 'dentro', 'constructor']);
  assert.deepEqual(proto.corpo.corpo, { a: 1, dentro: { b: 2 }, constructor: 3 });
  assert.equal({}.admin, undefined);
});

test('POST: limite de corpo — padrão de 262144 bytes, corpoMax por rota, 413 limpo acima disso', async (t) => {
  const tamanhos = [];
  const a = await subir(t, { modulosExtras: { limite: (app) => {
    const mede = (ctx) => { const n = Buffer.byteLength(JSON.stringify(ctx.corpo)); tamanhos.push(n); return { n }; };
    app.post('/api/limite/padrao', { livre: true }, mede);
    app.post('/api/limite/pequeno', { livre: true, corpoMax: 100 }, mede);
    app.post('/api/limite/arquivo', { modulo: 'prazos', acao: 'editar', corpoMax: 14_500_000 }, mede);
  } } });
  assert.deepEqual(a.app.rotas.filter((r) => r.modulo === 'limite').map((r) => r.corpoMax), [262144, 100, 14500000]);
  const corpoDe = (bytes) => `{"a":"${'x'.repeat(bytes - 8)}"}`;            // JSON com exatamente "bytes" bytes
  assert.equal(Buffer.byteLength(corpoDe(262144)), 262144);
  const GRANDE = { erro: 'O envio passa do tamanho permitido.' };

  const noLimite = await a.post('/api/limite/padrao', corpoDe(262144));
  assert.deepEqual([noLimite.status, noLimite.corpo], [200, { n: 262144 }]);
  const umAMais = await a.post('/api/limite/padrao', corpoDe(262145));
  assert.deepEqual([umAMais.status, umAMais.corpo], [413, GRANDE]);
  conferirSeguranca(umAMais, '413');
  assert.equal((await a.post('/api/limite/padrao', corpoDe(600000))).status, 413);

  assert.equal((await a.post('/api/limite/pequeno', corpoDe(100))).status, 200);
  assert.deepEqual((await a.post('/api/limite/pequeno', corpoDe(101))).corpo, GRANDE);
  // O limite conta bytes, não letras: cada "ç" são 2 bytes.
  assert.equal((await a.post('/api/limite/pequeno', `{"a":"${'ç'.repeat(46)}"}`)).status, 200);
  assert.equal((await a.post('/api/limite/pequeno', `{"a":"${'ç'.repeat(47)}"}`)).status, 413);

  const arquivo = await a.post('/api/limite/arquivo', corpoDe(3_000_000), { usuario: 905 });
  assert.deepEqual([arquivo.status, arquivo.corpo], [200, { n: 3_000_000 }], 'rota de arquivo aceita corpo grande');
  assert.deepEqual(tamanhos, [262144, 100, 100, 3_000_000], 'o manipulador só rodou nos envios dentro do limite');

  // Depois de um 413 o servidor continua atendendo.
  assert.equal((await a.post('/api/limite/pequeno', { a: 1 })).status, 200);
});

test('POST: corpo em pedaços (sem Content-Length) e exagero que derruba a conexão', async (t) => {
  const a = await subir(t, { modulosExtras: { limite: (app) => {
    app.post('/api/limite/pequeno', { livre: true, corpoMax: 100 }, (ctx) => ({ n: JSON.stringify(ctx.corpo).length }));
  } } });
  const cabeca = (extra) => `POST /api/limite/pequeno HTTP/1.1\r\nHost: x\r\nConnection: close\r\nx-vibe-user-id: 901\r\nX-DX: 1\r\nContent-Type: application/json\r\n${extra}\r\n`;
  const pedaco = (texto) => `${Buffer.byteLength(texto).toString(16)}\r\n${texto}\r\n`;
  // Em pedaços, dentro do limite.
  const dentro = await bruto(a.porta, `${cabeca('Transfer-Encoding: chunked\r\n')}${pedaco('{"a":')}${pedaco('"xyz"}')}0\r\n\r\n`);
  assert.equal(dentro.status, 200);
  assert.match(dentro.corpo, /"n":11/);
  // Em pedaços, acima do limite (até 4x): o resto é lido e descartado e a resposta é um 413 normal.
  const acima = await bruto(a.porta, `${cabeca('Transfer-Encoding: chunked\r\n')}${pedaco(`{"a":"${'x'.repeat(150)}`)}${pedaco('"}')}0\r\n\r\n`);
  assert.equal(acima.status, 413);
  assert.match(acima.corpo, /O envio passa do tamanho permitido\./);
  conferirSeguranca(acima, '413 em pedaços');
  // Exagero em pedaços (mais de 4x o limite) sem nunca terminar o envio: 413 e a conexão é fechada pelo servidor.
  const inicio = Date.now();
  const exagero = await bruto(a.porta, `${cabeca('Transfer-Encoding: chunked\r\n')}${pedaco('x'.repeat(300))}${pedaco('x'.repeat(300))}`);
  assert.equal(exagero.status, 413);
  assert.equal(exagero.cabecalhos.connection, 'close');
  assert.ok(Date.now() - inicio < 3000, 'não ficou esperando o resto do envio');
  // Exagero declarado no Content-Length: recusado sem ler o corpo.
  const declarado = await bruto(a.porta, `${cabeca('Content-Length: 50000000\r\n')}{"a":"`);
  assert.equal(declarado.status, 413);
  assert.equal(declarado.cabecalhos.connection, 'close');
  conferirSeguranca(declarado, '413 declarado');
  // Envio interrompido no meio (o cliente desiste): nada quebra e o servidor segue atendendo.
  await new Promise((ok) => {
    const s = net.connect(a.porta, '127.0.0.1', () => { s.write(`${cabeca('Content-Length: 80\r\n')}{"a":"pela met`); setTimeout(() => { s.destroy(); ok(); }, 40); });
    s.on('error', () => {});
  });
  await esperar(40);
  assert.equal((await a.post('/api/limite/pequeno', { a: 1 })).status, 200);
});

test('conexão reaproveitada: depois de um POST recusado (com corpo), o pedido seguinte na mesma conexão é atendido certo', async (t) => {
  const a = await subir(t, { modulosExtras: { ka: (app) => {
    app.post('/api/ka/pequeno', { perfis: ['diretor'], corpoMax: 100 }, (ctx) => ({ chaves: Object.keys(ctx.corpo) }));
  } } });
  const agente = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agente.destroy());
  const pedir = (metodo, caminho, cabecalhos = {}, corpo) => new Promise((ok, falha) => {
    const req = http.request({ host: '127.0.0.1', port: a.porta, method: metodo, path: caminho, agent: agente, headers: { 'x-vibe-user-id': '901', ...cabecalhos } }, (res) => {
      const partes = [], conexao = res.socket.localPort;          // no fim da resposta o soquete já voltou para o agente
      res.on('data', (p) => partes.push(p));
      res.on('end', () => ok({ status: res.statusCode, corpo: JSON.parse(Buffer.concat(partes).toString('utf8')), conexao, fecha: res.headers.connection === 'close' }));
    });
    req.on('error', falha);
    req.end(corpo);
  });
  const JSON_OK = { 'content-type': 'application/json', 'x-dx': '1' };
  const corpoDe = (bytes) => `{"a":"${'x'.repeat(bytes - 8)}"}`;
  const primeira = await pedir('GET', '/saude');
  const recusas = [
    [403, { 'content-type': 'application/json' }, corpoDe(60)],                                  // sem X-DX
    [403, { ...JSON_OK, 'x-vibe-user-id': '905' }, corpoDe(90)],                                 // regra de acesso
    [415, { 'x-dx': '1', 'content-type': 'text/plain' }, corpoDe(70)],
    [413, JSON_OK, corpoDe(150)],                                                                // acima do limite, até 4x: lido e descartado
    [400, JSON_OK, '{"a":'],
    [401, { ...JSON_OK, 'x-vibe-user-id': '' }, corpoDe(80)],
  ];
  for (const [status, cabecalhos, corpo] of recusas) {
    const r = await pedir('POST', '/api/ka/pequeno', cabecalhos, corpo);
    assert.equal(r.status, status);
    assert.equal(r.conexao, primeira.conexao, `${status}: a conexão continua a mesma`);
    // O corpo do pedido recusado não pode "sobrar" e ser lido como o começo do pedido seguinte.
    const depois = await pedir('POST', '/api/ka/pequeno', JSON_OK, '{"depois":1}');
    assert.deepEqual([depois.status, depois.corpo, depois.conexao], [200, { chaves: ['depois'] }, primeira.conexao], `depois de ${status}`);
  }
  // Exagero (mais de 4x o limite): 413 e o servidor fecha a conexão; o pedido seguinte abre outra e é atendido.
  const exagero = await pedir('POST', '/api/ka/pequeno', JSON_OK, corpoDe(900));
  assert.deepEqual([exagero.status, exagero.fecha], [413, true]);
  const nova = await pedir('GET', '/saude');
  assert.equal(nova.status, 200);
  assert.notEqual(nova.conexao, primeira.conexao);
});

test('POST com "Expect: 100-continue" (como o curl faz com corpo grande) é atendido normalmente', async (t) => {
  const a = await subir(t, { modulosExtras: { ctx: moduloCtx() } });
  const resposta = await new Promise((ok) => {
    const s = net.connect(a.porta, '127.0.0.1');
    let texto = '', enviouCorpo = false;
    s.on('data', (p) => {
      texto += p.toString('utf8');
      if (!enviouCorpo && texto.includes('100 Continue')) { enviouCorpo = true; s.write('{"a":1}'); }
    });
    s.on('error', () => {});
    s.on('close', () => ok(texto));
    s.setTimeout(4000, () => s.destroy());
    s.on('connect', () => s.write('POST /api/ctx/eco HTTP/1.1\r\nHost: x\r\nConnection: close\r\nx-vibe-user-id: 901\r\nX-DX: 1\r\nContent-Type: application/json\r\nContent-Length: 7\r\nExpect: 100-continue\r\n\r\n'));
  });
  assert.match(resposta, /^HTTP\/1\.1 100 Continue\r\n/);
  assert.match(resposta, /HTTP\/1\.1 200 OK\r\n/);
  assert.match(resposta, /"corpo":\{"a":1\}/);
});

// ---------- erros ----------

test('erro: exceção qualquer vira 500 genérico; o detalhe fica só no console, sem cabeçalho, consulta nem corpo do pedido', async (t) => {
  const erros = escutarErros(t);
  const circular = {};
  circular.eu = circular;
  const a = await subir(t, { modulosExtras: { falha: (app) => {
    app.post('/api/falha/quebra', { livre: true }, () => { throw new Error('detalhe-interno: tabela xyz, linha 42'); });
    app.get('/api/falha/assincrona', { livre: true }, async () => { await null; throw new TypeError('detalhe-interno-assincrono'); });
    app.get('/api/falha/promessa', { livre: true }, () => Promise.reject(new RangeError('detalhe-interno-rejeitado')));
    app.get('/api/falha/texto', { livre: true }, () => { throw 'detalhe-interno-em-texto'; });       // eslint-disable-line no-throw-literal
    app.get('/api/falha/nulo', { livre: true }, () => { throw null; });                              // eslint-disable-line no-throw-literal
    app.get('/api/falha/indefinido', { livre: true }, () => { throw undefined; });                   // eslint-disable-line no-throw-literal
    app.get('/api/falha/banco', { livre: true }, (ctx) => ctx.db.all('SELECT * FROM tabela_que_nao_existe'));
    app.get('/api/falha/bigint', { livre: true }, () => ({ n: 10n }));
    app.get('/api/falha/circular', { livre: true }, () => circular);
    app.get('/api/falha/ok', { livre: true }, () => ({ ok: true }));
  } } });
  const r = await a.post('/api/falha/quebra?token=consulta-secreta', { senha: 'corpo-secreto' }, {
    cabecalhos: { 'x-segredo': 'cabecalho-secreto', cookie: 'sessao=cookie-secreto', authorization: 'Bearer autorizacao-secreta', 'x-vibe-user-name-encoded': 'Nome%20Secreto' },
  });
  assert.equal(r.status, 500);
  assert.deepEqual(r.corpo, { erro: GENERICO });
  assert.match(r.cabecalhos['content-type'], /^application\/json/);
  conferirSeguranca(r, '500');
  const log = erros.join('\n');
  assert.match(log, /POST \/api\/falha\/quebra /, 'o registro diz método e caminho');
  assert.match(log, /detalhe-interno: tabela xyz, linha 42/, 'e o detalhe');
  for (const segredo of ['consulta-secreta', 'corpo-secreto', 'cabecalho-secreto', 'cookie-secreto', 'autorizacao-secreta', 'Nome Secreto', 'Nome%20Secreto']) {
    assert.ok(!log.includes(segredo), `o registro não leva ${segredo}`);
  }

  const casos = { assincrona: 'detalhe-interno-assincrono', promessa: 'detalhe-interno-rejeitado', texto: 'detalhe-interno-em-texto', nulo: 'null', indefinido: 'undefined', banco: 'tabela_que_nao_existe', bigint: 'BigInt', circular: 'circular' };
  for (const [caso, noRegistro] of Object.entries(casos)) {
    erros.length = 0;
    const x = await a.get(`/api/falha/${caso}`);
    assert.deepEqual([x.status, x.corpo], [500, { erro: GENERICO }], caso);
    assert.ok(!JSON.stringify(x.corpo).includes('detalhe-interno') && !x.bytes.toString().includes('tabela_que'), caso);
    assert.equal(erros.length, 1, `${caso}: uma linha no registro`);
    assert.ok(erros[0].toLowerCase().includes(noRegistro.toLowerCase()), `${caso}: o registro traz ${noRegistro}`);
    assert.ok(erros[0].includes(`GET /api/falha/${caso}`), caso);
  }
  // Nenhuma dessas falhas derruba o servidor.
  assert.deepEqual((await a.get('/api/falha/ok')).corpo, { ok: true });
});

test('erro: Erro(status, mensagem) — e qualquer exceção com status de 400 a 599 e mensagem — vira { erro: mensagem }', async (t) => {
  class ErroDoBitrix extends Error { constructor(status, msg, detalhe) { super(msg); this.status = status; this.detalhe = detalhe; } }
  const CASOS = [
    [() => new Erro(400, 'Informe o motivo do reagendamento.'), 400, 'Informe o motivo do reagendamento.'],
    [() => new Erro(404, 'Prazo não encontrado.'), 404, 'Prazo não encontrado.'],
    [() => new Erro(409, 'Este prazo já foi cumprido.'), 409, 'Este prazo já foi cumprido.'],
    [() => new Erro(422, 'CPF inválido.'), 422, 'CPF inválido.'],
    [() => new Erro(599, 'limite de cima'), 599, 'limite de cima'],
    [() => new ErroDoBitrix(503, 'Bitrix24 não conectado.'), 503, 'Bitrix24 não conectado.'],
    [() => new ErroDoBitrix(502, 'O Bitrix24 não respondeu. Tente de novo.', 'detalhe-so-do-registro: QUERY_LIMIT_EXCEEDED'), 502, 'O Bitrix24 não respondeu. Tente de novo.'],
    [() => Object.assign(new Error('com status solto'), { status: 403 }), 403, 'com status solto'],
    [() => ({ status: 418, message: 'objeto simples com status e mensagem' }), 418, 'objeto simples com status e mensagem'],
    // Fora da faixa, ou sem mensagem de texto: não é resposta para a pessoa, é defeito → 500 genérico.
    [() => new Erro(200, 'status-fora-da-faixa'), 500, GENERICO],
    [() => new Erro(302, 'status-fora-da-faixa'), 500, GENERICO],
    [() => new Erro(399, 'status-fora-da-faixa'), 500, GENERICO],
    [() => new Erro(600, 'status-fora-da-faixa'), 500, GENERICO],
    [() => new Erro(99, 'status-fora-da-faixa'), 500, GENERICO],
    [() => new Erro('404', 'status-em-texto'), 500, GENERICO],
    [() => new Erro(404.5, 'status-quebrado'), 500, GENERICO],
    [() => new Erro(NaN, 'status-nan'), 500, GENERICO],
    [() => ({ status: 400, message: 12345 }), 500, GENERICO],
    [() => ({ status: 400 }), 500, GENERICO],
  ];
  const erros = escutarErros(t);
  const a = await subir(t, { modulosExtras: { erro: (app) => {
    app.get('/api/erro/caso', { livre: true }, (ctx) => { throw CASOS[Number(ctx.q.get('n'))][0](); });
    app.post('/api/erro/caso', { livre: true }, async (ctx) => { throw CASOS[Number(ctx.corpo.n)][0](); });
  } } });
  for (const [n, [, status, mensagem]] of CASOS.entries()) {
    erros.length = 0;
    const r = await a.get(`/api/erro/caso?n=${n}`);
    assert.deepEqual([r.status, r.corpo], [status, { erro: mensagem }], `caso ${n}`);
    conferirSeguranca(r, `caso ${n}`);
    assert.deepEqual((await a.post('/api/erro/caso', { n })).corpo, { erro: mensagem }, `caso ${n} (POST)`);
    // Recusa esperada (4xx) não suja o registro; 5xx fica registrado.
    assert.equal(erros.length, status >= 500 ? 2 : 0, `caso ${n}: linhas no registro`);
  }
  // O detalhe técnico do erro do Bitrix24 vai para o registro, nunca para a resposta.
  erros.length = 0;
  const comDetalhe = await a.get('/api/erro/caso?n=6');
  assert.ok(!comDetalhe.bytes.toString().includes('detalhe-so-do-registro'));
  assert.match(erros.join('\n'), /GET \/api\/erro\/caso 502 detalhe-so-do-registro: QUERY_LIMIT_EXCEEDED/);
});

test('registro de erro: endereço de webhook e valor de chave do ambiente nunca são impressos', async (t) => {
  const erros = escutarErros(t);
  const chave = 'valor-de-chave-so-deste-teste-9f2c71';
  process.env.DX_TESTE_API_KEY = chave;
  t.after(() => { delete process.env.DX_TESTE_API_KEY; });
  const a = await subir(t, { modulosExtras: { vaza: (app) => {
    app.get('/api/vaza/webhook', { livre: true }, () => { throw new Error('falhou ao chamar https://exemplo.bitrix24.com.br/rest/17/abcDEF123456ghij/crm.deal.list'); });
    app.get('/api/vaza/chave', { livre: true }, () => { throw new Error(`o servidor respondeu 401 para a chave ${chave}`); });
    app.get('/api/vaza/detalhe', { livre: true }, () => { throw Object.assign(new Error('Bitrix24 fora do ar.'), { status: 502, detalhe: `POST https://x.bitrix24.com.br/rest/1/zzzzzzzz99999999/batch com ${chave}` }); });
  } } });
  for (const caso of ['webhook', 'chave', 'detalhe']) assert.ok((await a.get(`/api/vaza/${caso}`)).status >= 500);
  const log = erros.join('\n');
  assert.ok(!log.includes('abcDEF123456ghij') && !log.includes('zzzzzzzz99999999'), 'o segredo do webhook não aparece');
  assert.ok(!log.includes(chave), 'o valor da chave não aparece');
  assert.match(log, /\/rest\/17\/\[segredo\]/);
  assert.match(log, /\/rest\/1\/\[segredo\]/);
  assert.match(log, /para a chave \[segredo\]/);
});

// ---------- o que o manipulador devolve ----------

test('resposta: o que o manipulador devolve vai como JSON 200', async (t) => {
  const a = await subir(t, { modulosExtras: { r: (app) => {
    app.get('/api/r/objeto', { livre: true }, () => ({ nome: 'João', n: 1.5, lista: [1, null], data: new Date('2026-12-12T15:00:00.000Z'), fora: undefined }));
    app.get('/api/r/lista', { livre: true }, () => [1, 2]);
    app.get('/api/r/nada', { livre: true }, () => undefined);
    app.get('/api/r/nulo', { livre: true }, () => null);
    app.get('/api/r/promessa', { livre: true }, () => Promise.resolve({ ok: true }));
    // "arquivo" só é anexo quando traz bytes; metadado de arquivo é resposta comum.
    app.get('/api/r/metadado', { livre: true }, () => ({ arquivo: { id: 12, nome: 'contrato.pdf', tamanho: 300 } }));
    app.get('/api/r/arquivo-texto', { livre: true }, () => ({ arquivo: { nome: 'a.txt', tipo: 'text/plain', bytes: 'não é binário' } }));
    app.get('/api/r/arquivo-nulo', { livre: true }, () => ({ arquivo: null }));
  } } });
  const casos = {
    // Quem termina sem devolver nada responde {} (a casca trata null como resposta inesperada); null pedido às claras sai como null.
    objeto: { nome: 'João', n: 1.5, lista: [1, null], data: '2026-12-12T15:00:00.000Z' }, lista: [1, 2], nada: {}, nulo: null, promessa: { ok: true },
    metadado: { arquivo: { id: 12, nome: 'contrato.pdf', tamanho: 300 } }, 'arquivo-texto': { arquivo: { nome: 'a.txt', tipo: 'text/plain', bytes: 'não é binário' } }, 'arquivo-nulo': { arquivo: null },
  };
  for (const [caso, esperado] of Object.entries(casos)) {
    const r = await a.get(`/api/r/${caso}`);
    assert.equal(r.status, 200, caso);
    assert.equal(r.cabecalhos['content-type'], 'application/json; charset=utf-8', caso);
    assert.equal(r.cabecalhos['content-disposition'], undefined, caso);
    assert.equal(Number(r.cabecalhos['content-length']), r.bytes.length, caso);
    assert.deepEqual(r.corpo, esperado, caso);
    conferirSeguranca(r, caso);
  }
});

test('anexo: { arquivo: { nome, tipo, bytes } } sai como download, com nome saneado e tipo de lista fechada', async (t) => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from([0, 1, 2, 255, 254, 253]), Buffer.from('\nfim')]);
  const grande = Buffer.alloc(2_500_000, 7);
  const ARQUIVOS = {
    pdf: { nome: 'Relatório de prazos – dezembro.pdf', tipo: 'application/pdf', bytes: PDF },
    planilha: { nome: 'planilha.xlsx', bytes: new Uint8Array([80, 75, 3, 4]) },                // sem tipo: vale a extensão; Uint8Array serve
    html: { nome: 'pagina.html', tipo: 'text/html', bytes: Buffer.from('<script>alert(1)</script>') },
    svg: { nome: 'desenho.svg', tipo: 'image/svg+xml', bytes: Buffer.from('<svg onload="alert(1)"/>') },
    disfarce: { nome: 'contrato.pdf', tipo: 'text/html; charset=utf-8', bytes: Buffer.from('<html>') },
    maiusculo: { nome: 'FOTO.JPG', tipo: 'IMAGE/JPEG', bytes: Buffer.from([255, 216, 255]) },
    semextensao: { nome: 'LEIAME', bytes: Buffer.from('x') },
    vazio: { nome: 'vazio.txt', tipo: 'text/plain', bytes: Buffer.alloc(0) },
    grande: { nome: 'grande.zip', tipo: 'application/zip', bytes: grande },
    caminho: { nome: '../../etc/passwd', bytes: Buffer.from('x') },
    windows: { nome: 'C:\\Users\\x\\segredo.docx', bytes: Buffer.from('x') },
    injecao: { nome: 'a\r\nSet-Cookie: sessao=1\r\n\r\n<html>.pdf', bytes: Buffer.from('x') },
    aspas: { nome: 'contrato "final"; filename=outro.exe.pdf', bytes: Buffer.from('x') },
    simbolos: { nome: "Contrato (v2) d'Ávila & filhos 100%*.pdf", bytes: Buffer.from('x') },
    invertido: { nome: 'contrato\u202Efdp.exe', bytes: Buffer.from('x') },
    pontos: { nome: '  ...oculto.txt.  ', bytes: Buffer.from('x') },
    semnome: { nome: '', bytes: Buffer.from('x') },
    sopontos: { nome: '..', bytes: Buffer.from('x') },
    indefinido: { bytes: Buffer.from('x') },
    longo: { nome: `${'ç'.repeat(400)}.pdf`, bytes: Buffer.from('x') },
    emoji: { nome: 'prazo 🙂 \ud800 solto.pdf', bytes: Buffer.from('x') },
  };
  const a = await subir(t, { modulosExtras: { anexo: (app) => {
    app.get('/api/anexo/baixar', { livre: true }, (ctx) => ({ arquivo: ARQUIVOS[ctx.q.get('qual')] }));
  } } });
  const baixar = async (qual) => {
    const r = await a.get(`/api/anexo/baixar?qual=${qual}`, { usuario: 905 });
    assert.equal(r.status, 200, qual);
    conferirSeguranca(r, `anexo ${qual}`);
    const cd = r.cabecalhos['content-disposition'];
    const m = /^attachment; filename="([^"\\]*)"; filename\*=UTF-8''([A-Za-z0-9!#$&+.^_`|~%-]+)$/.exec(cd);
    assert.ok(m, `${qual}: Content-Disposition bem formado (${cd})`);
    assert.match(m[1], /^[\x20-\x7e]*$/, `${qual}: o nome simples é ASCII`);
    const nome = decodeURIComponent(m[2]);
    assert.ok(!/[\\/:*?"<>|\u0000-\u001f\u007f\u202e]/.test(nome), `${qual}: nome sem separador de pasta nem caractere de controle (${JSON.stringify(nome)})`);
    assert.ok(!/^[ .]|[ .]$/.test(nome) && nome.length > 0, `${qual}: nome sem ponto ou espaço nas pontas`);
    assert.equal(Number(r.cabecalhos['content-length']), r.bytes.length, qual);
    return { tipo: r.cabecalhos['content-type'], cd, simples: m[1], nome, bytes: r.bytes };
  };

  const pdf = await baixar('pdf');
  assert.equal(pdf.tipo, 'application/pdf');
  assert.equal(pdf.cd, "attachment; filename=\"Relatorio de prazos _ dezembro.pdf\"; filename*=UTF-8''Relat%C3%B3rio%20de%20prazos%20%E2%80%93%20dezembro.pdf");
  assert.ok(pdf.bytes.equals(PDF), 'os bytes chegam iguais');
  const planilha = await baixar('planilha');
  assert.equal(planilha.tipo, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.deepEqual([...planilha.bytes], [80, 75, 3, 4]);
  // Tipo que o navegador executaria nunca sai pelo endereço do CRM: vira arquivo genérico (e é sempre download, nunca página).
  assert.equal((await baixar('html')).tipo, 'application/octet-stream');
  assert.equal((await baixar('svg')).tipo, 'application/octet-stream');
  assert.equal((await baixar('disfarce')).tipo, 'application/pdf');
  assert.equal((await baixar('maiusculo')).tipo, 'image/jpeg');
  assert.equal((await baixar('semextensao')).tipo, 'application/octet-stream');
  assert.equal((await baixar('vazio')).bytes.length, 0);
  assert.ok((await baixar('grande')).bytes.equals(grande));

  assert.equal((await baixar('caminho')).nome, '_.._etc_passwd');
  assert.equal((await baixar('windows')).nome, 'C__Users_x_segredo.docx');
  const injecao = await baixar('injecao');
  assert.equal(injecao.nome, 'aSet-Cookie_ sessao=1_html_.pdf');
  assert.equal(injecao.tipo, 'application/pdf');
  assert.equal((await a.get('/api/anexo/baixar?qual=injecao')).cabecalhos['set-cookie'], undefined, 'nome de arquivo não vira cabeçalho');
  assert.equal((await baixar('aspas')).nome, 'contrato _final_; filename=outro.exe.pdf');
  const simbolos = await baixar('simbolos');
  assert.equal(simbolos.nome, "Contrato (v2) d'Ávila & filhos 100%_.pdf");
  assert.equal(simbolos.simples, "Contrato (v2) d'Avila & filhos 100__.pdf");
  assert.match(simbolos.cd, /filename\*=UTF-8''Contrato%20%28v2%29%20d%27%C3%81vila%20%26%20filhos%20100%25_\.pdf$/);
  assert.equal((await baixar('invertido')).nome, 'contratofdp.exe');
  assert.equal((await baixar('pontos')).nome, 'oculto.txt');
  for (const qual of ['semnome', 'sopontos', 'indefinido']) assert.equal((await baixar(qual)).nome, 'arquivo', qual);
  const longo = await baixar('longo');
  assert.ok([...longo.nome].length <= 150 && longo.nome.endsWith('.pdf'), 'nome longo é cortado e guarda a extensão');
  assert.equal(longo.tipo, 'application/pdf');
  assert.match((await baixar('emoji')).nome, /^prazo 🙂 . solto\.pdf$/u);
});

test('anexo: a agenda (.ics) sai como text/calendar, pelo tipo pedido ou pela extensão — é o que o celular e o Outlook abrem direto', async (t) => {
  const ICS = Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//DEXSATA//CRM//PT-BR\r\nEND:VCALENDAR\r\n', 'utf8');
  const ARQUIVOS = {
    pedido: { nome: 'agenda-dexsata-2026-12-12.ics', tipo: 'text/calendar; charset=utf-8', bytes: ICS },      // como a rota de prazos pede
    semCharset: { nome: 'agenda', tipo: 'TEXT/CALENDAR', bytes: ICS },
    extensao: { nome: 'Agenda da semana.ICS', bytes: ICS },
    disfarce: { nome: 'agenda.ics', tipo: 'text/html', bytes: Buffer.from('<script>alert(1)</script>') },
  };
  const a = await subir(t, { modulosExtras: { anexo: (app) => {
    app.get('/api/anexo/agenda', { livre: true }, (ctx) => ({ arquivo: ARQUIVOS[ctx.q.get('qual')] }));
  } } });
  for (const qual of Object.keys(ARQUIVOS)) {
    const r = await a.get(`/api/anexo/agenda?qual=${qual}`, { usuario: 905 });
    assert.equal(r.status, 200, qual);
    conferirSeguranca(r, `agenda ${qual}`);
    assert.equal(r.cabecalhos['content-type'], 'text/calendar; charset=utf-8', `${qual}: tipo de calendário`);
    assert.match(r.cabecalhos['content-disposition'], /^attachment; /, `${qual}: sempre como download`);
    assert.ok(r.bytes.equals(ARQUIVOS[qual].bytes), `${qual}: os bytes chegam iguais`);
  }
  assert.match((await a.get('/api/anexo/agenda?qual=pedido', { usuario: 905 })).cabecalhos['content-disposition'], /filename="agenda-dexsata-2026-12-12\.ics"/);
});

// ---------- estáticos ----------

const MARCA_DE_FORA = 'CONTEUDO-DE-FORA-DA-PASTA-PUBLICA';
// Monta uma árvore com a pasta pública e, ao lado dela, arquivos que nunca podem ser servidos.
function arvorePublica() {
  const raiz = pastaNova('app');
  const pub = path.join(raiz, 'public'), telas = path.join(pub, 'telas');
  fs.mkdirSync(path.join(telas, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'server.js'), `// ${MARCA_DE_FORA}\n`);
  fs.writeFileSync(path.join(raiz, 'banco.js'), `// ${MARCA_DE_FORA}\n`);
  fs.writeFileSync(path.join(raiz, '.env'), `CHAVE=${MARCA_DE_FORA}\n`);
  fs.writeFileSync(path.join(pub, 'index.html'), '<!doctype html><html lang="pt-BR"><head><link rel="stylesheet" href="/base.css"></head><body><div id="app"></div>\n<script src="/base.js"></script>\n<!--TELAS-->\n</body></html>\n');
  fs.writeFileSync(path.join(pub, 'base.css'), 'body { color: #123; } /* ç */\n');
  fs.writeFileSync(path.join(pub, 'base.js'), "window.DX = { nome: 'ação' };\n");
  fs.writeFileSync(path.join(pub, 'icone.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><title>ícone</title></svg>\n');
  // Na pasta pública, mas fora da lista: não sai.
  fs.writeFileSync(path.join(pub, 'segredo.txt'), MARCA_DE_FORA);
  fs.writeFileSync(path.join(pub, '.env'), MARCA_DE_FORA);
  fs.writeFileSync(path.join(pub, 'index.html.bak'), MARCA_DE_FORA);
  fs.writeFileSync(path.join(pub, 'outro.css'), MARCA_DE_FORA);
  fs.writeFileSync(path.join(pub, 'base.js.map'), MARCA_DE_FORA);
  for (const nome of ['prazos', 'acervo', 'zeta-2', 'a_b', 'prazo', '9']) fs.writeFileSync(path.join(telas, `${nome}.js`), `DX.tela('${nome}');\n`);
  // Em public/telas, mas com nome fora de [a-z0-9_-] ou que não é arquivo comum: não entra na página nem é servido.
  for (const nome of ['Maiuscula.js', 'com espaco.js', 'ponto.min.js', '.oculto.js', 'acento-ç.js', 'x.txt', 'y.json', 'semextensao', 'z.JS', '$&.js']) fs.writeFileSync(path.join(telas, nome), MARCA_DE_FORA);
  fs.writeFileSync(path.join(telas, 'sub', 'dentro.js'), MARCA_DE_FORA);
  fs.mkdirSync(path.join(telas, 'pasta.js'));
  fs.symlinkSync(path.join(raiz, 'server.js'), path.join(telas, 'elo.js'));
  fs.symlinkSync(path.join(raiz, '.env'), path.join(pub, 'elo.css'));
  return { raiz, pub, telas };
}

// Auditoria do front (telas sob demanda): a casca baixava as 15 telas (~600 KB, 160 KB comprimidos) antes de abrir qualquer uma.
// Agora o <script> do base.js leva a lista "rota:arquivo" (data-telas) e a casca baixa só a tela aberta. Arquivo sem
// DX.tela('rota') reconhecível ('9' e 'a_b' não são nome de rota) continua indo por <script>, em ordem alfabética.
test('estáticos: a casca com a lista das telas sob demanda (data-telas no base.js), em ordem alfabética, e só os arquivos da lista — sem identidade', async (t) => {
  const { pub, telas } = arvorePublica();
  fs.writeFileSync(path.join(telas, 'prazos.js'), "DX.tela('prazos', {});\nDX.tela(\"prazos-extra\", {});\n// DX.tela('prazos') repetida não repete\nDX.tela('prazos', {});\n");
  const a = await subir(t, { pastas: { publico: pub } });
  const sem = { usuario: null };
  const casca = await a.get('/', sem);
  assert.equal(casca.status, 200);
  assert.equal(casca.cabecalhos['content-type'], 'text/html; charset=utf-8');
  conferirSeguranca(casca, '/');
  const scripts = [...casca.corpo.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)].map((m) => m[1]);
  const comVersao = (caminho) => `${caminho}?v=${versaoDe(fs.readFileSync(path.join(pub, caminho)))}`;
  assert.deepEqual(scripts, ['/base.js', '/telas/9.js', '/telas/a_b.js'].map(comVersao));
  const lista = /<script src="[^"]+" data-telas="([^"]+)"><\/script>/.exec(casca.corpo);
  assert.ok(lista, 'o base.js leva data-telas');
  assert.deepEqual(lista[1].split(' '), [['acervo', 'acervo'], ['prazo', 'prazo'], ['prazos', 'prazos'], ['prazos-extra', 'prazos'], ['zeta-2', 'zeta-2']].map(([r, n]) => `${r}:${comVersao(`/telas/${n}.js`)}`));
  assert.ok(casca.corpo.includes(`<link rel="stylesheet" href="${comVersao('/base.css')}">`), 'o estilo também vai com a versão');
  assert.ok(!casca.corpo.includes('<!--TELAS-->'));
  assert.ok(!/<script(?![^>]*\ssrc=)/.test(casca.corpo), 'nenhum script embutido na página');
  assert.equal((await a.get('/?v=2', sem)).status, 200);
  // A v0.1.0 abria em / e em /index.html: o endereço antigo continua entregando a mesma casca.
  const antigo = await a.get('/index.html', sem);
  assert.deepEqual([antigo.status, antigo.cabecalhos['content-type'], antigo.corpo], [200, 'text/html; charset=utf-8', casca.corpo]);
  conferirSeguranca(antigo, '/index.html');

  const tipos = { '/base.css': 'text/css; charset=utf-8', '/base.js': 'text/javascript; charset=utf-8', '/icone.svg': 'image/svg+xml', '/telas/prazos.js': 'text/javascript; charset=utf-8', '/telas/zeta-2.js': 'text/javascript; charset=utf-8', '/telas/9.js': 'text/javascript; charset=utf-8' };
  for (const [caminho, tipo] of Object.entries(tipos)) {
    const r = await a.get(caminho, sem);
    assert.equal(r.status, 200, caminho);
    assert.equal(r.cabecalhos['content-type'], tipo, caminho);
    assert.ok(r.bytes.equals(fs.readFileSync(path.join(pub, caminho))), `${caminho}: conteúdo igual ao do disco`);
    assert.equal(Number(r.cabecalhos['content-length']), r.bytes.length);
    conferirSeguranca(r, caminho, 'no-cache');
  }
  assert.equal((await a.get('/telas/prazos.js?v=3', sem)).status, 200, 'a consulta não muda o arquivo');
  // POST em estático não existe.
  assert.equal((await a.post('/base.css', {}, sem)).status, 404);
  assert.equal((await a.post('/', {})).status, 404);
});

test('estáticos: nada fora da lista sai — nem com "..", codificação, barra invertida, byte nulo ou caminho absoluto', async (t) => {
  const { raiz, pub } = arvorePublica();
  const a = await subir(t, { pastas: { publico: pub } });
  const tentativas = [
    // fora da lista, dentro da pasta pública
    '/segredo.txt', '/.env', '/index.html.bak', '/outro.css', '/base.js.map', '/elo.css', '/telas', '/telas/', '/telas/index.html',
    '/index.htm', '/INDEX.html', '/index.html/', '/index.html%00', '/index', '//index.html', '/telas/../index.html',
    '/telas/Maiuscula.js', '/telas/com%20espaco.js', '/telas/ponto.min.js', '/telas/.oculto.js', '/telas/x.txt', '/telas/y.json', '/telas/semextensao', '/telas/z.JS',
    '/telas/elo.js', '/telas/pasta.js', '/telas/sub/dentro.js', '/telas/sub', '/telas/acento-%C3%A7.js', '/telas/$&.js',
    // variações de um caminho que existe: a comparação é exata
    '/base.CSS', '/Base.css', '//base.css', '/base.css/', '/./base.css', '/base.css%20', '/base%2Ecss', '/base.css%00', '/base.css;x', '/telas/prazos', '/telas/prazos.js/',
    '/telas//prazos.js', '/telas/./prazos.js', '/TELAS/prazos.js', '/telas/PRAZOS.js', '/telas%2Fprazos.js', '/telas/prazos%2Ejs', '/telas/prazos.js%00', '/telas/prazos.js%00.png',
    '/telas/../base.css', '/telas/../telas/prazos.js', '/x/../base.css',
    // sair da pasta
    '/telas/../server.js', '/telas/../../server.js', '/../server.js', '/..', '/../', '/telas/..', '/telas/../../../../../../etc/passwd', '/telas/..%2fserver.js', '/telas/..%2Fserver.js',
    '/telas/%2e%2e/server.js', '/telas/%2E%2E/%2E%2E/server.js', '/%2e%2e/server.js', '/%2e%2e%2fserver.js', '/telas/%2e%2e%2f%2e%2e%2fbanco.js', '/telas/.%2e/server.js', '/telas/%252e%252e/server.js',
    '/telas/..%c0%afserver.js', '/telas/..%5cserver.js', '/telas/..%5C..%5Cserver.js', '/telas\\..\\server.js', '/telas/..\\server.js', '\\server.js', '/telas\\prazos.js', '/..\\..\\.env',
    '/%00', '/telas/%00', '/telas/../server.js%00.js', '/server.js', '/banco.js', '/.env%00.css',
    // caminho absoluto no lugar do caminho do pedido
    `${raiz}/server.js`, `/${raiz}/server.js`, `/telas/${raiz}/server.js`, '/etc/passwd', '//etc/passwd', '/telas//etc/passwd', '/C:/Windows/win.ini', '/telas/C:\\Windows\\win.ini',
    `file://${raiz}/server.js`, `/file://${raiz}/server.js`, 'http://127.0.0.1/base.css', 'http://localhost/telas/../server.js',
  ];
  for (const caminho of tentativas) {
    for (const usuario of [null, 901]) {
      const r = await a.get(caminho, { usuario });
      assert.ok(r.status === 404 || r.status === 400, `${caminho}: ${r.status}`);
      assert.ok(!r.bytes.includes(MARCA_DE_FORA), `${caminho}: nada de fora da lista na resposta`);
      assert.ok(!r.bytes.includes('DX.tela') && !r.bytes.includes('window.DX'), `${caminho}: nem arquivo da lista por caminho torto`);
      if (r.status === 404) assert.deepEqual(r.corpo, { erro: 'Endereço não encontrado.' }, caminho);
      conferirSeguranca(r, caminho);
    }
  }
  // O que o cliente HTTP do Node nem aceita enviar, escrito direto no soquete.
  const linhas = [
    'GET /telas/prazos.js\u0000.png HTTP/1.1', 'GET /telas/../server.js\u0000 HTTP/1.1', 'GET /\u0000 HTTP/1.1', 'GET /telas/..\\..\\server.js HTTP/1.1',
    'GET telas/../server.js HTTP/1.1', 'GET ../server.js HTTP/1.1', 'GET server.js HTTP/1.1', `GET ${raiz}/server.js HTTP/1.1`, 'GET /base.css\t HTTP/1.1', 'GET /telas/prazos.js /server.js HTTP/1.1',
    'GET /telas/\u00e7.js HTTP/1.1', 'GET * HTTP/1.1', `GET file://${raiz}/server.js HTTP/1.1`,
  ];
  for (const linha of linhas) {
    const r = await bruto(a.porta, `${linha}\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.ok(r.status === 404 || r.status === 400, `${JSON.stringify(linha)}: ${r.status}`);
    assert.ok(!r.texto.includes(MARCA_DE_FORA) && !r.texto.includes('DX.tela'), JSON.stringify(linha));
    conferirSeguranca(r, JSON.stringify(linha));
  }
});

test('estáticos: fora do modo de desenvolvimento ficam na memória; com dev, são relidos do disco a cada pedido', async (t) => {
  const fixo = arvorePublica(), vivo = arvorePublica();
  const a = await subir(t, { pastas: { publico: fixo.pub } });
  const d = await subir(t, { pastas: { publico: vivo.pub }, dev: true });
  for (const arv of [fixo, vivo]) {
    fs.writeFileSync(path.join(arv.pub, 'base.css'), 'body { color: red; }\n');
    fs.writeFileSync(path.join(arv.telas, 'nova.js'), "DX.tela('nova');\n");
    fs.rmSync(path.join(arv.telas, 'acervo.js'));
  }
  const sem = { usuario: null };
  // Memória: continua servindo o que leu na partida.
  assert.match((await a.get('/base.css', sem)).corpo, /#123/);
  assert.equal((await a.get('/telas/nova.js', sem)).status, 404);
  assert.equal((await a.get('/telas/acervo.js', sem)).status, 200);
  assert.ok(!(await a.get('/', sem)).corpo.includes('/telas/nova.js'));
  // Desenvolvimento: o que está no disco agora.
  assert.match((await d.get('/base.css', sem)).corpo, /red/);
  assert.equal((await d.get('/telas/nova.js', sem)).status, 200);
  assert.equal((await d.get('/telas/acervo.js', sem)).status, 404);
  const casca = (await d.get('/', sem)).corpo;
  assert.ok(/data-telas="[^"]*\bnova:\/telas\/nova\.js\?v=/.test(casca) && casca.includes(`nova:/telas/nova.js?v=${versaoDe(Buffer.from("DX.tela('nova');\n"))}`) && !casca.includes('/telas/acervo.js'));
  // E continua sendo lista branca: arquivo novo fora do padrão não passa a ser servido.
  fs.writeFileSync(path.join(vivo.pub, 'novo.txt'), MARCA_DE_FORA);
  assert.equal((await d.get('/novo.txt', sem)).status, 404);
  assert.equal((await d.get('/telas/../server.js', sem)).status, 404);
});

// Auditoria do front: com dev, cada pedido de estático recomprimia a pasta inteira (brotli 11 de ~600 KB, mais de 1 s de laço
// travado por pedido; a casca com 17 arquivos levava ~20 s para abrir). Agora só o arquivo que mudou é comprimido de novo.
test('estáticos com dev: a compressão fica guardada pela versão; arquivo mudado sai comprimido de novo, com a versão nova', async (t) => {
  const zlib = require('node:zlib');
  const { pub } = arvorePublica();
  const grande = (marca) => `window.X = '${marca}';\n${Array.from({ length: 6000 }, (_, i) => `// linha ${i} ${(i * 7919) % 104729}\n`).join('')}`;
  fs.writeFileSync(path.join(pub, 'base.js'), grande('um'));
  const d = await subir(t, { pastas: { publico: pub }, dev: true });
  const sem = { usuario: null, cabecalhos: { 'accept-encoding': 'br' } };
  await d.get('/base.js', sem);                                   // primeira vez: comprime
  const ini = process.hrtime.bigint();
  for (let i = 0; i < 5; i++) assert.equal((await d.get('/base.js', sem)).status, 200);
  const ms = Number(process.hrtime.bigint() - ini) / 1e6;
  assert.ok(ms < 400, `5 pedidos sem mudança no disco não recomprimem (levaram ${Math.round(ms)} ms)`);
  fs.writeFileSync(path.join(pub, 'base.js'), grande('dois'));
  const r = await d.get('/base.js', sem);
  assert.equal(r.cabecalhos['content-encoding'], 'br');
  assert.match(zlib.brotliDecompressSync(r.bytes).toString('utf8'), /^window\.X = 'dois';/);
  assert.equal(r.cabecalhos.etag, `"${versaoDe(fs.readFileSync(path.join(pub, 'base.js')))}"`);
});

// M8 da auditoria: os estáticos saíam com no-store e sem compressão — cada abertura do CRM baixava uns 600 KB de novo.
test('estáticos: endereço com versão é guardado por um ano (immutable); sem versão, no-cache com ETag/304; a casca é no-store; gzip e brotli pelo Accept-Encoding', async (t) => {
  const { pub } = arvorePublica();
  fs.writeFileSync(path.join(pub, 'base.js'), `window.DX = { nome: 'ação' };\n${'// comentário que comprime bem\n'.repeat(200)}`);
  const a = await subir(t, { pastas: { publico: pub } });
  const sem = { usuario: null };
  const disco = fs.readFileSync(path.join(pub, 'base.js')), v = versaoDe(disco);
  const casca = await a.get('/', sem);
  assert.ok(casca.corpo.includes(`<script src="/base.js?v=${v}" data-telas="`));
  conferirSeguranca(casca, 'casca', 'no-store');
  // com a versão certa: um ano, immutable
  const certo = await a.get(`/base.js?v=${v}`, sem);
  assert.equal(certo.status, 200);
  conferirSeguranca(certo, 'base.js com versão', 'public, max-age=31536000, immutable');
  assert.equal(certo.cabecalhos.etag, `"${v}"`);
  assert.equal(certo.cabecalhos.vary, 'Accept-Encoding');
  // sem versão, ou com uma velha: no-cache (o navegador confere), e o ETag igual responde 304 sem corpo
  for (const caminho of ['/base.js', '/base.js?v=velha']) conferirSeguranca(await a.get(caminho, sem), caminho, 'no-cache');
  const mesmo = await a.get('/base.js', { ...sem, cabecalhos: { 'if-none-match': `"${v}"` } });
  assert.deepEqual([mesmo.status, mesmo.bytes.length], [304, 0]);
  conferirSeguranca(mesmo, '304', 'no-cache');
  assert.equal((await a.get('/base.js', { ...sem, cabecalhos: { 'if-none-match': '"outra"' } })).status, 200);
  // compressão: brotli quando aceita, senão gzip, senão nada; q=0 recusa
  const zlib = require('node:zlib');
  const br = await a.get(`/base.js?v=${v}`, { ...sem, cabecalhos: { 'accept-encoding': 'gzip, deflate, br' } });
  assert.equal(br.cabecalhos['content-encoding'], 'br');
  assert.ok(br.bytes.length < disco.length / 3, `brotli: ${br.bytes.length} de ${disco.length} bytes`);
  assert.ok(zlib.brotliDecompressSync(br.bytes).equals(disco));
  const gz = await a.get(`/base.js?v=${v}`, { ...sem, cabecalhos: { 'accept-encoding': 'gzip' } });
  assert.equal(gz.cabecalhos['content-encoding'], 'gzip');
  assert.ok(zlib.gunzipSync(gz.bytes).equals(disco));
  const semBr = await a.get(`/base.js?v=${v}`, { ...sem, cabecalhos: { 'accept-encoding': 'br;q=0, gzip;q=0.5' } });
  assert.equal(semBr.cabecalhos['content-encoding'], 'gzip');
  const nada = await a.get(`/base.js?v=${v}`, { ...sem, cabecalhos: { 'accept-encoding': 'identity' } });
  assert.deepEqual([nada.cabecalhos['content-encoding'], nada.bytes.equals(disco)], [undefined, true]);
  const cascaGz = await a.get('/', { ...sem, cabecalhos: { 'accept-encoding': 'gzip' } });
  conferirSeguranca(cascaGz, 'casca comprimida', 'no-store');
  assert.equal(zlib.gunzipSync(cascaGz.bytes).toString(), casca.corpo);
  // a API continua no-store e sem ETag
  const eu = await a.get('/api/eu', { cabecalhos: { 'accept-encoding': 'gzip, br' } });
  conferirSeguranca(eu, '/api/eu', 'no-store');
  assert.equal(eu.cabecalhos.etag, undefined);
});

test('estáticos: pasta pública vazia ou ausente não derruba o servidor; página sem a marca das telas sai como está', async (t) => {
  const vazia = pastaNova('vazia');
  for (const publico of [vazia, path.join(vazia, 'nao-existe')]) {
    const a = await subir(t, { pastas: { publico } });
    for (const caminho of ['/', '/index.html', '/base.css', '/base.js', '/icone.svg', '/telas/prazos.js']) assert.equal((await a.get(caminho, { usuario: null })).status, 404, caminho);
    assert.equal((await a.get('/saude', { usuario: null })).status, 200);
    assert.equal((await a.get('/api/eu')).status, 200);
  }
  fs.writeFileSync(path.join(vazia, 'index.html'), '<!doctype html><p>sem marca</p>');
  const a = await subir(t, { pastas: { publico: vazia } });
  assert.equal((await a.get('/', { usuario: null })).corpo, '<!doctype html><p>sem marca</p>');
});

// ---------- cabeçalhos de segurança ----------

test('cabeçalhos de segurança da seção 2 em toda resposta — sucesso, erro, 404, estático e recusa no soquete', async (t) => {
  const erros = escutarErros(t);
  const { pub } = arvorePublica();
  const fab = fabricaDeExemplo();
  fab.falhar = 1;
  const a = await subir(t, { demo: fab, pastas: { publico: pub }, modulosExtras: { h: (app) => {
    app.get('/api/h/ok', { livre: true }, () => ({ ok: true }));
    app.post('/api/h/ok', { livre: true, corpoMax: 10 }, () => ({ ok: true }));
    app.get('/api/h/quebra', { livre: true }, () => { throw new Error('quebrou'); });
    app.get('/api/h/recusa', { livre: true }, () => { throw new Erro(409, 'Não pode.'); });
    app.get('/api/h/so-diretor', { perfis: ['diretor'] }, () => ({ ok: true }));
    app.get('/api/h/anexo', { livre: true }, () => ({ arquivo: { nome: 'a.pdf', tipo: 'application/pdf', bytes: Buffer.from('x') } }));
  } } });
  const respostas = {
    '200 saúde': await a.get('/saude', { usuario: null }),
    '200 casca': await a.get('/', { usuario: null }),
    '200 estático': await a.get('/telas/prazos.js', { usuario: null }),
    '404 estático': await a.get('/nao-existe.css', { usuario: null }),
    '200 api': await a.get('/api/h/ok'),
    '200 api eu': await a.get('/api/eu'),
    '200 api selos': await a.get('/api/selos'),
    '200 post': await a.post('/api/h/ok', {}),
    '200 anexo': await a.get('/api/h/anexo'),
    '401': await a.get('/api/h/ok', { usuario: null }),
    '403 visitante': await a.get('/api/h/ok', { usuario: 'net_1' }),
    '403 sem perfil': await a.get('/api/h/ok', { usuario: 999 }),
    '403 regra': await a.get('/api/h/so-diretor', { usuario: 905 }),
    '403 sem X-DX': await a.post('/api/h/ok', {}, { semXDX: true }),
    '404 api': await a.get('/api/h/nao-existe'),
    '405': await a.pedir('DELETE', '/api/h/ok'),
    '409': await a.get('/api/h/recusa'),
    '400 json': await a.post('/api/h/ok', '{'),
    '413': await a.post('/api/h/ok', { a: 'maior que dez bytes' }),
    '415': await a.post('/api/h/ok', 'a=1', { tipo: 'application/x-www-form-urlencoded' }),
    '500': await a.get('/api/h/quebra'),
    '503 exemplo': await a.get('/api/h/ok', { demo: true }),
  };
  for (const [oQue, r] of Object.entries(respostas)) {
    assert.equal(r.status, Number(oQue.slice(0, 3)), oQue);
    conferirSeguranca(r, oQue, oQue === '200 estático' ? 'no-cache' : 'no-store');
    assert.equal(r.cabecalhos['x-powered-by'], undefined);
  }
  // Recusas que o Node faz antes de o pedido chegar ao servidor do CRM.
  const malformado = await bruto(a.porta, 'ISTO NAO E HTTP\r\n\r\n');
  assert.equal(malformado.status, 400);
  conferirSeguranca(malformado, 'pedido malformado');
  assert.match(malformado.corpo, /"erro":"Pedido inválido\."/);
  const cabecalhoEnorme = await bruto(a.porta, `GET /saude HTTP/1.1\r\nHost: x\r\nX-Grande: ${'a'.repeat(40000)}\r\n\r\n`);
  assert.equal(cabecalhoEnorme.status, 431);
  conferirSeguranca(cabecalhoEnorme, 'cabeçalho grande demais');
  const expectativa = await bruto(a.porta, 'GET /saude HTTP/1.1\r\nHost: x\r\nExpect: outra-coisa\r\nConnection: close\r\n\r\n');
  assert.equal(expectativa.status, 417);
  conferirSeguranca(expectativa, 'Expect desconhecido');
  assert.ok(erros.some((l) => l.includes('quebrou')));
});

// Quem pode pôr o CRM numa moldura: endereços exatos, nunca curinga. Com "https://*.bitrix24.com.br" o portal de qualquer outra
// empresa emoldurava o CRM e, com "https://*.bitrix24.com", qualquer app do Vibe (app-….vibecode.bitrix24.com) — clique roubado.
test('moldura: frame-ancestors só com o portal da DEXSATA e o invólucro do Vibe, por endereço exato (sem curinga)', async (t) => {
  const a = await subir(t);
  // A regra de origem de moldura como o navegador a aplica (CSP, "host-source"): esquema, host exato ou "*.", porta padrão.
  const aceita = (fontes, origem) => {
    const u = new URL(origem);
    return fontes.some((f) => {
      if (f === '*') return true;
      const m = /^(https?):\/\/(\*\.)?([^/:]+)(?::(\d+|\*))?\/?$/.exec(f);
      if (!m || `${m[1]}:` !== u.protocol) return false;
      if (m[2]) return u.hostname.endsWith(`.${m[3].toLowerCase()}`);
      return u.hostname === m[3].toLowerCase() && (m[4] === '*' || (m[4] || '') === u.port);
    });
  };
  const respostas = { '/saude': await a.get('/saude', { usuario: null }), '/': await a.get('/', { usuario: null }), '/api/eu': await a.get('/api/eu'), '/api/nao-existe': await a.get('/api/nao-existe') };
  for (const [onde, r] of Object.entries(respostas)) {
    const moldura = String(r.cabecalhos['content-security-policy']).split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0] === 'frame-ancestors');
    assert.equal(moldura.length, 1, `${onde}: uma diretiva frame-ancestors só`);
    const fontes = moldura[0].slice(1);
    assert.deepEqual(fontes, ['https://dexsata.bitrix24.com.br', 'https://vibecode.bitrix24.com'], onde);
    for (const f of fontes) assert.match(f, /^https:\/\/[a-z0-9.-]+$/, `${onde}: ${f} é um endereço exato`);
    for (const dentro of ['https://dexsata.bitrix24.com.br', 'https://vibecode.bitrix24.com']) assert.ok(aceita(fontes, dentro), `${onde}: ${dentro} pode emoldurar o CRM`);
    for (const fora of ['https://outra-empresa.bitrix24.com.br', 'https://app-qualquer-um.vibecode.bitrix24.com', 'https://evil.bitrix24.com', 'https://b24-x1y2z3.bitrix24.com',
      'https://dexsata.bitrix24.com.br.atacante.example', 'http://dexsata.bitrix24.com.br', 'https://dexsata.bitrix24.com.br:8443', 'https://atacante.example.org']) {
      assert.ok(!aceita(fontes, fora), `${onde}: ${fora} não pode emoldurar o CRM`);
    }
  }
});

// ---------- fila do Bitrix24 por pedido ----------
// Aqui entra o cliente de verdade (crm/bitrix.js), sobre uma rede de mentira em que cada chamada demora `ms`, anota a marca que
// veio no corpo e conta quantas estão no ar. A fila é do cliente (2 no ar); o que se confere é a parte de cada pedido nela.
const Bitrix = require('../bitrix');
const COMO_A_CASCA = { accept: 'application/json' };             // o que a casca manda em todo pedido que espera JSON
function redeLenta(ms) {
  const r = { ms, chegadas: [], canceladas: [], noAr: 0, pico: 0 };
  r.buscar = (url, o) => new Promise((ok, falha) => {
    let marca = '', feito = false;
    try { marca = String(JSON.parse(o.body).marca || ''); } catch { /* sem marca */ }
    r.chegadas.push(marca);
    r.noAr++;
    r.pico = Math.max(r.pico, r.noAr);
    // batch (as leituras juntas de bx.juntos): cada comando volta como a chamada avulsa, com o resultado e o total.
    let cmd = null;
    try { cmd = String(url).endsWith('/batch') ? JSON.parse(o.body).cmd : null; } catch { /* sem comandos */ }
    const corpo = cmd ? { result: { result: Object.fromEntries(Object.keys(cmd).map((k) => [k, marca])), result_total: Object.fromEntries(Object.keys(cmd).map((k) => [k, 0])) } } : { result: marca, total: 0 };
    const h = setTimeout(() => { if (feito) return; feito = true; r.noAr--; ok({ ok: true, status: 200, json: async () => corpo }); }, r.ms);
    o.signal.addEventListener('abort', () => {
      if (feito) return;
      feito = true;
      clearTimeout(h);
      r.noAr--;
      r.canceladas.push(marca);
      falha(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
    }, { once: true });
  });
  r.bx = Bitrix.criar('https://portal.exemplo.invalid/rest/1/chavedeteste/', r.buscar, { esperas: [], ritmo: 0 });
  return r;
}
// A rota "uma" anota quantas chamadas já tinham chegado ao Bitrix24 quando ela entrou na fila: o que se confere é quantas
// passaram na frente dela dali em diante (contar desde o começo dependeria da velocidade da máquina).
function moduloFila(rede) {
  return (app) => {
    const chamar = (ctx, marca) => ctx.bx.chamar('fila.teste', { marca });
    app.get('/api/fila/seguidas', { livre: true }, async (ctx) => {
      const n = Number(ctx.q.get('n')), marca = ctx.q.get('marca');
      for (let i = 0; i < n; i++) await chamar(ctx, `${marca}${i}`);
      return { ok: true };
    });
    app.post('/api/fila/grava', { livre: true }, async (ctx) => {
      for (let i = 0; i < 8; i++) await chamar(ctx, `g${i}`);
      return { ok: true };
    });
    app.get('/api/fila/rajada', { livre: true }, async (ctx) => ({ n: (await Promise.all(Array.from({ length: 40 }, (_, i) => chamar(ctx, `r${i}`)))).length }));
    app.get('/api/fila/uma', { livre: true }, async (ctx) => { rede.entradaDaUma = rede.chegadas.length; return { r: await chamar(ctx, 'u') }; });
    app.rotina('fila.rajada', { cadaMin: 60 }, async (ctx) => { await Promise.all(Array.from({ length: 30 }, (_, i) => chamar(ctx, `t${i}`))); });
  };
}
// Pedido que quem pediu larga no meio (aba fechada, tela trocada): devolve a função que derruba a conexão.
function abandonar(porta, metodo, caminho, corpo) {
  const cabecalhos = { 'x-vibe-user-id': '901', 'x-vibe-user-role': 'MEMBER', ...COMO_A_CASCA };
  if (corpo !== undefined) Object.assign(cabecalhos, { 'content-type': 'application/json', 'x-dx': '1' });
  const req = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers: cabecalhos, agent: false });
  req.on('error', () => {});                       // a conexão derrubada aqui mesmo
  req.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  return () => req.destroy();
}
async function ate(condicao, oQue, ms = 4000) {
  const limite = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`${oQue}: não aconteceu em ${ms} ms`);
    await esperar(3);
  }
}

test('fila do Bitrix24: GET abandonado sai da fila — o que ele ainda ia pedir não chega ao Bitrix24 e a chamada no ar é cancelada', async (t) => {
  const erros = escutarErros(t);
  const rede = redeLenta(40);
  const a = await subir(t, { bitrix: rede.bx, modulosExtras: { fila: moduloFila(rede) } });
  const largar = abandonar(a.porta, 'GET', '/api/fila/seguidas?n=30&marca=a');
  await ate(() => rede.chegadas.length >= 2, 'as primeiras chamadas');
  largar();
  await ate(() => rede.canceladas.length >= 1, 'o cancelamento da chamada no ar', 2000);
  const naDesistencia = rede.chegadas.length;
  assert.ok(naDesistencia < 30);
  await esperar(250);                              // tempo de sobra para mais umas 6 chamadas, se o pedido ainda estivesse na fila
  assert.equal(rede.chegadas.length, naDesistencia, 'depois do cancelamento, nada mais desse pedido chega ao Bitrix24');
  assert.equal(rede.noAr, 0);
  // A fila continua servindo quem chega depois.
  const r = await a.get('/api/fila/uma', { cabecalhos: COMO_A_CASCA });
  assert.deepEqual([r.status, r.corpo], [200, { r: 'u' }]);
  assert.deepEqual(erros, [], 'quem foi embora não é falha: nada no registro');
});

test('fila do Bitrix24: POST abandonado vai até o fim (gravação pela metade é pior que gravação lenta)', async (t) => {
  const erros = escutarErros(t);
  const rede = redeLenta(20);
  const a = await subir(t, { bitrix: rede.bx, modulosExtras: { fila: moduloFila(rede) } });
  const largar = abandonar(a.porta, 'POST', '/api/fila/grava', {});
  await ate(() => rede.chegadas.length >= 2, 'as primeiras gravações');
  largar();
  await ate(() => rede.chegadas.length >= 8 && rede.noAr === 0, 'as oito gravações');
  assert.deepEqual(rede.chegadas, ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']);
  assert.deepEqual(rede.canceladas, []);
  assert.deepEqual(erros, []);
});

test('fila do Bitrix24: GET que passa do prazo responde 503 com mensagem clara e deixa a fila; download tem prazo maior; POST não tem prazo', async (t) => {
  const erros = escutarErros(t);
  const rede = redeLenta(30);
  const a = await subir(t, { bitrix: rede.bx, prazoMs: { json: 150, arquivo: 3000 }, modulosExtras: { fila: moduloFila(rede) } });
  const lento = await a.get('/api/fila/seguidas?n=30&marca=p', { cabecalhos: COMO_A_CASCA });
  assert.deepEqual([lento.status, lento.corpo], [503, { erro: 'O Bitrix24 está demorando. Tente de novo em instantes.' }]);
  conferirSeguranca(lento, 'prazo esgotado');
  assert.ok(rede.canceladas.length >= 1, 'a chamada que estava no ar foi cancelada');
  const naResposta = rede.chegadas.length;
  assert.ok(naResposta < 30);
  await esperar(150);
  assert.equal(rede.chegadas.length, naResposta, 'depois do prazo, nada mais desse pedido chega ao Bitrix24');
  // Download (a casca pede com Accept */*): o mesmo trabalho cabe no prazo maior.
  const arquivo = await a.get('/api/fila/seguidas?n=12&marca=d', { cabecalhos: { accept: '*/*' } });
  assert.equal(arquivo.status, 200);
  // POST não é cortado: 8 gravações de 30 ms passam dos 150 ms do prazo do GET.
  const gravacao = await a.post('/api/fila/grava', {}, { cabecalhos: COMO_A_CASCA });
  assert.equal(gravacao.status, 200);
  assert.deepEqual(rede.chegadas.slice(-8), ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']);
  // Uma linha no registro, a do prazo esgotado — com método, caminho e motivo; sem consulta nem cabeçalho.
  assert.equal(erros.length, 1, erros.join('\n'));
  assert.match(erros[0], /GET \/api\/fila\/seguidas 503 O Bitrix24 está demorando/);
  assert.ok(!erros[0].includes('marca='));
});

test('fila do Bitrix24: cada pedido tem a sua raia — a tela que dispara 40 chamadas não passa na frente de quem chega depois (nem a rotina)', async (t) => {
  const rede = redeLenta(15);
  const a = await subir(t, { bitrix: rede.bx, modulosExtras: { fila: moduloFila(rede) } });
  const rajada = a.get('/api/fila/rajada', { cabecalhos: COMO_A_CASCA });
  await ate(() => rede.chegadas.length >= 1, 'a rajada começar');
  const uma = await a.get('/api/fila/uma', { cabecalhos: COMO_A_CASCA });
  assert.deepEqual([uma.status, uma.corpo], [200, { r: 'u' }]);
  const naFrente = rede.chegadas.indexOf('u') - rede.entradaDaUma;
  assert.ok(naFrente >= 0 && naFrente <= 1, `${naFrente} chamadas da rajada passaram na frente de quem chegou depois (${rede.chegadas.join(' ')})`);
  assert.deepEqual([(await rajada).status, (await rajada).corpo], [200, { n: 40 }], 'a rajada inteira foi atendida');
  assert.equal(rede.pico, 2, 'continua no máximo 2 chamadas no ar');
  // Rotina: a mesma coisa.
  rede.chegadas.length = 0;
  const rotina = a.rotina('fila.rajada');
  await ate(() => rede.chegadas.length >= 1, 'a rotina começar');
  const outra = await a.get('/api/fila/uma', { cabecalhos: COMO_A_CASCA });
  assert.equal(outra.status, 200);
  const naFrenteNaRotina = rede.chegadas.indexOf('u') - rede.entradaDaUma;
  assert.ok(naFrenteNaRotina >= 0 && naFrenteNaRotina <= 1, `${naFrenteNaRotina} chamadas da rotina passaram na frente de quem chegou depois (${rede.chegadas.join(' ')})`);
  await rotina;
  assert.equal(rede.chegadas.filter((m) => m.startsWith('t')).length, 30, 'a rotina inteira rodou');
  assert.equal(rede.pico, 2);
});

test('fila do Bitrix24: quem abandona /api/eu não derruba a consulta da conexão, que serve aos próximos', async (t) => {
  const erros = escutarErros(t);
  const rede = redeLenta(25);
  const a = await subir(t, { bitrix: rede.bx, esperaMs: 3000 });
  const largar = abandonar(a.porta, 'GET', '/api/eu');
  await ate(() => rede.chegadas.length >= 1, 'a consulta ao Bitrix24 começar');
  largar();
  await esperar(60);
  const eu = await a.get('/api/eu', { cabecalhos: COMO_A_CASCA });
  assert.equal(eu.status, 200);
  assert.deepEqual([eu.corpo.conexoes.bitrix, eu.corpo.vazio], [true, true], 'a consulta terminou e o resultado foi guardado');
  assert.deepEqual(rede.canceladas, []);
  assert.deepEqual(erros, []);
});

// ---------- registro de rotas ----------

const partida = (modulosExtras, extra = {}) => criarApp({ banco: ':memory:', bitrix: bitrixSimples(), demo: false, dev: false, modulosExtras, ...extra });
// A partida tem de falhar, com mensagem que começa por "Registro de rotas:" e diz o que está errado.
function recusada(modulosExtras, padrao, extra) {
  let app;
  try {
    app = partida(modulosExtras, extra);
  } catch (e) {
    assert.ok(e instanceof Error);
    assert.match(e.message, /^Registro de rotas: /);
    assert.match(e.message, padrao);
    return e;
  }
  app.fechar();
  return assert.fail(`a partida deveria ter sido recusada (${padrao})`);
}
const ok = () => ({ ok: true });

test('registro: caminho tem de começar com /api/<nome do módulo>/ e ser escrito só com minúsculas, números, "-" e "_"', () => {
  const foraDoPrefixo = ['/api/outro/x', '/api/prazosx/y', '/api/prazo/x', '/api/eu', '/api/selos', '/api/demo/restaurar', '/api/prazos'];
  for (const caminho of foraDoPrefixo) {
    const e = recusada({ prazos: (app) => app.get(caminho, { livre: true }, ok) }, /este módulo só registra caminhos que começam com \/api\/prazos\//);
    assert.ok(e.message.includes('Módulo prazos') && e.message.includes(`GET "${caminho}"`), 'a mensagem diz o módulo, o método e o caminho');
  }
  const invalidos = ['/prazos/x', 'api/prazos/x', '/api/prazos/', '/api/prazos//x', '/api/prazos/x/', '/api/prazos/X', '/api/Prazos/x', '/api/prazos/a b', '/api/prazos/:id', '/api/prazos/x?y=1',
    '/api/prazos/x#y', '/api/prazos/x.json', '/api/prazos/ç', '/api/prazos/../eu', '/api/prazos/%2e', ' /api/prazos/x', '/api/prazos/x\n', '', null, undefined, 5, {}, ['/api/prazos/x']];
  for (const caminho of invalidos) {
    recusada({ prazos: (app) => app.get(caminho, { livre: true }, ok) }, /caminho inválido/);
    recusada({ prazos: (app) => app.post(caminho, { livre: true }, ok) }, /caminho inválido/);
  }
  // O que vale.
  const app = partida({ prazos: (reg) => {
    reg.get('/api/prazos/painel', { modulo: 'prazos' }, ok);
    reg.get('/api/prazos/a/b-c/d_e/9', { livre: true }, ok);
    reg.post('/api/prazos/painel', { modulo: 'prazos' }, ok);                 // mesmo caminho, outro método: são duas rotas
  } });
  assert.deepEqual(app.rotas.filter((r) => r.modulo === 'prazos').map((r) => `${r.metodo} ${r.caminho}`), ['GET /api/prazos/painel', 'GET /api/prazos/a/b-c/d_e/9', 'POST /api/prazos/painel']);
  return app.fechar();
});

test('registro: caminho + método repetido derruba a partida', () => {
  recusada({ prazos: (app) => { app.get('/api/prazos/x', { livre: true }, ok); app.get('/api/prazos/x', { modulo: 'prazos' }, ok); } }, /GET "\/api\/prazos\/x" — caminho repetido/);
  recusada({ prazos: (app) => { app.post('/api/prazos/x', { livre: true }, ok); app.get('/api/prazos/y', { livre: true }, ok); app.post('/api/prazos/x', { livre: true }, ok); } }, /POST "\/api\/prazos\/x" — caminho repetido/);
});

test('registro: a regra de acesso tem de vir em exatamente uma das quatro formas, com módulo, perfil e ação que existem', () => {
  const com = (regra, metodo = 'get') => ({ prazos: (app) => app[metodo]('/api/prazos/x', regra, ok) });
  // Sem regra (inclusive o engano de passar a função no lugar dela).
  for (const regra of [undefined, null, 'livre', true, 5, [], [{ livre: true }], ok]) recusada(com(regra), /falta a regra de acesso/);
  // Nenhuma forma, ou mais de uma.
  for (const regra of [{}, { acao: 'ver' }, { corpoMax: 100 }, { Livre: true }, { modulos: 'prazos' }, { perfil: 'diretor' }]) recusada(com(regra), /exatamente uma forma: modulo, perfis, livre ou gestao/);
  for (const regra of [{ modulo: 'prazos', livre: true }, { gestao: true, perfis: ['diretor'] }, { livre: true, gestao: true }, { modulo: 'prazos', perfis: ['advogado'] }, { livre: false, gestao: true }, { modulo: undefined, livre: true }]) {
    recusada(com(regra), /exatamente uma forma/);
  }
  // Chave que não cabe na forma.
  recusada(com({ modulo: 'prazos', acoes: 'ver' }), /"acoes" não cabe numa regra de acesso com "modulo"/);
  recusada(com({ livre: true, acao: 'ver' }), /"acao" não cabe numa regra de acesso com "livre"/);
  recusada(com({ gestao: true, nivel: 'total' }), /"nivel" não cabe/);
  recusada(com({ perfis: ['diretor'], acao: 'editar' }), /"acao" não cabe/);
  // Módulo de permissão que não existe em regras.
  for (const modulo of ['processos', 'prazo', 'Prazos', '', 'toString', 'constructor', '__proto__', 'hasOwnProperty', null, 5, ['prazos'], undefined]) {
    recusada(com(modulo === undefined ? { modulo, acao: 'ver' } : { modulo }), modulo === undefined ? /módulo de permissão desconhecido|exatamente uma forma/ : /módulo de permissão desconhecido/);
  }
  assert.match(recusada(com({ modulo: 'processos' }), /desconhecido/).message, /existem: indicacoes, leads, prazos, acervo, faturas, acordos, dre, desempenho, usuarios/);
  // Ação que não existe ("proprios" é nível, não ação).
  for (const acao of ['apagar', 'proprios', 'VER', '', null, 1, ['ver']]) recusada(com({ modulo: 'prazos', acao }), /ação desconhecida/);
  // Perfis: lista não vazia de perfis internos.
  for (const perfis of [[], 'diretor', null, { diretor: true }, 5]) recusada(com({ perfis }), /perfis tem de ser uma lista com pelo menos um perfil/);
  for (const perfis of [['diretor', 'chefe'], ['parceira'], ['Diretor'], [null], [''], [['diretor']], ['diretor', undefined]]) recusada(com({ perfis }), /perfil desconhecido/);
  // livre e gestao: só true.
  for (const v of [false, 1, 'sim', null, {}]) {
    recusada(com({ livre: v }), /"livre" tem de ser true/);
    recusada(com({ gestao: v }), /"gestao" tem de ser true/);
  }
  // corpoMax: só em POST, inteiro positivo dentro do teto.
  recusada(com({ livre: true, corpoMax: 1000 }, 'get'), /corpoMax só vale em rota POST/);
  for (const corpoMax of [0, -1, 1.5, '1000', NaN, Infinity, null, 33 * 1024 * 1024]) recusada(com({ livre: true, corpoMax }, 'post'), /corpoMax tem de ser um inteiro/);
  // Falta a função.
  for (const fn of [undefined, null, 'fn', {}]) recusada({ prazos: (app) => app.get('/api/prazos/x', { livre: true }, fn) }, /falta a função que atende a rota/);

  // As formas válidas, como ficam guardadas (ação padrão: ver no GET, editar no POST).
  const app = partida({ prazos: (reg) => {
    reg.get('/api/prazos/a', { modulo: 'prazos' }, ok);
    reg.post('/api/prazos/a', { modulo: 'prazos' }, ok);
    reg.post('/api/prazos/b', { modulo: 'acervo', acao: 'total', corpoMax: 14_500_000 }, ok);
    reg.get('/api/prazos/c', { perfis: ['diretor', 'coord_tecnico', 'diretor'] }, ok);
    reg.get('/api/prazos/d', { livre: true }, ok);
    reg.post('/api/prazos/e', { gestao: true, corpoMax: 1 }, ok);
  } });
  assert.deepEqual(app.rotas.filter((r) => r.modulo === 'prazos').map((r) => [r.regra, r.corpoMax]), [
    [{ modulo: 'prazos', acao: 'ver' }, 262144], [{ modulo: 'prazos', acao: 'editar' }, 262144], [{ modulo: 'acervo', acao: 'total' }, 14500000],
    [{ perfis: ['diretor', 'coord_tecnico'] }, 262144], [{ livre: true }, 262144], [{ gestao: true }, 1],
  ]);
  return app.fechar();
});

test('registro: nome de módulo, módulo que não é função, registro assíncrono e registro depois da partida', async () => {
  for (const nome of ['Prazos', 'a b', 'prazos.js', 'ç', '-x', '_x', 'a/b', '../x']) recusada({ [nome]: () => {} }, /nome de módulo inválido/);
  for (const nome of ['eu', 'selos', 'demo']) recusada({ [nome]: () => {} }, new RegExp(`o nome "${nome}" é do núcleo`));
  for (const montar of [null, undefined, {}, 'x', [() => {}]]) recusada({ prazos: montar }, /o módulo tem de exportar uma função/);
  for (const extras of [[], 'prazos', 5, new Map()]) recusada(extras, /modulosExtras tem de ser um objeto/);
  recusada({ prazos: async (app) => { app.get('/api/prazos/x', { livre: true }, ok); } }, /o registro tem de ser síncrono/);
  // Erro dentro da função do módulo derruba a partida (não é engolido) e a mensagem diz de qual módulo veio.
  recusada({ prazos: () => { throw new Error('módulo quebrado ao registrar'); } }, /modulosExtras\.prazos falhou ao se registrar — módulo quebrado ao registrar/);
  recusada({ prazos: (app) => app.db.get('SELECT 1') }, /modulosExtras\.prazos falhou ao se registrar — Cannot read properties of undefined/);

  // Depois da partida não se registra mais nada: nem rota, nem selo, nem rotina.
  let guardado;
  const app = partida({ prazos: (reg) => { guardado = reg; reg.get('/api/prazos/x', { livre: true }, ok); } });
  try {
    assert.ok(Object.isFrozen(guardado));
    assert.deepEqual(Object.keys(guardado).sort(), ['get', 'post', 'rotina', 'selo'], 'o módulo recebe só o registro — banco e Bitrix24 chegam pelo ctx');
    assert.throws(() => guardado.get('/api/prazos/tardia', { livre: true }, ok), /o registro só acontece na partida/);
    assert.throws(() => guardado.post('/api/prazos/tardia', { livre: true }, ok), /só acontece na partida/);
    assert.throws(() => guardado.selo('tardio', { livre: true }, ok), /só acontece na partida/);
    assert.throws(() => guardado.rotina('prazos.tardia', { cadaMin: 5 }, ok), /só acontece na partida/);
    assert.equal(app.rotas.length, 4);
  } finally {
    await app.fechar();
  }
});

test('registro: selo e rotina também são conferidos na partida', () => {
  const selo = (...a) => ({ prazos: (app) => app.selo(...a) }), rotina = (...a) => ({ prazos: (app) => app.rotina(...a) });
  for (const nome of ['Prazos', 'a b', '', 'a.b', null, 5, 'ç']) recusada(selo(nome, { livre: true }, ok), /selo .* — nome inválido/);
  recusada(selo('prazos', undefined, ok), /selo "prazos" — falta a regra de acesso/);
  recusada(selo('prazos', { modulo: 'processos' }, ok), /módulo de permissão desconhecido/);
  recusada(selo('prazos', { livre: true, corpoMax: 10 }, ok), /corpoMax só vale em rota POST/);
  recusada(selo('prazos', { livre: true }), /falta a função que conta o selo/);
  recusada({ prazos: (app) => app.selo('fila', { livre: true }, ok), acervo: (app) => app.selo('fila', { livre: true }, ok) }, /Módulo acervo: selo "fila" — selo repetido/);

  for (const nome of ['Prazos.x', 'prazos x', '', '.x', 'x.', 'a..b', null, 5]) recusada(rotina(nome, { cadaMin: 5 }, ok), /rotina .* — nome inválido/);
  for (const config of [undefined, null, {}, { cadaMin: 0 }, { cadaMin: -5 }, { cadaMin: '60' }, { cadaMin: NaN }, { cadaMin: Infinity }, { cadaMin: 10081 }, { cadaMin: 60, outra: 1 }, { minutos: 60 }, 60, [60]]) {
    recusada(rotina('prazos.x', config, ok), /informe \{ cadaMin \}, de 1 a 10080 minutos/);
  }
  recusada(rotina('prazos.x', { cadaMin: 5 }), /falta a função da rotina/);
  recusada({ prazos: (app) => app.rotina('fila.limpar', { cadaMin: 5 }, ok), acervo: (app) => app.rotina('fila.limpar', { cadaMin: 9 }, ok) }, /Módulo acervo: rotina "fila.limpar" — rotina repetida/);

  const app = partida({ prazos: (reg) => { reg.selo('prazos', { modulo: 'prazos' }, ok); reg.selo('a-b_c', { gestao: true }, ok); reg.rotina('prazos.avisos', { cadaMin: 60 }, ok); reg.rotina('faturas.situacao', { cadaMin: 0.5 * 4 }, ok); } },
    { temporizador: { setInterval: () => ({}), clearInterval: () => {} } });
  assert.deepEqual(app.selos, ['prazos', 'a-b_c']);
  assert.deepEqual(app.rotinas, [{ nome: 'prazos.avisos', cadaMin: 60 }, { nome: 'faturas.situacao', cadaMin: 2 }]);
  return app.fechar();
});

test('registro: crm/modulos/*.js são carregados sozinhos, em ordem alfabética, com o nome do arquivo como prefixo', async (t) => {
  const chave = `__dxOrdem${++serie}`;
  globalThis[chave] = [];
  t.after(() => { delete globalThis[chave]; });
  const pasta = pastaNova('modulos');
  const modulo = (nome, corpo) => fs.writeFileSync(path.join(pasta, `${nome}.js`), `'use strict';\nglobalThis.${chave}.push(${JSON.stringify(nome)});\nmodule.exports = (app) => {\n${corpo}\n};\n`);
  modulo('prazos', "  app.get('/api/prazos/ola', { livre: true }, () => ({ de: 'prazos' }));\n  app.selo('prazos', { modulo: 'prazos' }, () => 3);");
  modulo('acervo', "  app.get('/api/acervo/ola', { modulo: 'acervo' }, () => ({ de: 'acervo' }));");
  modulo('prazo', "  app.post('/api/prazo/ola', { livre: true }, (ctx) => ({ de: 'prazo', corpo: ctx.corpo }));");
  modulo('prazo-x', "  app.get('/api/prazo-x/ola', { livre: true }, () => ({ de: 'prazo-x' }));");
  modulo('z9', '');
  // Módulo instalado por elo (link simbólico) é módulo como os outros.
  fs.writeFileSync(path.join(pasta, 'origem-do-elo.txt'), "'use strict';\nmodule.exports = (app) => { app.get('/api/elo/ola', { livre: true }, () => ({ de: 'elo' })); };\n");
  fs.symlinkSync(path.join(pasta, 'origem-do-elo.txt'), path.join(pasta, 'elo.js'));
  // Não são módulos: outro tipo de arquivo e pasta.
  fs.writeFileSync(path.join(pasta, 'LEIA.md'), '# não é módulo');
  fs.writeFileSync(path.join(pasta, 'dados.json'), '{}');
  fs.writeFileSync(path.join(pasta, 'rascunho.js.bak'), 'isto nem é JavaScript {{{');
  fs.mkdirSync(path.join(pasta, 'pasta.js'));
  fs.mkdirSync(path.join(pasta, 'sub'));
  fs.writeFileSync(path.join(pasta, 'sub', 'dentro.js'), "throw new Error('não era para carregar');");

  const a = await subir(t, { pastas: { modulos: pasta }, modulosExtras: { extra: (app) => { globalThis[chave].push('extra'); app.get('/api/extra/ola', { livre: true }, () => ({ de: 'extra' })); } } });
  assert.deepEqual(globalThis[chave], ['acervo', 'prazo', 'prazo-x', 'prazos', 'z9', 'extra'], 'ordem alfabética pelo nome do módulo; os extras por último');
  assert.deepEqual((await a.get('/api/elo/ola')).corpo, { de: 'elo' });
  assert.deepEqual((await a.get('/api/prazos/ola', { usuario: 905 })).corpo, { de: 'prazos' });
  assert.deepEqual((await a.get('/api/acervo/ola', { usuario: 905 })).corpo, { de: 'acervo' });
  assert.equal((await a.get('/api/acervo/ola', { usuario: 904 })).status, 403);
  assert.deepEqual((await a.post('/api/prazo/ola', { a: 1 }, { usuario: 905 })).corpo, { de: 'prazo', corpo: { a: 1 } });
  assert.deepEqual((await a.get('/api/prazo-x/ola')).corpo, { de: 'prazo-x' });
  assert.deepEqual((await a.get('/api/extra/ola')).corpo, { de: 'extra' });
  assert.deepEqual((await a.get('/api/selos', { usuario: 905 })).corpo, { prazos: 3 });
  assert.deepEqual(a.app.rotas.map((r) => r.modulo), ['', '', '', 'acervo', 'elo', 'prazo', 'prazo-x', 'prazos', 'extra']);
});

test('registro: módulo de crm/modulos com defeito derruba a partida, dizendo qual arquivo', () => {
  const com = (arquivos) => {
    const pasta = pastaNova('modulos-ruins');
    for (const [nome, texto] of Object.entries(arquivos)) fs.writeFileSync(path.join(pasta, nome), texto);
    return { pastas: { modulos: pasta } };
  };
  const bom = "'use strict';\nmodule.exports = (app) => { app.get('/api/bom/x', { livre: true }, () => ({})); };\n";
  recusada({}, /modulos\/quebrado\.js não carregou — isto quebra ao carregar/, com({ 'bom.js': bom, 'quebrado.js': "throw new Error('isto quebra ao carregar');" }));
  recusada({}, /modulos\/sintaxe\.js não carregou/, com({ 'sintaxe.js': 'module.exports = (app) => {{{' }));
  recusada({}, /modulos\/falta\.js não carregou — Cannot find module/, com({ 'falta.js': "require('./nao-existe-de-jeito-nenhum');" }));
  recusada({}, /modulos\/objeto\.js — o módulo tem de exportar uma função/, com({ 'objeto.js': 'module.exports = { rotas: [] };' }));
  recusada({}, /Módulo prazos: GET "\/api\/faturas\/x" — este módulo só registra caminhos que começam com \/api\/prazos\//, com({ 'prazos.js': "module.exports = (app) => { app.get('/api/faturas/x', { livre: true }, () => ({})); };" }));
  recusada({}, /Módulo prazos: POST "\/api\/prazos\/x" — falta a regra de acesso/, com({ 'prazos.js': "module.exports = (app) => { app.post('/api/prazos/x', () => ({})); };" }));
  recusada({}, /modulos\/Prazos\.js — nome de módulo inválido/, com({ 'Prazos.js': bom }));
  recusada({}, /modulos\/com espaco\.js — nome de módulo inválido/, com({ 'com espaco.js': bom }));
  recusada({}, /modulos\/eu\.js — o nome "eu" é do núcleo/, com({ 'eu.js': bom }));
  recusada({}, /modulos\/assinc\.js — o registro tem de ser síncrono/, com({ 'assinc.js': 'module.exports = async (app) => {};' }));
  // Módulo extra com o mesmo nome de um arquivo.
  recusada({ bom: () => {} }, /modulosExtras\.bom — já existe um módulo "bom"/, com({ 'bom.js': bom }));
  // A pasta pode não existir.
  const app = partida({}, { pastas: { modulos: path.join(pastaNova('sem'), 'modulos') } });
  assert.equal(app.rotas.length, 3);
  return app.fechar();
});

test('apoio: montar({ modulos }) carrega só os módulos citados — o defeito no arquivo do vizinho não derruba o teste de quem pediu só o seu', async (t) => {
  const pasta = pastaNova('modulos-vizinhos');
  const escreve = (nome, texto) => fs.writeFileSync(path.join(pasta, `${nome}.js`), `'use strict';\n${texto}\n`);
  escreve('bom', "module.exports = (app) => { app.get('/api/bom/x', { livre: true }, () => ({ de: 'bom' })); };");
  escreve('outro', "module.exports = (app) => { app.get('/api/outro/x', { livre: true }, () => ({ de: 'outro' })); };");
  escreve('quebrado', "throw new Error('arquivo pela metade');");
  escreve('torto', "module.exports = (app) => { app.get('/api/torto/x', { modulo: 'nao-existe' }, () => ({})); };");
  const base = { bitrix: bitrixSimples(), demo: false, pastas: { modulos: pasta } };

  // Sem a lista vale a regra do núcleo (um módulo com defeito derruba a partida), e o apoio diz como testar só o seu.
  await assert.rejects(montar(base), (e) => {
    assert.match(e.message, /^Registro de rotas: modulos\/quebrado\.js não carregou — arquivo pela metade/);
    assert.match(e.message, /montar\(\{ modulos: \['<nome>'\] \}\)/);
    assert.match(e.cause.message, /^Registro de rotas: modulos\/quebrado\.js não carregou — arquivo pela metade$/);
    return true;
  });

  const extra = (app) => { app.get('/api/extra/x', { livre: true }, () => ({ de: 'extra' })); };
  const a = await montar({ ...base, modulos: ['outro', 'bom', 'bom'], modulosExtras: { extra } });
  t.after(() => a.fechar());
  assert.deepEqual(a.app.rotas.map((r) => r.modulo), ['', '', '', 'bom', 'outro', 'extra'], 'os citados em ordem alfabética; os extras depois');
  assert.deepEqual((await a.get('/api/bom/x', { usuario: 905 })).corpo, { de: 'bom' });
  assert.deepEqual((await a.get('/api/outro/x', { usuario: 905 })).corpo, { de: 'outro' });
  assert.deepEqual((await a.get('/api/extra/x', { usuario: 905 })).corpo, { de: 'extra' });
  assert.equal((await a.get('/api/torto/x', { usuario: 905 })).status, 404, 'o módulo que não foi citado não existe neste app');

  const vazio = await montar({ ...base, modulos: [] });
  assert.deepEqual(vazio.app.rotas.map((r) => r.caminho), ['/api/eu', '/api/selos', '/api/demo/restaurar'], 'lista vazia: só o núcleo');
  await vazio.fechar();

  // O módulo citado continua valendo por inteiro: defeito nele derruba a partida e a mensagem diz qual é.
  await assert.rejects(montar({ ...base, modulos: ['bom', 'quebrado'] }), /^Error: montar: modulos\/quebrado\.js não carregou — arquivo pela metade$/);
  await assert.rejects(montar({ ...base, modulos: ['falta'] }), /montar: modulos\/falta\.js não carregou — Cannot find module/);
  await assert.rejects(montar({ ...base, modulos: ['torto'] }), (e) => {
    assert.match(e.message, /^Registro de rotas: Módulo torto: GET "\/api\/torto\/x" — módulo de permissão desconhecido: "nao-existe"/);
    assert.doesNotMatch(e.message, /apoio/);
    return true;
  });
  await assert.rejects(montar({ ...base, modulos: ['bom'], modulosExtras: { bom: extra } }), /montar: "bom" está em modulos e em modulosExtras\./);
  await assert.rejects(montar({ ...base, modulos: ['bom'], modulosExtras: 'bom' }), /montar: modulosExtras tem de ser um objeto/);
  for (const ruim of ['bom', [1], [null], ['../bom'], ['bom/../bom'], ['Bom'], [''], ['bom.js'], [`${pasta}/bom`], null, {}, 1]) {
    await assert.rejects(montar({ ...base, modulos: ruim }), /montar: modulos é a lista dos módulos a carregar/, JSON.stringify(ruim));
  }
});

// ---------- selos ----------

test('selos: número de cada selo para quem tem acesso; sem acesso, erro ou valor que não é número viram 0', async (t) => {
  const erros = escutarErros(t);
  const chamados = [], fab = fabricaDeExemplo();
  const a = await subir(t, { demo: fab, modulosExtras: {
    prazos: (app) => {
      app.selo('prazos', { modulo: 'prazos' }, async (ctx) => { chamados.push(`prazos:${ctx.u.id}`); return ctx.u.perfil === 'advogado' ? 5 : 12; });
      app.selo('publicacoes', { perfis: ['diretor', 'coord_tecnico'] }, () => { chamados.push('publicacoes'); return 9; });
    },
    faturas: (app) => {
      app.selo('faturas', { modulo: 'faturas', acao: 'total' }, () => { chamados.push('faturas'); return 4; });
      app.selo('gestao', { gestao: true }, () => 2);
      app.selo('config', { livre: true }, (ctx) => ctx.db.get('SELECT COUNT(*) AS n FROM config').n);
    },
    ruins: (app) => {
      app.selo('quebrado', { livre: true }, () => { throw new Error('selo-quebrado-detalhe'); });
      app.selo('rejeitado', { livre: true }, () => Promise.reject(Object.assign(new Error('Bitrix24 fora do ar.'), { status: 503, detalhe: 'detalhe-do-selo' })));
      app.selo('recusado', { livre: true }, (ctx) => { ctx.exige('usuarios', 'total'); return 7; });
      app.selo('texto', { livre: true }, () => '7');
      app.selo('negativo', { livre: true }, () => -3);
      app.selo('zero', { livre: true }, () => 0);
      app.selo('nan', { livre: true }, () => NaN);
      app.selo('infinito', { livre: true }, () => Infinity);
      app.selo('nulo', { livre: true }, () => null);
      app.selo('objeto', { livre: true }, () => ({ n: 3 }));
      app.selo('fracao', { livre: true }, () => 3.9);
    },
  } });
  a.db.ins('config', { k: 'a', v: '1' });
  a.db.ins('config', { k: 'b', v: '1' });
  const ZEROS = { quebrado: 0, rejeitado: 0, texto: 0, negativo: 0, zero: 0, nan: 0, infinito: 0, nulo: 0, objeto: 0, fracao: 3 };

  const dir = await a.get('/api/selos');
  assert.equal(dir.status, 200);
  assert.deepEqual(dir.corpo, { prazos: 12, publicacoes: 9, faturas: 4, gestao: 2, config: 2, ...ZEROS, recusado: 7 });
  assert.deepEqual(Object.keys(dir.corpo), ['prazos', 'publicacoes', 'faturas', 'gestao', 'config', 'quebrado', 'rejeitado', 'recusado', 'texto', 'negativo', 'zero', 'nan', 'infinito', 'nulo', 'objeto', 'fracao']);
  conferirSeguranca(dir, '/api/selos');
  // Defeito e Bitrix24 fora do ar ficam no registro; recusa de acesso (4xx) não.
  assert.equal(erros.length, 2);
  assert.match(erros.join('\n'), /selo quebrado:.*selo-quebrado-detalhe/s);
  assert.match(erros.join('\n'), /selo rejeitado: Bitrix24 sem resposta — detalhe-do-selo/);

  chamados.length = 0;
  erros.length = 0;
  const adv = await a.get('/api/selos', { usuario: 905 });
  assert.deepEqual(adv.corpo, { prazos: 5, publicacoes: 0, faturas: 0, gestao: 0, config: 2, ...ZEROS, recusado: 0 });
  assert.deepEqual(chamados, ['prazos:905'], 'selo sem acesso nem chega a ser calculado');
  assert.ok(!erros.join('\n').includes('recusado'));
  // Bitrix24 fora: uma linha por queda, não por consulta; defeito aparece toda vez.
  assert.equal(erros.length, 1, erros.join('\n'));
  assert.match(erros[0], /selo quebrado:/);
  assert.deepEqual((await a.get('/api/selos', { usuario: 904 })).corpo, { prazos: 0, publicacoes: 0, faturas: 4, gestao: 0, config: 2, ...ZEROS, recusado: 0 });
  assert.deepEqual((await a.get('/api/selos', { usuario: 902 })).corpo, { prazos: 12, publicacoes: 9, faturas: 0, gestao: 0, config: 2, ...ZEROS, recusado: 0 });

  // Diretor vendo como advogado: selos de módulo pelo perfil escolhido; gestao pelo verdadeiro.
  assert.deepEqual((await a.get('/api/selos', { como: 'advogado' })).corpo, { prazos: 5, publicacoes: 0, faturas: 0, gestao: 2, config: 2, ...ZEROS, recusado: 0 });
  // No modo de exemplo os selos contam os dados de exemplo.
  const ex = await a.get('/api/selos', { demo: true, persona: 905 });
  assert.deepEqual([ex.corpo.prazos, ex.corpo.config, ex.corpo.gestao], [5, 0, 2]);

  assert.equal((await a.get('/api/selos', { usuario: null })).status, 401);
  assert.equal((await a.get('/api/selos', { usuario: 999 })).status, 403);
  assert.equal((await a.post('/api/selos', {})).status, 404);
});

test('selos: sem nenhum selo registrado a resposta é {}', async (t) => {
  const a = await subir(t);
  assert.deepEqual((await a.get('/api/selos', { usuario: 906 })).corpo, {});
});

// O prazo do GET passou com um selo ainda esperando o Bitrix24: a resposta é o 503, com a linha dele no registro (seção 2:
// "uma linha no registro"). O selo não escreve outra linha nem fica marcado como fora — a queda de verdade, depois, aparece.
test('selos: prazo do pedido que passa é uma linha só no registro e não conta como queda do Bitrix24 para o selo', async (t) => {
  const erros = escutarErros(t);
  let caiu = false;
  const subirComSelo = (rede, prazoMs) => subir(t, { bitrix: rede.bx, prazoMs, modulosExtras: { publicacoes: (app) => {
    app.selo('publicacoes', { livre: true }, async (ctx) => {
      if (caiu) throw Object.assign(new Error('Bitrix24 fora do ar.'), { status: 502, detalhe: 'queda-de-verdade' });
      await ctx.bx.chamar('fila.teste', { marca: 'selo' });
      return 4;
    });
    app.selo('prazos', { livre: true }, () => 3);
  } } });
  const rede = redeLenta(300);
  const a = await subirComSelo(rede, { json: 100 });
  const lento = await a.get('/api/selos', { cabecalhos: COMO_A_CASCA });
  assert.deepEqual([lento.status, lento.corpo], [503, { erro: 'O Bitrix24 está demorando. Tente de novo em instantes.' }]);
  conferirSeguranca(lento, 'selos no prazo esgotado');
  await ate(() => rede.canceladas.length === 1, 'o cancelamento da chamada do selo');
  await esperar(30);
  assert.equal(erros.length, 1, erros.join('\n'));
  assert.match(erros[0], /GET \/api\/selos 503 O Bitrix24 está demorando\. Tente de novo em instantes\./);
  // Quem foi embora no meio (prazo longo aqui: o 499 não corre o risco de virar 503 numa máquina lenta): nada no registro.
  erros.length = 0;
  const outraRede = redeLenta(300), b = await subirComSelo(outraRede, { json: 20000 });
  const largar = abandonar(b.porta, 'GET', '/api/selos');
  await ate(() => outraRede.chegadas.length === 1, 'a chamada do selo do pedido largado');
  largar();
  await ate(() => outraRede.canceladas.length === 1, 'o cancelamento da chamada do pedido largado');
  await esperar(30);
  assert.deepEqual(erros, []);
  // A queda de verdade depois do prazo passado (no mesmo servidor do prazo): uma linha, como sempre.
  caiu = true;
  const queda = await a.get('/api/selos', { cabecalhos: COMO_A_CASCA });
  assert.deepEqual([queda.status, queda.corpo], [200, { publicacoes: 0, prazos: 3 }]);
  assert.equal(erros.length, 1, erros.join('\n'));
  assert.match(erros[0], /selo publicacoes: Bitrix24 sem resposta — queda-de-verdade/);
});

// ---------- rotinas ----------

function temporizadorDeTeste() {
  const tp = { armados: [], limpos: [] };
  tp.setInterval = (fn, ms) => { const h = { fn, ms, semRef: false, unref() { h.semRef = true; return h; } }; tp.armados.push(h); return h; };
  tp.clearInterval = (h) => { tp.limpos.push(h); };
  return tp;
}

test('rotinas: armadas com setInterval sem prender o processo; primeira rodada logo depois do primeiro pedido identificado, sem segurar a resposta', async (t) => {
  const tp = temporizadorDeTeste(), relogio = relogioDeTeste('2026-12-12T02:30:00.000Z'), bx = bitrixSimples();
  const marcos = [], inicioA = adiada(), travaA = adiada(), fimB = adiada();
  let ctxDaRotina;
  const a = await subir(t, { rotinas: true, temporizador: tp, relogio, bitrix: bx, modulosExtras: {
    faturas: (app) => app.rotina('faturas.situacao', { cadaMin: 60 }, async (ctx) => { marcos.push('a:início'); ctxDaRotina = ctx; inicioA.ok(); await travaA.promessa; marcos.push('a:fim'); }),
    prazos: (app) => app.rotina('prazos.avisos', { cadaMin: 5 }, async (ctx) => { marcos.push('b'); ctx.db.ins('config', { k: 'rotina.b', v: ctx.hoje() }); ctx.auditar('rotina.rodou', 'prazos.avisos'); fimB.ok(); }),
  } });
  assert.deepEqual(tp.armados.map((h) => h.ms), [60 * 60000, 5 * 60000]);
  assert.deepEqual(tp.armados.map((h) => h.semRef), [true, true], 'unref: temporizador de rotina não segura o processo aberto');

  // Pedido sem identidade (ou recusado na identidade) não acorda as rotinas.
  await a.get('/saude', { usuario: null });
  await a.get('/', { usuario: null });
  await a.get('/api/eu', { usuario: null });
  await a.get('/api/eu', { usuario: 'net_1' });
  await a.get('/api/eu', { usuario: 999 });
  await esperar(40);
  assert.deepEqual(marcos, []);

  // Primeiro pedido identificado: a resposta chega com a rotina ainda no meio (ela não segura ninguém).
  const r = await a.get('/api/eu', { usuario: 905 });
  assert.equal(r.status, 200);
  await comPrazo(inicioA.promessa, 4000, 'o começo da primeira rotina');
  assert.deepEqual(marcos, ['a:início']);
  assert.equal((await a.get('/api/eu', { usuario: 905 })).status, 200, 'o servidor atende enquanto a rotina roda');
  // Uma de cada vez, na ordem do registro: a segunda só começa quando a primeira termina.
  await esperar(30);
  assert.deepEqual(marcos, ['a:início']);
  travaA.ok();
  await comPrazo(fimB.promessa, 4000, 'a segunda rotina');
  assert.deepEqual(marcos, ['a:início', 'a:fim', 'b']);

  // O ctx da rotina: a Automação, com banco e Bitrix24 reais e o relógio do app.
  assert.deepEqual({ ...ctxDaRotina.u }, { id: '0', nome: 'Automação', admin: false, perfil: 'diretor', perfilReal: 'diretor', demo: false, como: false, persona: '', sistema: true });
  assert.equal(ctxDaRotina.bx, bx);
  assert.equal(ctxDaRotina.db, a.db);
  assert.equal(ctxDaRotina.sinal, null, 'a rotina não desiste: sem sinal');
  assert.deepEqual([ctxDaRotina.agora(), ctxDaRotina.hoje(), ctxDaRotina.nivel('prazos'), ctxDaRotina.proprios('prazos')], ['2026-12-12T02:30:00.000Z', '2026-12-11', 'total', false]);
  assert.deepEqual(a.db.all('SELECT k, v FROM config'), [{ k: 'rotina.b', v: '2026-12-11' }]);
  assert.deepEqual(a.db.get('SELECT quem_id, quem_nome, acao, alvo FROM auditoria'), { quem_id: '0', quem_nome: 'Automação', acao: 'rotina.rodou', alvo: 'prazos.avisos' });

  // Os pedidos seguintes não disparam outra "primeira rodada".
  for (let i = 0; i < 3; i++) await a.get('/api/eu', { usuario: 901 });
  await esperar(40);
  assert.deepEqual(marcos, ['a:início', 'a:fim', 'b']);
});

test('rotinas: cada batida do temporizador roda a rotina — nunca em paralelo consigo mesma', async (t) => {
  const tp = temporizadorDeTeste();
  let rodando = 0, maximo = 0, vezes = 0, trava = adiada(), comecou = adiada();
  const a = await subir(t, { rotinas: true, temporizador: tp, modulosExtras: { fila: (app) => app.rotina('fila.limpar', { cadaMin: 10 }, async () => {
    vezes++; rodando++; maximo = Math.max(maximo, rodando);
    comecou.ok();
    await trava.promessa;
    rodando--;
    return 'pronto';
  }) } });
  const bater = tp.armados[0].fn;
  bater();
  await comPrazo(comecou.promessa, 4000, 'a rotina');
  assert.equal(vezes, 1);
  // Enquanto ela roda: outras batidas não começam outra, e quem pede a rotina recebe a execução em curso.
  bater();
  bater();
  const p1 = a.rotina('fila.limpar'), p2 = a.rotina('fila.limpar');
  assert.equal(p1, p2);
  await esperar(30);
  assert.deepEqual([vezes, rodando, maximo], [1, 1, 1]);
  trava.ok();
  assert.equal(await p1, 'pronto');
  // Terminou: a próxima batida roda de novo.
  trava = adiada();
  comecou = adiada();
  bater();
  await comPrazo(comecou.promessa, 4000, 'a segunda execução');
  assert.equal(vezes, 2);
  trava.ok();
  await a.rotina('fila.limpar');
  assert.equal(maximo, 1);
  assert.throws(() => a.rotina('nao.existe'), /Rotina desconhecida/);
});

test('rotinas: exceção vai para o console.error e não derruba nada; a rodada seguinte acontece', async (t) => {
  const erros = escutarErros(t);
  const tp = temporizadorDeTeste();
  let vezes = 0;
  const outra = [];
  const a = await subir(t, { rotinas: true, temporizador: tp, modulosExtras: { fila: (app) => {
    app.rotina('fila.quebra', { cadaMin: 1 }, async () => { vezes++; if (vezes === 1) throw new Error('rotina-quebrou-detalhe'); if (vezes === 2) throw Object.assign(new Error('Bitrix24 fora do ar.'), { status: 503 }); return vezes; });
    app.rotina('fila.sincrona', { cadaMin: 1 }, () => { outra.push('rodou'); throw new TypeError('rotina-sincrona-quebrou'); });
  } } });
  const [quebra, sincrona] = tp.armados;
  quebra.fn();
  sincrona.fn();
  await esperar(30);
  assert.equal(erros.length, 2);
  assert.match(erros.join('\n'), /rotina fila\.quebra:.*rotina-quebrou-detalhe/s);
  assert.match(erros.join('\n'), /rotina fila\.sincrona:.*rotina-sincrona-quebrou/s);
  quebra.fn();
  await esperar(30);
  assert.equal(erros.length, 3);
  quebra.fn();
  await esperar(30);
  assert.deepEqual([vezes, erros.length], [3, 3], 'a terceira rodada deu certo');
  // Pedida à mão (nos testes dos módulos), a rotina devolve o erro a quem pediu.
  await assert.rejects(a.rotina('fila.sincrona'), /rotina-sincrona-quebrou/);
  assert.equal((await a.get('/api/eu')).status, 200);
});

test('rotinas: o que ela não conseguiu fazer (falhas) vai para o registro, uma linha por motivo', async (t) => {
  const erros = escutarErros(t), tp = temporizadorDeTeste();
  let falhas = [{ casoId: 7, erro: 'Ninguém para receber.' }, { casoId: 8, erro: 'Ninguém para receber.' }, { casoId: 9, erro: 'Outro motivo.' }];
  await subir(t, { rotinas: true, temporizador: tp, modulosExtras: { fila: (app) => app.rotina('fila.parcial', { cadaMin: 1 }, async () => ({ falhas })) } });
  tp.armados[0].fn();
  await esperar(30);
  assert.equal(erros.length, 2);
  assert.match(erros[0], /rotina fila\.parcial: 2 itens não foram feitos — Ninguém para receber\./);
  assert.match(erros[1], /rotina fila\.parcial: 1 item não foi feito — Outro motivo\./);
  falhas = [];
  tp.armados[0].fn();
  await esperar(30);
  assert.equal(erros.length, 2, 'sem falha, nada no registro');
});

test('rotinas: nunca no modo de exemplo — mesmo quando o primeiro pedido vem em modo de exemplo, a rotina usa banco e Bitrix24 reais', async (t) => {
  const tp = temporizadorDeTeste(), fab = fabricaDeExemplo(), bx = bitrixSimples(), fim = adiada();
  const a = await subir(t, { rotinas: true, temporizador: tp, demo: fab, bitrix: bx, modulosExtras: { fila: (app) => app.rotina('fila.marca', { cadaMin: 30 }, async (ctx) => {
    ctx.db.ins('config', { k: 'rotina', v: ctx.bx.nome });
    await ctx.bx.gravar(`demo=${ctx.u.demo}`);
    fim.ok();
  }) } });
  assert.equal((await a.get('/api/eu', { demo: true, persona: 905 })).status, 200);
  await comPrazo(fim.promessa, 4000, 'a rotina');
  assert.deepEqual(a.db.all('SELECT k, v FROM config'), [{ k: 'rotina', v: 'real' }]);
  assert.deepEqual(bx.gravados, ['demo=false']);
  assert.equal(fab.instancias[0].db.get('SELECT COUNT(*) AS n FROM config').n, 0);
  assert.deepEqual(fab.instancias[0].bx.gravados, []);
});

test('rotinas: fechar para os temporizadores, espera a rotina que está no meio e só então fecha o banco', async () => {
  const tp = temporizadorDeTeste(), comecou = adiada(), trava = adiada();
  let terminou = false, vezes = 0;
  const a = await montar({ bitrix: bitrixSimples(), demo: false, rotinas: true, temporizador: tp, modulosExtras: { fila: (app) => {
    app.rotina('fila.lenta', { cadaMin: 1 }, async (ctx) => { vezes++; comecou.ok(); await trava.promessa; ctx.db.ins('config', { k: 'fim', v: '1' }); terminou = true; });
    app.rotina('fila.outra', { cadaMin: 2 }, () => { vezes++; });
  } } });
  tp.armados[0].fn();
  await comPrazo(comecou.promessa, 4000, 'a rotina');
  let fechou = false;
  const fechando = a.fechar().then(() => { fechou = true; });
  assert.deepEqual(tp.limpos, tp.armados, 'clearInterval em todos os temporizadores');
  await esperar(60);
  assert.equal(fechou, false, 'ainda esperando a rotina terminar');
  trava.ok();
  await comPrazo(fechando, 4000, 'o fechamento');
  assert.equal(terminou, true, 'a rotina conseguiu gravar antes de o banco fechar');
  assert.ok(fechado(a.db));
  // Batida que chegue depois do fechamento não roda nada.
  tp.armados[0].fn();
  tp.armados[1].fn();
  await esperar(20);
  assert.equal(vezes, 1);
});

test('rotinas: com os temporizadores de verdade o processo de teste não fica preso, e fechar limpa tudo', async () => {
  const app = criarApp({ banco: ':memory:', bitrix: bitrixSimples(), demo: false, dev: false, modulosExtras: { fila: (reg) => reg.rotina('fila.x', { cadaMin: 1 }, () => {}) } });
  await app.fechar();
});

test('rotinas no app de teste (apoio): não rodam sozinhas — nem temporizador, nem primeira rodada; t.rotina roda na hora e devolve o erro', async (t) => {
  const tp = temporizadorDeTeste(), erros = escutarErros(t);
  let vezes = 0;
  const a = await subir(t, { temporizador: tp, modulosExtras: { fila: (app) => {
    app.rotina('fila.conta', { cadaMin: 1 }, async (ctx) => { vezes++; ctx.db.run('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'fila.vezes', String(vezes)); return vezes; });
    app.rotina('fila.quebra', { cadaMin: 1 }, async () => { throw new Error('rotina-do-teste-quebrou'); });
  } } });
  assert.deepEqual(tp.armados, [], 'nenhum temporizador armado');
  assert.deepEqual(a.app.rotinas, [{ nome: 'fila.conta', cadaMin: 1 }, { nome: 'fila.quebra', cadaMin: 1 }], 'as rotinas continuam registradas');
  for (const usuario of [901, 905, 901]) assert.equal((await a.get('/api/eu', { usuario })).status, 200);
  await esperar(40);
  assert.equal(vezes, 0, 'pedido identificado não dispara rodada nenhuma');
  assert.equal(await a.rotina('fila.conta'), 1);
  assert.equal(await a.rotina('fila.conta'), 2, 'cada pedido é uma execução nova, do começo ao fim');
  assert.deepEqual(a.db.get("SELECT v FROM config WHERE k = 'fila.vezes'"), { v: '2' });
  await assert.rejects(a.rotina('fila.quebra'), /rotina-do-teste-quebrou/);
  assert.deepEqual(erros, [], 'o erro vai para quem pediu, não para o console');
  await a.fechar();
  assert.deepEqual(tp.limpos, []);

  for (const ruim of ['sim', 0, 1, null, {}]) {
    assert.throws(() => criarApp({ banco: ':memory:', bitrix: bitrixSimples(), demo: false, dev: false, rotinas: ruim }), /criarApp: rotinas é true ou false\./, JSON.stringify(ruim));
  }
});

// ---------- /api/eu ----------

test('/api/eu: o retrato completo, para cada perfil', async (t) => {
  const fab = fabricaDeExemplo(), bx = bitrixSimples();
  bx.casos.Trabalhista = [{ id: 1 }];
  const a = await subir(t, { demo: fab, bitrix: bx });
  const NOMES = { 901: 'Diretoria', 902: 'Carlos Mendes', 903: 'Patrícia Rocha', 904: 'Setor financeiro', 905: 'Dra. Beatriz Lopes', 906: 'Lúcia Andrade' };
  for (const perfil of PERFIS) {
    const id = PESSOA[perfil];
    const r = await a.get('/api/eu', { usuario: id });
    assert.equal(r.status, 200, perfil);
    assert.deepEqual(r.corpo, {
      versao: '0.2.0', id: String(id), nome: NOMES[id], admin: false, perfil, perfilNome: PERFIL_NOME[perfil], perfilReal: perfil, perfilAcesso: perfil, telas: {},
      niveis: NIVEIS[perfil],
      gestao: perfil === 'diretor', podeDemo: perfil === 'diretor',
      demo: false, como: false, persona: '', personas: [],
      perfis: PERFIS.map((p) => ({ id: p, nome: PERFIL_NOME[p] })),
      inicio: INICIO[perfil], vazio: false,
      conexoes: { bitrix: true, whatsapp: false, asaas: false, diarios: false, agenda: false, ia: false },
    }, perfil);
    assert.deepEqual(Object.keys(r.corpo.niveis), MODULOS, 'os módulos na ordem do mapa');
  }
  for (const id of [907, 908, 909, 910]) assert.equal((await a.get('/api/eu', { usuario: id })).corpo.perfil, 'advogado');
  const adm = (await a.get('/api/eu', { usuario: 905, papel: 'ADMIN' })).corpo;
  assert.deepEqual([adm.admin, adm.perfil, adm.gestao, adm.podeDemo], [true, 'advogado', true, false], 'administrador com perfil de advogado: gestão sim, modo de exemplo não');
  assert.equal(fab.chamadas, 0);
  assert.equal((await a.post('/api/eu', {})).status, 404);
});

test('/api/eu: conexoes.bitrix — true quando o Bitrix24 responde, com a consulta guardada; falha nunca vira erro', async (t) => {
  const erros = escutarErros(t);
  const relogio = relogioDeTeste();
  let falhar = false;
  const bx = bitrixSimples({ dic: () => { if (falhar) throw Object.assign(new Error('Bitrix24 não conectado.'), { status: 503 }); return {}; } });
  const a = await subir(t, { bitrix: bx, relogio });
  const ligado = async (o) => { const r = await a.get('/api/eu', o); assert.equal(r.status, 200); return r.corpo.conexoes.bitrix; };
  const consultas = () => bx.chamadas.filter((c) => c === 'dic').length;
  assert.equal(await ligado(), true);
  for (const usuario of [902, 905, 906]) assert.equal(await ligado({ usuario }), true);
  assert.equal(consultas(), 1, 'uma consulta serve a todos por um tempo');
  relogio.avancar(59000);
  await ligado();
  assert.equal(consultas(), 1);
  // Passado um minuto consulta de novo; agora o Bitrix24 caiu.
  falhar = true;
  relogio.avancar(2000);
  assert.equal(await ligado(), false);
  assert.equal(consultas(), 2);
  for (let i = 0; i < 4; i++) assert.equal(await ligado(), false);
  assert.equal(consultas(), 2, 'com o Bitrix24 fora, não insiste a cada pedido');
  assert.equal(erros.filter((l) => l.includes('Bitrix24 sem resposta:')).length, 1, 'uma linha no registro por queda, não por pedido');
  // Voltou: em meio minuto o CRM percebe.
  falhar = false;
  relogio.avancar(31000);
  assert.equal(await ligado(), true);
  assert.equal(consultas(), 3);
});

test('/api/eu: Bitrix24 que não responde não segura a tela — a resposta sai no prazo, com bitrix e vazio em false', async (t) => {
  const pendurado = bitrixSimples({ dic: () => new Promise(() => {}), negocios: () => new Promise(() => {}) });
  const a = await subir(t, { bitrix: pendurado, esperaMs: 400 });
  let inicio = Date.now();
  const r = await a.get('/api/eu');
  let levou = Date.now() - inicio;
  assert.deepEqual([r.status, r.corpo.conexoes.bitrix, r.corpo.vazio], [200, false, false]);
  assert.ok(levou >= 350 && levou < 3000, `esperou o prazo e respondeu: ${levou} ms`);
  // Os próximos nem esperam (se cada um esperasse o prazo, os cinco levariam 2 s): a consulta pendurada continua sendo uma só.
  inicio = Date.now();
  for (let i = 0; i < 5; i++) assert.equal((await a.get('/api/eu', { usuario: 905 })).corpo.conexoes.bitrix, false);
  levou = Date.now() - inicio;
  assert.ok(levou < 1500, `os cinco seguintes levaram ${levou} ms`);
  assert.equal(pendurado.chamadas.filter((c) => c === 'dic').length, 1);
  assert.equal(consultasDeCasos(pendurado).length, 2, 'uma consulta pendurada só (os dois funis saem juntos, uma vez)');

  // Bitrix24 lento, mas que responde: quem não esperou recebe false; o resultado serve aos próximos.
  const lento = bitrixSimples({ dic: () => esperar(300).then(() => ({})) });
  const b = await subir(t, { bitrix: lento, esperaMs: 80 });
  assert.equal((await b.get('/api/eu')).corpo.conexoes.bitrix, false);
  await esperar(350);
  assert.equal((await b.get('/api/eu')).corpo.conexoes.bitrix, true);
  assert.equal(lento.chamadas.filter((c) => c === 'dic').length, 1);

  // Cliente sem as funções (ou sem cliente que preste): false, sem erro.
  const c = await subir(t, { bitrix: { nome: 'oco' } });
  const oco = await c.get('/api/eu');
  assert.deepEqual([oco.status, oco.corpo.conexoes.bitrix, oco.corpo.vazio], [200, false, false]);
});

test('/api/eu: com a espera padrão, o pedido não passa de ~4 s mesmo com o Bitrix24 pendurado', async (t) => {
  const a = await subir(t, { bitrix: bitrixSimples({ dic: () => new Promise(() => {}), negocios: () => new Promise(() => {}) }) });
  const inicio = Date.now();
  const r = await a.get('/api/eu');
  const levou = Date.now() - inicio;
  assert.deepEqual([r.status, r.corpo.conexoes.bitrix, r.corpo.vazio], [200, false, false]);
  assert.ok(levou >= 2500 && levou < 4500, `levou ${levou} ms`);
});

test('/api/eu: vazio — nenhum negócio em Indicações nem em Trabalhista; conta guardada por 5 minutos; falha vira false', async (t) => {
  const erros = escutarErros(t);
  const relogio = relogioDeTeste();
  let falhar = false;
  const bx = bitrixSimples({ negocios: (funil) => { if (falhar) throw Object.assign(new Error('O Bitrix24 não respondeu.'), { status: 502 }); return bx.casos[funil]; } });
  const a = await subir(t, { bitrix: bx, relogio });
  const vazio = async (o) => { const r = await a.get('/api/eu', o); assert.equal(r.status, 200); return r.corpo.vazio; };
  assert.equal(await vazio(), true);
  assert.deepEqual(consultasDeCasos(bx), [['negocios', 'Indicações', {}, { max: 1, quieto: true, select: ['ID'] }], ['negocios', 'Trabalhista', {}, { max: 1, quieto: true, select: ['ID'] }]],
    'pergunta barata: um negócio de cada funil, só com o ID');
  assert.equal(await vazio({ usuario: 905 }), true);
  // Chegou o primeiro caso: por até 5 minutos a conta guardada ainda vale.
  bx.casos['Indicações'] = [{ id: 1 }];
  relogio.avancar(4 * 60000 + 58000);
  assert.equal(await vazio(), true);
  assert.equal(consultasDeCasos(bx).length, 2);
  relogio.avancar(3000);
  assert.equal(await vazio(), false);
  // Os dois funis são perguntados juntos (num batch só, no cliente de verdade), e não um depois do outro.
  assert.deepEqual(consultasDeCasos(bx).slice(2).map((c) => c[1]), ['Indicações', 'Trabalhista'], 'achou em Indicações: não é vazio');
  // Só no Trabalhista também não é vazio.
  bx.casos = { 'Indicações': [], Trabalhista: [{ id: 2 }] };
  relogio.avancar(5 * 60000 + 1000);
  assert.equal(await vazio(), false);
  assert.deepEqual(consultasDeCasos(bx).slice(4).map((c) => c[1]), ['Indicações', 'Trabalhista']);
  // Falha do Bitrix24: false (nunca oferecer dados de exemplo por engano), sem erro na tela, e nova tentativa em meio minuto.
  bx.casos = { 'Indicações': [], Trabalhista: [] };
  falhar = true;
  relogio.avancar(5 * 60000 + 1000);
  assert.equal(await vazio(), false);
  assert.equal(await vazio(), false);
  assert.equal(erros.filter((l) => l.includes('contagem de casos')).length, 1);
  falhar = false;
  relogio.avancar(31000);
  assert.equal(await vazio(), true);
});

// ---------- vários pedidos ao mesmo tempo ----------

test('pedidos simultâneos de pessoas diferentes não se misturam', async (t) => {
  const fab = fabricaDeExemplo();
  const a = await subir(t, { demo: fab, modulosExtras: { ctx: moduloCtx(), eco: (app) => {
    app.post('/api/eco/lento', { livre: true }, async (ctx) => { await esperar(Number(ctx.corpo.ms)); return { id: ctx.u.id, perfil: ctx.u.perfil, n: ctx.corpo.n, demo: ctx.u.demo, bx: ctx.bx.nome }; });
  } } });
  const pessoas = USUARIOS.filter((u) => u.perfil);
  const pedidos = [];
  for (let n = 0; n < 80; n++) {
    const u = pessoas[n % pessoas.length], emDemo = n % 4 === 0;
    // No modo de exemplo quem pede é o diretor, como a persona u.
    const o = emDemo ? { usuario: 901, demo: true, persona: u.id } : { usuario: u.id };
    pedidos.push(a.post('/api/eco/lento', { n, ms: (n * 7) % 23 }, o).then((r) => ({ r, n, u, emDemo })));
  }
  for (const { r, n, u, emDemo } of await Promise.all(pedidos)) {
    assert.equal(r.status, 200);
    assert.deepEqual(r.corpo, { id: u.id, perfil: u.perfil, n, demo: emDemo, bx: emDemo ? 'exemplo 1' : 'real' }, `pedido ${n}`);
  }
  assert.equal(fab.chamadas, 1);
});

// ---------- o processo de verdade ----------

function iniciarServidor(t, ambiente, arquivo = path.join(__dirname, '..', 'server.js')) {
  const filho = spawn(process.execPath, [arquivo], {
    cwd: path.join(path.dirname(arquivo), '..'),
    // Ambiente mínimo, montado aqui: o processo de teste não repassa webhook nem chave nenhuma ao servidor que sobe.
    env: { PATH: process.env.PATH || '', NODE_NO_WARNINGS: '1', ...ambiente },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const s = { filho, saida: '', erros: '' };
  filho.stdout.on('data', (d) => { s.saida += d; });
  filho.stderr.on('data', (d) => { s.erros += d; });
  s.fim = new Promise((ok) => filho.once('exit', (codigo, sinal) => ok({ codigo, sinal })));
  t.after(() => { if (filho.exitCode === null && filho.signalCode === null) filho.kill('SIGKILL'); });
  s.porta = comPrazo(new Promise((ok, falha) => {
    filho.stdout.on('data', () => { const m = /na porta (\d+)/.exec(s.saida); if (m) ok(Number(m[1])); });
    s.fim.then(({ codigo }) => falha(new Error(`o servidor saiu (código ${codigo}) antes de subir:\n${s.erros.slice(0, 3000)}`)));
  }), 20000, 'a partida do servidor');
  s.porta.catch(() => {});                       // quem não espera a porta (teste de partida recusada) olha s.fim
  return s;
}

test('node crm/server.js: sobe na PORT, responde /saude e /api/eu (DX_DEV=1) e encerra limpo com SIGTERM', async (t) => {
  const dados = pastaNova('processo');
  const s = iniciarServidor(t, { PORT: '0', DX_DEV: '1', DX_DATA_DIR: dados });
  const porta = await s.porta;

  const saude = await pedirEm(porta, 'GET', '/saude');
  assert.deepEqual([saude.status, saude.corpo], [200, { ok: true, versao: '0.2.0' }]);
  for (const [nome, valor] of Object.entries(SEGURANCA)) assert.equal(saude.cabecalhos[nome], valor);

  const inicio = Date.now();
  const eu = await pedirEm(porta, 'GET', '/api/eu');
  assert.equal(eu.status, 200);
  assert.ok(Date.now() - inicio < 4500, '/api/eu não espera pelo Bitrix24');
  assert.deepEqual([eu.corpo.versao, eu.corpo.id, eu.corpo.nome, eu.corpo.admin, eu.corpo.perfil, eu.corpo.gestao], ['0.2.0', '1', 'Desenvolvimento', true, 'diretor', true]);
  assert.deepEqual(eu.corpo.conexoes, { bitrix: false, whatsapp: false, asaas: false, diarios: false, agenda: false, ia: false }, 'sem webhook: Bitrix24 não conectado');
  assert.equal(eu.corpo.vazio, false);
  // Mesmo em desenvolvimento, quem chega pelo Gateway é quem o Gateway diz (aqui: um membro sem perfil no banco novo).
  assert.equal((await pedirEm(porta, 'GET', '/api/eu', { 'x-vibe-user-id': '905', 'x-vibe-user-role': 'MEMBER' })).status, 403);
  assert.equal((await pedirEm(porta, 'GET', '/api/selos')).status, 200);
  const casca = await pedirEm(porta, 'GET', '/');
  assert.ok(casca.status === 200 || casca.status === 404, 'a casca é de outro arquivo; aqui só importa que o servidor responde');
  assert.ok(fs.statSync(path.join(dados, 'crm.db')).isFile(), 'o banco fica em $DX_DATA_DIR/crm.db');

  s.filho.kill('SIGTERM');
  const { codigo, sinal } = await comPrazo(s.fim, 12000, 'o encerramento');
  assert.deepEqual([codigo, sinal], [0, null], `saída limpa (stderr: ${s.erros.slice(0, 1500)})`);
  assert.match(s.saida, /CRM DEXSATA 0\.2\.0 na porta \d+/);
  assert.ok(!/Error:|at .*\(.*:\d+:\d+\)/.test(s.erros.replace(/Bitrix24 sem resposta[^\n]*\n?/g, '')), `sem erro inesperado no console: ${s.erros.slice(0, 1500)}`);
});

test('node crm/server.js como programa principal: módulos, telas e dados de exemplo nos lugares padrão — e o módulo que importa ../server recebe o Erro', async (t) => {
  // Árvore igual à do app, com cópia do núcleo e o resto de mentira: assim o teste não depende do que os outros módulos já escreveram.
  const raiz = pastaNova('copia'), crm = path.join(raiz, 'crm');
  fs.mkdirSync(path.join(raiz, 'lib'));
  fs.mkdirSync(path.join(crm, 'modulos'), { recursive: true });
  fs.mkdirSync(path.join(crm, 'public', 'telas'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', '..', 'lib', 'regras.js'), path.join(raiz, 'lib', 'regras.js'));
  fs.copyFileSync(path.join(__dirname, '..', '..', 'lib', 'copia.js'), path.join(raiz, 'lib', 'copia.js'));
  fs.copyFileSync(path.join(__dirname, '..', '..', 'lib', 'origem.js'), path.join(raiz, 'lib', 'origem.js'));
  fs.copyFileSync(path.join(__dirname, '..', '..', 'lib', 'rede.js'), path.join(raiz, 'lib', 'rede.js'));
  for (const nome of ['server.js', 'banco.js']) fs.copyFileSync(path.join(__dirname, '..', nome), path.join(crm, nome));
  fs.mkdirSync(path.join(crm, 'dominio'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'dominio', 'acessos.js'), path.join(crm, 'dominio', 'acessos.js'));
  fs.writeFileSync(path.join(crm, 'bitrix.js'), "'use strict';\nexports.criar = (webhook) => ({ nome: webhook ? 'com webhook' : 'sem webhook', async dic() { return {}; }, async negocios() { return []; } });\n");
  fs.writeFileSync(path.join(crm, 'demo.js'), `'use strict';
const Banco = require('./banco');
exports.criar = async () => ({ bx: { nome: 'exemplo' }, db: Banco.abrir(':memory:'), personas: [{ id: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado' }] });
`);
  // O módulo importa o servidor (para o Erro) como os módulos de verdade fazem. Com o servidor sendo o programa principal,
  // esse require acontece no meio da partida.
  fs.writeFileSync(path.join(crm, 'modulos', 'eco.js'), `'use strict';
const { Erro, VERSAO, criarApp } = require('../server');
module.exports = (app) => {
  app.get('/api/eco/ola', { livre: true }, (ctx) => ({ nome: ctx.u.nome, bx: ctx.bx.nome, versao: VERSAO, tipos: [typeof Erro, typeof criarApp] }));
  app.get('/api/eco/erro', { livre: true }, () => { throw new Erro(418, 'recusa vinda do módulo'); });
  app.get('/api/eco/rotina', { livre: true }, (ctx) => ({ rodou: ctx.db.get("SELECT COUNT(*) AS n FROM config WHERE k = 'eco.rotina'").n }));
  app.rotina('eco.marca', { cadaMin: 1 }, (ctx) => { ctx.db.run("INSERT INTO config (k, v) VALUES ('eco.rotina', ?) ON CONFLICT(k) DO NOTHING", ctx.u.nome); });
  app.selo('eco', { livre: true }, () => 3);
};
`);
  fs.writeFileSync(path.join(crm, 'public', 'index.html'), '<!doctype html><title>cópia</title>\n<!--TELAS-->\n');
  fs.writeFileSync(path.join(crm, 'public', 'base.js'), '// base\n');
  fs.writeFileSync(path.join(crm, 'public', 'telas', 'eco.js'), '// tela eco\n');

  const s = iniciarServidor(t, { PORT: '0', DX_DEV: '1', DX_DEMO: '1', DX_DATA_DIR: path.join(raiz, 'dados') }, path.join(crm, 'server.js'));
  const porta = await s.porta;
  const ola = await pedirEm(porta, 'GET', '/api/eco/ola');
  assert.deepEqual([ola.status, ola.corpo], [200, { nome: 'Desenvolvimento', bx: 'sem webhook', versao: '0.2.0', tipos: ['function', 'function'] }]);
  const recusa = await pedirEm(porta, 'GET', '/api/eco/erro');
  assert.deepEqual([recusa.status, recusa.corpo], [418, { erro: 'recusa vinda do módulo' }], 'o Erro do módulo é o do servidor (não um objeto vazio do require circular)');
  assert.deepEqual((await pedirEm(porta, 'GET', '/api/selos')).corpo, { eco: 3 });
  const eu = (await pedirEm(porta, 'GET', '/api/eu')).corpo;
  assert.deepEqual([eu.conexoes.bitrix, eu.vazio, eu.podeDemo], [true, true, true]);
  // Telas e casca saem de crm/public; dados de exemplo, de crm/demo.js.
  const casca = await pedirEm(porta, 'GET', '/');
  assert.deepEqual([casca.status, casca.corpo], [200, `<!doctype html><title>cópia</title>\n<script src="/telas/eco.js?v=${versaoDe(Buffer.from('// tela eco\n'))}"></script>\n`]);
  assert.equal((await pedirEm(porta, 'GET', '/telas/eco.js')).status, 200);
  const exemplo = await pedirEm(porta, 'GET', '/api/eco/ola', { 'x-dx-demo': '1', 'x-dx-persona': '905' });
  assert.deepEqual([exemplo.status, exemplo.corpo.nome, exemplo.corpo.bx], [200, 'Dra. Beatriz Lopes', 'exemplo']);
  // A rotina roda sozinha depois do primeiro pedido identificado, com os temporizadores de verdade.
  let rodou = 0;
  for (let i = 0; i < 100 && !rodou; i++) { await esperar(30); rodou = (await pedirEm(porta, 'GET', '/api/eco/rotina')).corpo.rodou; }
  assert.equal(rodou, 1);

  s.filho.kill('SIGTERM');
  assert.deepEqual(await comPrazo(s.fim, 12000, 'o encerramento'), { codigo: 0, sinal: null }, `saída limpa (stderr: ${s.erros.slice(0, 1500)})`);
  assert.equal(s.erros, '', 'nada no console de erro');
});

test('node crm/server.js: PORT inválida não sobe; porta ocupada sai com erro claro', async (t) => {
  const dados = pastaNova('processo');
  const invalida = iniciarServidor(t, { PORT: 'abc', DX_DATA_DIR: dados });
  assert.deepEqual(await comPrazo(invalida.fim, 20000, 'a saída'), { codigo: 1, sinal: null });
  assert.match(invalida.erros, /PORT inválida/);

  const ocupante = net.createServer();
  await new Promise((ok) => ocupante.listen(0, ok));
  t.after(() => ocupante.close());
  const ocupada = iniciarServidor(t, { PORT: String(ocupante.address().port), DX_DATA_DIR: dados });
  assert.deepEqual(await comPrazo(ocupada.fim, 20000, 'a saída'), { codigo: 1, sinal: null });
  assert.match(ocupada.erros, /o servidor não subiu/);
});
