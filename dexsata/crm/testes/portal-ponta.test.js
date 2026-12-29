'use strict';
// De ponta a ponta, sem rede de fora: sobe o Portal do Parceiro de verdade (portal/server.js, criarApp com o Bitrix24 de mentira
// do Portal e o segredo interno) e o CRM apontando para ele (DX_PORTAL_URL, DX_INTERNO_TOKEN). A diretoria libera uma parceira
// pelo CRM, o link abre no Portal, a pessoa cria a senha e entra. Depois: lista, novo convite, bloquear, reativar e suspender,
// cada um conferido no Portal; o Portal "dormindo" atrás de um gateway que responde "waking" nos primeiros pedidos.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { montar } = require('./apoio');
const D = require('../dominio');
const Portal = require('../../portal/server');
const PortalFalso = require('../../portal/bitrix-falso');

const SEGREDO = 'segredo-de-ponta-a-ponta-com-bem-mais-de-32-letras';
const SENHA = 'SenhaForte123';

async function subirPortal(t) {
  const f = PortalFalso.criar({ esperas: [1, 1, 1] });
  const app = Portal.criarApp({ banco: ':memory:', bitrix: f.bx, tokenInterno: SEGREDO, cookieSeguro: false });
  await new Promise((ok) => app.servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${app.servidor.address().port}`;
  t.after(() => new Promise((ok) => { app.servidor.closeAllConnections?.(); app.servidor.close(() => { app.db.close(); ok(); }); }));
  const pedir = async (caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(base + caminho, { method: corpo ? 'POST' : 'GET', headers: { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...cabecalhos }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, corpo: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  return { f, app, base, pedir };
}
// O gateway do Vibe na frente do Portal: enquanto "dorme" responde 503 com a página de acordar; depois repassa.
async function subirGateway(t, destino, dormindo) {
  const alvo = new URL(destino);
  const g = http.createServer((req, res) => {
    if (dormindo.n > 0) { dormindo.n--; res.writeHead(503, { 'Content-Type': 'text/html', 'Retry-After': '0' }); return res.end('<html><body>Application is waking up (BH_SERVER_WAKING)</body></html>'); }
    const p = http.request({ host: alvo.hostname, port: alvo.port, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502); res.end('Bad Gateway'); });
    req.pipe(p);
  });
  await new Promise((ok) => g.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => { g.closeAllConnections?.(); g.close(ok); }));
  return `http://127.0.0.1:${g.address().port}`;
}
async function subirCrm(t, url) {
  const env = { url: process.env.DX_PORTAL_URL, token: process.env.DX_INTERNO_TOKEN }, rede = { ...D.portal.rede };
  process.env.DX_PORTAL_URL = url; process.env.DX_INTERNO_TOKEN = SEGREDO;
  Object.assign(D.portal.rede, { esperas: [20, 20, 20], totalMs: 3000, tempoMs: 2000 });
  const crm = await montar({ modulos: ['perfis'] });
  t.after(async () => {
    await crm.fechar();
    Object.assign(D.portal.rede, rede);
    for (const [k, v] of [['DX_PORTAL_URL', env.url], ['DX_INTERNO_TOKEN', env.token]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  return crm;
}
const tokenDo = (link) => decodeURIComponent(new URL(link).hash.replace(/^#convite=/, ''));

test('de ponta a ponta: a diretoria libera pelo CRM, a parceira abre o link no Portal, cria a senha e entra', async (t) => {
  const portal = await subirPortal(t);
  const dormindo = { n: 2 };
  const crm = await subirCrm(t, await subirGateway(t, portal.base, dormindo));
  const revisa = crm.empresas['Revisa Mais Consultoria'];
  portal.f.empresas.set(revisa, { ID: revisa, TITLE: 'Revisa Mais Consultoria', COMPANY_TYPE: 'PARTNER' });

  // o Portal está dormindo: os dois primeiros pedidos voltam "waking" do gateway; o CRM espera e repete
  let lista = await crm.get('/api/perfis/portal');
  assert.equal(lista.status, 200, JSON.stringify(lista.corpo));
  assert.equal(dormindo.n, 0);
  assert.equal(lista.corpo.usuarios.length, 0);
  assert.ok(lista.corpo.empresas.some((e) => e.id === revisa && !e.liberada));

  // liberar
  dormindo.n = 1;
  const lib = await crm.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Paula Prado', email: 'Paula@Revisa.test' });
  assert.equal(lib.status, 200, JSON.stringify(lib.corpo));
  assert.ok(lib.corpo.link.startsWith(`${process.env.DX_PORTAL_URL}/#convite=`), lib.corpo.link);
  assert.equal(portal.app.db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, 1, 'um usuário só, mesmo com o Portal acordando no meio');

  // a parceira abre o link: o Portal reconhece o convite, ela cria a senha e entra
  const token = tokenDo(lib.corpo.link);
  assert.deepEqual((await portal.pedir('/api/convite', { token })).corpo, { nome: 'Paula Prado', redefinicao: false });
  assert.equal((await portal.pedir('/api/convite', { token, senha: SENHA })).status, 200);
  const entrou = await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: SENHA });
  assert.equal(entrou.status, 200);
  const eu = await portal.pedir('/api/eu', null, { Cookie: entrou.cookie });
  assert.equal(eu.status, 200);
  assert.equal(eu.corpo.email, 'paula@revisa.test'); assert.equal(eu.corpo.empresa, 'Revisa Mais Consultoria'); assert.equal(eu.corpo.admin, true);
  assert.equal((await portal.pedir('/api/convite', { token, senha: SENHA })).status, 400, 'o link é de uso único');

  // a lista no CRM mostra a pessoa ativa, com o último acesso
  lista = (await crm.get('/api/perfis/portal')).corpo;
  const paula = lista.usuarios.find((u) => u.email === 'paula@revisa.test');
  assert.equal(paula.situacao, 'ativo'); assert.ok(paula.ultimoAcesso); assert.equal(paula.empresa, 'Revisa Mais Consultoria');
  assert.deepEqual(lista.resumo, { liberadas: 1, suspensas: 0, ativos: 1, aguardando: 0, bloqueados: 0, pedidosSenha: 0, doisPassos: 0 });

  // e-mail repetido e empresa que deixou de ser Parceiro no Bitrix24 (o Portal confere de novo): a mensagem do Portal chega
  let r = await crm.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Outra Pessoa', email: 'paula@revisa.test' });
  assert.equal(r.status, 409); assert.equal(r.corpo.erro, 'Já existe um usuário com este e-mail nesta empresa.');
  const credito = crm.empresas['Crédito Justo Assessoria'];
  portal.f.empresas.set(credito, { ID: credito, TITLE: 'Crédito Justo Assessoria', COMPANY_TYPE: 'CUSTOMER' });
  r = await crm.post('/api/perfis/portal/liberar', { empresaId: credito, nome: 'Carlos Dias', email: 'carlos@credito.test' });
  assert.equal(r.status, 400); assert.match(r.corpo.erro, /não é do tipo Parceiro/);

  // novo convite (para quem esqueceu a senha): o link novo vale, a senha nova entra
  r = await crm.post('/api/perfis/portal/convite', { usuarioId: paula.id });
  assert.equal(r.status, 200);
  assert.equal((await portal.pedir('/api/convite', { token: tokenDo(r.corpo.link), senha: 'OutraSenha456' })).status, 200);
  assert.equal((await portal.pedir('/api/eu', null, { Cookie: entrou.cookie })).status, 401, 'criar a senha nova derruba a sessão antiga');
  const de_novo = await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: 'OutraSenha456' });
  assert.equal(de_novo.status, 200);

  // bloquear derruba a sessão; reativar devolve
  assert.deepEqual((await crm.post('/api/perfis/portal/usuario', { usuarioId: paula.id, acao: 'bloquear' })).corpo, { ok: true, mudou: true });
  assert.equal((await portal.pedir('/api/eu', null, { Cookie: de_novo.cookie })).status, 401);
  assert.equal((await crm.get('/api/perfis/portal')).corpo.usuarios[0].situacao, 'bloqueado');
  assert.equal((await crm.post('/api/perfis/portal/usuario', { usuarioId: paula.id, acao: 'reativar' })).status, 200);
  assert.equal((await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: 'OutraSenha456' })).status, 200);

  // suspender a empresa: ninguém dela entra, e o CRM não libera usuário novo; reativar devolve
  assert.deepEqual((await crm.post('/api/perfis/portal/empresa', { empresaId: revisa, acao: 'suspender' })).corpo, { ok: true, mudou: true });
  assert.equal((await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: 'OutraSenha456' })).status, 403);
  r = await crm.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Novo Usuario', email: 'novo@revisa.test' });
  assert.equal(r.status, 409); assert.match(r.corpo.erro, /suspenso/);
  assert.equal((await crm.post('/api/perfis/portal/empresa', { empresaId: revisa, acao: 'reativar' })).status, 200);
  assert.equal((await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: 'OutraSenha456' })).status, 200);

  // as duas auditorias: no Portal (quem fez foi o CRM) e no CRM (quem fez foi a diretoria)
  const noPortal = portal.app.db.prepare("SELECT acao FROM auditoria WHERE quem = 'CRM DEXSATA' ORDER BY id").all().map((l) => l.acao);
  assert.deepEqual(noPortal, ['parceira.liberada', 'usuario.criado', 'usuario.novo-link', 'usuario.bloquear', 'usuario.reativar', 'parceira.suspensa', 'parceira.ativa']);
  const noCrm = crm.db.all("SELECT acao, quem_id FROM auditoria WHERE acao LIKE 'portal.%' ORDER BY id");
  assert.deepEqual(noCrm.map((l) => l.acao), ['portal.liberar', 'portal.convite', 'portal.bloquear', 'portal.reativar', 'portal.suspender-empresa', 'portal.reativar-empresa']);
  assert.ok(noCrm.every((l) => l.quem_id === '901'));
  assert.ok(!JSON.stringify(crm.db.all('SELECT detalhe FROM auditoria')).includes(token), 'o link não fica guardado no CRM');
});

test('de ponta a ponta: segredo diferente nos dois servidores → o CRM avisa para conferir a configuração, e o Portal registra a recusa', async (t) => {
  const portal = await subirPortal(t);
  const crm = await subirCrm(t, portal.base);
  process.env.DX_INTERNO_TOKEN = `${SEGREDO}-diferente`;
  const original = console.error; console.error = () => {};
  try {
    const r = await crm.get('/api/perfis/portal');
    assert.equal(r.status, 502); assert.match(r.corpo.erro, /Confira DX_PORTAL_URL e DX_INTERNO_TOKEN/);
  } finally { console.error = original; }
  assert.deepEqual(portal.app.db.prepare("SELECT acao, alvo FROM auditoria WHERE acao LIKE 'interno.%'").all().map((l) => ({ ...l })), [{ acao: 'interno.recusado', alvo: '/interno/usuarios' }]);
});

// As idas e voltas do acesso (0.3.5), com o Portal de verdade.
const TOTP = require('../../portal/totp');
async function liberada(t) {
  const portal = await subirPortal(t);
  const crm = await subirCrm(t, portal.base);
  const revisa = crm.empresas['Revisa Mais Consultoria'];
  portal.f.empresas.set(revisa, { ID: revisa, TITLE: 'Revisa Mais Consultoria', COMPANY_TYPE: 'PARTNER' });
  const lib = await crm.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Paula Prado', email: 'paula@revisa.test' });
  assert.equal(lib.status, 200, JSON.stringify(lib.corpo));
  assert.equal((await portal.pedir('/api/convite', { token: tokenDo(lib.corpo.link), senha: SENHA })).status, 200);
  return { portal, crm, revisa, paulaId: lib.corpo.usuarioId };
}

test('de ponta a ponta: "Esqueci minha senha" no Portal → aparece no CRM → novo convite → a senha é redefinida → o pedido some', async (t) => {
  const { portal, crm, paulaId } = await liberada(t);
  const r = await portal.pedir('/api/senha/esqueci', { email: 'PAULA@revisa.test' });
  assert.equal(r.status, 200); assert.match(r.corpo.mensagem, /^Se o e-mail estiver cadastrado, o administrador da sua empresa e a DEXSATA foram avisados/);

  let lista = (await crm.get('/api/perfis/portal')).corpo;
  const paula = lista.usuarios.find((u) => u.id === paulaId);
  assert.ok(paula.pedidoSenhaEm, 'o CRM vê o pedido'); assert.equal(lista.resumo.pedidosSenha, 1);
  // Paula é a única administradora: só a DEXSATA resolve. O novo convite é de redefinição ("Crie uma nova senha").
  const conv = await crm.post('/api/perfis/portal/convite', { usuarioId: paulaId });
  assert.equal(conv.status, 200);
  assert.deepEqual((await portal.pedir('/api/convite', { token: tokenDo(conv.corpo.link) })).corpo, { nome: 'Paula Prado', redefinicao: true });
  assert.equal((await crm.get('/api/perfis/portal')).corpo.resumo.pedidosSenha, 1, 'gerar o link ainda não resolve: falta a pessoa criar a senha');
  assert.equal((await portal.pedir('/api/convite', { token: tokenDo(conv.corpo.link), senha: 'SenhaNova789' })).status, 200);
  lista = (await crm.get('/api/perfis/portal')).corpo;
  assert.equal(lista.usuarios.find((u) => u.id === paulaId).pedidoSenhaEm, ''); assert.equal(lista.resumo.pedidosSenha, 0, 'resolvido');
  assert.equal((await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: 'SenhaNova789' })).status, 200);
  const acoes = portal.app.db.prepare('SELECT acao FROM auditoria ORDER BY id').all().map((l) => l.acao);
  for (const a of ['senha.pedida', 'usuario.novo-link', 'senha.redefinida']) assert.ok(acoes.includes(a), a);
});

test('de ponta a ponta: o CRM exige dois passos da empresa → a parceira é obrigada a ativar; o CRM tira de quem perdeu o celular; nome e e-mail', async (t) => {
  const { portal, crm, revisa, paulaId } = await liberada(t);
  const entrou = await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: SENHA });
  assert.equal((await portal.pedir('/api/casos', null, { Cookie: entrou.cookie })).status, 200);

  assert.equal((await crm.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: 'sim' })).status, 400);
  assert.equal((await crm.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: true }, { usuario: 902 })).status, 403, 'só a diretoria');
  assert.deepEqual((await crm.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: true })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await crm.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: true })).corpo, { ok: true, mudou: false });
  assert.equal((await crm.get('/api/perfis/portal')).corpo.empresas.find((e) => e.id === revisa).exigeDoisPassos, true);
  // quem já estava dentro é parado no próximo pedido; quem entra é levado a ativar
  const parado = await portal.pedir('/api/casos', null, { Cookie: entrou.cookie });
  assert.equal(parado.status, 403); assert.equal(parado.corpo.ativarDoisPassos, true);
  const ini = await portal.pedir('/api/dois-passos/iniciar', {}, { Cookie: entrou.cookie });
  assert.equal(ini.status, 200);
  const ativ = await portal.pedir('/api/dois-passos/ativar', { codigo: TOTP.codigo(TOTP.deBase32(ini.corpo.chave), TOTP.passoDe(Date.now())) }, { Cookie: entrou.cookie });
  assert.equal(ativ.status, 200); assert.equal(ativ.corpo.codigos.length, 8);
  assert.equal((await portal.pedir('/api/casos', null, { Cookie: entrou.cookie })).status, 200, 'ativou: o Portal abre');
  let paula = (await crm.get('/api/perfis/portal')).corpo.usuarios.find((u) => u.id === paulaId);
  assert.equal(paula.doisPassos, true, 'o CRM vê que ela ativou');
  const e2 = await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: SENHA });
  assert.equal(e2.corpo.etapa, 'codigo', 'agora a entrada pede o código');

  // perdeu o celular: a DEXSATA tira os dois passos pelo CRM; as sessões caem e, como a empresa exige, ela ativa de novo
  assert.deepEqual((await crm.post('/api/perfis/portal/dois-passos-usuario', { usuarioId: paulaId })).corpo, { ok: true, mudou: true });
  assert.equal((await portal.pedir('/api/eu', null, { Cookie: entrou.cookie })).status, 401);
  const e3 = await portal.pedir('/api/entrar', { email: 'paula@revisa.test', senha: SENHA });
  assert.equal(e3.corpo.ok, true);
  assert.equal((await portal.pedir('/api/casos', null, { Cookie: e3.cookie })).corpo.ativarDoisPassos, true);
  assert.deepEqual((await crm.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: false })).corpo, { ok: true, mudou: true });
  assert.equal((await portal.pedir('/api/casos', null, { Cookie: e3.cookie })).status, 200);

  // nome e e-mail pelo CRM (as regras do Portal; o e-mail novo derruba as sessões)
  assert.equal((await crm.post('/api/perfis/portal/nome', { usuarioId: paulaId, nome: 'Paula' })).status, 400);
  assert.deepEqual((await crm.post('/api/perfis/portal/nome', { usuarioId: paulaId, nome: 'Paula  Prado Souza' })).corpo, { ok: true, mudou: true, nome: 'Paula Prado Souza' });
  assert.equal((await portal.pedir('/api/eu', null, { Cookie: e3.cookie })).corpo.nome, 'Paula Prado Souza');
  assert.equal((await crm.post('/api/perfis/portal/email', { usuarioId: paulaId, email: 'sem-arroba' })).status, 400);
  assert.deepEqual((await crm.post('/api/perfis/portal/email', { usuarioId: paulaId, email: 'Paula.Souza@revisa.test' })).corpo, { ok: true, mudou: true, email: 'paula.souza@revisa.test' });
  assert.equal((await portal.pedir('/api/eu', null, { Cookie: e3.cookie })).status, 401);
  assert.equal((await portal.pedir('/api/entrar', { email: 'paula.souza@revisa.test', senha: SENHA })).corpo.ok, true);
  paula = (await crm.get('/api/perfis/portal')).corpo.usuarios.find((u) => u.id === paulaId);
  assert.deepEqual([paula.nome, paula.email, paula.doisPassos], ['Paula Prado Souza', 'paula.souza@revisa.test', false]);

  const noPortal = portal.app.db.prepare("SELECT acao FROM auditoria WHERE quem = 'CRM DEXSATA' ORDER BY id").all().map((l) => l.acao);
  assert.deepEqual(noPortal.slice(2), ['parceira.dois-passos-exigido', 'usuario.dois-passos-desativado', 'parceira.dois-passos-dispensado', 'usuario.nome', 'usuario.email']);
  assert.deepEqual(crm.db.all("SELECT acao FROM auditoria WHERE acao LIKE 'portal.%' ORDER BY id").map((l) => l.acao),
    ['portal.liberar', 'portal.exigir-dois-passos', 'portal.desativar-dois-passos', 'portal.dispensar-dois-passos', 'portal.nome', 'portal.email']);
});

// Perfis de acesso do Portal pelo CRM: as mesmas respostas do Portal de verdade e do Portal de mentira do exemplo.
async function perfisDoPortal(pedir, empresaId) {
  const lista = async () => (await pedir('GET', '/api/perfis/portal')).corpo, post = (c, corpo) => pedir('POST', `/api/perfis/portal/${c}`, corpo);
  const d0 = await lista();
  assert.deepEqual(d0.acesso.perfis.filter((p) => p.pronto).map((p) => p.id), ['completo', 'consulta', 'indicacoes', 'defesas', 'financeiro']);
  assert.equal(d0.acesso.modelo.length, 6);
  const semAdmin = await post('liberar', { empresaId, nome: 'Zeca Souza', email: 'zeca@ponta.test', perfil: 'financeiro' });
  assert.deepEqual([semAdmin.status, /primeiro acesso/.test(semAdmin.corpo.erro)], [409, true], JSON.stringify(semAdmin.corpo));
  const adm = await post('liberar', { empresaId, nome: 'Paula Ponta', email: 'paula@ponta.test', perfil: 'admin' });
  assert.equal(adm.status, 200, JSON.stringify(adm.corpo));
  const novo = await post('perfil', { nome: 'Recepção', descricao: 'Balcão', areas: { suporte: 'total', comunicados: 'ver' } });
  assert.match(novo.corpo.id, /^d\d+$/, JSON.stringify(novo.corpo));
  assert.equal((await post('perfil', { nome: 'recepção', areas: { suporte: 'ver' } })).status, 409);
  for (const ruim of [{ nome: 'Outro', areas: {} }, { nome: 'Outro', areas: { faturas: 'total' } }, { nome: 'Outro' }, { id: 'completo', nome: 'Outro', areas: { suporte: 'ver' } }]) assert.equal((await post('perfil', ruim)).status, 400, JSON.stringify(ruim));
  const z = await post('liberar', { empresaId, nome: 'Zeca Souza', email: 'zeca@ponta.test', perfil: novo.corpo.id });
  assert.equal(z.status, 200, JSON.stringify(z.corpo));
  const id = z.corpo.usuarioId, um = async () => (await lista()).usuarios.find((u) => u.id === id);
  let u = await um();
  assert.deepEqual([u.perfil, u.perfilNome, u.areas.suporte, u.areas.faturas], [novo.corpo.id, 'Recepção', 'total', 'nao']);
  assert.equal((await post('perfil-apagar', { id: novo.corpo.id })).status, 409);
  assert.deepEqual((await post('acesso', { usuarioId: id, perfil: 'proprio', areas: { faturas: 'ver' } })).corpo, { ok: true, mudou: true, perfilNome: 'Personalizado' });
  u = await um();
  assert.deepEqual([u.perfil, u.areas.faturas, u.areas.suporte], ['proprio', 'ver', 'nao']);
  assert.deepEqual((await post('acesso', { usuarioId: id, perfil: 'consulta' })).corpo.perfilNome, 'Só consulta');
  assert.equal((await post('acesso', { usuarioId: id, perfil: 'consulta' })).corpo.mudou, false);
  for (const perfil of ['', 'x', 'd99', 'inventado']) assert.equal((await post('acesso', { usuarioId: id, perfil })).status, 400, perfil);
  assert.equal((await post('acesso', { usuarioId: adm.corpo.usuarioId, perfil: 'consulta' })).status, 409, 'a empresa não fica sem administrador');
  assert.equal((await post('perfil', { id: novo.corpo.id, nome: 'Recepção 2', areas: { suporte: 'ver' } })).corpo.nome, 'Recepção 2');
  assert.equal((await post('perfil-apagar', { id: novo.corpo.id })).status, 200);
  assert.equal((await post('perfil-apagar', { id: novo.corpo.id })).status, 404);
  assert.equal((await post('perfil-apagar', { id: 'completo' })).status, 400);
}
test('perfis de acesso do Portal pelo CRM, com o Portal de verdade; só a diretoria, e tudo auditado', async (t) => {
  const portal = await subirPortal(t), crm = await subirCrm(t, portal.base), revisa = crm.empresas['Revisa Mais Consultoria'];
  portal.f.empresas.set(revisa, { ID: revisa, TITLE: 'Revisa Mais Consultoria', COMPANY_TYPE: 'PARTNER' });
  await perfisDoPortal((m, c, corpo) => (m === 'GET' ? crm.get(c) : crm.post(c, corpo)), revisa);
  for (const c of ['acesso', 'perfil', 'perfil-apagar']) assert.equal((await crm.post(`/api/perfis/portal/${c}`, {}, { usuario: 902 })).status, 403);
  assert.deepEqual([...new Set(crm.db.all("SELECT acao FROM auditoria WHERE acao LIKE 'portal.%'").map((l) => l.acao))].sort(), ['portal.acesso', 'portal.liberar', 'portal.perfil-apagar', 'portal.perfil-criar', 'portal.perfil-mudar']);
});
test('perfis de acesso do Portal no modo de exemplo: o Portal de mentira responde igual', async (t) => {
  const crm = await montar({ modulos: ['perfis'] }); t.after(() => crm.fechar());
  const demo = { demo: true }, d = (await crm.get('/api/perfis/portal', demo)).corpo;
  const livre = d.empresas.find((e) => !e.liberada);
  assert.ok(livre, JSON.stringify(d).slice(0, 300));
  await perfisDoPortal((m, c, corpo) => (m === 'GET' ? crm.get(c, demo) : crm.post(c, corpo, demo)), livre.id);
});
