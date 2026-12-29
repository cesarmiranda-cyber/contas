'use strict';
// Perfis de acesso personalizados (crm/dominio/acessos.js): o catálogo de telas confere com as rotas e com o menu de verdade,
// cada opção de cada tela abre (e só grava) o que diz, e a criação, a troca, as exceções e as travas da diretoria.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { montar } = require('./apoio');
const R = require('../../lib/regras');
const A = require('../dominio/acessos');

const AGORA = '2026-12-14T15:00:00.000Z';
const cena = async (t, o = {}) => { const a = await montar({ relogio: () => new Date(AGORA), ...o }); t.after(() => a.fechar()); return a; };
// Uma leitura e uma gravação de cada tela.
const ABRIR = {
  prazos: '/api/prazos/painel', pastas: '/api/pastas/lista', indicacoes: '/api/indicacoes/painel', acervo: '/api/acervo/listar', publicacoes: '/api/publicacoes/painel', anuencias: '/api/anuencias/painel',
  cadastro: '/api/cadastro/painel', funil: '/api/funil/painel', followup: '/api/funil/followups', trabalhista: '/api/trabalhista/lista', acordos: '/api/acordos/painel', executiva: '/api/executiva/painel',
  dre: '/api/dre/painel', faturas: '/api/faturas/painel', ia: '/api/ia/painel', simulacao: '/api/ia/simulacao',
};
const GRAVAR = {
  prazos: '/api/prazos/ciencia', pastas: '/api/pastas/transicao', indicacoes: '/api/indicacoes/recusa', acervo: '/api/acervo/apagar', publicacoes: '/api/publicacoes/registrar', anuencias: '/api/anuencias/providencia',
  cadastro: '/api/cadastro/criar', funil: '/api/funil/transicao', followup: '/api/funil/followup-novo', trabalhista: '/api/trabalhista/acao', acordos: '/api/acordos/registrar', dre: '/api/dre/lancar', faturas: '/api/faturas/nova', ia: '/api/ia/assumir',
};
const PESSOA = { coord_tecnico: 902, coord_adm: 903, financeiro: 904, advogado: 905, comercial: 906 };
const semAcesso = (r) => r.status === 403;
const abre = async (a, tela, o) => { const r = await a.get(ABRIR[tela], o); assert.ok([200, 403].includes(r.status), `${tela}: ${r.status} ${JSON.stringify(r.corpo).slice(0, 200)}`); return r.status === 200; };

test('o catálogo é o que o sistema já fazia: cada perfil do escritório, sem personalização, abre as telas da coluna padrão (rotas e menu)', async (t) => {
  const a = await cena(t);
  const base = fs.readFileSync(path.join(__dirname, '..', 'public', 'base.js'), 'utf8'), i = base.indexOf('const MENU = [');
  const menu = vm.runInNewContext(base.slice(i, base.indexOf('];', i) + 2).replace('const MENU', 'MENU') + ';JSON.stringify(MENU)');
  const itens = JSON.parse(menu).flatMap((g) => g.itens);
  assert.deepEqual(A.TELAS.map((x) => x.id).sort(), itens.map((x) => x.rota).filter((x) => !['perfis', 'ajuda'].includes(x)).sort(), 'as mesmas telas do menu');
  assert.deepEqual(Object.keys(ABRIR).sort(), A.TELAS.map((x) => x.id).sort());
  for (const p of A.NATIVOS) for (const tela of A.TELAS) {
    const padrao = A.padraoDe(p, tela.id), m = itens.find((x) => x.rota === tela.id);
    assert.ok(A.opcaoDe(tela.id, padrao), `${tela.id}/${p}: o padrão é uma das opções`);
    const noMenu = !!(m.todos || (m.perfis || []).includes(p) || (m.modulos || []).some((x) => R.nivel(p, x)));
    assert.equal(padrao !== 'nenhum', noMenu, `${tela.id}/${p}: menu`);
    assert.equal(await abre(a, tela.id, { usuario: PESSOA[p] }), padrao !== 'nenhum', `${tela.id}/${p}: rota`);
  }
});

test('toda rota de módulo tem dona: uma tela do catálogo, ou Perfis e permissões', () => {
  const dir = path.join(__dirname, '..', 'modulos'), rotas = [];
  const app = { get: (c) => rotas.push(c), post: (c) => rotas.push(c), selo() {}, rotina() {} };
  for (const f of fs.readdirSync(dir)) require(path.join(dir, f))(app);
  assert.ok(rotas.length > 120);
  assert.deepEqual(rotas.filter((c) => !A.telaDaRota(c) && !c.startsWith('/api/perfis/')), []);
  assert.deepEqual([A.telaDaRota('/api/prazo/abrir'), A.telaDaRota('/api/funil/followup-novo'), A.telaDaRota('/api/funil/painel'), A.telaDaRota('/api/ia/simulacao'), A.telaDaRota('/api/ia/painel'), A.telaDaRota('/api/eu')], ['prazos', 'followup', 'funil', 'simulacao', 'ia', '']);
});

test('cada opção de cada tela, em cada perfil base: abre quando deve, só consulta quando diz, e as outras telas não mudam', async (t) => {
  const a = await cena(t);
  for (const [base, id] of Object.entries(PESSOA)) for (const tela of A.TELAS) for (const o of tela.opcoes) {
    a.db.upd('colaboradores', String(id), { ajustes: JSON.stringify({ [tela.id]: o.id }) });
    const oQue = `${base} · ${tela.id} · ${o.id}`, quem = { usuario: id };
    assert.equal(await abre(a, tela.id, quem), o.id !== 'nenhum', oQue);
    if (!GRAVAR[tela.id]) continue;
    const g = await a.post(GRAVAR[tela.id], {}, quem), igualAoPadrao = o.id === A.padraoDe(base, tela.id);
    if (o.id === 'nenhum') assert.ok(semAcesso(g), oQue);
    else if (o.soVer) assert.ok(semAcesso(g), `${oQue}: só consulta não grava (${g.status})`);
    else if (o.id === 'total' && !igualAoPadrao) assert.ok(!semAcesso(g) && g.status !== 500, `${oQue}: grava (${g.status} ${JSON.stringify(g.corpo)})`);
  }
});

const TELAS_DO_ESTAGIO = { prazos: 'ver', pastas: 'ver', trabalhista: 'nenhum', funil: 'nenhum', followup: 'nenhum', acordos: 'nenhum', publicacoes: 'ver' };
test('criar um perfil, dar a alguém, mudar e apagar: vale na hora, no menu, nas rotas e nos selos, e fica na auditoria', async (t) => {
  const a = await cena(t);
  const c = await a.post('/api/perfis/acesso-salvar', { nome: 'Estagiário(a)', descricao: 'Acompanha sem mexer', base: 'advogado', telas: TELAS_DO_ESTAGIO });
  assert.deepEqual([c.status, c.corpo.id], [200, 'p1'], JSON.stringify(c.corpo));
  assert.equal((await a.post('/api/perfis/colaborador', { id: '907', perfil: 'p1' })).corpo.mudou, true);
  assert.deepEqual({ ...a.db.get("SELECT perfil, perfil_acesso FROM colaboradores WHERE bitrix_id = '907'") }, { perfil: 'advogado', perfil_acesso: 'p1' });
  const eu = (await a.get('/api/eu', { usuario: 907 })).corpo;
  assert.deepEqual([eu.perfilNome, eu.perfil, eu.perfilAcesso, eu.inicio], ['Estagiário(a)', 'advogado', 'p1', '#prazos']);
  assert.equal(eu.telas.trabalhista, null);
  assert.deepEqual([eu.telas.publicacoes.perfil, eu.telas.publicacoes.soVer, eu.telas.publicacoes.niveis.prazos], ['coord_tecnico', true, 'ver']);
  assert.equal(await abre(a, 'publicacoes', { usuario: 907 }), true);
  assert.equal((await a.get('/api/trabalhista/lista', { usuario: 907 })).status, 403);
  assert.match((await a.post('/api/publicacoes/registrar', {}, { usuario: 907 })).corpo.erro, /só de consulta/);
  assert.equal((await a.get('/api/trabalhista/lista', { usuario: 905 })).status, 200, 'os outros advogados não mudam');
  assert.equal((await a.get('/api/selos', { usuario: 907 })).corpo.followup, 0);
  // a diretoria vê como o perfil criado
  const como = (await a.get('/api/eu', { como: 'p1' })).corpo;
  assert.deepEqual([como.como, como.perfilNome, como.telas.trabalhista], [true, 'Estagiário(a)', null]);
  assert.equal((await a.get('/api/trabalhista/lista', { como: 'p1' })).status, 403);
  // mudar o perfil muda quem está nele; o que voltou ao padrão sai do banco
  assert.equal((await a.post('/api/perfis/acesso-salvar', { id: 'p1', nome: 'Estágio', base: 'advogado', telas: { ...TELAS_DO_ESTAGIO, trabalhista: 'proprios' } })).status, 200);
  assert.equal((await a.get('/api/trabalhista/lista', { usuario: 907 })).status, 200);
  assert.equal(JSON.parse(a.db.get("SELECT telas FROM perfis_acesso WHERE id = 'p1'").telas).trabalhista, undefined);
  // trocar o base leva junto quem está nele
  await a.post('/api/perfis/acesso-salvar', { id: 'p1', nome: 'Estágio', base: 'comercial', telas: {} });
  assert.equal(a.db.get("SELECT perfil FROM colaboradores WHERE bitrix_id = '907'").perfil, 'comercial');
  assert.match((await a.post('/api/perfis/acesso-apagar', { id: 'p1' })).corpo.erro, /1 pessoa/);
  await a.post('/api/perfis/colaborador', { id: '907', perfil: 'advogado' });
  assert.equal((await a.post('/api/perfis/acesso-apagar', { id: 'p1' })).status, 200);
  assert.equal((await a.post('/api/perfis/acesso-salvar', { nome: 'Outro', base: 'advogado', telas: {} })).corpo.id, 'p2', 'o número não volta');
  const acoes = a.db.all("SELECT acao FROM auditoria WHERE acao LIKE 'perfis.%' ORDER BY id").map((l) => l.acao);
  assert.deepEqual(acoes, ['perfis.acesso-criar', 'perfis.trocar', 'perfis.acesso-mudar', 'perfis.acesso-mudar', 'perfis.trocar', 'perfis.acesso-apagar', 'perfis.acesso-criar']);
});

test('perfil do escritório personalizado e devolvido ao padrão; exceção de uma pessoa ganha do perfil e sai na troca', async (t) => {
  const a = await cena(t), fin = { usuario: 904 };
  assert.equal((await a.post('/api/perfis/acesso-salvar', { id: 'financeiro', nome: 'ignorado', base: 'comercial', telas: { dre: 'nenhum', faturas: 'ver' } })).status, 200);
  assert.deepEqual([(await a.get('/api/eu', fin)).corpo.perfilNome, await abre(a, 'dre', fin), await abre(a, 'faturas', fin), (await a.post('/api/faturas/nova', {}, fin)).status], [R.PERFIS.financeiro, false, true, 403]);
  assert.equal((await a.post('/api/perfis/acesso-pessoa', { id: '904', telas: { dre: 'ver', faturas: 'ver' } })).corpo.excecoes, 1, 'o que é igual ao perfil não é exceção');
  assert.equal(await abre(a, 'dre', fin), true);
  const p = (await a.get('/api/perfis/acesso-pessoa?id=904')).corpo;
  assert.deepEqual([p.ajustes, p.doPerfil.dre, p.doPerfil.faturas], [{ dre: 'ver' }, 'nenhum', 'ver']);
  // exceção igual ao padrão do base, diferente do perfil personalizado: vale o padrão
  await a.post('/api/perfis/acesso-pessoa', { id: '904', telas: { dre: 'total' } });
  assert.notEqual((await a.post('/api/dre/lancar', {}, fin)).status, 403);
  assert.equal((await a.post('/api/perfis/acesso-apagar', { id: 'financeiro' })).corpo.mudou, true);
  assert.deepEqual((await a.get('/api/eu', fin)).corpo.telas, {});
  await a.post('/api/perfis/acesso-pessoa', { id: '904', telas: { dre: 'nenhum' } });
  await a.post('/api/perfis/colaborador', { id: '904', perfil: 'comercial' });
  assert.equal(a.db.get("SELECT ajustes FROM colaboradores WHERE bitrix_id = '904'").ajustes, '');
});

test('o início cai numa tela que abre; quem só tem uma tela começa nela', async (t) => {
  const a = await cena(t), so = (tela, opcao) => Object.fromEntries(A.TELAS.map((x) => [x.id, x.id === tela ? opcao : 'nenhum']));
  await a.post('/api/perfis/acesso-pessoa', { id: '906', telas: so('acordos', 'ver') });
  assert.equal((await a.get('/api/eu', { usuario: 906 })).corpo.inicio, '#acordos');
});

test('quem mexe é só a diretoria de verdade, e ela não se tranca do lado de fora; entrada ruim não grava nada', async (t) => {
  const a = await cena(t), foto = () => JSON.stringify([a.db.all('SELECT * FROM perfis_acesso'), a.db.all('SELECT * FROM colaboradores ORDER BY bitrix_id'), a.db.all('SELECT * FROM config')]);
  await a.post('/api/perfis/acesso-salvar', { nome: 'Recepção', base: 'comercial', telas: {} });
  const antes = foto(), rotas = [['/api/perfis/acesso-salvar', { nome: 'Novo perfil', base: 'advogado', telas: {} }], ['/api/perfis/acesso-apagar', { id: 'p1' }], ['/api/perfis/acesso-pessoa', { id: '905', telas: { dre: 'total' } }]];
  for (const quem of [{ usuario: 902 }, { usuario: 905 }, { usuario: 903, papel: 'ADMIN' }, { como: 'coord_adm' }]) for (const [c, corpo] of rotas) assert.equal((await a.post(c, corpo, quem)).status, 403, `${c} ${JSON.stringify(quem)}`);
  const ruins = [
    ['acesso-salvar', { id: 'diretor', telas: { dre: 'nenhum' } }, 400], ['acesso-salvar', { nome: 'Tudo', base: 'diretor', telas: {} }, 400], ['acesso-salvar', { nome: 'Tudo', base: 'parceira', telas: {} }, 400],
    ['acesso-salvar', { nome: 'recepção', base: 'advogado', telas: {} }, 409], ['acesso-salvar', { nome: R.PERFIS.advogado, base: 'advogado', telas: {} }, 409], ['acesso-salvar', { nome: 'ab', base: 'advogado', telas: {} }, 400],
    ['acesso-salvar', { nome: 'Novo perfil', base: 'advogado' }, 400], ['acesso-salvar', { nome: 'Novo perfil', base: 'advogado', telas: { perfis: 'total' } }, 400], ['acesso-salvar', { nome: 'Novo perfil', base: 'advogado', telas: { dre: 'diretor' } }, 400],
    ['acesso-salvar', { nome: 'Novo perfil', base: 'advogado', telas: Object.fromEntries(A.TELAS.map((x) => [x.id, 'nenhum'])) }, 400], ['acesso-salvar', { id: 'p99', nome: 'Novo perfil', base: 'advogado', telas: {} }, 404],
    ['acesso-apagar', { id: 'p99' }, 404], ['acesso-pessoa', { id: '901', telas: { dre: 'nenhum' } }, 400], ['acesso-pessoa', { id: '999', telas: { dre: 'total' } }, 404], ['colaborador', { id: '905', perfil: 'p99' }, 400], ['colaborador', { id: '905', perfil: 'parceira' }, 400],
  ];
  for (const [c, corpo, status] of ruins) assert.equal((await a.post(`/api/perfis/${c}`, corpo)).status, status, `${c} ${JSON.stringify(corpo).slice(0, 90)}`);
  assert.equal(foto(), antes);
  // o acesso gravado com lixo não derruba ninguém: vale o perfil base
  a.db.upd('colaboradores', '905', { perfil_acesso: 'p77', ajustes: '{"dre":"diretor","x":1' });
  assert.deepEqual((await a.get('/api/eu', { usuario: 905 })).corpo.telas, {});
});
