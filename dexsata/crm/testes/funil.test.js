'use strict';
// Módulo "funil" (crm/modulos/funil.js): #funil (Funil trabalhista) e #followup (Agenda de follow-up), páginas 17 e 18.
// Quem entra em cada rota, o que cada perfil vê, a validação da entrada, o caminho feliz de cada ação conferido no Bitrix24
// de mentira e no banco, cada recusa sem gravar nada, o selo do menu e a rotina dos follow-ups automáticos com o relógio.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const R = require('../../lib/regras');

const AGORA = '2026-12-14T15:00:00.000Z';        // segunda-feira, 12h em Brasília
const HOJE = '2026-12-14';
const HORA = 3600000;
const DIRETOR = 901, COORD_TEC = 902, COORD_ADM = 903, FINANCEIRO = 904, BEATRIZ = 905, COMERCIAL = 906, RENATA = 907, SEM_PERFIL = 999;
const FUNIL = 'Trabalhista';
const ITENS = R.checklist('trabalhista').map((i) => i.item);
const dx = (c) => `UF_CRM_DX_${c}`;
const ha = (horas, de = AGORA) => new Date(Date.parse(de) - horas * HORA).toISOString();

// Relógio que o teste adianta: o Bitrix24 de mentira e o CRM leem o mesmo.
function relogio(inicio = AGORA) {
  let t = Date.parse(inicio);
  const r = () => new Date(t);
  r.ir = (iso) => { t = Date.parse(iso); };
  r.mais = (horas) => { t += horas * HORA; };
  return r;
}
async function cena(t, opcoes = {}) {
  const r = opcoes.relogio || relogio();
  const a = await montar({ modulos: ['funil'], relogio: r, ...opcoes });
  a.relogio = r;
  t.after(() => a.fechar());
  return a;
}
const parametro = (a, k, v) => a.db.run('INSERT OR REPLACE INTO config (k, v) VALUES (?, ?)', k, JSON.stringify(v));

// Checklist trabalhista com tudo enviado, menos os itens em `faltam`.
const checklist = (faltam = []) => JSON.stringify(Object.fromEntries(ITENS.filter((i) => !faltam.includes(i)).map((i) => [i, { situacao: 'enviado', arquivos: [] }])));
// Um lead no funil Trabalhista.
function lead(a, etapa, o = {}) {
  const { cliente = 'Ana P. Souza', criadoHa = 30, comercial = COMERCIAL, advogado, faltam, ...campos } = o;
  return a.f.novo(FUNIL, etapa, {
    TITLE: `${cliente} — Reclamação trabalhista`, CONTACT_ID: a.f.contato({ nome: cliente }), DATE_CREATE: ha(criadoHa),
    TESE: 'Trabalhista', ORIGEM: 'Lead de tráfego', CAMPANHA: 'Meta Ads · Rescisão', TIPOPED: ['Rescisão'],
    ...(comercial ? { COMERCIAL: String(comercial) } : {}), ...(advogado ? { ADVOGADO: String(advogado) } : {}),
    ...(faltam ? { CHECKLIST: checklist(faltam) } : {}), ...campos,
  });
}
// Follow-up direto no banco (como o comercial teria agendado).
function followup(a, casoId, o = {}) {
  const { quando = HOJE, oque = 'Ligar para a cliente', responsavel = COMERCIAL, status = 'aberto', auto = 0, criado = ha(48), canal = 'WhatsApp' } = o;
  const nomes = { 901: 'Diretoria', 902: 'Carlos Mendes', 905: 'Dra. Beatriz Lopes', 906: 'Lúcia Andrade', 907: 'Dra. Renata Moura' };
  return a.db.ins('followups', {
    caso_id: casoId, cliente: 'Ana P. Souza', quando, oque, detalhe: '', responsavel_id: String(responsavel), responsavel_nome: nomes[responsavel] || 'Alguém',
    canal, auto, status, criado_em: criado,
  });
}

const bruto = (a, id) => a.f.negocios.get(id);
const etapaDe = (a, id) => bruto(a, id).STAGE_ID;
const idDaEtapa = (a, nome) => a.f.etapa(FUNIL, nome);
const escritas = (a) => a.f.chamadas.filter((c) => /\.(add|update|delete|complete)$/.test(c.metodo)).length;
const foto = (a) => JSON.stringify({
  bitrix: escritas(a), followups: a.db.all('SELECT * FROM followups ORDER BY id'),
  eventos: a.db.get('SELECT COUNT(*) AS n FROM eventos').n, auditoria: a.db.get('SELECT COUNT(*) AS n FROM auditoria').n,
});
const eventosDe = (a, id) => a.db.all('SELECT titulo, texto, quem_id FROM eventos WHERE caso_id = ? ORDER BY id', id);
const followupsDe = (a, casoId) => a.db.all('SELECT * FROM followups WHERE caso_id = ? ORDER BY id', casoId);
const painel = async (a, usuario = COMERCIAL) => { const r = await a.get('/api/funil/painel', { usuario }); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
const agenda = async (a, usuario = COMERCIAL, q = '') => { const r = await a.get(`/api/funil/followups${q}`, { usuario }); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
const coluna = (p, etapa) => p.colunas.find((c) => c.etapa === etapa);
const transicao = (a, corpo, usuario = COMERCIAL) => a.post('/api/funil/transicao', corpo, { usuario });

const GETS = ['/api/funil/painel', '/api/funil/followups'];
const POSTS = [
  ['/api/funil/transicao', { id: 1, acao: 'qualificar' }], ['/api/funil/followup-novo', { casoId: 1, quando: '2026-12-15', oque: 'Ligar', canal: 'WhatsApp' }],
  ['/api/funil/followup-concluir', { id: 1 }], ['/api/funil/followup-adiar', { id: 1, quando: '2026-12-16', motivo: 'Cliente pediu' }],
  ['/api/funil/followup-cancelar', { id: 1, motivo: 'Cliente desistiu' }],
];

// ---------- quem entra ----------

test('as rotas declaram o módulo "leads": ver para ler, editar para mudar; o selo e a rotina estão registrados', async (t) => {
  const a = await cena(t);
  const regras = Object.fromEntries(a.app.rotas.filter((r) => r.caminho.startsWith('/api/funil/')).map((r) => [`${r.metodo} ${r.caminho}`, r.regra]));
  assert.deepEqual(Object.keys(regras).sort(), [
    'GET /api/funil/contrato', 'GET /api/funil/contrato-exemplo', 'GET /api/funil/contrato-modelo', 'GET /api/funil/followups', 'GET /api/funil/painel',
    'POST /api/funil/contrato-gerar', 'POST /api/funil/contrato-modelo', 'POST /api/funil/followup-adiar', 'POST /api/funil/followup-cancelar',
    'POST /api/funil/followup-concluir', 'POST /api/funil/followup-novo', 'POST /api/funil/recusa', 'POST /api/funil/transicao',
  ]);
  for (const [chave, regra] of Object.entries(regras)) assert.deepEqual(regra, { modulo: 'leads', acao: chave.startsWith('GET') ? 'ver' : 'editar' }, chave);
  assert.ok(a.app.selos.includes('followup'));
  assert.deepEqual(a.app.rotinas.find((r) => r.nome === 'funil.followups'), { nome: 'funil.followups', cadaMin: 30 });
});

test('sem perfil no CRM e financeiro (sem o módulo leads) não entram em nada e nada é gravado', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead');
  followup(a, id);
  const antes = foto(a);
  for (const usuario of [SEM_PERFIL, FINANCEIRO]) {
    for (const caminho of GETS) assert.equal((await a.get(caminho, { usuario })).status, 403, `${usuario} ${caminho}`);
    for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id: caminho.endsWith('transicao') ? id : 1, casoId: id }, { usuario })).status, 403, `${usuario} ${caminho}`);
  }
  assert.equal(foto(a), antes);
  assert.equal((await a.get('/api/selos', { usuario: FINANCEIRO })).corpo.followup, 0);
});

test('a coordenação administrativa lê o funil e a agenda, mas não muda nada', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead');
  followup(a, id);
  const antes = foto(a);
  for (const caminho of GETS) assert.equal((await a.get(caminho, { usuario: COORD_ADM })).status, 200, caminho);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id: caminho.endsWith('transicao') ? id : 1, casoId: id }, { usuario: COORD_ADM })).status, 403, caminho);
  assert.equal(foto(a), antes);
});

// Cada rota com cada perfil (e sem perfil, e sem identidade): 200 = entra e lê; 400 = entra, e o corpo vazio é recusado na
// validação; 403 = barrado pela regra de acesso. A coordenação administrativa só lê; o advogado entra (os dele).
test('regra de acesso de cada rota, perfil a perfil (tabela); GET em rota de POST (e o contrário) não acha rota; nada é gravado', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead');
  followup(a, id);
  const antes = foto(a);
  const LER = { [DIRETOR]: 200, [COORD_TEC]: 200, [COORD_ADM]: 200, [FINANCEIRO]: 403, [BEATRIZ]: 200, [COMERCIAL]: 200, [SEM_PERFIL]: 403 };
  const MUDAR = { [DIRETOR]: 400, [COORD_TEC]: 400, [COORD_ADM]: 403, [FINANCEIRO]: 403, [BEATRIZ]: 400, [COMERCIAL]: 400, [SEM_PERFIL]: 403 };
  for (const [usuario, esperado] of Object.entries(LER)) {
    for (const caminho of GETS) assert.equal((await a.get(caminho, { usuario })).status, esperado, `GET ${caminho} como ${usuario}`);
  }
  for (const [usuario, esperado] of Object.entries(MUDAR)) {
    for (const [caminho] of POSTS) assert.equal((await a.post(caminho, {}, { usuario })).status, esperado, `POST ${caminho} como ${usuario}`);
  }
  for (const caminho of GETS) {
    assert.equal((await a.get(caminho, { usuario: null })).status, 401, `GET ${caminho} sem identidade`);
    assert.ok([404, 405].includes((await a.post(caminho, {}, { usuario: DIRETOR })).status), `POST ${caminho}`);
  }
  for (const [caminho, corpo] of POSTS) {
    assert.equal((await a.post(caminho, corpo, { usuario: null })).status, 401, `POST ${caminho} sem identidade`);
    assert.ok([404, 405].includes((await a.get(caminho, { usuario: DIRETOR })).status), `GET ${caminho}`);
  }
  assert.equal(foto(a), antes);
});

test('POST sem o cabeçalho X-DX é recusado antes de qualquer gravação; GET não grava nada', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead');
  followup(a, id);
  const antes = foto(a);
  for (const [caminho, corpo] of POSTS) assert.equal((await a.post(caminho, { ...corpo, id: caminho.endsWith('transicao') ? id : 1, casoId: id }, { usuario: DIRETOR, semXDX: true })).status, 403, caminho);
  for (const caminho of GETS) assert.equal((await a.get(caminho, { usuario: DIRETOR })).status, 200);
  assert.equal(foto(a), antes);
});

test('advogado vê só os casos dele no funil e só a própria agenda; o caso de outro responde 404 e nada muda', async (t) => {
  const a = await cena(t);
  const dela = lead(a, 'Pasta com a advogada', { cliente: 'Renata S. Costa', advogado: RENATA, faltam: [] });
  const outro = lead(a, 'Pasta com a advogada', { cliente: 'Gilberto J. Tavares', advogado: BEATRIZ, faltam: [] });
  const semDono = lead(a, 'Novo lead', { cliente: 'Carlos E. Souza' });
  const desq = lead(a, 'Desqualificado', { cliente: 'Simone A. Brito', MOTDESQ: 'Sem vínculo de emprego' });
  followup(a, dela, { responsavel: RENATA, oque: 'Conferir a pasta e dar o aceite' });
  followup(a, outro, { responsavel: BEATRIZ, oque: 'Conferir a pasta e dar o aceite' });
  followup(a, semDono, { responsavel: COMERCIAL });

  const p = await painel(a, RENATA);
  assert.deepEqual(p.colunas.flatMap((c) => c.cartoes.map((k) => k.id)), [dela]);
  assert.equal(p.desqualificados.total, 0);
  const g = await agenda(a, RENATA, '?escopo=todos');
  assert.equal(g.escopo, 'meus');
  assert.equal(g.podeTodos, false);
  assert.deepEqual(g.itens.map((f) => f.casoId), [dela]);

  const antes = foto(a);
  for (const id of [outro, semDono]) {
    assert.equal((await transicao(a, { id, acao: 'desqualificar', dados: { motivo: 'Outro', detalhe: 'Teste de acesso' } }, RENATA)).status, 404);
  }
  assert.equal((await transicao(a, { id: desq, acao: 'reabrir-lead' }, RENATA)).status, 404);
  // o follow-up de um lead alheio não revela a que lead pertence: o lead é conferido antes
  const fDeOutro = a.db.get('SELECT id FROM followups WHERE caso_id = ?', outro).id;
  for (const id of [outro, semDono]) assert.equal((await transicao(a, { id, acao: 'qualificar', followupId: fDeOutro }, RENATA)).status, 404);
  assert.equal((await a.post('/api/funil/followup-novo', { casoId: outro, quando: '2026-12-15', oque: 'Olhar a pasta', canal: 'CRM' }, { usuario: RENATA })).status, 404);
  const deOutro = a.db.get('SELECT id FROM followups WHERE responsavel_id = ?', String(BEATRIZ)).id;
  assert.equal((await a.post('/api/funil/followup-concluir', { id: deOutro }, { usuario: RENATA })).status, 404);
  assert.equal(foto(a), antes);
  // a comercial e as coordenações veem o funil inteiro
  for (const usuario of [COMERCIAL, COORD_TEC]) assert.equal((await painel(a, usuario)).colunas.reduce((s, c) => s + c.total, 0), 3);
});

// ---------- validação ----------

test('transição: identificador, ação e dados inválidos voltam 400 e nada é gravado', async (t) => {
  const a = await cena(t);
  const novo = lead(a, 'Novo lead'), enviado = lead(a, 'Contrato enviado', { CONTENVEM: ha(30) }), outro = lead(a, 'Novo lead', { cliente: 'Bruno K. Dias' });
  const f = followup(a, outro);
  const antes = foto(a);
  const casos = [
    { id: 0, acao: 'qualificar' }, { id: -3, acao: 'qualificar' }, { id: 'abc', acao: 'qualificar' }, { id: 1.5, acao: 'qualificar' }, { id: '01', acao: 'qualificar' },
    { id: novo, acao: 'protocolar' }, { id: novo, acao: 'QUALIFICAR' }, { id: novo, acao: ['qualificar'] },
    { id: novo, acao: 'desqualificar', dados: {} }, { id: novo, acao: 'desqualificar', dados: { motivo: 'Não gostei' } },
    { id: novo, acao: 'desqualificar', dados: { motivo: 'Outro' } }, { id: novo, acao: 'desqualificar', dados: { motivo: 'Outro', detalhe: '​​​​​ ' } },
    { id: novo, acao: 'desqualificar', dados: { motivo: 'Sem vínculo de emprego', detalhe: 'x'.repeat(501) } },
    { id: enviado, acao: 'contrato-assinado', dados: { reuniaoEm: '2026-12-16' } }, { id: enviado, acao: 'contrato-assinado', dados: { reuniaoEm: '2026-02-30T10:00' } },
    { id: enviado, acao: 'contrato-assinado', dados: { reuniaoEm: '16/12/2026 14:00' } },
    { id: enviado, acao: 'enviar-pasta', dados: {} }, { id: enviado, acao: 'enviar-pasta', dados: { advogadoId: 'Renata' } },
    { id: novo, acao: 'qualificar', followupId: f },
  ];
  for (const corpo of casos) {
    const r = await transicao(a, corpo);
    assert.equal(r.status, 400, `${JSON.stringify(corpo)} → ${r.status} ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes);
});

test('follow-up: lead, data, texto, canal e responsável são conferidos no servidor; recusa não grava nada', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Documentos pendentes', { faltam: ['ctps'] });
  const f = followup(a, id);
  const base = { casoId: id, quando: '2026-12-15T10:30', oque: 'Cobrar a CTPS', canal: 'WhatsApp', responsavelId: String(COMERCIAL), detalhe: '' };
  const antes = foto(a);
  const novos = [
    { ...base, casoId: 'x' }, { ...base, casoId: 0 }, { ...base, quando: '2026-13-01' }, { ...base, quando: '2026-12-15T25:00' }, { ...base, quando: '' },
    { ...base, quando: '2026-12-10' }, { ...base, oque: 'ok' }, { ...base, oque: 'x'.repeat(201) }, { ...base, canal: 'Pombo-correio' },
    { ...base, responsavelId: String(FINANCEIRO) }, { ...base, responsavelId: String(SEM_PERFIL) }, { ...base, responsavelId: 'Lúcia' }, { ...base, detalhe: 'x'.repeat(2001) },
  ];
  for (const corpo of novos) assert.equal((await a.post('/api/funil/followup-novo', corpo, { usuario: COMERCIAL })).status, 400, JSON.stringify(corpo));
  assert.equal((await a.post('/api/funil/followup-novo', { ...base, casoId: 999999 }, { usuario: COMERCIAL })).status, 404);
  for (const corpo of [{ id: f, nota: 'x'.repeat(1001) }, { id: 'abc' }]) assert.equal((await a.post('/api/funil/followup-concluir', corpo, { usuario: COMERCIAL })).status, 400);
  for (const corpo of [{ id: f, quando: '2026-12-16', motivo: 'curt' }, { id: f, quando: 'amanhã', motivo: 'Cliente pediu' }, { id: f, quando: '2026-12-01', motivo: 'Cliente pediu' }]) {
    assert.equal((await a.post('/api/funil/followup-adiar', corpo, { usuario: COMERCIAL })).status, 400, JSON.stringify(corpo));
  }
  assert.equal((await a.post('/api/funil/followup-cancelar', { id: f, motivo: 'não' }, { usuario: COMERCIAL })).status, 400);
  assert.equal(foto(a), antes);
  for (const q of ['?periodo=mes', '?escopo=equipe', '?periodo=HOJE']) assert.equal((await a.get(`/api/funil/followups${q}`, { usuario: COMERCIAL })).status, 400, q);
});

test('follow-up: marcas de direção (U+202A–U+202E, U+2066–U+2069) saem do texto digitado e não contam no limite', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Documentos pendentes', { faltam: ['ctps'] });
  const oque = `Cobrar a CTPS ${'e o extrato do FGTS '.repeat(10)}`.slice(0, 200).trim(), detalhe = 'Ela pediu para ligar depois das 18h.';
  const r = await a.post('/api/funil/followup-novo', { casoId: id, quando: '2026-12-15T10:30', oque: `\u2066${oque}\u2069\u202E`, detalhe: `\u202E${detalhe}\u202C`, canal: 'WhatsApp' }, { usuario: COMERCIAL });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const f = a.db.get('SELECT oque, detalhe FROM followups WHERE id = ?', r.corpo.id);
  assert.deepEqual([f.oque, f.detalhe], [oque, detalhe]);
  // O limite é o mesmo: o que se lê passou de 200, recusado sem gravar. Só marcas não valem como motivo.
  const antes = foto(a);
  assert.equal((await a.post('/api/funil/followup-novo', { casoId: id, quando: '2026-12-15T10:30', oque: `\u2066${oque}x\u2069`, canal: 'WhatsApp' }, { usuario: COMERCIAL })).status, 400);
  assert.equal((await a.post('/api/funil/followup-adiar', { id: r.corpo.id, quando: '2026-12-16', motivo: '\u202E\u2067\u2066\u2069\u202C' }, { usuario: COMERCIAL })).status, 400);
  assert.equal(foto(a), antes);
  const adiado = await a.post('/api/funil/followup-adiar', { id: r.corpo.id, quando: '2026-12-16', motivo: `\u202ECliente pediu\u202C` }, { usuario: COMERCIAL });
  assert.equal(adiado.status, 200, JSON.stringify(adiado.corpo));
  assert.equal(JSON.parse(a.db.get("SELECT detalhe FROM auditoria WHERE acao = 'followups.adiar'").detalhe).motivo, 'Cliente pediu');
});

test('entrada estranha (objeto, lista, __proto__, número no lugar de texto, data impossível, texto gigante) volta 400 e não grava', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Em qualificação'), enviado = lead(a, 'Contrato enviado', { CONTENVEM: ha(30) });
  const f = followup(a, id);
  const proto = (json) => JSON.parse(json);      // "__proto__" como chave própria, do jeito que chega pela rede
  const novo = { casoId: id, quando: '2026-12-15', oque: 'Ligar para a cliente', canal: 'WhatsApp' };
  const antes = foto(a);
  const recusas = [
    ['/api/funil/transicao', { id: { id }, acao: 'enviar-contrato' }], ['/api/funil/transicao', { id: [id], acao: 'enviar-contrato' }],
    ['/api/funil/transicao', proto(`{"__proto__": {"id": ${id}, "acao": "enviar-contrato"}}`)],
    ['/api/funil/transicao', { id, acao: { toString: 'enviar-contrato' } }], ['/api/funil/transicao', { id, acao: 'constructor' }],
    ['/api/funil/transicao', { id, acao: 'desqualificar', dados: ['Outro', 'Trabalhava como autônoma'] }],
    ['/api/funil/transicao', { id, acao: 'desqualificar', dados: proto('{"__proto__": {"motivo": "Sem vínculo de emprego"}}') }],
    ['/api/funil/transicao', { id, acao: 'desqualificar', dados: { motivo: ['Outro'], detalhe: 'Trabalhava como autônoma' } }],
    ['/api/funil/transicao', { id, acao: 'desqualificar', dados: { motivo: 'Outro', detalhe: 12345 } }],
    ['/api/funil/transicao', { id: enviado, acao: 'contrato-assinado', dados: { reuniaoEm: '2026-12-32T10:00' } }],
    ['/api/funil/transicao', { id: enviado, acao: 'contrato-assinado', dados: { reuniaoEm: { dia: '2026-12-16' } } }],
    ['/api/funil/transicao', { id, acao: 'enviar-contrato', followupId: { id: f } }], ['/api/funil/transicao', { id, acao: 'enviar-contrato', followupId: -f }],
    ['/api/funil/followup-novo', { ...novo, casoId: { id } }], ['/api/funil/followup-novo', { ...novo, quando: ['2026-12-15'] }],
    ['/api/funil/followup-novo', { ...novo, quando: '2026-02-29' }], ['/api/funil/followup-novo', { ...novo, quando: '2026-12-15T10:60' }],
    ['/api/funil/followup-novo', { ...novo, oque: 12345 }], ['/api/funil/followup-novo', { ...novo, canal: ['WhatsApp'] }],
    ['/api/funil/followup-novo', { ...novo, responsavelId: { id: '906' } }], ['/api/funil/followup-novo', { ...novo, detalhe: { texto: 'x' } }],
    ['/api/funil/followup-novo', proto(`{"__proto__": {"casoId": ${id}, "quando": "2026-12-15", "oque": "Ligar", "canal": "WhatsApp"}}`)],
    ['/api/funil/followup-concluir', { id: f, nota: { texto: 'feito' } }], ['/api/funil/followup-concluir', { id: -f }],
    ['/api/funil/followup-adiar', { id: f, quando: '2026-02-30', motivo: 'Cliente pediu' }],
    ['/api/funil/followup-adiar', { id: f, quando: '2026-12-16', motivo: 'x'.repeat(501) }],
    ['/api/funil/followup-cancelar', { id: [f], motivo: 'Cliente desistiu' }], ['/api/funil/followup-cancelar', { id: f, motivo: 'x'.repeat(100000) }],
  ];
  for (const [caminho, corpo] of recusas) {
    const r = await a.post(caminho, corpo, { usuario: COMERCIAL });
    assert.equal(r.status, 400, `${caminho} ${JSON.stringify(corpo).slice(0, 120)} → ${r.status} ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(foto(a), antes);
});

// ---------- caminho feliz das transições ----------

test('qualificar: Novo lead vai para "Em qualificação", com a comercial como responsável e o registro no histórico', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead', { comercial: '' });
  const r = await transicao(a, { id, acao: 'qualificar' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { ok: true, etapa: 'Em qualificação', avisos: [] });
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Em qualificação'));
  assert.equal(String(bruto(a, id)[dx('COMERCIAL')]), String(COMERCIAL));
  assert.deepEqual(eventosDe(a, id).map((e) => [e.titulo, e.quem_id]), [['Lead em qualificação', String(COMERCIAL)]]);
});

test('enviar contrato e contrato assinado: as datas registradas à mão ficam no negócio, com a reunião em hora de Brasília', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Em qualificação');
  assert.equal((await transicao(a, { id, acao: 'enviar-contrato' })).status, 200);
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Contrato enviado'));
  assert.equal(Date.parse(bruto(a, id)[dx('CONTENVEM')]), Date.parse(AGORA));

  a.relogio.mais(26);
  const r = await transicao(a, { id, acao: 'contrato-assinado', dados: { reuniaoEm: '2026-12-16T14:00' } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Assinado · reunião');
  assert.equal(Date.parse(bruto(a, id)[dx('CONTASSEM')]), Date.parse(AGORA) + 26 * HORA);
  assert.equal(Date.parse(bruto(a, id)[dx('REUNIAOEM')]), Date.parse('2026-12-16T14:00:00-03:00'));
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo), ['Contrato enviado ao cliente', 'Contrato assinado']);
});

test('pedir documentos e enviar a pasta: a pasta só vai completa, para a advogada escolhida, e conclui o follow-up que pediu', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Assinado · reunião', { faltam: ['ctps', 'holerites'], CONTASSEM: ha(20) });
  assert.equal((await transicao(a, { id, acao: 'pedir-documentos' })).status, 200);
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Documentos pendentes'));

  // com documento faltando, a pasta não sai e nada é gravado
  const antes = foto(a);
  const recusa = await transicao(a, { id, acao: 'enviar-pasta', dados: { advogadoId: RENATA } });
  assert.equal(recusa.status, 400);
  assert.match(recusa.corpo.erro, /2 documentos/);
  assert.equal(foto(a), antes);

  a.f.negocios.get(id)[dx('CHECKLIST')] = checklist([]);
  const f = followup(a, id, { oque: 'Enviar a pasta à advogada', canal: 'CRM' });
  const r = await transicao(a, { id, acao: 'enviar-pasta', dados: { advogadoId: String(RENATA) }, followupId: f });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Pasta com a advogada');
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Pasta com a advogada'));
  assert.equal(String(bruto(a, id)[dx('ADVOGADO')]), String(RENATA));
  assert.ok(bruto(a, id)[dx('DISTEM')]);
  const feito = a.db.get('SELECT status, feito_por, detalhe FROM followups WHERE id = ?', f);
  assert.equal(feito.status, 'feito');
  assert.equal(feito.feito_por, 'Lúcia Andrade');
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo).filter((x) => x !== 'Follow-up concluído'), ['Documentos pedidos ao cliente', 'Pasta enviada para a advogada']);
});

test('desqualificar com motivo da lista e reabrir: só advogada do caso, coordenação técnica ou diretoria reabre', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Em qualificação');
  const r = await transicao(a, { id, acao: 'desqualificar', dados: { motivo: 'Sem vínculo de emprego', detalhe: 'Trabalhava como autônoma' } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Desqualificado'));
  assert.equal(String(bruto(a, id)[dx('MOTDESQ')]), String(a.f.lista('MOTDESQ', 'Sem vínculo de emprego')));
  assert.equal(eventosDe(a, id).at(-1).texto, 'Sem vínculo de emprego — Trabalhava como autônoma');
  const p = await painel(a, DIRETOR);
  assert.deepEqual(p.desqualificados.motivos.map((m) => [m.motivo, m.n, m.leads[0].reabrir]), [['Sem vínculo de emprego', 1, true]]);
  assert.equal((await painel(a, COMERCIAL)).desqualificados.motivos[0].leads[0].reabrir, false);

  const antes = foto(a);
  assert.equal((await transicao(a, { id, acao: 'reabrir-lead' }, COMERCIAL)).status, 403);
  assert.equal(foto(a), antes);
  assert.equal((await transicao(a, { id, acao: 'reabrir-lead' }, COORD_TEC)).status, 200);
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Em qualificação'));
  assert.ok(!bruto(a, id)[dx('MOTDESQ')]);
});

test('ação que a etapa não permite volta 409 e não grava nada; o cartão só oferece o que a etapa deixa', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead');
  const antes = foto(a);
  for (const acao of ['enviar-contrato', 'contrato-assinado', 'pedir-documentos', 'reabrir-lead']) {
    assert.equal((await transicao(a, { id, acao, dados: { advogadoId: RENATA } }, DIRETOR)).status, 409, acao);
  }
  assert.equal(foto(a), antes);
  const k = coluna(await painel(a, COMERCIAL), 'Novo lead').cartoes[0];
  assert.deepEqual(k.acoes, ['qualificar', 'desqualificar']);
  assert.deepEqual(coluna(await painel(a, COORD_ADM), 'Novo lead').cartoes[0].acoes, []);
});

test('follow-up que já estava feito não impede a transição: ela anda e o aviso volta para a tela', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Documentos pendentes', { faltam: [] });
  const f = followup(a, id, { oque: 'Enviar a pasta à advogada', status: 'feito' });
  const r = await transicao(a, { id, acao: 'enviar-pasta', dados: { advogadoId: RENATA }, followupId: f });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.etapa, 'Pasta com a advogada');
  assert.deepEqual(r.corpo.avisos, ['O follow-up não foi marcado como feito: marque à mão na agenda.']);
});

test('a etapa já mudou e o follow-up não pôde ser concluído por falha interna: a resposta é 200 com o aviso, nunca erro', async (t) => {
  const a = await cena(t);
  const D = require('../dominio');
  const id = lead(a, 'Em qualificação');
  const f = followup(a, id, { oque: 'Mandar o contrato' });
  const concluir = D.followups.concluir, erro = console.error;
  const restaurar = () => { D.followups.concluir = concluir; console.error = erro; };
  t.after(restaurar);
  D.followups.concluir = () => { throw new Error('banco travado'); };
  console.error = () => {};
  const r = await transicao(a, { id, acao: 'enviar-contrato', followupId: f });
  restaurar();
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.etapa, r.corpo.avisos], ['Contrato enviado', ['O follow-up não foi marcado como feito: marque à mão na agenda.']]);
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Contrato enviado'));
  assert.equal(a.db.get('SELECT status FROM followups WHERE id = ?', f).status, 'aberto');
});

test('duplo clique: a mesma transição ou a mesma conclusão duas vezes ao mesmo tempo — uma passa, a outra volta 409, e o histórico registra uma vez', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead');
  const duas = await Promise.all([transicao(a, { id, acao: 'qualificar' }), transicao(a, { id, acao: 'qualificar' })]);
  assert.deepEqual(duas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(eventosDe(a, id).filter((e) => e.titulo === 'Lead em qualificação').length, 1);
  const f = followup(a, id);
  const concluir = () => a.post('/api/funil/followup-concluir', { id: f, nota: 'Liguei' }, { usuario: COMERCIAL });
  assert.deepEqual((await Promise.all([concluir(), concluir()])).map((r) => r.status).sort(), [200, 409]);
  assert.equal(eventosDe(a, id).filter((e) => e.titulo === 'Follow-up concluído').length, 1);
});

test('Bitrix24 fora do ar na transição: o erro volta, a etapa não muda e o follow-up continua em aberto', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Documentos pendentes', { faltam: [] });
  const f = followup(a, id, { oque: 'Enviar a pasta à advogada' });
  await painel(a, COMERCIAL);                     // dicionário já guardado: a falha cai na gravação
  const antes = foto(a);
  a.f.falhar('crm.deal.update', 1, 'erro');
  const r = await transicao(a, { id, acao: 'enviar-pasta', dados: { advogadoId: RENATA }, followupId: f });
  assert.ok(r.status >= 500, `${r.status} ${JSON.stringify(r.corpo)}`);
  assert.equal(etapaDe(a, id), idDaEtapa(a, 'Documentos pendentes'));
  assert.equal(a.db.get('SELECT status FROM followups WHERE id = ?', f).status, 'aberto');
  assert.equal(JSON.parse(foto(a)).followups.length, JSON.parse(antes).followups.length);
  assert.equal(JSON.parse(foto(a)).eventos, JSON.parse(antes).eventos);
});

test('advogada agenda follow-up no caso dela, só para ela mesma — também no caso que ainda não tem nada dela no banco', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Pasta com a advogada', { advogado: RENATA, faltam: [] });
  followup(a, id, { responsavel: RENATA, oque: 'Conferir a pasta e dar o aceite' });
  const base = { casoId: id, quando: '2026-12-15', oque: 'Ligar para a cliente', canal: 'Telefone' };
  const r = await a.post('/api/funil/followup-novo', base, { usuario: RENATA });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(a.db.get('SELECT responsavel_id FROM followups WHERE id = ?', r.corpo.id).responsavel_id, String(RENATA));
  const antes = foto(a);
  assert.equal((await a.post('/api/funil/followup-novo', { ...base, responsavelId: String(COMERCIAL) }, { usuario: RENATA })).status, 403);
  assert.equal(foto(a), antes);
  const g = await agenda(a, RENATA);
  assert.deepEqual(g.responsaveis.map((p) => p.id), [String(RENATA)]);

  // caso dela no Bitrix24, sem prazo nem follow-up dela no banco: o negócio que o módulo conferiu vale, e ela agenda
  const semVinculo = lead(a, 'Assinado · reunião', { cliente: 'Bruno K. Dias', advogado: RENATA, faltam: ['ctps'] });
  const r2 = await a.post('/api/funil/followup-novo', { ...base, casoId: semVinculo }, { usuario: RENATA });
  assert.equal(r2.status, 200, JSON.stringify(r2.corpo));
  const novo = a.db.get('SELECT caso_id, cliente, responsavel_id, auto, status FROM followups WHERE id = ?', r2.corpo.id);
  assert.deepEqual([novo.caso_id, novo.cliente, novo.responsavel_id, novo.auto, novo.status], [semVinculo, 'Bruno K. Dias', String(RENATA), 0, 'aberto']);
  assert.equal(eventosDe(a, semVinculo).at(-1).titulo, 'Follow-up agendado');
  assert.ok((await agenda(a, RENATA, '?periodo=semana')).itens.some((f) => f.id === r2.corpo.id && f.casoId === semVinculo && f.caso), 'o follow-up novo aparece na agenda dela, ligado ao caso');

  // o caso de outra advogada e o lead sem advogada continuam fechados para ela: 404, e nada é gravado
  const daBeatriz = lead(a, 'Assinado · reunião', { cliente: 'Gilberto J. Tavares', advogado: BEATRIZ, faltam: ['ctps'] });
  const semAdvogada = lead(a, 'Novo lead', { cliente: 'Carlos E. Souza' });
  const antes2 = foto(a);
  for (const casoId of [daBeatriz, semAdvogada]) assert.equal((await a.post('/api/funil/followup-novo', { ...base, casoId }, { usuario: RENATA })).status, 404, String(casoId));
  assert.equal(foto(a), antes2);
});

// ---------- follow-ups ----------

test('novo follow-up, concluir, adiar e cancelar gravam no banco e no histórico do caso', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Documentos pendentes', { cliente: 'Diego F. Lima', faltam: ['ctps'] });
  const r = await a.post('/api/funil/followup-novo', { casoId: id, quando: '2026-12-15T10:30', oque: 'Cobrar a CTPS', canal: 'Ligação + WhatsApp', responsavelId: String(COMERCIAL), detalhe: 'Pediu para ligar de manhã' }, { usuario: COORD_TEC });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const f = a.db.get('SELECT * FROM followups WHERE id = ?', r.corpo.id);
  assert.deepEqual([f.caso_id, f.cliente, f.oque, f.canal, f.responsavel_id, f.responsavel_nome, f.auto, f.status],
    [id, 'Diego F. Lima', 'Cobrar a CTPS', 'Ligação + WhatsApp', String(COMERCIAL), 'Lúcia Andrade', 0, 'aberto']);
  assert.equal(Date.parse(f.quando), Date.parse('2026-12-15T10:30:00-03:00'));
  assert.equal(eventosDe(a, id).at(-1).titulo, 'Follow-up agendado');

  const adiado = await a.post('/api/funil/followup-adiar', { id: f.id, quando: '2026-12-17', motivo: 'Cliente viajando' }, { usuario: COMERCIAL });
  assert.equal(adiado.status, 200, JSON.stringify(adiado.corpo));
  assert.equal(a.db.get('SELECT quando FROM followups WHERE id = ?', f.id).quando, '2026-12-17');
  assert.equal((await a.post('/api/funil/followup-concluir', { id: f.id, nota: 'Mandou a CTPS' }, { usuario: COMERCIAL })).status, 200);
  const feito = a.db.get('SELECT status, detalhe FROM followups WHERE id = ?', f.id);
  assert.equal(feito.status, 'feito');
  assert.match(feito.detalhe, /Conclusão: Mandou a CTPS/);
  // o que já foi feito não muda mais
  const antes = foto(a);
  assert.equal((await a.post('/api/funil/followup-concluir', { id: f.id }, { usuario: COMERCIAL })).status, 409);
  assert.equal((await a.post('/api/funil/followup-cancelar', { id: f.id, motivo: 'Cliente desistiu' }, { usuario: COMERCIAL })).status, 409);
  assert.equal(foto(a), antes);

  const outro = followup(a, id, { oque: 'Retomar o contato' });
  assert.equal((await a.post('/api/funil/followup-cancelar', { id: outro, motivo: 'Lead pediu para parar' }, { usuario: COMERCIAL })).status, 200);
  assert.equal(a.db.get('SELECT status FROM followups WHERE id = ?', outro).status, 'cancelado');
  assert.deepEqual(eventosDe(a, id).map((e) => e.titulo).slice(-3), ['Follow-up adiado', 'Follow-up concluído', 'Follow-up cancelado']);
});

test('agenda: "Hoje" traz atrasados e os de hoje, "Semana" vai até 6 dias; a comercial abre na dela e pode ver a da equipe', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Contrato enviado', { CONTENVEM: ha(30) });
  const ids = {
    atrasado: followup(a, id, { quando: '2026-12-11', oque: 'Retomar o lead' }),
    hoje: followup(a, id, { quando: '2026-12-14T17:00:00.000Z', oque: 'Reunião de assinatura', canal: 'Videochamada' }),
    semana: followup(a, id, { quando: '2026-12-20', oque: 'Cobrar assinatura', auto: 1 }),
    depois: followup(a, id, { quando: '2026-12-21', oque: 'Ligar de novo' }),
    feito: followup(a, id, { quando: HOJE, oque: 'Já feito', status: 'feito' }),
    equipe: followup(a, id, { quando: HOJE, oque: 'Conferir', responsavel: COORD_TEC }),
  };
  const g = await agenda(a, COMERCIAL);
  assert.deepEqual([g.periodo, g.escopo, g.podeTodos], ['hoje', 'meus', true]);
  assert.deepEqual(g.itens.map((f) => f.id), [ids.atrasado, ids.hoje]);
  assert.deepEqual(g.itens.map((f) => [f.situacao, f.tipo]), [['atrasado', 'contato'], ['hoje', 'reuniao']]);
  assert.equal(g.itens[0].caso.etapa, 'Contrato enviado');
  const s = await agenda(a, COMERCIAL, '?periodo=semana&escopo=todos');
  assert.deepEqual(s.itens.map((f) => f.id), [ids.atrasado, ids.equipe, ids.hoje, ids.semana]);
  assert.equal(s.itens.find((f) => f.id === ids.semana).tipo, 'automatico');
  assert.equal(s.itens.find((f) => f.id === ids.equipe).responsavelPerfil, 'coord_tecnico');
  // a diretoria abre na agenda de todos
  assert.equal((await agenda(a, DIRETOR)).escopo, 'todos');
});

test('agenda: indicadores, documentos que faltam por lead e o estado real das regras automáticas', async (t) => {
  const a = await cena(t);
  lead(a, 'Contrato enviado', { CONTENVEM: ha(30) });
  lead(a, 'Assinado · reunião', { REUNIAOEM: '2026-12-16T17:00:00.000Z', faltam: ['ctps'] });
  lead(a, 'Assinado · reunião', { cliente: 'Paula R. Dias', REUNIAOEM: ha(48), faltam: [] });
  const diego = lead(a, 'Documentos pendentes', { cliente: 'Diego F. Lima', faltam: ['ctps', 'holerites'] });
  lead(a, 'Documentos pendentes', { cliente: 'Rebeca S. Costa', faltam: [] });
  let g = await agenda(a);
  assert.deepEqual(g.indicadores, { assinatura: 1, reunioes: 1, documentos: 1, prontas: 2 });
  assert.deepEqual(g.documentos.casos.map((c) => [c.id, c.faltam]), [[diego, ['CTPS', 'holerites']]]);
  assert.deepEqual(g.documentos.itens, R.checklist('trabalhista').map((i) => i.nome));
  assert.equal(g.regras.ligada, false);
  assert.deepEqual(g.regras.itens.map((r) => r.titulo), ['Assinatura', 'Documentos', 'Pasta completa', 'Lead sem resposta por 5 dias']);
  parametro(a, 'auto_followups', true);
  g = await agenda(a);
  assert.equal(g.regras.ligada, true);
});

// ---------- painel ----------

test('painel: colunas, cartões, fases e indicadores saem dos negócios; o custo do tráfego só para quem vê as despesas', async (t) => {
  const a = await cena(t);
  lead(a, 'Novo lead', { cliente: 'Carlos E. Souza', criadoHa: 0.05 });
  const antigo = lead(a, 'Novo lead', { cliente: 'Taís M. Rocha', criadoHa: 50 });
  lead(a, 'Em qualificação', { cliente: 'Diego F. Lima', VINCULO: 'Auxiliar de cozinha' });
  const atrasado = lead(a, 'Contrato enviado', { cliente: 'Marcos A. Silva', CONTENVEM: ha(25) });
  lead(a, 'Assinado · reunião', { cliente: 'Paula R. Dias', CONTASSEM: ha(3), faltam: ['ctps'] });
  const pronta = lead(a, 'Documentos pendentes', { cliente: 'Rebeca S. Costa', faltam: [], CONTASSEM: ha(40) });
  lead(a, 'Pasta com a advogada', { cliente: 'Renata S. Costa', advogado: RENATA, faltam: [], CONTASSEM: ha(60) });
  for (const [fase, n] of [['Distribuído', 2], ['Audiência inicial', 1], ['Acordo', 1]]) for (let i = 0; i < n; i++) lead(a, 'Protocolada · processo ativo', { cliente: `Processo ${fase} ${i}`, FASEDET: fase, criadoHa: 24 * 40 });
  lead(a, 'Protocolada · processo ativo', { cliente: 'Sem fase', criadoHa: 24 * 40 });
  lead(a, 'Desqualificado', { cliente: 'Simone A. Brito', MOTDESQ: 'Prazo prescricional vencido' });
  // despesas de tráfego pago do mês: a cancelada, a de outra categoria e a do mês passado não contam
  a.f.novo('Despesas', 'Paga', { TITLE: 'Meta Ads', OPPORTUNITY: 3000, VLPAGO: 3200, DESPCAT: 'Tráfego pago', COMPET: '2026-12' });
  a.f.novo('Despesas', 'A pagar', { TITLE: 'Google Ads', OPPORTUNITY: 1000, DESPCAT: 'Tráfego pago', COMPET: '2026-12' });
  a.f.novo('Despesas', 'Cancelada', { TITLE: 'Cancelada', OPPORTUNITY: 5000, DESPCAT: 'Tráfego pago', COMPET: '2026-12' });
  a.f.novo('Despesas', 'Paga', { TITLE: 'Aluguel', OPPORTUNITY: 9000, DESPCAT: 'Aluguel e condomínio', COMPET: '2026-12' });
  a.f.novo('Despesas', 'Paga', { TITLE: 'Meta Ads', OPPORTUNITY: 7000, DESPCAT: 'Tráfego pago', COMPET: '2026-11' });
  followup(a, antigo, { quando: '2026-12-12', oque: 'Retomar o lead' });
  followup(a, pronta, { quando: HOJE, oque: 'Enviar a pasta à advogada' });
  followup(a, pronta, { quando: HOJE, oque: 'Conferir', responsavel: COORD_TEC });
  parametro(a, 'dias_protocolo_trab', 5);

  const p = await painel(a, DIRETOR);
  assert.deepEqual(p.colunas.map((c) => [c.etapa, c.total]), [['Novo lead', 2], ['Em qualificação', 1], ['Contrato enviado', 1], ['Assinado · reunião', 1], ['Documentos pendentes', 1], ['Pasta com a advogada', 1]]);
  // lead novo mais recente primeiro, mas o que pede atenção sobe
  assert.deepEqual(coluna(p, 'Novo lead').cartoes.map((k) => [k.cliente, k.alerta]), [['Taís M. Rocha', 'laranja'], ['Carlos E. Souza', '']]);
  const marcos = coluna(p, 'Contrato enviado').cartoes[0];
  assert.deepEqual([marcos.id, marcos.alerta, marcos.campanha, marcos.pedidos], [atrasado, 'vermelho', 'Meta Ads · Rescisão', ['Rescisão']]);
  assert.deepEqual(coluna(p, 'Em qualificação').cartoes[0].qualificacao, ['período', 'reclamada']);
  assert.deepEqual(coluna(p, 'Assinado · reunião').cartoes[0].faltam, ['CTPS']);
  const rebeca = coluna(p, 'Documentos pendentes').cartoes[0];
  assert.deepEqual([rebeca.alerta, rebeca.faltam, rebeca.proximo.oque], ['verde', [], 'Enviar a pasta à advogada']);
  assert.deepEqual(p.fases.itens.filter((f) => f.n).map((f) => [f.fase, f.n]), [['Distribuído', 2], ['Audiência inicial', 1], ['Acordo', 1]]);
  assert.deepEqual([p.fases.total, p.fases.semFase], [5, 1]);
  assert.deepEqual(p.desqualificados.motivos.map((m) => [m.motivo, m.n]), [['Prazo prescricional vencido', 1]]);
  const i = p.indicadores;
  // contratos do mês: os assinados neste mês (Paula, Rebeca e Renata)
  assert.deepEqual([i.leadsMes, i.leadsHoje, i.qualificados, i.contratos, i.pastas, i.diasProtocolo], [8, 1, 4, 3, 1, 5]);
  assert.equal(i.qualificadosPct, 50);
  assert.deepEqual(i.trafego, { total: 4200, porLead: 525, porContrato: 1400 });
  assert.deepEqual([i.followupsHoje, i.followupsAtrasados], [2, 1]);
  // a comercial não vê o custo e conta só a própria agenda
  const c = (await painel(a, COMERCIAL)).indicadores;
  assert.equal(c.trafego, null);
  assert.deepEqual([c.followupsHoje, c.followupsAtrasados], [1, 1]);
  assert.equal((await painel(a, COORD_TEC)).indicadores.diasProtocolo, 5);
});

test('painel e agenda carregam em lote: com o dobro de negócios, o número de chamadas ao Bitrix24 não cresce', async (t) => {
  const a = await cena(t);
  const etapas = ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes', 'Pasta com a advogada', 'Protocolada · processo ativo', 'Desqualificado'];
  const criar = (rodada) => etapas.forEach((e, i) => { const id = lead(a, e, { cliente: `Cliente ${rodada}${i} da Silva`, advogado: RENATA, faltam: ['ctps'] }); followup(a, id); });
  const contar = async (caminho, usuario) => { const antes = a.f.chamadas.length; assert.equal((await a.get(caminho, { usuario })).status, 200); return a.f.chamadas.length - antes; };
  criar('A');
  // a primeira leitura também traz o dicionário do Bitrix24 (listas e etapas), que fica guardado: não entra na conta
  for (const [caminho, usuario] of [['/api/funil/painel', DIRETOR], ['/api/funil/followups', COMERCIAL], ['/api/funil/painel', RENATA]]) await contar(caminho, usuario);
  const um = [await contar('/api/funil/painel', DIRETOR), await contar('/api/funil/followups', COMERCIAL), await contar('/api/funil/painel', RENATA)];
  criar('B');
  const dois = [await contar('/api/funil/painel', DIRETOR), await contar('/api/funil/followups', COMERCIAL), await contar('/api/funil/painel', RENATA)];
  assert.deepEqual(dois, um);
  assert.ok(um[0] <= 8, `chamadas do painel: ${um[0]}`);
});

// O CRM recém-ligado, sem nenhum lead: a despesa de tráfego do mês, sem lead nem contrato, não vira custo por lead nem por
// contrato, e a porcentagem de qualificados fica vazia (nada dividido por zero).
test('painel, agenda e rotina sem nenhum lead: zeros e listas vazias, sem divisão por zero', async (t) => {
  const a = await cena(t);
  a.f.novo('Despesas', 'Paga', { TITLE: 'Meta Ads', OPPORTUNITY: 3000, VLPAGO: 3000, DESPCAT: 'Tráfego pago', COMPET: '2026-12' });
  const p = await painel(a, DIRETOR);
  assert.deepEqual(p.colunas.map((c) => [c.total, c.cartoes.length, c.foraDaLista]), [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  const i = p.indicadores;
  assert.deepEqual([i.leadsMes, i.leadsHoje, i.qualificados, i.qualificadosPct, i.contratos, i.pastas, i.followupsHoje, i.followupsAtrasados], [0, 0, 0, null, 0, 0, 0, 0]);
  assert.deepEqual(i.trafego, { total: 3000, porLead: null, porContrato: null });
  assert.deepEqual([p.fases.total, p.fases.semFase, p.fases.itens.every((f) => f.n === 0), p.desqualificados.total, p.desqualificados.motivos, p.cortado], [0, 0, true, 0, [], false]);
  const g = await agenda(a, DIRETOR, '?periodo=semana&escopo=todos');
  assert.deepEqual([g.itens, g.mais, g.indicadores, g.documentos.casos, g.leads], [[], 0, { assinatura: 0, reunioes: 0, documentos: 0, prontas: 0 }, [], []]);
  parametro(a, 'auto_followups', true);
  await a.rotina('funil.followups');
  assert.equal(a.db.get('SELECT COUNT(*) AS n FROM followups').n, 0);
});

// Os avisos de cobrança já mandados saem do banco caso a caso: só os dos cartões que vão para a tela, nunca a coluna inteira.
test('painel: coluna com mais de 60 leads mostra 60 cartões e conta os de fora; os avisos são lidos só para os cartões na tela', async (t) => {
  const a = await cena(t);
  const D = require('../dominio');
  for (let i = 0; i < 64; i++) lead(a, 'Documentos pendentes', { cliente: `Cliente ${i} da Silva`, faltam: ['ctps'] });
  const diego = lead(a, 'Documentos pendentes', { cliente: 'Diego F. Lima', faltam: ['ctps'] });
  followup(a, diego, { oque: 'Cobrar documentos', status: 'feito', quando: '2026-12-10', auto: 1 });
  followup(a, diego, { oque: 'Cobrar documentos', quando: HOJE, auto: 1 });
  const listar = D.followups.listar;
  t.after(() => { D.followups.listar = listar; });
  let porCaso = 0;
  D.followups.listar = (ctx, f) => { if (f && f.casoId) porCaso++; return listar(ctx, f); };
  const docs = coluna(await painel(a, COMERCIAL), 'Documentos pendentes');
  D.followups.listar = listar;
  assert.deepEqual([docs.total, docs.cartoes.length, docs.foraDaLista], [65, 60, 5]);
  assert.ok(porCaso <= 60, `leituras do banco por caso: ${porCaso}`);
  // o follow-up de hoje deixa o cartão laranja, e ele sobe para o começo da coluna
  assert.deepEqual([docs.cartoes[0].cliente, docs.cartoes[0].alerta, docs.cartoes[0].avisos], ['Diego F. Lima', 'laranja', 2]);
});

// ---------- selo ----------

test('selo do menu: atrasados e de hoje — os da comercial para ela, os de todos para quem cuida da equipe', async (t) => {
  const a = await cena(t);
  const id = lead(a, 'Novo lead', { advogado: RENATA });
  followup(a, id, { quando: '2026-12-10' });
  followup(a, id, { quando: HOJE });
  followup(a, id, { quando: '2026-12-15' });
  followup(a, id, { quando: HOJE, status: 'feito' });
  followup(a, id, { quando: HOJE, responsavel: COORD_TEC });
  followup(a, id, { quando: HOJE, responsavel: RENATA });
  const selo = async (usuario) => (await a.get('/api/selos', { usuario })).corpo.followup;
  assert.equal(await selo(COMERCIAL), 2);
  assert.equal(await selo(DIRETOR), 4);
  assert.equal(await selo(COORD_TEC), 4);
  assert.equal(await selo(RENATA), 1);
  assert.equal(await selo(FINANCEIRO), 0);
});

// ---------- rotina dos follow-ups automáticos ----------

test('rotina: com a automação desligada não cria nada', async (t) => {
  const a = await cena(t);
  lead(a, 'Contrato enviado', { CONTENVEM: ha(80) });
  lead(a, 'Novo lead');
  const antes = foto(a);
  assert.deepEqual(await a.rotina('funil.followups'), { motivo: 'desligada', criados: [], concluidos: [], falhas: [] });
  parametro(a, 'auto_followups', false);
  assert.deepEqual(await a.rotina('funil.followups'), { motivo: 'desligada', criados: [], concluidos: [], falhas: [] });
  assert.equal(foto(a), antes);
});

test('rotina: cobra a assinatura em 24h e de novo em 72h, para a comercial, sem nunca duplicar', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const id = lead(a, 'Contrato enviado', { CONTENVEM: ha(20), criadoHa: 40 });
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 0, 'antes de 24h, nada');

  a.relogio.mais(5);                              // 25h
  await a.rotina('funil.followups');
  await a.rotina('funil.followups');
  let l = followupsDe(a, id);
  assert.deepEqual(l.map((f) => [f.oque, f.auto, f.responsavel_id, f.status, f.quando]), [['Cobrar assinatura', 1, String(COMERCIAL), 'aberto', '2026-12-14']]);
  assert.equal(eventosDe(a, id).at(-1).titulo, 'Follow-up agendado');

  a.relogio.mais(50);                             // 75h, o primeiro ainda em aberto: não cria outro
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 1);
  assert.equal((await a.post('/api/funil/followup-concluir', { id: l[0].id, nota: 'Mandei pelo WhatsApp' }, { usuario: COMERCIAL })).status, 200);
  await a.rotina('funil.followups');
  l = followupsDe(a, id);
  assert.deepEqual(l.map((f) => [f.oque, f.status]), [['Cobrar assinatura', 'feito'], ['Cobrar assinatura', 'aberto']]);
  assert.match(l[1].detalhe, /72h/);

  assert.equal((await a.post('/api/funil/followup-concluir', { id: l[1].id }, { usuario: COMERCIAL })).status, 200);
  a.relogio.mais(48);
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 2, 'depois do segundo lembrete a tarefa é da comercial');
});

test('rotina: documentos a cada 2 dias úteis com a lista do que falta; pasta completa avisa a comercial e depois a advogada', async (t) => {
  const a = await cena(t, { relogio: relogio('2026-12-11T15:00:00.000Z') });       // sexta-feira
  parametro(a, 'auto_followups', true);
  const id = lead(a, 'Documentos pendentes', { faltam: ['ctps', 'holerites'], criadoHa: 24 * 10 });
  a.f.negocios.get(id).MOVED_TIME = '2026-12-11T15:00:00.000Z';
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 0);
  a.relogio.ir('2026-12-14T15:00:00.000Z');       // segunda: 1 dia útil
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 0);
  a.relogio.ir('2026-12-15T15:00:00.000Z');       // terça: 2 dias úteis
  await a.rotina('funil.followups');
  await a.rotina('funil.followups');
  let l = followupsDe(a, id);
  assert.deepEqual(l.map((f) => [f.oque, f.quando]), [['Cobrar documentos', '2026-12-15']]);
  assert.match(l[0].detalhe, /Faltam: CTPS, holerites · 1º aviso/);
  assert.equal((await a.post('/api/funil/followup-concluir', { id: l[0].id }, { usuario: COMERCIAL })).status, 200);
  a.relogio.ir('2026-12-16T15:00:00.000Z');
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 1, 'só depois de mais 2 dias úteis');
  a.relogio.ir('2026-12-17T15:00:00.000Z');
  await a.rotina('funil.followups');
  l = followupsDe(a, id);
  assert.equal(l.length, 2);
  assert.match(l[1].detalhe, /2º aviso/);

  // checklist completo: a cobrança para e a comercial recebe "Enviar pasta à advogada"
  assert.equal((await a.post('/api/funil/followup-cancelar', { id: l[1].id, motivo: 'Cliente mandou tudo' }, { usuario: COMERCIAL })).status, 200);
  a.f.negocios.get(id)[dx('CHECKLIST')] = checklist([]);
  await a.rotina('funil.followups');
  l = followupsDe(a, id);
  assert.deepEqual(l.at(-1).oque, 'Enviar pasta à advogada');
  // automático, mas quem envia a pasta é gente: a linha oferece "Enviar pasta", não o lembrete do WhatsApp
  assert.deepEqual((await agenda(a, COMERCIAL)).itens.filter((f) => f.casoId === id).map((f) => [f.auto, f.tipo, f.caso.enviarPasta]), [[true, 'pasta', true]]);
  await a.rotina('funil.followups');
  assert.equal(followupsDe(a, id).length, 3);

  // pasta enviada: a advogada recebe "Conferir a pasta e dar o aceite"
  assert.equal((await transicao(a, { id, acao: 'enviar-pasta', dados: { advogadoId: RENATA }, followupId: l.at(-1).id })).status, 200);
  await a.rotina('funil.followups');
  await a.rotina('funil.followups');
  l = followupsDe(a, id);
  assert.deepEqual(l.at(-1).oque, 'Conferir a pasta e dar o aceite');
  assert.equal(l.at(-1).responsavel_id, String(RENATA));
  assert.equal(l.filter((f) => f.oque === 'Conferir a pasta e dar o aceite').length, 1);
  assert.deepEqual((await agenda(a, RENATA)).itens.map((f) => [f.casoId, f.auto, f.tipo]), [[id, true, 'conferir']]);
});

test('rotina: aceite dado na pasta trabalhista marca como feito o "Conferir a pasta e dar o aceite" automático, uma vez só', async (t) => {
  const a = await cena(t);
  const CONFERIR = 'Conferir a pasta e dar o aceite';
  parametro(a, 'auto_followups', true);
  const ids = {};
  for (const [nome, cliente] of [['dela', 'Ana P. Souza'], ['semAceite', 'Bruno K. Dias'], ['protocolada', 'Carla M. Reis']]) {
    ids[nome] = lead(a, 'Pasta com a advogada', { cliente, advogado: RENATA, faltam: [], DISTEM: ha(3) });
  }
  // o mesmo pedido agendado à mão não é da regra: fica como está
  const manual = followup(a, ids.dela, { responsavel: RENATA, oque: CONFERIR, criado: ha(2) });
  const porCaso = (l) => [...l].sort((x, y) => x.casoId - y.casoId);
  const r1 = await a.rotina('funil.followups');
  assert.deepEqual(porCaso(r1.criados).map((c) => [c.casoId, c.oque, c.responsavelId]), Object.values(ids).map((id) => [id, CONFERIR, String(RENATA)]));
  assert.deepEqual(r1.concluidos, []);
  const automatico = (id) => a.db.get('SELECT * FROM followups WHERE caso_id = ? AND auto = 1 AND oque = ?', id, CONFERIR);

  // a advogada dá o aceite na pasta trabalhista (é lá que ACEITEEM é gravado); outra pasta já foi até protocolada antes desta rodada
  a.relogio.mais(1);
  const aceite = a.relogio().toISOString();
  bruto(a, ids.dela)[dx('ACEITEEM')] = aceite;
  Object.assign(bruto(a, ids.protocolada), { [dx('ACEITEEM')]: aceite, STAGE_ID: idDaEtapa(a, 'Protocolada · processo ativo') });

  // com a automação desligada, nada é concluído
  parametro(a, 'auto_followups', false);
  let antes = foto(a);
  assert.deepEqual(await a.rotina('funil.followups'), { motivo: 'desligada', criados: [], concluidos: [], falhas: [] });
  assert.equal(foto(a), antes);

  parametro(a, 'auto_followups', true);
  const r2 = await a.rotina('funil.followups');
  assert.deepEqual(r2.criados, []);
  assert.deepEqual(porCaso(r2.concluidos), [ids.dela, ids.protocolada].map((id) => ({ casoId: id, id: automatico(id).id, oque: CONFERIR })));
  for (const id of [ids.dela, ids.protocolada]) {
    const f = automatico(id);
    assert.deepEqual([f.status, f.feito_por, f.feito_em], ['feito', 'Automação', aceite]);
    assert.match(f.detalhe, /Conclusão: Aceite dado na pasta trabalhista/);
    assert.deepEqual(eventosDe(a, id).at(-1), { titulo: 'Follow-up concluído', texto: `${CONFERIR} — Aceite dado na pasta trabalhista`, quem_id: '0' });
  }
  assert.equal(a.db.get('SELECT status FROM followups WHERE id = ?', manual).status, 'aberto');
  assert.equal(automatico(ids.semAceite).status, 'aberto');
  assert.deepEqual((await agenda(a, RENATA)).itens.map((f) => f.casoId).sort((x, y) => x - y), [ids.dela, ids.semAceite].sort((x, y) => x - y));

  // uma vez só: as rodadas seguintes não concluem de novo nem agendam outro "Conferir a pasta"
  antes = foto(a);
  assert.deepEqual(await a.rotina('funil.followups'), { motivo: '', criados: [], concluidos: [], falhas: [] });
  assert.deepEqual(await a.rotina('funil.followups'), { motivo: '', criados: [], concluidos: [], falhas: [] });
  assert.equal(foto(a), antes);
  assert.equal(a.db.get("SELECT COUNT(*) AS n FROM auditoria WHERE acao = 'followups.concluir'").n, 2);
});

test('rotina: lead novo recebe o primeiro contato; parado 5 dias sem nada em aberto, a última tentativa', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const novo = lead(a, 'Novo lead', { criadoHa: 1 });
  const parado = lead(a, 'Em qualificação', { criadoHa: 24 * 6, comercial: '' });
  followup(a, parado, { oque: 'Ligar', status: 'feito', criado: ha(24 * 6) });
  const ocupado = lead(a, 'Em qualificação', { criadoHa: 24 * 6 });
  followup(a, ocupado, { oque: 'Ligar amanhã', quando: '2026-12-15' });
  await a.rotina('funil.followups');
  await a.rotina('funil.followups');
  assert.deepEqual(followupsDe(a, novo).map((f) => [f.oque, f.auto, f.responsavel_id]), [['Primeiro contato', 1, String(COMERCIAL)]]);
  // sem comercial no caso, a tarefa vai para a primeira comercial ativa
  assert.deepEqual(followupsDe(a, parado).filter((f) => f.auto).map((f) => [f.oque, f.responsavel_id]), [['Última tentativa de contato', String(COMERCIAL)]]);
  assert.deepEqual(followupsDe(a, ocupado).map((f) => f.oque), ['Ligar amanhã']);
});

// D.followups.listar sem filtro de caso devolve no máximo 5.000 linhas, as mais antigas. Com o banco cheio de follow-ups
// antigos, o que a regra acabou de agendar ficaria de fora da lista e ela agendaria de novo a cada rodada.
test('com mais de 5.000 follow-ups antigos no banco, a rotina não agenda em dobro e o cartão mostra o próximo follow-up e os avisos', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const velho = lead(a, 'Desqualificado', { cliente: 'Lead Antigo', MOTDESQ: 'Outro', criadoHa: 24 * 400 });
  a.db.tx(() => {
    for (let i = 0; i < 5001; i++) {
      a.db.ins('followups', { caso_id: velho, cliente: 'Lead Antigo', quando: '2025-11-01', oque: 'Ligar', detalhe: '', responsavel_id: String(COMERCIAL), responsavel_nome: 'Lúcia Andrade', canal: 'WhatsApp', auto: 0, status: 'feito', criado_em: '2025-11-01T12:00:00.000Z' });
    }
  });
  const contrato = lead(a, 'Contrato enviado', { cliente: 'Bruno K. Dias', CONTENVEM: ha(30), criadoHa: 40 });
  const novo = lead(a, 'Novo lead', { cliente: 'Carla M. Reis', criadoHa: 1 });
  const docs = lead(a, 'Documentos pendentes', { cliente: 'Diego F. Lima', faltam: ['ctps'], criadoHa: 24 * 10 });
  followup(a, docs, { oque: 'Cobrar documentos', status: 'feito', quando: '2026-12-08', auto: 1, criado: ha(24 * 6) });
  followup(a, docs, { oque: 'Cobrar documentos', quando: HOJE, auto: 1, criado: ha(2) });
  for (let i = 0; i < 3; i++) await a.rotina('funil.followups');
  assert.deepEqual(followupsDe(a, contrato).map((f) => [f.oque, f.status]), [['Cobrar assinatura', 'aberto']]);
  assert.deepEqual(followupsDe(a, novo).map((f) => [f.oque, f.status]), [['Primeiro contato', 'aberto']]);
  assert.equal(followupsDe(a, docs).length, 2, 'a cobrança em aberto não se repete');
  const p = await painel(a, COMERCIAL);
  assert.equal(coluna(p, 'Novo lead').cartoes[0].proximo.oque, 'Primeiro contato');
  assert.equal(coluna(p, 'Contrato enviado').cartoes[0].proximo.oque, 'Cobrar assinatura');
  const diego = coluna(p, 'Documentos pendentes').cartoes[0];
  assert.deepEqual([diego.proximo.oque, diego.avisos], ['Cobrar documentos', 2]);
});

// Sem contato no negócio, o cliente do follow-up é o título do negócio (até 255 caracteres no Bitrix24), e D.followups.criar
// aceita 120: sem encurtar, a rotina parava nesse lead a cada rodada e a agenda não aceitava follow-up para ele.
test('cliente com nome de mais de 120 caracteres (negócio sem contato): a rotina e o "+ Novo follow-up" agendam com o nome encurtado', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const antes = lead(a, 'Novo lead', { cliente: 'Ana P. Souza', criadoHa: 2 });
  const longo = lead(a, 'Novo lead', { CONTACT_ID: '', TITLE: `${'Maria Aparecida dos Santos Oliveira '.repeat(5)}— Reclamação trabalhista`, criadoHa: 2 });
  const depois = lead(a, 'Novo lead', { cliente: 'Bia R. Lima', criadoHa: 2 });
  const r = await a.rotina('funil.followups');
  assert.deepEqual(r.falhas, []);
  for (const id of [antes, longo, depois]) assert.deepEqual(followupsDe(a, id).map((f) => f.oque), ['Primeiro contato']);
  const nome = followupsDe(a, longo)[0].cliente;
  assert.ok(nome.length === 120 && nome.endsWith('…') && nome.startsWith('Maria Aparecida dos Santos Oliveira Maria'), nome);
  const novo = await a.post('/api/funil/followup-novo', { casoId: longo, quando: '2026-12-15', oque: 'Ligar de novo', canal: 'WhatsApp' }, { usuario: COMERCIAL });
  assert.equal(novo.status, 200, JSON.stringify(novo.corpo));
  assert.equal(a.db.get('SELECT cliente FROM followups WHERE id = ?', novo.corpo.id).cliente, nome);
});

// O caso que o domínio recusa no meio da rodada fica em "falhas" (e no registro) e não segura os casos depois dele; a rodada
// seguinte agenda só o que faltou. Falha do sistema (sem status) para a rodada.
test('rotina: o caso que falha no meio da rodada não segura os outros, e a rodada seguinte agenda só o que faltou', async (t) => {
  const a = await cena(t);
  const D = require('../dominio');
  parametro(a, 'auto_followups', true);
  const ids = ['Ana P. Souza', 'Bia R. Lima', 'Caio T. Reis'].map((cliente) => lead(a, 'Novo lead', { cliente, criadoHa: 2 }));
  const meio = ids[1], criar = D.followups.criar, erro = console.error;
  const restaurar = () => { D.followups.criar = criar; console.error = erro; };
  t.after(restaurar);
  const registro = [];
  D.followups.criar = (ctx, p, op) => {
    if (Number(p.casoId) === meio) throw Object.assign(new Error('Cliente: no máximo 120 caracteres.'), { status: 400 });
    return criar(ctx, p, op);
  };
  console.error = (m) => registro.push(String(m));
  const r1 = await a.rotina('funil.followups');
  restaurar();
  assert.deepEqual(r1.falhas.map((f) => f.casoId), [meio]);
  assert.deepEqual(ids.map((id) => followupsDe(a, id).length), [1, 0, 1]);
  assert.ok(registro.some((m) => m.includes(`pulou o lead ${meio}`)), registro.join(' | '));
  const r2 = await a.rotina('funil.followups');
  assert.deepEqual([r2.falhas, r2.criados.map((c) => c.casoId)], [[], [meio]]);
  assert.deepEqual(ids.map((id) => followupsDe(a, id).map((f) => f.oque)), [['Primeiro contato'], ['Primeiro contato'], ['Primeiro contato']]);
  const outro = lead(a, 'Novo lead', { cliente: 'Davi S. Melo', criadoHa: 1 });
  D.followups.criar = () => { throw new Error('disco cheio'); };
  await assert.rejects(a.rotina('funil.followups'), /disco cheio/);
  restaurar();
  assert.equal(followupsDe(a, outro).length, 0);
});

// Perto da meia-noite o dia é o de Brasília: às 23h30 ainda é hoje; meia hora depois da meia-noite, o follow-up de ontem está
// atrasado, o lead de ontem já não é "de hoje" e o que a rotina agenda vale para o dia novo.
test('virada do dia em Brasília: quadro, agenda e rotina contam pelo dia de Brasília, não pelo de Greenwich', async (t) => {
  const a = await cena(t, { relogio: relogio('2026-12-15T02:30:00.000Z') });      // 14/12, 23h30 em Brasília
  const noite = lead(a, 'Novo lead', { cliente: 'Lead da Noite', DATE_CREATE: '2026-12-15T01:00:00.000Z' });   // 14/12, 22h
  followup(a, noite, { quando: '2026-12-14', oque: 'Ligar hoje', criado: '2026-12-15T01:10:00.000Z' });
  followup(a, noite, { quando: '2026-12-15', oque: 'Ligar amanhã', criado: '2026-12-15T01:10:00.000Z' });
  let p = await painel(a, COMERCIAL);
  assert.deepEqual([p.hoje, p.mes, p.indicadores.leadsMes, p.indicadores.leadsHoje, p.indicadores.followupsHoje, p.indicadores.followupsAtrasados], ['2026-12-14', '2026-12', 1, 1, 1, 0]);
  assert.deepEqual((await agenda(a, COMERCIAL)).itens.map((f) => [f.oque, f.situacao]), [['Ligar hoje', 'hoje']]);
  assert.equal((await a.get('/api/selos', { usuario: COMERCIAL })).corpo.followup, 1);

  a.relogio.ir('2026-12-15T03:30:00.000Z');                                        // 15/12, 0h30 em Brasília
  p = await painel(a, COMERCIAL);
  assert.deepEqual([p.hoje, p.indicadores.leadsHoje, p.indicadores.followupsHoje, p.indicadores.followupsAtrasados], ['2026-12-15', 0, 1, 1]);
  assert.deepEqual((await agenda(a, COMERCIAL)).itens.map((f) => [f.oque, f.situacao]), [['Ligar hoje', 'atrasado'], ['Ligar amanhã', 'hoje']]);
  parametro(a, 'auto_followups', true);
  const outro = lead(a, 'Novo lead', { cliente: 'Lead da Madrugada', DATE_CREATE: '2026-12-15T03:20:00.000Z' });
  await a.rotina('funil.followups');
  assert.deepEqual(followupsDe(a, outro).map((f) => [f.oque, f.quando]), [['Primeiro contato', '2026-12-15']]);
});

// A rotina roda a cada 30 minutos: lê do Bitrix24 as etapas em que age (as colunas do quadro) e, pelo id, os casos com
// "Conferir a pasta" automático em aberto. O histórico (desqualificados e encerrados) só cresce e não entra nessa conta.
test('rotina: lê só os leads em que age — o histórico de desqualificados e encerrados não aumenta as chamadas ao Bitrix24', async (t) => {
  const a = await cena(t);
  parametro(a, 'auto_followups', true);
  const historico = (rodada) => {
    for (let i = 0; i < 120; i++) lead(a, i % 3 ? 'Desqualificado' : 'Encerrada sem êxito', { cliente: `Cliente ${rodada}${i} da Silva`, criadoHa: 24 * 60 });
  };
  const rodar = async () => { const antes = a.f.chamadas.length, r = await a.rotina('funil.followups'); return { r, n: a.f.chamadas.length - antes }; };
  historico('A');
  await rodar();                                   // aquece o que o cliente do Bitrix24 guarda (dicionário e usuários)
  const ana = lead(a, 'Novo lead', { cliente: 'Ana P. Souza', criadoHa: 1 });
  const um = await rodar();
  historico('B');
  const bia = lead(a, 'Novo lead', { cliente: 'Bia R. Lima', criadoHa: 1 });
  const dois = await rodar();
  assert.deepEqual(um.r.criados.map((c) => [c.casoId, c.oque]), [[ana, 'Primeiro contato']]);
  assert.deepEqual(dois.r.criados.map((c) => [c.casoId, c.oque]), [[bia, 'Primeiro contato']]);
  assert.equal(dois.n, um.n, `com o dobro de histórico, a rotina passou de ${um.n} para ${dois.n} chamadas ao Bitrix24`);
  assert.ok(um.n <= 2, `a rotina fez ${um.n} chamadas ao Bitrix24 para cuidar de um lead em aberto`);
});

// O Bitrix24 devolve do negócio mais novo para o mais antigo e a leitura para em 3.000: o que está em aberto é lido à parte do
// histórico, para o lead antigo que ainda espera alguém não sair da rotina, do quadro nem da agenda.
test('lead em aberto mais antigo que os 3.000 negócios mais novos do funil: a rotina cuida dele, o quadro e a agenda o mostram, e o painel avisa do corte', async (t) => {
  const a = await cena(t);
  const original = console.error;
  console.error = () => {};                        // o cliente do Bitrix24 registra o corte da lista: aqui ele é esperado
  t.after(() => { console.error = original; });
  parametro(a, 'auto_followups', true);
  const antigo = lead(a, 'Novo lead', { cliente: 'Pessoa Antiga', criadoHa: 2 });
  let p = await painel(a, DIRETOR);
  assert.equal(p.cortado, false);
  for (let i = 0; i < 3001; i++) a.f.novo(FUNIL, 'Desqualificado', { TITLE: `Lead ${i} — Reclamação trabalhista`, DATE_CREATE: ha(1) });
  const r = await a.rotina('funil.followups');
  assert.deepEqual(r.criados.map((c) => [c.casoId, c.oque]), [[antigo, 'Primeiro contato']]);
  p = await painel(a, DIRETOR);
  assert.deepEqual(coluna(p, 'Novo lead').cartoes.map((k) => k.id), [antigo]);
  assert.equal(p.cortado, true);
  const ag = await agenda(a, COMERCIAL);
  assert.deepEqual(ag.leads.map((l) => l.id), [antigo]);
  assert.deepEqual(ag.itens.map((f) => [f.casoId, f.oque, f.caso && f.caso.etapa]), [[antigo, 'Primeiro contato', 'Novo lead']]);
});

// A agenda lê pelo id o caso de cada follow-up da lista que está fora das colunas (protocolado, desqualificado): a linha
// continua com a etapa do caso, sem ler o funil inteiro.
test('agenda: follow-up de caso fora das colunas (protocolado ou desqualificado) mostra a etapa do caso', async (t) => {
  const a = await cena(t);
  const protocolado = lead(a, 'Protocolada · processo ativo', { cliente: 'Carla M. Reis', advogado: RENATA });
  const desqualificado = lead(a, 'Desqualificado', { cliente: 'Davi L. Prado' });
  const novo = lead(a, 'Novo lead', { cliente: 'Ana P. Souza' });
  for (const id of [protocolado, desqualificado, novo]) followup(a, id);
  const ag = await agenda(a, COMERCIAL);
  assert.deepEqual(ag.itens.map((f) => [f.casoId, f.caso && f.caso.etapa]).sort((x, y) => x[0] - y[0]),
    [[protocolado, 'Protocolada · processo ativo'], [desqualificado, 'Desqualificado'], [novo, 'Novo lead']].sort((x, y) => x[0] - y[0]));
  assert.deepEqual(ag.leads.map((l) => l.id), [novo]);
});

// ---------- modo de exemplo ----------

test('modo de exemplo: a persona comercial vê o funil e a agenda da página 17 e 18 com os dados de exemplo', async (t) => {
  const a = await montar({ modulos: ['funil'], demo: { criar: (o) => require('../demo').criar({ ...o, extensoes: ['funil'] }) } });
  t.after(() => a.fechar());
  const o = { usuario: DIRETOR, demo: true, persona: COMERCIAL };
  const p = await a.get('/api/funil/painel', o);
  assert.equal(p.status, 200, JSON.stringify(p.corpo));
  assert.deepEqual(p.corpo.colunas.map((c) => c.etapa), ['Novo lead', 'Em qualificação', 'Contrato enviado', 'Assinado · reunião', 'Documentos pendentes', 'Pasta com a advogada']);
  assert.ok(p.corpo.colunas.every((c) => c.total > 0));
  assert.ok(coluna(p.corpo, 'Novo lead').cartoes.some((k) => k.cliente === 'Carlos E. Souza'));
  assert.ok(p.corpo.fases.total > 0 && p.corpo.desqualificados.total > 0);
  const g = await a.get('/api/funil/followups', o);
  assert.equal(g.status, 200);
  assert.ok(g.corpo.itens.length > 0 && g.corpo.itens.every((f) => f.responsavelId === String(COMERCIAL)));
  // a persona advogada só vê os casos dela
  const r = await a.get('/api/funil/painel', { ...o, persona: RENATA });
  assert.ok(r.corpo.colunas.flatMap((c) => c.cartoes).every((k) => k.advogadoId === String(RENATA)));
});

test('contrato enviado e assinado com a data informada: grava o dia certo, recusa data futura e assinatura antes do envio', async (t) => {
  const a = await cena(t), id = lead(a, 'Em qualificação');
  const antes = foto(a);
  for (const enviadoEm of ['2026-12-15', '2026-02-30', 'ontem', ['2026-12-10']]) assert.equal((await transicao(a, { id, acao: 'enviar-contrato', dados: { enviadoEm } })).status, 400, String(enviadoEm));
  assert.equal(foto(a), antes);
  assert.equal((await transicao(a, { id, acao: 'enviar-contrato', dados: { enviadoEm: '2026-12-10' } })).status, 200);
  assert.equal(new Date(bruto(a, id)[dx('CONTENVEM')]).toISOString(), '2026-12-10T15:00:00.000Z');
  assert.match(eventosDe(a, id).pop().texto, /10\/12\/2026/);
  for (const assinadoEm of ['2026-12-15', '2026-12-09']) assert.equal((await transicao(a, { id, acao: 'contrato-assinado', dados: { assinadoEm } })).status, 400, assinadoEm);
  assert.equal((await transicao(a, { id, acao: 'contrato-assinado', dados: { assinadoEm: HOJE } })).status, 200);
  assert.equal(new Date(bruto(a, id)[dx('CONTASSEM')]).toISOString(), AGORA, 'hoje vale o instante de agora');
});

test('follow-up automático sem comercial ativo vai para a diretoria; sem diretoria também, fica registrado em falhas', async (t) => {
  const a = await cena(t), id = lead(a, 'Novo lead');
  parametro(a, 'auto_followups', true);
  a.db.run("UPDATE colaboradores SET ativo = 0 WHERE perfil IN ('comercial', 'diretor')");
  const original = console.error, linhas = [];
  console.error = (...x) => linhas.push(x.join(' '));
  let r;
  try { r = await a.rotina('funil.followups'); } finally { console.error = original; }
  assert.deepEqual([r.criados.length, r.falhas], [0, [{ casoId: id, erro: 'Nenhum comercial nem diretor ativo no CRM para receber o follow-up.' }]]);
  assert.equal(linhas.filter((l) => /sem follow-up automático/.test(l)).length, 1);
  a.db.run("UPDATE colaboradores SET ativo = 1 WHERE perfil = 'diretor'");
  await a.rotina('funil.followups');
  await a.rotina('funil.followups');
  const f = followupsDe(a, id);
  assert.deepEqual([f.length, f[0].responsavel_id], [1, String(DIRETOR)]);
  assert.match(f[0].detalhe, /veio para a diretoria/);
});
