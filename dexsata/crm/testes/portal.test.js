'use strict';
// "Acesso ao Portal" (aba #perfis/portal, rotas /api/perfis/portal…, cliente D.portal em crm/dominio/portal.js).
// Só a diretoria entra (perfil diretor em uso); sem DX_PORTAL_URL e DX_INTERNO_TOKEN, 503 sem derrubar o resto; o Portal
// dormindo e acordando (o gateway responde 502/503 "waking"); o que pode e o que não pode ser repetido; os erros do Portal
// repassados com a mensagem dele; o segredo nunca no registro nem na auditoria; e o modo de exemplo, com o Portal de mentira.
// A rede é simulada aqui (D.portal.rede.buscar). O caminho inteiro com o Portal de verdade está em portal-ponta.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const D = require('../dominio');

const URL_PORTAL = 'https://app-portal.exemplo.test';
const SEGREDO = 'segredo-do-crm-para-o-portal-com-mais-de-32-letras';
const DIRETOR = 901;
const rede = D.portal.rede;

async function cena(t, { config = true, ...opcoes } = {}) {
  const env = { url: process.env.DX_PORTAL_URL, token: process.env.DX_INTERNO_TOKEN };
  const original = { ...rede };
  if (config) { process.env.DX_PORTAL_URL = URL_PORTAL; process.env.DX_INTERNO_TOKEN = SEGREDO; } else { delete process.env.DX_PORTAL_URL; delete process.env.DX_INTERNO_TOKEN; }
  Object.assign(rede, { esperas: [5, 5, 5], totalMs: 400, tempoMs: 200, buscar: async () => { throw new Error('o teste não preparou a rede'); } });
  const a = await montar({ modulos: ['perfis'], ...opcoes });
  t.after(async () => {
    await a.fechar();
    Object.assign(rede, original);
    for (const [k, v] of [['DX_PORTAL_URL', env.url], ['DX_INTERNO_TOKEN', env.token]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  return a;
}
// Resposta HTTP de mentira (o que fetch devolve), com o corpo em texto.
const resp = (status, corpo, cabecalhos = {}) => ({
  status, ok: status >= 200 && status < 300, headers: new Headers(cabecalhos),
  text: async () => (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)),
});
const WAKING_HTML = '<!doctype html><html><body><h1>Application is waking up</h1><p>BH_SERVER_WAKING</p></body></html>';
// A rede responde, em ordem, o que a lista mandar (função: chamada com o pedido); guarda cada pedido.
function roteiro(lista) {
  const pedidos = [];
  rede.buscar = async (url, op) => {
    pedidos.push({ url, op, corpo: JSON.parse(op.body) });
    const proxima = lista.length > 1 ? lista.shift() : lista[0];
    return typeof proxima === 'function' ? proxima(url, op) : proxima;
  };
  return pedidos;
}
const LISTA = (extra = {}) => ({
  parceiras: [{ empresaId: 1, nome: 'Revisa Mais Consultoria', situacao: 'ativa', criadaEm: '2026-12-01T10:00:00.000Z' }],
  usuarios: [
    { id: 7, empresaId: 1, nome: 'Paula Prado', email: 'paula@revisa.test', papel: 'admin', ativo: true, criadoEm: '2026-12-01T10:00:00.000Z', comSenha: true, ultimoAcesso: '2026-12-10T10:00:00.000Z', convitePendente: false, conviteValidoAte: '' },
    { id: 8, empresaId: 1, nome: 'João Lima', email: 'joao@revisa.test', papel: 'usuario', ativo: true, criadoEm: '2026-12-02T10:00:00.000Z', comSenha: false, ultimoAcesso: '', convitePendente: true, conviteValidoAte: '2026-12-31T10:00:00.000Z' },
    { id: 9, empresaId: 1, nome: 'Bloqueada Silva', email: 'b@revisa.test', papel: 'usuario', ativo: false, criadoEm: '2026-12-02T10:00:00.000Z', comSenha: true, ultimoAcesso: '', convitePendente: false, conviteValidoAte: '' },
  ],
  ...extra,
});
const TOKEN = 'A'.repeat(43);
// Calado: o servidor registra cada 5xx; aqui eles são esperados. Devolve o que foi registrado, para conferir que o segredo não está lá.
async function registrado(fazer) {
  const original = { e: console.error, l: console.log, w: console.warn }, linhas = [];
  const pega = (...a) => linhas.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.detalhe || ''} ${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  console.error = pega; console.log = pega; console.warn = pega;
  try { return { r: await fazer(), linhas }; } finally { console.error = original.e; console.log = original.l; console.warn = original.w; }
}
const auditoria = (a) => a.db.all("SELECT acao, alvo, detalhe FROM auditoria WHERE acao LIKE 'portal.%' ORDER BY id");

test('só a diretoria: os outros perfis, quem "vê como" outro perfil e o administrador com outro perfil recebem 403, sem chamar o Portal', async (t) => {
  const a = await cena(t);
  const pedidos = roteiro([resp(200, LISTA())]);
  const posts = [['/api/perfis/portal/liberar', { empresaId: a.empresas['Revisa Mais Consultoria'], nome: 'Ana Souza', email: 'ana@x.test' }],
    ['/api/perfis/portal/convite', { usuarioId: 7 }], ['/api/perfis/portal/usuario', { usuarioId: 7, acao: 'bloquear' }], ['/api/perfis/portal/empresa', { empresaId: 1, acao: 'suspender' }]];
  for (const o of [{ usuario: 902 }, { usuario: 903 }, { usuario: 904 }, { usuario: 905 }, { usuario: 906 }, { usuario: 999 }, { usuario: DIRETOR, como: 'coord_tecnico' }, { usuario: 905, papel: 'ADMIN' }]) {
    assert.equal((await a.get('/api/perfis/portal', o)).status, 403, JSON.stringify(o));
    for (const [c, corpo] of posts) assert.equal((await a.post(c, corpo, o)).status, 403, `${c} ${JSON.stringify(o)}`);
  }
  assert.equal((await a.post('/api/perfis/portal/convite', { usuarioId: 7 }, { usuario: DIRETOR, semXDX: true })).status, 403, 'POST sem X-DX');
  assert.equal(pedidos.length, 0, 'nenhuma recusa chegou ao Portal');
  assert.equal(auditoria(a).length, 0);
  // o administrador do Bitrix24 sem perfil no CRM entra como diretoria
  assert.equal((await a.get('/api/perfis/portal', { usuario: 999, papel: 'ADMIN' })).status, 200);
});

test('sem DX_PORTAL_URL e DX_INTERNO_TOKEN (ou com segredo curto, ou endereço sem https): 503 "não configurada", e o resto da tela segue', async (t) => {
  const a = await cena(t, { config: false });
  roteiro([resp(200, LISTA())]);
  for (const [metodo, c, corpo] of [['GET', '/api/perfis/portal'], ['POST', '/api/perfis/portal/liberar', { empresaId: a.empresas['Revisa Mais Consultoria'], nome: 'Ana Souza', email: 'ana@x.test' }],
    ['POST', '/api/perfis/portal/convite', { usuarioId: 7 }], ['POST', '/api/perfis/portal/usuario', { usuarioId: 7, acao: 'bloquear' }], ['POST', '/api/perfis/portal/empresa', { empresaId: 1, acao: 'reativar' }]]) {
    const { r } = await registrado(() => (metodo === 'GET' ? a.get(c) : a.post(c, corpo)));
    assert.equal(r.status, 503, c); assert.equal(r.corpo.erro, 'Ligação com o Portal não configurada.', c);
  }
  assert.equal((await a.get('/api/perfis/painel?aba=colaboradores')).status, 200, 'as outras abas continuam');
  for (const [url, token] of [[URL_PORTAL, 'curto'], ['http://portal.exemplo.test', SEGREDO], ['https://user:senha@portal.exemplo.test', SEGREDO], ['nao-e-url', SEGREDO]]) {
    process.env.DX_PORTAL_URL = url; process.env.DX_INTERNO_TOKEN = token;
    assert.equal(D.portal.configurado(), false, `${url} / ${token.length}`);
    assert.equal((await registrado(() => a.get('/api/perfis/portal'))).r.status, 503);
  }
  process.env.DX_PORTAL_URL = `${URL_PORTAL}/`; process.env.DX_INTERNO_TOKEN = SEGREDO;
  assert.equal(D.portal.configurado(), true, 'barra no fim do endereço não atrapalha');
});

test('GET /api/perfis/portal: as parceiras do Bitrix24 (só id e nome) cruzadas com a lista do Portal; o segredo vai só em X-DX-Interno', async (t) => {
  const a = await cena(t);
  const revisa = a.empresas['Revisa Mais Consultoria'], credito = a.empresas['Crédito Justo Assessoria'];
  const cliente = a.f.empresa({ nome: 'Cliente Comum', tipo: 'CUSTOMER' });
  const lista = LISTA();
  lista.parceiras[0].empresaId = revisa;
  for (const u of lista.usuarios) u.empresaId = revisa;
  lista.parceiras.push({ empresaId: cliente, nome: 'Cliente Comum', situacao: 'suspensa' });
  lista.usuarios.push({ id: 10, empresaId: cliente, nome: 'Hostil <b>x</b>', email: 'Fora Do Padrao?@x.test', papel: 'admin', ativo: true, comSenha: true, criadoEm: 'lixo', ultimoAcesso: '', convitePendente: false, conviteValidoAte: '', senha: 'nunca', hash: 'nunca',
    doisPassos: 'sim', pedidoSenhaEm: '2026-01-01T10:00:00.000Z', totp_segredo: 'nunca' });
  lista.parceiras[0].exigeDoisPassos = true;
  lista.usuarios[0].doisPassos = true;
  const pedidos = roteiro([resp(200, lista)]);
  const r = await a.get('/api/perfis/portal');
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url, `${URL_PORTAL}/interno/usuarios`);
  assert.equal(pedidos[0].op.method, 'POST');
  assert.equal(pedidos[0].op.headers['X-DX-Interno'], SEGREDO);
  assert.ok(!('Authorization' in pedidos[0].op.headers) && !pedidos[0].url.includes(SEGREDO) && !pedidos[0].op.body.includes(SEGREDO));
  const d = r.corpo;
  assert.equal(d.exemplo, false); assert.equal(d.portal, URL_PORTAL); assert.deepEqual(d.bitrix, { ok: true });
  assert.deepEqual(d.empresas.map((e) => [e.id, e.nome, e.parceiro, e.liberada, e.situacao, e.usuarios]), [
    [cliente, 'Cliente Comum', false, true, 'suspensa', 1], [revisa, 'Revisa Mais Consultoria', true, true, 'ativa', 3], [credito, 'Crédito Justo Assessoria', true, false, '', 0],
  ]);
  assert.deepEqual(Object.keys(d.empresas[1]).sort(), ['exigeDoisPassos', 'id', 'liberada', 'nome', 'parceiro', 'situacao', 'usuarios'], 'da empresa do Bitrix24 só sai id e nome');
  assert.deepEqual(d.empresas.map((e) => e.exigeDoisPassos), [false, true, false], 'exigir dois passos vem do Portal (só true conta)');
  assert.deepEqual(d.usuarios.map((u) => [u.nome, u.situacao, u.empresaSituacao]), [
    ['Hostil <b>x</b>', 'ativo', 'suspensa'], ['Bloqueada Silva', 'bloqueado', 'ativa'], ['João Lima', 'aguardando', 'ativa'], ['Paula Prado', 'ativo', 'ativa'],
  ]);
  const hostil = d.usuarios[0];
  assert.equal(hostil.paraEmail, '', 'e-mail fora do padrão estrito não vai para mailto:');
  assert.equal(hostil.criadoEm, '', 'data fora do formato sai vazia');
  assert.ok(!('senha' in hostil) && !('hash' in hostil) && !('totp_segredo' in hostil), 'campo que não é da lista não passa');
  assert.equal(hostil.doisPassos, false, 'dois passos: só true conta'); assert.equal(hostil.pedidoSenhaEm, '2026-01-01T10:00:00.000Z');
  assert.equal(d.usuarios.find((u) => u.nome === 'Paula Prado').doisPassos, true);
  assert.deepEqual(d.resumo, { liberadas: 2, suspensas: 1, ativos: 2, aguardando: 1, bloqueados: 1, pedidosSenha: 1, doisPassos: 1 });

  // Bitrix24 fora do ar: a lista do Portal aparece do mesmo jeito, com o aviso
  a.f.falhar('crm.company.list', 5, 'erro');
  roteiro([resp(200, lista)]);
  const sem = (await registrado(() => a.get('/api/perfis/portal'))).r;
  assert.equal(sem.status, 200);
  assert.equal(sem.corpo.bitrix.ok, false);
  assert.equal(sem.corpo.usuarios.length, 4);
  assert.ok(sem.corpo.empresas.every((e) => e.liberada && e.parceiro === null));
});

test('Portal dormindo: o gateway responde "waking" (HTML ou JSON), o CRM espera e repete; acordou, responde. Sem acordar: 503 "acordando"', async (t) => {
  const a = await cena(t);
  let pedidos = roteiro([resp(503, WAKING_HTML), resp(502, { error: 'BH_SERVER_WAKING' }, { 'Retry-After': '0' }), resp(502, 'Bad Gateway'), resp(200, LISTA())]);
  let r = await a.get('/api/perfis/portal');
  assert.equal(r.status, 200);
  assert.equal(pedidos.length, 4, 'três vezes "acordando", a quarta respondeu');

  // nunca acorda: 503 com a mensagem, no prazo
  pedidos = roteiro([resp(503, WAKING_HTML)]);
  const inicio = Date.now();
  ({ r } = await registrado(() => a.get('/api/perfis/portal')));
  assert.equal(r.status, 503);
  assert.equal(r.corpo.erro, 'O Portal está acordando, tente de novo em 1 minuto.');
  assert.ok(pedidos.length > 2 && Date.now() - inicio < 2000, `repetiu ${pedidos.length} vezes, dentro do total`);

  // a liberação também é repetida quando é claramente o gateway (o pedido não chegou ao Portal: nada foi gravado)
  const revisa = a.empresas['Revisa Mais Consultoria'];
  pedidos = roteiro([resp(503, WAKING_HTML), resp(200, { id: 31, convite: TOKEN, validoAte: '2026-12-31T10:00:00.000Z' })]);
  r = await a.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Ana Souza', email: 'Ana@X.test' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(pedidos.length, 2);
  assert.deepEqual(pedidos[1].corpo, { empresaId: revisa, nome: 'Ana Souza', email: 'ana@x.test' });
  assert.equal(r.corpo.link, `${URL_PORTAL}/#convite=${TOKEN}`, 'o link no formato que o Portal abre');
  assert.equal(r.corpo.usuarioId, 31);
  pedidos = roteiro([resp(503, WAKING_HTML)]);
  ({ r } = await registrado(() => a.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Ana Souza', email: 'ana2@x.test' })));
  assert.equal(r.status, 503); assert.match(r.corpo.erro, /acordando/);
  // Retry-After maior que o que sobra do total: para logo, sem esperar à toa
  pedidos = roteiro([resp(503, WAKING_HTML, { 'Retry-After': '30' })]);
  ({ r } = await registrado(() => a.get('/api/perfis/portal')));
  assert.equal(r.status, 503); assert.equal(pedidos.length, 1);
});

test('gravação que pode ter chegado ao Portal não é repetida: tempo esgotado → 504, queda no meio → 502; conexão recusada repete', async (t) => {
  const a = await cena(t);
  const revisa = a.empresas['Revisa Mais Consultoria'];
  const corpo = { empresaId: revisa, nome: 'Ana Souza', email: 'ana@x.test' };
  const tempo = () => { const e = new DOMException('The operation was aborted due to timeout', 'TimeoutError'); throw e; };
  const queda = () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) }); };
  const recusada = () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) }); };
  let pedidos = roteiro([tempo, resp(200, { id: 1, convite: TOKEN })]);
  let { r } = await registrado(() => a.post('/api/perfis/portal/liberar', corpo));
  assert.equal(r.status, 504); assert.match(r.corpo.erro, /não respondeu a tempo.*Atualize a lista/);
  assert.equal(pedidos.length, 1, 'liberar: não repetiu');
  pedidos = roteiro([queda, resp(200, { id: 1, convite: TOKEN })]);
  ({ r } = await registrado(() => a.post('/api/perfis/portal/convite', { usuarioId: 7 })));
  assert.equal(r.status, 502); assert.equal(pedidos.length, 1, 'convite: não repetiu');
  pedidos = roteiro([recusada, resp(200, { id: 1, convite: TOKEN, validoAte: '2026-12-31T10:00:00.000Z' })]);
  ({ r } = await registrado(() => a.post('/api/perfis/portal/convite', { usuarioId: 7 })));
  assert.equal(r.status, 200); assert.equal(pedidos.length, 2, 'conexão recusada: o pedido nem saiu, repetiu');
  // leitura e mudança de situação (idempotentes) repetem depois de tempo esgotado
  pedidos = roteiro([tempo, resp(200, LISTA())]);
  assert.equal((await a.get('/api/perfis/portal')).status, 200); assert.equal(pedidos.length, 2);
  pedidos = roteiro([queda, resp(200, { ok: true, mudou: true })]);
  assert.equal((await a.post('/api/perfis/portal/usuario', { usuarioId: 7, acao: 'bloquear' })).status, 200); assert.equal(pedidos.length, 2);
  assert.equal(auditoria(a).filter((l) => l.acao === 'portal.liberar').length, 0, 'nada auditado como liberado');
});

test('erros do Portal repassados com a mensagem dele; recusa do segredo vira "confira a configuração"; o segredo nunca vai ao registro', async (t) => {
  const a = await cena(t);
  const revisa = a.empresas['Revisa Mais Consultoria'];
  const liberar = (email) => a.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: 'Ana Souza', email });
  roteiro([resp(409, { erro: 'Já existe um usuário com este e-mail nesta empresa.' })]);
  let r = await liberar('ana@x.test');
  assert.equal(r.status, 409); assert.equal(r.corpo.erro, 'Já existe um usuário com este e-mail nesta empresa.');
  roteiro([resp(400, { erro: 'Esta empresa não é do tipo Parceiro no Bitrix24. Mude o tipo da empresa para Parceiro e tente de novo.' })]);
  r = await liberar('ana@x.test');
  assert.equal(r.status, 400); assert.match(r.corpo.erro, /não é do tipo Parceiro/);
  roteiro([resp(409, { erro: 'O acesso desta empresa ao Portal está suspenso. Reative a empresa antes de liberar novos usuários.' })]);
  r = await liberar('ana@x.test');
  assert.equal(r.status, 409); assert.match(r.corpo.erro, /suspenso/);
  const casos = [[resp(404, { erro: 'Endereço não encontrado.' }), 502, /recusou a ligação do CRM. Confira DX_PORTAL_URL e DX_INTERNO_TOKEN/],
    [resp(429, { erro: 'Muitas tentativas. Tente de novo em instantes.' }), 503, /excesso de tentativas/],
    [resp(502, { erro: 'O Bitrix24 não respondeu.' }), 502, /O Bitrix24 não respondeu/],
    [resp(404, '<html>Not found</html>'), 502, /Confira DX_PORTAL_URL/],
    [resp(200, '<html>ok</html>'), 502, /não entendeu/],
    [resp(200, { id: 1, convite: 'curto demais' }), 502, /não entendeu/]];
  const { linhas } = await registrado(async () => {
    for (const [resposta, status, msg] of casos) {
      roteiro([resposta]);
      const x = await liberar('ana@x.test');
      assert.equal(x.status, status, JSON.stringify(x.corpo)); assert.match(x.corpo.erro, msg);
    }
  });
  assert.ok(linhas.length > 0, 'as falhas 5xx foram registradas');
  assert.ok(linhas.every((l) => !l.includes(SEGREDO)), 'o segredo não aparece no registro');
  assert.equal(auditoria(a).length, 0, 'nada auditado nas recusas');
});

test('validação no CRM antes do Portal: empresa que não é Parceiro, nome, e-mail, ação', async (t) => {
  const a = await cena(t);
  const pedidos = roteiro([resp(200, { id: 1, convite: TOKEN })]);
  const cliente = a.f.empresa({ nome: 'Cliente Comum', tipo: 'CUSTOMER' }), revisa = a.empresas['Revisa Mais Consultoria'];
  const casos = [
    [{ empresaId: cliente, nome: 'Ana Souza', email: 'ana@x.test' }, 400, 'Cliente Comum não é do tipo Parceiro no Bitrix24. Mude o tipo da empresa para Parceiro no Bitrix24 e tente de novo.'],
    [{ empresaId: 99999, nome: 'Ana Souza', email: 'ana@x.test' }, 404, 'Empresa não encontrada no Bitrix24.'],
    [{ empresaId: 'x', nome: 'Ana Souza', email: 'ana@x.test' }, 400, 'Empresa parceira inválido.'],
    [{ empresaId: revisa, nome: 'Ana', email: 'ana@x.test' }, 400, 'Nome completo: informe nome e sobrenome.'],
    [{ empresaId: revisa, nome: '', email: 'ana@x.test' }, 400, 'Nome completo: preencha.'],
    [{ empresaId: revisa, nome: 'Ana Souza', email: 'ana?cc=b@x.test' }, 400, 'E-mail: confira o endereço.'],
    [{ empresaId: revisa, nome: 'Ana Souza', email: '' }, 400, 'E-mail: preencha.'],
  ];
  for (const [corpo, status, erro] of casos) {
    const r = await a.post('/api/perfis/portal/liberar', corpo);
    assert.equal(r.status, status, JSON.stringify(corpo)); assert.equal(r.corpo.erro, erro);
  }
  for (const [c, corpo] of [['/api/perfis/portal/usuario', { usuarioId: 7, acao: 'apagar' }], ['/api/perfis/portal/empresa', { empresaId: 1, acao: 'encerrar' }], ['/api/perfis/portal/convite', { usuarioId: '0' }]]) {
    assert.equal((await a.post(c, corpo)).status, 400, c);
  }
  assert.equal(pedidos.length, 0, 'nada chegou ao Portal');
});

test('caminho feliz: liberar, convite, bloquear, reativar, suspender — auditados no CRM sem o link', async (t) => {
  const a = await cena(t);
  const revisa = a.empresas['Revisa Mais Consultoria'];
  let pedidos = roteiro([resp(200, { id: 31, convite: TOKEN, validoAte: '2026-12-31T10:00:00.000Z' })]);
  let r = await a.post('/api/perfis/portal/liberar', { empresaId: revisa, nome: '  Ana   Souza ', email: ' ANA@x.test ' });
  assert.deepEqual(r.corpo, { ok: true, usuarioId: 31, link: `${URL_PORTAL}/#convite=${TOKEN}`, validoAte: '2026-12-31T10:00:00.000Z', nome: 'Ana Souza', email: 'ana@x.test', paraEmail: 'ana@x.test', empresa: 'Revisa Mais Consultoria' });
  const outro = 'B'.repeat(43);
  pedidos = roteiro([resp(200, { id: 31, convite: outro, validoAte: '2026-12-31T11:00:00.000Z' })]);
  r = await a.post('/api/perfis/portal/convite', { usuarioId: '31' });
  assert.deepEqual(r.corpo, { ok: true, link: `${URL_PORTAL}/#convite=${outro}`, validoAte: '2026-12-31T11:00:00.000Z' });
  assert.deepEqual(pedidos[0].corpo, { usuarioId: 31 });
  pedidos = roteiro([resp(200, { ok: true, mudou: true }), resp(200, { ok: true, mudou: false }), resp(200, { ok: true, mudou: true }), resp(200, { ok: true, mudou: true })]);
  assert.deepEqual((await a.post('/api/perfis/portal/usuario', { usuarioId: 31, acao: 'bloquear' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/portal/usuario', { usuarioId: 31, acao: 'bloquear' })).corpo, { ok: true, mudou: false });
  assert.deepEqual((await a.post('/api/perfis/portal/usuario', { usuarioId: 31, acao: 'reativar' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/portal/empresa', { empresaId: revisa, acao: 'suspender' })).corpo, { ok: true, mudou: true });
  assert.deepEqual(pedidos.map((p) => [p.url.slice(URL_PORTAL.length), p.corpo]), [
    ['/interno/usuario/situacao', { usuarioId: 31, acao: 'bloquear' }], ['/interno/usuario/situacao', { usuarioId: 31, acao: 'bloquear' }],
    ['/interno/usuario/situacao', { usuarioId: 31, acao: 'reativar' }], ['/interno/situacao', { empresaId: revisa, situacao: 'suspensa' }],
  ]);
  const aud = auditoria(a);
  assert.deepEqual(aud.map((l) => `${l.acao} ${l.alvo}`), [`portal.liberar empresa:${revisa}`, 'portal.convite portal-usuario:31', 'portal.bloquear portal-usuario:31', 'portal.reativar portal-usuario:31', `portal.suspender-empresa empresa:${revisa}`]);
  assert.ok(aud.every((l) => !String(l.detalhe).includes(TOKEN) && !String(l.detalhe).includes(outro) && !String(l.detalhe).includes(SEGREDO)), 'nem o link nem o segredo na auditoria');
  assert.deepEqual(JSON.parse(aud[0].detalhe), { empresa: 'Revisa Mais Consultoria', nome: 'Ana Souza', email: 'ana@x.test', usuarioId: 31, perfil: 'admin' });
});

test('clique dobrado em "Liberar": uma liberação de cada vez por empresa — a segunda espera a primeira', async (t) => {
  const a = await cena(t);
  const revisa = a.empresas['Revisa Mais Consultoria'];
  const emails = new Set();
  let noAr = 0, pico = 0;
  rede.buscar = async (url, op) => {
    noAr++; pico = Math.max(pico, noAr);
    await new Promise((ok) => setTimeout(ok, 30));
    noAr--;
    const { email } = JSON.parse(op.body);
    if (emails.has(email)) return resp(409, { erro: 'Já existe um usuário com este e-mail nesta empresa.' });
    emails.add(email);
    return resp(200, { id: emails.size, convite: TOKEN });
  };
  const corpo = { empresaId: revisa, nome: 'Ana Souza', email: 'ana@x.test' };
  const [r1, r2] = await Promise.all([a.post('/api/perfis/portal/liberar', corpo), a.post('/api/perfis/portal/liberar', corpo)]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal(pico, 1, 'nunca duas ao mesmo tempo');
  assert.equal(auditoria(a).length, 1);
});

test('modo de exemplo: Portal de mentira em memória, sem rede, com as mesmas regras', async (t) => {
  let exemplo;
  const a = await cena(t, { config: false, demo: { criar: async (o) => (exemplo = await require('../demo').criar({ ...o, extensoes: ['perfis'] })) } });
  rede.buscar = async () => { throw new Error('o modo de exemplo não sai para a rede'); };
  const o = { usuario: DIRETOR, demo: true, persona: '901' };
  let r = await a.get('/api/perfis/portal', o);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const d = r.corpo;
  assert.equal(d.exemplo, true);
  assert.equal(d.resumo.liberadas, 3); assert.equal(d.resumo.suspensas, 1);
  assert.ok(d.resumo.ativos >= 2 && d.resumo.aguardando >= 1, JSON.stringify(d.resumo));
  const livre = d.empresas.find((e) => !e.liberada && e.parceiro);
  assert.ok(livre, 'há parceira do exemplo ainda sem acesso');
  r = await a.post('/api/perfis/portal/liberar', { empresaId: livre.id, nome: 'Teste Exemplo', email: 'teste@exemplo.test' }, o);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.match(r.corpo.link, /^https:\/\/portal-do-parceiro\.exemplo\.invalid\/#convite=[A-Za-z0-9_-]{40,}$/);
  assert.equal((await a.post('/api/perfis/portal/liberar', { empresaId: livre.id, nome: 'Outra Pessoa', email: 'teste@exemplo.test' }, o)).status, 409, 'e-mail repetido');
  const naoParceira = exemplo.f.empresa({ nome: 'Fornecedor Qualquer', tipo: 'SUPPLIER' });
  assert.equal((await a.post('/api/perfis/portal/liberar', { empresaId: naoParceira, nome: 'Ana Souza', email: 'a@b.test' }, o)).status, 400);
  const suspensa = d.empresas.find((e) => e.situacao === 'suspensa');
  assert.equal((await a.post('/api/perfis/portal/liberar', { empresaId: suspensa.id, nome: 'Ana Souza', email: 'a@b.test' }, o)).status, 409);
  const novo = (await a.get('/api/perfis/portal', o)).corpo.usuarios.find((u) => u.email === 'teste@exemplo.test');
  assert.equal(novo.situacao, 'aguardando');
  assert.equal((await a.post('/api/perfis/portal/usuario', { usuarioId: novo.id, acao: 'bloquear' }, o)).status, 200);
  assert.equal((await a.post('/api/perfis/portal/convite', { usuarioId: novo.id }, o)).status, 409, 'bloqueado não ganha convite');
  assert.equal((await a.post('/api/perfis/portal/empresa', { empresaId: suspensa.id, acao: 'reativar' }, o)).status, 200);
  assert.equal(exemplo.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao LIKE 'portal.%'").n, 3, 'auditado no banco do exemplo');
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao LIKE 'portal.%'").n, 0, 'nada no banco real');
  // no exemplo, persona que não é diretoria não entra
  assert.equal((await a.get('/api/perfis/portal', { ...o, persona: '905' })).status, 403);
});

test('acesso: exigir dois passos, tirar dois passos, nome e e-mail — validados no CRM, repassados ao Portal e auditados', async (t) => {
  const a = await cena(t);
  const revisa = a.empresas['Revisa Mais Consultoria'];
  let pedidos = roteiro([]);
  for (const [c, corpo, erro] of [
    ['/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: 'true' }, 'Exigir: escolha sim ou não.'],
    ['/api/perfis/portal/dois-passos-empresa', { empresaId: 'x', exigir: true }, 'Empresa inválido.'],
    ['/api/perfis/portal/dois-passos-usuario', { usuarioId: 0 }, null],
    ['/api/perfis/portal/nome', { usuarioId: 7, nome: 'Ana' }, 'Nome completo: informe nome e sobrenome.'],
    ['/api/perfis/portal/nome', { usuarioId: 7, nome: '' }, 'Nome completo: preencha.'],
    ['/api/perfis/portal/email', { usuarioId: 7, email: 'ana?cc=b@x.test' }, 'E-mail: confira o endereço.'],
    ['/api/perfis/portal/email', { usuarioId: 7 }, 'E-mail: preencha.'],
  ]) {
    const r = await a.post(c, corpo);
    assert.equal(r.status, 400, `${c} ${JSON.stringify(corpo)}`); if (erro) assert.equal(r.corpo.erro, erro);
  }
  for (const c of ['/api/perfis/portal/dois-passos-empresa', '/api/perfis/portal/dois-passos-usuario', '/api/perfis/portal/nome', '/api/perfis/portal/email']) {
    assert.equal((await a.post(c, { empresaId: revisa, exigir: true, usuarioId: 7, nome: 'Ana Souza', email: 'a@x.test' }, { usuario: 902 })).status, 403, `${c}: só a diretoria`);
  }
  assert.equal(pedidos.length, 0, 'nada chegou ao Portal');

  pedidos = roteiro([resp(200, { ok: true, mudou: true }), resp(200, { ok: true, mudou: false }), resp(200, { ok: true, mudou: true }), resp(200, { ok: true, mudou: true }),
    resp(200, { ok: true, mudou: true }), resp(409, { erro: 'Já existe um usuário com este e-mail nesta empresa.' })]);
  assert.deepEqual((await a.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: true })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/portal/dois-passos-empresa', { empresaId: revisa, exigir: true })).corpo, { ok: true, mudou: false });
  assert.deepEqual((await a.post('/api/perfis/portal/dois-passos-usuario', { usuarioId: '7' })).corpo, { ok: true, mudou: true });
  assert.deepEqual((await a.post('/api/perfis/portal/nome', { usuarioId: 7, nome: '  Paula   Prado Souza ' })).corpo, { ok: true, mudou: true, nome: 'Paula Prado Souza' });
  assert.deepEqual((await a.post('/api/perfis/portal/email', { usuarioId: 7, email: ' Paula@X.test ' })).corpo, { ok: true, mudou: true, email: 'paula@x.test' });
  const dup = await a.post('/api/perfis/portal/email', { usuarioId: 7, email: 'joao@revisa.test' });
  assert.equal(dup.status, 409); assert.equal(dup.corpo.erro, 'Já existe um usuário com este e-mail nesta empresa.');
  assert.deepEqual(pedidos.map((p) => [p.url.slice(URL_PORTAL.length), p.corpo]), [
    ['/interno/empresa/dois-passos', { empresaId: revisa, exigir: true }], ['/interno/empresa/dois-passos', { empresaId: revisa, exigir: true }],
    ['/interno/usuario/dois-passos', { usuarioId: 7 }], ['/interno/usuario/nome', { usuarioId: 7, nome: 'Paula Prado Souza' }],
    ['/interno/usuario/email', { usuarioId: 7, email: 'paula@x.test' }], ['/interno/usuario/email', { usuarioId: 7, email: 'joao@revisa.test' }],
  ]);
  assert.deepEqual(auditoria(a).map((l) => `${l.acao} ${l.alvo}`), [`portal.exigir-dois-passos empresa:${revisa}`, 'portal.desativar-dois-passos portal-usuario:7', 'portal.nome portal-usuario:7', 'portal.email portal-usuario:7'],
    'só o que mudou vai à auditoria');
});

test('modo de exemplo: pedido de nova senha, dois passos, nome e e-mail no Portal de mentira; o mesmo e-mail em outra parceira', async (t) => {
  let exemplo;
  const a = await cena(t, { config: false, demo: { criar: async (o) => (exemplo = await require('../demo').criar({ ...o, extensoes: ['perfis'] })) } });
  rede.buscar = async () => { throw new Error('o modo de exemplo não sai para a rede'); };
  const o = { usuario: DIRETOR, demo: true, persona: '901' };
  const d = (await a.get('/api/perfis/portal', o)).corpo;
  assert.equal(d.resumo.pedidosSenha, 1, 'o exemplo tem um pedido de nova senha em aberto');
  assert.equal(d.resumo.doisPassos, 1, 'e uma pessoa com os dois passos');
  const pediu = d.usuarios.find((u) => u.pedidoSenhaEm), comDp = d.usuarios.find((u) => u.doisPassos);
  const empresa = d.empresas.find((e) => e.liberada && e.situacao === 'ativa');
  assert.equal((await a.post('/api/perfis/portal/dois-passos-empresa', { empresaId: empresa.id, exigir: true }, o)).corpo.mudou, true);
  assert.equal((await a.post('/api/perfis/portal/dois-passos-usuario', { usuarioId: comDp.id }, o)).corpo.mudou, true);
  assert.equal((await a.post('/api/perfis/portal/dois-passos-usuario', { usuarioId: comDp.id }, o)).corpo.mudou, false);
  assert.equal((await a.post('/api/perfis/portal/nome', { usuarioId: pediu.id, nome: 'Camila Ferraz Lima' }, o)).corpo.mudou, true);
  assert.equal((await a.post('/api/perfis/portal/email', { usuarioId: pediu.id, email: comDp.email }, o)).status, 409, 'e-mail de outra pessoa da mesma empresa');
  const depois = (await a.get('/api/perfis/portal', o)).corpo;
  assert.equal(depois.empresas.find((e) => e.id === empresa.id).exigeDoisPassos, true);
  assert.equal(depois.usuarios.find((u) => u.id === pediu.id).nome, 'Camila Ferraz Lima');
  assert.equal(depois.resumo.doisPassos, 0);
  // o mesmo e-mail pode ter acesso em outra parceira (uma conta por empresa)
  const livre = depois.empresas.find((e) => !e.liberada && e.parceiro);
  const r = await a.post('/api/perfis/portal/liberar', { empresaId: livre.id, nome: comDp.nome, email: comDp.email }, o);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal((await a.get('/api/perfis/portal', o)).corpo.usuarios.filter((u) => u.email === comDp.email).length, 2, 'cada conta é uma linha');
  assert.equal(exemplo.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao IN ('portal.exigir-dois-passos', 'portal.desativar-dois-passos', 'portal.nome')").n, 3);
});

// ---------- materiais do Portal (a pasta DEXSATA/Materiais do portal do Drive) ----------
const IDS = require('../../bitrix/ids.json');
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const DOCX_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('modelo em Word')]);

test('materiais do Portal: a diretoria lista, envia (PDF ou Word), baixa e apaga — só o que está solto na pasta, e sem depender da ligação', async (t) => {
  const a = await cena(t, { config: false });
  const PASTA = IDS.drive['Materiais do portal'];
  const antigo = a.f.arquivo(PASTA, 'Guia da parceira.pdf', PDF_BYTES);
  const sub = a.f.pasta(PASTA, 'Rascunhos');
  const escondido = a.f.arquivo(sub, 'rascunho.pdf', PDF_BYTES);
  const deFora = a.f.arquivo(IDS.drive.Clientes, 'contrato de cliente.pdf', PDF_BYTES);
  const lista = async () => { const r = await a.get('/api/perfis/portal/materiais'); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo.itens; };
  assert.deepEqual((await lista()).map((m) => [m.id, m.nome, m.tamanho]), [[antigo, 'Guia da parceira.pdf', PDF_BYTES.length]], 'a subpasta e o que está nela ficam de fora');

  // quem não é a diretoria (nem "vendo como") não entra
  for (const usuario of [902, 903, 904, 905, 906, 999]) {
    assert.equal((await a.get('/api/perfis/portal/materiais', { usuario })).status, 403, String(usuario));
    assert.equal((await a.post('/api/perfis/portal/material-apagar', { id: antigo }, { usuario })).status, 403, String(usuario));
  }
  assert.equal((await a.get('/api/perfis/portal/materiais', { como: 'coord_tecnico' })).status, 403);

  // envio: PDF e Word conferidos pelo conteúdo; outra extensão, PDF falso e arquivo ausente → 400
  const enviar = (nome, bytes) => a.post('/api/perfis/portal/material-enviar', { arquivo: { nome, base64: bytes.toString('base64') } });
  for (const [nome, bytes] of [['planilha.xlsx', DOCX_BYTES], ['falso.pdf', Buffer.from('não é PDF')], ['modelo.docx', PDF_BYTES]]) assert.equal((await enviar(nome, bytes)).status, 400, nome);
  assert.equal((await a.post('/api/perfis/portal/material-enviar', {})).status, 400);
  const r1 = await enviar('Modelo de procuração.docx', DOCX_BYTES);
  assert.equal(r1.status, 200, JSON.stringify(r1.corpo));
  const r2 = await enviar('Guia da parceira.pdf', PDF_BYTES);
  assert.equal(r2.status, 200);
  assert.notEqual(r2.corpo.arquivo.nome, 'Guia da parceira.pdf', 'nome repetido: o Drive dá outro nome, não sobrescreve');
  assert.equal((await lista()).length, 3);
  const baixado = await a.get(`/api/perfis/portal/material?id=${r1.corpo.arquivo.id}`);
  assert.equal(baixado.status, 200);
  assert.ok(baixado.bytes.equals(DOCX_BYTES), 'o arquivo inteiro');

  // fora da pasta (subpasta ou outra pasta do Drive): nem baixa nem apaga
  for (const id of [escondido, deFora, 99999]) {
    assert.equal((await a.get(`/api/perfis/portal/material?id=${id}`)).status, 404, String(id));
    assert.equal((await a.post('/api/perfis/portal/material-apagar', { id })).status, 404, String(id));
  }
  for (const id of ['abc', 0, -1, [antigo]]) assert.equal((await a.post('/api/perfis/portal/material-apagar', { id })).status, 400, JSON.stringify(id));
  const apagado = await a.post('/api/perfis/portal/material-apagar', { id: antigo });
  assert.equal(apagado.status, 200);
  assert.deepEqual((await lista()).map((m) => m.id).includes(antigo), false);
  assert.equal((await a.post('/api/perfis/portal/material-apagar', { id: antigo })).status, 404, 'apagar de novo');
  const aud = a.db.all("SELECT acao, alvo FROM auditoria WHERE acao LIKE 'portal.material%' ORDER BY id");
  assert.deepEqual(aud.map((l) => l.acao), ['portal.material-enviar', 'portal.material-enviar', 'portal.material-apagar']);
  assert.equal(aud[2].alvo, `drive:${antigo}`);
});

test('selo do menu: pedidos de "esqueci minha senha", só para a diretoria; guardado, sem esperar o Portal lento e sem erro com ele fora', async (t) => {
  const relogio = { t: Date.parse('2026-12-14T15:00:00.000Z') };
  const a = await cena(t, { relogio: () => new Date(relogio.t) });
  const lista = LISTA(), selo = async (o) => { const r = await a.get('/api/selos', o); assert.equal(r.status, 200); return r.corpo.perfis || 0; };
  lista.usuarios[0].pedidoSenhaEm = '2026-12-14T10:00:00.000Z';
  lista.usuarios[2].pedidoSenhaEm = '2026-12-14T10:00:00.000Z';                 // bloqueada: não conta
  let responde = async () => resp(200, lista);
  const pedidos = roteiro([(...x) => responde(...x)]);
  for (const usuario of [902, 903, 905, 906]) assert.equal(await selo({ usuario }), 0);
  assert.equal(pedidos.length, 0, 'para os outros perfis o Portal nem é chamado');
  assert.equal(await selo(), 1); assert.equal(await selo(), 1);
  assert.equal(pedidos.length, 1, 'a segunda consulta usa o número guardado');
  // Portal fora: o selo mantém o último número e não insiste a cada consulta
  relogio.t += 6 * 60000; rede.totalMs = 60; rede.tempoMs = 30;
  responde = async () => { throw new Error('fora'); };
  await registrado(async () => { assert.equal(await selo(), 1); const n = pedidos.length; assert.equal(await selo(), 1); assert.equal(pedidos.length, n); });
  // Portal que demora: os selos saem sem esperar por ele
  relogio.t += 6 * 60000; rede.totalMs = 5000; rede.tempoMs = 4000;
  let soltar; const presa = new Promise((ok) => { soltar = ok; });
  responde = async () => { await presa; return resp(200, { ...lista, usuarios: [] }); };
  const inicio = Date.now();
  assert.equal(await selo(), 1);
  assert.ok(Date.now() - inicio < 2500, `demorou ${Date.now() - inicio} ms`);
  soltar(); await new Promise((ok) => setTimeout(ok, 30));
  assert.equal(await selo(), 0, 'a leitura que seguiu sozinha vale na consulta seguinte');
});
test('selo do menu sem a ligação com o Portal configurada: 0, sem chamar nada', async (t) => {
  const a = await cena(t, { config: false }), pedidos = roteiro([resp(200, LISTA())]);
  assert.equal((await a.get('/api/selos')).corpo.perfis || 0, 0);
  assert.equal(pedidos.length, 0);
});
