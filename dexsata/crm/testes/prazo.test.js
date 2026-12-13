'use strict';
// Módulo "prazo" (crm/modulos/prazo.js): a tela #prazo/<id> da página 12. Acesso (sem perfil, perfil sem acesso,
// "próprios"), entrada conferida no servidor, cada ação no caminho feliz (conferindo o Bitrix24 de mentira e o banco),
// recusas que não gravam nada, as regras da tela (o que cada um pode fazer, protocolar ao cumprir, aderência dos modelos)
// e o custo: abrir o prazo não faz mais chamadas ao Bitrix24 quando o CRM tem o dobro de negócios.
const test = require('node:test');
const assert = require('node:assert/strict');
const { montar } = require('./apoio');
const IDS = require('../../bitrix/ids.json');

const AGORA = '2026-12-03T13:00:00.000Z';          // quinta-feira, 10h em Brasília
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1');
const PDF = PDF_BYTES.toString('base64');
const DOCX_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('peça em Word')]);
const DOCX = DOCX_BYTES.toString('base64');
const CNJ = '5001234-59.2026.8.21.0001';

async function cena(t) {
  const a = await montar({ modulos: ['prazo'], relogio: () => new Date(AGORA) });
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
    ...Object.fromEntries(['prazos', 'eventos', 'consultas', 'consulta_msgs', 'auditoria'].map((n) => [n, db.all(`SELECT * FROM ${n} ORDER BY 1`)])),
  }));
  async function recusa(pedido, status, trecho) {
    const antes = foto();
    const r = await pedido();
    assert.equal(r.status, status, JSON.stringify(r.corpo));
    if (trecho) assert.match(r.corpo.erro || JSON.stringify(r.corpo), trecho);
    assert.deepEqual(foto(), antes, 'a recusa gravou alguma coisa');
    return r;
  }
  const abrir = (id, o = {}) => a.get(`/api/prazo/abrir?id=${id}${o.busca ? `&busca=${encodeURIComponent(o.busca)}` : ''}`, { usuario: o.usuario || 905 });
  const post = (rota, corpo, usuario = 905, op = {}) => a.post(`/api/prazo/${rota}`, corpo, { usuario, ...op });
  const naEtapa = (casoId, nome, funil = 'Indicações') => f.negocios.get(casoId).STAGE_ID === f.etapa(funil, nome);
  const doDrive = (nome) => [...f.arquivos.values()].find((x) => x.NAME === nome);
  const pastaDe = (arquivo) => f.pastas.get(Number(arquivo.PARENT_ID)).NAME;
  return { a, f, db, RM, caso, prazo, linha, titulos, foto, recusa, abrir, post, naEtapa, doDrive, pastaDe };
}

// ---------- acesso ----------
test('acesso: sem perfil e perfil sem prazos recebem 403; quem só vê abre mas não altera', async (t) => {
  const c = await cena(t);
  const p = c.prazo(c.caso());
  assert.equal((await c.abrir(p, { usuario: 999 })).status, 403);
  assert.equal((await c.abrir(p, { usuario: 904 })).status, 403, 'financeiro não tem prazos');
  assert.equal((await c.post('reagendar', { id: p, data: '2026-12-08', motivo: 'motivo qualquer válido' }, 999)).status, 403);
  for (const quem of [903, 906]) {
    const r = await c.abrir(p, { usuario: quem });
    assert.equal(r.status, 200, `perfil ${quem} vê os prazos`);
    assert.equal(r.corpo.acoes.reagendar.pode, false);
    assert.match(r.corpo.acoes.reagendar.motivo, /sem alterar/);
    await c.recusa(() => c.post('reagendar', { id: p, data: '2026-12-08', motivo: 'motivo qualquer válido' }, quem), 403);
    await c.recusa(() => c.post('cumprir', { id: p, semProtocolo: 'ciência de decisão sem peça' }, quem), 403);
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

test('modelos e jurisprudências: aderência por regra explicada, pasta da tese, busca e download só com o acervo', async (t) => {
  const c = await cena(t);
  const x = acervo(c);
  const casoId = c.caso({ campos: { TRIBUNAL: 'TJRS · 3ª Vara Cível de Porto Alegre', PARTECONT: 'Banco X S.A.', PROCESSO: CNJ, RESUMO: 'Capitalização mensal de juros não pactuada no financiamento do veículo.' } });
  const p = c.prazo(casoId);
  const v = (await c.abrir(p)).corpo;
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
  const adm = (await c.abrir(p, { usuario: 903 })).corpo;
  assert.deepEqual([adm.modelos.acesso, adm.jurisprudencias.acesso], [false, false]);
  assert.equal((await c.a.get(`/api/prazo/modelo?arquivo=${x.melhor}`, { usuario: 903 })).status, 403);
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
  // caso, contato e empresa, a pasta e as categorias com arquivo, a linha do tempo; o acervo fica guardado por 5 min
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
