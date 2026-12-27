'use strict';
// Módulo "trabalhista" (crm/modulos/trabalhista.js): #trabalhista (casos do funil Trabalhista) e #trabalhista/<id>/<seção>
// (Pasta do cliente trabalhista, página 19). Quem entra em cada rota, o que cada perfil vê, a validação da entrada, o caminho
// feliz de cada ação conferido no Bitrix24 de mentira e no banco, cada recusa sem gravar nada, as regras do negócio
// (checklist no formato do Portal, prazo de protocolo, caso encerrado, acordo de quem é dono) e a conta de chamadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { montar, USUARIOS } = require('./apoio');
const R = require('../../lib/regras');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const HORA = 3600000;
const FUNIL = 'Trabalhista', CATEGORIA = 'Documentos do cliente';
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const ITENS = R.checklist('trabalhista').map((i) => i.item);
const CNJ = '0020417-18.2026.5.04.0004';
const dx = (c) => `UF_CRM_DX_${c}`;
const ha = (horas) => new Date(Date.parse(AGORA) - horas * HORA).toISOString();
const pdf = (texto = 'documento') => Buffer.from(`%PDF-1.4\n% ${texto}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`, 'latin1');
const PDF64 = pdf().toString('base64');

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['trabalhista'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  return a;
}
const parametro = (a, k, v) => a.db.run('INSERT OR REPLACE INTO config (k, v) VALUES (?, ?)', k, JSON.stringify(v));

// Checklist trabalhista como o Portal grava, com tudo enviado menos os itens em `faltam` (sem arquivo no Drive).
const checklistDe = (faltam = []) => JSON.stringify(Object.fromEntries(ITENS.filter((i) => !faltam.includes(i)).map((i) => [i, { situacao: 'enviado', arquivos: [], justificativa: '' }])));
let seq = 0;
// Um caso do funil Trabalhista; por padrão, a pasta acabou de chegar à Dra. Renata.
function caso(a, o = {}) {
  const { etapa = 'Pasta com a advogada', cliente = 'Marcos A. Silva', cpf, advogado = RENATA, comercial = COMERCIAL, faltam = [], ...campos } = o;
  const n = ++seq;
  return a.f.novo(FUNIL, etapa, {
    TITLE: `${cliente} — Reclamação trabalhista`, CONTACT_ID: a.f.contato({ nome: cliente, cpf: cpf || String(31000000000 + n), telefone: '51999990000' }),
    NUMERO: `TRB-2026-${String(n).padStart(4, '0')}`, DATE_CREATE: ha(300 - n), TESE: 'Trabalhista', ORIGEM: 'Lead de tráfego', CAMPANHA: 'Meta Ads · Rescisão',
    TIPOPED: ['Rescisão', 'FGTS'], VINCULO: 'Auxiliar de logística · CTPS assinada', PERIODO: '03/2023 a 10/2026', RECLAMADA: 'Transportes Alfa Ltda.',
    CHECKLIST: checklistDe(faltam), ...(advogado ? { ADVOGADO: String(advogado), ASSIGNED_BY_ID: advogado } : {}), ...(comercial ? { COMERCIAL: String(comercial) } : {}),
    ...campos,
  });
}
function conversa(a, casoId, o = {}) {
  const { estado = 'aguarda_humano', assumidaPor, mensagens = [['ia', 'Olá! Sou a Fernanda.', 3], ['cliente', 'Quero falar com a advogada', 2]] } = o;
  const quem = assumidaPor ? USUARIOS.find((u) => u.id === String(assumidaPor)) : null;
  const id = a.db.ins('ia_conversas', {
    caso_id: casoId, ia: 'fernanda', cliente: 'Marcos A. Silva', telefone: '5551999990000', estado, aguarda_desde: estado === 'aguarda_humano' ? ha(2) : null,
    assumida_por_id: quem ? quem.id : null, assumida_por_nome: quem ? quem.nome : null, assumida_em: quem ? ha(1) : null, atualizado_em: ha(1),
  });
  for (const [de, texto, horas] of mensagens) a.db.ins('ia_mensagens', { conversa_id: id, de, texto, quando: ha(horas) });
  return id;
}
const prazoDe = (a, casoId, advogado = RENATA) => a.db.ins('prazos', {
  caso_id: casoId, funil: FUNIL, cliente: 'Marcos A. Silva', tipo: 'Manifestação', nivel: 'N2', prioridade: 'P2', auto: 0, advogado_id: String(advogado),
  advogado_nome: USUARIOS.find((u) => u.id === String(advogado)).nome, inicio: HOJE, data_interna: '2026-12-18', data_fatal: '2026-12-22', status: 'aberto', criado_em: AGORA,
});
// Parcela no funil Faturas, ligada ao caso.
const parcela = (a, casoId, o = {}) => a.f.novo('Faturas', o.etapa || 'A vencer', {
  TITLE: `Parcela ${o.parcela || '1/2'}`, OPPORTUNITY: o.valor || 3000, CURRENCY_ID: 'BRL', FATTIPO: o.tipo || 'Parcela de acordo', CASO: casoId,
  PARCELA: o.parcela || '1/2', VENCE: o.vence || '2026-12-20', HONOR: 900,
});

// O que uma recusa (ou uma leitura) não pode mexer: o Bitrix24 de mentira e as tabelas que o módulo alcança.
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete|uploadfile|addsubfolder)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), arquivos: a.f.arquivos.size,
  eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao <> 'arquivo.baixado'").n,
  prazos: a.db.get('SELECT COUNT(*) AS n FROM prazos').n, mensagens: a.db.get('SELECT COUNT(*) AS n FROM ia_mensagens').n,
  conversas: a.db.all('SELECT id, estado, assumida_por_id FROM ia_conversas ORDER BY id'),
});
const bruto = (a, id) => a.f.negocios.get(id);
const etapaDe = (a, id) => bruto(a, id).STAGE_ID;
const checklistGravado = (a, id) => JSON.parse(bruto(a, id)[dx('CHECKLIST')] || '{}');
const eventosDe = (a, id) => a.db.all('SELECT tipo, titulo, texto, quem_id FROM eventos WHERE caso_id = ? ORDER BY id', id);
const auditoriaDe = (a, acao) => a.db.all('SELECT quem_id, alvo, detalhe FROM auditoria WHERE acao = ? ORDER BY id', acao);
const pastaDe = (a, id, usuario = RENATA) => a.get(`/api/trabalhista/pasta?id=${id}`, { usuario });

const GETS = (id) => [`/api/trabalhista/lista`, `/api/trabalhista/pasta?id=${id}`, `/api/trabalhista/doc?id=${id}&item=ctps&n=0`, `/api/trabalhista/docs-zip?id=${id}`, `/api/trabalhista/arquivo?id=${id}&arquivo=1`];
const POSTS = (id, conversaId = 1) => [
  ['/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 'Falta o extrato do FGTS atualizado.' } }],
  ['/api/trabalhista/qualificacao', { id, pedidos: ['Rescisão'], vinculo: 'Motorista · CTPS assinada', periodo: '01/2024 a 11/2026', reclamada: 'Outra Ltda.' }],
  ['/api/trabalhista/reuniao', { id, quando: '2026-12-20T14:30' }],
  ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: PDF64 } }],
  ['/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'nao_aplica', justificativa: 'Pediu demissão: não há termo de rescisão.' }],
  ['/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-12-18' }],
  ['/api/trabalhista/doc-remover', { id, item: 'holerites', n: 0, nome: '06 - holerite.pdf', total: 1 }],
  ['/api/trabalhista/ia-assumir', { id, conversa: conversaId }], ['/api/trabalhista/ia-devolver', { id, conversa: conversaId }],
  ['/api/trabalhista/ia-responder', { id, conversa: conversaId, texto: 'Bom dia!' }],
];

// ---------- quem entra ----------

test('as rotas declaram a regra do módulo "leads": ler para quem vê, mudar para quem edita; conversa da IA para quem vê', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/trabalhista/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  const ver = { modulo: 'leads', acao: 'ver' }, editar = { modulo: 'leads', acao: 'editar' };
  const esperado = {
    'GET /api/trabalhista/lista': ver, 'GET /api/trabalhista/pasta': ver, 'GET /api/trabalhista/doc': ver, 'GET /api/trabalhista/docs-zip': ver, 'GET /api/trabalhista/arquivo': ver,
    'POST /api/trabalhista/acao': editar, 'POST /api/trabalhista/qualificacao': editar, 'POST /api/trabalhista/reuniao': editar, 'POST /api/trabalhista/doc-enviar': editar,
    'POST /api/trabalhista/doc-remover': editar, 'POST /api/trabalhista/doc-situacao': editar, 'POST /api/trabalhista/prazo-novo': editar,
    'POST /api/trabalhista/ia-assumir': { modulo: 'leads', acao: 'ver' }, 'POST /api/trabalhista/ia-devolver': { modulo: 'leads', acao: 'ver' }, 'POST /api/trabalhista/ia-responder': { modulo: 'leads', acao: 'ver' },
  };
  assert.deepEqual(Object.keys(regras).sort(), Object.keys(esperado).sort());
  for (const [chave, regra] of Object.entries(esperado)) assert.deepEqual({ modulo: regras[chave].modulo, acao: regras[chave].acao || 'ver' }, regra, chave);
});

test('sem perfil no CRM e financeiro (sem acesso a leads) não entram em rota nenhuma, e nada é gravado', async (t) => {
  const a = await cena(t);
  const id = caso(a), c = conversa(a, id);
  const antes = foto(a);
  for (const usuario of [SEM_PERFIL, FINANCEIRO]) {
    for (const caminho of GETS(id)) assert.equal((await a.get(caminho, { usuario })).status, 403, `${usuario} ${caminho}`);
    for (const [caminho, corpo] of POSTS(id, c)) assert.equal((await a.post(caminho, corpo, { usuario })).status, 403, `${usuario} ${caminho}`);
  }
  assert.equal(foto(a), antes);
});

test('coordenação administrativa consulta a pasta, mas não muda nada nela', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const antes = foto(a);
  assert.equal((await a.get('/api/trabalhista/lista', { usuario: COORD_ADM })).status, 200);
  const p = await pastaDe(a, id, COORD_ADM);
  assert.equal(p.status, 200);
  assert.deepEqual(p.corpo.pode.acoes, []);
  assert.equal(p.corpo.pode.editar, false);
  for (const [caminho, corpo] of POSTS(id).filter(([c]) => !c.includes('/ia-'))) assert.equal((await a.post(caminho, corpo, { usuario: COORD_ADM })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

test('advogado só alcança os casos dele: a lista traz só os dele e o caso de outra advogada responde 404 em tudo, sem gravar', async (t) => {
  const a = await cena(t);
  const meu = caso(a, { cliente: 'Ana Renata Cliente' }), dela = caso(a, { cliente: 'Bruno Beatriz Cliente', advogado: BEATRIZ });
  const c = conversa(a, dela);
  const lista = await a.get('/api/trabalhista/lista', { usuario: RENATA });
  assert.equal(lista.status, 200);
  assert.equal(lista.corpo.proprios, true);
  assert.deepEqual(lista.corpo.casos.map((x) => x.id), [meu]);
  const antes = foto(a);
  for (const caminho of GETS(dela).slice(1)) assert.equal((await a.get(caminho, { usuario: RENATA })).status, 404, caminho);
  for (const [caminho, corpo] of POSTS(dela, c)) assert.equal((await a.post(caminho, corpo, { usuario: RENATA })).status, 404, caminho);
  assert.equal(foto(a), antes);
  // a diretoria e o comercial veem os dois
  for (const usuario of [DIRETOR, COMERCIAL]) assert.equal((await a.get('/api/trabalhista/lista', { usuario })).corpo.total, 2, String(usuario));
});

test('caso de outro funil não abre aqui (404), e POST sem o cabeçalho X-DX é recusado sem gravar', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const indicacao = a.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Outro — revisão', NUMERO: 'SOL-2026-0001', ADVOGADO: String(RENATA), COMPANY_ID: a.empresas['Revisa Mais Consultoria'] });
  assert.equal((await pastaDe(a, indicacao, DIRETOR)).status, 404);
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS(id)) assert.equal((await a.post(caminho, corpo, { usuario: RENATA, semXDX: true })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

// Cada rota com cada perfil (e sem perfil, e sem identidade), num caso da Dra. Renata com a Lúcia de comercial. Leitura: 200
// entra, 404 é a advogada que não é dona (não fica sabendo que o caso existe), 403 é barrado pela regra. POST com corpo vazio:
// 400 = entrou e a validação recusou, 403 = barrado. POST com corpo válido, cada um num caso novo: 200 = fez; 403 ou 404 =
// recusado sem gravar nada.
const QUEM = [DIRETOR, COORD_TEC, COORD_ADM, FINANCEIRO, BEATRIZ, COMERCIAL, RENATA, SEM_PERFIL];
const porPerfil = (...linha) => Object.fromEntries(QUEM.map((u, i) => [u, linha[i]]));

test('tabela: cada rota de leitura com cada perfil, sem perfil e sem identidade; POST vazio; método trocado não acha rota; nada é gravado', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps'] });
  conversa(a, id);
  assert.equal((await a.post('/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: PDF64 } }, { usuario: RENATA })).status, 200);
  const proto = a.f.arquivo(a.f.pasta(Number(bruto(a, id)[dx('PASTA')]), 'Protocolos'), 'protocolo.pdf', pdf('protocolo'));
  const DO_CASO = porPerfil(200, 200, 200, 403, 404, 200, 200, 403);
  const LER = {
    '/api/trabalhista/lista': porPerfil(200, 200, 200, 403, 200, 200, 200, 403),
    [`/api/trabalhista/pasta?id=${id}`]: DO_CASO,
    [`/api/trabalhista/doc?id=${id}&item=ctps&n=0`]: DO_CASO,
    [`/api/trabalhista/docs-zip?id=${id}`]: DO_CASO,
    [`/api/trabalhista/arquivo?id=${id}&arquivo=${proto}`]: DO_CASO,
  };
  const antes = foto(a);
  for (const [caminho, esperado] of Object.entries(LER)) {
    for (const usuario of QUEM) assert.equal((await a.get(caminho, { usuario })).status, esperado[usuario], `GET ${caminho} como ${usuario}`);
    assert.equal((await a.get(caminho, { usuario: null })).status, 401, `GET ${caminho} sem identidade`);
    assert.ok([404, 405].includes((await a.post(caminho.split('?')[0], {}, { usuario: DIRETOR })).status), `POST ${caminho}`);
  }
  // a advogada que não é dona entra na lista, mas a lista dela não tem o caso
  assert.deepEqual((await a.get('/api/trabalhista/lista', { usuario: BEATRIZ })).corpo.casos, []);
  const EDITAR = porPerfil(400, 400, 403, 403, 400, 400, 400, 403), VER = porPerfil(400, 400, 400, 403, 400, 400, 400, 403);
  for (const [caminho] of POSTS(id)) {
    const esperado = caminho.includes('/ia-') ? VER : EDITAR;
    for (const usuario of QUEM) assert.equal((await a.post(caminho, {}, { usuario })).status, esperado[usuario], `POST ${caminho} vazio como ${usuario}`);
    assert.equal((await a.post(caminho, {}, { usuario: null })).status, 401, `POST ${caminho} sem identidade`);
    assert.ok([404, 405].includes((await a.get(caminho, { usuario: DIRETOR })).status), `GET ${caminho}`);
  }
  assert.equal(foto(a), antes, 'nenhuma leitura e nenhuma recusa gravou nada');
});

test('tabela: cada POST com corpo válido, perfil a perfil, num caso novo — quem pode faz; quem não pode é recusado sem gravar', async (t) => {
  const a = await cena(t);
  const PASTA = porPerfil(200, 200, 403, 403, 404, 200, 200, 403), CONVERSA = porPerfil(200, 200, 200, 403, 404, 200, 200, 403);
  const ESPERADO = {
    '/api/trabalhista/acao': porPerfil(200, 200, 403, 403, 404, 403, 200, 403),            // transições: advogado do caso, coordenação técnica, diretoria
    '/api/trabalhista/qualificacao': PASTA, '/api/trabalhista/reuniao': PASTA, '/api/trabalhista/doc-enviar': PASTA, '/api/trabalhista/doc-situacao': PASTA,
    '/api/trabalhista/prazo-novo': porPerfil(200, 200, 403, 403, 404, 403, 200, 403),      // prazos: o comercial só vê
    '/api/trabalhista/ia-assumir': CONVERSA, '/api/trabalhista/ia-devolver': CONVERSA, '/api/trabalhista/ia-responder': CONVERSA,
  };
  for (const [caminho, esperado] of Object.entries(ESPERADO)) {
    for (const usuario of QUEM) {
      const id = caso(a);
      // devolver e responder: a conversa já está com quem pede
      const c = conversa(a, id, caminho.endsWith('ia-assumir') ? {} : { estado: 'humano', assumidaPor: usuario });
      const corpo = POSTS(id, c).find(([x]) => x === caminho)[1];
      const antes = foto(a);
      const r = await a.post(caminho, corpo, { usuario });
      assert.equal(r.status, esperado[usuario], `POST ${caminho} como ${usuario}: ${JSON.stringify(r.corpo)}`);
      if (r.status !== 200) assert.equal(foto(a), antes, `POST ${caminho} como ${usuario}: a recusa não gravou nada`);
    }
  }
});

test('nada da pasta trabalhista vai para a parceira: cada ação deixa no Bitrix24 só a cópia interna do histórico', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps'] }), c = conversa(a, id);
  const ordem = ['qualificacao', 'reuniao', 'doc-enviar', 'doc-situacao', 'prazo-novo', 'ia-assumir', 'ia-responder', 'ia-devolver', 'acao'];
  for (const nome of ordem) {
    const [caminho, corpo] = POSTS(id, c).find(([x]) => x === `/api/trabalhista/${nome}`);
    const r = await a.post(caminho, corpo, { usuario: RENATA });
    assert.equal(r.status, 200, `${caminho}: ${JSON.stringify(r.corpo)}`);
  }
  const textos = [...a.f.comentarios.values()].filter((x) => x.ENTITY_ID === id).map((x) => x.COMMENT);
  // a conversa da IA fica no banco do CRM (histórico do caso), sem cópia na linha do tempo do Bitrix24
  assert.deepEqual(textos.map((x) => x.split('\n')[0]), ['Dados da qualificação atualizados', 'Reunião marcada', 'Documento anexado', 'Documento marcado como "não se aplica"', 'Prazo criado', 'Pasta devolvida ao comercial']
    .map((x) => `[CRM DEXSATA · interno] ${x}`));
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao = 'historico.paraParceira'").n, 0);
});

// ---------- validação ----------

test('entrada inválida volta 400 com a mensagem do campo, antes de qualquer gravação', async (t) => {
  const a = await cena(t);
  const id = caso(a), c = conversa(a, id);
  prazoDe(a, id);
  const antes = foto(a);
  const gets = ['/api/trabalhista/pasta?id=abc', '/api/trabalhista/pasta?id=0', '/api/trabalhista/pasta?id=-3', '/api/trabalhista/pasta?id=1e3', '/api/trabalhista/pasta',
    '/api/trabalhista/lista?etapa=Inventada', `/api/trabalhista/lista?busca=${'x'.repeat(81)}`, `/api/trabalhista/doc?id=${id}&item=inventado&n=0`, `/api/trabalhista/doc?id=${id}&item=ctps&n=x`,
    `/api/trabalhista/arquivo?id=${id}&arquivo=abc`];
  for (const caminho of gets) assert.equal((await a.get(caminho, { usuario: RENATA })).status, 400, caminho);
  const posts = [
    ['/api/trabalhista/acao', { id: 'x', acao: 'devolver-comercial', dados: { motivo: 'Falta o extrato do FGTS.' } }, 'Caso'],
    ['/api/trabalhista/acao', { id, acao: 'qualificar', dados: {} }, 'Ação'],
    ['/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 12345678901 } }, 'inválidos'],
    ['/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 'curto' } }, 'Motivo'],
    ['/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: { limite: '2026-02-30' } }, 'Limite'],
    ['/api/trabalhista/acao', { id, acao: 'protocolar', dados: { processo: '123', tribunal: 'TRT4' } }, ''],
    ['/api/trabalhista/acao', { id, acao: 'movimentar', dados: { fase: 'Fase inventada' } }, 'Fase'],
    ['/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: 'sim', motivo: 'Acordo homologado em audiência.' } }, 'Resultado'],
    ['/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: false, resultado: 'Acordo', motivo: 'Acordo homologado em audiência.' } }, 'Resultado'],
    ['/api/trabalhista/qualificacao', { id, pedidos: 'Rescisão' }, 'Tipos de pedido'],
    ['/api/trabalhista/qualificacao', { id, pedidos: ['Pedido inventado'] }, 'Tipos de pedido'],
    ['/api/trabalhista/qualificacao', { id, pedidos: [], vinculo: 'x'.repeat(161) }, 'Vínculo'],
    ['/api/trabalhista/qualificacao', { id, pedidos: [], reclamada: { nome: 'x' } }, 'Reclamada'],
    ['/api/trabalhista/reuniao', { id, quando: '2026-12-20' }, 'Reunião'],
    ['/api/trabalhista/reuniao', { id, quando: '2026-12-20T25:00' }, 'Reunião'],
    ['/api/trabalhista/doc-enviar', { id, item: 'inventado', arquivo: { nome: 'a.pdf', base64: PDF64 } }, 'Documento'],
    ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.txt', base64: Buffer.from('texto').toString('base64') } }, ''],
    ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: Buffer.from('não é PDF').toString('base64') } }, ''],
    ['/api/trabalhista/doc-situacao', { id, item: 'ctps', situacao: 'enviado' }, 'Situação'],
    ['/api/trabalhista/doc-situacao', { id, item: 'ctps', situacao: 'nao_aplica', justificativa: 'curta' }, 'Justificativa'],
    ['/api/trabalhista/prazo-novo', { id, tipo: 'Inventado', dataInterna: '2026-12-18' }, 'Tipo'],
    ['/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-13-01' }, 'Data interna'],
    ['/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-12-18', prioridade: 'P9' }, 'Prioridade'],
    ['/api/trabalhista/ia-responder', { id, conversa: c, texto: '   ' }, 'Resposta'],
    ['/api/trabalhista/ia-assumir', { id, conversa: 'abc' }, 'Conversa'],
  ];
  for (const [caminho, corpo, trecho] of posts) {
    const r = await a.post(caminho, corpo, { usuario: RENATA });
    assert.equal(r.status, 400, `${caminho} ${JSON.stringify(corpo).slice(0, 90)}`);
    assert.ok(String(r.corpo.erro).includes(trecho), `${caminho}: ${r.corpo.erro}`);
  }
  assert.equal(foto(a), antes);
});

test('entrada estranha: id em lista, objeto, negativo, com expoente ou comprido demais; opção fora da lista; texto gigante; base64 inválido; PDF acima de 10 MB — recusa sem gravar', async (t) => {
  const a = await cena(t);
  const id = caso(a), c = conversa(a, id);
  const antes = foto(a);
  const MOTIVO = 'Falta o extrato do FGTS atualizado.';
  const gets = [`/api/trabalhista/pasta?id=${'9'.repeat(16)}`, '/api/trabalhista/pasta?id=%20', '/api/trabalhista/lista?etapa=__proto__', `/api/trabalhista/doc?id=${id}&item=ctps&n=1000`,
    `/api/trabalhista/doc?id=${id}&item=ctps&n=-1`, `/api/trabalhista/doc?id=${id}&item=__proto__&n=0`, `/api/trabalhista/arquivo?id=${id}&arquivo=-1`, `/api/trabalhista/arquivo?id=${id}`,
    `/api/trabalhista/docs-zip?id=${id}.5`];
  for (const caminho of gets) assert.equal((await a.get(caminho, { usuario: RENATA })).status, 400, caminho);
  const posts = [
    ...[[id], { id }, -id, 1.5, '1e3', 1e21, '9'.repeat(16), '', null, true].map((v) => ['/api/trabalhista/acao', { id: v, acao: 'devolver-comercial', dados: { motivo: MOTIVO } }, 'Caso']),
    ['/api/trabalhista/acao', { id, acao: ['devolver-comercial'], dados: { motivo: MOTIVO } }, 'Ação'],
    ['/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: [MOTIVO] }, 'Motivo'],
    ['/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 'x'.repeat(1001) } }, 'Motivo'],
    ['/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: [MOTIVO] } }, 'inválidos'],
    ['/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: { limite: ['2026-12-21'] } }, 'Limite'],
    ['/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: { limite: '2026-12-21T10:00' } }, 'Limite'],
    ['/api/trabalhista/acao', { id, acao: 'movimentar', dados: { fase: ['Audiência inicial'] } }, 'Fase'],
    ['/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: true, resultado: 'Sem êxito', motivo: 'Acordo homologado em audiência.' } }, 'Resultado'],
    ['/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: true, resultado: { nome: 'Acordo' }, motivo: 'Acordo homologado em audiência.' } }, 'Resultado'],
    ['/api/trabalhista/qualificacao', { id, pedidos: [{ nome: 'Rescisão' }] }, 'Tipos de pedido'],
    ['/api/trabalhista/qualificacao', { id, pedidos: Array(11).fill('Rescisão') }, 'Tipos de pedido'],
    ['/api/trabalhista/qualificacao', { id, pedidos: { 0: 'Rescisão', length: 1 } }, 'Tipos de pedido'],
    ['/api/trabalhista/qualificacao', { id, pedidos: [], periodo: 'x'.repeat(61) }, 'Período'],
    ['/api/trabalhista/qualificacao', { id, pedidos: [], reclamada: 'x'.repeat(100000) }, 'Reclamada'],
    ['/api/trabalhista/reuniao', { id, quando: '2026-02-30T10:00' }, 'Reunião'],
    ['/api/trabalhista/reuniao', { id, quando: ['2026-12-20T14:30'] }, 'Reunião'],
    ['/api/trabalhista/reuniao', { id, quando: '2026-12-20T14:30:00Z' }, 'Reunião'],
    ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: '%%% não é base64 %%%' } }, 'PDF'],
    ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: `${PDF64}*` } }, 'PDF'],
    ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: 'ctps.pdf' }, 'PDF'],
    ['/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: ['ctps.pdf'], base64: PDF64 } }, 'PDF'],
    ['/api/trabalhista/doc-enviar', { id, item: '__proto__', arquivo: { nome: 'a.pdf', base64: PDF64 } }, 'Documento'],
    ['/api/trabalhista/doc-enviar', { id, item: 'toString', arquivo: { nome: 'a.pdf', base64: PDF64 } }, 'Documento'],
    ['/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: ['nao_aplica'], justificativa: 'Pediu demissão: não há termo.' }, 'Situação'],
    ['/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'nao_aplica', justificativa: 'x'.repeat(501) }, 'Justificativa'],
    ['/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'nao_aplica', justificativa: `${'\u202E'.repeat(20)}curta` }, 'Justificativa'],
    ['/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-02-29' }, 'Data interna'],
    ['/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-12-18', advogadoId: -905 }, 'Advogado'],
    ['/api/trabalhista/prazo-novo', { id, tipo: '__proto__', dataInterna: '2026-12-18' }, 'Tipo'],
    ['/api/trabalhista/ia-responder', { id, conversa: c, texto: 'x'.repeat(4001) }, 'Resposta'],
    ['/api/trabalhista/ia-responder', { id, conversa: c, texto: ['Bom dia'] }, 'Resposta'],
    ['/api/trabalhista/ia-assumir', { id, conversa: [c] }, 'Conversa'],
  ];
  for (const [caminho, corpo, trecho] of posts) {
    const r = await a.post(caminho, corpo, { usuario: RENATA });
    assert.equal(r.status, 400, `${caminho} ${JSON.stringify(corpo).slice(0, 90)}`);
    assert.ok(String(r.corpo.erro).includes(trecho), `${caminho}: ${r.corpo.erro}`);
  }
  // "__proto__" no corpo: o servidor descarta a chave (os dados chegam vazios) e nenhum objeto do processo ganha "motivo"
  const cru = await a.post('/api/trabalhista/acao', `{"id":${id},"acao":"devolver-comercial","dados":{"__proto__":{"motivo":"${MOTIVO}"}}}`, { usuario: RENATA });
  assert.equal(cru.status, 400);
  assert.match(cru.corpo.erro, /Motivo/);
  assert.equal(({}).motivo, undefined);
  // PDF acima de 10 MB: 413 com o limite; acima do teto do corpo, o servidor recusa antes de ler
  const grande = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
  grande.write('%PDF-1.4\n');
  const r413 = await a.post('/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'grande.pdf', base64: grande.toString('base64') } }, { usuario: RENATA });
  assert.equal(r413.status, 413);
  assert.match(r413.corpo.erro, /10 MB/);
  const enorme = Buffer.alloc(11 * 1024 * 1024, 0x20);
  enorme.write('%PDF-1.4\n');
  assert.equal((await a.post('/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'enorme.pdf', base64: enorme.toString('base64') } }, { usuario: RENATA })).status, 413);
  assert.equal(foto(a), antes);
});

test('o que se digita perde as marcas de direção (U+202E e afins) antes de ir para o Bitrix24, para o checklist e para o histórico', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const r = await a.post('/api/trabalhista/qualificacao', { id, pedidos: ['FGTS'], vinculo: 'Motorista\u202E · CTPS assinada', periodo: '01/2024\u2066 a 11/2026\u2069', reclamada: '\u202BViação Sul Ltda.\u202C' }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const q = (await pastaDe(a, id)).corpo.caso.trab;
  assert.deepEqual([q.vinculo, q.periodo, q.reclamada], ['Motorista · CTPS assinada', '01/2024 a 11/2026', 'Viação Sul Ltda.']);
  const s = await a.post('/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'nao_aplica', justificativa: 'Pediu demissão:\u202E não há termo de rescisão.' }, { usuario: RENATA });
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  assert.equal(checklistGravado(a, id).rescisao.justificativa, 'Pediu demissão: não há termo de rescisão.');
  const MARCAS = /[\u202A-\u202E\u2066-\u2069]/;
  assert.ok(eventosDe(a, id).every((e) => !MARCAS.test(`${e.titulo}${e.texto}`)), 'o histórico também sai sem as marcas');
  assert.ok(Object.values(bruto(a, id)).every((v) => typeof v !== 'string' || !MARCAS.test(v)), 'nenhum campo do negócio guarda marca de direção');
  assert.equal((await a.get(`/api/trabalhista/lista?busca=${encodeURIComponent('Marcos\u202E')}`, { usuario: RENATA })).corpo.filtro.busca, 'Marcos');
});

// ---------- leitura ----------

test('a pasta traz numa chamada o que a página 19 mostra: caso, etiquetas, checklist sem id de arquivo, conversa, histórico e o que cada perfil pode', async (t) => {
  const a = await cena(t);
  const id = caso(a, { cliente: 'Marcos Antônio Silva', cpf: '52998224725', CONTASSEM: ha(24 * 4), CONTENVEM: ha(24 * 5), REUNIAOEM: ha(24 * 3) });
  conversa(a, id, { estado: 'encerrada' });
  a.db.ins('eventos', { caso_id: id, quando: ha(30), quem_id: String(COMERCIAL), quem_nome: 'Lúcia Andrade', tipo: 'cliente', titulo: 'Contrato assinado digitalmente', texto: '' });
  const r = await pastaDe(a, id);
  assert.equal(r.status, 200);
  const p = r.corpo;
  assert.equal(p.caso.cliente, 'Marcos Antônio Silva');
  assert.equal(p.caso.cpfMascarado, '***.982.247-**');
  assert.equal(p.caso.etapa, 'Pasta com a advogada');
  assert.equal(p.caso.fase, 'Pendente de distribuição');
  assert.deepEqual(p.caso.trab.pedidos, ['Rescisão', 'FGTS']);
  assert.equal(p.caso.trab.reclamada, 'Transportes Alfa Ltda.');
  assert.deepEqual(p.pode.acoes.sort(), ['conferir-iniciar', 'devolver-comercial', 'protocolar']);
  assert.equal(p.pode.editar, true);
  assert.equal(p.pode.novoPrazo, true);
  assert.equal(p.pode.escolherAdvogado, false);
  assert.equal(p.parametros.diasProtocoloTrab, null, 'sem o parâmetro definido, a tela pede a data limite');
  assert.equal(p.checklist.length, 9);
  assert.deepEqual(p.docs, { total: 9, resolvidos: 9 });
  assert.ok(p.checklist.every((i) => i.arquivos.every((x) => !('id' in x))), 'o id do arquivo no Drive não vai ao navegador');
  assert.equal(p.conversa.estado, 'encerrada');
  assert.equal(p.conversa.mensagens.length, 2);
  assert.equal(p.conversa.pode.assumir, false);
  assert.match(p.conversa.motivo, /encerrou/);
  assert.equal(p.historico[p.historico.length - 1].titulo, 'Contrato assinado digitalmente');
  assert.ok(p.historico.some((h) => h.titulo === 'Contrato assinado'), 'o que está nos campos do caso também conta a história');
  assert.deepEqual(p.prazos, []);
  assert.deepEqual(p.opcoes.pedidos, ['Rescisão', 'Horas extras', 'FGTS', 'Insalubridade', 'Assédio', 'Vínculo sem registro', 'Outro']);
  assert.deepEqual(p.opcoes.fases, Object.values(R.FASES_TRAB));
  // o comercial vê, mas as ações da pasta são da advogada; não cria prazo (prazos: ver)
  const com = (await pastaDe(a, id, COMERCIAL)).corpo;
  assert.deepEqual(com.pode.acoes, []);
  assert.equal(com.pode.novoPrazo, false);
  assert.equal(com.pode.acervo, false);
  // a coordenação técnica escolhe para quem é o prazo
  const coord = (await pastaDe(a, id, COORD_TEC)).corpo;
  assert.equal(coord.pode.escolherAdvogado, true);
  assert.ok(coord.opcoes.advogados.some((x) => x.id === String(RENATA)));
});

test('a lista filtra por etapa e busca sem acento por nome, número, reclamada ou pelos dígitos do CPF, na ordem do funil', async (t) => {
  const a = await cena(t);
  const marcos = caso(a, { cliente: 'Marcos Antônio Silva', cpf: '52998224725' });
  const julia = caso(a, { cliente: 'Júlia Prates', etapa: 'Protocolada · processo ativo', RECLAMADA: 'Frigorífico Boa Vista Ltda.', FASEDET: 'Audiência inicial' });
  const lead = caso(a, { cliente: 'Carla Nunes', etapa: 'Novo lead', advogado: null });
  const ids = async (q) => (await a.get(`/api/trabalhista/lista${q}`, { usuario: COMERCIAL })).corpo.casos.map((c) => c.id);
  assert.deepEqual(await ids(''), [lead, marcos, julia], 'na ordem das etapas do funil');
  assert.deepEqual(await ids(`?busca=${encodeURIComponent('antonio')}`), [marcos]);
  assert.deepEqual(await ids(`?busca=${encodeURIComponent('FRIGORIFICO')}`), [julia]);
  assert.deepEqual(await ids('?busca=982.247'), [marcos]);
  assert.deepEqual(await ids(`?etapa=${encodeURIComponent('Protocolada · processo ativo')}`), [julia]);
  const r = (await a.get('/api/trabalhista/lista?busca=silva', { usuario: COMERCIAL })).corpo;
  assert.equal(r.total, 3);
  assert.equal(r.encontrados, 1);
  assert.equal(r.etapas.find((e) => e.nome === 'Pasta com a advogada').total, 1);
  const linha = (await a.get('/api/trabalhista/lista', { usuario: COMERCIAL })).corpo.casos.find((c) => c.id === julia);
  assert.equal(linha.fase, 'Audiência inicial');
  assert.deepEqual(linha.docs, { total: 9, resolvidos: 9 });
});

// O Bitrix24 devolve do negócio mais novo para o mais antigo e a leitura para em 3.000: os casos em andamento são lidos à parte
// dos encerrados (desqualificados se acumulam), e a lista diz quando uma das leituras bateu no teto.
test('lista: o caso em andamento mais antigo que os 3.000 encerrados mais novos continua na lista e na busca; no teto, a lista avisa', async (t) => {
  const a = await cena(t);
  const original = console.error;
  console.error = () => {};                        // o cliente do Bitrix24 registra o corte da lista: aqui ele é esperado
  t.after(() => { console.error = original; });
  const antigo = caso(a, { cliente: 'Pessoa Antiga da Costa', etapa: 'Novo lead', advogado: null });
  const lista = async (q = '') => { const r = await a.get(`/api/trabalhista/lista${q}`, { usuario: DIRETOR }); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
  assert.equal((await lista()).cortado, false);
  for (let i = 0; i < 3001; i++) a.f.novo(FUNIL, 'Desqualificado', { TITLE: `Lead ${i} — Reclamação trabalhista` });
  const achou = await lista(`?busca=${encodeURIComponent('pessoa antiga')}`);
  assert.deepEqual([achou.encontrados, achou.casos.map((c) => c.id), achou.cortado], [1, [antigo], true]);
  const tudo = await lista();
  assert.equal(tudo.casos[0].id, antigo, 'na ordem do funil, o lead em andamento vem antes dos desqualificados');
  assert.deepEqual([tudo.total, tudo.cortado], [3001, true]);
});

// ---------- transições da página ----------

test('"Devolver ao comercial": a pasta volta a Documentos pendentes e o motivo fica no histórico; o comercial não faz isso', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const antes = foto(a);
  const recusa = await a.post('/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 'Falta o extrato do FGTS atualizado.' } }, { usuario: COMERCIAL });
  assert.equal(recusa.status, 403);
  assert.equal(foto(a), antes);
  const r = await a.post('/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 'Falta o extrato do FGTS atualizado.' } }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Documentos pendentes');
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Documentos pendentes'));
  assert.deepEqual(eventosDe(a, id).map((e) => [e.titulo, e.texto, e.quem_id]), [['Pasta devolvida ao comercial', 'Falta o extrato do FGTS atualizado.', String(RENATA)]]);
  // fora de "Pasta com a advogada" a ação não existe mais
  const depois = foto(a);
  assert.equal((await a.post('/api/trabalhista/acao', { id, acao: 'devolver-comercial', dados: { motivo: 'Falta o extrato do FGTS atualizado.' } }, { usuario: RENATA })).status, 409);
  assert.equal(foto(a), depois);
});

test('"Conferir e iniciar prazo de protocolo" sem o parâmetro definido: pede a data limite e cria o prazo da petição inicial', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const antes = foto(a);
  for (const dados of [{}, { limite: '2026-12-10' }]) {
    const r = await a.post('/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados }, { usuario: RENATA });
    assert.equal(r.status, 400, JSON.stringify(dados));
    assert.match(r.corpo.erro, /Limite de protocolo/);
  }
  assert.equal(foto(a), antes);
  const r = await a.post('/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: { limite: '2026-12-21' } }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Pasta com a advogada');
  assert.equal(bruto(a, id)[dx('LIMPROT')].slice(0, 10), '2026-12-21');
  assert.ok(bruto(a, id)[dx('ACEITEEM')]);
  const prazos = a.db.all('SELECT tipo, funil, advogado_id, data_interna FROM prazos WHERE caso_id = ?', id);
  assert.deepEqual(prazos, [{ tipo: 'Petição inicial', funil: FUNIL, advogado_id: String(RENATA), data_interna: '2026-12-21' }]);
  assert.ok(eventosDe(a, id).some((e) => e.titulo === 'Pasta conferida e aceita'));
  const p = (await pastaDe(a, id)).corpo;
  assert.ok(!p.pode.acoes.includes('conferir-iniciar'), 'conferida uma vez, o botão sai');
  assert.equal(p.caso.limiteProtocolo, '2026-12-21');
  assert.equal(p.prazos.length, 1);
  const depois = foto(a);
  assert.equal((await a.post('/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: { limite: '2026-12-22' } }, { usuario: RENATA })).status, 409);
  assert.equal(foto(a), depois);
});

test('"Conferir e iniciar" com o parâmetro definido: o limite é o de Parâmetros, em dias úteis, e a pasta já mostra a data', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  parametro(a, 'dias_protocolo_trab', 5);
  const esperado = R.somaUteis(HOJE, 5);
  const p = (await pastaDe(a, id)).corpo;
  assert.equal(p.parametros.diasProtocoloTrab, 5);
  assert.equal(p.parametros.limiteCalculado, esperado);
  const r = await a.post('/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: {} }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(bruto(a, id)[dx('LIMPROT')].slice(0, 10), esperado);
});

test('virada do dia em Brasília: às 23h30 de segunda (já terça em UTC), "hoje" é segunda — no limite calculado, no limite digitado e no prazo', async (t) => {
  const a = await cena(t, { relogio: () => new Date('2026-12-15T02:30:00.000Z') });
  const comParametro = caso(a), semParametro = caso(a);
  parametro(a, 'dias_protocolo_trab', 1);
  assert.equal((await pastaDe(a, comParametro)).corpo.parametros.limiteCalculado, '2026-12-15', 'um dia útil depois de segunda, 14/12');
  let r = await a.post('/api/trabalhista/acao', { id: comParametro, acao: 'conferir-iniciar', dados: {} }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(bruto(a, comParametro)[dx('LIMPROT')].slice(0, 10), '2026-12-15');
  // sem o parâmetro, o limite digitado pode ser hoje (segunda, em Brasília), mesmo já sendo terça em UTC
  a.db.run("DELETE FROM config WHERE k = 'dias_protocolo_trab'");
  r = await a.post('/api/trabalhista/acao', { id: semParametro, acao: 'conferir-iniciar', dados: { limite: '2026-12-14' } }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(a.db.get('SELECT data_interna, inicio FROM prazos WHERE caso_id = ?', semParametro).data_interna, '2026-12-14');
});

test('protocolar, movimentar a fase e encerrar com acordo: cada passo grava no Bitrix24 e no histórico; o caso encerrado não aceita mudança', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const passo = async (acao, dados) => {
    const r = await a.post('/api/trabalhista/acao', { id, acao, dados }, { usuario: RENATA });
    assert.equal(r.status, 200, `${acao}: ${JSON.stringify(r.corpo)}`);
    return r.corpo;
  };
  assert.equal((await passo('protocolar', { processo: CNJ.replace(/\D/g, ''), tribunal: '4ª Vara do Trabalho de Porto Alegre · TRT4' })).etapa, 'Protocolada · processo ativo');
  assert.equal(bruto(a, id)[dx('PROCESSO')], CNJ);
  assert.equal(bruto(a, id)[dx('FASEDET')], 'Distribuído');
  await passo('movimentar', { fase: 'Audiência inicial', detalhe: 'Audiência marcada para 10/02.' });
  assert.equal(bruto(a, id)[dx('FASEDET')], 'Audiência inicial');
  assert.equal((await pastaDe(a, id)).corpo.caso.fase, 'Audiência inicial');
  const semAcordo = await a.post('/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: true, resultado: 'Acordo', motivo: 'Acordo homologado em audiência.' } }, { usuario: RENATA });
  assert.equal(semAcordo.status, 409);
  assert.match(semAcordo.corpo.erro, /Registre antes em Acordos e repasses/);
  // vale também a parcela lançada sem o valor no caso; a cancelada não conta
  const parcela = a.f.novo('Faturas', 'Cancelada', { TITLE: 'Parcela 1/1', OPPORTUNITY: 5000, FATTIPO: 'Parcela de acordo', CASO: id, PARCELA: '1/1', VENCE: '2027-01-10' });
  assert.equal((await a.post('/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: true, resultado: 'Acordo', motivo: 'Acordo homologado em audiência.' } }, { usuario: RENATA })).status, 409);
  bruto(a, parcela).STAGE_ID = a.f.etapa('Faturas', 'A vencer');
  assert.equal((await passo('encerrar', { exito: true, resultado: 'Acordo', motivo: 'Acordo homologado em audiência.' })).etapa, 'Encerrada com êxito ou acordo');
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Encerrada com êxito ou acordo'));
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Petição inicial protocolada', 'Fase do processo: Audiência inicial', 'Caso encerrado: acordo']);
  // encerrado: pasta só de leitura, e cada mudança recusada sem gravar
  const p = (await pastaDe(a, id)).corpo;
  assert.equal(p.pode.editar, false);
  assert.deepEqual(p.pode.acoes, []);
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS(id).slice(1, 6)) assert.equal((await a.post(caminho, corpo, { usuario: RENATA })).status, 409, caminho);
  assert.equal(foto(a), antes);
});

test('encerrar sem êxito vai para "Encerrada sem êxito"', async (t) => {
  const a = await cena(t);
  const id = caso(a, { etapa: 'Protocolada · processo ativo', PROCESSO: CNJ, FASEDET: 'Sentenciado' });
  const r = await a.post('/api/trabalhista/acao', { id, acao: 'encerrar', dados: { exito: false, motivo: 'Improcedência transitada em julgado.' } }, { usuario: COORD_TEC });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(etapaDe(a, id), a.f.etapa(FUNIL, 'Encerrada sem êxito'));
  assert.equal((await pastaDe(a, id, COORD_TEC)).corpo.caso.resultado, 'Sem êxito');
});

// ---------- qualificação e reunião ----------

test('qualificação à mão: grava pedidos, vínculo, período e reclamada no Bitrix24 e registra no histórico; sem mudança, não grava', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const corpo = { id, pedidos: ['Horas extras', 'Assédio', 'Horas extras'], vinculo: '  Motorista · CTPS   assinada ', periodo: '01/2024 a 11/2026', reclamada: 'Viação Sul Ltda.' };
  const r = await a.post('/api/trabalhista/qualificacao', corpo, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.mudou, true);
  const c = (await pastaDe(a, id)).corpo.caso.trab;
  assert.deepEqual(c.pedidos, ['Horas extras', 'Assédio']);
  assert.equal(c.vinculo, 'Motorista · CTPS assinada');
  assert.equal(c.periodo, '01/2024 a 11/2026');
  assert.equal(c.reclamada, 'Viação Sul Ltda.');
  const ev = eventosDe(a, id);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].titulo, 'Dados da qualificação atualizados');
  assert.equal(ev[0].tipo, 'cliente');
  assert.match(ev[0].texto, /Reclamada: Viação Sul Ltda\./);
  assert.equal(auditoriaDe(a, 'trabalhista.qualificacao').length, 1);
  const antes = foto(a);
  const igual = await a.post('/api/trabalhista/qualificacao', { ...corpo, vinculo: 'Motorista · CTPS assinada', pedidos: ['Horas extras', 'Assédio'] }, { usuario: RENATA });
  assert.equal(igual.corpo.mudou, false);
  assert.equal(foto(a), antes);
});

test('reunião: o dia e a hora digitados valem em Brasília; marcar e remarcar ficam no histórico', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  assert.equal((await a.post('/api/trabalhista/reuniao', { id, quando: '2026-12-20T14:30' }, { usuario: COMERCIAL })).status, 200);
  assert.equal(Date.parse((await pastaDe(a, id)).corpo.caso.trab.reuniaoEm), Date.parse('2026-12-20T14:30:00-03:00'));
  assert.equal((await a.post('/api/trabalhista/reuniao', { id, quando: '2026-12-22T09:00' }, { usuario: COMERCIAL })).status, 200);
  assert.deepEqual(eventosDe(a, id).map((e) => [e.titulo, e.texto]), [['Reunião marcada', '20/12/2026 às 14:30'], ['Reunião remarcada', '22/12/2026 às 09:00']]);
  assert.equal(auditoriaDe(a, 'trabalhista.reuniao').length, 2);
});

// ---------- documentos ----------

test('anexar ao checklist: o PDF vai para "Documentos do cliente" e o item é gravado no mesmo JSON do Portal (um item troca, vários acumulam)', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps', 'holerites'] });
  const enviar = (item, nome, texto) => a.post('/api/trabalhista/doc-enviar', { id, item, arquivo: { nome, base64: pdf(texto).toString('base64') } }, { usuario: RENATA });
  let r = await enviar('ctps', 'CTPS digital.pdf', 'ctps 1');
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const ck = checklistGravado(a, id);
  assert.deepEqual(Object.keys(ck.ctps).sort(), ['arquivos', 'justificativa', 'situacao']);
  assert.equal(ck.ctps.situacao, 'enviado');
  assert.equal(ck.ctps.justificativa, '');
  assert.equal(ck.ctps.arquivos.length, 1);
  assert.deepEqual(Object.keys(ck.ctps.arquivos[0]).sort(), ['em', 'id', 'nome', 'tamanho']);
  const guardado = a.f.arquivos.get(ck.ctps.arquivos[0].id);
  assert.equal(guardado.NAME, '03 - CTPS digital.pdf', 'nome com o número do item, como o Portal grava');
  assert.equal(a.f.pastas.get(Number(guardado.PARENT_ID)).NAME, CATEGORIA);
  assert.equal(Number(a.f.pastas.get(Number(guardado.PARENT_ID)).PARENT_ID), Number(bruto(a, id)[dx('PASTA')]));
  assert.ok(ck.rg_cpf, 'os outros itens continuam como estavam');
  // item de um arquivo só: o novo PDF toma o lugar; holerites acumulam
  r = await enviar('ctps', 'CTPS nova.pdf', 'ctps 2');
  assert.equal(checklistGravado(a, id).ctps.arquivos.length, 1);
  assert.equal(checklistGravado(a, id).ctps.arquivos[0].nome, '03 - CTPS nova.pdf');
  await enviar('holerites', 'holerite 1.pdf', 'h1');
  await enviar('holerites', 'holerite 2.pdf', 'h2');
  assert.deepEqual(checklistGravado(a, id).holerites.arquivos.map((x) => x.nome), ['06 - holerite 1.pdf', '06 - holerite 2.pdf']);
  assert.deepEqual((await pastaDe(a, id)).corpo.docs, { total: 9, resolvidos: 9 });
  assert.equal(eventosDe(a, id).filter((e) => e.titulo === 'Documento anexado').length, 4);
  assert.equal(auditoriaDe(a, 'trabalhista.checklist').length, 4);
});

test('item com vários arquivos tem teto: passou dele, a recusa é explícita e nada é gravado', async (t) => {
  const a = await cena(t);
  const cheio = { holerites: { situacao: 'enviado', arquivos: Array.from({ length: 36 }, (_, k) => ({ id: 900000 + k, nome: `06 - holerite ${k}.pdf`, tamanho: 10, em: ha(5) })), justificativa: '' } };
  const id = caso(a, { CHECKLIST: JSON.stringify(cheio) });
  const antes = foto(a);
  const r = await a.post('/api/trabalhista/doc-enviar', { id, item: 'holerites', arquivo: { nome: 'mais um.pdf', base64: PDF64 } }, { usuario: RENATA });
  assert.equal(r.status, 409);
  assert.match(r.corpo.erro, /36 arquivos/);
  assert.equal(foto(a), antes);
});

test('"não se aplica" exige justificativa e tira os arquivos do item; "desfazer" volta a pendente; item enviado não volta a pendente', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const r = await a.post('/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'nao_aplica', justificativa: 'Pediu demissão: não há termo de rescisão.' }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(checklistGravado(a, id).rescisao, { situacao: 'nao_aplica', arquivos: [], justificativa: 'Pediu demissão: não há termo de rescisão.' });
  const antes = foto(a);
  assert.equal((await a.post('/api/trabalhista/doc-situacao', { id, item: 'ctps', situacao: 'pendente' }, { usuario: RENATA })).status, 409);
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'pendente' }, { usuario: RENATA })).status, 200);
  assert.equal(checklistGravado(a, id).rescisao, undefined, 'pendente não fica gravado, como no Portal');
  assert.deepEqual((await pastaDe(a, id)).corpo.docs, { total: 9, resolvidos: 8 });
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Documento marcado como "não se aplica"', 'Documento voltou a pendente']);
});

test('baixar: o PDF do item, todos num .zip e outro arquivo da pasta, sempre conferindo o caso; arquivo de outro caso é 404', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps', 'holerites'] }), outro = caso(a, { faltam: ['ctps'] });
  const conteudos = { ctps: pdf('ctps'), h1: pdf('holerite 1'), h2: pdf('holerite 2') };
  const enviar = (casoId, item, nome, bytes) => a.post('/api/trabalhista/doc-enviar', { id: casoId, item, arquivo: { nome, base64: bytes.toString('base64') } }, { usuario: RENATA });
  await enviar(id, 'ctps', 'ctps.pdf', conteudos.ctps);
  await enviar(id, 'holerites', 'holerite.pdf', conteudos.h1);
  await enviar(id, 'holerites', 'holerite.pdf', conteudos.h2);
  await enviar(outro, 'ctps', 'ctps do outro.pdf', pdf('outro'));
  const antes = foto(a);
  const um = await a.get(`/api/trabalhista/doc?id=${id}&item=holerites&n=1`, { usuario: RENATA });
  assert.equal(um.status, 200);
  assert.match(um.cabecalhos['content-type'], /application\/pdf/);
  assert.deepEqual(um.bytes, conteudos.h2);
  assert.equal((await a.get(`/api/trabalhista/doc?id=${id}&item=holerites&n=2`, { usuario: RENATA })).status, 404);
  assert.equal((await a.get(`/api/trabalhista/doc?id=${id}&item=rg_cpf&n=0`, { usuario: RENATA })).status, 404, 'item sem arquivo no Drive');
  // .zip com os três PDFs, nomes únicos e o conteúdo íntegro (CRC conferido)
  const z = await a.get(`/api/trabalhista/docs-zip?id=${id}`, { usuario: RENATA });
  assert.equal(z.status, 200);
  assert.match(z.cabecalhos['content-type'], /application\/zip/);
  const entradas = lerZip(z.bytes);
  assert.equal(entradas.length, 3);
  assert.equal(new Set(entradas.map((e) => e.nome)).size, 3);
  assert.ok(entradas.every((e) => e.crcOk));
  assert.deepEqual(entradas.map((e) => e.dados.toString('latin1')).sort(), [conteudos.ctps, conteudos.h1, conteudos.h2].map((b) => b.toString('latin1')).sort());
  // outro arquivo: o da pasta do caso desce; o de outro caso, não
  const arqOutro = checklistGravado(a, outro).ctps.arquivos[0].id;
  assert.equal((await a.get(`/api/trabalhista/arquivo?id=${id}&arquivo=${arqOutro}`, { usuario: RENATA })).status, 404);
  const proto = a.f.arquivo(a.f.pasta(Number(bruto(a, id)[dx('PASTA')]), 'Protocolos'), 'protocolo.pdf', pdf('protocolo'));
  const p = (await pastaDe(a, id)).corpo;
  assert.deepEqual(p.outrosArquivos.map((g) => [g.categoria, g.arquivos.map((x) => x.nome)]), [['Protocolos', ['protocolo.pdf']]]);
  const baixado = await a.get(`/api/trabalhista/arquivo?id=${id}&arquivo=${proto}`, { usuario: RENATA });
  assert.equal(baixado.status, 200);
  assert.deepEqual(baixado.bytes, pdf('protocolo'));
  assert.equal(escritas(a), JSON.parse(antes).bitrix, 'baixar não grava nada');
});

test('"Baixar todos" sem nenhum PDF anexado responde 404 com a explicação', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const r = await a.get(`/api/trabalhista/docs-zip?id=${id}`, { usuario: RENATA });
  assert.equal(r.status, 404);
  assert.match(r.corpo.erro, /Nenhum documento/);
});

test('"Baixar todos": no .zip, o nome longo guarda a extensão, o repetido é numerado, a marca de direção sai, e vale a data e a hora de Brasília', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps', 'holerites', 'rescisao'] });
  const env = await a.post('/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: PDF64 } }, { usuario: RENATA });
  assert.equal(env.status, 200, JSON.stringify(env.corpo));
  // como o Portal grava: arquivos com o nome que o cliente deu, na pasta "Documentos do cliente" do caso
  const lista = checklistGravado(a, id), pasta = Number(a.f.arquivos.get(lista.ctps.arquivos[0].id).PARENT_ID);
  const longo = `${'Carteira de trabalho digital, todas as páginas '.repeat(3)}assinada.pdf`;
  const conteudos = { 'Holerite.pdf': pdf('holerite 1'), 'HOLERITE.pdf': pdf('holerite 2'), [longo]: pdf('ctps longa'), 'Rescisão\u202Efdp.exe': pdf('rescisão') };
  const no = (nome) => ({ id: a.f.arquivo(pasta, nome, conteudos[nome]), nome });
  lista.ctps.arquivos.push(no(longo));
  lista.holerites = { situacao: 'enviado', arquivos: [no('Holerite.pdf'), no('HOLERITE.pdf')], justificativa: '' };
  lista.rescisao = { situacao: 'enviado', arquivos: [no('Rescisão\u202Efdp.exe')], justificativa: '' };
  bruto(a, id)[dx('CHECKLIST')] = JSON.stringify(lista);
  const z = await a.get(`/api/trabalhista/docs-zip?id=${id}`, { usuario: RENATA });
  assert.equal(z.status, 200, JSON.stringify(z.corpo));
  const entradas = lerZip(z.bytes), porNome = Object.fromEntries(entradas.map((e) => [e.nome, e]));
  assert.equal(entradas.length, 5);
  const daCtps = entradas.find((e) => e.nome.startsWith('Carteira de trabalho digital'));
  assert.ok(daCtps && daCtps.nome.endsWith('.pdf') && daCtps.nome.length <= 120, `nome longo encurtado sem perder o .pdf: ${daCtps && daCtps.nome}`);
  assert.ok(porNome['Holerite.pdf'] && porNome['HOLERITE (2).pdf'], `o repetido (sem diferenciar maiúsculas) é numerado: ${entradas.map((e) => e.nome).join(' | ')}`);
  assert.ok(porNome['Rescisãofdp.exe'], 'a marca de direção que disfarçaria a extensão sai: o nome mostra o .exe que ele é');
  const esperados = [[daCtps, conteudos[longo]], [porNome['Holerite.pdf'], conteudos['Holerite.pdf']], [porNome['HOLERITE (2).pdf'], conteudos['HOLERITE.pdf']], [porNome['Rescisãofdp.exe'], conteudos['Rescisão\u202Efdp.exe']]];
  for (const [e, bytes] of esperados) assert.deepEqual(e.dados, bytes, e.nome);
  // 15h UTC = 12h em Brasília, em 14/12/2026, no cabeçalho de cada arquivo e no diretório central
  const hora = 12 << 11, data = ((2026 - 1980) << 9) | (12 << 5) | 14;
  for (const e of entradas) {
    assert.ok(e.crcOk && e.utf8, e.nome);
    assert.deepEqual([e.hora, e.data, e.horaCentral, e.dataCentral], [hora, data, hora, data], e.nome);
  }
});

test('arquivos: o checklist que aponta para um arquivo de outro caso não desce (404, nem no .zip); outro arquivo da pasta sai com o tipo da extensão, e HTML ou SVG nunca saem como página', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps'] }), outro = caso(a, { faltam: ['ctps'] });
  for (const c of [id, outro]) assert.equal((await a.post('/api/trabalhista/doc-enviar', { id: c, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: PDF64 } }, { usuario: RENATA })).status, 200);
  const lista = checklistGravado(a, id);
  lista.holerites = { situacao: 'enviado', arquivos: [checklistGravado(a, outro).ctps.arquivos[0]], justificativa: '' };
  bruto(a, id)[dx('CHECKLIST')] = JSON.stringify(lista);
  const pasta = a.f.pasta(Number(bruto(a, id)[dx('PASTA')]), 'Protocolos');
  const TIPOS = {
    'protocolo.pdf': 'application/pdf', 'foto da CTPS.jpg': 'image/jpeg', 'planilha de cálculo.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'página.html': 'application/octet-stream', 'desenho.svg': 'application/octet-stream', 'sem extensão': 'application/octet-stream',
  };
  const ids = Object.fromEntries(Object.keys(TIPOS).map((nome) => [nome, a.f.arquivo(pasta, nome, Buffer.from('<html><script>alert(1)</script></html>'))]));
  const antes = foto(a);
  assert.equal((await a.get(`/api/trabalhista/doc?id=${id}&item=holerites&n=0`, { usuario: RENATA })).status, 404);
  assert.equal((await a.get(`/api/trabalhista/docs-zip?id=${id}`, { usuario: RENATA })).status, 404);
  assert.equal((await a.get(`/api/trabalhista/doc?id=${id}&item=ctps&n=0`, { usuario: RENATA })).status, 200, 'o arquivo do próprio caso continua descendo');
  for (const [nome, tipo] of Object.entries(TIPOS)) {
    const r = await a.get(`/api/trabalhista/arquivo?id=${id}&arquivo=${ids[nome]}`, { usuario: RENATA });
    assert.equal(r.status, 200, nome);
    assert.equal(r.cabecalhos['content-type'].split(';')[0], tipo, nome);
    assert.match(r.cabecalhos['content-disposition'], /^attachment;/, nome);
    assert.equal(r.cabecalhos['x-content-type-options'], 'nosniff', nome);
  }
  assert.equal(foto(a), antes);
});

// ---------- robustez ----------

test('o Bitrix24 cai no meio do anexo: sem o envio, nada muda; com o PDF já na pasta, a pessoa lê o que houve e o checklist e a auditoria ficam como estavam; de novo, dá certo', async (t) => {
  const a = await cena(t);
  const original = console.error;
  console.error = () => {};                        // a falha do Bitrix24 é registrada no log: aqui ela é esperada
  t.after(() => { console.error = original; });
  const id = caso(a, { faltam: ['ctps'] });
  const nome = R.checklist('trabalhista').find((i) => i.item === 'ctps').nome;
  const enviar = () => a.post('/api/trabalhista/doc-enviar', { id, item: 'ctps', arquivo: { nome: 'ctps.pdf', base64: PDF64 } }, { usuario: RENATA });
  const arquivosNoDrive = () => [...a.f.arquivos.values()].map((x) => x.NAME).sort();
  a.f.falhar('disk.folder.uploadfile', 1);
  let r = await enviar();
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.deepEqual([checklistGravado(a, id).ctps, auditoriaDe(a, 'trabalhista.checklist').length, arquivosNoDrive()], [undefined, 0, []]);
  // o PDF subiu e a gravação do checklist falhou: a mensagem diz onde o PDF está e que o item não mudou
  a.f.falhar('crm.deal.update', 1);
  r = await enviar();
  assert.equal(r.status, 502, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /foi guardado na pasta do caso/);
  assert.ok(r.corpo.erro.includes(`"${nome}" continua como estava`), r.corpo.erro);
  assert.equal(checklistGravado(a, id).ctps, undefined);
  assert.equal(auditoriaDe(a, 'trabalhista.checklist').length, 0, 'a auditoria não registra o que não foi gravado');
  const p = (await pastaDe(a, id)).corpo;
  assert.equal(p.checklist.find((i) => i.item === 'ctps').situacao, 'pendente');
  assert.deepEqual(p.outrosArquivos.map((g) => [g.categoria, g.arquivos.map((x) => x.nome)]), [[CATEGORIA, ['03 - ctps.pdf']]], 'o PDF aparece em "Outros arquivos da pasta"');
  r = await enviar();
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(checklistGravado(a, id).ctps.arquivos.length, 1);
  assert.equal(auditoriaDe(a, 'trabalhista.checklist').length, 1);
});

test('o Bitrix24 cai ao gravar a qualificação, a reunião ou o "não se aplica": nada vai para o histórico nem para a auditoria', async (t) => {
  const a = await cena(t);
  const original = console.error;
  console.error = () => {};
  t.after(() => { console.error = original; });
  const id = caso(a);
  const tentativas = [
    ['/api/trabalhista/qualificacao', { id, pedidos: ['FGTS'], vinculo: 'Motorista · CTPS assinada', periodo: '01/2024 a 11/2026', reclamada: 'Viação Sul Ltda.' }],
    ['/api/trabalhista/reuniao', { id, quando: '2026-12-20T14:30' }],
    ['/api/trabalhista/doc-situacao', { id, item: 'rescisao', situacao: 'nao_aplica', justificativa: 'Pediu demissão: não há termo de rescisão.' }],
  ];
  const campos = JSON.stringify(bruto(a, id));
  for (const [caminho, corpo] of tentativas) {
    a.f.falhar('crm.deal.update', 1);
    const r = await a.post(caminho, corpo, { usuario: RENATA });
    assert.equal(r.status, 502, `${caminho}: ${JSON.stringify(r.corpo)}`);
    assert.ok(r.corpo.erro && !/undefined|Internal server error/.test(r.corpo.erro), `${caminho}: mensagem para gente — ${r.corpo.erro}`);
  }
  assert.equal(JSON.stringify(bruto(a, id)), campos, 'o negócio ficou como estava');
  assert.deepEqual(eventosDe(a, id), []);
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao LIKE 'trabalhista.%'").n, 0);
  // de novo, com o Bitrix24 de volta, cada um grava uma vez
  for (const [caminho, corpo] of tentativas) assert.equal((await a.post(caminho, corpo, { usuario: RENATA })).status, 200, caminho);
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Dados da qualificação atualizados', 'Reunião marcada', 'Documento marcado como "não se aplica"']);
});

test('clique dobrado: dois anexos juntos no mesmo item acumulam; qualificação e reunião iguais gravam uma vez; dois "Conferir e iniciar" criam um prazo só', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['holerites'] });
  const enviar = (texto) => a.post('/api/trabalhista/doc-enviar', { id, item: 'holerites', arquivo: { nome: `${texto}.pdf`, base64: pdf(texto).toString('base64') } }, { usuario: RENATA });
  const anexos = await Promise.all([enviar('holerite outubro'), enviar('holerite novembro')]);
  assert.deepEqual(anexos.map((r) => r.status), [200, 200]);
  assert.deepEqual(checklistGravado(a, id).holerites.arquivos.map((x) => x.nome).sort(), ['06 - holerite novembro.pdf', '06 - holerite outubro.pdf']);
  const q = { id, pedidos: ['FGTS'], vinculo: 'Motorista · CTPS assinada', periodo: '01/2024 a 11/2026', reclamada: 'Viação Sul Ltda.' };
  const quals = await Promise.all([1, 2].map(() => a.post('/api/trabalhista/qualificacao', q, { usuario: RENATA })));
  assert.deepEqual(quals.map((r) => [r.status, r.corpo.mudou]).sort(), [[200, false], [200, true]]);
  const reunioes = await Promise.all([1, 2].map(() => a.post('/api/trabalhista/reuniao', { id, quando: '2026-12-20T14:30' }, { usuario: COMERCIAL })));
  assert.deepEqual(reunioes.map((r) => [r.status, r.corpo.mudou]).sort(), [[200, false], [200, true]]);
  const titulos = eventosDe(a, id).map((e) => e.titulo);
  assert.deepEqual(titulos.filter((x) => /qualificação|Reunião/.test(x)), ['Dados da qualificação atualizados', 'Reunião marcada']);
  assert.equal(auditoriaDe(a, 'trabalhista.reuniao').length, 1);
  const conferir = await Promise.all([1, 2].map(() => a.post('/api/trabalhista/acao', { id, acao: 'conferir-iniciar', dados: { limite: '2026-12-21' } }, { usuario: RENATA })));
  assert.deepEqual(conferir.map((r) => r.status).sort(), [200, 409]);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos WHERE caso_id = ?', id).n, 1);
});

// ---------- prazos ----------

test('novo prazo: a advogada cria para si no funil Trabalhista; para outra pessoa, não; o comercial não cria; a coordenação escolhe quem', async (t) => {
  const a = await cena(t);
  const id = caso(a);
  const r = await a.post('/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-12-18', dataFatal: '2026-12-21', prioridade: 'P1' }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const linha = a.db.get('SELECT caso_id, funil, tipo, prioridade, advogado_id, data_interna, data_fatal FROM prazos WHERE id = ?', r.corpo.id);
  assert.deepEqual(linha, { caso_id: id, funil: FUNIL, tipo: 'Manifestação', prioridade: 'P1', advogado_id: String(RENATA), data_interna: '2026-12-18', data_fatal: '2026-12-21' });
  const antes = foto(a);
  assert.equal((await a.post('/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-12-18', advogadoId: BEATRIZ }, { usuario: RENATA })).status, 403);
  assert.equal((await a.post('/api/trabalhista/prazo-novo', { id, tipo: 'Manifestação', dataInterna: '2026-12-18' }, { usuario: COMERCIAL })).status, 403);
  assert.equal(foto(a), antes);
  const c = await a.post('/api/trabalhista/prazo-novo', { id, tipo: 'Audiência', dataInterna: '2026-12-17', advogadoId: String(BEATRIZ) }, { usuario: COORD_TEC });
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  assert.equal(a.db.get('SELECT advogado_id FROM prazos WHERE id = ?', c.corpo.id).advogado_id, String(BEATRIZ));
  assert.equal((await pastaDe(a, id)).corpo.prazos.length, 1, 'prazos: o advogado só vê os dele, também na pasta');
  assert.equal((await pastaDe(a, id, COORD_TEC)).corpo.prazos.length, 2);
});

// ---------- conversa da IA Fernanda ----------

test('conversa da IA Fernanda: a advogada dona do caso, ainda sem prazo nele, vê, assume, responde e devolve; o comercial do caso acompanha', async (t) => {
  const a = await cena(t);
  const id = caso(a), c = conversa(a, id);
  let p = (await pastaDe(a, id)).corpo;
  assert.equal(p.conversa.id, c);
  assert.equal(p.conversa.mensagens.length, 2);
  assert.deepEqual(p.conversa.pode, { assumir: true, devolver: false, responder: false }, 'a pasta acabou de chegar: sem prazo no caso, a dona já assume');
  assert.equal(p.conversa.motivo, '');
  const r = await a.post('/api/trabalhista/ia-assumir', { id, conversa: c }, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.estado, 'humano');
  assert.equal(a.db.get('SELECT assumida_por_id FROM ia_conversas WHERE id = ?', c).assumida_por_id, String(RENATA));
  const resp = await a.post('/api/trabalhista/ia-responder', { id, conversa: c, texto: 'Bom dia, Marcos! Aqui é a Dra. Renata.' }, { usuario: RENATA });
  assert.equal(resp.status, 200, JSON.stringify(resp.corpo));
  assert.equal(a.db.get('SELECT de, texto FROM ia_mensagens WHERE id = ?', resp.corpo.mensagem).de, 'humano');
  p = (await pastaDe(a, id)).corpo;
  assert.equal(p.conversa.minha, true);
  assert.deepEqual(p.conversa.pode, { assumir: false, devolver: true, responder: true });
  // o comercial dono do caso vê a conversa com a advogada, sem assumir nem responder
  const com = (await pastaDe(a, id, COMERCIAL)).corpo.conversa;
  assert.equal(com.id, c);
  assert.deepEqual(com.pode, { assumir: false, devolver: false, responder: false });
  assert.equal(com.motivo, 'Esta conversa já está com Dra. Renata Moura.');
  assert.equal((await a.post('/api/trabalhista/ia-devolver', { id, conversa: c }, { usuario: RENATA })).corpo.estado, 'ativa');
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Conversa da IA Fernanda assumida (IA em pausa)', 'Resposta ao cliente na conversa da IA Fernanda', 'Conversa devolvida à IA Fernanda']);
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM prazos').n, 0, 'nada disso pediu prazo no caso');
});

test('conversa da IA Fernanda: quem o domínio não liga à conversa não a recebe — o comercial vê a pasta de um caso que não é dele, sem a conversa', async (t) => {
  const a = await cena(t);
  const id = caso(a, { comercial: null }), c = conversa(a, id);
  const p = await pastaDe(a, id, COMERCIAL);
  assert.equal(p.status, 200, 'leads: o comercial vê todos os casos trabalhistas');
  assert.equal(p.corpo.conversa, null, 'não é o comercial do caso, não tem follow-up nele nem assumiu a conversa');
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS(id, c).filter(([x]) => x.includes('/ia-'))) assert.equal((await a.post(caminho, corpo, { usuario: COMERCIAL })).status, 404, caminho);
  assert.equal(foto(a), antes);
  // um follow-up dele no caso o liga à conversa, como na fila de #ia
  a.db.ins('followups', { caso_id: id, cliente: 'Marcos A. Silva', quando: '2026-12-15T13:00:00.000Z', oque: 'Retornar ao cliente', responsavel_id: String(COMERCIAL), responsavel_nome: 'Lúcia Andrade', canal: 'WhatsApp', status: 'aberto', criado_em: ha(5) });
  const agora = (await pastaDe(a, id, COMERCIAL)).corpo.conversa;
  assert.equal(agora.id, c);
  assert.equal(agora.pode.assumir, true);
  assert.equal((await a.post('/api/trabalhista/ia-assumir', { id, conversa: c }, { usuario: COMERCIAL })).status, 200);
  // a coordenação vê a conversa de qualquer caso
  assert.equal((await pastaDe(a, id, COORD_ADM)).corpo.conversa.id, c);
});

test('a pasta lê o negócio do caso uma vez só: o histórico e a conversa da IA usam o que já foi lido', async (t) => {
  const a = await cena(t);
  const id = caso(a, { CONTASSEM: ha(24 * 4) }), c = conversa(a, id);
  a.db.ins('eventos', { caso_id: id, quando: ha(30), quem_id: String(COMERCIAL), quem_nome: 'Lúcia Andrade', tipo: 'cliente', titulo: 'Contrato assinado digitalmente', texto: '' });
  for (const usuario of [RENATA, COMERCIAL, DIRETOR]) {
    const antes = a.f.chamadas.length, r = await pastaDe(a, id, usuario);
    assert.equal(r.status, 200, String(usuario));
    assert.deepEqual(a.f.chamadas.slice(antes).filter((x) => x.metodo === 'crm.deal.get').map((x) => Number(x.params.id)), [id], `${usuario}: o caso é lido uma vez`);
    const titulos = r.corpo.historico.map((h) => h.titulo);
    assert.ok(titulos.includes('Contrato assinado digitalmente') && titulos.includes('Contrato assinado'), `${usuario}: o histórico traz o banco e os campos do caso`);
    assert.equal(r.corpo.conversa.id, c, `${usuario}: a conversa do caso`);
  }
});

test('conversa de outro caso não é alcançada por esta pasta (404), nem pela coordenação', async (t) => {
  const a = await cena(t);
  const id = caso(a), outro = caso(a), c = conversa(a, outro);
  const antes = foto(a);
  const r = await a.post('/api/trabalhista/ia-assumir', { id, conversa: c }, { usuario: COORD_TEC });
  assert.equal(r.status, 404);
  assert.match(r.corpo.erro, /nesta pasta/);
  assert.equal(foto(a), antes);
  assert.equal((await a.post('/api/trabalhista/ia-assumir', { id: outro, conversa: c }, { usuario: COORD_TEC })).status, 200);
});

// ---------- acordo ----------

test('acordo e repasses: só as parcelas de acordo do caso, em ordem de vencimento; quem não é dono do caso não vê o acordo', async (t) => {
  const a = await cena(t);
  const id = caso(a, { etapa: 'Protocolada · processo ativo', PROCESSO: CNJ, FASEDET: 'Acordo', ACVALOR: 12000, ACPARC: 2, ACPERC: 30 });
  const semComercial = caso(a, { etapa: 'Protocolada · processo ativo', comercial: DIRETOR, ACVALOR: 5000, ACPARC: 1, ACPERC: 30 });
  parcela(a, id, { parcela: '2/2', vence: '2027-01-20' });
  parcela(a, id, { parcela: '1/2', vence: '2026-12-10', etapa: 'Vencida' });
  parcela(a, id, { tipo: 'Orçamento', parcela: '1/1' });
  parcela(a, caso(a), { parcela: '1/1' });
  const p = (await pastaDe(a, id)).corpo;
  assert.equal(p.acordo.valor, 12000);
  assert.equal(p.acordo.parcelas, 2);
  assert.deepEqual(p.acordo.parcelasLancadas.map((x) => [x.parcela, x.situacao]), [['1/2', 'vencida'], ['2/2', 'a_vencer']]);
  assert.equal((await pastaDe(a, semComercial, COMERCIAL)).corpo.acordo, null, 'acordos: o comercial só vê os dele');
  assert.equal((await pastaDe(a, semComercial, DIRETOR)).corpo.acordo.valor, 5000);
});

// ---------- modo real vazio e modo de exemplo ----------

test('sem nenhum caso no Bitrix24, a lista responde vazia (a tela mostra o estado vazio), e a pasta inexistente é 404', async (t) => {
  const a = await cena(t);
  const r = await a.get('/api/trabalhista/lista', { usuario: RENATA });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.total, 0);
  assert.deepEqual(r.corpo.casos, []);
  assert.ok(r.corpo.etapas.length >= 10);
  assert.equal((await pastaDe(a, 99999, DIRETOR)).status, 404);
});

test('modo de exemplo: a vitrine da página 19 abre para a Dra. Renata e para o comercial; outra advogada recebe 404', async (t) => {
  const Demo = require('../demo');
  const a = await cena(t, { relogio: undefined, demo: { criar: (o) => Demo.criar({ ...o, extensoes: ['trabalhista'] }) } });
  const id = Demo.VITRINE.casoTrabId;
  const como = (persona, caminho) => a.get(caminho, { usuario: DIRETOR, demo: true, persona });
  const r = await como(RENATA, `/api/trabalhista/pasta?id=${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const p = r.corpo;
  assert.equal(p.caso.etapa, 'Pasta com a advogada');
  assert.equal(p.caso.advogado, 'Dra. Renata Moura');
  assert.equal(p.caso.comercial, 'Lúcia Andrade');
  assert.deepEqual(p.docs, { total: 9, resolvidos: 9 });
  assert.equal(p.checklist.find((i) => i.item === 'holerites').arquivos.length, 12);
  assert.ok(p.conversa && p.conversa.mensagens.length >= 4);
  assert.ok(p.historico.length >= 6);
  assert.ok(p.pode.acoes.includes('conferir-iniciar') && p.pode.acoes.includes('devolver-comercial'));
  assert.ok((await como(RENATA, '/api/trabalhista/lista')).corpo.casos.some((c) => c.id === id));
  assert.equal((await como(BEATRIZ, `/api/trabalhista/pasta?id=${id}`)).status, 404);
  const com = await como(COMERCIAL, `/api/trabalhista/pasta?id=${id}`);
  assert.equal(com.status, 200);
  assert.deepEqual(com.corpo.pode.acoes, []);
  const zip = await como(RENATA, `/api/trabalhista/docs-zip?id=${id}`);
  assert.equal(zip.status, 200);
  assert.equal(lerZip(zip.bytes).length, 20);
  // como na página 19, a conversa de qualificação da IA Fernanda está aberta e a advogada pode assumi-la
  assert.equal(p.conversa.id, Demo.VITRINE.conversaTrabId);
  assert.equal(p.conversa.estado, 'ativa');
  assert.deepEqual([p.conversa.pode, p.conversa.motivo], [{ assumir: true, devolver: false, responder: false }, '']);
  const assumir = await a.post('/api/trabalhista/ia-assumir', { id, conversa: p.conversa.id }, { usuario: DIRETOR, demo: true, persona: RENATA });
  assert.equal(assumir.status, 200, JSON.stringify(assumir.corpo));
  assert.equal(assumir.corpo.estado, 'humano');
});

// ---------- desempenho ----------

test('rápida: com o dobro de casos, a lista e a pasta fazem o mesmo número de chamadas ao Bitrix24', async (t) => {
  const a = await cena(t);
  const alvo = caso(a, { etapa: 'Protocolada · processo ativo', PROCESSO: CNJ, FASEDET: 'Acordo', ACVALOR: 9000, ACPARC: 3, ACPERC: 30 });
  conversa(a, alvo);
  let n = 0;
  const semear = () => {
    for (let i = 0; i < 6; i++) {
      n += 1;
      const outro = caso(a, { cliente: `Cliente ${n} da Silva`, advogado: i % 2 ? BEATRIZ : RENATA, etapa: i % 3 ? 'Pasta com a advogada' : 'Documentos pendentes' });
      prazoDe(a, outro, i % 2 ? BEATRIZ : RENATA);
      prazoDe(a, alvo);
      parcela(a, alvo, { parcela: `${n}/12` });
      a.db.ins('eventos', { caso_id: alvo, quando: ha(n), quem_id: String(RENATA), quem_nome: 'Dra. Renata Moura', tipo: 'processo', titulo: 'Registro', texto: `Registro ${n}` });
    }
  };
  const ROTAS = [['lista', '/api/trabalhista/lista'], ['busca', '/api/trabalhista/lista?busca=silva'], ['pasta', `/api/trabalhista/pasta?id=${alvo}`]];
  const medir = async () => {
    const conta = {};
    for (const usuario of [DIRETOR, RENATA]) {
      for (const [nome, caminho] of ROTAS) {
        const antes = a.f.chamadas.length, r = await a.get(caminho, { usuario });
        assert.equal(r.status, 200, `${usuario} ${caminho}`);
        conta[`${usuario} ${nome}`] = a.f.chamadas.length - antes;
      }
    }
    return conta;
  };
  semear();
  await medir();                                   // aquece o que o cliente do Bitrix24 guarda (dicionário, usuários)
  const antes = await medir();
  semear();
  const depois = await medir();
  assert.deepEqual(depois, antes);
  assert.ok(antes[`${DIRETOR} lista`] <= 4, `lista: ${antes[`${DIRETOR} lista`]} chamadas`);
  assert.ok(antes[`${RENATA} pasta`] <= 8, `pasta: ${antes[`${RENATA} pasta`]} chamadas`);
});

// Baixar passa pelo domínio, que confere se o arquivo está debaixo da pasta do caso antes de baixar: o custo de um documento
// é fixo e o do .zip cresce só com os arquivos (no máximo 4 chamadas cada: o arquivo, a pasta dele, o endereço e o download).
test('rápida: um documento custa sempre as mesmas chamadas ao Bitrix24; o .zip, no máximo 4 por arquivo', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['holerites'] });
  const enviar = (k) => a.post('/api/trabalhista/doc-enviar', { id, item: 'holerites', arquivo: { nome: `holerite ${k}.pdf`, base64: pdf(`holerite ${k}`).toString('base64') } }, { usuario: RENATA });
  const contar = async (caminho) => {
    const antes = a.f.chamadas.length, r = await a.get(caminho, { usuario: RENATA });
    assert.equal(r.status, 200, caminho);
    return a.f.chamadas.length - antes;
  };
  for (let k = 1; k <= 3; k++) assert.equal((await enviar(k)).status, 200);
  await contar(`/api/trabalhista/pasta?id=${id}`);                 // aquece o que o cliente do Bitrix24 guarda
  const umDoc = await contar(`/api/trabalhista/doc?id=${id}&item=holerites&n=0`);
  const zip3 = await contar(`/api/trabalhista/docs-zip?id=${id}`);
  for (let k = 4; k <= 6; k++) assert.equal((await enviar(k)).status, 200);
  assert.equal(await contar(`/api/trabalhista/doc?id=${id}&item=holerites&n=5`), umDoc, 'um documento: o mesmo custo com mais arquivos no item');
  const zip6 = await contar(`/api/trabalhista/docs-zip?id=${id}`);
  assert.ok(umDoc <= 8, `um documento: ${umDoc} chamadas`);
  assert.ok(zip6 - zip3 <= 4 * 3, `.zip: ${zip6 - zip3} chamadas a mais para 3 arquivos a mais`);
});

// Lê o .zip gerado (sem compressão): nome, dados, o CRC conferido, a marca de nome em UTF-8 e a data e a hora (formato do
// MS-DOS) do cabeçalho do arquivo e do diretório central.
function lerZip(buf) {
  const fim = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(fim >= 0, 'fim do diretório central');
  const total = buf.readUInt16LE(fim + 10), inicio = buf.readUInt32LE(fim + 16);
  const lidas = [];
  let pos = inicio;
  for (let k = 0; k < total; k++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50);
    const crc = buf.readUInt32LE(pos + 16), tamanho = buf.readUInt32LE(pos + 20), nomeTam = buf.readUInt16LE(pos + 28), local = buf.readUInt32LE(pos + 42);
    const nome = buf.subarray(pos + 46, pos + 46 + nomeTam).toString('utf8');
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const dados = buf.subarray(local + 30 + buf.readUInt16LE(local + 26), local + 30 + buf.readUInt16LE(local + 26) + tamanho);
    lidas.push({
      nome, dados, crcOk: (zlib.crc32(dados) >>> 0) === crc, utf8: (buf.readUInt16LE(pos + 8) & 0x0800) !== 0,
      hora: buf.readUInt16LE(local + 10), data: buf.readUInt16LE(local + 12), horaCentral: buf.readUInt16LE(pos + 12), dataCentral: buf.readUInt16LE(pos + 14),
    });
    pos += 46 + nomeTam;
  }
  return lidas;
}

// B7: o .zip confere cada arquivo uma vez (o registro lido na conferência é o do download: um disk.file.get por arquivo) e
// sobe pelas pastas do caso uma vez para o pacote inteiro (memo); e sai em partes, sem uma cópia juntada do tamanho do pacote.
test('"Baixar todos": um disk.file.get por arquivo, as pastas do caso lidas uma vez para o pacote, e o .zip em partes igual ao juntado', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['holerites'] });
  const enviar = (k) => a.post('/api/trabalhista/doc-enviar', { id, item: 'holerites', arquivo: { nome: `holerite ${k}.pdf`, base64: pdf(`holerite ${k}`).toString('base64') } }, { usuario: RENATA });
  const medir = async () => {
    const antes = a.f.chamadas.length, r = await a.get(`/api/trabalhista/docs-zip?id=${id}`, { usuario: RENATA });
    assert.equal(r.status, 200);
    const metodos = a.f.chamadas.slice(antes).map((c) => c.metodo);
    return { r, arquivo: metodos.filter((m) => m === 'disk.file.get').length, pasta: metodos.filter((m) => m === 'disk.folder.get').length };
  };
  for (let k = 1; k <= 3; k++) assert.equal((await enviar(k)).status, 200);
  const tres = await medir();
  for (let k = 4; k <= 8; k++) assert.equal((await enviar(k)).status, 200);
  const oito = await medir();
  assert.deepEqual([tres.arquivo, oito.arquivo], [3, 8], 'um disk.file.get por arquivo, não dois');
  assert.equal(oito.pasta, tres.pasta, `as pastas do caso: ${tres.pasta} leituras com 3 arquivos, ${oito.pasta} com 8`);
  assert.equal(lerZip(oito.r.bytes).length, 8);
  // D.zipPartes: os bytes de cada arquivo entram sem cópia, e juntar as partes dá o mesmo D.zip
  const D = require('../dominio');
  const arquivos = [{ nome: 'a.pdf', bytes: pdf('a') }, { nome: 'b.pdf', bytes: pdf('b') }];
  const { partes, tamanho } = D.zipPartes(arquivos, '2026-12-14T15:00:00.000Z');
  assert.ok(partes.includes(arquivos[0].bytes) && partes.includes(arquivos[1].bytes), 'os bytes baixados vão como estão');
  assert.deepEqual(Buffer.concat(partes), D.zip(arquivos, '2026-12-14T15:00:00.000Z'));
  assert.equal(tamanho, Buffer.concat(partes).length);
});

// B6: o Bitrix24 fora do ar (ou no limite de pedidos) na conferência do arquivo não é "arquivo não encontrado": 502/503 com
// "tente de novo", e não 404.
test('baixar um documento com o Bitrix24 falhando na conferência: 502 (falha) ou 503 (limite), nunca 404', async (t) => {
  const original = console.error;
  console.error = () => {};
  t.after(() => { console.error = original; });
  const status = [];
  for (const [metodo, tipo] of [['disk.file.get', 'erro'], ['disk.folder.get', 'limite']]) {
    const a = await cena(t);
    const id = caso(a, { faltam: ['holerites'] });
    assert.equal((await a.post('/api/trabalhista/doc-enviar', { id, item: 'holerites', arquivo: { nome: 'h.pdf', base64: pdf('h').toString('base64') } }, { usuario: RENATA })).status, 200);
    a.f.falhar(metodo, 50, tipo);
    const r = await a.get(`/api/trabalhista/doc?id=${id}&item=holerites&n=0`, { usuario: RENATA });
    status.push([r.status, r.corpo.erro]);
  }
  assert.deepEqual(status.map((x) => x[0]), [502, 503], JSON.stringify(status));
});

test('remover um arquivo de item com vários: sai só ele, o PDF fica no Drive, clique repetido é 409 e sem nenhum o item volta a pendente', async (t) => {
  const a = await cena(t);
  const id = caso(a, { faltam: ['ctps', 'holerites'] });
  const enviar = (item, nome) => a.post('/api/trabalhista/doc-enviar', { id, item, arquivo: { nome, base64: pdf(nome).toString('base64') } }, { usuario: RENATA });
  for (const n of ['h1.pdf', 'h2.pdf', 'h3.pdf']) assert.equal((await enviar('holerites', n)).status, 200);
  await enviar('ctps', 'ctps.pdf');
  const drive = a.f.arquivos.size;
  const remover = (corpo, usuario = RENATA) => a.post('/api/trabalhista/doc-remover', { id, item: 'holerites', ...corpo }, { usuario });
  const antes = foto(a);
  assert.equal((await remover({ n: 1, nome: '06 - h2.pdf', total: 3 }, BEATRIZ)).status, 404, 'caso de outra advogada');
  assert.equal((await remover({ n: 1, nome: '06 - h1.pdf', total: 3 })).status, 409, 'o nome não é o da posição');
  assert.equal((await remover({ item: 'ctps', n: 0, nome: '03 - ctps.pdf', total: 1 })).status, 400, 'item de um arquivo só');
  for (const ruim of [{ n: -1 }, { n: '1x' }, { nome: 5 }, { total: 'a' }]) assert.equal((await remover({ n: 1, nome: '06 - h2.pdf', total: 3, ...ruim })).status, 400, JSON.stringify(ruim));
  assert.equal(foto(a), antes);
  const dois = await Promise.all([1, 2].map(() => remover({ n: 1, nome: '06 - h2.pdf', total: 3 })));
  assert.deepEqual(dois.map((r) => r.status).sort(), [200, 409], 'clique dobrado tira um arquivo só');
  assert.deepEqual(checklistGravado(a, id).holerites.arquivos.map((x) => x.nome), ['06 - h1.pdf', '06 - h3.pdf']);
  assert.equal((await remover({ n: 0, nome: '06 - h1.pdf', total: 2 })).corpo.restam, 1);
  assert.equal((await remover({ n: 0, nome: '06 - h3.pdf', total: 1 })).corpo.restam, 0);
  assert.equal(checklistGravado(a, id).holerites, undefined, 'sem arquivo, pendente');
  assert.equal(a.f.arquivos.size, drive, 'nada sai do Drive');
  assert.equal(eventosDe(a, id).filter((e) => e.titulo === 'Arquivo removido do checklist').length, 3);
});
