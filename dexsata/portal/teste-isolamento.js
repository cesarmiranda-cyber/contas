'use strict';
// Testes de vazamento e de falhas: duas parceiras; em cada rota, a parceira B tenta alcançar dado da parceira A e precisa ser recusada.
// Rodar: node --test portal/teste-isolamento.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('./server');
const Falso = require('./bitrix-falso');
const Bitrix = require('./bitrix');

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const SEGREDO = 'segredo-interno-de-teste-com-mais-de-32-caracteres';
const ACEITES = ['cliente_ciente', 'sem_promessa', 'sem_vantagem', 'sem_valores'];

test('portal do parceiro', async (t) => {
  const f = Falso.criar();
  const { servidor, db } = criarApp({ banco: ':memory:', bitrix: f.bx, tokenInterno: SEGREDO, cookieSeguro: false });
  await new Promise((ok) => servidor.listen(0, ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  t.after(() => { servidor.close(); db.close(); });

  const chamar = async (caminho, { corpo, cookie, interno, cabecalhos, cru } = {}) => {
    const h = { ...(corpo ? { 'Content-Type': 'application/json', 'X-DX': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(interno ? { Authorization: `Bearer ${SEGREDO}`, 'X-Vibe-Caller-Kind': 'external-api' } : {}), ...cabecalhos };
    const r = await fetch(base + caminho, { method: corpo ? 'POST' : 'GET', headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
    if (cru) return { status: r.status, tipo: r.headers.get('content-type'), bytes: Buffer.from(await r.arrayBuffer()) };
    return { status: r.status, corpo: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const preparar = async (empresaId, email) => {
    const c = await chamar('/interno/parceira', { corpo: { empresaId, nome: `Admin ${empresaId}`, email }, interno: true });
    assert.equal(c.status, 200);
    assert.equal((await chamar('/api/convite', { corpo: { token: c.corpo.convite, senha: 'SenhaForte123' } })).status, 200);
    const e = await chamar('/api/entrar', { corpo: { email, senha: 'SenhaForte123' } });
    assert.equal(e.status, 200);
    return e.cookie;
  };
  const A = await preparar(501, 'admin@a.test'), B = await preparar(502, 'admin@b.test');
  const nova = { nome: 'Maria da Silva', cpf: '529.982.247-25', telefone: '51999990000', tese: 'Agronegócio', resumo: 'Cliente com contrato de crédito rural a revisar.', urgente: false };
  const P = (caminho, corpo, cookie) => chamar(caminho, { corpo, cookie });

  // dados da parceira A
  const idA = (await P('/api/indicacoes', nova, A)).corpo.id;
  const fatA = f.novo('Faturas', 'A vencer', 501, { TITLE: 'Fatura A', OPPORTUNITY: 900, UF_CRM_DX_FATTIPO: f.lista('FATTIPO', 'Pacote mensal') });
  f.novo('Faturas', 'A vencer', 501, { TITLE: 'Parcela de cliente', UF_CRM_DX_FATTIPO: f.lista('FATTIPO', 'Parcela de acordo') });
  const prazoA = f.novo('Diligências da parceira', 'Novo · dar ciência', 501, { TITLE: 'Extrato do contrato', UF_CRM_DX_CASO: idA, UF_CRM_DX_ITENS: ['Extrato', 'Comprovante'], UF_CRM_DX_VENCE: '2030-01-10' });
  const captA = f.novo('Indicações', 'Captado · novo', 501, { TITLE: 'Cobrança', UF_CRM_DX_TESE: f.lista('TESE', 'Defesa da empresa'), UF_CRM_DX_NUMERO: 'SOL-1', UF_CRM_DX_AUTOR: 'Banco X' });
  const orcA = f.novo('Indicações', 'Orçamento para aprovar', 501, { TITLE: 'Defesa 2', UF_CRM_DX_TESE: f.lista('TESE', 'Defesa da empresa'), UF_CRM_DX_ORCVALOR: '1500|BRL' });
  const chA = (await P('/api/chamados', { destino: 'Financeiro', assunto: 'Dúvida da fatura', mensagem: 'Qual o vencimento da fatura de dezembro?' }, A)).corpo.id;

  const GETS = () => ['/api/eu', '/api/opcoes', '/api/casos', `/api/caso?id=${idA}`, '/api/cpf?n=52998224725', `/api/caso/documento?id=${idA}&item=rg_cpf&n=0`, '/api/monitorados', '/api/prazos', '/api/faturas', '/api/chamados', `/api/chamado?id=${chA}`, '/api/materiais', '/api/material?id=1', '/api/avisos', '/api/equipe', '/api/atividade', '/api/comunicados', '/api/novidades', `/api/prazo?id=${prazoA}`, `/api/prazo/arquivo?id=${prazoA}&n=1`];
  const POSTS = () => [['/api/indicacoes', nova], ['/api/caso/rascunho', { id: idA, resumo: 'x' }], ['/api/caso/anexar', { id: idA, item: 'rg_cpf', nome: 'a.pdf', conteudo: PDF }], ['/api/caso/nao-se-aplica', { id: idA, item: 'rg_cpf', justificativa: 'Cliente não possui este documento.' }],
    ['/api/indicacao/enviar', { id: idA, aceites: ACEITES }], ['/api/defesas', { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS 1ª Vara', autor: 'Fulano', tipoAcao: 'Cobrança' }], ['/api/defesas/corrigir', { id: captA }], ['/api/caso/lido', { id: idA, msg: 1 }], ['/api/caso/acao', { id: captA, acao: 'arquivar' }], ['/api/caso/observacao', { id: idA, texto: 'Olá' }],
    ['/api/monitorados', { documento: '111.444.777-35', nome: 'Sócio Um' }], ['/api/prazo/ciencia', { id: prazoA }], ['/api/prazo/movimento', { id: prazoA, texto: 'Liguei para o cliente' }], ['/api/prazo/anexar', { id: prazoA, n: 1, nome: 'a.pdf', conteudo: PDF }], ['/api/prazo/entregar', { id: prazoA }],
    ['/api/prazo/baixa', { id: prazoA }], ['/api/prazo/mais-prazo', { id: prazoA, texto: 'Preciso de mais cinco dias' }], ['/api/chamados', { destino: 'Sistemas', assunto: 'Assunto', mensagem: 'Mensagem longa o bastante' }], ['/api/chamado/responder', { id: chA, texto: 'Oi' }], ['/api/avisos', {}], ['/api/senha', {}], ['/api/equipe', {}], ['/api/equipe/situacao', {}],
    ['/api/monitorados/remover', { documento: '111.444.777-35' }], ['/api/comunicados/lido', { id: 1 }],
    ['/api/conta/nome', { nome: 'Nome Qualquer' }], ['/api/dois-passos/iniciar', {}], ['/api/dois-passos/ativar', { codigo: '123456' }], ['/api/dois-passos/desativar', { senha: 'x', codigo: '123456' }],
    ['/api/trocar-empresa', { conta: 1, senha: 'SenhaForte123' }], ['/api/equipe/nome', { id: 1, nome: 'Nome Qualquer' }], ['/api/equipe/email', { id: 1, email: 'z@z.test' }]];

  await t.test('sem sessão, toda rota da parceira é recusada (GET e POST)', async () => {
    for (const c of GETS()) assert.equal((await chamar(c)).status, 401, c);
    for (const [c, corpo] of POSTS()) assert.equal((await chamar(c, { corpo })).status, 401, c);
  });
  await t.test('POST sem o cabeçalho X-DX (CSRF) ou sem JSON é recusado', async () => {
    const r = await fetch(base + '/api/caso/observacao', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: A }, body: JSON.stringify({ id: idA, texto: 'Olá' }) });
    assert.equal(r.status, 400);
    const r2 = await fetch(base + '/api/caso/observacao', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-DX': '1', Cookie: A }, body: 'x' });
    assert.equal(r2.status, 415);
    const r3 = await fetch(base + '/api/caso/observacao', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1', Cookie: A }, body: '{quebrado' });
    assert.equal(r3.status, 400);
    assert.equal((await chamar('/api/nao-existe', { cookie: A })).status, 404);
  });
  await t.test('a dona vê o que é dela, com CPF mascarado e sem parcelas de cliente', async () => {
    const l = (await chamar('/api/casos', { cookie: A })).corpo;
    assert.equal(l.length, 3);
    const c = (await chamar(`/api/caso?id=${idA}`, { cookie: A })).corpo;
    assert.equal(c.cpf, '***.982.247-**'); assert.equal(c.checklist.length, 21); assert.equal(c.prazos.length, 1);
    assert.ok(!JSON.stringify(c).includes('52998224725'));
    const fs = (await chamar('/api/faturas', { cookie: A })).corpo;
    assert.equal(fs.length, 1); assert.equal(fs[0].id, fatA);
    assert.equal((await chamar('/api/prazos', { cookie: A })).corpo[0].cliente, 'Maria da Silva');
    assert.equal((await chamar('/api/chamados', { cookie: A })).corpo[0].numero, `CH-${String(chA).padStart(4, '0')}`);
  });
  await t.test('B não lista nada de A', async () => {
    for (const c of ['/api/casos', '/api/prazos', '/api/faturas', '/api/chamados']) assert.deepEqual((await chamar(c, { cookie: B })).corpo, [], c);
    assert.deepEqual((await chamar('/api/cpf?n=52998224725', { cookie: B })).corpo, { existe: false });
    assert.equal((await chamar('/api/cpf?n=52998224725', { cookie: A })).corpo.existe, true);
  });
  await t.test('B não abre, altera nem baixa nada de A (404 em toda rota com id)', async () => {
    await P('/api/caso/anexar', { id: idA, item: 'rg_cpf', nome: 'rg.pdf', conteudo: PDF }, A);
    const antes = JSON.stringify([...f.negocios.values()]), nc = f.comentarios.length, na = f.arquivos.size;
    for (const c of [`/api/caso?id=${idA}`, `/api/caso/documento?id=${idA}&item=rg_cpf&n=0`, `/api/chamado?id=${chA}`, `/api/caso?id=${fatA}`, `/api/caso?id=${prazoA}`]) assert.equal((await chamar(c, { cookie: B })).status, 404, c);
    const tent = [1, 2, 3].map((d) => ({ data: `2026-12-0${d}`, meio: 'WhatsApp', resultado: 'Sem resposta' }));
    const ataques = [['/api/caso/rascunho', { id: idA, resumo: 'invadido' }], ['/api/caso/anexar', { id: idA, item: 'residencia', nome: 'a.pdf', conteudo: PDF }], ['/api/caso/nao-se-aplica', { id: idA, item: 'residencia', justificativa: 'Cliente não possui este documento.' }],
      ['/api/indicacao/enviar', { id: idA, aceites: ACEITES }], ['/api/caso/acao', { id: captA, acao: 'arquivar' }], ['/api/caso/acao', { id: orcA, acao: 'aprovar-orcamento' }], ['/api/caso/acao', { id: idA, acao: 'cancelar' }], ['/api/caso/observacao', { id: idA, texto: 'Olá' }],
      ['/api/prazo/ciencia', { id: prazoA }], ['/api/prazo/movimento', { id: prazoA, texto: 'Liguei para o cliente' }], ['/api/prazo/anexar', { id: prazoA, n: 1, nome: 'a.pdf', conteudo: PDF }], ['/api/prazo/entregar', { id: prazoA }],
      ['/api/prazo/baixa', { id: prazoA, motivo: 'Outro', tentativas: tent, termoRisco: true, informacoes: 'Cliente não respondeu a nenhum contato.' }], ['/api/prazo/mais-prazo', { id: prazoA, texto: 'Preciso de mais cinco dias' }], ['/api/chamado/responder', { id: chA, texto: 'Oi' }],
      ['/api/indicacoes', { casoOrigem: idA, tese: 'Agronegócio', resumo: 'Novo pedido para cliente de outra parceira.' }], ['/api/chamados', { destino: 'Financeiro', casoId: idA, assunto: 'Assunto', mensagem: 'Mensagem longa o bastante' }]];
    for (const [c, corpo] of ataques) assert.equal((await P(c, corpo, B)).status, 404, `${c} ${JSON.stringify(corpo).slice(0, 40)}`);
    assert.equal(JSON.stringify([...f.negocios.values()]), antes); assert.equal(f.comentarios.length, nc); assert.equal(f.arquivos.size, na);
  });
  await t.test('um tipo de registro não abre como outro (fatura como caso, caso como prazo, id malformado)', async () => {
    assert.equal((await chamar(`/api/caso?id=${fatA}`, { cookie: A })).status, 404);
    assert.equal((await P('/api/prazo/ciencia', { id: idA }, A)).status, 404);
    assert.equal((await P('/api/chamado/responder', { id: idA, texto: 'Oi' }, A)).status, 404);
    for (const id of ['abc', '-1', '1 OR 1=1', '', '99999999']) assert.equal((await chamar(`/api/caso?id=${encodeURIComponent(id)}`, { cookie: A })).status, 404, id);
  });
  await t.test('empresa enviada pelo navegador é ignorada', async () => {
    const r = await P('/api/indicacoes', { ...nova, cpf: '111.444.777-35', empresaId: 501, COMPANY_ID: 501 }, B);
    assert.equal(r.status, 200);
    assert.equal(f.negocios.get(r.corpo.id).COMPANY_ID, 502);
    assert.equal((await chamar('/api/casos?empresaId=501&COMPANY_ID=501', { cookie: B })).corpo.length, 1);
    const d = await P('/api/defesas', { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS 1ª Vara', autor: 'Fulano', tipoAcao: 'Cobrança', empresaId: 501 }, B);
    assert.equal(f.negocios.get(d.corpo.id).COMPANY_ID, 502);
  });
  await t.test('validações da nova indicação', async () => {
    for (const [campo, valor] of [['cpf', '111.111.111-11'], ['cpf', '123'], ['nome', 'Maria'], ['telefone', '999'], ['tese', 'Trabalhista'], ['tese', 'Defesa da empresa'], ['tese', '']]) assert.equal((await P('/api/indicacoes', { ...nova, [campo]: valor }, A)).status, 400, `${campo}=${valor}`);
    assert.equal((await P('/api/indicacoes', { ...nova, tese: 'Revisão de veículos' }, A)).status, 400);
    assert.equal((await P('/api/indicacoes', { ...nova, tese: 'Revisão de veículos', procedimento: 'Inventado' }, A)).status, 400);
    assert.equal((await chamar('/api/cpf?n=123', { cookie: A })).status, 400);
  });
  await t.test('documentos: só PDF válido, justificativa obrigatória, envio exige checklist e aceites', async () => {
    const semPdf = Buffer.from('MZ executavel').toString('base64');
    assert.equal((await P('/api/caso/anexar', { id: idA, item: 'residencia', nome: 'a.exe', conteudo: PDF }, A)).status, 400);
    assert.equal((await P('/api/caso/anexar', { id: idA, item: 'residencia', nome: 'a.pdf', conteudo: semPdf }, A)).status, 400);
    assert.equal((await P('/api/caso/anexar', { id: idA, item: 'inexistente', nome: 'a.pdf', conteudo: PDF }, A)).status, 400);
    assert.equal((await P('/api/caso/nao-se-aplica', { id: idA, item: 'residencia', justificativa: 'curta' }, A)).status, 400);
    assert.equal((await P('/api/indicacao/enviar', { id: idA, aceites: ACEITES }, A)).status, 400, 'checklist incompleto');
    const c = (await chamar(`/api/caso?id=${idA}`, { cookie: A })).corpo;
    for (const i of c.checklist.filter((x) => x.situacao === 'pendente')) assert.equal((await P('/api/caso/nao-se-aplica', { id: idA, item: i.item, justificativa: 'Cliente não possui este documento.' }, A)).status, 200);
    assert.equal((await P('/api/caso/nao-se-aplica', { id: idA, item: 'residencia', desfazer: true }, A)).status, 200);
    assert.equal((await P('/api/caso/anexar', { id: idA, item: 'residencia', nome: 'cpf.pdf', conteudo: PDF }, A)).status, 200);
    const b = await chamar(`/api/caso/documento?id=${idA}&item=residencia&n=0`, { cookie: A, cru: true });
    assert.equal(b.status, 200); assert.equal(b.tipo, 'application/pdf'); assert.ok(b.bytes.toString('latin1').startsWith('%PDF-'));
    assert.equal((await chamar(`/api/caso/documento?id=${idA}&item=residencia&n=5`, { cookie: A })).status, 404);
    assert.equal((await P('/api/indicacao/enviar', { id: idA, aceites: ACEITES.slice(0, 3) }, A)).status, 400, 'faltou aceite');
    assert.equal((await P('/api/indicacao/enviar', { id: idA, aceites: ACEITES }, A)).status, 200);
    assert.equal(f.negocios.get(idA).STAGE_ID, f.etapaId('Indicações', 'Aguardando anuência do cliente'));
    assert.equal(db.prepare('SELECT COUNT(*) n FROM aceites WHERE negocio_id = ?').get(idA).n, 4);
    assert.equal((await P('/api/indicacao/enviar', { id: idA, aceites: ACEITES }, A)).status, 409, 'envio repetido');
    assert.equal((await P('/api/caso/anexar', { id: idA, item: 'residencia', nome: 'cpf.pdf', conteudo: PDF }, A)).status, 409, 'depois de enviada não troca documento');
    assert.equal((await P('/api/caso/rascunho', { id: idA, resumo: 'x' }, A)).status, 409);
  });
  await t.test('indicação incidental reaproveita o cliente da própria carteira', async () => {
    const r = await P('/api/indicacoes', { casoOrigem: idA, tese: 'Exibição de documentos', resumo: 'Cliente precisa do contrato do banco.' }, A);
    assert.equal(r.status, 200);
    assert.equal(f.negocios.get(r.corpo.id).CONTACT_ID, f.negocios.get(idA).CONTACT_ID);
    assert.equal((await chamar(`/api/caso?id=${idA}`, { cookie: A })).corpo.outros.length, 1);
    assert.equal((await P('/api/indicacoes', { casoOrigem: captA, tese: 'Agronegócio', resumo: 'Defesa não serve de origem para incidental.' }, A)).status, 400);
  });
  await t.test('defesas: ações só nas etapas certas', async () => {
    assert.equal((await P('/api/caso/acao', { id: captA, acao: 'aprovar-orcamento' }, A)).status, 409);
    assert.equal((await P('/api/caso/acao', { id: idA, acao: 'arquivar' }, A)).status, 409, 'indicação não é defesa');
    assert.equal((await P('/api/caso/acao', { id: captA, acao: 'inventada' }, A)).status, 400);
    assert.equal((await P('/api/caso/acao', { id: captA, acao: 'arquivar' }, A)).status, 200);
    assert.equal((await P('/api/caso/acao', { id: captA, acao: 'reabrir' }, A)).status, 200);
    assert.equal((await P('/api/caso/acao', { id: captA, acao: 'enviar-defesa' }, A)).status, 200);
    assert.equal((await P('/api/caso/acao', { id: orcA, acao: 'aprovar-orcamento' }, A)).status, 200);
    assert.equal(f.negocios.get(orcA).STAGE_ID, f.etapaId('Indicações', 'Aprovado · enviar documentos'));
    assert.equal((await P('/api/caso/acao', { id: orcA, acao: 'documentos-enviados' }, A)).status, 400, 'faltam os 5 documentos');
    for (const [campo, valor] of [['processo', '123'], ['ar', '2999-01-01'], ['ar', 'ontem'], ['autor', '']]) assert.equal((await P('/api/defesas', { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS 1ª Vara', autor: 'Fulano', tipoAcao: 'Cobrança', [campo]: valor }, A)).status, 400, campo);
    const d = await P('/api/defesas', { processo: '0001234-56.2026.8.21.0001', tribunal: 'TJRS 1ª Vara', autor: 'Fulano', tipoAcao: 'Cobrança', ar: '2026-12-01' }, A);
    assert.equal(d.status, 200);
    const c = (await chamar(`/api/caso?id=${d.corpo.id}`, { cookie: A })).corpo;
    assert.equal(c.defesa, true); assert.equal(c.checklist.length, 5); assert.ok(c.prazoDefesa > '2026-12-15');
    assert.equal((await P('/api/indicacao/enviar', { id: d.corpo.id }, A)).status, 400);
    for (const i of c.checklist) await P('/api/caso/anexar', { id: d.corpo.id, item: i.item, nome: 'd.pdf', conteudo: PDF }, A);
    assert.equal((await P('/api/indicacao/enviar', { id: d.corpo.id }, A)).status, 200);
    assert.equal(f.negocios.get(d.corpo.id).STAGE_ID, f.etapaId('Indicações', 'Aguardando precificação'));
  });
  await t.test('recusa do orçamento: exige o motivo; vai ao MOTENC e à linha do tempo; B não recusa o de A', async () => {
    const orc = f.novo('Indicações', 'Orçamento para aprovar', 501, { TITLE: 'Defesa 3', UF_CRM_DX_TESE: f.lista('TESE', 'Defesa da empresa'), UF_CRM_DX_ORCVALOR: '1800|BRL', UF_CRM_DX_NUMERO: 'SOL-2026-0777' });
    assert.equal((await P('/api/caso/acao', { id: orc, acao: 'recusar-orcamento' }, A)).status, 400, 'sem motivo');
    assert.equal((await P('/api/caso/acao', { id: orc, acao: 'recusar-orcamento', motivo: 'Caro' }, A)).status, 400, 'motivo fora da lista');
    assert.equal((await P('/api/caso/acao', { id: orc, acao: 'recusar-orcamento', motivo: 'Outro', detalhe: 'abc' }, A)).status, 400, '"Outro" sem explicação');
    assert.equal((await P('/api/caso/acao', { id: orc, acao: 'recusar-orcamento', motivo: 'Preço' }, B)).status, 404, 'B não recusa o de A');
    assert.equal(f.negocios.get(orc).STAGE_ID, f.etapaId('Indicações', 'Orçamento para aprovar'), 'nada mudou');
    const r = await P('/api/caso/acao', { id: orc, acao: 'recusar-orcamento', motivo: 'Outro', detalhe: '  O cliente\nvai negociar direto  ' }, A);
    assert.equal(r.status, 200);
    const d = f.negocios.get(orc);
    assert.equal(d.STAGE_ID, f.etapaId('Indicações', 'Orçamento recusado'));
    assert.equal(d.UF_CRM_DX_MOTENC, 'Recusa do orçamento: Outro — O cliente vai negociar direto');
    const com = f.comentarios.filter((c) => Number(c.ENTITY_ID) === orc).map((c) => c.COMMENT);
    assert.ok(com.some((c) => c.startsWith('[Portal do Parceiro]') && c.includes('Recusou o orçamento. Motivo: Outro — O cliente vai negociar direto')), com.join(' | '));
    const aud = (await chamar('/interno/auditoria', { corpo: { acoes: ['caso.recusar-orcamento'] }, interno: true })).corpo;
    assert.deepEqual(JSON.parse(aud[0].detalhe), { numero: 'SOL-2026-0777', etapa: 'Orçamento recusado', motivo: 'Outro' }, 'na auditoria vai só o motivo da lista, não o texto livre');
  });
  await t.test('prazos: ciência → anexos → entrega; baixa exige 3 tentativas e termo de risco', async () => {
    assert.equal((await P('/api/prazo/entregar', { id: prazoA }, A)).status, 409, 'sem ciência');
    assert.equal((await P('/api/prazo/ciencia', { id: prazoA }, A)).status, 200);
    assert.equal((await P('/api/prazo/ciencia', { id: prazoA }, A)).status, 409);
    assert.equal((await P('/api/prazo/entregar', { id: prazoA }, A)).status, 400, 'faltam documentos');
    assert.equal((await P('/api/prazo/anexar', { id: prazoA, n: 9, nome: 'a.pdf', conteudo: PDF }, A)).status, 400);
    const tent = [1, 2, 3].map((d) => ({ data: `2026-12-0${d}`, meio: 'WhatsApp', resultado: 'Sem resposta' })), baixa = { id: prazoA, motivo: 'Outro', tentativas: tent, termoRisco: true, informacoes: 'Cliente não respondeu a nenhum contato.' };
    assert.equal((await P('/api/prazo/baixa', { ...baixa, tentativas: tent.slice(0, 2) }, A)).status, 400);
    assert.equal((await P('/api/prazo/baixa', { ...baixa, termoRisco: false }, A)).status, 400);
    assert.equal((await P('/api/prazo/baixa', { ...baixa, motivo: 'Inventado' }, A)).status, 400);
    assert.equal((await P('/api/prazo/baixa', { ...baixa, informacoes: 'curto' }, A)).status, 400);
    assert.equal((await P('/api/prazo/mais-prazo', { id: prazoA, texto: 'Preciso de mais cinco dias' }, A)).status, 200);
    for (const n of [1, 2]) assert.equal((await P('/api/prazo/anexar', { id: prazoA, n, nome: 'a.pdf', conteudo: PDF }, A)).status, 200);
    assert.equal((await P('/api/prazo/entregar', { id: prazoA }, A)).status, 200);
    assert.equal((await chamar('/api/prazos', { cookie: A })).corpo[0].coluna, 'validando');
    assert.equal((await P('/api/prazo/baixa', baixa, A)).status, 409, 'já está com o advogado');
    const p2 = f.novo('Diligências da parceira', 'Em andamento', 501, { TITLE: 'Outro', UF_CRM_DX_CASO: idA });
    assert.equal((await P('/api/prazo/baixa', { ...baixa, id: p2 }, A)).status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM aceites WHERE termo = 'termo_risco_baixa'").get().n, 1);
  });
  await t.test('conversa: a parceira só vê o que escreveu e o que a DEXSATA marcou para ela', async () => {
    f.comentarios.push({ ID: f.seq(), ENTITY_ID: idA, ENTITY_TYPE: 'deal', COMMENT: 'Nota interna: cliente inadimplente', AUTHOR_ID: 1, CREATED: new Date().toISOString() });
    f.comentarios.push({ ID: f.seq(), ENTITY_ID: idA, ENTITY_TYPE: 'deal', COMMENT: `${Bitrix.MARCA_DEXSATA} Recebemos, obrigado.`, AUTHOR_ID: 1, CREATED: new Date().toISOString() });
    const r = await P('/api/caso/observacao', { id: idA, texto: 'Segue informação' }, A);
    assert.equal(r.corpo.observacoes.length, 2); assert.ok(!JSON.stringify(r.corpo).includes('inadimplente'));
    assert.equal((await P('/api/chamado/responder', { id: chA, texto: 'Mais um detalhe' }, A)).corpo.mensagens.length, 2);
    assert.equal((await P('/api/chamados', { destino: 'Jurídico', assunto: 'Assunto', mensagem: 'Mensagem longa o bastante' }, A)).status, 400);
  });
  await t.test('monitorados: só o admin inclui; documento inválido e repetido são recusados; B não vê os de A', async () => {
    assert.equal((await P('/api/monitorados', { documento: '111.444.777-35', nome: 'Sócio Um', papel: 'Sócio' }, A)).status, 200);
    assert.equal((await P('/api/monitorados', { documento: '111.444.777-35', nome: 'Sócio Um' }, A)).status, 409);
    assert.equal((await P('/api/monitorados', { documento: '123', nome: 'Sócio Dois' }, A)).status, 400);
    const m = (await chamar('/api/monitorados', { cookie: A })).corpo;
    assert.equal(m.itens.length, 1); assert.equal(m.itens[0].documento, '***.444.777-**');
    assert.equal((await chamar('/api/monitorados', { cookie: B })).corpo.itens.length, 0);
  });
  await t.test('monitorados: B não remove o de A; só o admin remove; a remoção fica na auditoria mascarada', async () => {
    const ref = (await chamar('/api/monitorados', { cookie: A })).corpo.itens[0].ref;
    assert.match(ref, /^[0-9a-f]{16}$/, 'a lista leva uma referência opaca, não o documento');
    assert.equal((await P('/api/monitorados/remover', { documento: ref }, B)).status, 404, 'B não acha o documento de A (nem pela referência)');
    assert.equal((await P('/api/monitorados/remover', { documento: '111.444.777-35' }, B)).status, 404, 'nem pelo número');
    assert.equal((await P('/api/monitorados/remover', { documento: 'abc' }, A)).status, 400);
    assert.equal((await chamar('/api/monitorados', { cookie: A })).corpo.itens.length, 1, 'nada mudou em A');
    assert.equal((await P('/api/monitorados/remover', { documento: ref }, A)).status, 200);
    assert.equal((await chamar('/api/monitorados', { cookie: A })).corpo.itens.length, 0);
    assert.equal((await P('/api/monitorados/remover', { documento: ref }, A)).status, 404, 'remover de novo: já saiu');
    const aud = (await chamar('/interno/auditoria', { corpo: { acoes: ['monitorado.removido'] }, interno: true })).corpo;
    assert.equal(aud.length, 1); assert.equal(aud[0].empresaId, 501);
    assert.deepEqual(JSON.parse(aud[0].detalhe), { documento: '***.444.777-**', tipo: 'CPF', nome: 'Sócio Um' });
    assert.ok(!JSON.stringify(aud).includes('11144477735'), 'o documento inteiro não vai para a auditoria');
    // volta, para os testes de baixo
    assert.equal((await P('/api/monitorados', { documento: '111.444.777-35', nome: 'Sócio Um', papel: 'Sócio' }, A)).status, 200);
  });
  await t.test('comunicados: o de A não aparece para B; B não marca o de A; para todas, cada um marca o seu', async () => {
    const I = (caminho, corpo) => chamar(caminho, { corpo, interno: true });
    const soA = await I('/interno/comunicado', { chave: 'teste-so-a-0001', titulo: 'Só para A', texto: 'Comunicado só para a empresa A.', alvo: 501 });
    const todas = await I('/interno/comunicado', { chave: 'teste-todas-0001', titulo: 'Para todas', texto: '<img src=x onerror=alert(1)> texto puro', alvo: 'todas' });
    assert.equal(soA.status, 200); assert.equal(todas.status, 200);
    assert.deepEqual((await I('/interno/comunicado', { chave: 'teste-so-a-0001', titulo: 'Outro título', texto: 'Outro texto qualquer', alvo: 501 })).corpo, { id: soA.corpo.id, criado: false }, 'a mesma chave não cria outro');
    assert.equal((await I('/interno/comunicado', { chave: 'teste-x-000001', titulo: 'x', texto: 'Texto válido aqui', alvo: 'todas' })).status, 400, 'título curto');
    assert.equal((await I('/interno/comunicado', { chave: 'teste-x-000002', titulo: 'Título', texto: 'Texto válido aqui', alvo: 999 })).status, 404, 'empresa sem Portal');
    const vA = (await chamar('/api/comunicados', { cookie: A })).corpo, vB = (await chamar('/api/comunicados', { cookie: B })).corpo;
    assert.deepEqual(vA.naoLidos.map((c) => c.titulo), ['Para todas', 'Só para A']);
    assert.deepEqual(vB.naoLidos.map((c) => c.titulo), ['Para todas'], 'B não vê o de A');
    assert.equal(vB.naoLidos[0].texto, '<img src=x onerror=alert(1)> texto puro', 'o texto volta como foi escrito: quem desenha é a tela, como texto');
    assert.equal((await P('/api/comunicados/lido', { id: soA.corpo.id }, B)).status, 404, 'B não marca o de A');
    assert.equal((await P('/api/comunicados/lido', { id: todas.corpo.id }, B)).status, 200);
    assert.equal((await P('/api/comunicados/lido', { id: todas.corpo.id }, B)).status, 200, 'marcar de novo não muda nada');
    assert.deepEqual((await chamar('/api/comunicados', { cookie: B })).corpo.naoLidos, []);
    assert.equal((await chamar('/api/comunicados', { cookie: A })).corpo.naoLidos.length, 2, 'a leitura de B não vale para A');
    const lista = (await I('/interno/comunicados', {})).corpo.comunicados, t1 = lista.find((c) => c.id === todas.corpo.id);
    assert.deepEqual(t1.leitores.map((l) => [l.empresaId, l.nome]), [[502, 'Admin 502']]);
    assert.ok(!JSON.stringify(lista).includes('@'), 'sem e-mail na lista de leitura');
    assert.deepEqual((await I('/interno/comunicado/encerrar', { id: soA.corpo.id })).corpo, { ok: true, mudou: true });
    const depois = (await chamar('/api/comunicados', { cookie: A })).corpo;
    assert.deepEqual(depois.naoLidos.map((c) => c.titulo), ['Para todas']);
    assert.ok(depois.anteriores.some((c) => c.titulo === 'Só para A' && !c.ativo), 'encerrado vai para os anteriores');
    assert.equal((await P('/api/comunicados/lido', { id: todas.corpo.id }, A)).status, 200);
  });
  await t.test('avisos são por usuário', async () => {
    assert.equal((await P('/api/avisos', { prazoNovo: false, fatura: true, invasor: true }, A)).corpo.prazoNovo, false);
    assert.equal((await chamar('/api/avisos', { cookie: A })).corpo.prazoNovo, false);
    assert.equal((await chamar('/api/avisos', { cookie: B })).corpo.prazoNovo, true);
    assert.equal((await chamar('/api/avisos', { cookie: A })).corpo.invasor, undefined);
  });
  await t.test('materiais: só arquivos da pasta de materiais', async () => {
    f.arquivos.set(7001, { ID: 7001, NAME: 'Guia.pdf', TYPE: 'file', SIZE: 10, PAI: 41, bytes: Buffer.from('%PDF-guia'), DOWNLOAD_URL: 'https://falso/baixar/7001' });
    f.arquivos.set(7002, { ID: 7002, NAME: 'Segredo.pdf', TYPE: 'file', SIZE: 10, PAI: 39, bytes: Buffer.from('%PDF-x'), DOWNLOAD_URL: 'https://falso/baixar/7002' });
    assert.equal((await chamar('/api/materiais', { cookie: B })).corpo.length, 1);
    assert.equal((await chamar('/api/material?id=7001', { cookie: B, cru: true })).status, 200);
    assert.equal((await chamar('/api/material?id=7002', { cookie: B })).status, 404);
  });
  await t.test('equipe: B não vê, bloqueia nem gera link para usuário de A', async () => {
    const u = await P('/api/equipe', { nome: 'Usuário de A', email: 'u@a.test' }, A);
    assert.equal(u.status, 200);
    assert.ok(!(await chamar('/api/equipe', { cookie: B })).corpo.some((x) => x.email.endsWith('@a.test')));
    for (const acao of ['bloquear', 'reativar', 'novo-link']) assert.equal((await P('/api/equipe/situacao', { id: u.corpo.id, acao }, B)).status, 404, acao);
    // o mesmo e-mail pode ter conta em outra empresa: B cria a conta DELA, e a conta de A não muda nem aparece para B
    const deB = await P('/api/equipe', { nome: 'Outro Nome', email: 'u@a.test' }, B);
    assert.equal(deB.status, 200); assert.notEqual(deB.corpo.id, u.corpo.id);
    assert.equal((await P('/api/equipe', { nome: 'Outro Nome', email: 'U@A.test' }, B)).status, 409, 'na mesma empresa, o e-mail continua único');
    assert.deepEqual((await chamar('/api/equipe', { cookie: B })).corpo.filter((x) => x.email === 'u@a.test').map((x) => x.id), [deB.corpo.id]);
    assert.deepEqual((await chamar('/api/equipe', { cookie: A })).corpo.filter((x) => x.email === 'u@a.test').map((x) => [x.id, x.nome]), [[u.corpo.id, 'Usuário de A']]);
    for (const [rota, corpo] of [['/api/equipe/nome', { id: u.corpo.id, nome: 'Nome Trocado' }], ['/api/equipe/email', { id: u.corpo.id, email: 'z@b.test' }], ['/api/equipe/situacao', { id: u.corpo.id, acao: 'desativar-dois-passos' }]]) assert.equal((await P(rota, corpo, B)).status, 404, rota);
  });
  await t.test('usuário comum não gerencia equipe, não vê atividade e não inclui monitorado', async () => {
    const u = await P('/api/equipe', { nome: 'Comum de B', email: 'c@b.test' }, B);
    await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'SenhaForte123' } });
    const c = (await chamar('/api/entrar', { corpo: { email: 'c@b.test', senha: 'SenhaForte123' } })).cookie;
    assert.equal((await chamar('/api/equipe', { cookie: c })).status, 403);
    assert.equal((await chamar('/api/atividade', { cookie: c })).status, 403);
    assert.equal((await P('/api/monitorados', { documento: '111.444.777-35', nome: 'Sócio' }, c)).status, 403);
    assert.equal((await chamar('/api/casos', { cookie: c })).corpo.length, 2, 'usuário comum vê os casos da própria empresa');
    assert.equal((await P('/api/sair', {}, c)).status, 200);
    assert.equal((await chamar('/api/casos', { cookie: c })).status, 401, 'sessão encerrada não vale mais');
  });
  await t.test('atividade de A não aparece para B', async () => {
    const l = (await chamar('/api/atividade', { cookie: B })).corpo;
    assert.ok(l.length > 0 && !l.some((x) => String(x.alvo || '').includes(`negocio:${idA}`)));
  });
  await t.test('rotas internas exigem o segredo', async () => {
    assert.equal((await chamar('/interno/auditoria', { corpo: {} })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cookie: A })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cabecalhos: { Authorization: 'Bearer outro-segredo-qualquer-com-mais-de-32-letras' } })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cabecalhos: { 'X-DX-Interno': SEGREDO.slice(0, -1) } })).status, 404);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, interno: true })).status, 200);
    // sem o cabeçalho do canal "external API" do Vibe também vale: o segredo é o que decide (Bearer ou X-DX-Interno)
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cabecalhos: { Authorization: `Bearer ${SEGREDO}` } })).status, 200);
    assert.equal((await chamar('/interno/auditoria', { corpo: {}, cabecalhos: { 'X-DX-Interno': SEGREDO } })).status, 200);
  });
  await t.test('convite não vale duas vezes, senha fraca é recusada, troca de senha confere a atual', async () => {
    const u = await P('/api/equipe', { nome: 'Convite Teste', email: 'x@a.test' }, A);
    assert.equal((await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'curta' } })).status, 400);
    assert.equal((await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'SenhaForte123' } })).status, 200);
    assert.equal((await chamar('/api/convite', { corpo: { token: u.corpo.convite, senha: 'SenhaForte456' } })).status, 400);
    assert.equal((await chamar('/api/convite', { corpo: { token: 'inventado' } })).status, 400);
    assert.equal((await P('/api/senha', { atual: 'errada', nova: 'OutraSenha999' }, A)).status, 400);
    assert.equal((await P('/api/senha', { atual: 'SenhaForte123', nova: 'fraca' }, A)).status, 400);
  });
  await t.test('cinco senhas erradas bloqueiam o login', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await chamar('/api/entrar', { corpo: { email: 'x@a.test', senha: 'errada' } })).status, 401);
    assert.equal((await chamar('/api/entrar', { corpo: { email: 'x@a.test', senha: 'SenhaForte123' } })).status, 429);
    assert.equal((await chamar('/api/entrar', { corpo: { email: 'ninguem@x.test', senha: 'qualquer' } })).status, 401);
  });
  await t.test('Bitrix24 fora do ar vira erro limpo, sem vazar detalhe', async () => {
    // O Bitrix24 só responde à conferência do tipo da empresa na liberação; depois, tudo falha.
    let liberando = true;
    const buscarQuebrado = async (url) => (liberando && String(url).endsWith('crm.company.get') ? { ok: true, status: 200, json: async () => ({ result: { ID: 1, TITLE: 'P', COMPANY_TYPE: 'PARTNER' } }) }
      : { ok: false, status: 500, json: async () => ({ error: 'INTERNAL', error_description: 'segredo interno' }) });
    const quebrado = criarApp({ banco: ':memory:', bitrix: Bitrix.criar('https://falso/rest/1/x/', buscarQuebrado), tokenInterno: SEGREDO, cookieSeguro: false });
    quebrado.db.exec("INSERT INTO parceiras (empresa_id, nome, situacao, criada_em) VALUES (1,'P','ativa','x')"); 
    await new Promise((ok) => quebrado.servidor.listen(0, ok));
    const b2 = `http://127.0.0.1:${quebrado.servidor.address().port}`;
    const { senha } = { senha: 'SenhaForte123' };
    const r0 = await fetch(b2 + '/interno/parceira', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX-Interno': SEGREDO }, body: JSON.stringify({ empresaId: 1, nome: 'Admin Um', email: 'q@q.test' }) });
    const conv = (await r0.json()).convite;
    liberando = false;
    await fetch(b2 + '/api/convite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ token: conv, senha }) });
    const e = await fetch(b2 + '/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1' }, body: JSON.stringify({ email: 'q@q.test', senha }) });
    const ck = e.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(b2 + '/api/eu', { headers: { Cookie: ck } })).status, 200, 'o portal abre mesmo sem Bitrix');
    const r = await fetch(b2 + '/api/casos', { headers: { Cookie: ck } }), corpo = await r.text();
    assert.equal(r.status, 502); assert.ok(!corpo.includes('segredo interno') && !corpo.includes('INTERNAL'));
    quebrado.servidor.close(); quebrado.db.close();
  });
  await t.test('publicado, o cookie de sessão leva o prefixo __Host- e um cookie plantado com o nome simples não vale', async () => {
    // O Portal divide o domínio com outros aplicativos: qualquer um deles consegue gravar no navegador um cookie "dx_sessao" para o domínio inteiro.
    const seguro = criarApp({ banco: ':memory:', bitrix: Falso.criar().bx, tokenInterno: SEGREDO, cookieSeguro: true });
    await new Promise((ok) => seguro.servidor.listen(0, ok));
    const b3 = `http://127.0.0.1:${seguro.servidor.address().port}`;
    const post = (c, corpo, h = {}) => fetch(b3 + c, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DX': '1', ...h }, body: JSON.stringify(corpo) });
    const entrar = async (empresaId, email) => {
      const conv = (await (await post('/interno/parceira', { empresaId, nome: `Admin ${empresaId}`, email }, { Authorization: `Bearer ${SEGREDO}` })).json()).convite;
      assert.equal((await post('/api/convite', { token: conv, senha: 'SenhaForte123' })).status, 200);
      return (await post('/api/entrar', { email, senha: 'SenhaForte123' })).headers.get('set-cookie');
    };
    const eu = async (cookie) => { const r = await fetch(b3 + '/api/eu', { headers: { Cookie: cookie } }); return { status: r.status, email: (await r.json()).email }; };
    const bruto = await entrar(501, 's@a.test');
    assert.match(bruto, /^__Host-dx_sessao=[A-Za-z0-9_-]{20,}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/, 'sem Domain, com Secure e Path=/: é o que o prefixo exige');
    const tokA = bruto.split(';')[0].split('=')[1], tokB = (await entrar(502, 's@b.test')).split(';')[0].split('=')[1];
    assert.deepEqual(await eu(`__Host-dx_sessao=${tokA}`), { status: 200, email: 's@a.test' });
    assert.equal((await eu(`dx_sessao=${tokA}`)).status, 401, 'o nome simples não abre sessão nem com um código verdadeiro');
    // sessão da parceira B plantada com o nome simples, junto com a sessão verdadeira da A, nas duas ordens: vale sempre a verdadeira
    for (const c of [`dx_sessao=${tokB}; __Host-dx_sessao=${tokA}`, `__Host-dx_sessao=${tokA}; dx_sessao=${tokB}`]) assert.deepEqual(await eu(c), { status: 200, email: 's@a.test' });
    assert.equal((await eu(`dx_sessao=${tokB}`)).status, 401, 'só o cookie plantado: sem sessão');
    const sair = await post('/api/sair', {}, { Cookie: `__Host-dx_sessao=${tokA}` });
    assert.match(sair.headers.get('set-cookie'), /^__Host-dx_sessao=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0; Secure$/, 'a saída apaga o cookie de mesmo nome');
    assert.equal((await eu(`__Host-dx_sessao=${tokA}`)).status, 401);
    seguro.servidor.close(); seguro.db.close();
  });
  await t.test('mesmo e-mail em A e em B: a empresa da sessão vem só da conta escolhida, nunca do navegador', async () => {
    const naA = await P('/api/equipe', { nome: 'Dupla Pessoa', email: 'dupla@x.test' }, A), naB = await P('/api/equipe', { nome: 'Dupla Pessoa', email: 'dupla@x.test' }, B);
    await chamar('/api/convite', { corpo: { token: naA.corpo.convite, senha: 'SenhaDupla123' } });
    await chamar('/api/convite', { corpo: { token: naB.corpo.convite, senha: 'SenhaDupla123' } });
    const e = await chamar('/api/entrar', { corpo: { email: 'dupla@x.test', senha: 'SenhaDupla123' } });
    assert.equal(e.corpo.etapa, 'empresa'); assert.equal(e.cookie, '', 'nenhuma sessão antes de escolher');
    assert.deepEqual(e.corpo.empresas.map((x) => x.conta).sort(), [naA.corpo.id, naB.corpo.id].sort());
    // a conta de outro e-mail (a admin de A) não pode ser escolhida com esta etapa
    const adminA = (await chamar('/api/equipe', { cookie: A })).corpo.find((x) => x.email === 'admin@a.test').id;
    assert.equal((await chamar('/api/entrar/empresa', { corpo: { entrada: e.corpo.entrada, conta: adminA } })).status, 400);
    const emB = await chamar('/api/entrar/empresa', { corpo: { entrada: e.corpo.entrada, conta: naB.corpo.id } });
    const D = emB.cookie;
    assert.equal((await chamar('/api/eu', { cookie: D })).corpo.empresa, (await chamar('/api/eu', { cookie: B })).corpo.empresa);
    // pedir com empresaId de A no endereço ou no corpo não muda nada: a empresa é a da conta escolhida (B)
    const casosB = (await chamar('/api/casos', { cookie: B })).corpo, casosA = (await chamar('/api/casos', { cookie: A })).corpo;
    assert.deepEqual((await chamar('/api/casos?empresaId=501', { cookie: D })).corpo, casosB);
    assert.ok(!casosB.some((c) => casosA.some((x) => x.id === c.id)));
    assert.deepEqual((await chamar('/api/prazos?empresa=501', { cookie: D })).corpo, (await chamar('/api/prazos', { cookie: B })).corpo);
    assert.equal((await chamar(`/api/caso?id=${idA}&empresaId=501`, { cookie: D })).status, 404);
    assert.equal((await P('/api/caso/observacao', { id: idA, texto: 'Olá', empresaId: 501 }, D)).status, 404);
    assert.equal((await P('/api/chamado/responder', { id: chA, texto: 'Oi', empresaId: 501 }, D)).status, 404);
    // a pessoa não vira administradora em A por ter conta lá, e a lista de outras empresas mostra só o nome
    const eu = (await chamar('/api/eu', { cookie: D })).corpo;
    assert.deepEqual(eu.outrasEmpresas.map((x) => Object.keys(x).sort()), [['conta', 'empresa']]);
    assert.equal((await chamar('/api/equipe', { cookie: D })).status, 403);
    // trocar para uma conta de outro e-mail: não existe para ela; para a conta dela em A: só com a senha daquela conta
    assert.equal((await P('/api/trocar-empresa', { conta: adminA, senha: 'SenhaForte123' }, D)).status, 404);
    assert.equal((await P('/api/trocar-empresa', { conta: naA.corpo.id, senha: 'errada-0000' }, D)).status, 400);
    const paraA = await P('/api/trocar-empresa', { conta: naA.corpo.id, senha: 'SenhaDupla123' }, D);
    assert.equal(paraA.corpo.ok, true);
    assert.equal((await chamar('/api/casos', { cookie: D })).status, 401, 'a sessão de B saiu');
    assert.deepEqual((await chamar('/api/casos', { cookie: paraA.cookie })).corpo, casosA, 'agora vê A, e só A');
    // o pedido de nova senha aparece só na equipe da empresa da conta
    await chamar('/api/senha/esqueci', { corpo: { email: 'dupla@x.test' } });
    const daA = (await chamar('/api/equipe', { cookie: A })).corpo.find((x) => x.id === naA.corpo.id), daB = (await chamar('/api/equipe', { cookie: B })).corpo.find((x) => x.id === naB.corpo.id);
    assert.ok(daA.pedidoSenhaEm && daB.pedidoSenhaEm, 'as duas contas pediram');
    assert.ok(!(await chamar('/api/equipe', { cookie: B })).corpo.some((x) => x.id === naA.corpo.id));
    // a admin de B não gera link nem tira os dois passos da conta de A da mesma pessoa
    for (const acao of ['novo-link', 'desativar-dois-passos', 'bloquear']) assert.equal((await P('/api/equipe/situacao', { id: naA.corpo.id, acao }, B)).status, 404, acao);
    // bloquear a conta de B não mexe na de A
    assert.equal((await P('/api/equipe/situacao', { id: naB.corpo.id, acao: 'bloquear' }, B)).status, 200);
    const so = await chamar('/api/entrar', { corpo: { email: 'dupla@x.test', senha: 'SenhaDupla123' } });
    assert.equal(so.corpo.ok, true, 'sobrou só a conta de A: entra direto');
    assert.deepEqual((await chamar('/api/casos', { cookie: so.cookie })).corpo, casosA);
  });
  await t.test('parceira suspensa perde o acesso na hora', async () => {
    assert.equal((await chamar('/interno/situacao', { corpo: { empresaId: 502, situacao: 'suspensa' }, interno: true })).status, 200);
    assert.equal((await chamar('/api/casos', { cookie: B })).status, 401);
    assert.equal((await chamar('/api/entrar', { corpo: { email: 'admin@b.test', senha: 'SenhaForte123' } })).status, 403);
    assert.equal((await chamar('/api/casos', { cookie: A })).status, 200);
  });
});
