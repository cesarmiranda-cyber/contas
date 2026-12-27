'use strict';
// Módulo "prazo" (crm/modulos/prazo.js): a tela #prazo/<id> da página 12. Acesso (sem perfil, perfil sem acesso,
// "próprios"), entrada conferida no servidor, cada ação no caminho feliz (conferindo o Bitrix24 de mentira e o banco),
// recusas que não gravam nada, as regras da tela (o que cada um pode fazer, protocolar ao cumprir, aderência dos modelos)
// e o custo: abrir o prazo não faz mais chamadas ao Bitrix24 quando o CRM tem o dobro de negócios.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const { montar } = require('./apoio');
const IDS = require('../../bitrix/ids.json');

const AGORA = '2026-12-03T13:00:00.000Z';          // quinta-feira, 10h em Brasília
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const PDF = PDF_BYTES.toString('base64');
const DOCX_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('peça em Word')]);
const DOCX = DOCX_BYTES.toString('base64');
const CNJ = '5001234-59.2026.8.21.0001';

async function cena(t, opcoes = {}) {
  const a = await montar({ modulos: ['prazo'], relogio: () => new Date(AGORA), ...opcoes });
  t.after(() => a.fechar());
  const f = a.f, db = a.db, RM = a.empresas['Revisa Mais Consultoria'];
  let serie = 0;
  // Um caso como o Bitrix24 o guarda. empresa: null = sem parceira.
  function caso(o = {}) {
    const n = ++serie, funil = o.funil || 'Indicações', cliente = o.cliente || 'Ana Paula Ribeiro';
    const contato = f.contato({ nome: cliente, cpf: '529.982.247-25' });
    return f.novo(funil, o.etapa || 'Protocolada · processo ativo', {
      TITLE: `${cliente} — caso ${n}`, CONTACT_ID: contato,
      ...(funil === 'Indicações' && o.empresa !== null ? { COMPANY_ID: o.empresa || RM } : {}),
      NUMERO: `SOL-2026-0${100 + n}`, ...(funil === 'Indicações' ? { TESE: o.tese || 'Revisão de veículos' } : {}),
      ADVOGADO: o.advogado || '905', ...o.campos,
    });
  }
  const prazo = (casoId, o = {}) => db.ins('prazos', {
    caso_id: casoId, funil: 'Indicações', cliente: 'Ana Paula Ribeiro', processo: '', parceira: '', tese: 'Revisão de veículos', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0,
    advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: '2026-11-25', data_interna: '2026-12-07', data_fatal: '2026-12-10', status: 'aberto', criado_por: 'teste', criado_em: AGORA, ...o,
  });
  const linha = (id) => ({ ...db.get('SELECT * FROM prazos WHERE id = ?', id) });
  const titulos = (casoId) => db.all('SELECT titulo FROM eventos WHERE caso_id = ? ORDER BY id', casoId).map((e) => e.titulo);
  // Tudo o que uma ação poderia gravar, no Bitrix24 de mentira e no banco.
  const foto = () => JSON.parse(JSON.stringify({
    negocios: [...f.negocios.values()], comentarios: [...f.comentarios.values()], arquivos: [...f.arquivos.keys()], pastas: [...f.pastas.keys()],
    ...Object.fromEntries(['prazos', 'eventos', 'consultas', 'consulta_msgs', 'auditoria'].map((n) => [n, db.all(`SELECT * FROM ${n} ORDER BY 1`).filter((l) => l.acao !== 'arquivo.baixado')])),
  }));
  async function recusa(pedido, status, trecho) {
    const antes = foto();
    const r = await pedido();
    assert.equal(r.status, status, JSON.stringify(r.corpo));
    if (trecho) assert.match(r.corpo.erro || JSON.stringify(r.corpo), trecho);
    assert.deepEqual(foto(), antes, 'a recusa gravou alguma coisa');
    return r;
  }
  const abrir = (id, o = {}) => a.get(`/api/prazo/abrir?id=${id}${o.busca ? `&busca=${encodeURIComponent(o.busca)}` : ''}${o.aba ? `&aba=${o.aba}` : ''}`, { usuario: o.usuario || 905 });
  const post = (rota, corpo, usuario = 905, op = {}) => a.post(`/api/prazo/${rota}`, corpo, { usuario, ...op });
  const naEtapa = (casoId, nome, funil = 'Indicações') => f.negocios.get(casoId).STAGE_ID === f.etapa(funil, nome);
  const doDrive = (nome) => [...f.arquivos.values()].find((x) => x.NAME === nome);
  const pastaDe = (arquivo) => f.pastas.get(Number(arquivo.PARENT_ID)).NAME;
  return { a, f, db, RM, caso, prazo, linha, titulos, foto, recusa, abrir, post, naEtapa, doDrive, pastaDe };
}

// ---------- acesso ----------
// O comercial (906) só alcança os casos do funil Trabalhista: o prazo de Indicações não existe para ele (revisão de segurança da base).
test('acesso: sem perfil e perfil sem prazos recebem 403; quem só vê abre mas não altera', async (t) => {
  const c = await cena(t);
  const p = c.prazo(c.caso());
  const trab = c.prazo(c.caso({ funil: 'Trabalhista', cliente: 'Rui T. Campos' }), { funil: 'Trabalhista', cliente: 'Rui T. Campos', tese: 'Trabalhista' });
  assert.equal((await c.abrir(p, { usuario: 999 })).status, 403);
  assert.equal((await c.abrir(p, { usuario: 904 })).status, 403, 'financeiro não tem prazos');
  assert.equal((await c.post('reagendar', { id: p, data: '2026-12-08', motivo: 'motivo qualquer válido' }, 999)).status, 403);
  assert.equal((await c.abrir(p, { usuario: 906 })).status, 404, 'o comercial não vê o prazo de Indicações');
  for (const [quem, prazo] of [[903, p], [906, trab]]) {
    const r = await c.abrir(prazo, { usuario: quem });
    assert.equal(r.status, 200, `perfil ${quem} vê os prazos`);
    assert.equal(r.corpo.acoes.reagendar.pode, false);
    assert.match(r.corpo.acoes.reagendar.motivo, /sem alterar/);
    await c.recusa(() => c.post('reagendar', { id: prazo, data: '2026-12-08', motivo: 'motivo qualquer válido' }, quem), 403);
    await c.recusa(() => c.post('cumprir', { id: prazo, semProtocolo: 'ciência de decisão sem peça' }, quem), 403);
  }
});

test('"próprios": outro advogado não abre, não baixa e não mexe no prazo da colega', async (t) => {
  const c = await cena(t);
  const p = c.prazo(c.caso());
  assert.equal((await c.abrir(p)).status, 200);
  assert.equal((await c.abrir(p, { usuario: 907 })).status, 404);
  const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão.pdf', base64: PDF } });
  assert.equal(up.status, 200);
  assert.equal((await c.a.get(`/api/prazo/arquivo?id=${p}&arquivo=${up.corpo.arquivo.id}`, { usuario: 907 })).status, 404);
  assert.equal((await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 907 })).status, 404);
  await c.recusa(() => c.post('reagendar', { id: p, data: '2026-12-08', motivo: 'tentativa de outra advogada' }, 907), 404);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'tentativa de outra advogada' }, 907), 404);
  await c.recusa(() => c.post('consultar', { id: p, assunto: 'Consulta alheia', texto: 'tentativa de outra advogada' }, 907), 404);
});

test('POST sem X-DX é recusado e GET não altera nada (nem a ciência)', async (t) => {
  const c = await cena(t);
  const p = c.prazo(c.caso());
  await c.recusa(() => c.post('ciencia', { id: p }, 905, { semXDX: true }), 403);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'ciência de decisão sem peça' }, 905, { semXDX: true }), 403);
  const antes = c.foto();
  const r = await c.abrir(p);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.acoes.ciencia, true, 'a tela é avisada de que falta a ciência');
  assert.deepEqual(c.foto(), antes, 'abrir o prazo (GET) gravou alguma coisa');
});

test('entrada conferida no servidor: identificador, busca, categoria, arquivo, um ou outro no cumprir', async (t) => {
  const c = await cena(t);
  const p = c.prazo(c.caso());
  for (const id of ['abc', '0', '-1', '1.5', '1e3', ' ', '9999999999999999']) assert.equal((await c.a.get(`/api/prazo/abrir?id=${encodeURIComponent(id)}`, { usuario: 905 })).status, 400, `id ${id}`);
  assert.equal((await c.abrir(p, { busca: 'x'.repeat(81) })).status, 400);
  assert.equal((await c.abrir(p + 1000)).status, 404);
  await c.recusa(() => c.post('reagendar', { id: [p], data: '2026-12-08', motivo: 'motivo qualquer válido' }), 400);
  await c.recusa(() => c.post('reagendar', { id: p, data: '2026-02-30', motivo: 'motivo qualquer válido' }), 400);
  await c.recusa(() => c.post('reagendar', { id: p, data: '2026-12-11', motivo: 'depois do prazo fatal' }), 400, /prazo fatal/);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Protocolos', arquivo: { nome: 'a.pdf', base64: PDF } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'a.docx', base64: DOCX } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: 'a.pdf' }), 400);
  await c.recusa(() => c.post('cumprir', { id: p }), 400, /um ou outro/);
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: { nome: 'p.pdf', base64: PDF }, semProtocolo: 'justificativa longa o bastante' }), 400);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'curta' }), 400, /10 caracteres/);
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: { nome: 'p.pdf', base64: Buffer.from('não é pdf').toString('base64') } }), 400);
  await c.recusa(() => c.post('devolver', { id: p, titulo: 'Documentos', pedido: 'Enviar o contrato original.', itens: 7, vence: '2026-12-07' }), 400);
  await c.recusa(() => c.post('consulta-responder', { id: p, consulta: 'x', texto: 'resposta' }), 400);
});

// ---------- ações no caminho feliz ----------
test('ciência: grava só quando quem abre é o advogado do prazo', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  const outro = await c.post('ciencia', { id: p }, 902);
  assert.equal(outro.status, 200);
  assert.equal(c.linha(p).ciencia_em, null, 'o coordenador abrir não é a ciência da advogada');
  const r = await c.post('ciencia', { id: p });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.cienciaEm, AGORA);
  assert.equal(c.linha(p).ciencia_em, AGORA);
  assert.deepEqual(c.titulos(casoId), ['Ciência do prazo']);
  const depois = await c.abrir(p);
  assert.equal(depois.corpo.acoes.ciencia, false);
  assert.ok(depois.corpo.etiquetas.some((e) => /^Ciência registrada 03\/12 10:00$/.test(e.texto)));
});

test('reagendar muda a data interna, conta o reagendamento e vai para o histórico e para a linha do tempo', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  const r = await c.post('reagendar', { id: p, data: '2026-12-09', motivo: 'aguardar o parecer contábil' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.dataInterna, '2026-12-09');
  const l = c.linha(p);
  assert.equal(l.data_interna, '2026-12-09');
  assert.equal(l.reagendamentos, 1);
  assert.equal(l.data_fatal, '2026-12-10', 'o prazo fatal não muda');
  assert.deepEqual(c.titulos(casoId), ['Reagendamento']);
  assert.ok([...c.f.comentarios.values()].some((x) => x.ENTITY_ID === casoId && x.COMMENT.includes('Reagendamento')));
});

test('devolver à parceira: depois da conferência vira diligência no Portal; na conferência devolve a pasta', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  const visto = await c.abrir(p);
  assert.equal(visto.corpo.acoes.devolver.modo, 'diligencia');
  assert.equal(visto.corpo.acoes.devolver.vence, '2026-12-07');
  const r = await c.post('devolver', { id: p, titulo: 'Documentos para a réplica', pedido: 'Enviar o contrato original assinado pelo cliente.', itens: 'Contrato original\nComprovante de pagamento', vence: '2026-12-07', prazoFatal: '2026-12-10' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.modo, 'diligencia');
  const d = c.f.negocios.get(r.corpo.diligenciaId);
  assert.equal(Number(d.CATEGORY_ID), IDS.funis['Diligências da parceira']);
  assert.equal(Number(d.COMPANY_ID), c.RM);
  assert.equal(String(d.UF_CRM_DX_CASO), String(casoId));
  assert.deepEqual(d.UF_CRM_DX_ITENS, ['Contrato original', 'Comprovante de pagamento']);
  assert.ok(c.titulos(casoId).includes('Diligência pedida à parceira'));

  const naConferencia = c.caso({ etapa: 'Com o advogado · conferência' }), p2 = c.prazo(naConferencia, { tipo: 'Petição inicial' });
  assert.equal((await c.abrir(p2)).corpo.acoes.devolver.modo, 'pasta');
  await c.recusa(() => c.post('devolver', { id: p2, orientacao: 'curta' }), 400);
  const r2 = await c.post('devolver', { id: p2, orientacao: 'Falta o contrato legível e o comprovante de residência.' });
  assert.equal(r2.status, 200, JSON.stringify(r2.corpo));
  assert.equal(r2.corpo.etapa, 'Devolvida · complementar documentos');
  assert.ok(c.naEtapa(naConferencia, 'Devolvida · complementar documentos'));
  assert.ok([...c.f.comentarios.values()].some((x) => x.ENTITY_ID === naConferencia && x.COMMENT.includes('Falta o contrato legível')));
});

test('devolver: caso sem parceira ou trabalhista não pede nada a ninguém', async (t) => {
  const c = await cena(t);
  const sem = c.prazo(c.caso({ empresa: null }));
  const v = await c.abrir(sem);
  assert.equal(v.corpo.acoes.devolver.pode, false);
  assert.match(v.corpo.acoes.devolver.motivo, /não tem empresa parceira/);
  await c.recusa(() => c.post('devolver', { id: sem, titulo: 'Documentos para a réplica', pedido: 'Enviar o contrato original.', vence: '2026-12-07' }), 400);
  const trab = c.prazo(c.caso({ funil: 'Trabalhista' }), { funil: 'Trabalhista', tipo: 'Manifestação' });
  assert.match((await c.abrir(trab)).corpo.acoes.devolver.motivo, /trabalhista/i);
  await c.recusa(() => c.post('devolver', { id: trab, titulo: 'Documentos', pedido: 'Enviar a rescisão assinada.', vence: '2026-12-07' }), 409);
});

test('revisão da peça: a advogada envia, o supervisor pede ajuste ou valida, e a peça baixa pela rota do prazo', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  assert.equal((await c.abrir(p, { usuario: 902 })).corpo.acoes.revisao.pode, false, 'só o advogado do prazo envia');
  const r = await c.post('revisao-enviar', { id: p, arquivo: { nome: 'replica_v1.docx', base64: DOCX }, nota: 'Confira o pedido de perícia.' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const l = c.linha(p);
  assert.equal(l.status, 'com_supervisor');
  assert.equal(l.revisao, 'enviada');
  assert.equal(c.pastaDe(c.doDrive('replica_v1.docx')), 'Peças do escritório');
  const sup = await c.abrir(p, { usuario: 902 });
  assert.equal(sup.corpo.acoes.validar, true);
  assert.equal(sup.corpo.acoes.cumprir.pode, false, 'com o supervisor, ninguém cumpre');
  assert.deepEqual(sup.corpo.revisao.etapas.map((e) => e.titulo), ['Enviada para revisão', 'Pendente com o supervisor']);
  const baixada = await c.a.get(`/api/prazo/revisao?id=${p}`, { usuario: 905 });
  assert.equal(baixada.status, 200);
  assert.deepEqual(baixada.bytes, DOCX_BYTES);
  await c.recusa(() => c.post('revisao-validar', { id: p }, 905), 403);
  await c.recusa(() => c.post('revisao-ajuste', { id: p, nota: 'curta' }, 902), 400);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'peça com o supervisor ainda' }), 409);
  const ajuste = await c.post('revisao-ajuste', { id: p, nota: 'Incluir o pedido de perícia contábil.' }, 902);
  assert.equal(ajuste.status, 200, JSON.stringify(ajuste.corpo));
  assert.equal(c.linha(p).status, 'aberto');
  assert.equal(c.linha(p).revisao, 'ajuste');
  const dela = await c.abrir(p);
  assert.deepEqual(dela.corpo.revisao.etapas.map((e) => e.titulo), ['Enviada para revisão', 'Pendente com o supervisor', 'Ajuste pedido pelo supervisor', 'Pendente com você']);
  assert.ok(c.titulos(casoId).includes('Supervisor pediu ajuste na peça'));
});

test('consultas do prazo: o banco já devolve só as deste prazo, mesmo com mais de mil consultas mais novas em outro prazo', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId), outro = c.prazo(casoId, { tipo: 'Manifestação' });
  const r = await c.post('consultar', { id: p, assunto: 'Réplica · perícia', texto: 'Peço perícia contábil nesta réplica?' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  // A lista do domínio para em mil linhas: filtrar depois de listar perderia a consulta deste prazo.
  c.db.tx(() => {
    for (let i = 0; i < 1001; i += 1) {
      const id = c.db.ins('consultas', { prazo_id: outro, caso_id: casoId, autor_id: '905', autor_nome: 'Dra. Beatriz Lopes', assunto: `Outra consulta ${i}`, status: 'aguardando', criado_em: AGORA });
      c.db.ins('consulta_msgs', { consulta_id: id, autor_id: '905', autor_nome: 'Dra. Beatriz Lopes', texto: 'Dúvida sobre o outro prazo.', quando: AGORA });
    }
  });
  for (const usuario of [905, 902]) {
    const v = await c.abrir(p, { usuario });
    assert.equal(v.status, 200, JSON.stringify(v.corpo).slice(0, 300));
    assert.deepEqual(v.corpo.consultas.map((x) => [x.id, x.assunto]), [[r.corpo.consultaId, 'Réplica · perícia']], `${usuario}: a consulta deste prazo, e só ela`);
    assert.deepEqual(v.corpo.consultas[0].mensagens.map((m) => m.texto), ['Peço perícia contábil nesta réplica?']);
  }
  assert.equal((await c.abrir(outro)).corpo.consultas.length, 1000, 'a lista do domínio para em mil');
  assert.deepEqual((await c.abrir(p, { usuario: 903 })).corpo.consultas, [], 'quem só vê os prazos não recebe as consultas');
});

test('consultar o coordenador: a consulta nasce ligada ao prazo e a conversa segue por aqui', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId), outro = c.prazo(casoId, { tipo: 'Manifestação' });
  const r = await c.post('consultar', { id: p, assunto: 'Réplica · perícia', texto: 'Peço perícia contábil nesta réplica?' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const consulta = c.db.get('SELECT * FROM consultas WHERE id = ?', r.corpo.consultaId);
  assert.equal(consulta.prazo_id, p);
  assert.equal(consulta.status, 'aguardando');
  const resposta = await c.post('consulta-responder', { id: p, consulta: r.corpo.consultaId, texto: 'Sim, peça a perícia contábil.' }, 902);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  assert.equal(resposta.corpo.status, 'respondida');
  const aberto = await c.abrir(p);
  assert.equal(aberto.corpo.consultas.length, 1);
  assert.deepEqual(aberto.corpo.consultas[0].mensagens.map((m) => m.minha), [true, false]);
  assert.equal((await c.abrir(outro)).corpo.consultas.length, 0, 'a consulta aparece só no prazo dela');
  await c.recusa(() => c.post('consulta-responder', { id: outro, consulta: r.corpo.consultaId, texto: 'resposta no prazo errado' }, 902), 404);
});

test('cumprir: com o comprovante em PDF (vai para Protocolos) ou sem protocolo, com justificativa', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId), p2 = c.prazo(casoId, { tipo: 'Manifestação' });
  const r = await c.post('cumprir', { id: p, arquivo: { nome: 'protocolo réplica.pdf', base64: PDF } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { ok: true, cumprido: true, protocolado: false });
  const l = c.linha(p);
  assert.equal(l.status, 'cumprido');
  assert.equal(c.pastaDe(c.f.arquivos.get(l.protocolo_arquivo)), 'Protocolos');
  const visto = await c.abrir(p);
  assert.equal(visto.corpo.prazo.protocolo.id, l.protocolo_arquivo);
  assert.equal(visto.corpo.acoes.cumprir.pode, false);
  const comprovante = await c.a.get(`/api/prazo/arquivo?id=${p}&arquivo=${l.protocolo_arquivo}`, { usuario: 905 });
  assert.deepEqual(comprovante.bytes, PDF_BYTES);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'de novo, já cumprido' }), 409);

  const s = await c.post('cumprir', { id: p2, semProtocolo: 'Ciência de decisão interlocutória, sem peça.' });
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  assert.equal(c.linha(p2).sem_protocolo, 'Ciência de decisão interlocutória, sem peça.');
  assert.deepEqual(c.titulos(casoId), ['Prazo cumprido com protocolo', 'Prazo cumprido sem protocolo']);
});

test('cumprir a petição inicial protocola o caso: confere tudo antes e só então grava', async (t) => {
  const c = await cena(t);
  const casoId = c.caso({ etapa: 'Aprovada · em elaboração' }), p = c.prazo(casoId, { tipo: 'Petição inicial' });
  const visto = await c.abrir(p);
  assert.equal(visto.corpo.acoes.cumprir.protocolar, true);
  assert.equal(visto.corpo.acoes.cumprir.etapaDepois, 'Protocolada · processo ativo');
  const comprovante = { nome: 'protocolo inicial.pdf', base64: PDF };
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: comprovante }), 400, /processo/);
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: comprovante, processo: '1234', tribunal: 'TJRS · 1ª Vara' }), 400, /CNJ/);
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: comprovante, processo: CNJ, tribunal: 'T' }), 400, /Tribunal/);
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: comprovante, processo: CNJ, tribunal: 'TJRS · 1ª Vara' }, 907), 404);
  const r = await c.post('cumprir', { id: p, arquivo: comprovante, processo: CNJ, tribunal: 'TJRS · 1ª Vara Cível' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.cumprido, true);
  assert.equal(r.corpo.protocolado, true);
  assert.equal(r.corpo.etapa, 'Protocolada · processo ativo');
  assert.ok(c.naEtapa(casoId, 'Protocolada · processo ativo'));
  assert.equal(c.f.negocios.get(casoId).UF_CRM_DX_PROCESSO, CNJ);
  assert.equal(c.linha(p).status, 'cumprido');
});

test('cumprir com protocolo: se o segundo passo falha, a resposta diz exatamente o que ficou feito', async (t) => {
  const c = await cena(t);
  const casoId = c.caso({ etapa: 'Aprovada · em elaboração' }), p = c.prazo(casoId, { tipo: 'Petição inicial' });
  c.f.falhar('disk.folder.uploadfile');
  const r = await c.post('cumprir', { id: p, arquivo: { nome: 'protocolo.pdf', base64: PDF }, processo: CNJ, tribunal: 'TJRS · 1ª Vara Cível' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.ok, false);
  assert.equal(r.corpo.protocolado, true);
  assert.equal(r.corpo.cumprido, false);
  assert.match(r.corpo.mensagem, /O caso foi protocolado \(processo 5001234-59\.2026\.8\.21\.0001, TJRS · 1ª Vara Cível\) e está em "Protocolada · processo ativo", mas o prazo não foi cumprido/);
  assert.ok(c.naEtapa(casoId, 'Protocolada · processo ativo'));
  assert.equal(c.linha(p).status, 'aberto');
  // na segunda vez o caso já está protocolado: cumprir não pede mais o processo
  assert.equal((await c.abrir(p)).corpo.acoes.cumprir.protocolar, false);
  const r2 = await c.post('cumprir', { id: p, arquivo: { nome: 'protocolo.pdf', base64: PDF } });
  assert.equal(r2.status, 200, JSON.stringify(r2.corpo));
  assert.equal(c.linha(p).status, 'cumprido');
});

// ---------- arquivos: cada um pela rota que confere de quem é ----------
test('documentos: envio para a pasta do caso, os da peça na tela, download conferido e o pacote .zip', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  assert.equal((await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 })).status, 404, 'sem documentos, não há pacote');
  const d1 = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Contestação do banco.pdf', base64: PDF } });
  const d2 = await c.post('documento', { id: p, categoria: 'Peças do escritório', arquivo: { nome: 'minuta da réplica.docx', base64: DOCX } });
  assert.equal(d1.status, 200, JSON.stringify(d1.corpo));
  assert.equal(d2.status, 200, JSON.stringify(d2.corpo));
  assert.equal(c.pastaDe(c.f.arquivos.get(d1.corpo.arquivo.id)), 'Juízo e decisões');
  assert.deepEqual(c.titulos(casoId), ['Documento anexado', 'Documento anexado']);
  const v = await c.abrir(p);
  assert.equal(v.corpo.documentos.total, 2);
  assert.deepEqual(v.corpo.documentos.paraPeca.map((a) => [a.nome, a.origem]), [['Contestação do banco.pdf', 'Juízo e decisões']]);
  assert.deepEqual(v.corpo.documentos.envio, ['Peças do escritório', 'Juízo e decisões']);
  const baixado = await c.a.get(`/api/prazo/arquivo?id=${p}&arquivo=${d1.corpo.arquivo.id}`, { usuario: 905 });
  assert.equal(baixado.status, 200);
  assert.deepEqual(baixado.bytes, PDF_BYTES);
  // arquivo de outro caso, pedido pelo prazo deste: 404
  const outroCaso = c.caso({ cliente: 'Bruno Costa' }), p2 = c.prazo(outroCaso);
  const alheio = await c.post('documento', { id: p2, categoria: 'Juízo e decisões', arquivo: { nome: 'Sentença.pdf', base64: PDF } });
  assert.equal((await c.a.get(`/api/prazo/arquivo?id=${p}&arquivo=${alheio.corpo.arquivo.id}`, { usuario: 905 })).status, 404);
  const zip = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.equal(zip.status, 200);
  assert.match(zip.cabecalhos['content-type'], /zip/);
  assert.deepEqual([...zip.bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.ok(zip.bytes.includes(Buffer.from('Contestação do banco.pdf')), 'o pacote leva o documento da peça');
  assert.ok(zip.bytes.includes(PDF_BYTES), 'sem compressão: o PDF vai inteiro');
  assert.ok(!zip.bytes.includes(Buffer.from('minuta da réplica.docx')), 'a minuta do escritório não é documento para a peça');
});

test('pacote .zip: nome repetido numerado, conteúdo íntegro e a data e a hora de Brasília do relógio do CRM', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão.pdf', base64: PDF } });
  assert.equal(up.status, 200, JSON.stringify(up.corpo));
  // Na mesma pasta, o mesmo nome em maiúsculas (o Drive aceita) e um nome com dois-pontos; os dois mais antigos que a decisão.
  const pasta = Number(c.f.arquivos.get(up.corpo.arquivo.id).PARENT_ID);
  const liminar = Buffer.concat([PDF_BYTES, Buffer.from('\n% liminar\n')]), despacho = Buffer.concat([PDF_BYTES, Buffer.from('\n% despacho\n')]);
  c.f.arquivo(pasta, 'DECISÃO.pdf', liminar, { em: '2026-12-02T12:00:00.000Z' });
  c.f.arquivo(pasta, 'Despacho: emenda.pdf', despacho, { em: '2026-12-01T12:00:00.000Z' });
  const zip = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.equal(zip.status, 200);
  const entradas = lerZip(zip.bytes);
  assert.deepEqual(entradas.map((e) => e.nome), ['Decisão.pdf', 'DECISÃO (2).pdf', 'Despacho emenda.pdf'], 'repetido sem contar maiúsculas vira "(2)"; o nome perde os dois-pontos');
  assert.deepEqual(entradas.map((e) => e.dados), [PDF_BYTES, liminar, despacho]);
  assert.ok(entradas.every((e) => e.crcOk && e.utf8), 'CRC conferido e nomes marcados como UTF-8');
  // O relógio do CRM marca 2026-12-03T13:00Z: 10h de 03/12 em Brasília, no formato do MS-DOS (antes saía a hora UTC do relógio da máquina).
  const hora = 10 << 11, data = ((2026 - 1980) << 9) | (12 << 5) | 3;
  for (const e of entradas) assert.deepEqual([e.hora, e.data, e.horaCentral, e.dataCentral], [hora, data, hora, data], e.nome);
});

// O pacote tem teto de arquivos (o mesmo do .zip trabalhista) e de bytes de verdade; o que a listagem da pasta do caso trouxe
// já está debaixo dela e sai direto (2 chamadas ao Bitrix24 por arquivo, não 4).
async function comDecisoes(c, n) {
  const p = c.prazo(c.caso());
  const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão 0.pdf', base64: PDF } });
  assert.equal(up.status, 200, JSON.stringify(up.corpo));
  const pasta = Number(c.f.arquivos.get(up.corpo.arquivo.id).PARENT_ID);
  for (let i = 1; i < n; i++) c.f.arquivo(pasta, `Decisão ${i}.pdf`, PDF_BYTES);
  return { p, pasta };
}
test('pacote .zip: 40 documentos saem com até 2 chamadas por arquivo; mais de 120 é 413 sem baixar nenhum', async (t) => {
  const c = await cena(t);
  const { p, pasta } = await comDecisoes(c, 40);
  let c0 = c.f.chamadas.length;
  const ok = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.equal(ok.status, 200);
  assert.equal(lerZip(ok.bytes).length, 40);
  const feitas = c.f.chamadas.length - c0;
  assert.ok(feitas <= 2 * 40 + 10, `o pacote de 40 arquivos fez ${feitas} chamadas ao Bitrix24`);
  for (let i = 40; i < 121; i++) c.f.arquivo(pasta, `Decisão ${i}.pdf`, PDF_BYTES);
  c0 = c.f.chamadas.length;
  const r = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.deepEqual([r.status, r.corpo.erro], [413, 'São mais de 120 documentos para um arquivo só: baixe um a um.']);
  assert.deepEqual(c.f.chamadas.slice(c0).filter((x) => x.metodo === 'download' || x.metodo === 'disk.file.get'), [], 'nenhum arquivo baixado');
});

test('pacote .zip: o teto de 60 MB vale pelo tamanho de verdade, não pelo que o checklist (gravado pelo Portal) diz', async (t) => {
  const c = await cena(t);
  const { p } = await comDecisoes(c, 1);
  const casoId = c.linha(p).caso_id, raiz = Number(c.f.pastas.get(Number(c.f.arquivos.get([...c.f.arquivos.keys()][0]).PARENT_ID)).PARENT_ID);
  const pedido = c.f.pasta(raiz, 'Pedido da parceira'), grande = Buffer.concat([PDF_BYTES, Buffer.alloc(21 * 1024 * 1024, 0x20)]);
  const ids = [1, 2, 3].map((n) => c.f.arquivo(pedido, `Contrato parte ${n}.pdf`, grande));
  c.f.negocios.get(casoId).UF_CRM_DX_CHECKLIST = JSON.stringify({ contrato: { situacao: 'enviado', arquivos: ids.map((id, i) => ({ id, nome: `Contrato parte ${i + 1}.pdf`, tamanho: 1, em: AGORA })) } });
  const v = await c.abrir(p);
  assert.deepEqual(v.corpo.documentos.paraPeca.map((a) => a.nome), ['Decisão 0.pdf', 'Contrato parte 1.pdf', 'Contrato parte 2.pdf', 'Contrato parte 3.pdf']);
  const r = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.deepEqual([r.status, r.corpo.erro], [413, 'Os documentos passam de 60 MB juntos: baixe um a um.']);
});

test('pacote .zip: id que só o checklist cita (gravado pelo Portal) e está fora da pasta do caso continua recusado', async (t) => {
  const c = await cena(t);
  const { p } = await comDecisoes(c, 1), outro = await comDecisoes(c, 1);
  const alheio = [...c.f.arquivos.values()].find((a) => Number(a.PARENT_ID) === outro.pasta);
  c.f.negocios.get(c.linha(p).caso_id).UF_CRM_DX_CHECKLIST = JSON.stringify({ contrato: { situacao: 'enviado', arquivos: [{ id: Number(alheio.ID), nome: 'Contrato.pdf', tamanho: 10, em: AGORA }] } });
  const r = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.equal(r.status, 404, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /"Contrato\.pdf" não está mais na pasta do caso/, 'a recusa diz qual documento faltou');
  assert.ok(!r.bytes.includes(PDF_BYTES));
});

// O checklist (gravado pelo Portal) cita um documento que já foi apagado do Drive: o pacote não sai pela metade nem em
// silêncio — a recusa diz qual documento faltou.
test('pacote .zip: documento do checklist apagado do Drive recusa o pacote dizendo qual', async (t) => {
  const c = await cena(t);
  const { p } = await comDecisoes(c, 3);
  c.f.negocios.get(c.linha(p).caso_id).UF_CRM_DX_CHECKLIST = JSON.stringify({ contrato: { situacao: 'enviado', arquivos: [{ id: 987654, nome: 'Contrato assinado.pdf', tamanho: 10, em: AGORA }] } });
  const r = await c.a.get(`/api/prazo/pacote?id=${p}`, { usuario: 905 });
  assert.equal(r.status, 404, JSON.stringify(r.corpo));
  assert.match(r.corpo.erro, /"Contrato assinado\.pdf" não está mais na pasta do caso/);
  assert.ok(!r.bytes.includes(PDF_BYTES));
});

// O acervo do Drive com uma tese do caso e outra de fora.
function acervo(c) {
  const sub = (classe, tese) => c.f.pasta(IDS.drive[classe], tese);
  const m = sub('Modelos de peça', 'Revisão de veículos'), mt = sub('Modelos de peça', 'Trabalhista');
  const j = sub('Jurisprudências', 'Revisão de veículos'), jt = sub('Jurisprudências', 'Trabalhista');
  return {
    melhor: c.f.arquivo(m, 'Réplica · TJRS · Banco X · contrato divergente.docx', DOCX_BYTES),
    apelacao: c.f.arquivo(m, 'Apelação · revisional veicular.docx', DOCX_BYTES),
    trabalhista: c.f.arquivo(mt, 'Petição inicial · reclamatória trabalhista.docx', DOCX_BYTES),
    juros: c.f.arquivo(j, 'TJRS · apelação cível · capitalização de juros não pactuada.pdf', PDF_BYTES),
    stj: c.f.arquivo(j, 'STJ · recurso repetitivo · capitalização mensal.pdf', PDF_BYTES),
    tst: c.f.arquivo(jt, 'TST · horas extras habituais.pdf', PDF_BYTES),
  };
}

// O nome da parte contrária vem do Bitrix24 sem limite de tamanho; o CRM é um processo só, e expressão de custo quadrático
// sobre ele pararia todo mundo enquanto roda.
test('parte contrária enorme gravada no Bitrix24 não trava a abertura do prazo: o sufixo societário sai em tempo linear', async (t) => {
  const c = await cena(t);
  const parte = `Banco X${', '.repeat(40000)}x`;
  const p = c.prazo(c.caso({ campos: { PARTECONT: parte } }));
  const t0 = Date.now();
  const r = await c.abrir(p);
  const ms = Date.now() - t0;
  assert.equal(r.status, 200, JSON.stringify(r.corpo).slice(0, 300));
  assert.ok(ms < 2000, `levou ${ms} ms`);
  assert.equal(r.corpo.resumo.fatos[1].valor, `Revisão veicular · ${parte}`);
  // o sufixo societário continua saindo como antes
  const q = c.prazo(c.caso({ campos: { PARTECONT: 'Banco Y , S.A.' } }));
  assert.equal((await c.abrir(q)).corpo.resumo.fatos[1].valor, 'Revisão veicular · Banco Y');
});

test('modelos e jurisprudências: aderência por regra explicada, pasta da tese, busca e download só com o acervo', async (t) => {
  const c = await cena(t);
  const x = acervo(c);
  const casoId = c.caso({ campos: { TRIBUNAL: 'TJRS · 3ª Vara Cível de Porto Alegre', PARTECONT: 'Banco X S.A.', PROCESSO: CNJ, RESUMO: 'Capitalização mensal de juros não pactuada no financiamento do veículo.' } });
  const p = c.prazo(casoId);
  // M3: fora da aba Jurisprudências o acervo de decisões não é lido (e ainda não há nada guardado): a tela mostra o atalho
  const leve = (await c.abrir(p)).corpo.jurisprudencias;
  assert.deepEqual([leve.acesso, leve.carregar, leve.doCaso], [true, true, []]);
  const v = (await c.abrir(p, { aba: 'jurisprudencias' })).corpo;
  assert.equal(v.jurisprudencias.carregar, false);
  assert.match(v.modelos.regra, /não por IA/);
  assert.equal(v.modelos.total, 3);
  assert.equal(v.modelos.itens[0].id, x.melhor);
  assert.deepEqual(v.modelos.itens[0].criterios.slice(0, 4), ['peça', 'tese', 'tribunal', 'parte contrária']);
  assert.ok(v.modelos.itens[0].aderencia >= 95);
  assert.equal(v.modelos.itens[2].id, x.trabalhista);
  assert.equal(v.modelos.itens[2].aderencia, 0);
  assert.deepEqual(v.jurisprudencias.filtro, ['Revisão de veículos', 'TJRS', 'Banco X', 'Réplica']);
  assert.deepEqual(v.jurisprudencias.doCaso.map((j) => j.id).sort(), [x.juros, x.stj].sort(), 'só a pasta da tese do caso');
  assert.ok(v.jurisprudencias.doCaso.every((j) => ['alta', 'média'].includes(j.relevancia)));
  const b = (await c.abrir(p, { busca: 'horas extras' })).corpo.jurisprudencias;
  assert.deepEqual(b.resultados.map((j) => j.id), [x.tst]);
  const modelo = await c.a.get(`/api/prazo/modelo?arquivo=${x.melhor}`, { usuario: 905 });
  assert.equal(modelo.status, 200);
  assert.deepEqual(modelo.bytes, DOCX_BYTES);
  assert.equal((await c.a.get(`/api/prazo/jurisprudencia?arquivo=${x.juros}`, { usuario: 905 })).status, 200);
  assert.equal((await c.a.get(`/api/prazo/modelo?arquivo=${x.juros}`, { usuario: 905 })).status, 404, 'jurisprudência pedida como modelo');
  // coordenação administrativa vê o prazo, mas não o acervo
  // lido uma vez, o resumo das outras abas usa a lista guardada, sem pedir nada ao Bitrix24
  const n = c.f.chamadas.filter((x) => x.metodo === 'disk.folder.getchildren').length;
  assert.deepEqual((await c.abrir(p)).corpo.jurisprudencias.doCaso.map((j) => j.id).sort(), [x.juros, x.stj].sort());
  assert.equal(c.f.chamadas.filter((x) => x.metodo === 'disk.folder.getchildren').length, n);
  const adm = (await c.abrir(p, { usuario: 903, aba: 'jurisprudencias' })).corpo;
  assert.deepEqual([adm.modelos.acesso, adm.jurisprudencias.acesso], [false, false]);
  assert.equal((await c.a.get(`/api/prazo/modelo?arquivo=${x.melhor}`, { usuario: 903 })).status, 403);
});

// Pedido que quem pediu larga no meio (aba fechada, tela trocada). largar() derruba a conexão e espera o servidor perceber;
// o resto da desistência (crm/bitrix.js, noPedido) são promessas que correm logo em seguida.
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function ate(condicao, oQue, ms = 4000) {
  const limite = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`${oQue}: não aconteceu em ${ms} ms`);
    await esperar(3);
  }
}
function abandonavel(a, caminho, usuario) {
  let percebeu;
  const noServidor = new Promise((ok) => { percebeu = ok; });
  const ouvir = (req, res) => res.once('close', percebeu);
  a.app.servidor.on('request', ouvir);
  const req = http.request({ host: '127.0.0.1', port: a.porta, method: 'GET', path: caminho, agent: false,
    headers: { 'x-vibe-user-id': String(usuario), 'x-vibe-user-role': 'MEMBER', accept: 'application/json' } });
  req.on('error', () => {});                       // a conexão derrubada aqui mesmo
  req.end();
  return {
    async largar() {
      req.destroy();
      await noServidor;
      a.app.servidor.removeListener('request', ouvir);
      await esperar(20);
    },
  };
}

// Quem foi embora no meio da leitura do acervo não é falha do acervo: nada vai para o registro (ARQUITETURA.md, seção 2) e
// nada fica guardado como "não deu para ler" — quem abre o prazo depois lê o acervo.
test('modelos e jurisprudências: quem abandona o prazo no meio da leitura do acervo não deixa linha no registro', async (t) => {
  const c = await cena(t);
  acervo(c);
  const p = c.prazo(c.caso());
  c.f.falhar('disk.folder.getchildren', 2, 'lento');        // as duas leituras (modelos e jurisprudências) ficam no ar até quem pediu desistir
  const original = console.error, linhas = [];
  console.error = (...x) => { linhas.push(x.map(String).join(' ')); };
  try {
    const pedido = abandonavel(c.a, `/api/prazo/abrir?id=${p}&aba=jurisprudencias`, 905);
    await ate(() => c.f.chamadas.filter((x) => x.falha === 'lento').length === 2, 'as leituras do acervo');
    await pedido.largar();
  } finally { console.error = original; }
  assert.deepEqual(linhas, [], 'quem foi embora não é falha: nada no registro');
  const v = (await c.abrir(p, { aba: 'jurisprudencias' })).corpo;
  assert.deepEqual([v.modelos.indisponivel, v.modelos.total, v.jurisprudencias.indisponivel], [false, 3, false], 'quem abre depois lê o acervo');
});

// O prazo do GET que passa no meio da leitura do acervo é o 503 do núcleo, com a linha dele no registro (ARQUITETURA.md,
// seção 2: uma linha só). O acervo repassa o motivo do sinal do pedido: não escreve outra linha nem guarda "não deu para ler".
test('modelos e jurisprudências: o prazo do pedido que passa no meio da leitura do acervo deixa uma linha só no registro', async (t) => {
  const c = await cena(t, { prazoMs: { json: 150, arquivo: 150 } });
  acervo(c);
  const p = c.prazo(c.caso());
  c.f.falhar('disk.folder.getchildren', 2, 'lento');        // as duas leituras (modelos e jurisprudências) ficam no ar até o prazo passar
  const original = console.error, linhas = [];
  console.error = (...x) => { linhas.push(x.map(String).join(' ')); };
  let r;
  try {
    r = await c.abrir(p, { aba: 'jurisprudencias' });
    await ate(() => c.f.chamadas.filter((x) => x.falha === 'lento').length === 2, 'as leituras do acervo');
    await esperar(60);                                       // o que o módulo ainda fizesse depois do 503 já teria escrito
  } finally { console.error = original; }
  assert.deepEqual([r.status, r.corpo], [503, { erro: 'O Bitrix24 está demorando. Tente de novo em instantes.' }]);
  assert.equal(linhas.length, 1, linhas.join('\n'));
  assert.match(linhas[0], /GET \/api\/prazo\/abrir 503 O Bitrix24 está demorando\./);
  const v = (await c.abrir(p, { aba: 'jurisprudencias' })).corpo;
  assert.deepEqual([v.modelos.indisponivel, v.modelos.total, v.jurisprudencias.indisponivel], [false, 3, false], 'quem abre depois lê o acervo');
});

test('abrir o prazo: uma leitura do caso, sem chamada por item, e o dobro de negócios não muda o número de chamadas', async (t) => {
  const c = await cena(t);
  acervo(c);
  const casoId = c.caso(), p = c.prazo(casoId);
  await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão.pdf', base64: PDF } });
  const medir = async () => { const n = c.f.chamadas.length; const r = await c.abrir(p); assert.equal(r.status, 200); return c.f.chamadas.length - n; };
  await medir();                                   // a primeira carrega as listas do Bitrix24 (guardadas por 10 min)
  const antes = await medir();
  for (let i = 0; i < 12; i += 1) { const outro = c.caso({ cliente: `Cliente ${i} Silva` }); c.prazo(outro); }
  const depois = await medir();
  assert.equal(depois, antes, `abrir fez ${antes} chamadas com poucos negócios e ${depois} com o dobro`);
  // caso, contato e empresa, a pasta e as categorias com arquivo, a linha do tempo; o acervo fica guardado (D.acervo.listar)
  assert.ok(antes <= 10, `chamadas demais ao abrir o prazo: ${c.f.chamadas.slice(-antes).map((x) => x.metodo).join(', ')}`);
});

test('o que cada um pode fazer: prazo vencido, fatal hoje, caso que sumiu do Bitrix24', async (t) => {
  const c = await cena(t);
  const vencido = c.prazo(c.caso(), { data_interna: '2026-12-01', data_fatal: '2026-12-02' });
  const v = (await c.abrir(vencido)).corpo;
  assert.equal(v.acoes.reagendar.pode, false);
  assert.match(v.acoes.reagendar.motivo, /já passou/);
  assert.equal(v.acoes.cumprir.atrasado, true);
  assert.ok(v.etiquetas.some((e) => e.texto === 'Data interna: 01/12 (atrasada) · limite para reagendar 02/12' && e.tom === 'vermelho'));
  const hoje = (await c.abrir(c.prazo(c.caso(), { data_interna: '2026-12-03', data_fatal: '2026-12-03' }))).corpo;
  assert.match(hoje.acoes.reagendar.motivo, /é hoje/);
  // caso apagado do Bitrix24: o prazo abre, sem caso, e ainda pode ser cumprido com justificativa
  const sumido = c.prazo(987654);
  const s = await c.abrir(sumido);
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  assert.equal(s.corpo.caso, null);
  assert.deepEqual(s.corpo.documentos.paraPeca, []);
  assert.equal(s.corpo.acoes.devolver.pode, false);
  assert.equal(s.corpo.acoes.enviarDocumento, false);
  await c.recusa(() => c.post('documento', { id: sumido, categoria: 'Juízo e decisões', arquivo: { nome: 'a.pdf', base64: PDF } }), 409);
  assert.equal((await c.post('cumprir', { id: sumido, semProtocolo: 'O caso foi encerrado no Bitrix24.' })).status, 200);
});

test('abrir o prazo lê o negócio do caso uma vez só: o histórico usa o que já foi lido e continua conferindo quem vê', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  c.db.ins('eventos', { caso_id: casoId, prazo_id: p, quando: '2026-12-02T12:00:00.000Z', quem_id: '902', quem_nome: 'Carlos Mendes', tipo: 'coordenador', titulo: 'Orientação técnica', texto: 'Juntar o contrato original.' });
  const antes = c.f.chamadas.length;
  const r = await c.abrir(p);
  assert.equal(r.status, 200, JSON.stringify(r.corpo).slice(0, 300));
  const lidos = c.f.chamadas.slice(antes).filter((x) => x.metodo === 'crm.deal.get').map((x) => Number(x.params.id));
  assert.deepEqual(lidos, [casoId], 'o caso é lido uma vez, e não de novo pelo histórico');
  const orientacao = r.corpo.historico.find((h) => h.titulo === 'Orientação técnica');
  assert.deepEqual([orientacao.tipo, orientacao.quem, orientacao.doPrazo], ['coordenador', 'Carlos Mendes', true]);
  assert.ok(r.corpo.historico.some((h) => h.titulo === 'Caso criado'), 'as datas do negócio continuam no histórico');
  // prazo transferido: o caso é de outra advogada, mas quem tem o prazo vê o histórico do caso dele
  const daRenata = c.caso({ advogado: '907' }), transferido = c.prazo(daRenata);
  c.db.ins('eventos', { caso_id: daRenata, quando: '2026-12-02T12:00:00.000Z', quem_id: '907', quem_nome: 'Dra. Renata Moura', tipo: 'anotacao', titulo: 'Anotação interna', texto: 'Cliente prefere contato à tarde.' });
  const v = await c.abrir(transferido);
  assert.equal(v.status, 200, JSON.stringify(v.corpo).slice(0, 300));
  assert.ok(v.corpo.historico.some((h) => h.titulo === 'Anotação interna'));
  assert.equal((await c.abrir(transferido, { usuario: 907 })).status, 404, 'o prazo é da Beatriz: a dona do caso não o abre por aqui');
});

test('conversas da IA no prazo: o comercial dono do caso trabalhista vê a conversa do cliente; a de caso de outro comercial não vem', async (t) => {
  const c = await cena(t);
  const trab = (comercial) => c.caso({ funil: 'Trabalhista', etapa: 'Protocolada · processo ativo', cliente: 'Marcos A. Silva', campos: { COMERCIAL: comercial } });
  const dele = trab('906'), deOutro = trab('901');
  const prazoTrab = (casoId) => c.prazo(casoId, { funil: 'Trabalhista', tese: 'Reclamação trabalhista', tipo: 'Manifestação' });
  const p1 = prazoTrab(dele), p2 = prazoTrab(deOutro);
  const conversa = (casoId, texto) => {
    const id = c.db.ins('ia_conversas', { caso_id: casoId, ia: 'fernanda', cliente: 'Marcos A. Silva', telefone: '5551999990000', estado: 'aguarda_humano', aguarda_desde: AGORA, atualizado_em: AGORA });
    c.db.ins('ia_mensagens', { conversa_id: id, de: 'cliente', texto, quando: AGORA });
    return id;
  };
  const cv1 = conversa(dele, 'Quero falar com alguém do escritório.'), cv2 = conversa(deOutro, 'Tenho uma dúvida sobre a audiência.');
  const comercial = (await c.abrir(p1, { usuario: 906 })).corpo;
  assert.deepEqual(comercial.ia.conversas.map((x) => [x.id, x.iaNome, x.estado]), [[cv1, 'IA Fernanda', 'aguarda_humano']], 'o comercial do caso vê a conversa, sem prazo nem follow-up dele');
  assert.deepEqual(comercial.ia.conversas[0].mensagens.map((m) => m.texto), ['Quero falar com alguém do escritório.']);
  assert.deepEqual((await c.abrir(p2, { usuario: 906 })).corpo.ia.conversas, [], 'caso de outro comercial: a conversa não vem');
  // a advogada do prazo e a coordenação continuam vendo cada uma a sua
  assert.deepEqual((await c.abrir(p1)).corpo.ia.conversas.map((x) => x.id), [cv1]);
  assert.deepEqual((await c.abrir(p2)).corpo.ia.conversas.map((x) => x.id), [cv2]);
  assert.deepEqual((await c.abrir(p2, { usuario: 902 })).corpo.ia.conversas.map((x) => x.id), [cv2]);
});

// Lê o .zip gerado (sem compressão): nome, dados, CRC conferido, marca de UTF-8 e a data e a hora (MS-DOS) do cabeçalho
// local e do diretório central.
function lerZip(buf) {
  const fim = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(fim >= 0, 'fim do diretório central');
  const total = buf.readUInt16LE(fim + 10), lidas = [];
  let pos = buf.readUInt32LE(fim + 16);
  for (let k = 0; k < total; k++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50);
    const crc = buf.readUInt32LE(pos + 16), tamanho = buf.readUInt32LE(pos + 20), nomeTam = buf.readUInt16LE(pos + 28), local = buf.readUInt32LE(pos + 42);
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const inicio = local + 30 + buf.readUInt16LE(local + 26), dados = buf.subarray(inicio, inicio + tamanho);
    lidas.push({
      nome: buf.subarray(pos + 46, pos + 46 + nomeTam).toString('utf8'), dados, crcOk: (zlib.crc32(dados) >>> 0) === crc,
      utf8: (buf.readUInt16LE(local + 6) & 0x0800) !== 0 && (buf.readUInt16LE(pos + 8) & 0x0800) !== 0,
      hora: buf.readUInt16LE(local + 10), data: buf.readUInt16LE(local + 12), horaCentral: buf.readUInt16LE(pos + 12), dataCentral: buf.readUInt16LE(pos + 14),
    });
    pos += 46 + nomeTam;
  }
  return lidas;
}

// ---------- revisão: regra de acesso por tabela, funil real do caso, entrada estranha, protocolar, custo a frio ----------

// Cada rota do módulo com os seis perfis, outra advogada e quem não tem perfil. Quem passa da regra manda um dado que o servidor
// recusa (400/409) ou só lê; quem não passa recebe 403 (regra da rota ou do domínio) ou 404 (prazo de Indicações para o
// comercial; prazo da colega). Nenhum pedido da tabela grava nada.
test('acesso por tabela: cada rota do prazo com os seis perfis, outra advogada e sem perfil, sem gravar nada', async (t) => {
  const c = await cena(t);
  const x = acervo(c);
  const casoId = c.caso(), p = c.prazo(casoId, { ciencia_em: AGORA });
  const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão.pdf', base64: PDF } });
  assert.equal(up.status, 200, JSON.stringify(up.corpo));
  const A = up.corpo.arquivo.id;
  // a peça da revisão já validada (o prazo segue aberto): /api/prazo/revisao tem o que baixar
  c.db.run("UPDATE prazos SET revisao = 'validada', revisao_arquivo = ?, revisao_nome = 'Decisão.pdf' WHERE id = ?", A, p);
  const QUEM = [999, 901, 902, 903, 904, 905, 906, 907];
  // status esperado na ordem de QUEM
  const tabela = [
    ['GET', `/api/prazo/abrir?id=${p}`, null, [403, 200, 200, 200, 403, 200, 404, 404]],
    ['GET', `/api/prazo/arquivo?id=${p}&arquivo=${A}`, null, [403, 200, 200, 200, 403, 200, 404, 404]],
    ['GET', `/api/prazo/pacote?id=${p}`, null, [403, 200, 200, 200, 403, 200, 404, 404]],
    ['GET', `/api/prazo/modelo?arquivo=${x.melhor}`, null, [403, 200, 200, 403, 403, 200, 403, 200]],
    ['GET', `/api/prazo/jurisprudencia?arquivo=${x.juros}`, null, [403, 200, 200, 403, 403, 200, 403, 200]],
    ['GET', `/api/prazo/revisao?id=${p}`, null, [403, 200, 200, 403, 403, 200, 403, 404]],
    ['POST', '/api/prazo/ciencia', { id: p }, [403, 200, 200, 403, 403, 200, 403, 404]],
    ['POST', '/api/prazo/reagendar', { id: p, data: '2026-02-30', motivo: 'motivo qualquer válido' }, [403, 400, 400, 403, 403, 400, 403, 404]],
    ['POST', '/api/prazo/devolver', { id: p }, [403, 400, 400, 403, 403, 400, 403, 404]],
    ['POST', '/api/prazo/revisao-enviar', { id: p }, [403, 400, 400, 403, 403, 400, 403, 400]],
    ['POST', '/api/prazo/revisao-validar', { id: p }, [403, 409, 409, 403, 403, 403, 403, 403]],
    ['POST', '/api/prazo/revisao-ajuste', { id: p, nota: 'curta' }, [403, 400, 400, 403, 403, 403, 403, 403]],
    ['POST', '/api/prazo/consultar', { id: p }, [403, 400, 400, 403, 403, 400, 403, 404]],
    ['POST', '/api/prazo/consulta-responder', { id: p, consulta: 'x' }, [403, 400, 400, 403, 403, 400, 403, 404]],
    ['POST', '/api/prazo/cumprir', { id: p }, [403, 400, 400, 403, 403, 400, 403, 404]],
    ['POST', '/api/prazo/documento', { id: p, categoria: 'Protocolos' }, [403, 400, 400, 403, 403, 400, 403, 404]],
  ];
  const antes = c.foto(), errados = [];
  for (const [metodo, caminho, corpo, esperado] of tabela) {
    for (const [i, usuario] of QUEM.entries()) {
      const r = metodo === 'GET' ? await c.a.get(caminho, { usuario }) : await c.a.post(caminho, corpo, { usuario });
      if (r.status !== esperado[i]) errados.push(`${metodo} ${caminho.split('?')[0]} · ${usuario}: ${r.status} (esperado ${esperado[i]}) ${JSON.stringify(r.corpo).slice(0, 120)}`);
      if (r.status === 403 || r.status === 404) assert.ok(!r.bytes.includes(PDF_BYTES) && !r.bytes.includes(DOCX_BYTES), `${caminho} · ${usuario}: a recusa levou o arquivo`);
    }
  }
  assert.deepEqual(errados, []);
  assert.deepEqual(c.foto(), antes, 'algum pedido da tabela gravou');
  // sem a identidade do Gateway: 401
  assert.equal((await c.a.get(`/api/prazo/abrir?id=${p}`, { usuario: null })).status, 401);
});

// O prazo guarda o funil de quando nasceu. Movido à mão no Bitrix24 para um funil que o perfil não tem, o caso (e os arquivos
// dele) sai do alcance — a mesma regra de casoDoUsuario em prazos.js. Quem tem os dois funis continua vendo.
test('caso movido à mão para outro funil: vale o funil de agora do negócio, não o gravado no prazo', async (t) => {
  const c = await cena(t);
  const casoId = c.caso({ funil: 'Trabalhista', cliente: 'Rui T. Campos' });
  const p = c.prazo(casoId, { funil: 'Trabalhista', cliente: 'Rui T. Campos', tese: 'Trabalhista', tipo: 'Manifestação' });
  const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Sentença.pdf', base64: PDF } });
  assert.equal(up.status, 200, JSON.stringify(up.corpo));
  const rotas = [`/api/prazo/abrir?id=${p}`, `/api/prazo/arquivo?id=${p}&arquivo=${up.corpo.arquivo.id}`, `/api/prazo/pacote?id=${p}`];
  for (const rota of rotas) assert.equal((await c.a.get(rota, { usuario: 906 })).status, 200, `antes de mover, o comercial alcança ${rota}`);
  const neg = c.f.negocios.get(casoId);
  Object.assign(neg, { CATEGORY_ID: String(IDS.funis['Indicações']), STAGE_ID: c.f.etapa('Indicações', 'Protocolada · processo ativo') });
  for (const rota of rotas) {
    const r = await c.a.get(rota, { usuario: 906 });
    assert.equal(r.status, 404, `${rota}: ${JSON.stringify(r.corpo).slice(0, 200)}`);
    assert.ok(!r.bytes.includes(PDF_BYTES), `${rota}: o arquivo saiu`);
  }
  for (const rota of rotas) assert.equal((await c.a.get(rota, { usuario: 905 })).status, 200, `a advogada do prazo (tem os dois funis) segue em ${rota}`);
  assert.equal((await c.abrir(p, { usuario: 905 })).corpo.caso.funil, 'Indicações', 'a tela mostra o funil de agora');
});

// As rotas que só passam pelo domínio (ciência, reagendar, revisão, consultas e o arquivo da revisão) conferem o funil gravado
// no prazo, não o de agora do negócio. Hoje isso basta: o único perfil interno que não alcança os dois funis é o comercial, que
// só vê prazos, e todas essas rotas pedem edição (a do arquivo da revisão, no domínio): ele é recusado antes, esteja o caso
// onde estiver. Se o mapa de permissões um dia der edição de prazos a quem tem um funil só, o teste falha: essas rotas passam a
// precisar da regra de casoDoPrazo (o funil de agora do negócio).
test('cancelar o prazo e corrigir a data fatal: só a coordenação técnica e a diretoria, com motivo, e uma vez só', async (t) => {
  const c = await cena(t), casoId = c.caso(), p = c.prazo(casoId), motivo = 'A publicação era de outro processo.';
  for (const usuario of [903, 904, 905, 906, 999]) {
    await c.recusa(() => c.post('cancelar', { id: p, motivo }, usuario), 403);
    await c.recusa(() => c.post('corrigir-fatal', { id: p, data: '2026-12-15', motivo }, usuario), 403);
  }
  const acoes = async (usuario) => { const a = (await c.abrir(p, { usuario })).corpo.acoes; return [a.cancelar, a.corrigirFatal]; };
  assert.deepEqual([await acoes(905), await acoes(902)], [[false, false], [true, true]]);
  await c.recusa(() => c.post('cancelar', { id: p }, 902), 400, /Motivo/);
  await c.recusa(() => c.post('corrigir-fatal', { id: p, data: '2026-12-15' }, 902), 400, /Motivo/);
  await c.recusa(() => c.post('corrigir-fatal', { id: p, data: '2026-02-30', motivo }, 902), 400);
  await c.recusa(() => c.post('corrigir-fatal', { id: p, data: '2026-12-10', motivo }, 902), 400, /já tem/);
  assert.deepEqual((await c.post('corrigir-fatal', { id: p, data: '2026-12-15', motivo }, 902)).corpo, { ok: true, dataFatal: '2026-12-15', dataInterna: '2026-12-07' });
  // a fatal corrigida para antes da interna traz a interna junto
  assert.deepEqual((await c.post('corrigir-fatal', { id: p, data: '2026-12-04', motivo }, 901)).corpo, { ok: true, dataFatal: '2026-12-04', dataInterna: '2026-12-04' });
  const dois = await Promise.all([1, 2].map(() => c.post('cancelar', { id: p, motivo }, 902)));
  assert.deepEqual(dois.map((r) => r.status).sort(), [200, 409]);
  assert.equal(c.linha(p).status, 'cancelado');
  assert.deepEqual(c.titulos(casoId), ['Data fatal corrigida', 'Data fatal corrigida', 'Prazo cancelado']);
  assert.deepEqual(await acoes(902), [false, false]);
  await c.recusa(() => c.post('corrigir-fatal', { id: p, data: '2026-12-20', motivo }, 902), 409);
});

test('rotas que só passam pelo domínio: quem edita prazos alcança os dois funis, e o comercial é recusado nelas antes e depois de o caso mudar de funil', async (t) => {
  const R = require('../../lib/regras');
  const funis = (perfil) => ['indicacoes', 'leads'].filter((m) => R.nivel(perfil, m)).length;
  for (const perfil of R.INTERNOS) if (R.pode(perfil, 'prazos', 'editar')) assert.notEqual(funis(perfil), 1, `${perfil} edita prazos com um funil só`);
  const c = await cena(t);
  const casoId = c.caso({ funil: 'Trabalhista', cliente: 'Rui T. Campos' });
  const p = c.prazo(casoId, { funil: 'Trabalhista', cliente: 'Rui T. Campos', tese: 'Trabalhista', tipo: 'Manifestação' });
  const enviada = await c.post('revisao-enviar', { id: p, arquivo: { nome: 'manifestacao.docx', base64: DOCX } });
  assert.equal(enviada.status, 200, JSON.stringify(enviada.corpo));
  const consulta = c.db.ins('consultas', { prazo_id: p, caso_id: casoId, autor_id: '905', autor_nome: 'Dra. Beatriz Lopes', assunto: 'Dúvida', status: 'aguardando', criado_em: AGORA });
  const rotas = [
    ['GET', `/api/prazo/revisao?id=${p}`], ['POST', 'ciencia', { id: p }], ['POST', 'reagendar', { id: p, data: '2026-12-08', motivo: 'Aguardar o documento do cliente.' }],
    ['POST', 'revisao-enviar', { id: p, arquivo: { nome: 'outra.docx', base64: DOCX } }], ['POST', 'revisao-validar', { id: p }], ['POST', 'revisao-ajuste', { id: p, nota: 'Incluir o pedido de perícia.' }],
    ['POST', 'consultar', { id: p, assunto: 'Dúvida do comercial', texto: 'Pergunta longa o bastante.' }], ['POST', 'consulta-responder', { id: p, consulta, texto: 'Resposta do comercial.' }],
  ];
  const comoComercial = async (quando) => {
    for (const [metodo, rota, corpo] of rotas) {
      const r = await c.recusa(() => (metodo === 'GET' ? c.a.get(rota, { usuario: 906 }) : c.post(rota, corpo, 906)), 403);
      assert.ok(!r.bytes.includes(DOCX_BYTES), `${rota} ${quando}: a peça saiu`);
    }
  };
  await comoComercial('com o caso no Trabalhista');
  const neg = c.f.negocios.get(casoId);
  Object.assign(neg, { CATEGORY_ID: String(IDS.funis['Indicações']), STAGE_ID: c.f.etapa('Indicações', 'Protocolada · processo ativo') });
  await comoComercial('depois de o caso ir para Indicações');
  // quem alcança os dois funis segue igual
  const baixada = await c.a.get(`/api/prazo/revisao?id=${p}`, { usuario: 905 });
  assert.deepEqual([baixada.status, baixada.bytes], [200, DOCX_BYTES]);
});

test('entrada estranha do navegador: objeto, lista, __proto__, texto gigante, data impossível, base64 inválido e arquivo grande, sem gravar', async (t) => {
  const c = await cena(t);
  const p = c.prazo(c.caso());
  const justa = 'Ciência de decisão interlocutória, sem peça.';
  for (const id of [{}, [p], { id: p }, '__proto__', 'constructor', true, -p, p + 0.5, `${p}abc`, `0x${p}`, ` ${p} 1`]) {
    await c.recusa(() => c.post('cumprir', { id, semProtocolo: justa }), 400);
  }
  // JSON com __proto__: vira só uma chave do corpo, nunca o id do prazo
  await c.recusa(() => c.a.post('/api/prazo/cumprir', `{"__proto__":{"id":${p}},"semProtocolo":"${justa}"}`, { usuario: 905 }), 400);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: { texto: justa } }), 400);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'x'.repeat(1001) }), 400, /1000/);
  await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: '\u202e\u200b\u2066          \u2069' }), 400);
  for (const data of ['2026-13-01', '2026-12-32', '08/12/2026', 20261208, '2026-12-08T00:00:00Z', ['2026-12-08']]) {
    await c.recusa(() => c.post('reagendar', { id: p, data, motivo: 'motivo qualquer válido' }), 400);
  }
  await c.recusa(() => c.post('reagendar', { id: p, data: '2026-12-08', motivo: 'm'.repeat(501) }), 400, /500/);
  await c.recusa(() => c.post('consultar', { id: p, assunto: 'a'.repeat(161), texto: 'Pergunta longa o bastante.' }), 400, /160/);
  await c.recusa(() => c.post('consultar', { id: p, assunto: 'Assunto bom', texto: 'p'.repeat(300000) }), 413);
  await c.recusa(() => c.post('documento', { id: p, categoria: ['Juízo e decisões'], arquivo: { nome: 'a.pdf', base64: PDF } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'juízo e decisões', arquivo: { nome: 'a.pdf', base64: PDF } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: '__proto__', arquivo: { nome: 'a.pdf', base64: PDF } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'a.pdf', base64: '%%% isto não é base64 %%%' } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'a.exe', base64: PDF } }), 400);
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: ['a.pdf'], base64: PDF } }), 400);
  const grande = Buffer.concat([PDF_BYTES, Buffer.alloc(10 * 1024 * 1024 + 100000, 0x20)]).toString('base64');
  await c.recusa(() => c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'grande.pdf', base64: grande } }), 413);
  await c.recusa(() => c.post('cumprir', { id: p, arquivo: { nome: 'grande.pdf', base64: grande } }), 413);
  await c.recusa(() => c.post('revisao-enviar', { id: p, arquivo: { nome: 'peça.docx', base64: PDF } }), 400);
  await c.recusa(() => c.post('devolver', { id: p, titulo: 'Documentos', pedido: 'Enviar o contrato original.', itens: [{ nome: 'x' }], vence: '2026-12-07' }), 400);
  await c.recusa(() => c.post('devolver', { id: p, titulo: 'Documentos', pedido: 'Enviar o contrato original.', itens: Array.from({ length: 21 }, (_, i) => `Item ${i}`), vence: '2026-12-07' }), 400);
  await c.recusa(() => c.post('devolver', { id: p, titulo: 'Documentos', pedido: 'Enviar o contrato original.', vence: '2026-02-30' }), 400);
  await c.recusa(() => c.post('devolver', { id: p, titulo: 'Documentos', pedido: 'Enviar o contrato original.', vence: '2026-12-01' }), 400, /já passou/);
  for (const q of [`id=${p}&busca=${'b'.repeat(81)}`, `id[]=${p}`, 'id=', `id=${p}%00`]) {
    assert.equal((await c.a.get(`/api/prazo/abrir?${q}`, { usuario: 905 })).status, 400, q);
  }
  // caractere de controle na busca é limpo (como no domínio), não quebra a tela
  const limpa = await c.a.get(`/api/prazo/abrir?id=${p}&busca=${encodeURIComponent('\u0000juros\u202e')}`, { usuario: 905 });
  assert.equal(limpa.status, 200);
  assert.equal(limpa.corpo.jurisprudencias.busca, 'juros');
  assert.equal((await c.a.get(`/api/prazo/arquivo?id=${p}&arquivo=-3`, { usuario: 905 })).status, 400);
  assert.equal((await c.a.get(`/api/prazo/modelo?arquivo=${encodeURIComponent('1 OR 1=1')}`, { usuario: 905 })).status, 400);
});

// Na defesa a peça que abre o processo é a contestação (o caso vai para "Em defesa · processo ativo"); no trabalhista, a
// petição inicial com a pasta já conferida. Fora disso, cumprir não pede o processo e não muda o caso.
test('cumprir protocolando: contestação na defesa e petição inicial no trabalhista; fora da regra não protocola', async (t) => {
  const c = await cena(t);
  const defesa = c.caso({ etapa: 'Aprovada · em elaboração', tese: 'Defesa da empresa' });
  const contestacao = c.prazo(defesa, { tipo: 'Contestação', tese: 'Defesa da empresa' }), inicialNaDefesa = c.prazo(defesa, { tipo: 'Petição inicial', tese: 'Defesa da empresa' });
  const v = (await c.abrir(contestacao)).corpo.acoes.cumprir;
  assert.deepEqual([v.protocolar, v.etapaDepois], [true, 'Em defesa · processo ativo']);
  assert.equal((await c.abrir(inicialNaDefesa)).corpo.acoes.cumprir.protocolar, false, 'na defesa, a petição inicial não é a peça que abre o processo');
  await c.recusa(() => c.post('cumprir', { id: contestacao, semProtocolo: 'Protocolo feito no balcão do fórum.' }), 400, /processo/);
  const r = await c.post('cumprir', { id: contestacao, semProtocolo: 'Protocolo feito no balcão do fórum.', processo: CNJ, tribunal: 'TJRS · 2ª Vara Cível' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.protocolado, r.corpo.cumprido, r.corpo.etapa], [true, true, 'Em defesa · processo ativo']);
  assert.ok(c.naEtapa(defesa, 'Em defesa · processo ativo'));
  assert.equal(c.linha(contestacao).status, 'cumprido');

  const trab = (aceite) => c.caso({ funil: 'Trabalhista', etapa: 'Pasta com a advogada', cliente: 'Marcos A. Silva', campos: aceite ? { ACEITEEM: AGORA } : {} });
  const conferido = trab(true), semConferir = trab(false);
  const pt = c.prazo(conferido, { funil: 'Trabalhista', tese: 'Trabalhista', tipo: 'Petição inicial' });
  const ps = c.prazo(semConferir, { funil: 'Trabalhista', tese: 'Trabalhista', tipo: 'Petição inicial' });
  assert.equal((await c.abrir(pt)).corpo.acoes.cumprir.protocolar, true);
  assert.equal((await c.abrir(ps)).corpo.acoes.cumprir.protocolar, false, 'pasta trabalhista ainda não conferida: cumprir não protocola');
  const rt = await c.post('cumprir', { id: pt, arquivo: { nome: 'protocolo.pdf', base64: PDF }, processo: CNJ, tribunal: 'TRT4 · 3ª Vara do Trabalho de Porto Alegre' });
  assert.equal(rt.status, 200, JSON.stringify(rt.corpo));
  assert.deepEqual([rt.corpo.protocolado, rt.corpo.etapa], [true, 'Protocolada · processo ativo']);
  assert.ok(c.naEtapa(conferido, 'Protocolada · processo ativo', 'Trabalhista'));
  assert.equal(c.f.negocios.get(conferido).UF_CRM_DX_PROCESSO, CNJ);
  // a outra advogada não protocola o caso da colega, nem pelo prazo
  const daColega = c.caso({ etapa: 'Aprovada · em elaboração', advogado: '907' }), pc = c.prazo(daColega, { tipo: 'Petição inicial', advogado_id: '907', advogado_nome: 'Dra. Renata Moura' });
  await c.recusa(() => c.post('cumprir', { id: pc, semProtocolo: 'Protocolo feito no balcão do fórum.', processo: CNJ, tribunal: 'TJRS · 1ª Vara' }), 404);
});

// O custo de abrir é o mesmo com o dobro de tudo o que a tela lista: documentos da pasta, decisões e modelos do acervo,
// eventos, consultas e mensagens da parceira. Medido a frio (app novo, sem o acervo guardado), para contar também o acervo.
test('abrir a frio: o dobro de documentos, decisões, modelos, eventos e mensagens não muda o número de chamadas ao Bitrix24', async (t) => {
  async function medir(n) {
    const c = await cena(t);
    const sub = (classe) => c.f.pasta(IDS.drive[classe], 'Revisão de veículos');
    const m = sub('Modelos de peça'), j = sub('Jurisprudências');
    for (let i = 0; i < n; i++) {
      c.f.arquivo(m, `Réplica · TJRS · modelo ${i}.docx`, DOCX_BYTES);
      c.f.arquivo(j, `TJRS · apelação · decisão ${i}.pdf`, PDF_BYTES);
    }
    const casoId = c.caso(), p = c.prazo(casoId);
    const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão 0.pdf', base64: PDF } });
    const pasta = Number(c.f.arquivos.get(up.corpo.arquivo.id).PARENT_ID);
    for (let i = 1; i < n; i++) {
      c.f.arquivo(pasta, `Decisão ${i}.pdf`, PDF_BYTES);
      c.f.comentario(casoId, `[Portal do Parceiro] Revisa Mais\nMensagem ${i} da parceira.`);
      c.db.ins('eventos', { caso_id: casoId, prazo_id: p, quando: AGORA, quem_id: '905', quem_nome: 'Dra. Beatriz Lopes', tipo: 'cliente', titulo: `Contato com o cliente ${i}`, texto: 'texto' });
      await c.post('consultar', { id: p, assunto: `Consulta ${i}`, texto: 'Pergunta longa o bastante.' });
    }
    const antes = c.f.chamadas.length;
    const r = await c.abrir(p, { aba: 'jurisprudencias' });
    assert.equal(r.status, 200, JSON.stringify(r.corpo).slice(0, 300));
    assert.equal(r.corpo.documentos.total, n);
    assert.equal(r.corpo.jurisprudencias.total, n);
    return c.f.chamadas.slice(antes).map((x) => x.metodo);
  }
  const poucos = await medir(4), dobro = await medir(8);
  assert.equal(dobro.length, poucos.length, `com 4: ${poucos.join(', ')}\ncom 8: ${dobro.join(', ')}`);
  // e o número em si fica travado: o caso, o contato, a parceira, a pasta do caso, as mensagens e as pastas do acervo
  assert.ok(poucos.length <= 11, `abrir o prazo passou a fazer ${poucos.length} chamadas: ${poucos.join(', ')}`);
});

// O acervo fora do ar não derruba o prazo: os dois cartões dizem que não deu para ler (com o registro no servidor), e a
// falha não fica guardada como "vazio" — quem abre depois lê o acervo.
test('acervo fora do ar: o prazo abre, a tela diz que não deu para ler e a falha não fica guardada', async (t) => {
  const c = await cena(t);
  acervo(c);
  const p = c.prazo(c.caso());
  c.f.falhar('disk.folder.getchildren', 2);
  const original = console.error, linhas = [];
  console.error = (...x) => { linhas.push(x.map(String).join(' ')); };
  let v;
  try { v = await c.abrir(p, { aba: 'jurisprudencias' }); } finally { console.error = original; }
  assert.equal(v.status, 200, JSON.stringify(v.corpo).slice(0, 300));
  assert.deepEqual([v.corpo.modelos.indisponivel, v.corpo.jurisprudencias.indisponivel, v.corpo.modelos.total, v.corpo.jurisprudencias.doCaso.length], [true, true, 0, 0]);
  assert.equal(linhas.filter((l) => /prazo: o acervo/.test(l)).length, 2, linhas.join('\n'));
  assert.ok(v.corpo.resumo.fatos.length === 3 && v.corpo.caso, 'o resto da tela veio');
  const depois = (await c.abrir(p, { aba: 'jurisprudencias' })).corpo;
  assert.deepEqual([depois.modelos.indisponivel, depois.modelos.total, depois.jurisprudencias.total], [false, 3, 3]);
});

// A data de hoje é a de Brasília: às 23h59 do dia 9 a data interna (e fatal) do dia 10 ainda não é "hoje" e dá para
// antecipar; à meia-noite vira "hoje" (sem para onde reagendar); à meia-noite do dia 11 fica atrasada. A hora da ciência
// também sai na hora de Brasília.
test('meia-noite em Brasília: "hoje", "atrasado" e o horário da ciência viram na hora certa', async (t) => {
  let agora = '2026-12-10T02:59:59.000Z';
  const a = await montar({ modulos: ['prazo'], relogio: () => new Date(agora) });
  t.after(() => a.fechar());
  const contato = a.f.contato({ nome: 'Ana Paula Ribeiro', cpf: '529.982.247-25' });
  const casoId = a.f.novo('Indicações', 'Protocolada · processo ativo', { TITLE: 'Ana Paula Ribeiro', CONTACT_ID: contato, COMPANY_ID: a.empresas['Revisa Mais Consultoria'], NUMERO: 'SOL-2026-0101', TESE: 'Revisão de veículos', ADVOGADO: '905' });
  const p = a.db.ins('prazos', {
    caso_id: casoId, funil: 'Indicações', cliente: 'Ana Paula Ribeiro', processo: '', parceira: '', tese: 'Revisão de veículos', tipo: 'Réplica', nivel: 'N2', prioridade: 'P2', auto: 0,
    advogado_id: '905', advogado_nome: 'Dra. Beatriz Lopes', inicio: '2026-12-01', data_interna: '2026-12-10', data_fatal: '2026-12-10', status: 'aberto', criado_por: 'teste', criado_em: agora,
  });
  const ver = async () => (await a.get(`/api/prazo/abrir?id=${p}`, { usuario: 905 })).corpo;
  const interna = (v) => v.etiquetas.find((e) => e.texto.startsWith('Data interna')).texto;
  let v = await ver();
  assert.deepEqual([v.acoes.reagendar.pode, v.acoes.cumprir.atrasado, interna(v)], [true, false, 'Data interna: 10/12 · limite para reagendar 10/12']);
  const r = await a.post('/api/prazo/ciencia', { id: p }, { usuario: 905 });
  assert.equal(r.status, 200);
  assert.ok((await ver()).etiquetas.some((e) => e.texto === 'Ciência registrada 09/12 23:59'), 'a ciência às 02h59 UTC é 23h59 do dia 9 em Brasília');
  agora = '2026-12-10T03:00:00.000Z';
  v = await ver();
  assert.deepEqual([v.acoes.reagendar.pode, v.acoes.cumprir.atrasado, interna(v)], [false, false, 'Data interna: hoje · limite para reagendar 10/12']);
  assert.match(v.acoes.reagendar.motivo, /é hoje/);
  agora = '2026-12-11T02:59:59.000Z';
  assert.equal((await ver()).acoes.cumprir.atrasado, false, 'às 23h59 do dia 10 ainda não atrasou');
  agora = '2026-12-11T03:00:00.000Z';
  v = await ver();
  assert.deepEqual([v.acoes.cumprir.atrasado, interna(v)], [true, 'Data interna: 10/12 (atrasada) · limite para reagendar 10/12']);
  assert.match(v.acoes.reagendar.motivo, /já passou/);
});

// Dois cliques seguidos (ou duas abas) não cumprem duas vezes, não mandam a peça duas vezes e não duplicam a ciência.
test('clique duplo: cumprir, enviar a peça e a ciência ao mesmo tempo gravam uma vez só', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId), q = c.prazo(casoId, { tipo: 'Contrarrazões' });
  const ciencias = await Promise.all([c.post('ciencia', { id: p }), c.post('ciencia', { id: p })]);
  assert.deepEqual(ciencias.map((r) => r.status), [200, 200]);
  assert.equal(c.titulos(casoId).filter((x) => x === 'Ciência do prazo').length, 1);
  const pecas = await Promise.all([1, 2].map(() => c.post('revisao-enviar', { id: q, arquivo: { nome: 'contrarrazoes.docx', base64: DOCX } })));
  assert.deepEqual(pecas.map((r) => r.status).sort(), [200, 409], JSON.stringify(pecas.map((r) => r.corpo)));
  assert.equal([...c.f.arquivos.values()].filter((x) => /^contrarrazoes/.test(x.NAME)).length, 1, 'a segunda peça não ficou solta no Drive');
  const cumprir = await Promise.all([1, 2].map(() => c.post('cumprir', { id: p, arquivo: { nome: 'protocolo.pdf', base64: PDF } })));
  assert.deepEqual(cumprir.map((r) => r.status).sort(), [200, 409], JSON.stringify(cumprir.map((r) => r.corpo)));
  assert.equal(c.titulos(casoId).filter((x) => /Prazo cumprido/.test(x)).length, 1);
  assert.equal([...c.f.arquivos.values()].filter((x) => /^protocolo/.test(x.NAME)).length, 1, 'o segundo comprovante não ficou solto no Drive');
});

// O Bitrix24 falha no meio do envio: a resposta diz que não deu, e nada fica gravado pela metade (nem evento, nem arquivo).
test('Bitrix24 falha no envio de documento, da peça e do comprovante: mensagem clara e nada gravado pela metade', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  for (const [rota, corpo] of [
    ['documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão.pdf', base64: PDF } }],
    ['revisao-enviar', { id: p, arquivo: { nome: 'peça.docx', base64: DOCX } }],
    ['cumprir', { id: p, arquivo: { nome: 'protocolo.pdf', base64: PDF } }],
  ]) {
    c.f.falhar('disk.folder.uploadfile');
    const antes = c.db.all('SELECT * FROM eventos'), linha = c.linha(p), arquivos = c.f.arquivos.size;
    const r = await c.post(rota, corpo);
    assert.ok(r.status >= 500, `${rota}: ${r.status} ${JSON.stringify(r.corpo)}`);
    assert.match(r.corpo.erro, /Bitrix24/, `${rota}: a mensagem diz quem falhou`);
    assert.deepEqual(c.db.all('SELECT * FROM eventos'), antes, `${rota}: gravou evento`);
    assert.deepEqual(c.linha(p), linha, `${rota}: mexeu no prazo`);
    assert.equal(c.f.arquivos.size, arquivos, `${rota}: ficou arquivo no Drive`);
  }
  // e, com o Bitrix24 de volta, o mesmo pedido passa
  assert.equal((await c.post('cumprir', { id: p, arquivo: { nome: 'protocolo.pdf', base64: PDF } })).status, 200);
});

// O Portal mostra à parceira todo comentário do caso que começa com uma das marcas. O trabalho interno do prazo (ciência,
// reagendamento, consulta, revisão, documento, cumprimento) não vira mensagem para ela; o pedido de documentos leva só o que
// a advogada escreveu no pedido.
test('mensagem à parceira: só o pedido de documentos (e a orientação da pasta devolvida) chega a ela, nada do trabalho interno', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  const visiveis = (id) => [...c.f.comentarios.values()].filter((x) => Number(x.ENTITY_ID) === Number(id) && /^\[(Para a parceira|Portal do Parceiro)\]/.test(x.COMMENT)).map((x) => x.COMMENT);
  const ok = async (r) => { const x = await r; assert.equal(x.status, 200, JSON.stringify(x.corpo)); return x.corpo; };
  await ok(c.post('ciencia', { id: p }));
  await ok(c.post('reagendar', { id: p, data: '2026-12-08', motivo: 'NOTA INTERNA do reagendamento' }));
  const consulta = await ok(c.post('consultar', { id: p, assunto: 'Assunto interno', texto: 'NOTA INTERNA da consulta ao coordenador' }));
  await ok(c.post('consulta-responder', { id: p, consulta: consulta.consultaId, texto: 'NOTA INTERNA da resposta' }, 902));
  await ok(c.post('revisao-enviar', { id: p, arquivo: { nome: 'replica.docx', base64: DOCX }, nota: 'NOTA INTERNA da peça' }));
  await ok(c.post('revisao-ajuste', { id: p, nota: 'NOTA INTERNA do ajuste pedido pelo supervisor' }, 902));
  await ok(c.post('documento', { id: p, categoria: 'Peças do escritório', arquivo: { nome: 'minuta.docx', base64: DOCX } }));
  assert.deepEqual(visiveis(casoId), [], 'trabalho interno do prazo virou mensagem para a parceira');
  const r = await ok(c.post('devolver', { id: p, titulo: 'Documentos para a réplica', pedido: 'Enviar o contrato original assinado.', itens: 'Contrato original', vence: '2026-12-07' }));
  const d = c.f.negocios.get(r.diligenciaId);
  const tudo = JSON.stringify(d);
  assert.ok(!tudo.includes('NOTA INTERNA') && !tudo.includes('Dra. Beatriz'), `a diligência levou dado interno: ${tudo.slice(0, 400)}`);
  assert.deepEqual([d.TITLE, d.UF_CRM_DX_PEDIDO, d.UF_CRM_DX_ITENS], ['Documentos para a réplica', 'Enviar o contrato original assinado.', ['Contrato original']]);
  await ok(c.post('cumprir', { id: p, semProtocolo: 'NOTA INTERNA: ciência de decisão sem peça.' }));
  assert.deepEqual(visiveis(casoId), [], 'cumprir o prazo virou mensagem para a parceira');
  // na conferência, a pasta volta com a orientação escrita — e só ela
  const naConferencia = c.caso({ etapa: 'Com o advogado · conferência' }), p2 = c.prazo(naConferencia, { tipo: 'Petição inicial' });
  await ok(c.post('devolver', { id: p2, orientacao: 'Falta o contrato legível e o comprovante de residência.' }));
  const msgs = visiveis(naConferencia);
  assert.equal(msgs.length, 1, JSON.stringify(msgs));
  assert.equal(msgs[0], '[Para a parceira] A pasta foi devolvida para complementação de documentos.\nOrientação do advogado: Falta o contrato legível e o comprovante de residência.\nDepois de anexar o que falta, envie os documentos de novo pelo Portal.');
});

// Cada rota de download só entrega o que é dela: arquivo do acervo não sai pela rota da pasta do caso, arquivo de caso não sai
// pelas rotas do acervo, modelo não sai como jurisprudência — e nenhuma recusa leva os bytes.
test('download pela rota errada: acervo pela pasta do caso, caso pelo acervo, modelo como jurisprudência — 404 sem bytes', async (t) => {
  const c = await cena(t);
  const x = acervo(c);
  const p = c.prazo(c.caso());
  const up = await c.post('documento', { id: p, categoria: 'Juízo e decisões', arquivo: { nome: 'Decisão.pdf', base64: PDF } });
  const doCaso = up.corpo.arquivo.id;
  for (const caminho of [
    `/api/prazo/arquivo?id=${p}&arquivo=${x.juros}`, `/api/prazo/arquivo?id=${p}&arquivo=${x.melhor}`,
    `/api/prazo/jurisprudencia?arquivo=${doCaso}`, `/api/prazo/modelo?arquivo=${doCaso}`, `/api/prazo/jurisprudencia?arquivo=${x.melhor}`,
  ]) {
    const r = await c.a.get(caminho, { usuario: 905 });
    assert.equal(r.status, 404, caminho);
    assert.ok(!r.bytes.includes(PDF_BYTES) && !r.bytes.includes(DOCX_BYTES), `${caminho}: a recusa levou o arquivo`);
  }
});

// "Enviar peça para revisão" aceita Word ou PDF; o supervisor valida e a peça (em PDF) baixa pela rota do prazo.
test('revisão da peça em PDF: entra em "Peças do escritório", o supervisor valida e o PDF baixa pela rota do prazo', async (t) => {
  const c = await cena(t);
  const casoId = c.caso(), p = c.prazo(casoId);
  await c.recusa(() => c.post('revisao-enviar', { id: p, arquivo: { nome: 'replica.txt', base64: Buffer.from('texto').toString('base64') } }), 400);
  const r = await c.post('revisao-enviar', { id: p, arquivo: { nome: 'replica_v1.pdf', base64: PDF } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(c.pastaDe(c.doDrive('replica_v1.pdf')), 'Peças do escritório');
  const v = await c.post('revisao-validar', { id: p, nota: 'Pode protocolar.' }, 902);
  assert.equal(v.status, 200, JSON.stringify(v.corpo));
  assert.deepEqual([c.linha(p).status, c.linha(p).revisao], ['aberto', 'validada']);
  const baixada = await c.a.get(`/api/prazo/revisao?id=${p}`, { usuario: 905 });
  assert.equal(baixada.status, 200);
  assert.deepEqual(baixada.bytes, PDF_BYTES);
  assert.ok(c.titulos(casoId).some((x) => /validou|validada/i.test(x)), c.titulos(casoId).join(' | '));
});
