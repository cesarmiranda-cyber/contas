'use strict';
// Módulo "perfis" (crm/modulos/perfis.js): #perfis/<aba>. Quem entra em cada rota (só a gestão, pela pessoa de verdade), a
// validação da entrada, o caminho feliz de cada ação conferido no Bitrix24 de mentira e no banco, cada recusa sem gravar
// nada, as regras dos colaboradores (ninguém se bloqueia, sempre resta um diretor), as consultas com a rede simulada e a
// trava de desempenho (dobrar os registros não aumenta as chamadas ao Bitrix24).
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar, USUARIOS } = require('./apoio');
const D = require('../dominio');
const R = require('../../lib/regras');
const IDS = require('../../bitrix/ids.json');
const Estrutura = require('../estrutura');
const Perfis = require('../modulos/perfis');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const DIRETOR = 901, COORD_TEC = 902, BEATRIZ = 905, RENATA = 907, SEM_PERFIL = 999;
const dx = (c) => `UF_CRM_DX_${c}`;

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['perfis'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
// Cala o console.error enquanto roda o que se espera que registre erro.
async function calado(fazer) {
  const original = console.error;
  console.error = () => {};
  try { return await fazer(); } finally { console.error = original; }
}
// A BrasilAPI de mentira: guarda cada saída e responde o que o teste mandar.
function redeFalsa(t, responder) {
  const original = Perfis.rede.buscar, saidas = [];
  Perfis.rede.buscar = async (url, opcoes) => { saidas.push({ url, opcoes }); return responder(url, opcoes); };
  t.after(() => { Perfis.rede.buscar = original; });
  return saidas;
}
const resposta = (status, corpo) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (corpo === undefined) throw new SyntaxError('JSON quebrado'); return corpo; } });

// O que uma recusa não pode mexer: gravações no Bitrix24 de mentira e as tabelas que o módulo alcança.
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), colaboradores: a.db.all('SELECT * FROM colaboradores ORDER BY bitrix_id'), config: a.db.all('SELECT * FROM config ORDER BY k'),
  auditoria: a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao <> 'arquivo.baixado'").n,
});
const colaborador = (a, id) => a.db.get('SELECT nome, perfil, ativo, criado_por, criado_em, alterado_em FROM colaboradores WHERE bitrix_id = ?', String(id));
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, quem_nome, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao).map((l) => ({ ...l, detalhe: JSON.parse(l.detalhe) }));
const painel = async (a, aba, o) => { const r = await a.get(`/api/perfis/painel?aba=${aba}`, o); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
const registro = (a, o = {}) => a.db.ins('auditoria', { quando: AGORA, quem_id: '901', quem_nome: 'Diretoria', acao: 'prazos.criar', alvo: 'prazo:1', detalhe: null, ...o });

const ABAS = ['permissoes', 'colaboradores', 'termos', 'parametros', 'auditoria', 'estrutura', 'consultas', 'conexoes'];
const GETS = ['/api/perfis/painel', ...ABAS.map((aba) => `/api/perfis/painel?aba=${aba}`), '/api/perfis/auditoria-exportar', '/api/perfis/cnpj?n=11222333000181', '/api/perfis/cep?n=90010000', '/api/perfis/pendencias?id=905'];
const POSTS = [
  ['/api/perfis/colaborador', { id: '999', perfil: 'advogado' }], ['/api/perfis/bloquear', { id: '905' }], ['/api/perfis/desbloquear', { id: '905' }], ['/api/perfis/atua-advogado', { id: '902', atua: true }],
  ['/api/perfis/termos-vencimento', { id: 501, vencimento: '2027-06-30' }], ['/api/perfis/parametro', { chave: 'multa_pct', valor: 2 }],
];

// ---------- quem entra ----------
test('as rotas do módulo são só estas, todas da gestão (as do Portal, só da diretoria); a auditoria não tem rota que altere ou apague', async (t) => {
  const a = await cena(t);
  const rotas = a.app.rotas.filter((r) => r.modulo === 'perfis');
  assert.deepEqual(rotas.map((r) => `${r.metodo} ${r.caminho}`).sort(), [
    'GET /api/perfis/acesso-pessoa', 'GET /api/perfis/auditoria-exportar', 'GET /api/perfis/cep', 'GET /api/perfis/cnpj', 'GET /api/perfis/copia', 'GET /api/perfis/painel', 'GET /api/perfis/pendencias', 'GET /api/perfis/portal',
    'GET /api/perfis/portal/comunicados', 'GET /api/perfis/portal/materiais', 'GET /api/perfis/portal/material',
    'POST /api/perfis/acesso-apagar', 'POST /api/perfis/acesso-pessoa', 'POST /api/perfis/acesso-salvar', 'POST /api/perfis/atua-advogado', 'POST /api/perfis/bloquear', 'POST /api/perfis/colaborador', 'POST /api/perfis/desbloquear', 'POST /api/perfis/parametro',
    'POST /api/perfis/portal/acesso', 'POST /api/perfis/portal/comunicado', 'POST /api/perfis/portal/comunicado-encerrar', 'POST /api/perfis/portal/convite',
    'POST /api/perfis/portal/dois-passos-empresa', 'POST /api/perfis/portal/dois-passos-usuario', 'POST /api/perfis/portal/email', 'POST /api/perfis/portal/empresa', 'POST /api/perfis/portal/liberar',
    'POST /api/perfis/portal/material-apagar', 'POST /api/perfis/portal/material-enviar', 'POST /api/perfis/portal/nome', 'POST /api/perfis/portal/perfil', 'POST /api/perfis/portal/perfil-apagar', 'POST /api/perfis/portal/usuario', 'POST /api/perfis/termos-vencimento',
  ]);
  // Acesso ao Portal e materiais do Portal (crm/testes/portal.test.js): o perfil diretor em uso, não a gestão
  for (const r of rotas) {
    assert.deepEqual(r.regra, (r.caminho.startsWith('/api/perfis/portal') || r.caminho.startsWith('/api/perfis/acesso-')) ? { perfis: ['diretor'] } : { gestao: true }, r.caminho);
    if (r.caminho === '/api/perfis/portal/material-enviar') assert.equal(r.corpoMax, 14_500_000, 'material de até 10 MB, em base64');
  }
  assert.deepEqual(a.app.rotinas.filter((r) => r.nome.startsWith('perfis')).map((r) => [r.nome, r.cadaMin]), [['perfis.copia', 60]], 'a única rotina é a cópia de segurança, que não toca no Bitrix24');
});

test('sem identidade é 401; os outros perfis e quem não tem perfil recebem 403 em todas as rotas, e nada é gravado nem consultado fora', async (t) => {
  const a = await cena(t), saidas = redeFalsa(t, () => resposta(200, {}));
  const antes = foto(a);
  for (const caminho of GETS) assert.equal((await a.get(caminho, { usuario: null })).status, 401, caminho);
  for (const u of USUARIOS.filter((x) => x.perfil !== 'diretor')) {
    for (const caminho of GETS) {
      const r = await a.get(caminho, { usuario: u.id });
      assert.equal(r.status, 403, `${u.id} GET ${caminho}`);
      assert.equal(typeof r.corpo.erro, 'string');
    }
    for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, corpo, { usuario: u.id })).status, 403, `${u.id} POST ${caminho}`);
  }
  assert.equal(foto(a), antes);
  assert.equal(saidas.length, 0);
});

test('a diretoria entra; "ver como" outro perfil não tira a diretoria da tela; administrador do Bitrix24 com outro perfil entra, mas não define parâmetro', async (t) => {
  const a = await cena(t);
  for (const aba of ['permissoes', 'colaboradores', 'termos', 'parametros', 'auditoria', 'estrutura', 'consultas', 'conexoes']) assert.equal((await painel(a, aba)).aba, aba);
  assert.equal((await a.get('/api/perfis/painel?aba=colaboradores', { usuario: DIRETOR, como: 'advogado' })).status, 200);
  // A Beatriz é advogada no CRM e administradora no Bitrix24: é gestão, mas o parâmetro é só da diretoria (regra do domínio).
  const adm = { usuario: BEATRIZ, papel: 'ADMIN' };
  assert.equal((await painel(a, 'parametros', adm)).podeDefinir, false);
  assert.equal((await painel(a, 'parametros')).podeDefinir, true);
  const antes = foto(a);
  const r = await a.post('/api/perfis/parametro', { chave: 'multa_pct', valor: 2 }, adm);
  assert.equal(r.status, 403);
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/perfis/colaborador', { id: '999', perfil: 'comercial' }, adm)).status, 200);
  assert.equal(auditoriaDe(a, 'perfis.conceder')[0].quem_id, '905');
});

test('POST sem X-DX é 403 e sem JSON é 415, sem gravar nada', async (t) => {
  const a = await cena(t), antes = foto(a);
  for (const [caminho, corpo] of POSTS) {
    assert.equal((await a.post(caminho, corpo, { semXDX: true })).status, 403, caminho);
    assert.equal((await a.post(caminho, JSON.stringify(corpo), { tipo: 'text/plain' })).status, 415, caminho);
  }
  assert.equal(foto(a), antes);
});

test('o papel de administrador do Bitrix24 não abre a gestão para quem tem linha de parceira ou está bloqueado; visitante também é 403', async (t) => {
  const a = await cena(t), saidas = redeFalsa(t, () => resposta(200, {}));
  a.db.run("INSERT INTO colaboradores (bitrix_id, nome, perfil, ativo, criado_em, criado_por) VALUES ('999', 'Usuário sem perfil', 'parceira', 1, ?, 'teste')", AGORA);
  a.db.run("UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = ?", String(COORD_TEC));
  const antes = foto(a);
  for (const o of [{ usuario: SEM_PERFIL, papel: 'ADMIN' }, { usuario: COORD_TEC, papel: 'ADMIN' }, { usuario: 'net_123', papel: 'ADMIN' }, { usuario: 'share:abc' }]) {
    for (const caminho of GETS) assert.equal((await a.get(caminho, o)).status, 403, `${JSON.stringify(o)} GET ${caminho}`);
    for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, corpo, o)).status, 403, `${JSON.stringify(o)} POST ${caminho}`);
  }
  assert.equal(foto(a), antes);
  assert.equal(saidas.length, 0);
});

// ---------- permissões ----------
test('permissoes: o mapa é o de regras.js, na ordem do layout, com a legenda e o resumo de termos e auditoria', async (t) => {
  const a = await cena(t);
  registro(a, { quando: '2026-12-10T12:00:00.000Z' });
  const d = await painel(a, 'permissoes');
  assert.deepEqual(d.perfis.map((p) => p.id), ['diretor', 'coord_tecnico', 'coord_adm', 'financeiro', 'advogado', 'comercial', 'parceira']);
  assert.deepEqual(d.perfis.map((p) => p.nome), Object.values(R.PERFIS));
  assert.deepEqual(d.modulos.map((m) => m.nome), Object.values(R.MODULOS));
  assert.equal(d.modulos.length, 9);
  for (const m of d.modulos) d.perfis.forEach((p, i) => assert.equal(m.niveis[i], R.nivel(p.id, m.id), `${m.id} × ${p.id}`));
  // três células da página 25, para o desenho não se afastar do documento sem alguém notar
  const celula = (modulo, perfil) => d.modulos.find((m) => m.id === modulo).niveis[d.perfis.findIndex((p) => p.id === perfil)];
  assert.deepEqual([celula('acervo', 'coord_tecnico'), celula('faturas', 'parceira'), celula('dre', 'advogado'), celula('usuarios', 'diretor')], ['editar', 'proprios', '', 'total']);
  assert.deepEqual(d.niveis.map((n) => [n.id, n.rotulo, n.explicacao]), [
    ['total', 'Total', 'cria, edita e exclui'], ['editar', 'Editar', 'altera sem excluir'], ['ver', 'Ver', 'somente leitura'], ['proprios', 'Próprios', 'só o que é seu ou da sua empresa'],
  ]);
  assert.deepEqual(d.termos, { ok: true, total: 2, emDia: 0, vencendo: 0, vencido: 0, nunca: 2 });
  assert.deepEqual(d.auditoria, { total: 1, ultima: '2026-12-10T12:00:00.000Z' });
});

test('permissoes sem o Bitrix24: o mapa aparece igual e o resumo dos termos diz o que faltou; aba desconhecida é 400', async (t) => {
  const a = await cena(t);
  a.f.falhar(/./, 99);
  const d = await calado(() => painel(a, 'permissoes'));
  assert.equal(d.modulos.length, 9);
  assert.equal(d.termos.ok, false);
  assert.match(d.termos.erro, /Bitrix24/);
  assert.deepEqual(d.auditoria, { total: 0, ultima: '' });
  for (const aba of ['outra', 'permissoes%00', '../eu']) assert.equal((await a.get(`/api/perfis/painel?aba=${aba}`)).status, 400, aba);
  assert.equal((await a.get('/api/perfis/painel')).corpo.aba, 'permissoes');
});

// ---------- colaboradores ----------
test('colaboradores: usuários ativos do Bitrix24 cruzados com a tabela; quem saiu do Bitrix24 continua na lista', async (t) => {
  const a = await cena(t);
  a.db.ins('colaboradores', { bitrix_id: '950', nome: 'Dr. Fábio Nunes', perfil: 'advogado', ativo: 0, criado_em: '2026-01-10T12:00:00.000Z', criado_por: 'Diretoria' });
  a.f.usuario({ id: '951', nome: 'Inativa no Bitrix', ativo: false });
  const d = await painel(a, 'colaboradores');
  assert.deepEqual(d.bitrix, { ok: true });
  assert.deepEqual(d.perfis.map((p) => p.id), R.INTERNOS);
  assert.deepEqual(d.resumo, { comAcesso: 10, bloqueados: 1, semPerfil: 1, diretores: 1 });
  assert.equal(d.pessoas.length, 12);
  assert.deepEqual(d.pessoas.map((p) => p.situacao), [...Array(10).fill('ativo'), 'bloqueado', 'sem_perfil']);
  const de = (id) => d.pessoas.find((p) => p.id === String(id));
  assert.deepEqual(de(901), { id: '901', nome: 'Diretoria', cargo: 'Diretoria', noBitrix: true, perfil: 'diretor', perfilAcesso: 'diretor', ajustes: 0, perfilNome: 'Diretoria', situacao: 'ativo', desde: AGORA, alteradoEm: '', voce: true, podeAtuar: true, atuaAdvogado: false });
  assert.deepEqual([de(905).perfil, de(905).voce, de(905).noBitrix], ['advogado', false, true]);
  assert.deepEqual([de(950).situacao, de(950).noBitrix, de(950).nome], ['bloqueado', false, 'Dr. Fábio Nunes']);
  assert.deepEqual([de(999).situacao, de(999).perfil, de(999).perfilNome, de(999).desde], ['sem_perfil', '', '', '']);
  assert.equal(de(951), undefined, 'usuário inativo no Bitrix24 e sem linha no CRM não aparece');
});

test('também atua como advogado(a): marca opcional da diretoria e da coordenação técnica; entra nas listas, sem mudar permissão nenhuma', async (t) => {
  const a = await cena(t), pedir = (corpo, o) => a.post('/api/perfis/atua-advogado', corpo, o), marca = (id) => a.db.get('SELECT atua_advogado AS n FROM colaboradores WHERE bitrix_id = ?', String(id)).n;
  assert.equal(marca(902), 0, 'nasce desligada');
  const antes = foto(a);
  for (const [corpo, status] of [[{ id: '902' }, 400], [{ id: '902', atua: 'sim' }, 400], [{ id: 'x', atua: true }, 400], [{ id: '999', atua: true }, 404], [{ id: '905', atua: true }, 400], [{ id: '906', atua: true }, 400], [{ id: '903', atua: true }, 400], [{ id: '904', atua: true }, 400]]) {
    assert.equal((await pedir(corpo)).status, status, JSON.stringify(corpo));
  }
  assert.equal(foto(a), antes);
  const eu = (await a.get('/api/eu', { usuario: 902 })).corpo;
  assert.deepEqual((await pedir({ id: '902', atua: true })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await pedir({ id: '902', atua: true })).corpo, { ok: true, mudou: false }, 'clique repetido');
  assert.equal(marca(902), 1);
  assert.equal(auditoriaDe(a, 'perfis.atua-advogado').length, 1);
  const depois = (await a.get('/api/eu', { usuario: 902 })).corpo;
  assert.deepEqual([depois.perfil, depois.niveis], [eu.perfil, eu.niveis], 'o perfil principal manda');
  assert.equal((await painel(a, 'colaboradores')).pessoas.find((p) => p.id === '902').atuaAdvogado, true);
  // a diretoria pode marcar a si mesma; o administrador com outro perfil não marca quem é da diretoria
  assert.equal((await pedir({ id: '901', atua: true })).status, 200);
  assert.equal((await pedir({ id: '901', atua: false }, { usuario: 905, papel: 'ADMIN' })).status, 403);
  // quem passa a um perfil que não abre prazos e pastas perde a marca
  await a.post('/api/perfis/colaborador', { id: '902', perfil: 'financeiro' });
  assert.equal(marca(902), 0);
});

test('pendências de quem vai sair ou mudar de perfil: prazos em curso, casos abertos, leads e follow-ups; só informa', async (t) => {
  const a = await cena(t), prazo = (status) => a.db.ins('prazos', { caso_id: 1, funil: 'Indicações', tipo: 'Réplica', advogado_id: '905', status, criado_em: AGORA });
  prazo('aberto'); prazo('com_supervisor'); prazo('cumprido');
  a.f.novo('Indicações', 'Aprovada · em elaboração', { TITLE: 'a', ADVOGADO: '905' }); a.f.novo('Indicações', 'Reprovada', { TITLE: 'b', ADVOGADO: '905' });
  a.f.novo('Trabalhista', 'Pasta com a advogada', { TITLE: 'c', ADVOGADO: '905', COMERCIAL: '906' });
  a.db.ins('followups', { quando: HOJE, oque: 'Ligar', responsavel_id: '906', status: 'aberto', criado_em: AGORA });
  const de = async (id) => (await a.get(`/api/perfis/pendencias?id=${id}`)).corpo;
  assert.deepEqual(await de(905), { prazos: 2, followups: 0, casos: 2, leads: 0 });
  assert.deepEqual(await de(906), { prazos: 0, followups: 1, casos: 0, leads: 1 });
  assert.equal((await a.get('/api/perfis/pendencias?id=999')).status, 404);
  assert.equal((await a.get('/api/perfis/pendencias?id=x')).status, 400);
  a.f.falhar('crm.deal.list', 5);
  assert.deepEqual(await calado(() => de(905)), { prazos: 2, followups: 0, casos: null, leads: null });
  assert.equal((await a.post('/api/perfis/bloquear', { id: '905' })).status, 200, 'avisa, não impede');
});

test('dar perfil: grava a linha com o nome do Bitrix24 (o que o navegador mandar é ignorado), audita e a pessoa passa a entrar', async (t) => {
  const a = await cena(t);
  assert.equal((await a.get('/api/eu', { usuario: SEM_PERFIL })).status, 403);
  const r = await a.post('/api/perfis/colaborador', { id: '999', perfil: 'advogado', nome: '<b>Outro nome</b>', ativo: 0 });
  assert.deepEqual([r.status, r.corpo], [200, { ok: true, mudou: true }]);
  assert.deepEqual(colaborador(a, 999), { nome: 'Usuário sem perfil', perfil: 'advogado', ativo: 1, criado_por: 'Diretoria', criado_em: AGORA, alterado_em: null });
  assert.deepEqual(auditoriaDe(a, 'perfis.conceder'), [{ quem_id: '901', quem_nome: 'Diretoria', alvo: 'colaborador:999', detalhe: { nome: 'Usuário sem perfil', de: null, para: 'advogado' } }]);
  assert.equal((await a.get('/api/eu', { usuario: SEM_PERFIL })).corpo.perfil, 'advogado');
  assert.equal(escritas(a), 0, 'perfil é do banco do CRM: nada é gravado no Bitrix24');
});

test('trocar perfil: muda só o perfil, mantém o bloqueio e audita de/para; o mesmo perfil de novo não grava nada', async (t) => {
  const a = await cena(t);
  a.db.run('UPDATE colaboradores SET ativo = 0 WHERE bitrix_id = ?', '906');
  const r = await a.post('/api/perfis/colaborador', { id: 906, perfil: 'financeiro' });
  assert.deepEqual([r.status, r.corpo], [200, { ok: true, mudou: true }]);
  assert.deepEqual(colaborador(a, 906), { nome: 'Lúcia Andrade', perfil: 'financeiro', ativo: 0, criado_por: 'teste', criado_em: AGORA, alterado_em: AGORA });
  assert.deepEqual(auditoriaDe(a, 'perfis.trocar'), [{ quem_id: '901', quem_nome: 'Diretoria', alvo: 'colaborador:906', detalhe: { nome: 'Lúcia Andrade', de: 'comercial', para: 'financeiro' } }]);
  const antes = foto(a);
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: 906, perfil: 'financeiro' })).corpo, { ok: true, mudou: false });
  assert.equal(foto(a), antes);
});

test('colaboradores: entrada inválida é 400, pessoa fora do Bitrix24 é 404, e nada é gravado', async (t) => {
  const a = await cena(t), antes = foto(a);
  const ruins = [
    [{ id: '999' }, 400], [{ perfil: 'advogado' }, 400], [{ id: '0', perfil: 'advogado' }, 400], [{ id: '-1', perfil: 'advogado' }, 400], [{ id: '9 or 1=1', perfil: 'advogado' }, 400],
    [{ id: 1.5, perfil: 'advogado' }, 400], [{ id: ['999'], perfil: 'advogado' }, 400], [{ id: '999', perfil: 'parceira' }, 400], [{ id: '999', perfil: 'Advogado' }, 400],
    [{ id: '999', perfil: ['advogado'] }, 400], [{ id: '999', perfil: '' }, 400], [{ id: '12345', perfil: 'advogado' }, 404],
  ];
  for (const [corpo, status] of ruins) assert.equal((await a.post('/api/perfis/colaborador', corpo)).status, status, JSON.stringify(corpo));
  for (const rota of ['bloquear', 'desbloquear']) {
    for (const id of [undefined, '', 'abc', '0', 12.5, { id: 1 }]) assert.equal((await a.post(`/api/perfis/${rota}`, { id })).status, 400, `${rota} ${JSON.stringify(id)}`);
  }
  // Desbloquear quem não tem linha no CRM: não há o que desbloquear. Bloquear quem não está entre os usuários ativos do Bitrix24:
  // essa pessoa não chega ao CRM. (Bloquear quem está no Bitrix24 sem perfil grava: teste abaixo.)
  assert.equal((await a.post('/api/perfis/desbloquear', { id: '999' })).status, 404, 'desbloquear: quem não tem perfil');
  const fora = await a.post('/api/perfis/bloquear', { id: '12345' });
  assert.deepEqual([fora.status, fora.corpo.erro], [404, 'Esta pessoa não está entre os usuários ativos do Bitrix24.'], 'bloquear: quem não está no Bitrix24');
  assert.equal(foto(a), antes);
});

test('entrada hostil em todas as rotas (objeto, lista, __proto__, número negativo, texto gigante, data impossível, valor fora da lista) é 400, sem gravar nem sair para a rede', async (t) => {
  const a = await cena(t), saidas = redeFalsa(t, () => resposta(200, {}));
  const empresa = a.f.empresa({ nome: 'Agro Direito', termosEm: '2026-03-10T10:00:00-03:00', termosVenc: '2027-03-10' });
  const antes = foto(a), gigante = '9'.repeat(100000);
  const corpos = {
    colaborador: [
      { id: { toString: '999' }, perfil: 'advogado' }, { id: -999, perfil: 'advogado' }, { id: true, perfil: 'advogado' }, { id: 1e21, perfil: 'advogado' }, { id: '9'.repeat(16), perfil: 'advogado' },
      { id: gigante, perfil: 'advogado' }, { id: '999', perfil: '__proto__' }, { id: '999', perfil: 'constructor' }, { id: '999', perfil: 'toString' }, { id: '999', perfil: { perfil: 'advogado' } },
      { id: '999', perfil: 'diretor'.repeat(20000) }, { id: '999', perfil: null },
    ],
    bloquear: [{ id: -905 }, { id: [905] }, { id: { id: '905' } }, { id: null }, { id: false }, { id: gigante }, { id: "905' OR '1'='1" }, { id: '０９０５' }],
    desbloquear: [{ id: -905 }, { id: [905] }, { id: { id: '905' } }, { id: null }, { id: gigante }, { id: '905.0' }],
    'termos-vencimento': [
      { id: -empresa, vencimento: '2027-06-30' }, { id: [empresa], vencimento: '2027-06-30' }, { id: { id: empresa }, vencimento: '2027-06-30' }, { id: empresa, vencimento: '2027-02-29' },
      { id: empresa, vencimento: ['2027-06-30'] }, { id: empresa, vencimento: { data: '2027-06-30' } }, { id: empresa, vencimento: '2027-06-30'.repeat(5000) }, { id: empresa, vencimento: true },
      { id: empresa, vencimento: '2027-06-31' }, { id: empresa, vencimento: '+02027-06-30' },
    ],
    parametro: [
      { chave: 'constructor', valor: 1 }, { chave: 'toString', valor: 1 }, { chave: 'hasOwnProperty', valor: 1 }, { chave: { chave: 'multa_pct' }, valor: 1 }, { chave: 'parado_dias', valor: -5 },
      { chave: 'parado_dias', valor: '1e3' }, { chave: 'parado_dias', valor: gigante }, { chave: 'parado_dias', valor: 100001 }, { chave: 'auto_distribuir', valor: 2 }, { chave: 'auto_distribuir', valor: 'sim' },
      { chave: 'multa_pct', valor: true }, { chave: 'multa_pct', valor: '2,5%' },
    ],
  };
  for (const [rota, lista] of Object.entries(corpos)) {
    for (const corpo of lista) {
      const r = await a.post(`/api/perfis/${rota}`, corpo);
      assert.equal(r.status, 400, `${rota} ${JSON.stringify(corpo).slice(0, 80)}`);
      assert.equal(typeof r.corpo.erro, 'string');
    }
  }
  // "__proto__" no JSON cru não chega ao módulo (o núcleo tira a chave): o corpo fica sem os campos e é recusado
  for (const [rota, dentro] of [['colaborador', '{"id": "999", "perfil": "diretor"}'], ['bloquear', '{"id": "905"}'], ['desbloquear', '{"id": "905"}'],
    ['termos-vencimento', `{"id": ${empresa}, "vencimento": "2027-06-30"}`], ['parametro', '{"chave": "multa_pct", "valor": 2}']]) {
    assert.equal((await a.post(`/api/perfis/${rota}`, `{"__proto__": ${dentro}}`)).status, 400, `${rota} com __proto__`);
  }
  assert.equal(Object.prototype.perfil, undefined);
  assert.equal(Object.prototype.chave, undefined);
  const gets = [
    '/api/perfis/painel?aba=__proto__', '/api/perfis/painel?aba=constructor', '/api/perfis/painel?aba=toString', `/api/perfis/painel?aba=${'x'.repeat(5000)}`, '/api/perfis/painel?aba=Permissoes',
    '/api/perfis/painel?aba=auditoria&quem=-1', `/api/perfis/painel?aba=auditoria&quem=${'9'.repeat(16)}`, '/api/perfis/painel?aba=auditoria&de=2027-02-29', '/api/perfis/painel?aba=auditoria&ate=%2B02026-12-01',
    `/api/perfis/painel?aba=auditoria&acao=${'a'.repeat(5000)}`, '/api/perfis/auditoria-exportar?de=2026-02-29', '/api/perfis/auditoria-exportar?quem=__proto__',
    '/api/perfis/cnpj?n=__proto__', `/api/perfis/cnpj?n=${'1'.repeat(5000)}`, '/api/perfis/cnpj?n=11222333000181-1', '/api/perfis/cnpj?n=%2B11222333000181', '/api/perfis/cnpj?n=11222333000181%00', '/api/perfis/cnpj?n=11222333000181/../../x',
    '/api/perfis/cep?n=-9001000', '/api/perfis/cep?n=9001000%00', `/api/perfis/cep?n=${'9'.repeat(5000)}`, '/api/perfis/cep?n=90010000%3Fx%3D1', '/api/perfis/cep?n=%EF%BC%99%EF%BC%90%EF%BC%90%EF%BC%91%EF%BC%90%EF%BC%90%EF%BC%90%EF%BC%90',
  ];
  for (const caminho of gets) {
    const r = await a.get(caminho);
    assert.equal(r.status, 400, caminho.slice(0, 120));
    assert.equal(typeof r.corpo.erro, 'string');
  }
  assert.equal(foto(a), antes);
  assert.equal(saidas.length, 0);
});

test('bloquear e desbloquear: gravam, auditam, e quem está bloqueado deixa de entrar; repetir não grava de novo', async (t) => {
  const a = await cena(t);
  assert.equal((await a.get('/api/eu', { usuario: BEATRIZ })).status, 200);
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '905' })).corpo, { ok: true, mudou: true });
  assert.deepEqual([colaborador(a, 905).ativo, colaborador(a, 905).alterado_em, colaborador(a, 905).perfil], [0, AGORA, 'advogado']);
  assert.equal((await a.get('/api/eu', { usuario: BEATRIZ })).status, 403);
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '905' })).corpo, { ok: true, mudou: false });
  assert.deepEqual(auditoriaDe(a, 'perfis.bloquear'), [{ quem_id: '901', quem_nome: 'Diretoria', alvo: 'colaborador:905', detalhe: { nome: 'Dra. Beatriz Lopes', perfil: 'advogado' } }]);
  assert.equal((await painel(a, 'colaboradores')).pessoas.find((p) => p.id === '905').situacao, 'bloqueado');

  assert.deepEqual((await a.post('/api/perfis/desbloquear', { id: 905 })).corpo, { ok: true, mudou: true });
  assert.equal(colaborador(a, 905).ativo, 1);
  assert.equal((await a.get('/api/eu', { usuario: BEATRIZ })).status, 200);
  assert.deepEqual((await a.post('/api/perfis/desbloquear', { id: 905 })).corpo, { ok: true, mudou: false });
  assert.equal(auditoriaDe(a, 'perfis.desbloquear').length, 1);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 2);
});

test('ninguém bloqueia a si mesmo nem tira o próprio perfil de diretoria, nem "vendo como" outro perfil', async (t) => {
  const a = await cena(t);
  a.db.ins('colaboradores', { bitrix_id: '960', nome: 'Outra diretora', perfil: 'diretor', ativo: 1, criado_em: AGORA, criado_por: 'teste' });   // há outro diretor: a recusa é por ser a própria pessoa
  const antes = foto(a);
  for (const o of [{}, { como: 'advogado' }]) {
    const b = await a.post('/api/perfis/bloquear', { id: '901' }, o);
    assert.deepEqual([b.status, b.corpo.erro], [400, 'Você não pode bloquear o seu próprio acesso.']);
    const p = await a.post('/api/perfis/colaborador', { id: '901', perfil: 'advogado' }, o);
    assert.equal(p.status, 400);
    assert.match(p.corpo.erro, /seu próprio perfil de diretoria/);
  }
  assert.equal(foto(a), antes);
  // o mesmo perfil para si mesmo não é mudança, e não é erro
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '901', perfil: 'diretor' })).corpo, { ok: true, mudou: false });
});

test('sempre resta um diretor ativo: o único não é bloqueado nem rebaixado por outra pessoa da gestão; havendo outro, pode', async (t) => {
  // A outra pessoa da gestão que pode mexer na diretoria: o administrador do Bitrix24 sem perfil no CRM, que entra como diretoria.
  // (O administrador com outro perfil não mexe na diretoria: teste abaixo.)
  const a = await cena(t), adm = { usuario: SEM_PERFIL, papel: 'ADMIN' }, antes = foto(a);
  assert.equal((await a.get('/api/eu', adm)).corpo.perfilReal, 'diretor');
  for (const [rota, corpo] of [['bloquear', { id: '901' }], ['colaborador', { id: '901', perfil: 'coord_adm' }]]) {
    const r = await a.post(`/api/perfis/${rota}`, corpo, adm);
    assert.equal(r.status, 400, rota);
    assert.match(r.corpo.erro, /ao menos uma pessoa ativa na diretoria/, rota);
  }
  assert.equal(foto(a), antes);
  // diretor bloqueado não conta como "outro diretor"
  await a.post('/api/perfis/colaborador', { id: '902', perfil: 'diretor' }, adm);
  await a.post('/api/perfis/bloquear', { id: '902' }, adm);
  assert.equal((await a.post('/api/perfis/bloquear', { id: '901' }, adm)).status, 400);
  // com outro diretor ativo, o primeiro pode ser rebaixado e depois bloqueado
  await a.post('/api/perfis/desbloquear', { id: '902' }, adm);
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '901', perfil: 'coord_adm' }, adm)).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '901' }, adm)).corpo, { ok: true, mudou: true });
  assert.deepEqual([colaborador(a, 901).perfil, colaborador(a, 901).ativo, colaborador(a, 902).perfil, colaborador(a, 902).ativo], ['coord_adm', 0, 'diretor', 1]);
  // o diretor que sobrou continua protegido
  assert.equal((await a.post('/api/perfis/bloquear', { id: '902' }, adm)).status, 400);
});

// O administrador do Bitrix24 com outro perfil tem a gestão (contrato), mas não a diretoria: se pudesse se dar o perfil de
// diretoria, passaria a definir os parâmetros (só da diretoria, regra do domínio) e poderia bloquear a diretoria de verdade.
test('administrador do Bitrix24 com outro perfil: cuida dos outros perfis, mas não se dá a diretoria, não troca o próprio perfil e não mexe em quem é da diretoria', async (t) => {
  const a = await cena(t), adv = { usuario: BEATRIZ, papel: 'ADMIN' };
  a.db.ins('colaboradores', { bitrix_id: '960', nome: 'Diretora bloqueada', perfil: 'diretor', ativo: 0, criado_em: AGORA, criado_por: 'teste' });
  // linha da v0.1.0 com perfil que o CRM não conhece: se for administrador do Bitrix24, entra como diretoria
  a.db.ins('colaboradores', { bitrix_id: '961', nome: 'Sócio antigo', perfil: 'socio', ativo: 1, criado_em: AGORA, criado_por: 'teste' });
  const eu = await a.get('/api/eu', adv);
  assert.deepEqual([eu.status, eu.corpo.perfil, eu.corpo.perfilReal, eu.corpo.gestao], [200, 'advogado', 'advogado', true]);
  assert.equal((await a.post('/api/perfis/parametro', { chave: 'rem_advogada_pct', valor: 50 }, adv)).status, 403, 'parâmetro: só a diretoria (antes)');
  const antes = foto(a);
  const recusas = [
    ['colaborador', { id: '905', perfil: 'diretor' }, 403, /^Só a diretoria dá ou tira o perfil de diretoria\.$/],
    ['colaborador', { id: '905', perfil: 'coord_tecnico' }, 400, /^Você não pode trocar o seu próprio perfil/],
    ['colaborador', { id: '902', perfil: 'diretor' }, 403, /^Só a diretoria dá ou tira/],
    ['colaborador', { id: '999', perfil: 'diretor' }, 403, /^Só a diretoria dá ou tira/],
    ['colaborador', { id: '901', perfil: 'coord_adm' }, 403, /^Só a diretoria dá ou tira/],
    ['bloquear', { id: '901' }, 403, /^Só a diretoria bloqueia ou desbloqueia/],
    ['desbloquear', { id: '960' }, 403, /^Só a diretoria bloqueia ou desbloqueia/],
    // sem perfil do escritório (sem linha ou perfil desconhecido): pode ser administrador do Bitrix24, que entra como diretoria
    ['bloquear', { id: '999' }, 403, /^Só a diretoria bloqueia ou desbloqueia/],
    ['bloquear', { id: '961' }, 403, /^Só a diretoria bloqueia ou desbloqueia/],
  ];
  for (const [rota, corpo, status, msg] of recusas) {
    const r = await a.post(`/api/perfis/${rota}`, corpo, adv);
    assert.equal(r.status, status, `${rota} ${JSON.stringify(corpo)}: ${JSON.stringify(r.corpo)}`);
    assert.match(r.corpo.erro, msg, `${rota} ${JSON.stringify(corpo)}`);
  }
  assert.equal(foto(a), antes, 'as recusas não gravam nada');
  // continua advogado: o parâmetro segue recusado e a diretoria continua entrando
  assert.equal((await a.post('/api/perfis/parametro', { chave: 'rem_advogada_pct', valor: 50 }, adv)).status, 403, 'parâmetro: só a diretoria (depois)');
  assert.equal(colaborador(a, BEATRIZ).perfil, 'advogado');
  assert.equal((await a.get('/api/eu', { usuario: DIRETOR })).status, 200);
  // a gestão dos outros perfis continua com ele
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '906', perfil: 'financeiro' }, adv)).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '906' }, adv)).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/desbloquear', { id: '906' }, adv)).corpo, { ok: true, mudou: true });
  assert.deepEqual(a.db.all("SELECT acao, quem_id FROM auditoria WHERE acao LIKE 'perfis.%' ORDER BY id").map((l) => `${l.quem_id} ${l.acao}`),
    ['905 perfis.trocar', '905 perfis.bloquear', '905 perfis.desbloquear']);
  // a tela sabe o que ele pode (para não oferecer o que o servidor recusa)
  assert.equal((await painel(a, 'colaboradores', adv)).diretoria, false);
  assert.equal((await painel(a, 'colaboradores')).diretoria, true);
});

test('a diretoria dá e tira a diretoria (também "vendo como"); o administrador do Bitrix24 sem linha se cadastra e, com perfil, não troca mais o próprio', async (t) => {
  const a = await cena(t), adm = { usuario: SEM_PERFIL, papel: 'ADMIN' };
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '902', perfil: 'diretor' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '902', perfil: 'coord_tecnico' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '907', perfil: 'diretor' }, { como: 'advogado' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '907' }, { como: 'advogado' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/desbloquear', { id: '907' })).corpo, { ok: true, mudou: true });
  // o administrador sem linha (entra como diretoria) se cadastra, inclusive na diretoria
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '999', perfil: 'diretor' }, adm)).corpo, { ok: true, mudou: true });
  assert.deepEqual(auditoriaDe(a, 'perfis.conceder').map((l) => [l.quem_id, l.alvo, l.detalhe.de, l.detalhe.para]), [['999', 'colaborador:999', null, 'diretor']]);
  // com a linha, não troca mais o próprio perfil
  const antes = foto(a);
  const r = await a.post('/api/perfis/colaborador', { id: '999', perfil: 'advogado' }, adm);
  assert.equal(r.status, 400);
  assert.match(r.corpo.erro, /seu próprio perfil de diretoria/);
  assert.equal(foto(a), antes);
  assert.deepEqual([colaborador(a, 902).perfil, colaborador(a, 907).perfil, colaborador(a, 907).ativo, colaborador(a, 999).perfil], ['coord_tecnico', 'diretor', 1, 'diretor']);
});

// Dar um perfil comum e depois desbloquear desfaria o bloqueio que só a diretoria pode desfazer.
test('quem a diretoria bloqueou sem perfil só a diretoria libera: o administrador do Bitrix24 com outro perfil não lhe dá perfil nem o desbloqueia', async (t) => {
  const a = await cena(t), adv = { usuario: BEATRIZ, papel: 'ADMIN' };
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '999' })).corpo, { ok: true, mudou: true });
  const antes = foto(a);
  for (const [rota, corpo] of [['colaborador', { id: '999', perfil: 'advogado' }], ['colaborador', { id: '999', perfil: 'comercial' }], ['desbloquear', { id: '999' }]]) {
    const r = await a.post(`/api/perfis/${rota}`, corpo, adv);
    assert.equal(r.status, 403, `${rota} ${JSON.stringify(corpo)}: ${JSON.stringify(r.corpo)}`);
    assert.match(r.corpo.erro, /^Só a diretoria /, rota);
  }
  assert.equal(foto(a), antes, 'as recusas não gravam nada');
  assert.equal((await a.get('/api/eu', { usuario: SEM_PERFIL, papel: 'ADMIN' })).status, 403, 'continua bloqueado');
  // a diretoria dá o perfil (a pessoa continua bloqueada até alguém desbloquear); daí em diante é um advogado como os outros
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '999', perfil: 'advogado' })).corpo, { ok: true, mudou: true });
  assert.deepEqual([colaborador(a, 999).perfil, colaborador(a, 999).ativo], ['advogado', 0]);
  assert.deepEqual((await a.post('/api/perfis/desbloquear', { id: '999' }, adv)).corpo, { ok: true, mudou: true });
  assert.equal((await a.get('/api/eu', { usuario: SEM_PERFIL })).corpo.perfil, 'advogado');
});

// O administrador do Bitrix24 sem linha entra como diretoria (seção 2 do contrato): a diretoria precisa conseguir tirá-lo.
test('bloquear quem está no Bitrix24 sem perfil: a linha nasce bloqueada, sem perfil e com o nome do Bitrix24; desbloquear devolve a pessoa a "sem perfil"', async (t) => {
  const a = await cena(t), adm = { usuario: SEM_PERFIL, papel: 'ADMIN' };
  const eu = await a.get('/api/eu', adm);
  assert.deepEqual([eu.status, eu.corpo.perfil, eu.corpo.gestao], [200, 'diretor', true], 'o administrador sem linha entra como diretoria');
  assert.equal((await painel(a, 'colaboradores')).pessoas.find((p) => p.id === '999').situacao, 'sem_perfil');
  const r = await a.post('/api/perfis/bloquear', { id: '999', nome: '<b>Outro nome</b>', perfil: 'diretor', ativo: 1 });
  assert.deepEqual([r.status, r.corpo], [200, { ok: true, mudou: true }]);
  assert.deepEqual(colaborador(a, 999), { nome: 'Usuário sem perfil', perfil: '', ativo: 0, criado_por: 'Diretoria', criado_em: AGORA, alterado_em: null });
  assert.deepEqual(auditoriaDe(a, 'perfis.bloquear'), [{ quem_id: '901', quem_nome: 'Diretoria', alvo: 'colaborador:999', detalhe: { nome: 'Usuário sem perfil', perfil: null } }]);
  for (const papel of ['ADMIN', 'MEMBER']) {
    const b = await a.get('/api/eu', { usuario: SEM_PERFIL, papel });
    assert.equal(b.status, 403, papel);
    assert.match(b.corpo.erro, /bloqueado/, papel);
  }
  let d = await painel(a, 'colaboradores');
  const p = d.pessoas.find((x) => x.id === '999');
  assert.deepEqual([p.situacao, p.perfil, p.perfilNome, p.noBitrix, p.desde], ['bloqueado', '', '', true, AGORA]);
  assert.deepEqual(d.resumo, { comAcesso: 10, bloqueados: 1, semPerfil: 0, diretores: 1 });
  const depois = foto(a);
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '999' })).corpo, { ok: true, mudou: false });
  assert.equal(foto(a), depois, 'repetir não grava de novo');

  // desbloquear: volta a "sem perfil" — o administrador volta a entrar como diretoria; os outros continuam sem entrar
  assert.deepEqual((await a.post('/api/perfis/desbloquear', { id: '999' })).corpo, { ok: true, mudou: true });
  assert.deepEqual(auditoriaDe(a, 'perfis.desbloquear').map((l) => l.detalhe), [{ nome: 'Usuário sem perfil', perfil: null }]);
  d = await painel(a, 'colaboradores');
  assert.equal(d.pessoas.find((x) => x.id === '999').situacao, 'sem_perfil');
  assert.deepEqual(d.resumo, { comAcesso: 10, bloqueados: 0, semPerfil: 1, diretores: 1 });
  assert.equal((await a.get('/api/eu', adm)).corpo.perfil, 'diretor');
  assert.equal((await a.get('/api/eu', { usuario: SEM_PERFIL })).status, 403);
  // dar perfil a quem tem a linha sem perfil é "conceder", como para quem não tem linha
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '999', perfil: 'advogado' })).corpo, { ok: true, mudou: true });
  assert.deepEqual(auditoriaDe(a, 'perfis.conceder').map((l) => l.detalhe), [{ nome: 'Usuário sem perfil', de: null, para: 'advogado' }]);
  assert.equal((await a.get('/api/eu', adm)).corpo.perfil, 'advogado');
});

test('colaboradores sem o Bitrix24: a lista mostra o que está no banco, com o aviso; dar perfil falha sem gravar', async (t) => {
  const a = await cena(t), antes = foto(a);
  a.f.bx.limparCache();
  a.f.falhar('user.get', 99);
  const d = await calado(() => painel(a, 'colaboradores'));
  assert.equal(d.bitrix.ok, false);
  assert.match(d.bitrix.erro, /Bitrix24/);
  assert.equal(d.pessoas.length, 10);
  assert.ok(d.pessoas.every((p) => !p.noBitrix && p.situacao === 'ativo'));
  const r = await calado(() => a.post('/api/perfis/colaborador', { id: '999', perfil: 'advogado' }));
  assert.equal(r.status, 502);
  // bloquear quem não tem linha no CRM precisa do nome que está no Bitrix24: falha sem gravar
  assert.equal((await calado(() => a.post('/api/perfis/bloquear', { id: '999' }))).status, 502);
  assert.equal(foto(a), antes);
  // bloquear quem tem perfil não depende do Bitrix24
  assert.equal((await a.post('/api/perfis/bloquear', { id: '905' })).status, 200);
});

// ---------- termos de conformidade ----------
const parceira = (a, nome, termosEm, termosVenc, extra = {}) => a.f.empresa({ nome, termosEm: termosEm ? `${termosEm}T10:00:00-03:00` : undefined, termosVenc: termosVenc || undefined, ...extra });

test('termos: em dia, vencendo em 30 dias, vencido e nunca aceito, com os limites de cada um; só empresas parceiras', async (t) => {
  const a = await cena(t);
  const ids = {
    venceHoje: parceira(a, 'A vence hoje', '2025-12-14', HOJE), ontem: parceira(a, 'B venceu ontem', '2025-12-13', '2026-12-13'),
    em30: parceira(a, 'C vence em 30 dias', '2026-01-13', '2027-01-13'), em31: parceira(a, 'D vence em 31 dias', '2026-01-14', '2027-01-14'),
    semVenc: parceira(a, 'E aceitou sem vencimento', '2026-06-01', ''), soVenc: parceira(a, 'F vencimento sem aceite', '', '2027-03-01'),
  };
  a.f.empresa({ nome: 'Banco que não é parceira', tipo: 'CUSTOMER', termosEm: '2026-06-01T10:00:00-03:00', termosVenc: '2026-06-30' });
  const d = await painel(a, 'termos');
  assert.deepEqual(d.bitrix, { ok: true });
  assert.equal(d.avisoDias, 30);
  const de = (id) => d.parceiras.find((p) => p.id === id);
  assert.deepEqual([de(ids.venceHoje).situacao, de(ids.venceHoje).dias], ['vencendo', 0]);
  assert.deepEqual([de(ids.ontem).situacao, de(ids.ontem).dias], ['vencido', -1]);
  assert.deepEqual([de(ids.em30).situacao, de(ids.em30).dias], ['vencendo', 30]);
  assert.deepEqual([de(ids.em31).situacao, de(ids.em31).dias], ['em_dia', 31]);
  assert.deepEqual([de(ids.semVenc).situacao, de(ids.semVenc).vencimento, de(ids.semVenc).dias], ['em_dia', '', null]);
  assert.deepEqual([de(ids.soVenc).situacao, de(ids.soVenc).aceitoEm, de(ids.soVenc).vencimento], ['nunca', '', '2027-03-01']);
  assert.equal(de(ids.em30).aceitoEm, '2026-01-13T13:00:00.000Z');
  assert.deepEqual(d.resumo, { total: 8, emDia: 2, vencendo: 2, vencido: 1, nunca: 3 });
  assert.deepEqual(d.parceiras.map((p) => p.situacao), ['vencido', 'vencendo', 'vencendo', 'nunca', 'nunca', 'nunca', 'em_dia', 'em_dia'], 'o que pede providência vem primeiro');
  assert.ok(d.parceiras.every((p) => !/Banco/.test(p.nome)));
  assert.deepEqual(Object.keys(de(ids.ontem)).sort(), ['aceitoEm', 'cnpj', 'codigo', 'dias', 'id', 'nome', 'sitPortal', 'situacao', 'vencimento']);
});

test('definir vencimento: grava só o campo "Termos vencem em" da empresa e audita de/para; a mesma data de novo não grava', async (t) => {
  const a = await cena(t), id = parceira(a, 'Ponte Revisional', '2025-12-01', '2026-12-01');
  await painel(a, 'termos');
  const campos = () => JSON.stringify(a.f.empresas.get(id));
  const antes = JSON.parse(campos());
  const r = await a.post('/api/perfis/termos-vencimento', { id, vencimento: '2027-12-01' });
  assert.deepEqual([r.status, r.corpo], [200, { ok: true, mudou: true, situacao: 'em_dia' }]);
  const depois = JSON.parse(campos());
  assert.equal(D.dia(depois[dx('TERMOSVENC')]), '2027-12-01');
  const mudaram = Object.keys(depois).filter((k) => JSON.stringify(depois[k]) !== JSON.stringify(antes[k]));
  assert.deepEqual(mudaram.filter((k) => !/^DATE_MODIFY$|^MODIFY_BY/.test(k)), [dx('TERMOSVENC')]);
  const gravacoes = a.f.chamadas.filter((c) => c.metodo === 'crm.company.update');
  assert.equal(gravacoes.length, 1);
  assert.deepEqual(Object.keys(gravacoes[0].params.fields), [dx('TERMOSVENC')]);
  assert.deepEqual(auditoriaDe(a, 'termos.vencimento'), [{ quem_id: '901', quem_nome: 'Diretoria', alvo: `empresa:${id}`, detalhe: { nome: 'Ponte Revisional', de: '2026-12-01', para: '2027-12-01' } }]);
  assert.equal((await painel(a, 'termos')).parceiras.find((p) => p.id === id).situacao, 'em_dia');

  const foto2 = foto(a);
  assert.deepEqual((await a.post('/api/perfis/termos-vencimento', { id: String(id), vencimento: '2027-12-01' })).corpo, { ok: true, mudou: false, situacao: 'em_dia' });
  assert.equal(foto(a), foto2);
  // data que já passou é aceita (o termo passa a constar vencido), desde que não seja antes do aceite
  assert.equal((await a.post('/api/perfis/termos-vencimento', { id, vencimento: '2026-12-10' })).corpo.situacao, 'vencido');
});

test('vencimento: id e data inválidos, data antes do aceite e empresa que não é parceira (ou não existe) são recusados sem gravar', async (t) => {
  // aceite às 22h de Brasília: no fuso em que o Bitrix24 devolve a data já é dia 11, mas o dia do aceite é 10
  const a = await cena(t), id = a.f.empresa({ nome: 'Agro Direito', termosEm: '2026-03-10T22:00:00-03:00', termosVenc: '2027-03-10' });
  const banco = a.f.empresa({ nome: 'Banco', tipo: 'CUSTOMER' });
  await painel(a, 'termos');
  const antes = foto(a);
  const ruins = [
    [{ vencimento: '2027-06-30' }, 400], [{ id: 'x', vencimento: '2027-06-30' }, 400], [{ id: 0, vencimento: '2027-06-30' }, 400], [{ id }, 400], [{ id, vencimento: '' }, 400],
    [{ id, vencimento: '30/06/2027' }, 400], [{ id, vencimento: '2027-02-30' }, 400], [{ id, vencimento: '2027-13-01' }, 400], [{ id, vencimento: '1999-12-31' }, 400],
    [{ id, vencimento: '2100-01-01' }, 400], [{ id, vencimento: 20270630 }, 400], [{ id, vencimento: '2027-06-30T00:00:00' }, 400], [{ id, vencimento: '2026-03-09' }, 400],
    [{ id: banco, vencimento: '2027-06-30' }, 404], [{ id: 987654, vencimento: '2027-06-30' }, 404],
  ];
  for (const [corpo, status] of ruins) {
    const r = await a.post('/api/perfis/termos-vencimento', corpo);
    assert.equal(r.status, status, JSON.stringify(corpo));
    assert.equal(typeof r.corpo.erro, 'string');
  }
  assert.match((await a.post('/api/perfis/termos-vencimento', { id, vencimento: '2026-03-09' })).corpo.erro, /antes do aceite \(10\/03\/2026\)/);
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/perfis/termos-vencimento', { id, vencimento: '2026-03-10' })).status, 200, 'no próprio dia do aceite pode');
});

test('termos sem o Bitrix24: a aba responde com o aviso, e a gravação que falha não deixa nada na auditoria', async (t) => {
  const a = await cena(t), id = parceira(a, 'Nova Revisão', '2026-05-01', '2027-05-01');
  await painel(a, 'termos');
  a.f.falhar('crm.company.update', 9);
  const r = await calado(() => a.post('/api/perfis/termos-vencimento', { id, vencimento: '2027-08-01' }));
  assert.equal(r.status, 502);
  assert.match(r.corpo.erro, /Bitrix24/);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 0);
  assert.equal(D.dia(a.f.empresas.get(id)[dx('TERMOSVENC')]), '2027-05-01');
  a.f.falhar('crm.company.list', 9);
  const d = await calado(() => painel(a, 'termos'));
  assert.equal(d.bitrix.ok, false);
  assert.match(d.bitrix.erro, /Bitrix24/);
  assert.equal(d.parceiras, undefined);
});

// ---------- parâmetros ----------
test('parametros: todos os de D.PARAMS, com rótulo, explicação e valor (ou null = não definido); as automações nascem desligadas e dizem o que gravam', async (t) => {
  const a = await cena(t), d = await painel(a, 'parametros');
  const itens = d.grupos.flatMap((g) => g.itens);
  assert.deepEqual([...itens.map((i) => i.chave), ...d.automacoes.map((x) => x.chave)].sort(), Object.keys(D.PARAMS).sort());
  assert.deepEqual(d.grupos.map((g) => g.titulo), ['Prazos e andamento', 'Faturas e cobrança', 'Honorários, impostos e repasses']);
  for (const i of itens) {
    assert.equal(i.rotulo, D.PARAMS[i.chave].rotulo);
    assert.ok(i.explicacao.length > 20, i.chave);
    assert.equal(i.valor, D.PARAMS[i.chave].padrao, i.chave);
    assert.equal(i.doEscritorio, false);
    assert.ok(['inteiro', 'percentual'].includes(i.tipo));
  }
  assert.deepEqual(itens.filter((i) => i.valor === null).map((i) => i.chave).sort(), ['aliquota_pct', 'dias_andamento', 'dias_protocolo_trab', 'juros_dia_pct', 'multa_pct']);
  assert.deepEqual(d.automacoes.map((x) => [x.chave, x.ligada, x.ultimaGravacao]), [['auto_distribuir', false, ''], ['auto_andamento', false, ''], ['auto_faturas_etapa', false, ''], ['auto_followups', false, '']]);
  for (const x of d.automacoes) { assert.equal(x.descrita, true, x.chave); assert.ok(x.crm.length > 20, x.chave); }
  // O que cada uma grava no Bitrix24 é dito com todas as letras; a que só grava no CRM diz que lá não grava nada.
  assert.match(d.automacoes[0].bitrix, /"Com o advogado · conferência".*"Advogado responsável" e "Distribuído em"/);
  assert.match(d.automacoes[1].bitrix, /tarefa do prazo "Dar andamento".*"Prazo criado"/);
  assert.match(d.automacoes[1].crm, /"Dar andamento" \(prioridade P2/);
  // a tela fala pelo nome que o parâmetro tem na tela, nunca pela chave interna; o aviso diz o que falta (aqui, os dias do prazo)
  assert.ok(d.automacoes[1].bitrix.includes(`“${D.PARAMS.parado_dias.rotulo}”`) && d.automacoes[1].crm.includes(`“${D.PARAMS.dias_andamento.rotulo}”`));
  assert.equal(d.automacoes[1].aviso, `Falta definir acima “${D.PARAMS.dias_andamento.rotulo}”, com um número maior que zero. Sem isso, mesmo ligada, ela não cria nenhum prazo.`);
  const chaves = new RegExp(Object.keys(D.PARAMS).join('|'));
  for (const x of d.automacoes) for (const texto of [x.titulo, x.bitrix, x.crm, x.aviso]) assert.doesNotMatch(texto, chaves, x.chave);
  for (const i of itens) assert.doesNotMatch(i.explicacao, chaves, i.chave);
  assert.match(d.automacoes[2].bitrix, /muda só a etapa.*Nenhum outro campo é alterado/);
  // auto_followups (separada de auto_andamento): a agenda de follow-up do funil, que só grava no CRM.
  assert.equal(d.automacoes[3].bitrix, '');
  assert.match(d.automacoes[3].crm, /Agenda de follow-up/);
  assert.equal(d.automacoes[3].aviso, '');
});

test('automação "Dar andamento": o aviso diz o que falta para ela gravar, pelos mesmos números que a rotina confere', async (t) => {
  const a = await cena(t);
  const aviso = async () => (await painel(a, 'parametros')).automacoes.find((x) => x.chave === 'auto_andamento').aviso;
  const definir = async (chave, valor) => assert.equal((await a.post('/api/perfis/parametro', { chave, valor })).status, 200, `${chave} = ${valor}`);
  const dias = `“${D.PARAMS.dias_andamento.rotulo}”`, parado = `“${D.PARAMS.parado_dias.rotulo}”`;
  const falta = (o) => `Falta definir acima ${o}, com um número maior que zero. Sem isso, mesmo ligada, ela não cria nenhum prazo.`;
  const longe = `O valor de ${dias} leva a data interna para mais de um ano. Com ele, mesmo ligada, ela não cria nenhum prazo.`;
  assert.equal(await aviso(), falta(dias));
  await definir('dias_andamento', 5);
  assert.equal(await aviso(), '', 'com os dois números, nada impede');
  await definir('parado_dias', 0);
  assert.equal(await aviso(), falta(parado));
  await definir('dias_andamento', 0);
  assert.equal(await aviso(), falta(`${dias} e ${parado}`));
  await definir('parado_dias', '');                 // volta ao padrão do CRM
  // o limite da rotina (data interna até um ano depois de hoje): o último número que cabe e o primeiro que passa
  let cabe = 1;
  while (R.somaUteis(HOJE, cabe + 1) <= R.somaDias(HOJE, 365)) cabe++;
  await definir('dias_andamento', cabe);
  assert.equal(await aviso(), '');
  await definir('dias_andamento', cabe + 1);
  assert.equal(await aviso(), longe);
  await definir('dias_andamento', 100000);
  assert.equal(await aviso(), longe);
  // o aviso vale com a automação ligada ou desligada
  await definir('auto_andamento', true);
  assert.equal(await aviso(), longe);
  for (const x of (await painel(a, 'parametros')).automacoes.filter((y) => y.chave !== 'auto_andamento')) assert.equal(x.aviso, '', x.chave);
});

test('automação dos follow-ups: o aviso diz quando não há quem receba a recuperação do orçamento recusado', async (t) => {
  const a = await cena(t);
  const aviso = async (o) => (await painel(a, 'parametros', o)).automacoes.find((x) => x.chave === 'auto_followups').aviso;
  assert.equal(await aviso(), '');
  const adm = { usuario: 999, papel: 'ADMIN' };        // o administrador do Bitrix24, sem linha no CRM
  a.db.run("DELETE FROM colaboradores WHERE perfil = 'diretor'");
  assert.match(await aviso(adm), /^Nenhum diretor cadastrado/);
  a.db.run('DELETE FROM colaboradores');
  assert.match(await aviso(adm), /^Nenhum comercial ou diretor cadastrado/);
});

test('definir parâmetro: grava pela regra do domínio e audita; vazio volta ao padrão; valor inválido e chave desconhecida não gravam', async (t) => {
  const a = await cena(t);
  assert.deepEqual((await a.post('/api/perfis/parametro', { chave: 'multa_pct', valor: ' 2,5 ' })).corpo, { ok: true, valor: 2.5 });
  assert.deepEqual((await a.post('/api/perfis/parametro', { chave: 'parado_dias', valor: 45 })).corpo, { ok: true, valor: 45 });
  assert.equal(D.param({ db: a.db }, 'multa_pct'), 2.5);
  assert.deepEqual(auditoriaDe(a, 'parametros.definir').map((l) => [l.alvo, l.detalhe]), [['parametro:multa_pct', { de: null, para: 2.5 }], ['parametro:parado_dias', { de: 60, para: 45 }]]);
  const d = await painel(a, 'parametros');
  const de = (chave) => d.grupos.flatMap((g) => g.itens).find((i) => i.chave === chave);
  assert.deepEqual([de('multa_pct').valor, de('multa_pct').doEscritorio, de('parado_dias').valor, de('parado_dias').doEscritorio, de('juros_dia_pct').valor], [2.5, true, 45, true, null]);

  const antes = foto(a);
  const ruins = [
    { chave: 'multa_pct', valor: 101 }, { chave: 'multa_pct', valor: '-1' }, { chave: 'multa_pct', valor: 'dois' }, { chave: 'multa_pct', valor: [2] }, { chave: 'multa_pct', valor: { v: 2 } },
    { chave: 'parado_dias', valor: 1.5 }, { chave: 'parado_dias', valor: '9'.repeat(30) }, { chave: 'auto_distribuir', valor: 'talvez' }, { chave: 'nao_existe', valor: 1 }, { chave: '__proto__', valor: 1 },
    { chave: ['multa_pct'], valor: 1 }, { valor: 1 },
  ];
  for (const corpo of ruins) assert.equal((await a.post('/api/perfis/parametro', corpo)).status, 400, JSON.stringify(corpo));
  assert.equal(foto(a), antes);

  assert.deepEqual((await a.post('/api/perfis/parametro', { chave: 'parado_dias', valor: '' })).corpo, { ok: true, valor: 60 });
  assert.deepEqual((await a.post('/api/perfis/parametro', { chave: 'multa_pct', valor: null })).corpo, { ok: true, valor: null });
  assert.deepEqual(a.db.all('SELECT k FROM config'), []);
});

test('parametros: "definido pelo escritório" é D.paramDefinido; valor gravado fora do formato vale o padrão e não conta como do escritório', async (t) => {
  const a = await cena(t);
  const gravar = (k, v) => a.db.run('INSERT INTO config (k, v) VALUES (?, ?)', k, v);
  gravar('parado_dias', JSON.stringify(1.5));          // inteiro com fração
  gravar('honorarios_pct', 'não é JSON');
  gravar('multa_pct', JSON.stringify(150));            // percentual acima de 100, sem padrão
  gravar('auto_distribuir', JSON.stringify('sim'));     // sim/não gravado como texto
  gravar('repasse_dias', JSON.stringify(7));            // este vale
  const d = await painel(a, 'parametros');
  const de = (chave) => d.grupos.flatMap((g) => g.itens).find((i) => i.chave === chave);
  assert.deepEqual(['parado_dias', 'honorarios_pct', 'multa_pct', 'repasse_dias', 'fatura_aviso_dias'].map((k) => [k, de(k).valor, de(k).doEscritorio]),
    [['parado_dias', 60, false], ['honorarios_pct', 30, false], ['multa_pct', null, false], ['repasse_dias', 7, true], ['fatura_aviso_dias', 3, false]]);
  assert.equal(d.automacoes.find((x) => x.chave === 'auto_distribuir').ligada, false);
});

test('automação: liga e desliga pela mesma rota; a última gravação mostrada é a que a Automação deixou na auditoria', async (t) => {
  const a = await cena(t);
  assert.deepEqual((await a.post('/api/perfis/parametro', { chave: 'auto_faturas_etapa', valor: true })).corpo, { ok: true, valor: true });
  registro(a, { quando: '2026-12-13T10:00:00.000Z', quem_id: '0', quem_nome: 'Automação', acao: 'faturas.sincronizarEtapas', alvo: null, detalhe: '{"mudaram":3}' });
  registro(a, { quando: '2026-12-14T09:00:00.000Z', quem_id: '904', quem_nome: 'Setor financeiro', acao: 'faturas.sincronizarEtapas', alvo: null });   // pessoa, não a automação
  registro(a, { quando: '2026-12-14T10:00:00.000Z', quem_id: '902', quem_nome: 'Carlos Mendes', acao: 'prazos.criar' });
  registro(a, { quando: '2026-12-14T11:00:00.000Z', quem_id: '0', quem_nome: 'Automação', acao: 'followups.criar', alvo: 'followup:3' });
  let d = await painel(a, 'parametros');
  assert.deepEqual(d.automacoes.map((x) => [x.chave, x.ligada, x.ultimaGravacao]), [['auto_distribuir', false, ''], ['auto_andamento', false, ''], ['auto_faturas_etapa', true, '2026-12-13T10:00:00.000Z'], ['auto_followups', false, '2026-12-14T11:00:00.000Z']]);
  // O prazo que a Automação cria (rotina publicacoes.andamento) é a última gravação de auto_andamento; o da pessoa (acima) não conta.
  registro(a, { quando: '2026-12-14T12:00:00.000Z', quem_id: '0', quem_nome: 'Automação', acao: 'prazos.criar', alvo: 'prazo:9' });
  d = await painel(a, 'parametros');
  assert.equal(d.automacoes.find((x) => x.chave === 'auto_andamento').ultimaGravacao, '2026-12-14T12:00:00.000Z');
  assert.deepEqual((await a.post('/api/perfis/parametro', { chave: 'auto_faturas_etapa', valor: false })).corpo, { ok: true, valor: false });
  d = await painel(a, 'parametros');
  assert.equal(d.automacoes[2].ligada, false);
  assert.deepEqual(auditoriaDe(a, 'parametros.definir').map((l) => l.detalhe), [{ de: false, para: true }, { de: true, para: false }]);
  assert.equal(escritas(a), 0, 'ligar a chave não grava nada no Bitrix24: quem grava é a rotina, depois');
});

// ---------- auditoria ----------
test('auditoria: do mais novo para o mais antigo, com filtro de período (dia de Brasília), pessoa e ação, e páginas de 50', async (t) => {
  const a = await cena(t);
  registro(a, { quando: '2026-12-10T02:59:59.999Z', acao: 'casos.distribuir', quem_id: '902', quem_nome: 'Carlos Mendes', alvo: 'caso:7' });      // 09/12 23:59 em Brasília
  registro(a, { quando: '2026-12-10T03:00:00.000Z', acao: 'prazos.criar', quem_id: '902', quem_nome: 'Carlos Mendes' });                          // 10/12 00:00
  registro(a, { quando: '2026-12-11T02:59:59.999Z', acao: 'prazos.cumprir', quem_id: '905', quem_nome: 'Dra. Beatriz Lopes' });                   // 10/12 23:59
  registro(a, { quando: '2026-12-11T03:00:00.000Z', acao: 'faturas.sincronizarEtapas', quem_id: '0', quem_nome: 'Automação', alvo: null });       // 11/12 00:00
  const ver = async (consulta) => { const r = await a.get(`/api/perfis/painel?aba=auditoria${consulta}`); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
  const tudo = await ver('');
  assert.deepEqual(tudo.linhas.map((l) => l.id), [4, 3, 2, 1]);
  assert.deepEqual([tudo.total, tudo.geral, tudo.paginas, tudo.porPagina, tudo.filtros.pagina], [4, 4, 1, 50, 1]);
  assert.deepEqual(tudo.linhas[0], { id: 4, quando: '2026-12-11T03:00:00.000Z', quemId: '0', quem: 'Automação', acao: 'faturas.sincronizarEtapas', acaoRotulo: 'Faturas · sincronizar etapas', alvo: '', pares: [], vendoComo: '' });
  assert.deepEqual(tudo.pessoas, [{ id: '0', nome: 'Automação' }, { id: '902', nome: 'Carlos Mendes' }, { id: '905', nome: 'Dra. Beatriz Lopes' }]);
  assert.deepEqual(tudo.acoes.map((x) => [x.id, x.nome]), [['casos.distribuir', 'Casos · distribuir'], ['faturas.sincronizarEtapas', 'Faturas · sincronizar etapas'], ['prazos.criar', 'Prazos · criar'], ['prazos.cumprir', 'Prazos · cumprir']]);
  assert.deepEqual((await ver('&de=2026-12-10&ate=2026-12-10')).linhas.map((l) => l.id), [3, 2]);
  assert.deepEqual((await ver('&de=2026-12-11')).linhas.map((l) => l.id), [4]);
  assert.deepEqual((await ver('&ate=2026-12-09')).linhas.map((l) => l.id), [1]);
  assert.deepEqual((await ver('&quem=902')).linhas.map((l) => l.id), [2, 1]);
  assert.deepEqual((await ver('&quem=0')).linhas.map((l) => l.id), [4]);
  assert.deepEqual((await ver('&acao=prazos.criar')).linhas.map((l) => l.id), [2]);
  const cruzado = await ver('&quem=902&acao=prazos.criar&de=2026-12-01&ate=2026-12-31');
  assert.deepEqual([cruzado.linhas.map((l) => l.id), cruzado.total, cruzado.geral], [[2], 1, 4]);
  assert.deepEqual((await ver('&acao=nada.disso')).linhas, []);

  for (let i = 0; i < 120; i++) registro(a, { quando: `2026-12-12T${String(10 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00.000Z`, acao: 'tempo.registrar', quem_id: '907', quem_nome: 'Dra. Renata Moura' });
  const p1 = await ver('&acao=tempo.registrar'), p3 = await ver('&acao=tempo.registrar&pagina=3'), alem = await ver('&acao=tempo.registrar&pagina=99');
  assert.deepEqual([p1.total, p1.paginas, p1.linhas.length, p1.linhas[0].id, p1.linhas[49].id], [120, 3, 50, 124, 75]);
  assert.deepEqual([p3.filtros.pagina, p3.linhas.length, p3.linhas[19].id], [3, 20, 5]);
  assert.deepEqual([alem.filtros.pagina, alem.linhas.length], [3, 20], 'página além do fim vira a última');
});

test('auditoria: a ordem é pelo instante — registro gravado depois, com hora anterior, entra no lugar dele (lista, planilha e "a última")', async (t) => {
  const a = await cena(t);
  registro(a, { quando: '2026-12-12T10:00:00.000Z', acao: 'prazos.criar' });
  registro(a, { quando: '2026-12-12T12:00:00.000Z', acao: 'prazos.cumprir' });
  registro(a, { quando: '2026-12-12T11:00:00.000Z', acao: 'prazos.ciencia' });
  assert.deepEqual((await painel(a, 'auditoria')).linhas.map((l) => l.acao), ['prazos.cumprir', 'prazos.ciencia', 'prazos.criar']);
  assert.equal((await painel(a, 'permissoes')).auditoria.ultima, '2026-12-12T12:00:00.000Z');
  const planilha = (await a.get('/api/perfis/auditoria-exportar')).bytes.toString('utf8').slice(1).split('\r\n');
  assert.deepEqual(planilha.slice(1, 4).map((l) => l.split(';')[3]), ['"prazos.cumprir"', '"prazos.ciencia"', '"prazos.criar"']);
});

test('auditoria: filtro inválido é 400; a leitura não grava nada (nem um registro de quem consultou)', async (t) => {
  const a = await cena(t);
  registro(a);
  const antes = foto(a);
  const ruins = ['&de=10/12/2026', '&de=2026-02-30', '&ate=2026-13-01', '&de=2026-12-11&ate=2026-12-10', '&quem=abc', '&quem=1%20OR%201=1', `&acao=${'x'.repeat(121)}`, '&acao=%3Cscript%3E', "&acao=a'%20OR%20'1'='1",
    '&pagina=0', '&pagina=-1', '&pagina=1.5', '&pagina=abc', '&pagina=9999999'];
  for (const consulta of ruins) {
    assert.equal((await a.get(`/api/perfis/painel?aba=auditoria${consulta}`)).status, 400, consulta);
    if (!consulta.startsWith('&pagina')) assert.equal((await a.get(`/api/perfis/auditoria-exportar?x=1${consulta}`)).status, 400, `exportar ${consulta}`);
  }
  await painel(a, 'auditoria');
  await a.get('/api/perfis/auditoria-exportar');
  assert.equal(foto(a), antes);
});

test('nenhum GET grava: abrir cada aba (também "vendo como" e pelo administrador do Bitrix24), exportar e consultar só leem o Bitrix24 e o banco', async (t) => {
  const a = await cena(t);
  redeFalsa(t, (url) => resposta(200, url.includes('/cnpj/') ? { razao_social: 'Empresa' } : { street: 'Rua' }));
  a.f.empresa({ nome: 'Agro Direito', termosEm: '2026-03-10T10:00:00-03:00', termosVenc: '2026-12-20' });
  registro(a);
  const antes = foto(a), chamadas = a.f.chamadas.length;
  const quem = [{}, { como: 'advogado' }, { usuario: BEATRIZ, papel: 'ADMIN' }, { usuario: SEM_PERFIL, papel: 'ADMIN' }];
  for (const o of quem) {
    for (const caminho of [...GETS, '/api/perfis/painel?aba=auditoria&de=2026-01-01&ate=2026-12-31&quem=901&acao=prazos.criar&pagina=2']) {
      assert.equal((await a.get(caminho, o)).status, 200, `${JSON.stringify(o)} ${caminho}`);
    }
  }
  assert.equal(foto(a), antes);
  // o que o módulo pede ao Bitrix24 ao abrir as abas é só leitura
  assert.deepEqual([...new Set(a.f.chamadas.slice(chamadas).map((c) => c.metodo))].filter((m) => !/\.(list|get)$/.test(m)), []);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM colaboradores WHERE bitrix_id = ?', String(SEM_PERFIL)).n, 0, 'o administrador sem linha só olhou: nenhuma linha nasce');
});

test('auditoria: o detalhe vai em pares de texto, com "vendo como" à parte; o que não é JSON aparece como está', async (t) => {
  const a = await cena(t);
  registro(a, { detalhe: JSON.stringify({ nome: 'Ana <b>Prado</b>', de: null, para: 'advogado', auto: true, lista: [1, 2], vendoComo: { persona: '905', nome: 'Dra. Beatriz Lopes', perfil: 'advogado' } }) });
  registro(a, { detalhe: 'texto solto da v0.1.0' });
  registro(a, { detalhe: JSON.stringify({ longo: 'x'.repeat(5000) }) });
  registro(a, { detalhe: '[1,2]', acao: 'acao sem ponto' });
  registro(a, { detalhe: JSON.stringify({ chave: 'multa_pct', vendoComo: { persona: '901', nome: 'Diretoria', perfil: 'diretor' } }) });
  registro(a, { detalhe: JSON.stringify({ vendoComo: { perfil: 'advogado' } }) });
  const d = await painel(a, 'auditoria'), [comoPerfil, diretoria, lista, longo, solto, completo] = d.linhas;
  assert.deepEqual([diretoria.vendoComo, diretoria.pares], ['Diretoria', [{ chave: 'chave', valor: 'multa_pct' }]], 'persona com o nome do perfil sai uma vez só');
  assert.deepEqual([comoPerfil.vendoComo, comoPerfil.pares], ['Advogado(a)', []], '"ver como" sem persona: só o perfil');
  assert.deepEqual(completo.pares, [{ chave: 'nome', valor: 'Ana <b>Prado</b>' }, { chave: 'de', valor: '—' }, { chave: 'para', valor: 'advogado' }, { chave: 'auto', valor: 'sim' }, { chave: 'lista', valor: '[1,2]' }]);
  assert.equal(completo.vendoComo, 'Dra. Beatriz Lopes · Advogado(a)');
  assert.deepEqual(solto.pares, [{ chave: 'detalhe', valor: 'texto solto da v0.1.0' }]);
  assert.equal(longo.pares[0].valor.length, 601);
  assert.deepEqual([lista.pares, lista.acaoRotulo], [[{ chave: 'detalhe', valor: '[1,2]' }], 'acao sem ponto']);
});

test('exportar: planilha com BOM e ponto e vírgula, com os mesmos filtros e a hora de Brasília; célula que começaria fórmula é neutralizada', async (t) => {
  const a = await cena(t);
  registro(a, { quando: '2026-12-10T03:00:00.000Z', acao: 'prazos.criar', quem_id: '902', quem_nome: 'Carlos "Cacá" Mendes', alvo: 'prazo:1', detalhe: '{"tipo":"Réplica; urgente"}' });
  registro(a, { quando: '2026-12-11T15:30:45.000Z', acao: 'perfil.concedido', quem_id: '901', quem_nome: '=HYPERLINK("http://x")', alvo: '+55 51', detalhe: '@soma' });
  const r = await a.get('/api/perfis/auditoria-exportar');
  assert.equal(r.status, 200);
  assert.match(r.cabecalhos['content-type'], /^text\/csv/);
  assert.match(r.cabecalhos['content-disposition'], /^attachment; filename="auditoria-2026-12-14\.csv"/);
  assert.deepEqual([...r.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const linhas = r.bytes.toString('utf8').slice(1).split('\r\n');
  assert.deepEqual(linhas, [
    '"Quando (Brasília)";"Quem";"Id de quem";"Ação";"Alvo";"Detalhe"',
    '"11/12/2026 12:30:45";"\'=HYPERLINK(""http://x"")";"901";"perfil.concedido";"\'+55 51";"\'@soma"',
    '"10/12/2026 00:00:00";"Carlos ""Cacá"" Mendes";"902";"prazos.criar";"prazo:1";"{""tipo"":""Réplica; urgente""}"',
    '',
  ]);
  const filtrado = await a.get('/api/perfis/auditoria-exportar?quem=902&de=2026-12-10&ate=2026-12-10&acao=prazos.criar');
  assert.equal(filtrado.bytes.toString('utf8').split('\r\n').length, 3);
  assert.equal((await a.get('/api/perfis/auditoria-exportar?quem=777')).bytes.toString('utf8').split('\r\n').length, 2, 'sem registro, só o cabeçalho');
});

// ---------- estrutura ----------
test('estrutura: no Bitrix24 de mentira tudo confere; pasta apagada ou fora do lugar aparece como pendência; ids não vão para a tela', async (t) => {
  const a = await cena(t);
  let d = await painel(a, 'estrutura');
  assert.deepEqual(d.bitrix, { ok: true });
  assert.deepEqual(d.resumo, { esperados: 182, conferem: 182, pendencias: 0 });
  assert.deepEqual(d.funis.map((f) => [f.nome, f.esperadas, f.conferem, f.ok]), Estrutura.FUNIS.map((f) => [f.nome, f.etapas.length, f.etapas.length, true]));
  assert.deepEqual(d.campos.map((c) => [c.entidade, c.esperados, c.conferem, c.ok]), [['negocio', 106, 106, true], ['empresa', 11, 11, true], ['contato', 5, 5, true]]);
  assert.deepEqual(d.pastas.map((p) => [p.nome, p.ok]), ['DEXSATA', 'Clientes', 'Acervo', 'Materiais do portal', 'Jurisprudências', 'Modelos de peça'].map((n) => [n, true]));
  assert.ok(!/"id":/.test(JSON.stringify(d)), 'ids de funil e de pasta ficam no servidor');

  a.f.pastas.delete(IDS.drive['Modelos de peça']);
  a.f.pastas.get(IDS.drive['Jurisprudências']).PARENT_ID = String(IDS.drive.Clientes);
  a.f.pastas.get(IDS.drive['Materiais do portal']).NAME = 'Materiais';
  d = await painel(a, 'estrutura');
  const pasta = (nome) => d.pastas.find((p) => p.nome === nome);
  assert.deepEqual([pasta('Modelos de peça').existe, pasta('Modelos de peça').ok, pasta('Modelos de peça').problema], [false, false, 'não existe (ou está na lixeira)']);
  assert.deepEqual([pasta('Jurisprudências').ok, pasta('Jurisprudências').problema], [false, 'deveria estar dentro de "Acervo"']);
  assert.deepEqual([pasta('Materiais do portal').ok, pasta('Materiais do portal').problema], [true, 'no Bitrix24 se chama "Materiais"']);
  assert.deepEqual(d.resumo, { esperados: 182, conferem: 180, pendencias: 2 });
});

test('estrutura (comparação pura): etapa que falta, de outro tipo, escrita diferente e a mais; funil que não existe', () => {
  const reais = Object.fromEntries(Estrutura.FUNIS.map((f) => [f.nome, f.etapas.map((e) => ({ ...e }))]));
  reais.Chamados = reais.Chamados.filter((e) => e.nome !== 'Respondido').concat([{ nome: 'Em análise', tipo: 'A' }]);
  reais.Despesas.find((e) => e.nome === 'Paga').tipo = 'A';
  reais.Faturas.find((e) => e.nome === 'A vencer').nome = 'a vencer';
  reais.Faturas.find((e) => e.nome === 'Recebida · aguardando repasse').nome = 'Recebida - aguardando repasse';
  delete reais['Publicações'];
  const r = Object.fromEntries(Estrutura.conferirFunis(reais).map((f) => [f.nome, f]));
  assert.deepEqual([r.Chamados.ok, r.Chamados.conferem, r.Chamados.faltam, r.Chamados.aMais, r.Chamados.diferentes], [false, 3, ['Respondido'], ['Em análise'], []]);
  assert.deepEqual([r.Despesas.ok, r.Despesas.diferentes], [false, [{ item: 'Paga', problema: 'deveria ser etapa de ganho; no Bitrix24 é de em andamento' }]]);
  assert.deepEqual(r.Faturas.diferentes, [{ item: 'A vencer', problema: 'no Bitrix24 está escrito "a vencer"' }, { item: 'Recebida · aguardando repasse', problema: 'no Bitrix24 está escrito "Recebida - aguardando repasse"' }]);
  assert.deepEqual([r.Faturas.faltam, r.Faturas.aMais, r.Faturas.conferem], [[], [], 4]);
  assert.deepEqual([r['Publicações'].existe, r['Publicações'].ok, r['Publicações'].faltam.length], [false, false, 3]);
  assert.deepEqual([r['Indicações'].ok, r['Indicações'].conferem, r.Trabalhista.ok], [true, 20, true]);
  // sem nada lido (Bitrix24 vazio), tudo falta e nada quebra
  for (const vazio of [undefined, null, {}]) assert.ok(Estrutura.conferirFunis(vazio).every((f) => !f.existe && !f.ok && f.conferem === 0));
});

test('estrutura (comparação pura): campo que falta, de outro tipo, que deveria aceitar vários e lista sem um item; pasta fora do lugar', () => {
  const CAMPOS = require('../../bitrix/campos.json');
  const TIPO = { texto: 'string', 'texto longo': 'string', lista: 'enumeration', dinheiro: 'money', inteiro: 'integer', 'número': 'double', data: 'date', 'data e hora': 'datetime', 'sim/não': 'boolean', 'funcionário': 'employee', arquivo: 'file' };
  const todos = (entidade) => Object.entries(CAMPOS[entidade]).map(([codigo, def]) => ({ nome: dx(codigo), tipo: TIPO[def.tipo], varios: !!def.varios, itens: def.lista || [] }));
  const reais = { negocio: todos('negocio'), empresa: [...todos('empresa'), { nome: 'UF_CRM_CNPJ', tipo: 'string', varios: false, itens: [] }], contato: todos('contato') };
  reais.negocio = reais.negocio.filter((c) => c.nome !== dx('NUMERO'));
  reais.negocio.find((c) => c.nome === dx('URGENTE')).tipo = 'string';
  reais.negocio.find((c) => c.nome === dx('TESE')).itens = reais.negocio.find((c) => c.nome === dx('TESE')).itens.filter((i) => i !== 'Agronegócio' && i !== 'Outra');
  reais.empresa.find((c) => c.nome === dx('DOCSMONIT')).varios = false;
  reais.empresa.find((c) => c.nome === dx('CODIGO')).varios = true;
  const [negocio, empresa, contato] = Estrutura.conferirCampos(reais);
  assert.deepEqual(negocio.faltam, [{ campo: dx('NUMERO'), rotulo: 'Número', tipo: 'texto' }]);
  assert.deepEqual(negocio.diferentes, [
    { item: 'Tese', campo: dx('TESE'), problema: 'faltam na lista os itens "Agronegócio", "Outra"' },
    { item: 'Urgente', campo: dx('URGENTE'), problema: 'deveria ser do tipo sim/não; no Bitrix24 é "string"' },
  ]);
  assert.deepEqual([negocio.esperados, negocio.conferem, negocio.ok], [106, 103, false]);
  assert.deepEqual(empresa.diferentes.map((x) => [x.item, x.problema]), [['Código da parceira', 'deveria aceitar um valor só'], ['Documentos monitorados', 'deveria aceitar vários valores']]);
  assert.deepEqual([empresa.faltam, empresa.conferem], [[], 9]);
  assert.deepEqual(contato.faltam, [{ campo: 'UF_CRM_HUB_CPF', rotulo: 'CPF', tipo: 'texto' }], 'o campo reaproveitado do contato também é conferido');

  const pastas = Estrutura.conferirPastas({ DEXSATA: { id: 35, nome: 'DEXSATA', paiId: 3 }, Clientes: { id: 37, nome: 'Clientes', paiId: 99 }, Acervo: { id: 39, nome: 'Acervo', paiId: 35 } });
  assert.deepEqual(pastas.map((p) => [p.nome, p.existe, p.ok]), [['DEXSATA', true, true], ['Clientes', true, false], ['Acervo', true, true], ['Materiais do portal', false, false], ['Jurisprudências', false, false], ['Modelos de peça', false, false]]);
  const tudo = Estrutura.conferir({ etapas: {}, campos: {}, pastas: {} });
  assert.deepEqual(tudo.resumo, { esperados: 182, conferem: 0, pendencias: 182 });
});

test('estrutura sem o Bitrix24: a aba responde com o aviso em vez de derrubar a tela', async (t) => {
  const a = await cena(t);
  a.f.falhar(/userfield\.list$/, 99);
  const d = await calado(() => painel(a, 'estrutura'));
  assert.equal(d.bitrix.ok, false);
  assert.match(d.bitrix.erro, /Bitrix24/);
  assert.equal(d.funis, undefined);
});

// ---------- consultas (BrasilAPI, com a rede simulada) ----------
const RECEITA = {
  cnpj: '11222333000181', razao_social: 'REVISA MAIS CONSULTORIA LTDA', nome_fantasia: 'Revisa Mais', descricao_situacao_cadastral: 'ATIVA', data_inicio_atividade: '2015-03-02',
  cnae_fiscal_descricao: 'Atividades de consultoria em gestão empresarial', porte: 'MICRO EMPRESA', natureza_juridica: 'Sociedade Empresária Limitada', email: 'contato@revisamais.example',
  ddd_telefone_1: '5133334444', cep: '90010-000', descricao_tipo_de_logradouro: 'RUA', logradouro: 'DOS ANDRADAS', numero: '1000', complemento: 'SALA 5', bairro: 'CENTRO', municipio: 'PORTO ALEGRE', uf: 'RS',
  qsa: [{ nome_socio: 'ANA PRADO', qualificacao_socio: 'Sócio-Administrador', cpf: 'não vai para a tela' }, 'lixo', null],
  campo_a_mais: '<script>alert(1)</script>',
};

test('CNPJ: só os 14 dígitos conferidos saem, para o endereço fixo da BrasilAPI, com tempo limite e sem seguir redirecionamento; a resposta vem mapeada', async (t) => {
  const a = await cena(t), saidas = redeFalsa(t, () => resposta(200, RECEITA));
  const r = await a.get('/api/perfis/cnpj?n=11.222.333%2F0001-81');
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(saidas.length, 1);
  assert.equal(saidas[0].url, 'https://brasilapi.com.br/api/cnpj/v1/11222333000181');
  assert.equal(saidas[0].opcoes.redirect, 'error');
  assert.ok(saidas[0].opcoes.signal instanceof AbortSignal);
  assert.deepEqual(r.corpo, {
    cnpj: '11222333000181', razaoSocial: 'REVISA MAIS CONSULTORIA LTDA', fantasia: 'Revisa Mais', situacao: 'ATIVA', abertura: '2015-03-02', atividade: 'Atividades de consultoria em gestão empresarial',
    porte: 'MICRO EMPRESA', natureza: 'Sociedade Empresária Limitada', email: 'contato@revisamais.example', telefone: '5133334444',
    endereco: { cep: '90010000', logradouro: 'RUA DOS ANDRADAS', numero: '1000', complemento: 'SALA 5', bairro: 'CENTRO', cidade: 'PORTO ALEGRE', uf: 'RS' },
    socios: [{ nome: 'ANA PRADO', qualificacao: 'Sócio-Administrador' }],
  });
  assert.equal(escritas(a), 0);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM auditoria').n, 0, 'consulta não altera nada');
});

test('CNPJ e CEP inválidos são 400 e nem saem para a rede', async (t) => {
  const a = await cena(t), saidas = redeFalsa(t, () => resposta(200, {}));
  const cnpjs = ['', '123', '11222333000182', '1122233300018a', '11222333000181/../../cep/v1/90010000', '11222333000181?x=1', '00000000000000', ' 11222333000181 11222333000181', '1'.repeat(41), '１１２２２３３３０００１８１'];
  for (const n of cnpjs) assert.equal((await a.get(`/api/perfis/cnpj?n=${encodeURIComponent(n)}`)).status, 400, `cnpj ${n}`);
  assert.equal((await a.get('/api/perfis/cnpj')).status, 400);
  for (const n of ['', '9001000', '900100000', '90010-00a', '../cnpj/v1/11222333000181', '90010000#', '%00']) assert.equal((await a.get(`/api/perfis/cep?n=${encodeURIComponent(n)}`)).status, 400, `cep ${n}`);
  assert.equal(saidas.length, 0);
});

test('consulta que falha é erro tratado: não encontrado é 404; fora do ar, rede caída, tempo esgotado e resposta quebrada são 502 com mensagem própria', async (t) => {
  const a = await cena(t);
  let responder = () => resposta(404, { message: 'CNPJ não encontrado' });
  redeFalsa(t, (url, opcoes) => responder(url, opcoes));
  const pedir = () => a.get('/api/perfis/cnpj?n=11222333000181');
  assert.deepEqual([(await pedir()).status, (await pedir()).corpo], [404, { erro: 'Não encontrado na base consultada.' }]);
  const quebras = {
    'erro 500': () => resposta(500, { message: 'Internal' }), 'limite 429': () => resposta(429, {}), 'rede caída': () => { throw new TypeError('fetch failed'); },
    'tempo esgotado': () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); },
    'JSON quebrado': () => resposta(200, undefined), 'lista no lugar de objeto': () => resposta(200, [1, 2]), 'nulo': () => resposta(200, null),
  };
  for (const [nome, fazer] of Object.entries(quebras)) {
    responder = fazer;
    for (const caminho of ['/api/perfis/cnpj?n=11222333000181', '/api/perfis/cep?n=90010000']) {
      const r = await a.get(caminho);
      assert.deepEqual([r.status, r.corpo], [502, { erro: 'O serviço de consulta não respondeu. Tente de novo em instantes.' }], `${nome} ${caminho}`);
    }
  }
});

test('o tempo limite é de verdade: a consulta que não responde é cortada', async (t) => {
  const a = await cena(t), original = Perfis.rede.tempoMs;
  Perfis.rede.tempoMs = 40;
  t.after(() => { Perfis.rede.tempoMs = original; });
  redeFalsa(t, (url, opcoes) => new Promise((_, recusar) => opcoes.signal.addEventListener('abort', () => recusar(opcoes.signal.reason), { once: true })));
  const inicio = Date.now(), r = await a.get('/api/perfis/cep?n=90010000');
  assert.equal(r.status, 502);
  assert.ok(Date.now() - inicio < 3000);
});

test('CEP: resposta mapeada, com texto contido; campo que falta vira vazio (nunca "undefined")', async (t) => {
  const a = await cena(t);
  let corpo = { cep: '90010000', state: 'RS', city: 'Porto Alegre', neighborhood: 'Centro Histórico', street: 'Rua dos Andradas', service: 'open-cep' };
  const saidas = redeFalsa(t, () => resposta(200, corpo));
  assert.deepEqual((await a.get('/api/perfis/cep?n=90010-000')).corpo, { cep: '90010000', logradouro: 'Rua dos Andradas', bairro: 'Centro Histórico', cidade: 'Porto Alegre', uf: 'RS' });
  assert.equal(saidas[0].url, 'https://brasilapi.com.br/api/cep/v1/90010000');
  corpo = { city: { nome: 'objeto no lugar de texto' }, street: 'x'.repeat(900), state: 'RSX' };
  assert.deepEqual((await a.get('/api/perfis/cep?n=90010000')).corpo, { cep: '90010000', logradouro: 'x'.repeat(200), bairro: '', cidade: '', uf: 'RS' });
});

// ---------- conexões ----------
test('conexoes: o Bitrix24 é sondado de verdade; as demais dizem o que falta e o que se faz à mão', async (t) => {
  const a = await cena(t);
  let d = await painel(a, 'conexoes');
  assert.deepEqual(d.bitrix, { conectado: true, funis: 7, funisEsperados: 7, usuarios: 11 });
  assert.deepEqual(d.integracoes.map((i) => i.id), ['whatsapp', 'asaas', 'diarios', 'agenda', 'ia']);
  for (const i of d.integracoes) assert.ok(i.nome && i.falta.length > 20 && i.aMao.length > 20, i.id);
  a.f.bx.limparCache();
  a.f.falhar(/./, 99);
  d = await calado(() => painel(a, 'conexoes'));
  assert.equal(d.bitrix.conectado, false);
  assert.match(d.bitrix.erro, /Bitrix24/);
  assert.equal(d.integracoes.length, 5);
});

// ---------- desempenho ----------
test('abrir cada aba custa um número fixo de chamadas ao Bitrix24: dobrar negócios, pessoas, parceiras e registros não aumenta nenhuma', async (t) => {
  const a = await cena(t);
  const custo = async (aba) => { a.f.bx.limparCache(); const antes = a.f.chamadas.length; await painel(a, aba); return a.f.chamadas.length - antes; };
  const abas = ['permissoes', 'colaboradores', 'termos', 'parametros', 'auditoria', 'estrutura', 'consultas', 'conexoes'];
  const negocios = (n) => { for (let i = 0; i < n; i++) a.f.novo('Indicações', 'Aguardando distribuição', { TITLE: `Caso ${i}`, COMPANY_ID: a.empresas['Revisa Mais Consultoria'] }); };
  negocios(10);
  for (let i = 0; i < 6; i++) parceira(a, `Parceira ${i}`, '2026-06-01', '2027-06-01');
  for (let i = 0; i < 20; i++) registro(a);
  const antes = {};
  for (const aba of abas) antes[aba] = await custo(aba);
  // o dobro de tudo (ainda numa página só do Bitrix24: paginação é outro assunto)
  negocios(10);
  for (let i = 0; i < 8; i++) parceira(a, `Outra parceira ${i}`, '2026-06-01', '2027-06-01');
  for (let i = 0; i < 11; i++) { a.f.usuario({ id: String(700 + i), nome: `Pessoa ${i}` }); a.db.ins('colaboradores', { bitrix_id: String(700 + i), nome: `Pessoa ${i}`, perfil: 'advogado', ativo: 1, criado_em: AGORA, criado_por: 'teste' }); }
  for (let i = 0; i < 20; i++) registro(a);
  for (const aba of abas) assert.equal(await custo(aba), antes[aba], aba);
  assert.deepEqual([antes.parametros, antes.auditoria, antes.consultas], [0, 0, 0], 'o que é só do banco do CRM não chama o Bitrix24');
  assert.equal(antes.colaboradores, 1);
  // com o dicionário já lido (o uso normal), a lista de termos é uma chamada só
  await painel(a, 'termos');
  const n = a.f.chamadas.length;
  await painel(a, 'termos');
  assert.equal(a.f.chamadas.length - n, 1);
  assert.equal((await painel(a, 'termos')).parceiras.length, 16);
});

// ---------- modo de exemplo ----------
test('modo de exemplo: colaboradores, termos, parâmetros e auditoria são os do exemplo; o que se grava ali não toca no banco de verdade', async (t) => {
  let exemplo = null;
  const a = await cena(t, { demo: { criar: async (o) => (exemplo = await require('../demo').criar({ ...o, extensoes: ['perfis'] })) } });
  const o = { usuario: DIRETOR, demo: true, persona: '901' };
  const c = await painel(a, 'colaboradores', o);
  assert.deepEqual(exemplo.falhas, []);
  assert.deepEqual(c.resumo, { comAcesso: 10, bloqueados: 0, semPerfil: 2, diretores: 1 });
  assert.deepEqual(c.pessoas.filter((p) => p.situacao === 'sem_perfil').map((p) => p.nome), ['Marina Duarte', 'Paulo Teixeira']);
  assert.equal(c.pessoas.find((p) => p.id === '901').voce, true);
  const termos = await painel(a, 'termos', o);
  assert.deepEqual(termos.resumo, { total: 6, emDia: 3, vencendo: 1, vencido: 1, nunca: 1 });
  const p = await painel(a, 'parametros', o);
  assert.ok(p.automacoes.every((x) => x.ligada), 'no exemplo as automações vêm ligadas, como no documento');
  assert.ok(p.automacoes.find((x) => x.chave === 'auto_followups').ultimaGravacao, 'os follow-ups que a automação agendou no exemplo');
  const aud = await painel(a, 'auditoria', o);
  assert.ok(aud.total > 100 && aud.paginas > 2 && aud.linhas.length === 50);
  assert.ok(aud.pessoas.some((x) => x.nome === 'Automação') && aud.acoes.some((x) => x.id === 'perfis.conceder') && aud.acoes.some((x) => x.id === 'followups.criar'));
  // todo registro do exemplo aponta para algo que existe nele
  for (const l of exemplo.db.all("SELECT alvo FROM auditoria WHERE alvo LIKE 'prazo:%'")) assert.ok(exemplo.db.get('SELECT 1 AS ok FROM prazos WHERE id = ?', Number(l.alvo.slice(6))), l.alvo);
  for (const l of exemplo.db.all("SELECT alvo, quem_id FROM auditoria WHERE alvo LIKE 'followup:%'")) {
    const f = exemplo.db.get('SELECT auto FROM followups WHERE id = ?', Number(l.alvo.slice(9)));
    assert.ok(f && (l.quem_id === '0') === !!f.auto, l.alvo);
  }

  // a persona da diretoria é "você" no exemplo: as regras valem para ela
  assert.equal((await a.post('/api/perfis/bloquear', { id: '901' }, o)).status, 400);
  // persona de outro perfil: a rota olha quem a pessoa é de verdade (diretoria), e a casca esconde a tela dessa persona
  assert.equal((await a.get('/api/perfis/painel', { usuario: DIRETOR, demo: true, persona: '905' })).status, 200);
  // quem não é da diretoria não entra nem pedindo o modo de exemplo
  assert.equal((await a.get('/api/perfis/painel', { usuario: COORD_TEC, demo: true, persona: '901' })).status, 403);

  const antes = foto(a);
  assert.deepEqual((await a.post('/api/perfis/bloquear', { id: '907' }, o)).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/colaborador', { id: '921', perfil: 'advogado' }, o)).corpo, { ok: true, mudou: true });
  assert.equal(exemplo.db.get('SELECT ativo FROM colaboradores WHERE bitrix_id = ?', '907').ativo, 0);
  assert.equal(exemplo.db.get('SELECT perfil FROM colaboradores WHERE bitrix_id = ?', '921').perfil, 'advogado');
  const ultimo = exemplo.db.get('SELECT quem_id, acao, detalhe FROM auditoria ORDER BY id DESC LIMIT 1');
  assert.deepEqual([ultimo.quem_id, ultimo.acao, JSON.parse(ultimo.detalhe).vendoComo], ['901', 'perfis.conceder', { persona: '901', nome: 'Diretoria', perfil: 'diretor' }]);
  assert.equal(foto(a), antes, 'o banco e o Bitrix24 de verdade ficaram como estavam');
  assert.equal(colaborador(a, RENATA).ativo, 1);
});
