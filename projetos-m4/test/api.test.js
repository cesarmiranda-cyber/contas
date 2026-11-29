'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pm4-')); process.env.INSECURE_COOKIE = '1'; process.env.SEM_LIMITE_IP = '1'; process.env.PUBLIC_URL = 'https://app.example.com';
const { server, store } = require('../server');
let base; test.before(() => new Promise(ok => server.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; ok(); })));
test.after(() => { server.close(); store.flush(); });
const EQ = { 'x-vibe-user-id': '7', 'x-vibe-user-name-encoded': 'Ana%20Souza', 'x-vibe-user-role': 'ADMIN' };
const call = async (m, u, body, headers = {}) => { const r = await fetch(base + u, { method: m, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => ({})), c: r.headers.get('set-cookie') }; };

test('fluxo completo equipe x clientes', async () => {
  const c1 = await call('POST', '/api/auth/cadastro', { nome: 'Cli Um', email: 'um@x.com', senha: 'Senha@1234' }), c2 = await call('POST', '/api/auth/cadastro', { nome: 'Cli Dois', email: 'dois@x.com', senha: 'Senha@1234' });
  assert.strictEqual(c1.s, 201); const k1 = { cookie: c1.c.split(';')[0] }, k2 = { cookie: c2.c.split(';')[0] };
  assert.strictEqual((await call('POST', '/api/auth/cadastro', { nome: 'x', email: 'um@x.com', senha: 'Senha@1234' })).s, 409);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'P' }, k1)).s, 403); // cliente não cria projeto
  const clientes = (await call('GET', '/api/clientes', null, EQ)).j.clientes; const id1 = clientes.find(c => c.email === 'um@x.com').id;
  assert.strictEqual((await call('GET', '/api/painel', null, EQ)).j.aguardando, 2); // ninguém vinculado ainda
  const p = (await call('POST', '/api/projetos', { nome: 'Implantação Bitrix' }, EQ)).j.projeto;
  await call('PATCH', '/api/projetos/' + p.id, { clientes: [id1] }, EQ);
  assert.strictEqual((await call('GET', '/api/painel', null, EQ)).j.aguardando, 1);
  const a = await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Levantamento', inicio: '2026-01-05', fim: '2026-01-09' }, EQ);
  const b = await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Configuração', inicio: '2026-01-06', fim: '2026-01-08', deps: [{ de: a.j.tarefa, tipo: 'FS', lag: 0 }] }, EQ);
  assert.deepStrictEqual(b.j.reagendadas, [b.j.tarefa]);
  await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Reunião interna', inicio: '2026-01-05', fim: '2026-01-05', interna: true }, EQ);
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + a.j.tarefa, { deps: [{ de: b.j.tarefa }] }, EQ)).s, 400); // ciclo
  const v1 = (await call('GET', '/api/projetos/' + p.id, null, k1)).j.projeto; assert.strictEqual(v1.tarefas.length, 2); assert.strictEqual(v1.tarefas.find(t => t.nome === 'Configuração').inicio, '2026-01-10');
  assert.strictEqual((await call('GET', '/api/projetos/' + p.id, null, k2)).s, 404); assert.strictEqual((await call('GET', '/api/projetos', null, k2)).j.projetos.length, 0);
  assert.strictEqual((await call('GET', `/api/tarefas/${a.j.tarefa}/itens`, null, k2)).s, 404);
  const up = await call('POST', `/api/tarefas/${a.j.tarefa}/itens`, { texto: 'Segue contrato', arquivo: { nome: 'c.txt', base64: Buffer.from('oi').toString('base64') } }, k1); assert.strictEqual(up.s, 201);
  const it = (await call('GET', `/api/tarefas/${a.j.tarefa}/itens`, null, EQ)).j.itens[0]; const dl = await fetch(base + '/api/arquivos/' + it.arquivo.id, { headers: k1 }); assert.strictEqual(await dl.text(), 'oi');
  assert.strictEqual((await fetch(base + '/api/arquivos/' + it.arquivo.id, { headers: k2 })).status, 404);
  assert.ok((await call('GET', '/api/logs', null, EQ)).j.logs.some(l => l.acao === 'enviou_arquivo'));
  assert.strictEqual((await call('GET', '/api/logs', null, k1)).s, 403);
  assert.strictEqual((await call('GET', '/api/projetos')).s, 401);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'um@x.com', senha: 'errada' })).s, 401);
  assert.strictEqual((await call('GET', '/api/projetos', null, { 'x-vibe-user-id': 'share:abc' })).s, 401); // id não numérico não é equipe
});

test('campos do projeto: validação, código automático e campos internos ocultos ao cliente', async () => {
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Cli Tres', email: 'tres@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] };
  const id = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'tres@x.com').id;
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', link: 'javascript:alert(1)' }, EQ)).s, 400);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', inicioPrevisto: '2026-05-10', fimPrevisto: '2026-05-01' }, EQ)).s, 400);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', tipo: 'Inexistente' }, EQ)).s, 400);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', negocioBitrix: 'abc' }, EQ)).s, 400);
  const r = await call('POST', '/api/projetos', { nome: 'Projeto Completo', tipo: 'Implantação Bitrix24', prioridade: 'alta', empresa: 'Acme', contatoNome: 'Maria', contatoEmail: 'm@acme.com', inicioPrevisto: '2026-01-05', fimPrevisto: '2026-01-20', valor: '12500.50', negocioBitrix: '321', link: 'https://drive.example.com/p', obsInternas: 'margem apertada', descricao: 'Escopo' }, EQ);
  assert.strictEqual(r.s, 201); const p = r.j.projeto; assert.match(p.codigo, /^PRJ-\d{4}$/); assert.strictEqual(p.valor, 12500.5);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'Dup', codigo: p.codigo }, EQ)).s, 409);
  await call('PATCH', '/api/projetos/' + p.id, { clientes: [id] }, EQ);
  await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'T', inicio: '2026-01-05', fim: '2026-01-25' }, EQ);
  const eq = (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto, cli = (await call('GET', '/api/projetos/' + p.id, null, k)).j.projeto;
  assert.strictEqual(eq.valor, 12500.5); assert.strictEqual(eq.obsInternas, 'margem apertada'); assert.strictEqual(eq.desvioDias, 5); assert.notStrictEqual(eq.resumo.cor, 'verde'); // previsão além do prazo contratado (com datas antigas a atividade também está atrasada)
  for (const campo of ['valor', 'obsInternas', 'negocioBitrix']) assert.ok(!(campo in cli), campo + ' vazou para o cliente');
  assert.strictEqual(cli.empresa, 'Acme'); assert.strictEqual(cli.link, 'https://drive.example.com/p');
  assert.strictEqual((await call('PATCH', '/api/projetos/' + p.id, { fimPrevisto: '2025-01-01' }, EQ)).s, 400); // antes do início
  assert.strictEqual((await call('PATCH', '/api/projetos/' + p.id, { prioridade: 'baixa' }, EQ)).j.projeto.prioridade, 'baixa');
});

// ---------- Bitrix24 simulado ----------
const { suporte, bitrix } = require('../server');
let SEQ = 500; // IDs de card únicos entre testes
function fakeBitrix() {
  const f = { deals: [], contatos: [], comentarios: [], etapaDe: {}, chamadas: [], falhar: null };
  bitrix.call = async (m, p) => {
    f.chamadas.push([m, p]); if (f.falhar) throw Object.assign(new Error(f.falhar), { rede: true });
    if (m === 'crm.category.list') return { result: { categories: [{ id: 5, name: 'Suporte' }] } };
    if (m === 'crm.status.list') return { result: [{ STATUS_ID: 'C5:NEW', NAME: 'Novo chamado' }, { STATUS_ID: 'C5:PROGRESS', NAME: 'Em atendimento', SEMANTICS: 'P' }, { STATUS_ID: 'C5:WON', NAME: 'Resolvido', SEMANTICS: 'S' }, { STATUS_ID: 'C5:LOSE', NAME: 'Cancelado', SEMANTICS: 'F' }] };
    if (m === 'crm.contact.list') return { result: f.contatos.filter(c => c.EMAIL[0].VALUE === p.filter.EMAIL).map(c => ({ ID: c.ID })) };
    if (m === 'crm.contact.add') { const c = { ID: 100 + f.contatos.length, ...p.fields }; f.contatos.push(c); return { result: c.ID }; }
    if (m === 'crm.deal.list' && p.filter.ID) return { result: p.filter.ID.map(id => ({ ID: id, STAGE_ID: f.etapaDe[id] || 'C5:NEW' })) };
    if (m === 'crm.deal.list') { const t = p.filter['%TITLE']; return { result: f.deals.filter(d => d.TITLE.includes(t)).map(d => ({ ID: d.ID })) }; }
    if (m === 'crm.deal.add') { const d = { ID: SEQ++, ...p.fields }; f.deals.push(d); return { result: d.ID }; }
    if (m === 'crm.timeline.comment.add') { f.comentarios.push(p.fields); return { result: 1 }; }
    throw new Error('método inesperado ' + m);
  };
  return f;
}
const MEMBRO = { ...EQ, 'x-vibe-user-role': 'MEMBER' };
const aguarda = async (fn, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } return fn(); };

test('chamado de suporte vira card no funil: configuração, conteúdo, idempotência, erro e reenvio', async () => {
  const f = fakeBitrix();
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Joana Lima', email: 'joana@acme.com', senha: 'Senha@1234', empresa: 'Acme' }); const k = { cookie: c.c.split(';')[0] };
  // permissões da configuração
  assert.strictEqual((await call('GET', '/api/config/suporte', null, k)).s, 403);
  assert.strictEqual((await call('GET', '/api/config/suporte', null, MEMBRO)).s, 403);
  assert.strictEqual((await call('POST', '/api/config/suporte/testar', { webhook: 'https://evil.example.com/rest/1/x/' }, EQ)).s, 400); // só portais Bitrix24
  // 1) chamado antes de configurar: fica na fila
  const r = await call('POST', '/api/solicitacoes', { assunto: 'Erro ao <b>entrar</b>', texto: 'Aparece <script>alert(1)</script>\nlinha 2', categoria: 'problema', prioridade: 'alta', telefone: '(11) 99999-1111' }, k);
  assert.strictEqual(r.s, 201); assert.match(r.j.protocolo, /^SUP-\d{4}$/);
  const lista = () => db().solicitacoes.find(s => s.protocolo === r.j.protocolo); const db = () => require('../server').store.db;
  await aguarda(() => lista().bitrix.status === 'nao_configurado'); assert.strictEqual(lista().bitrix.status, 'nao_configurado'); assert.strictEqual(f.deals.length, 0);
  // 2) admin escolhe webhook, funil e etapa
  const t = await call('POST', '/api/config/suporte/testar', { webhook: 'https://portal.bitrix24.com.br/rest/1/abc123/' }, EQ);
  assert.strictEqual(t.s, 200); assert.strictEqual(t.j.funis.find(x => x.id === 5).etapas[0].id, 'C5:NEW');
  const salvo = await call('POST', '/api/config/suporte', { webhook: 'https://portal.bitrix24.com.br/rest/1/abc123/', categoriaId: 5, estagioId: 'C5:NEW', funilNome: 'Suporte', etapaNome: 'Novo chamado' }, EQ);
  assert.strictEqual(salvo.s, 200); assert.strictEqual(salvo.j.reenviados, 1); assert.strictEqual(salvo.j.dica, '••••c123'); // só o final do código
  assert.ok(!JSON.stringify(salvo.j).includes('abc123/rest')); assert.ok(!JSON.stringify((await call('GET', '/api/config/suporte', null, EQ)).j).includes('https://portal'));
  // 3) conteúdo do card
  assert.strictEqual(f.deals.length, 1); const d = f.deals[0];
  assert.strictEqual(d.CATEGORY_ID, 5); assert.strictEqual(d.STAGE_ID, 'C5:NEW'); assert.match(d.TITLE, new RegExp(`^\\[${r.j.protocolo}\\]\\[Alta\\] Erro ao`)); assert.match(d.TITLE, /Joana Lima \(Acme\)/);
  for (const trecho of ['Joana Lima', 'joana@acme.com', '(11) 99999-1111', 'Acme', 'Problema / erro', 'Alta', 'Geral (sem projeto)', 'linha 2']) assert.ok(d.COMMENTS.includes(trecho), trecho + ' faltando no card');
  assert.ok(!d.COMMENTS.includes('<script>') && d.COMMENTS.includes('&lt;script&gt;')); assert.ok(d.COMMENTS.includes('<br>')); // escapado, com quebra de linha
  assert.strictEqual(f.contatos.length, 1); assert.strictEqual(d.CONTACT_ID, f.contatos[0].ID); assert.strictEqual(f.contatos[0].PHONE[0].VALUE, '(11) 99999-1111');
  assert.strictEqual(lista().bitrix.status, 'enviado'); assert.strictEqual(lista().bitrix.dealId, d.ID);
  // 4) idempotente: reenviar não duplica o card
  await suporte.enviar(lista()); assert.strictEqual(f.deals.length, 1);
  // 5) o cliente não vê detalhes do Bitrix24; a equipe vê o link do card
  const vc = (await call('GET', '/api/solicitacoes', null, k)).j.solicitacoes[0]; assert.ok(!('bitrix' in vc)); assert.strictEqual(vc.protocolo, r.j.protocolo);
  const ve = (await call('GET', '/api/solicitacoes', null, EQ)).j.solicitacoes.find(x => x.protocolo === r.j.protocolo); assert.strictEqual(ve.bitrix.url, `https://portal.bitrix24.com.br/crm/deal/details/${d.ID}/`);
  // 6) Bitrix24 fora do ar: o chamado não se perde e é reenviado depois
  f.falhar = 'Bitrix24 indisponível (ECONNRESET).';
  const r2 = await call('POST', '/api/solicitacoes', { assunto: 'Segundo', texto: 'texto', categoria: 'duvida' }, k);
  const s2 = () => db().solicitacoes.find(s => s.protocolo === r2.j.protocolo); await aguarda(() => s2().bitrix.status === 'erro');
  assert.strictEqual(s2().bitrix.status, 'erro'); assert.strictEqual(s2().bitrix.tentativas, 1); assert.strictEqual(f.deals.length, 1);
  f.falhar = null; assert.strictEqual(await suporte.processarPendentes(), 1); assert.strictEqual(s2().bitrix.status, 'enviado'); assert.strictEqual(f.deals.length, 2);
  // validações do formulário
  assert.strictEqual((await call('POST', '/api/solicitacoes', { assunto: 'x', texto: 'y', categoria: 'inexistente' }, k)).s, 400);
  assert.strictEqual((await call('POST', '/api/solicitacoes', { assunto: '', texto: 'y' }, k)).s, 400);
});

test('ativação do cliente: aguardando → vinculado → removido → bloqueado', async () => {
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Pedro Alves', email: 'pedro@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] };
  const lista = async () => (await call('GET', '/api/clientes', null, EQ)).j.clientes; const cli = (await lista()).find(x => x.email === 'pedro@x.com');
  assert.strictEqual(cli.projetoIds.length, 0); assert.strictEqual((await call('GET', '/api/projetos', null, k)).j.projetos.length, 0); // aguardando ativação
  const p1 = (await call('POST', '/api/projetos', { nome: 'Projeto A' }, EQ)).j.projeto, p2 = (await call('POST', '/api/projetos', { nome: 'Projeto B' }, EQ)).j.projeto;
  assert.strictEqual((await call('POST', `/api/clientes/${cli.id}/projetos`, { projetos: [p1.id] }, k)).s, 403); // cliente não se ativa
  assert.strictEqual((await call('POST', `/api/clientes/${cli.id}/projetos`, { projetos: ['ffffffffffffffff'] }, EQ)).s, 400);
  assert.strictEqual((await call('POST', `/api/clientes/${cli.id}/projetos`, { projetos: [p1.id, p2.id] }, EQ)).s, 200);
  assert.deepStrictEqual((await call('GET', '/api/projetos', null, k)).j.projetos.map(p => p.nome).sort(), ['Projeto A', 'Projeto B']);
  await call('POST', `/api/clientes/${cli.id}/projetos`, { projetos: [p2.id] }, EQ); // tira o A
  assert.deepStrictEqual((await call('GET', '/api/projetos', null, k)).j.projetos.map(p => p.nome), ['Projeto B']); assert.strictEqual((await call('GET', '/api/projetos/' + p1.id, null, k)).s, 404);
  const novo = (await call('POST', '/api/projetos', { nome: 'Já com cliente', clientes: [cli.id] }, EQ)).j.projeto; assert.strictEqual(novo.clientes.length, 1); // criar projeto já vinculado
  assert.ok((await call('GET', '/api/logs', null, EQ)).j.logs.some(l => l.acao === 'alterou_acesso_cliente'));
  await call('PATCH', '/api/clientes/' + cli.id, { ativo: false }, EQ); assert.strictEqual((await call('GET', '/api/projetos', null, k)).s, 401); // bloqueado perde o acesso
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'pedro@x.com', senha: 'Senha@1234' })).s, 401);
});

test('chamado: conversa, anexo com link assinado, etapa do card e avaliação', async () => {
  const f = fakeBitrix(); const Sch = require('../lib/schedule');
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Rita Gomes', email: 'rita@x.com', senha: 'Senha@1234' }), o = await call('POST', '/api/auth/cadastro', { nome: 'Outro Cliente', email: 'outro@x.com', senha: 'Senha@1234' });
  const k = { cookie: c.c.split(';')[0] }, ko = { cookie: o.c.split(';')[0] };
  const r = await call('POST', '/api/solicitacoes', { assunto: 'Preciso de ajuda', texto: 'Detalhes', categoria: 'duvida' }, k); const db = () => require('../server').store.db; const sol = () => db().solicitacoes.find(s => s.protocolo === r.j.protocolo);
  await aguarda(() => sol().bitrix.status === 'enviado'); assert.strictEqual(sol().etapa.nome, 'Novo chamado'); const deal = sol().bitrix.dealId;
  // cliente complementa com anexo
  const m1 = await call('POST', `/api/solicitacoes/${sol().id}/mensagens`, { texto: 'Segue o contrato', arquivo: { nome: 'contrato.pdf', base64: Buffer.from('conteudo').toString('base64') } }, k); assert.strictEqual(m1.s, 201);
  await aguarda(() => f.comentarios.length === 1); const cm = f.comentarios[0]; assert.strictEqual(cm.ENTITY_ID, deal); assert.strictEqual(cm.ENTITY_TYPE, 'deal');
  assert.ok(cm.COMMENT.includes('Segue o contrato') && cm.COMMENT.includes('Anexo: contrato.pdf') && cm.COMMENT.includes(r.j.protocolo));
  const link = /https:\/\/app\.example\.com(\/api\/baixar\/[0-9a-f]+\?e=\d+&t=[0-9a-f]{64})/.exec(cm.COMMENT); assert.ok(link, 'link assinado no card');
  assert.strictEqual(await (await fetch(base + link[1])).text(), 'conteudo'); // equipe baixa pelo card, sem login
  assert.strictEqual((await fetch(base + link[1].replace(/t=([0-9a-f])/, (m, c) => 't=' + (c === '0' ? '1' : '0')))).status, 403); // assinatura adulterada
  assert.strictEqual((await fetch(base + link[1].replace(/e=\d+/, 'e=1'))).status, 403); // validade alterada
  const arqId = /baixar\/([0-9a-f]+)/.exec(link[1])[1]; assert.strictEqual((await fetch(base + '/api/arquivos/' + arqId, { headers: ko })).status, 404); assert.strictEqual((await fetch(base + '/api/arquivos/' + arqId, { headers: k })).status, 200);
  assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/mensagens`, { texto: 'invasor' }, ko)).s, 404); assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/mensagens`, { texto: '' }, k)).s, 400);
  // equipe responde: cliente vê, status sai de "nova"
  assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/mensagens`, { texto: 'Já estamos vendo' }, EQ)).s, 201);
  const v = (await call('GET', '/api/solicitacoes', null, k)).j.solicitacoes.find(x => x.protocolo === r.j.protocolo); assert.deepStrictEqual(v.mensagens.map(x => x.tipoAutor), ['cliente', 'equipe']); assert.strictEqual(v.mensagens[0].arquivo.nome, 'contrato.pdf'); assert.strictEqual(v.status, 'em_analise');
  // etapa do card no Bitrix24 chega ao cliente
  f.etapaDe[deal] = 'C5:PROGRESS'; assert.strictEqual(await suporte.sincronizar(), 1); assert.strictEqual(sol().etapa.nome, 'Em atendimento'); assert.strictEqual(await suporte.sincronizar(), 0);
  assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/avaliar`, { nota: 5 }, k)).s, 400); // ainda não concluído
  f.etapaDe[deal] = 'C5:WON'; assert.strictEqual(await suporte.sincronizar(), 1);
  const v2 = (await call('GET', '/api/solicitacoes', null, k)).j.solicitacoes.find(x => x.protocolo === r.j.protocolo); assert.strictEqual(v2.status, 'concluida'); assert.strictEqual(v2.etapa, 'Resolvido'); assert.strictEqual(v2.historico.length, 3); assert.ok(v2.podeAvaliar);
  assert.strictEqual(await suporte.sincronizar(), 0); const consultas = f.chamadas.filter(x => x[0] === 'crm.deal.list' && x[1].filter.ID); assert.ok(!consultas[consultas.length - 1][1].filter.ID.includes(deal)); // chamado encerrado não é mais consultado
  // avaliação
  assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/avaliar`, { nota: 9 }, k)).s, 400); assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/avaliar`, { nota: 5 }, ko)).s, 404); assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/avaliar`, { nota: 5 }, EQ)).s, 403);
  assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/avaliar`, { nota: 5, comentario: 'Excelente' }, k)).s, 201); assert.strictEqual((await call('POST', `/api/solicitacoes/${sol().id}/avaliar`, { nota: 4 }, k)).s, 409);
  await aguarda(() => f.comentarios.some(x => x.COMMENT.includes('Avaliação do cliente'))); assert.ok(f.comentarios.some(x => x.COMMENT.includes('5/5') && x.COMMENT.includes('Excelente')));
  assert.strictEqual((await call('GET', '/api/painel', null, EQ)).j.avaliacaoMedia, 5);
  assert.ok(Sch); });

test('início do cliente: pendências, o que está acontecendo e novidades', async () => {
  const Sch = require('../lib/schedule'); const h = Sch.hojeSP(); const d = n => Sch.addDays(h, n);
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Lia Prado', email: 'lia@x.com', senha: 'Senha@1234' }), o = await call('POST', '/api/auth/cadastro', { nome: 'Sem Projeto', email: 'sem@x.com', senha: 'Senha@1234' });
  const k = { cookie: c.c.split(';')[0] }, ko = { cookie: o.c.split(';')[0] }; const id = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'lia@x.com').id;
  const p = (await call('POST', '/api/projetos', { nome: 'Projeto Lia', clientes: [id] }, EQ)).j.projeto;
  const t1 = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Enviar acessos', inicio: d(-2), fim: d(5), aguardaCliente: true, pedido: 'Envie a lista de usuários' }, EQ)).j.tarefa;
  await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Configurar CRM', inicio: d(-1), fim: d(8) }, EQ); await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Treinamento', inicio: d(6), fim: d(9) }, EQ);
  await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Reunião interna secreta', inicio: d(0), fim: d(0), interna: true, aguardaCliente: true, pedido: 'não deveria aparecer' }, EQ);
  const ini = (await call('GET', '/api/inicio', null, k)).j;
  assert.deepStrictEqual(ini.pendencias.map(x => x.tarefa), ['Enviar acessos']); assert.strictEqual(ini.pendencias[0].pedido, 'Envie a lista de usuários'); assert.strictEqual(ini.pendencias[0].respondidoEm, null);
  assert.deepStrictEqual(ini.agora.map(x => x.tarefa).sort(), ['Configurar CRM', 'Enviar acessos']); assert.deepStrictEqual(ini.proximas.map(x => x.tarefa), ['Treinamento']); assert.ok(!JSON.stringify(ini).includes('secreta'));
  assert.strictEqual((await call('GET', '/api/inicio', null, EQ)).s, 403);
  // cliente responde na atividade → equipe vê que foi respondido
  await call('POST', `/api/tarefas/${t1}/itens`, { texto: 'Lista enviada' }, k); assert.ok((await call('GET', '/api/inicio', null, k)).j.pendencias[0].respondidoEm);
  const tv = (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.find(x => x.id === t1); assert.ok(tv.respondidoEm && tv.aguardaCliente);
  await call('PATCH', '/api/tarefas/' + t1, { aguardaCliente: false }, EQ); assert.strictEqual((await call('GET', '/api/inicio', null, k)).j.pendencias.length, 0);
  // novidades: só do próprio projeto, sem atividade interna, com contador de não lidas
  const nv = (await call('GET', '/api/novidades', null, k)).j; assert.ok(nv.novas > 0); const txt = nv.itens.map(x => x.texto).join('|');
  assert.ok(txt.includes('Nova atividade: Configurar CRM') && txt.includes('A equipe precisa de você em Enviar acessos')); assert.ok(!txt.includes('secreta'));
  assert.strictEqual((await call('GET', '/api/novidades', null, ko)).j.itens.length, 0); assert.strictEqual((await call('GET', '/api/novidades', null, EQ)).s, 403);
  await call('POST', '/api/novidades/lido', {}, k); assert.strictEqual((await call('GET', '/api/novidades', null, k)).j.novas, 0);
});

test('datas: a API informa quais atividades foram reagendadas pelas dependências', async () => {
  const p = (await call('POST', '/api/projetos', { nome: 'Datas' }, EQ)).j.projeto;
  const a = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Primeira', inicio: '2030-01-07', fim: '2030-01-09' }, EQ)).j.tarefa;
  const r = await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Segunda', inicio: '2030-01-07', fim: '2030-01-08', deps: [{ de: a, tipo: 'FS' }] }, EQ);
  assert.deepStrictEqual(r.j.ajustes.map(x => [x.nome, x.inicio, x.fim]), [['Segunda', '2030-01-10', '2030-01-11']]); // a própria atividade foi empurrada: o usuário é avisado
  const m = await call('PATCH', '/api/tarefas/' + a, { inicio: '2030-01-14', fim: '2030-01-16' }, EQ); // mover a primeira empurra a segunda
  assert.deepStrictEqual(m.j.ajustes.map(x => [x.nome, x.inicio]), [['Segunda', '2030-01-17']]);
  const m2 = await call('PATCH', '/api/tarefas/' + r.j.tarefa, { inicio: '2030-01-18', fim: '2030-01-18' }, EQ); assert.deepStrictEqual(m2.j.ajustes, []); // datas válidas: nada a avisar
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + a, { inicio: '2030-01-20', fim: '2030-01-19' }, EQ)).s, 400); // término antes do início
  const t = (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas; assert.strictEqual(t.find(x => x.id === a).inicio, '2030-01-14'); // erro não altera nada
});

test('registro de alterações: quem mudou o quê (de → para), visão do cliente e acessos', async () => {
  const fs2 = require('fs'); const Sch = require('../lib/schedule'); const d = n => Sch.addDays('2030-03-04', n);
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Vera Lopes', email: 'vera@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] };
  const cid = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'vera@x.com').id;
  const p = (await call('POST', '/api/projetos', { nome: 'Projeto Log', valor: 1000, clientes: [cid] }, EQ)).j.projeto;
  const A_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Levantar', inicio: d(0), fim: d(2) }, EQ)).j.tarefa;
  const B_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Configurar', inicio: d(3), fim: d(4), deps: [{ de: A_, tipo: 'FS' }] }, EQ)).j.tarefa;
  const I_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Reunião interna', inicio: d(0), fim: d(0), interna: true }, EQ)).j.tarefa;
  const hist = async (h) => (await call('GET', `/api/projetos/${p.id}/historico`, null, h)).j.itens;
  // editar datas e andamento → de → para; sucessora reagendada com motivo
  await call('PATCH', '/api/tarefas/' + A_, { inicio: d(5), fim: d(7), progresso: 30 }, EQ);
  let eq = await hist(EQ); const ed = eq.find(x => x.acao === 'editou_tarefa' && x.detalhe === 'Levantar');
  assert.deepStrictEqual(ed.diff.map(x => [x.campo, x.de, x.para]), [['Início', d(0), d(5)], ['Término', d(2), d(7)], ['Andamento', '0%', '30%']]); assert.strictEqual(ed.quem, 'Ana Souza'); assert.strictEqual(ed.uid, '7');
  const rg = eq.find(x => x.acao === 'reagendada_dependencia'); assert.strictEqual(rg.detalhe, 'Configurar'); assert.match(rg.motivo, /Levantar/); assert.deepStrictEqual(rg.diff.map(x => x.para), [d(8), d(9)]);
  // dependência criada/removida aparece com nomes
  await call('PATCH', '/api/tarefas/' + B_, { deps: [] }, EQ); eq = await hist(EQ); assert.ok(eq.some(x => x.detalhe === 'Configurar' && x.diff.some(y => y.campo === 'Dependências' && y.de.includes('Levantar') && y.para === '—')));
  await call('PATCH', '/api/tarefas/' + B_, { deps: [{ de: A_, tipo: 'SS', lag: 1 }] }, EQ); eq = await hist(EQ); assert.ok(eq.some(x => x.diff.some(y => y.campo === 'Dependências' && y.para.includes('começam juntas, +1d'))));
  // campos internos do projeto: a equipe vê, o cliente não
  await call('PATCH', '/api/projetos/' + p.id, { valor: 2500, obsInternas: 'margem baixa' }, EQ); await call('PATCH', '/api/projetos/' + p.id, { nome: 'Projeto Log 2', valor: 3000 }, EQ);
  eq = await hist(EQ); assert.ok(eq.some(x => x.acao === 'editou_projeto' && x.diff.some(y => y.campo === 'Valor do projeto' && y.para === 'R$ 2.500,00'.replace(/ /g, ' ')) || x.diff.some(y => y.campo === 'Observações internas')));
  // atividade interna: nada aparece para o cliente
  await call('PATCH', '/api/tarefas/' + I_, { fim: d(1), responsavel: 'Segredo' }, EQ);
  let cl = await hist(k); const txt = JSON.stringify(cl); for (const proibido of ['Reunião interna', 'Valor do projeto', 'margem', 'Segredo', 'uid', 'R$']) assert.ok(!txt.includes(proibido), `vazou para o cliente: ${proibido}`);
  assert.ok(cl.some(x => x.acao === 'editou_tarefa' && x.detalhe === 'Levantar')); assert.ok(cl.some(x => x.acao === 'editou_projeto' && x.diff.some(y => y.campo === 'Nome' && y.para === 'Projeto Log 2')));
  assert.ok(!cl.some(x => ['abriu_projeto', 'login', 'ativou_cliente', 'alterou_acesso_cliente'].includes(x.acao)));
  // atividade interna que passa a ser visível: o cliente vê como nova atividade
  await call('PATCH', '/api/tarefas/' + I_, { interna: false }, EQ); cl = await hist(k); assert.ok(cl.some(x => x.acao === 'criou_tarefa' && x.detalhe === 'Reunião interna'));
  // pedido ao cliente: registro, "respondeu" limpo ao pedir de novo (regressão)
  await call('PATCH', '/api/tarefas/' + A_, { aguardaCliente: true, pedido: 'Envie o contrato' }, EQ); assert.ok((await hist(k)).some(x => x.acao === 'pediu_cliente' && x.diff[0].para === 'Envie o contrato'));
  await call('POST', `/api/tarefas/${A_}/itens`, { texto: 'Segue' }, k); const tv = async () => (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.find(x => x.id === A_);
  assert.ok((await tv()).respondidoEm); await call('PATCH', '/api/tarefas/' + A_, { aguardaCliente: false }, EQ); assert.strictEqual((await tv()).respondidoEm, null);
  await call('PATCH', '/api/tarefas/' + A_, { aguardaCliente: true, pedido: 'Agora o anexo' }, EQ); assert.strictEqual((await tv()).respondidoEm, null); // novo pedido começa sem "respondeu"
  // o que o cliente faz fica registrado para a equipe (sem repetir a cada recarga)
  await call('GET', '/api/projetos/' + p.id, null, k); await call('GET', '/api/projetos/' + p.id, null, k); await call('GET', `/api/tarefas/${A_}/itens`, null, k); await call('GET', `/api/tarefas/${A_}/itens`, null, k);
  const ac = (await call('GET', `/api/projetos/${p.id}/historico?cat=acessos`, null, EQ)).j.itens; assert.strictEqual(ac.filter(x => x.acao === 'abriu_projeto' && x.quem === 'Vera Lopes').length, 1); assert.strictEqual(ac.filter(x => x.acao === 'abriu_atividade' && x.detalhe === 'Levantar').length, 1);
  assert.ok((await hist(k)).some(x => x.acao === 'comentou' && x.quem === 'Vera Lopes')); // o que o cliente enviou ele mesmo vê
  // excluir atividade registra dependências afetadas
  await call('DELETE', '/api/tarefas/' + A_, null, EQ); eq = await hist(EQ); assert.ok(eq.some(x => x.acao === 'excluiu_tarefa' && x.detalhe === 'Levantar')); assert.ok(eq.some(x => x.acao === 'editou_tarefa' && x.detalhe === 'Configurar' && x.diff.some(y => y.campo === 'Dependências' && y.para === '—')));
  // tela de log da equipe: filtros, CSV, permissões e arquivo permanente
  const f = (qs) => call('GET', '/api/logs?' + qs, null, EQ);
  assert.ok((await f(`projeto=${p.id}&tipo=cliente&cat=acessos`)).j.logs.every(x => x.tipo === 'cliente' && x.categoria === 'acessos'));
  assert.ok((await f('q=Vera+Lopes')).j.logs.length > 0); assert.strictEqual((await f('q=naoexisteesseTermo')).j.logs.length, 0); assert.strictEqual((await call('GET', '/api/logs', null, k)).s, 403);
  await call('PATCH', '/api/projetos/' + p.id, { nome: '=HYPERLINK("x")' }, EQ);
  const csv = await fetch(base + `/api/logs.csv?projeto=${p.id}`, { headers: EQ }); assert.strictEqual(csv.status, 200); assert.match(csv.headers.get('content-type'), /text\/csv/); const bytes = Buffer.from(await csv.arrayBuffer()); assert.deepStrictEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]); /* BOM p/ o Excel */ const ct = bytes.toString('utf8'); assert.ok(ct.includes('Data/hora;Quem')); assert.ok(ct.includes("'=HYPERLINK")); assert.ok(!/;=HYPERLINK/.test(ct));
  assert.strictEqual((await fetch(base + '/api/logs.csv', { headers: k })).status, 403);
  await new Promise(r => setTimeout(r, 150)); const arq = fs2.readFileSync(require('path').join(process.env.DATA_DIR, 'auditoria.jsonl'), 'utf8'); assert.ok(arq.includes('"acao":"editou_tarefa"') && arq.includes('"Início"'));
  assert.strictEqual((await call('GET', `/api/projetos/${p.id}/historico`)).s, 401);
});

test('excluir atividade e projeto funciona (DELETE sem corpo) e respeita permissões', async () => {
  const p = (await call('POST', '/api/projetos', { nome: 'Para excluir' }, EQ)).j.projeto;
  const t = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Tarefa', inicio: '2030-01-01', fim: '2030-01-02' }, EQ)).j.tarefa;
  assert.strictEqual((await fetch(base + '/api/tarefas/' + t, { method: 'DELETE', headers: EQ })).status, 200);
  assert.strictEqual((await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.length, 0);
  assert.strictEqual((await fetch(base + '/api/projetos/' + p.id, { method: 'DELETE', headers: MEMBRO })).status, 403); // só administrador
  assert.strictEqual((await fetch(base + '/api/projetos/' + p.id, { method: 'DELETE', headers: EQ })).status, 200);
  assert.strictEqual((await call('GET', '/api/projetos/' + p.id, null, EQ)).s, 404);
  assert.strictEqual((await fetch(base + '/api/projetos/' + p.id, { method: 'DELETE' })).status, 401); // anônimo
  assert.strictEqual((await fetch(base + '/api/tarefas/' + t, { method: 'DELETE', headers: { ...EQ, 'sec-fetch-site': 'cross-site' } })).status, 403); // outro site
});

test('cache: a página aponta para a versão atual dos arquivos e nunca é guardada', async () => {
  const idx = await fetch(base + '/'); const html = await idx.text(); assert.strictEqual(idx.headers.get('cache-control'), 'no-store');
  const v = (await (await fetch(base + '/api/versao')).json()).versao; assert.match(v, /^[0-9a-f]{8}$/); assert.ok(html.includes(`/app.js?v=${v}`) && html.includes(`/style.css?v=${v}`) && html.includes(`<meta name="versao" content="${v}">`)); assert.ok(!html.includes('__VERSAO__'));
  const js = await fetch(base + `/app.js?v=${v}`); assert.match(js.headers.get('cache-control'), /immutable/); // versão atual: pode guardar
  assert.match((await fetch(base + '/app.js?v=antiga')).headers.get('cache-control'), /no-cache/); assert.match((await fetch(base + '/style.css')).headers.get('cache-control'), /no-cache/); // versão desconhecida: sempre revalida
  assert.strictEqual((await fetch(base + '/../server.js')).status, 404);
});

test('início do cliente (resumo de projetos e suporte), documentos do projeto e vez do chamado', async () => {
  const Sch = require('../lib/schedule'); const h = Sch.hojeSP(); const d = n => Sch.addDays(h, n);
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Nina Reis', email: 'nina@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] };
  const vazio = (await call('GET', '/api/inicio', null, k)).j; assert.strictEqual(vazio.projetos.total, 0); assert.strictEqual(vazio.suporte.total, 0); assert.strictEqual(vazio.projetos.proxima, null); // aguardando ativação
  const id = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'nina@x.com').id;
  const p1 = (await call('POST', '/api/projetos', { nome: 'Projeto N1', clientes: [id] }, EQ)).j.projeto; const p2 = (await call('POST', '/api/projetos', { nome: 'Projeto N2', clientes: [id] }, EQ)).j.projeto;
  const t1 = (await call('POST', `/api/projetos/${p1.id}/tarefas`, { interna: false, nome: 'Entrega 1', inicio: d(-3), fim: d(4), progresso: 100 }, EQ)).j.tarefa; await call('POST', `/api/projetos/${p1.id}/tarefas`, { interna: false, nome: 'Entrega 2', inicio: d(-2), fim: d(6), progresso: 20 }, EQ);
  const ti = (await call('POST', `/api/projetos/${p1.id}/tarefas`, { interna: false, nome: 'Interna', inicio: d(-1), fim: d(1), interna: true }, EQ)).j.tarefa;
  const ini = (await call('GET', '/api/inicio', null, k)).j; assert.strictEqual(ini.projetos.total, 2); assert.strictEqual(ini.projetos.unicoId, null); assert.strictEqual(ini.projetos.proxima.tarefa, 'Entrega 2'); assert.ok(ini.projetos.proxima.fim === d(6) && !ini.projetos.proxima.atrasada);
  assert.strictEqual(ini.projetos.verde + ini.projetos.amarelo + ini.projetos.vermelho, 2); assert.ok(!JSON.stringify(ini).includes('Interna'));
  // documentos: do projeto, sem os de atividade interna para o cliente
  await call('POST', `/api/tarefas/${t1}/itens`, { texto: 'contrato', arquivo: { nome: 'contrato.pdf', base64: Buffer.from('x').toString('base64') } }, k); await call('POST', `/api/tarefas/${ti}/itens`, { texto: 'segredo', arquivo: { nome: 'interno.xlsx', base64: Buffer.from('y').toString('base64') } }, EQ);
  const dc = (await call('GET', `/api/projetos/${p1.id}/documentos`, null, k)).j.documentos; assert.deepStrictEqual(dc.map(x => [x.nome, x.tarefa, x.tipoAutor]), [['contrato.pdf', 'Entrega 1', 'cliente']]); assert.strictEqual((await call('GET', `/api/projetos/${p1.id}/documentos`, null, EQ)).j.documentos.length, 2);
  assert.strictEqual((await call('GET', `/api/projetos/${p2.id}/documentos`, null, k)).j.documentos.length, 0); assert.strictEqual((await call('GET', `/api/projetos/${p1.id}/documentos`)).s, 401);
  // chamado: de quem é a vez
  const r = await call('POST', '/api/solicitacoes', { assunto: 'Dúvida X', texto: 'texto', categoria: 'duvida' }, k); const lista = async (h) => (await call('GET', '/api/solicitacoes', null, h)).j.solicitacoes.find(x => x.protocolo === r.j.protocolo);
  let s = await lista(k); assert.ok(s.aberto); assert.strictEqual(s.vezDe, 'equipe'); assert.ok(s.atualizadoEm);
  await call('POST', `/api/solicitacoes/${s.id}/mensagens`, { texto: 'Pode enviar o print?' }, EQ); s = await lista(k); assert.strictEqual(s.vezDe, 'cliente'); assert.strictEqual((await call('GET', '/api/inicio', null, k)).j.suporte.aguardandoVoce, 1);
  await call('POST', `/api/solicitacoes/${s.id}/mensagens`, { texto: 'Segue' }, k); assert.strictEqual((await lista(k)).vezDe, 'equipe');
  await call('PATCH', '/api/solicitacoes/' + s.id, { status: 'concluida' }, EQ); s = await lista(k); assert.strictEqual(s.aberto, false); assert.strictEqual(s.vezDe, null); const sup = (await call('GET', '/api/inicio', null, k)).j.suporte; assert.strictEqual(sup.abertos, 0); assert.strictEqual(sup.total, 1); assert.strictEqual(sup.ultimo.protocolo, r.j.protocolo);
  assert.strictEqual((await call('GET', '/api/inicio', null, EQ)).s, 403);
});

test('permissões: o cliente não altera prazos, atividades nem projetos; só a equipe', async () => {
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Cliente Curioso', email: 'curioso@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] };
  const cid = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'curioso@x.com').id;
  const p = (await call('POST', '/api/projetos', { nome: 'Prazo protegido', clientes: [cid] }, EQ)).j.projeto;
  const t = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Entrega', inicio: '2031-01-05', fim: '2031-01-09' }, EQ)).j.tarefa;
  const antes = JSON.stringify((await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas);
  const tentativas = [['PATCH', '/api/tarefas/' + t, { inicio: '2031-02-01', fim: '2031-02-05' }], ['PATCH', '/api/tarefas/' + t, { progresso: 100 }], ['PATCH', '/api/tarefas/' + t, { deps: [] }], ['POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'X', inicio: '2031-01-01', fim: '2031-01-02' }],
    ['DELETE', '/api/tarefas/' + t], ['PATCH', '/api/projetos/' + p.id, { fimPrevisto: '2031-12-01' }], ['PATCH', '/api/projetos/' + p.id, { clientes: [] }], ['DELETE', '/api/projetos/' + p.id], ['POST', `/api/clientes/${cid}/projetos`, { projetos: [] }]];
  for (const [m, u, b] of tentativas) { const r = m === 'DELETE' ? await fetch(base + u, { method: m, headers: k }) : await call(m, u, b, k); assert.strictEqual(r.status ?? r.s, 403, `${m} ${u} deveria ser 403 para o cliente`); }
  assert.strictEqual(JSON.stringify((await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas), antes, 'nada mudou'); // prazos e atividades intactos
  for (const [m, u, b] of tentativas) { const r = m === 'DELETE' ? await fetch(base + u, { method: m }) : await call(m, u, b); assert.strictEqual(r.status ?? r.s, 401, `${m} ${u} deveria ser 401 sem login`); } // anônimo
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + t, { inicio: '2031-01-12', fim: '2031-01-16' }, EQ)).s, 200); // a equipe pode
  assert.strictEqual((await call('GET', '/api/me', null, { 'x-vibe-user-id': 'net_123', 'x-vibe-user-role': 'ADMIN' })).j.usuario, null); // id não numérico nunca é equipe
});

test('mover antes do que a dependência permite: o app explica e deixa escolher (defasagem, remover, empurrar)', async () => {
  const mk = async () => { const p = (await call('POST', '/api/projetos', { nome: 'Bloqueio' }, EQ)).j.projeto;
    const A_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Reunião', inicio: '2032-01-05', fim: '2032-01-09' }, EQ)).j.tarefa;
    const B_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Cadastro', inicio: '2032-01-10', fim: '2032-01-12', deps: [{ de: A_, tipo: 'FS', lag: 100 }] }, EQ)).j.tarefa; // +100d: começa em 20/04
    const get = async id => (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.find(x => x.id === id); return { p, A_, B_, get }; };
  let { p, A_, B_, get } = await mk(); assert.strictEqual((await get(B_)).inicio, '2032-04-19'); // 09/01 + 1 + 100
  // sem escolha: 409 com o motivo, e nada muda
  const r = await call('PATCH', '/api/tarefas/' + B_, { inicio: '2032-01-15', fim: '2032-01-17' }, EQ); assert.strictEqual(r.s, 409); assert.strictEqual(r.j.codigo, 'BLOQUEADA_POR_DEPENDENCIA'); assert.strictEqual(r.j.minimo, '2032-04-19'); assert.strictEqual(r.j.inicio, '2032-01-15');
  assert.deepStrictEqual(r.j.motivos.map(x => [x.nome, x.tipo, x.lag, x.base]), [['Reunião', 'FS', 100, '2032-01-10']]); assert.strictEqual((await get(B_)).inicio, '2032-04-19');
  // mover mais tarde ou mudar só o término não é bloqueio
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + B_, { inicio: '2032-04-25', fim: '2032-04-26' }, EQ)).s, 200); assert.strictEqual((await call('PATCH', '/api/tarefas/' + B_, { fim: '2032-04-30' }, EQ)).s, 200);
  // "mesmo assim": a data pedida vale e a defasagem se ajusta (a dependência continua)
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + B_, { inicio: '2032-01-15', fim: '2032-01-17', dependencia: 'defasagem' }, EQ)).s, 200); let b = await get(B_); assert.deepStrictEqual([b.inicio, b.fim], ['2032-01-15', '2032-01-17']); assert.deepStrictEqual(b.deps.map(x => [x.de, x.tipo, x.lag]), [[A_, 'FS', 5]]);
  const hist = (await call('GET', `/api/projetos/${p.id}/historico`, null, EQ)).j.itens; assert.ok(hist.some(x => x.diff.some(y => y.campo === 'Dependências' && y.de.includes('+100d') && y.para.includes('+5d')))); // fica registrado
  await call('PATCH', '/api/tarefas/' + B_, { inicio: '2032-01-08', fim: '2032-01-09', dependencia: 'defasagem' }, EQ); b = await get(B_); assert.strictEqual(b.inicio, '2032-01-08'); assert.strictEqual(b.deps[0].lag, -2); // antecipa (defasagem negativa)
  // "remover a dependência"
  ({ p, A_, B_, get } = await mk()); assert.strictEqual((await call('PATCH', '/api/tarefas/' + B_, { inicio: '2032-01-15', fim: '2032-01-17', dependencia: 'remover' }, EQ)).s, 200); b = await get(B_); assert.deepStrictEqual([b.inicio, b.deps.length], ['2032-01-15', 0]);
  // "empurrar": aceita a data mínima (comportamento antigo)
  ({ p, A_, B_, get } = await mk()); assert.strictEqual((await call('PATCH', '/api/tarefas/' + B_, { inicio: '2032-01-15', fim: '2032-01-17', dependencia: 'empurrar' }, EQ)).s, 200); b = await get(B_); assert.strictEqual(b.inicio, '2032-04-19'); assert.strictEqual(b.deps[0].lag, 100);
  // defasagem impossível (< -365) é recusada; cliente não usa isso
  ({ p, A_, B_, get } = await mk()); assert.strictEqual((await call('PATCH', '/api/tarefas/' + B_, { inicio: '2030-01-01', fim: '2030-01-02', dependencia: 'defasagem' }, EQ)).s, 400); assert.strictEqual((await get(B_)).inicio, '2032-04-19');
  // início de tarefa SEM dependência nunca é bloqueado
  const livre = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Livre', inicio: '2032-06-01', fim: '2032-06-02' }, EQ)).j.tarefa; assert.strictEqual((await call('PATCH', '/api/tarefas/' + livre, { inicio: '2031-01-01', fim: '2031-01-02' }, EQ)).s, 200);
});

test('dias úteis no projeto: normaliza datas, respeita feriados e dependências, e registra a mudança de calendário', async () => {
  const p = (await call('POST', '/api/projetos', { nome: 'Dias úteis', diasUteis: true, feriadosExtras: '2031-03-04\n2031-03-05' }, EQ)).j.projeto; assert.strictEqual(p.diasUteis, true); assert.deepStrictEqual(p.feriadosExtras, ['2031-03-04', '2031-03-05']);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', feriadosExtras: 'amanhã' }, EQ)).s, 400);
  const get = async () => (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto;
  // sábado–domingo viram segunda; a API avisa o ajuste
  const r = await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Fim de semana', inicio: '2031-01-04', fim: '2031-01-05' }, EQ); assert.deepStrictEqual(r.j.ajustes.map(x => [x.inicio, x.fim]), [['2031-01-06', '2031-01-06']]);
  const a = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'A', inicio: '2031-01-06', fim: '2031-01-10' }, EQ)).j.tarefa;
  const b = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'B', inicio: '2031-01-06', fim: '2031-01-07', deps: [{ de: a, tipo: 'FS', lag: 1 }] }, EQ)).j.tarefa; // a termina sexta; +1 dia útil de defasagem
  let t = (await get()).tarefas.find(x => x.id === b); assert.deepStrictEqual([t.inicio, t.fim], ['2031-01-14', '2031-01-15']); // ter e qua (pula o fim de semana e a defasagem)
  // mover B para antes: o motivo e a defasagem são em dias úteis
  const bl = await call('PATCH', '/api/tarefas/' + b, { inicio: '2031-01-11', fim: '2031-01-14' }, EQ); assert.strictEqual(bl.s, 409); assert.strictEqual(bl.j.minimo, '2031-01-14'); assert.strictEqual(bl.j.motivos[0].base, '2031-01-13'); // sábado pedido → segunda (13) já é anterior ao mínimo
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + b, { inicio: '2031-01-13', fim: '2031-01-14', dependencia: 'defasagem' }, EQ)).s, 200); t = (await get()).tarefas.find(x => x.id === b); assert.deepStrictEqual([t.inicio, t.deps[0].lag], ['2031-01-13', 0]);
  // feriados extras entram na contagem: carnaval (04 e 05/03)
  const c = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Carnaval', inicio: '2031-03-03', fim: '2031-03-03' }, EQ)).j.tarefa; const d = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Depois', inicio: '2031-03-03', fim: '2031-03-03', deps: [{ de: c, tipo: 'FS', lag: 0 }] }, EQ)).j.tarefa;
  assert.strictEqual((await get()).tarefas.find(x => x.id === d).inicio, '2031-03-06'); assert.ok((await get()).feriados.includes('2031-03-04') && (await get()).feriados.includes('2031-04-21')); // feriados para o Gantt
  // ligar o calendário em um projeto existente normaliza as datas e deixa o registro
  const q = (await call('POST', '/api/projetos', { nome: 'Corridos' }, EQ)).j.projeto; const e = (await call('POST', `/api/projetos/${q.id}/tarefas`, { interna: false, nome: 'Sábado', inicio: '2031-01-04', fim: '2031-01-05' }, EQ)).j.tarefa; assert.strictEqual((await call('GET', '/api/projetos/' + q.id, null, EQ)).j.projeto.tarefas[0].inicio, '2031-01-04'); // corridos: sábado vale
  await call('PATCH', '/api/projetos/' + q.id, { diasUteis: true }, EQ); const q2 = (await call('GET', '/api/projetos/' + q.id, null, EQ)).j.projeto; assert.strictEqual(q2.tarefas[0].inicio, '2031-01-06'); assert.ok(q2.diasUteis);
  const hist = (await call('GET', `/api/projetos/${q.id}/historico`, null, EQ)).j.itens; assert.ok(hist.some(x => x.acao === 'editou_projeto' && x.diff.some(y => y.campo === 'Contar só dias úteis' && y.para === 'Sim'))); assert.ok(hist.some(x => x.acao === 'reagendada_dependencia' && /calendário/.test(x.motivo)));
  assert.ok(e);
});

test('modelos de projeto: embutidos, criar projeto a partir do modelo, salvar e excluir modelo', async () => {
  const Sch = require('../lib/schedule');
  assert.strictEqual((await call('GET', '/api/modelos')).s, 401); assert.strictEqual((await call('GET', '/api/modelos', null, { cookie: (await call('POST', '/api/auth/cadastro', { nome: 'Cli M', email: 'clim@x.com', senha: 'Senha@1234' })).c.split(';')[0] })).s, 403);
  const lista = (await call('GET', '/api/modelos', null, EQ)).j.modelos; const impl = lista.find(m => m.id === 'implantacao-bitrix24'); assert.ok(impl.embutido && impl.qtdTarefas === 12 && impl.diasUteis);
  assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', modeloId: 'nao-existe' }, EQ)).s, 400); assert.strictEqual((await call('POST', '/api/projetos', { nome: 'X', modeloId: 'treinamento', inicioModelo: 'ontem' }, EQ)).s, 400);
  // projeto a partir do modelo (segunda-feira 2031-01-06)
  const r = await call('POST', '/api/projetos', { nome: 'Acme · Implantação', modeloId: 'implantacao-bitrix24', inicioModelo: '2031-01-06' }, EQ); assert.strictEqual(r.s, 201); const p = (await call('GET', '/api/projetos/' + r.j.projeto.id, null, EQ)).j.projeto;
  assert.strictEqual(p.tipo, 'Implantação Bitrix24'); assert.strictEqual(p.diasUteis, true); assert.strictEqual(p.tarefas.length, 12); const T = n => p.tarefas.find(x => x.nome === n);
  assert.deepStrictEqual([T('Reunião de abertura').inicio, T('Levantamento de processos').inicio], ['2031-01-06', '2031-01-07']); assert.ok(T('Go-live').inicio > T('Homologação e aceite do cliente').fim);
  assert.ok(T('Cadastro de usuários e acessos').aguardaCliente && /lista de usuários/.test(T('Cadastro de usuários e acessos').pedido)); assert.ok(T('Homologação e aceite do cliente').requerAprovacao);
  const testes = T('Testes e ajustes'); assert.strictEqual(testes.deps.length, 4); for (const d of testes.deps) { const pre = p.tarefas.find(x => x.id === d.de); assert.ok(testes.inicio > pre.fim, 'testes só depois de ' + pre.nome); }
  for (const t of p.tarefas) { assert.ok(Sch.calendario({ diasUteis: true }).util(t.inicio) && Sch.calendario({ diasUteis: true }).util(t.fim), 'dias úteis: ' + t.nome); }
  assert.ok((await call('GET', `/api/projetos/${p.id}/historico`, null, EQ)).j.itens.some(x => x.acao === 'aplicou_modelo' && x.detalhe.includes('12 atividades')));
  // salvar como modelo: preserva durações, dependências, offsets e flags
  const salvo = await call('POST', '/api/modelos', { projetoId: p.id, nome: 'Meu modelo' }, EQ); assert.strictEqual(salvo.s, 201); assert.strictEqual(salvo.j.modelo.qtdTarefas, 12); assert.strictEqual((await call('POST', '/api/modelos', { projetoId: p.id, nome: 'meu MODELO' }, EQ)).s, 409);
  const vazio = (await call('POST', '/api/projetos', { nome: 'Sem atividades' }, EQ)).j.projeto; assert.strictEqual((await call('POST', '/api/modelos', { projetoId: vazio.id, nome: 'Vazio' }, EQ)).s, 400);
  const r2 = await call('POST', '/api/projetos', { nome: 'Cópia', modeloId: salvo.j.modelo.id, inicioModelo: '2031-03-10' }, EQ); const p2 = (await call('GET', '/api/projetos/' + r2.j.projeto.id, null, EQ)).j.projeto; assert.strictEqual(p2.tarefas.length, 12);
  const dur = t => Sch.calendario({ diasUteis: true }).diffUteis(t.inicio, t.fim); for (const t of p.tarefas) { const c = p2.tarefas.find(x => x.nome === t.nome); assert.strictEqual(dur(c), dur(t), 'duração de ' + t.nome); assert.strictEqual(c.deps.length, t.deps.length); assert.strictEqual(!!c.requerAprovacao, !!t.requerAprovacao); }
  assert.strictEqual(p2.tarefas.find(x => x.nome === 'Reunião de abertura').inicio, '2031-03-10');
  // aplicar em projeto existente e excluir modelo
  assert.strictEqual((await call('POST', `/api/projetos/${vazio.id}/aplicar-modelo`, { modeloId: 'treinamento', inicio: '2031-02-03' }, EQ)).j.atividades, 5); assert.strictEqual((await call('GET', '/api/projetos/' + vazio.id, null, EQ)).j.projeto.tarefas.length, 5);
  assert.strictEqual((await call('DELETE', '/api/modelos/' + salvo.j.modelo.id, null, EQ)).s, 200); assert.strictEqual((await call('GET', '/api/modelos', null, EQ)).j.modelos.some(m => m.nome === 'Meu modelo'), false); assert.strictEqual((await call('DELETE', '/api/modelos/xyz', null, EQ)).s, 404);
});

test('aprovação de entrega: só o cliente do projeto decide; aprovar ou pedir ajustes, com autor, data e registro', async () => {
  const c1 = await call('POST', '/api/auth/cadastro', { nome: 'Paula Dias', email: 'paula@x.com', senha: 'Senha@1234' }), c2 = await call('POST', '/api/auth/cadastro', { nome: 'Outra Pessoa', email: 'outra@x.com', senha: 'Senha@1234' }); const k1 = { cookie: c1.c.split(';')[0] }, k2 = { cookie: c2.c.split(';')[0] };
  const id1 = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'paula@x.com').id; const p = (await call('POST', '/api/projetos', { nome: 'Aprovações', clientes: [id1] }, EQ)).j.projeto;
  const mk = b => call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, inicio: '2031-02-03', fim: '2031-02-05', ...b }, EQ).then(r => r.j.tarefa);
  const t = await mk({ nome: 'Homologação', requerAprovacao: true }), interna = await mk({ nome: 'Interna', interna: true, requerAprovacao: true });
  const tv = async (h = EQ) => (await call('GET', '/api/projetos/' + p.id, null, h)).j.projeto.tarefas.find(x => x.id === t); assert.strictEqual((await tv()).requerAprovacao, true);
  // ninguém decide antes de a equipe enviar; cliente não envia; só o cliente do projeto decide
  assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'aprovar' }, k1)).s, 409); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao/solicitar`, {}, k1)).s, 403);
  assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao/solicitar`, {}, EQ)).s, 200); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao/solicitar`, {}, EQ)).s, 409); assert.strictEqual((await tv(k1)).aprovacao.estado, 'pendente');
  assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'aprovar' }, k2)).s, 404); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'aprovar' }, EQ)).s, 403); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'aprovar' })).s, 401);
  const ini = (await call('GET', '/api/inicio', null, k1)).j; assert.deepStrictEqual(ini.aprovacoes.map(x => x.tarefa), ['Homologação']); assert.ok(!JSON.stringify(ini).includes('Interna'));
  // pedir ajustes: exige comentário, vira conversa e baixa o andamento
  assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'ajustes', comentario: ' ' }, k1)).s, 400); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'talvez' }, k1)).s, 400);
  await call('PATCH', '/api/tarefas/' + t, { progresso: 100 }, EQ); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'ajustes', comentario: 'Falta o funil de pós-venda' }, k1)).s, 200);
  let v = await tv(); assert.strictEqual(v.aprovacao.estado, 'ajustes'); assert.strictEqual(v.aprovacao.por, 'Paula Dias'); assert.ok(v.progresso <= 90); assert.ok(v.respondidoEm);
  assert.ok((await call('GET', `/api/tarefas/${t}/itens`, null, EQ)).j.itens.some(i => /Falta o funil/.test(i.texto) && i.tipoAutor === 'cliente')); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'aprovar' }, k1)).s, 409); // já decidido
  // equipe reenvia e o cliente aprova
  assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao/solicitar`, {}, EQ)).s, 200); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao`, { decisao: 'aprovar', comentario: 'Tudo certo' }, k1)).s, 200);
  v = await tv(k1); assert.deepStrictEqual([v.aprovacao.estado, v.aprovacao.por, v.progresso], ['aprovada', 'Paula Dias', 100]); assert.ok(v.aprovacao.decididaEm); assert.strictEqual((await call('POST', `/api/tarefas/${t}/aprovacao/solicitar`, {}, EQ)).s, 409); // aprovada não reabre
  assert.strictEqual((await call('GET', '/api/inicio', null, k1)).j.aprovacoes.length, 0);
  // registro: quem pediu, quem aprovou e quando; o cliente vê no histórico
  const hist = (await call('GET', `/api/projetos/${p.id}/historico`, null, k1)).j.itens; for (const a of ['solicitou_aprovacao', 'pediu_ajustes_entrega', 'aprovou_entrega']) assert.ok(hist.some(x => x.acao === a && x.detalhe === 'Homologação'), a); assert.ok(hist.some(x => x.acao === 'aprovou_entrega' && x.quem === 'Paula Dias' && x.diff[0].para === 'Aprovada por Paula Dias'));
  // deixar de exigir aprovação limpa o estado
  await call('PATCH', '/api/tarefas/' + t, { requerAprovacao: false }, EQ); v = await tv(); assert.ok(!v.requerAprovacao && !v.aprovacao); assert.ok(interna);
});

test('desfazer pelo log: restaura o valor original, avisa se mudou depois e registra', async () => {
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Cliente Un', email: 'un@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] }; const cid = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'un@x.com').id;
  const p = (await call('POST', '/api/projetos', { nome: 'Desfazer', valor: 1000, clientes: [cid] }, EQ)).j.projeto; const A_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Etapa A', inicio: '2031-02-03', fim: '2031-02-05' }, EQ)).j.tarefa;
  const B_ = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Etapa B', inicio: '2031-02-06', fim: '2031-02-07', deps: [{ de: A_, tipo: 'FS', lag: 0 }] }, EQ)).j.tarefa;
  const hist = async (h = EQ) => (await call('GET', `/api/projetos/${p.id}/historico`, null, h)).j.itens; const get = async id => (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.find(x => x.id === id);
  // editar a atividade: o registro guarda como desfazer
  await call('PATCH', '/api/tarefas/' + A_, { fim: '2031-02-10', progresso: 40, responsavel: 'Bruno' }, EQ); let h = await hist(); const ed = h.find(x => x.acao === 'editou_tarefa' && x.detalhe === 'Etapa A' && x.diff.some(d => d.campo === 'Término')); assert.ok(ed.podeDesfazer); assert.ok(h.some(x => x.acao === 'reagendada_dependencia' && x.podeDesfazer));
  assert.strictEqual((await call('POST', `/api/logs/${ed.id}/desfazer`, {}, k)).s, 403); assert.strictEqual((await call('POST', `/api/logs/${ed.id}/desfazer`, {})).s, 401); assert.strictEqual((await call('POST', '/api/logs/ffffffffffffffff/desfazer', {}, EQ)).s, 404);
  // mudou depois: pede confirmação com os campos; com "forcar" desfaz
  await call('PATCH', '/api/tarefas/' + A_, { progresso: 60 }, EQ); const conf = await call('POST', `/api/logs/${ed.id}/desfazer`, {}, EQ); assert.strictEqual(conf.s, 409); assert.strictEqual(conf.j.codigo, 'ALTERADO_DEPOIS'); assert.deepStrictEqual(conf.j.campos, ['Andamento']); assert.strictEqual((await get(A_)).fim, '2031-02-10');
  assert.strictEqual((await call('POST', `/api/logs/${ed.id}/desfazer`, { forcar: true }, EQ)).s, 200); let a = await get(A_); assert.deepStrictEqual([a.fim, a.progresso, a.responsavel], ['2031-02-05', 0, '']);
  h = await hist(); assert.ok(h.find(x => x.id === ed.id).desfeito); assert.strictEqual((await call('POST', `/api/logs/${ed.id}/desfazer`, {}, EQ)).s, 409); const feito = h.find(x => x.acao === 'desfez_alteracao'); assert.ok(feito.diff.some(d => d.campo === 'Término' && d.de === '2031-02-10' && d.para === '2031-02-05') && feito.podeDesfazer);
  // desfazer o desfazer (refazer)
  assert.strictEqual((await call('POST', `/api/logs/${feito.id}/desfazer`, {}, EQ)).s, 200); assert.strictEqual((await get(A_)).fim, '2031-02-10');
  // projeto: campos internos voltam, e o cliente não vê o valor
  await call('PATCH', '/api/projetos/' + p.id, { nome: 'Desfazer 2', valor: 5000 }, EQ); h = await hist(); const ep = h.find(x => x.acao === 'editou_projeto' && x.diff.some(d => d.campo === 'Valor do projeto')); assert.strictEqual((await call('POST', `/api/logs/${ep.id}/desfazer`, {}, EQ)).s, 200);
  const pv = (await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto; assert.deepStrictEqual([pv.nome, pv.valor], ['Desfazer', 1000]); const txt = JSON.stringify(await hist(k)); assert.ok(!txt.includes('5000') && !txt.includes('Valor do projeto') && !txt.includes('R$')); assert.ok((await hist(k)).some(x => x.acao === 'desfez_alteracao' && x.diff.some(d => d.campo === 'Nome'))); // o cliente vê que o nome voltou
  // atividade excluída: não dá para desfazer
  await call('PATCH', '/api/tarefas/' + B_, { responsavel: 'Zé' }, EQ); const eb = (await hist()).find(x => x.acao === 'editou_tarefa' && x.detalhe === 'Etapa B' && x.diff.some(d => d.campo === 'Responsável')); await call('DELETE', '/api/tarefas/' + B_, null, EQ); assert.strictEqual((await call('POST', `/api/logs/${eb.id}/desfazer`, {}, EQ)).s, 409);
  // registros antigos (sem valores brutos) não oferecem o botão
  assert.ok((await hist()).filter(x => x.acao === 'criou_tarefa' || x.acao === 'excluiu_tarefa').every(x => !x.podeDesfazer));
});

test('suporte profissional: responsável, SLA, nota interna, respostas prontas e artigos', async () => {
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Sônia Reis', email: 'sonia@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] };
  const ANA = { ...EQ }, BRUNO = { 'x-vibe-user-id': '8', 'x-vibe-user-name-encoded': 'Bruno%20Lima', 'x-vibe-user-role': 'MEMBER' };
  await call('GET', '/api/me', null, BRUNO); const eqp = (await call('GET', '/api/equipe', null, EQ)).j.equipe; assert.ok(eqp.some(x => x.id === '8' && x.nome === 'Bruno Lima') && eqp.some(x => x.id === '7')); assert.strictEqual((await call('GET', '/api/equipe', null, k)).s, 403);
  const r = await call('POST', '/api/solicitacoes', { assunto: 'Urgente: CRM fora', texto: 'Não abre', categoria: 'problema', prioridade: 'urgente' }, k); const lista = async (h = EQ) => (await call('GET', '/api/solicitacoes', null, h)).j.solicitacoes.find(x => x.protocolo === r.j.protocolo);
  let s = await lista(); assert.strictEqual(s.responsavel, null); assert.strictEqual(s.sla.horas, 2); assert.ok(['ok', 'vencendo'].includes(s.sla.estado)); let sc = await lista(k); assert.ok(sc.respostaPrevistaAte && !('sla' in sc) && !('responsavel' in sc)); assert.strictEqual(sc.atendente, '');
  // atribuição manual, validações e permissões
  assert.strictEqual((await call('PATCH', '/api/solicitacoes/' + s.id, { responsavel: '999' }, EQ)).s, 400); assert.strictEqual((await call('PATCH', '/api/solicitacoes/' + s.id, { responsavel: '8' }, k)).s, 403);
  assert.strictEqual((await call('PATCH', '/api/solicitacoes/' + s.id, { responsavel: '8', prioridade: 'baixa' }, EQ)).s, 200); s = await lista(); assert.deepStrictEqual([s.responsavel.nome, s.prioridade, s.sla.horas], ['Bruno Lima', 'baixa', 24]); assert.strictEqual((await lista(k)).atendente, 'Bruno Lima'); assert.strictEqual((await call('PATCH', '/api/solicitacoes/' + s.id, { prioridade: 'x' }, EQ)).s, 400);
  assert.ok((await call('GET', '/api/logs?q=Bruno', null, EQ)).j.logs.some(x => x.acao === 'atribuiu_chamado'));
  // nota interna: o cliente nunca vê, não conta como resposta e não muda a vez
  await call('PATCH', '/api/solicitacoes/' + s.id, { prioridade: 'urgente' }, EQ); assert.strictEqual((await call('POST', `/api/solicitacoes/${s.id}/mensagens`, { texto: 'Cliente chato, cuidado com o prazo', interna: true }, EQ)).s, 201); s = await lista();
  assert.ok(s.mensagens.some(m => m.interna && /cuidado/.test(m.texto))); assert.notStrictEqual(s.sla.estado, 'cumprido'); assert.strictEqual(s.vezDe, 'equipe'); assert.strictEqual(s.status, 'nova'); sc = await lista(k); assert.ok(!JSON.stringify(sc).includes('cuidado')); assert.strictEqual(sc.mensagens.length, 0); assert.strictEqual(sc.vezDe, 'equipe');
  assert.strictEqual((await call('POST', `/api/solicitacoes/${s.id}/mensagens`, { texto: 'cliente tentando', interna: true }, k)).s, 201); assert.ok(!(await lista(k)).mensagens.some(m => m.interna)); const emEq = (await lista()).mensagens.find(m => m.texto === 'cliente tentando'); assert.ok(emEq && !emEq.interna); // cliente não consegue criar nota interna
  const nov = (await call('GET', '/api/novidades', null, k)).j.itens.map(i => i.texto).join('|'); assert.ok(!/nota|cuidado/i.test(nov)); assert.ok(!JSON.stringify((await call('GET', '/api/logs?cat=comunicacao', null, EQ)).j.logs.filter(x => x.acao === 'nota_interna')).includes('cuidado')); // o log guarda só que houve nota
  // a primeira resposta pública cumpre o SLA, assume o chamado (se não houver responsável) e passa a vez ao cliente
  assert.strictEqual((await call('POST', `/api/solicitacoes/${s.id}/mensagens`, { texto: 'Olá, Sônia! Já estamos vendo.' }, ANA)).s, 201); s = await lista(); assert.strictEqual(s.sla.estado, 'cumprido'); assert.strictEqual(s.responsavel.nome, 'Bruno Lima'); assert.strictEqual(s.vezDe, 'cliente'); assert.strictEqual(s.status, 'em_analise'); assert.strictEqual((await lista(k)).respostaPrevistaAte, null);
  const r2 = await call('POST', '/api/solicitacoes', { assunto: 'Segundo', texto: 'x', categoria: 'duvida' }, k); const s2 = (await call('GET', '/api/solicitacoes', null, EQ)).j.solicitacoes.find(x => x.protocolo === r2.j.protocolo); await call('POST', `/api/solicitacoes/${s2.id}/mensagens`, { texto: 'Pronto' }, BRUNO);
  assert.strictEqual((await call('GET', '/api/solicitacoes', null, EQ)).j.solicitacoes.find(x => x.id === s2.id).responsavel.nome, 'Bruno Lima'); // quem responde primeiro assume
  // SLA configurável (só administrador) e validado
  assert.strictEqual((await call('POST', '/api/config/sla', { urgente: 1, alta: 2, media: 4, baixa: 8 }, BRUNO)).s, 403); assert.strictEqual((await call('POST', '/api/config/sla', { urgente: 0, alta: 2, media: 4, baixa: 8 }, EQ)).s, 400); assert.strictEqual((await call('POST', '/api/config/sla', { urgente: 1, alta: 2, media: 4, baixa: 8 }, EQ)).s, 200);
  assert.strictEqual((await call('GET', '/api/config/sla', null, EQ)).j.sla.urgente, 1); const r3 = await call('POST', '/api/solicitacoes', { assunto: 'Terceiro', texto: 'x', categoria: 'duvida', prioridade: 'urgente' }, k); assert.strictEqual((await call('GET', '/api/solicitacoes', null, EQ)).j.solicitacoes.find(x => x.protocolo === r3.j.protocolo).sla.horas, 1);
  // respostas prontas
  const rp = (await call('GET', '/api/respostas', null, EQ)).j.respostas; assert.ok(rp.length >= 3 && rp.every(x => x.titulo && /\{protocolo\}|\{cliente\}/.test(x.texto))); assert.strictEqual((await call('GET', '/api/respostas', null, k)).s, 403);
  const nova = (await call('POST', '/api/respostas', { titulo: 'Horário', texto: 'Atendemos das 9h às 18h.' }, EQ)).j.resposta; assert.strictEqual((await call('POST', '/api/respostas', { titulo: '', texto: 'x' }, EQ)).s, 400); await call('PATCH', '/api/respostas/' + nova.id, { texto: 'Atendemos das 9h às 18h, de segunda a sexta.' }, EQ); assert.ok((await call('GET', '/api/respostas', null, EQ)).j.respostas.some(x => x.id === nova.id && /segunda a sexta/.test(x.texto)));
  assert.strictEqual((await call('DELETE', '/api/respostas/' + nova.id, null, EQ)).s, 200); assert.strictEqual((await call('DELETE', '/api/respostas/' + nova.id, null, EQ)).s, 404);
  // central de ajuda: cliente só vê publicados; sugestões ao digitar; utilidade
  const a1 = (await call('POST', '/api/artigos', { titulo: 'Como recuperar a senha', texto: 'Use “Esqueci a senha” na tela de entrada.', palavras: 'acesso login' }, EQ)).j.artigo; const a2 = (await call('POST', '/api/artigos', { titulo: 'Rascunho sobre senha', texto: 'senha', publicado: false }, EQ)).j.artigo;
  assert.strictEqual((await call('POST', '/api/artigos', { titulo: 'x', texto: 'y' }, k)).s, 403); assert.deepStrictEqual((await call('GET', '/api/artigos', null, k)).j.artigos.map(x => x.id), [a1.id]); assert.strictEqual((await call('GET', '/api/artigos', null, EQ)).j.artigos.length, 2);
  const sug = (await call('GET', '/api/artigos/sugestoes?q=' + encodeURIComponent('esqueci minha senha de acesso'), null, k)).j.artigos; assert.deepStrictEqual(sug.map(x => x.id), [a1.id]); assert.ok(!('vistas' in sug[0]) && !JSON.stringify(sug).includes('Rascunho')); assert.deepStrictEqual((await call('GET', '/api/artigos/sugestoes?q=zzzzz', null, k)).j.artigos, []);
  assert.strictEqual((await call('POST', `/api/artigos/${a1.id}/util`, { resolveu: true }, k)).s, 200); assert.strictEqual((await call('POST', `/api/artigos/${a2.id}/util`, { resolveu: true }, k)).s, 404); const adm = (await call('GET', '/api/artigos', null, EQ)).j.artigos.find(x => x.id === a1.id); assert.deepStrictEqual([adm.uteis, adm.vistas >= 1], [1, true]);
  await call('PATCH', '/api/artigos/' + a1.id, { publicado: false }, EQ); assert.strictEqual((await call('GET', '/api/artigos', null, k)).j.artigos.length, 0); assert.strictEqual((await call('DELETE', '/api/artigos/' + a2.id, null, EQ)).s, 200);
});

test('minha fila: tudo o que pede ação da equipe, em todos os projetos', async () => {
  const Sch = require('../lib/schedule'); const h = Sch.hojeSP(); const d = n => Sch.addDays(h, n); const { store } = require('../server');
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Cliente Fila', email: 'fila@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] }; assert.strictEqual((await call('GET', '/api/fila', null, k)).s, 403); assert.strictEqual((await call('GET', '/api/fila')).s, 401);
  const cid = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'fila@x.com').id; const p = (await call('POST', '/api/projetos', { nome: 'Projeto da Fila', clientes: [cid] }, EQ)).j.projeto; const feito = (await call('POST', '/api/projetos', { nome: 'Projeto Concluído', situacao: 'concluido' }, EQ)).j.projeto;
  const mk = (b, pid = p.id) => call('POST', `/api/projetos/${pid}/tarefas`, { interna: false, inicio: d(1), fim: d(3), ...b }, EQ).then(r => r.j.tarefa);
  await mk({ nome: 'Atrasada da Ana', inicio: d(-10), fim: d(-4), responsavel: 'Ana Souza' }); await mk({ nome: 'Atrasada do Bruno', inicio: d(-10), fim: d(-2), responsavel: 'Bruno' }); await mk({ nome: 'Vence amanhã', inicio: d(0), fim: d(1), responsavel: 'Ana' }); await mk({ nome: 'Daqui a um mês', inicio: d(30), fim: d(35) });
  const aguarda = await mk({ nome: 'Pedido ao cliente', aguardaCliente: true, pedido: 'Envie a lista' }); const resp = await mk({ nome: 'Cliente já respondeu', aguardaCliente: true, pedido: 'Envie o contrato' }); await call('POST', `/api/tarefas/${resp}/itens`, { texto: 'Enviado' }, k);
  const apr = await mk({ nome: 'Entrega pendente', requerAprovacao: true }); await call('POST', `/api/tarefas/${apr}/aprovacao/solicitar`, {}, EQ); const aju = await mk({ nome: 'Entrega com ajustes', requerAprovacao: true }); await call('POST', `/api/tarefas/${aju}/aprovacao/solicitar`, {}, EQ); await call('POST', `/api/tarefas/${aju}/aprovacao`, { decisao: 'ajustes', comentario: 'Falta o funil' }, k);
  await mk({ nome: 'Atrasada em projeto concluído', inicio: d(-10), fim: d(-4) }, feito.id); await mk({ nome: 'Interna atrasada', inicio: d(-9), fim: d(-3), interna: true });
  const novo = await call('POST', '/api/solicitacoes', { assunto: 'Chamado antigo', texto: 'x', categoria: 'duvida', prioridade: 'alta' }, k); const velho = store.db.solicitacoes.find(s => s.protocolo === novo.j.protocolo); velho.criadoEm = new Date(Date.now() - 10 * 3600e3).toISOString(); // SLA de 4h estourado
  const novo2 = await call('POST', '/api/solicitacoes', { assunto: 'Chamado recente', texto: 'y', categoria: 'duvida', prioridade: 'baixa' }, k); const respondido = await call('POST', '/api/solicitacoes', { assunto: 'Já respondido', texto: 'z', categoria: 'duvida' }, k); const sr = store.db.solicitacoes.find(s => s.protocolo === respondido.j.protocolo); await call('POST', `/api/solicitacoes/${sr.id}/mensagens`, { texto: 'Resolvido?' }, EQ);
  const f = (await call('GET', '/api/fila', null, EQ)).j; const daFila = a => a.filter(x => x.projeto === 'Projeto da Fila'); const nomes = a => daFila(a).map(x => x.tarefa); const meusAssuntos = ['Chamado antigo', 'Chamado recente', 'Já respondido'];
  const ch = f.chamados.filter(x => meusAssuntos.includes(x.assunto)); assert.deepStrictEqual(ch.map(x => x.assunto), ['Chamado antigo', 'Chamado recente']); assert.strictEqual(ch[0].sla.estado, 'estourado'); // mais urgente primeiro; respondido não entra
  assert.ok(f.chamados.findIndex(x => x.assunto === 'Chamado antigo') < f.chamados.findIndex(x => x.assunto === 'Chamado recente'));
  assert.deepStrictEqual(nomes(f.atrasadas), ['Atrasada da Ana', 'Interna atrasada', 'Atrasada do Bruno']); assert.strictEqual(daFila(f.atrasadas)[0].diasAtraso, 4); assert.ok(!f.atrasadas.some(x => x.projeto === 'Projeto Concluído')); // projeto concluído fica de fora; a equipe vê as internas
  assert.ok(nomes(f.vencemEm7).includes('Vence amanhã') && !nomes(f.vencemEm7).includes('Daqui a um mês')); assert.deepStrictEqual(nomes(f.clienteRespondeu), ['Cliente já respondeu']); assert.deepStrictEqual(nomes(f.aguardandoCliente), ['Pedido ao cliente']);
  assert.deepStrictEqual(nomes(f.ajustes), ['Entrega com ajustes']); assert.strictEqual(daFila(f.ajustes)[0].comentario, 'Falta o funil'); assert.deepStrictEqual(nomes(f.aguardandoAprovacao), ['Entrega pendente']); assert.strictEqual(f.total, f.chamados.length + f.clienteRespondeu.length + f.ajustes.length + f.atrasadas.length);
  // só os meus: atividades pelo primeiro nome do responsável; chamados pelo responsável
  const meus = (await call('GET', '/api/fila?so_meus=1', null, EQ)).j; assert.deepStrictEqual(daFila(meus.atrasadas).map(x => x.tarefa), ['Atrasada da Ana']); assert.deepStrictEqual(daFila(meus.vencemEm7).map(x => x.tarefa), ['Vence amanhã']); assert.ok(meus.chamados.every(x => x.responsavel && x.responsavel.uid === '7')); assert.ok(!meus.chamados.some(x => x.assunto === 'Chamado antigo')); assert.strictEqual(meus.soMeus, true);
  await call('PATCH', '/api/solicitacoes/' + velho.id, { responsavel: '7' }, EQ); assert.ok((await call('GET', '/api/fila?so_meus=1', null, EQ)).j.chamados.some(x => x.assunto === 'Chamado antigo')); assert.ok(novo2);
});

test('relatório semanal: sob demanda, guardado, versão do cliente e geração automática', async () => {
  const Sch = require('../lib/schedule'); const { rodarRelatoriosSemanais, store } = require('../server'); const h = Sch.hojeSP(); const seg = require('../lib/relatorio').segundaDe(h, Sch); const ant = Sch.addDays(seg, -7);
  const c = await call('POST', '/api/auth/cadastro', { nome: 'Cliente R', email: 'rel@x.com', senha: 'Senha@1234' }), o = await call('POST', '/api/auth/cadastro', { nome: 'Outro R', email: 'outror@x.com', senha: 'Senha@1234' }); const k = { cookie: c.c.split(';')[0] }, ko = { cookie: o.c.split(';')[0] };
  const cid = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'rel@x.com').id; const p = (await call('POST', '/api/projetos', { nome: 'Relatórios', valor: 777, clientes: [cid], fimPrevisto: Sch.addDays(h, 30) }, EQ)).j.projeto;
  const a = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Entrega visível', inicio: Sch.addDays(h, -3), fim: Sch.addDays(h, 3) }, EQ)).j.tarefa; await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Tarefa interna secreta', inicio: h, fim: Sch.addDays(h, 2), interna: true }, EQ);
  await call('PATCH', '/api/tarefas/' + a, { progresso: 100 }, EQ); await call('PATCH', '/api/projetos/' + p.id, { valor: 999 }, EQ);
  // sob demanda: semana atual (equipe e cliente)
  const eqr = (await call('GET', `/api/projetos/${p.id}/relatorio?semana=${seg}`, null, EQ)).j; assert.strictEqual(eqr.guardado, false); assert.strictEqual(eqr.relatorio.visao, 'equipe'); assert.ok(eqr.relatorio.concluidasNaSemana.some(x => x.nome === 'Entrega visível')); assert.strictEqual(eqr.relatorio.periodo.de, seg);
  const clr = (await call('GET', `/api/projetos/${p.id}/relatorio?semana=${seg}`, null, k)).j.relatorio; assert.strictEqual(clr.visao, 'cliente'); const txt = JSON.stringify(clr); assert.ok(!txt.includes('secreta') && !txt.includes('999') && !txt.includes('Valor do projeto')); assert.ok(clr.concluidasNaSemana.some(x => x.nome === 'Entrega visível'));
  assert.strictEqual((await call('GET', `/api/projetos/${p.id}/relatorio?semana=${seg}&visao=cliente`, null, EQ)).j.relatorio.visao, 'cliente'); // a equipe pode pré-visualizar o do cliente
  assert.strictEqual((await call('GET', `/api/projetos/${p.id}/relatorio`, null, ko)).s, 404); assert.strictEqual((await call('GET', `/api/projetos/${p.id}/relatorio`)).s, 401); assert.strictEqual((await call('GET', `/api/projetos/${p.id}/relatorio?semana=ontem`, null, EQ)).s, 400); assert.strictEqual((await call('GET', `/api/projetos/${p.id}/relatorio?semana=${Sch.addDays(seg, 14)}`, null, EQ)).s, 400); // futuro
  // gerar e guardar (só a equipe); a lista mostra as 12 últimas semanas
  assert.strictEqual((await call('POST', `/api/projetos/${p.id}/relatorios/gerar`, {}, k)).s, 403); const g = await call('POST', `/api/projetos/${p.id}/relatorios/gerar`, { semana: seg }, EQ); assert.strictEqual(g.s, 201);
  const lista = (await call('GET', `/api/projetos/${p.id}/relatorios`, null, k)).j.semanas; assert.strictEqual(lista.length, 12); assert.deepStrictEqual([lista[0].semana, lista[0].atual, lista[0].guardado, lista[1].guardado], [seg, true, true, false]);
  assert.strictEqual((await call('GET', `/api/projetos/${p.id}/relatorio?semana=${seg}`, null, k)).j.guardado, true); // agora vem do guardado
  // geração automática: segunda 5h (Brasília) ainda não; terça recupera; é idempotente
  const segunda5h = new Date(seg + 'T08:00:00Z'), terca = new Date(Sch.addDays(seg, 1) + 'T15:00:00Z'); store.db.relatorios = store.db.relatorios.filter(r => r.projetoId !== p.id); const naSemanaAnt = () => (store.db.relatorios || []).filter(r => r.projetoId === p.id && r.semana === ant).length;
  assert.strictEqual(naSemanaAnt(), 0); rodarRelatoriosSemanais(segunda5h); assert.strictEqual(naSemanaAnt(), 0); assert.ok(rodarRelatoriosSemanais(new Date(seg + 'T09:30:00Z')) >= 1); assert.strictEqual(naSemanaAnt(), 1); assert.strictEqual(rodarRelatoriosSemanais(terca), 0); assert.strictEqual(naSemanaAnt(), 1);
  assert.ok((await call('GET', `/api/projetos/${p.id}/historico`, null, EQ)).j.itens.some(x => x.acao === 'gerou_relatorio')); const doCliente = store.db.relatorios.find(r => r.projetoId === p.id).cliente; assert.ok(!JSON.stringify(doCliente).includes('secreta'));
});

test('LGPD: termos com versão e aceite, meus dados, e anonimização feita por administrador', async () => {
  const { store } = require('../server'); const BRUNO = { 'x-vibe-user-id': '8', 'x-vibe-user-name-encoded': 'Bruno%20Lima', 'x-vibe-user-role': 'MEMBER'};
  try {
    // antes de publicar: cadastro livre e /api/legal vazio e público
    assert.deepStrictEqual(await (await fetch(base + '/api/legal')).json(), { termos: '', privacidade: '', versao: 0, publicadoEm: null }); const antigo = await call('POST', '/api/auth/cadastro', { nome: 'Titular Antigo', email: 'titular@x.com', senha: 'Senha@1234', empresa: 'Acme', telefone: '(11) 90000-0000' }); const ka = { cookie: antigo.c.split(';')[0] };
    assert.strictEqual((await call('GET', '/api/me', null, ka)).j.precisaAceitar, false);
    // publicar: só administrador; campos [entre colchetes] bloqueiam
    assert.strictEqual((await call('POST', '/api/config/legal', { termos: 'T', privacidade: 'P' }, BRUNO)).s, 403); const bl = await call('POST', '/api/config/legal', { termos: 'Termos da [RAZÃO SOCIAL].', privacidade: 'Privacidade. Contato: [E-MAIL DO ENCARREGADO]' }, EQ); assert.strictEqual(bl.s, 400); assert.match(bl.j.erro, /colchetes/);
    const pub = await call('POST', '/api/config/legal', { termos: 'Termos de uso da Manda4.', privacidade: 'Política de privacidade da Manda4. Usamos seus dados para prestar o serviço.' }, EQ); assert.strictEqual(pub.s, 200); assert.strictEqual(pub.j.versao, 1); assert.strictEqual((await (await fetch(base + '/api/legal')).json()).termos, 'Termos de uso da Manda4.');
    // cadastro passa a exigir o aceite e registra a versão; quem já tinha conta precisa aceitar
    assert.strictEqual((await call('POST', '/api/auth/cadastro', { nome: 'Sem Aceite', email: 'semaceite@x.com', senha: 'Senha@1234' })).s, 400); const novo = await call('POST', '/api/auth/cadastro', { nome: 'Com Aceite', email: 'comaceite@x.com', senha: 'Senha@1234', aceite: true }); assert.strictEqual(novo.s, 201);
    const cl = (await call('GET', '/api/clientes', null, EQ)).j.clientes; assert.strictEqual(cl.find(x => x.email === 'comaceite@x.com').aceite.versao, 1); assert.strictEqual((await call('GET', '/api/me', null, { cookie: novo.c.split(';')[0] })).j.precisaAceitar, false);
    assert.strictEqual((await call('GET', '/api/me', null, ka)).j.precisaAceitar, true); assert.strictEqual((await call('POST', '/api/eu/aceite', { versao: 9 }, ka)).s, 400); assert.strictEqual((await call('POST', '/api/eu/aceite', { versao: 1 }, ka)).s, 200); assert.strictEqual((await call('GET', '/api/me', null, ka)).j.precisaAceitar, false);
    assert.strictEqual((await call('POST', '/api/eu/aceite', { versao: 1 }, EQ)).s, 403);
    // projeto, atividade e chamado do titular + dados de outra pessoa que não podem aparecer na exportação
    const outro = await call('POST', '/api/auth/cadastro', { nome: 'Outra Pessoa', email: 'outrapessoa@x.com', senha: 'Senha@1234', aceite: true }); const ko = { cookie: outro.c.split(';')[0] }; const idsC = (await call('GET', '/api/clientes', null, EQ)).j.clientes; const idA = idsC.find(x => x.email === 'titular@x.com').id, idO = idsC.find(x => x.email === 'outrapessoa@x.com').id;
    const p = (await call('POST', '/api/projetos', { nome: 'Projeto LGPD', valor: 31337, obsInternas: 'obs interna', clientes: [idA, idO] }, EQ)).j.projeto; const t = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Atividade LGPD', inicio: '2031-02-03', fim: '2031-02-05' }, EQ)).j.tarefa; const ti = (await call('POST', `/api/projetos/${p.id}/tarefas`, { interna: false, nome: 'Interna LGPD', inicio: '2031-02-03', fim: '2031-02-05', interna: true }, EQ)).j.tarefa;
    await call('POST', `/api/tarefas/${t}/itens`, { texto: 'Mensagem do titular', arquivo: { nome: 'rg-titular.pdf', base64: Buffer.from('x').toString('base64') } }, ka); await call('POST', `/api/tarefas/${t}/itens`, { texto: 'Mensagem de outra pessoa' }, ko); await call('POST', `/api/tarefas/${ti}/itens`, { texto: 'conversa interna' }, EQ);
    const r = await call('POST', '/api/solicitacoes', { assunto: 'Chamado do titular', texto: 'Meu telefone é (11) 90000-0000', categoria: 'privacidade' }, ka); const sol = (await call('GET', '/api/solicitacoes', null, EQ)).j.solicitacoes.find(x => x.protocolo === r.j.protocolo);
    await call('POST', `/api/solicitacoes/${sol.id}/mensagens`, { texto: 'Resposta pública' }, EQ); await call('POST', `/api/solicitacoes/${sol.id}/mensagens`, { texto: 'nota interna sigilosa', interna: true }, EQ); await call('POST', '/api/solicitacoes', { assunto: 'Chamado de outra pessoa', texto: 'privado', categoria: 'duvida' }, ko);
    // meus dados: tudo dele, nada dos outros nem do que é interno
    assert.strictEqual((await call('GET', '/api/eu/dados', null, EQ)).s, 403); assert.strictEqual((await call('GET', '/api/eu/dados')).s, 401); const ex = await fetch(base + '/api/eu/dados', { headers: ka }); assert.strictEqual(ex.status, 200); assert.match(ex.headers.get('content-disposition'), /attachment; filename="meus-dados-manda4\.json"/); const d = JSON.parse(await ex.text());
    assert.deepStrictEqual([d.conta.nome, d.conta.email, d.conta.empresa, d.conta.telefone, d.conta.aceite.versao], ['Titular Antigo', 'titular@x.com', 'Acme', '(11) 90000-0000', 1]); assert.deepStrictEqual(d.projetos.map(x => x.nome), ['Projeto LGPD']); assert.deepStrictEqual(d.chamados.map(x => x.assunto), ['Chamado do titular']); assert.ok(d.chamados[0].mensagens.some(m => m.texto === 'Resposta pública'));
    assert.deepStrictEqual(d.mensagensNasAtividades.map(x => x.texto), ['Mensagem do titular']); assert.deepStrictEqual(d.arquivosEnviados.map(x => x.nome), ['rg-titular.pdf']); assert.ok(d.acessos.length >= 2); const txt = JSON.stringify(d); for (const proibido of ['31337', 'obs interna', 'nota interna sigilosa', 'Mensagem de outra pessoa', 'Chamado de outra pessoa', 'Interna LGPD', 'conversa interna', 'senha']) assert.ok(!txt.includes(proibido), 'vazou na exportação: ' + proibido);
    assert.ok((await call('GET', '/api/logs?q=próprios', null, EQ)).j.logs.some(x => x.acao === 'exportou_dados'));
    // anonimizar: só administrador, com confirmação, uma vez; limpa os dados pessoais e corta o acesso; não toca nos de outras pessoas
    assert.strictEqual((await call('POST', `/api/clientes/${idA}/anonimizar`, { confirmar: true }, BRUNO)).s, 403); assert.strictEqual((await call('POST', `/api/clientes/${idA}/anonimizar`, { confirmar: true }, ka)).s, 403); assert.strictEqual((await call('POST', `/api/clientes/${idA}/anonimizar`, {}, EQ)).s, 400); assert.strictEqual((await call('POST', '/api/clientes/ffffffffffffffff/anonimizar', { confirmar: true }, EQ)).s, 404);
    assert.strictEqual((await call('POST', `/api/clientes/${idA}/anonimizar`, { confirmar: true }, EQ)).s, 200); assert.strictEqual((await call('POST', `/api/clientes/${idA}/anonimizar`, { confirmar: true }, EQ)).s, 409);
    const dep = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.id === idA); assert.deepStrictEqual([dep.nome, dep.empresa, dep.telefone, dep.ativo, dep.anonimizado, dep.projetoIds.length], ['Cliente removido', '', '', false, true, 0]); assert.ok(/^removido-/.test(dep.email));
    assert.strictEqual((await call('GET', '/api/projetos', null, ka)).s, 401); assert.strictEqual((await call('POST', '/api/auth/login', { email: 'titular@x.com', senha: 'Senha@1234' })).s, 401); // sessão e login antigos não funcionam
    const tudo = JSON.stringify([store.db.solicitacoes, store.db.itens, store.db.logs, store.db.clientes]); for (const pessoal of ['Titular Antigo', 'titular@x.com', '(11) 90000-0000']) assert.ok(!tudo.includes(pessoal), 'sobrou dado pessoal: ' + pessoal); assert.ok(tudo.includes('Outra Pessoa') && tudo.includes('Chamado de outra pessoa')); // o resto fica
    assert.ok((await call('GET', '/api/logs?q=anonimizou', null, EQ)).j.logs.some(x => x.acao === 'anonimizou_cliente' && !x.detalhe.includes('Titular')));
    const solD = (await call('GET', '/api/solicitacoes', null, EQ)).j.solicitacoes.find(x => x.id === sol.id); assert.deepStrictEqual([solD.cliente, solD.email, solD.telefone], ['Cliente removido', '', '']); assert.ok(solD.mensagens.some(m => m.texto === 'Resposta pública')); // a conversa técnica fica, sem identificar
  } finally { delete store.db.config.legal; }
});

// ---- segurança do portal do cliente ----
const cad = (email, senha) => call('POST', '/api/auth/cadastro', { nome: 'Seg ' + email, email, senha });
const cliId = async email => (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(c => c.email === email).id;

test('senha: 8+ caracteres com letra, número e caractere especial', async () => {
  for (const ruim of ['curta1!', 'semnumero!!', '12345678!!', 'SemEspecial12', '']) { const r = await cad('ruim@x.com', ruim); assert.strictEqual(r.s, 400, ruim); assert.match(r.j.erro, /senha precisa ter/i); }
  assert.strictEqual((await cad('boa@x.com', 'Boa#Senha9')).s, 201);
});

test('login: 3 tentativas erradas bloqueiam; só a equipe libera; cookie antigo deixa de valer', async () => {
  const c = await cad('lock@x.com', 'Trava#123'); assert.strictEqual(c.s, 201); const ck = { cookie: c.c.split(';')[0] };
  assert.strictEqual((await call('GET', '/api/projetos', null, ck)).s, 200);
  const e1 = await call('POST', '/api/auth/login', { email: 'lock@x.com', senha: 'errada1!' }); assert.strictEqual(e1.s, 401); assert.match(e1.j.erro, /Restam 2/);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'lock@x.com', senha: 'errada2!' })).s, 401);
  const e3 = await call('POST', '/api/auth/login', { email: 'lock@x.com', senha: 'errada3!' }); assert.strictEqual(e3.s, 423);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'lock@x.com', senha: 'Trava#123' })).s, 423); // nem com a senha certa
  assert.strictEqual((await call('GET', '/api/projetos', null, ck)).s, 401); // a sessão aberta também cai
  const lista = (await call('GET', '/api/clientes', null, EQ)).j.clientes.find(x => x.email === 'lock@x.com'); assert.strictEqual(lista.bloqueadoLogin, true);
  const id = lista.id; const outro = await cad('terceiro-seg@x.com', 'Outro#1234'); assert.strictEqual((await call('POST', `/api/clientes/${id}/desbloquear`, {}, { cookie: outro.c.split(';')[0] })).s, 403); // cliente não se libera
  assert.strictEqual((await call('POST', `/api/clientes/${id}/desbloquear`, {}, EQ)).s, 200);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'lock@x.com', senha: 'Trava#123' })).s, 200);
  // e-mail inexistente: mesma resposta, sem revelar que não há conta
  for (let i = 0; i < 2; i++) assert.strictEqual((await call('POST', '/api/auth/login', { email: 'fantasma@x.com', senha: 'qualquer1!' })).s, 401);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'fantasma@x.com', senha: 'qualquer1!' })).s, 423);
});

test('sessão de 40 minutos: cookie expira, token vencido ou adulterado é recusado e sair revoga', async () => {
  const A = require('../lib/auth'); const c = await cad('sessao@x.com', 'Sessao#123'); const ck = c.c.split(';')[0]; assert.match(c.c, /Max-Age=2400\b/);
  const me = (await call('GET', '/api/me', null, { cookie: ck })).j; assert.ok(me.usuario.sessaoExpiraEm - Date.now() <= 40 * 60e3 && me.usuario.sessaoExpiraEm - Date.now() > 39 * 60e3); assert.strictEqual(me.sessaoMin, 40);
  const id = await cliId('sessao@x.com'); const velho = `${id}.${Date.now() - 1000}.`; const sig = require('crypto').createHmac('sha256', store.secret).update(velho.slice(0, -1)).digest('hex');
  assert.strictEqual((await call('GET', '/api/projetos', null, { cookie: 'pm4=' + velho + sig })).s, 401); // assinado, mas vencido
  const emitido41 = `${id}.${Date.now() + 60e3}`; const forjado = emitido41 + '.' + '0'.repeat(64); assert.strictEqual((await call('GET', '/api/projetos', null, { cookie: 'pm4=' + forjado })).s, 401);
  assert.ok(A.TTL === 40 * 60e3);
  assert.strictEqual((await call('POST', '/api/auth/logout', {}, { cookie: ck })).s, 200);
  assert.strictEqual((await call('GET', '/api/projetos', null, { cookie: ck })).s, 401); // o cookie de antes não volta a funcionar
});

test('o cliente só vê o que foi marcado: atividade nova nasce oculta; registro só da equipe; publicar em massa', async () => {
  const c = await cad('vis@x.com', 'Visao#1234'); const k = { cookie: c.c.split(';')[0] }; const id = await cliId('vis@x.com');
  const p = (await call('POST', '/api/projetos', { nome: 'Visibilidade' }, EQ)).j.projeto; await call('PATCH', '/api/projetos/' + p.id, { clientes: [id] }, EQ);
  const oculta = (await call('POST', `/api/projetos/${p.id}/tarefas`, { nome: 'Rascunho', inicio: '2026-03-02', fim: '2026-03-03' }, EQ)).j.tarefa;
  const aberta = (await call('POST', `/api/projetos/${p.id}/tarefas`, { nome: 'Kickoff', inicio: '2026-03-02', fim: '2026-03-03', interna: false }, EQ)).j.tarefa;
  let v = (await call('GET', '/api/projetos/' + p.id, null, k)).j.projeto; assert.deepStrictEqual(v.tarefas.map(t => t.nome), ['Kickoff']);
  assert.strictEqual((await call('GET', `/api/tarefas/${oculta}/itens`, null, k)).s, 404);
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + aberta, { nome: 'x' }, k)).s, 403);
  // registro e anexo "só equipe" na atividade visível
  await call('POST', `/api/tarefas/${aberta}/itens`, { texto: 'Combinado com o cliente' }, EQ);
  await call('POST', `/api/tarefas/${aberta}/itens`, { texto: 'Cliente é difícil, cuidado', interna: true, arquivo: { nome: 'interno.txt', base64: Buffer.from('segredo').toString('base64') } }, EQ);
  const itC = (await call('GET', `/api/tarefas/${aberta}/itens`, null, k)).j.itens; assert.deepStrictEqual(itC.map(i => i.texto), ['Combinado com o cliente']);
  const itE = (await call('GET', `/api/tarefas/${aberta}/itens`, null, EQ)).j.itens; assert.strictEqual(itE.length, 2); const anexo = itE.find(i => i.interna).arquivo.id;
  assert.strictEqual((await fetch(base + '/api/arquivos/' + anexo, { headers: k })).status, 404);
  assert.ok(!JSON.stringify((await call('GET', `/api/projetos/${p.id}/documentos`, null, k)).j).includes('interno.txt'));
  assert.ok(!JSON.stringify((await call('GET', `/api/projetos/${p.id}/historico`, null, k)).j).includes('Rascunho'));
  assert.ok(!JSON.stringify((await call('GET', '/api/novidades', null, k)).j).includes('difícil'));
  assert.strictEqual((await call('POST', `/api/projetos/${p.id}/publicar`, { visivel: true }, k)).s, 403);
  assert.strictEqual((await call('POST', `/api/projetos/${p.id}/publicar`, { visivel: true }, EQ)).j.alteradas, 1);
  v = (await call('GET', '/api/projetos/' + p.id, null, k)).j.projeto; assert.strictEqual(v.tarefas.length, 2);
  await call('POST', `/api/projetos/${p.id}/publicar`, { visivel: false }, EQ); assert.strictEqual((await call('GET', '/api/projetos/' + p.id, null, k)).j.projeto.tarefas.length, 0);
  // o histórico antigo de uma atividade que voltou a ser oculta também some para o cliente
  assert.ok(!JSON.stringify((await call('GET', `/api/projetos/${p.id}/historico`, null, k)).j).includes('Kickoff'));
});

test('senha provisória: a equipe gera, o cliente é obrigado a trocar antes de usar o portal', async () => {
  const c = await cad('prov@x.com', 'Antiga#123'); const id = await cliId('prov@x.com'); const ck0 = { cookie: c.c.split(';')[0] };
  assert.strictEqual((await call('POST', `/api/clientes/${id}/redefinir-senha`, {}, ck0)).s, 403);
  const r = await call('POST', `/api/clientes/${id}/redefinir-senha`, {}, EQ); assert.strictEqual(r.s, 200); const prov = r.j.senhaProvisoria; assert.strictEqual(require('../lib/auth').validarSenha(prov), null);
  assert.strictEqual((await call('GET', '/api/projetos', null, ck0)).s, 401); // sessão antiga caiu
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'prov@x.com', senha: 'Antiga#123' })).s, 401);
  const l = await call('POST', '/api/auth/login', { email: 'prov@x.com', senha: prov }); assert.strictEqual(l.s, 200); const ck = { cookie: l.c.split(';')[0] };
  assert.strictEqual((await call('GET', '/api/me', null, ck)).j.trocarSenha, true); assert.strictEqual((await call('GET', '/api/projetos', null, ck)).s, 403);
  assert.strictEqual((await call('POST', '/api/eu/senha', { atual: prov, nova: 'fraca' }, ck)).s, 400);
  assert.strictEqual((await call('POST', '/api/eu/senha', { atual: 'errada', nova: 'Nova#Senha1' }, ck)).s, 400);
  const t = await call('POST', '/api/eu/senha', { atual: prov, nova: 'Nova#Senha1' }, ck); assert.strictEqual(t.s, 200); const ck2 = { cookie: t.c.split(';')[0] };
  assert.strictEqual((await call('GET', '/api/projetos', null, ck2)).s, 200); assert.strictEqual((await call('GET', '/api/me', null, ck2)).j.trocarSenha, false);
  assert.strictEqual((await call('POST', '/api/auth/login', { email: 'prov@x.com', senha: 'Nova#Senha1' })).s, 200);
});

test('cabeçalhos de segurança e limite de tentativas por endereço', async () => {
  delete process.env.SEM_LIMITE_IP; let ultimo; for (let i = 0; i < 32; i++) ultimo = (await call('POST', '/api/auth/login', { email: `bot${i}@x.com`, senha: 'x' }, { 'x-forwarded-for': '203.0.113.9' })).s; process.env.SEM_LIMITE_IP = '1'; assert.strictEqual(ultimo, 429);
  const r = await fetch(base + '/api/legal'); for (const h of ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'permissions-policy']) assert.ok(r.headers.get(h), h);
  assert.match(r.headers.get('content-security-policy'), /object-src 'none'/);
});

test('concluir atividade e encadear em sequência', async () => {
  const p = (await call('POST', '/api/projetos', { nome: 'Sequência' }, EQ)).j.projeto;
  const mk = (nome, inicio, fim) => call('POST', `/api/projetos/${p.id}/tarefas`, { nome, inicio, fim, interna: false }, EQ).then(r => r.j.tarefa);
  const a = await mk('Levantamento', '2026-03-02', '2026-03-04'), b = await mk('Configuração', '2026-03-03', '2026-03-06'), c = await mk('Treinamento', '2026-03-03', '2026-03-05');
  assert.strictEqual((await call('POST', `/api/projetos/${p.id}/encadear`, {})).s, 401); // sem login
  const r = await call('POST', `/api/projetos/${p.id}/encadear`, {}, EQ); assert.strictEqual(r.s, 200); assert.strictEqual(r.j.novas, 2);
  const get = async () => new Map((await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.map(t => [t.id, t]));
  let t = await get(); assert.ok(t.get(c).inicio > t.get(a).fim, 'a seguinte só começa depois que a anterior termina'); assert.ok(t.get(b).inicio > t.get(c).fim); // ordem pelas datas: início, depois término
  assert.strictEqual((await call('POST', `/api/projetos/${p.id}/encadear`, {}, EQ)).j.novas, 0); // repetir não duplica
  // concluir: 100% → status concluída
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + a, { progresso: 100 }, EQ)).s, 200); t = await get(); assert.strictEqual(t.get(a).status.codigo, 'concluida'); assert.strictEqual(t.get(a).progresso, 100);
  assert.strictEqual((await call('PATCH', '/api/tarefas/' + a, { progresso: 90 }, EQ)).s, 200); assert.notStrictEqual((await get()).get(a).status.codigo, 'concluida'); // reabrir
  assert.ok((await call('GET', '/api/logs', null, EQ)).j.logs.some(l => l.acao === 'editou_tarefa' && l.motivo === 'atividades encadeadas em sequência'));
  assert.strictEqual((await call('POST', `/api/projetos/${p.id}/encadear`, { ids: [a, a] }, EQ)).s, 400);
});

test('concluir antes do prazo: encerra hoje e adianta só as seguintes coladas que não começaram', async () => {
  const S = require('../lib/schedule'); const hoje = S.hojeSP(), d = n => S.addDays(hoje, n);
  const p = (await call('POST', '/api/projetos', { nome: 'Adianta' }, EQ)).j.projeto;
  const mk = (nome, i, f, deps) => call('POST', `/api/projetos/${p.id}/tarefas`, { nome, inicio: d(i), fim: d(f), interna: false, ...(deps ? { deps } : {}) }, EQ).then(r => r.j.tarefa);
  const a = await mk('A', -1, 4), b = await mk('B', 5, 7), c = await mk('C', 8, 9), x = await mk('X', 5, 6), dd = await mk('D', 20, 21);
  const liga = (id, de, lag = 0) => call('PATCH', '/api/tarefas/' + id, { deps: [{ de, tipo: 'FS', lag }] }, EQ);
  await liga(b, a); await liga(c, b); await liga(x, a); await liga(dd, c, 5); // D tem folga combinada de 5 dias
  await call('PATCH', '/api/tarefas/' + x, { progresso: 30 }, EQ); // X já começou: não deve ser puxada
  const get = async () => new Map((await call('GET', '/api/projetos/' + p.id, null, EQ)).j.projeto.tarefas.map(t => [t.id, t]));
  const antes = await get(); assert.strictEqual(antes.get(b).inicio, d(5)); assert.strictEqual(antes.get(dd).inicio, d(20));
  const r = await call('PATCH', '/api/tarefas/' + a, { progresso: 100, adiantar: true }, EQ); assert.strictEqual(r.s, 200); const t = await get();
  assert.strictEqual(t.get(a).fim, hoje); assert.strictEqual(t.get(a).status.codigo, 'concluida');
  assert.strictEqual(t.get(b).inicio, d(1)); assert.strictEqual(t.get(b).fim, d(3)); // manteve a duração (3 dias) e começa logo depois
  assert.strictEqual(t.get(c).inicio, d(4)); assert.strictEqual(t.get(c).fim, d(5));
  assert.strictEqual(t.get(x).inicio, d(5)); // já em andamento: ficou
  assert.strictEqual(t.get(dd).inicio, d(20)); // folga combinada: ficou
  assert.ok((await call('GET', '/api/logs', null, EQ)).j.logs.some(l => l.acao === 'reagendada_dependencia' && l.detalhe === 'B'));
  // sem “adiantar” só conclui e mantém as datas
  const a2 = await mk('A2', -1, 4), b2 = await mk('B2', 5, 7); await liga(b2, a2); await call('PATCH', '/api/tarefas/' + a2, { progresso: 100 }, EQ); const t2 = await get();
  assert.strictEqual(t2.get(a2).fim, d(4)); assert.strictEqual(t2.get(b2).inicio, d(5));
});
