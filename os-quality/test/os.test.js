'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os_ = require('os');
const { createMock } = require('../testkit/mock'), base = require('../testkit/base');
const { createVibe } = require('../lib/vibe'), { setup } = require('../lib/setup'), { createApp } = require('../server'), { CAMPOS, ETAPAS } = require('../lib/campos'), R = require('../lib/regras');

async function mundo(t, { preparar = true, publico, ia } = {}) {
  const mock = createMock(base()), url = await mock.abrir(), vibe = createVibe({ base: url, key: 'teste' });
  if (preparar) { const r = await setup(vibe, 1078, { aplicar: true }); assert.equal(r.pendente, 0, JSON.stringify(r.plano.filter(p => !p.ok))); }
  const dir = fs.mkdtempSync(path.join(os_.tmpdir(), 'osq-')), app = createApp({ vibe, spa: 1078, dataDir: dir, ...(publico ? { publico } : {}), ...(ia ? { ia } : {}) });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${app.server.address().port}`;
  Object.assign(app.config.dados.perfis, { 7: 'tecnico', 9: 'atendimento', 10: 'administrativo' });
  const api = async (u, met, p, corpo, h = {}) => {
    const r = await fetch(b + p, { method: met, headers: { ...(u ? { 'X-Vibe-User-Id': String(u), 'X-Vibe-User-Name-Encoded': `U${u}`, 'X-Vibe-User-Role': u === 1 ? 'ADMIN' : 'MEMBER' } : {}), 'Content-Type': 'application/json', ...h }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { s: r.status, j: await r.json().catch(() => null), h: r.headers };
  };
  t.after(() => { app.server.close(); app.server.closeAllConnections(); mock.server.close(); mock.server.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { mock, vibe, app, api, dir, et: n => mock.db.etapas.find(e => e.name === n).statusId };
}
let k = 0;
const nova = (x = {}) => ({ chave: `chave-de-teste-${String(++k).padStart(6, '0')}`, contactId: 11, assignedById: 9, campos: { clienteNome: 'João Exemplo', telefone: '+5562999990001', veiculo: 'Hilux 2.8 2019', defeito: 'Falhando <b>& fumaça', prioridade: 'Alta', previsao: '2027-01-10', tecnico: 7, ...x.campos },
  itens: x.itens || [{ tipo: 'Bomba de alta', marca: 'Bosch', modelo: '0445 010 512', serie: 'BA-001' }, ...[1, 2, 3, 4].map(n => ({ tipo: 'Bico injetor', marca: 'Bosch', modelo: '0445 110 682', serie: `BI-00${n}` }))], servicos: x.servicos || [], pecas: x.pecas || [], vendas: x.vendas || [] });

test('setup cria tudo com o tipo certo, é repetível e a simulação não grava', async t => {
  const m = await mundo(t, { preparar: false });
  const sim = await setup(m.vibe, 1078); assert.equal(m.mock.db.campos.length, 0); assert.ok(sim.plano.length > 60);
  await setup(m.vibe, 1078, { aplicar: true });
  assert.equal(m.mock.db.campos.length, CAMPOS.length);
  for (const c of CAMPOS) assert.equal(m.mock.db.campos.find(x => x.fieldName === `UF_CRM_12_${c.code}`).userTypeId, c.tipo);
  for (const e of ETAPAS) assert.equal(m.mock.db.etapas.filter(x => x.name === e.nome).length, 1, e.nome);
  assert.equal((await setup(m.vibe, 1078)).plano.length, 0);
});

test('OS com bomba e 4 bicos: uma OS, número, séries, totais e releitura fiel', async t => {
  const { api, mock } = await mundo(t);
  const r = await api(9, 'POST', '/api/os', nova({ servicos: [{ descricao: 'Teste de bancada', tipo: 'Teste', qtd: 5, valor: 80.1, inicio: '2026-12-28T08:00', fim: '2026-12-28T09:30' }], pecas: [{ descricao: 'Kit reparo', produtoId: 32, qtd: 4, valor: 145.9, desconto: 50 }] }));
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const o = r.j; assert.equal(o.campos.numero, o.id); assert.equal(o.itens.length, 5); assert.equal(o.campos.series.split('\n').length, 5);
  assert.equal(o.campos.totalMao, 400.5); assert.equal(o.campos.totalPecas, 583.6, 'desconto de quem não pode é ignorado'); assert.equal(o.campos.total, 984.1); assert.equal(o.campos.totalHoras, 1.5);
  assert.equal(o.campos.prioridade, 'Alta'); assert.equal(o.campos.previsao, '2027-01-10'); assert.equal(o.campos.defeito, 'Falhando <b>& fumaça');
  assert.equal(o.historico.length, 1); assert.equal(mock.db.itens.size, 1); assert.equal(mock.db.itens.get(1).contactId, 11);
});

test('série obrigatória para bico e bomba, com saída justificada', async t => {
  const { api } = await mundo(t);
  assert.equal((await api(9, 'POST', '/api/os', nova({ itens: [{ tipo: 'Bico injetor' }] }))).s, 400);
  assert.equal((await api(9, 'POST', '/api/os', nova({ itens: [{ tipo: 'Bico injetor', semSerie: true }] }))).s, 400);
  assert.equal((await api(9, 'POST', '/api/os', nova({ itens: [{ tipo: 'Bico injetor', semSerie: true, semSerieMotivo: 'Gravação apagada' }] }))).s, 200);
  assert.equal((await api(9, 'POST', '/api/os', nova({ itens: [{ tipo: 'Outro', descricao: 'Chicote' }] }))).s, 200);
});

test('série repetida é achada em qualquer formato e marca retorno; parecida não conta', async t => {
  const { api } = await mundo(t);
  await api(9, 'POST', '/api/os', nova());
  const a = await api(9, 'GET', '/api/serie?s=bi%20002'); assert.equal(a.j.length, 1); assert.equal(a.j[0].cliente, 'João Exemplo');
  assert.equal((await api(9, 'GET', '/api/serie?s=BI-00')).j.length, 0);
  const b = await api(9, 'POST', '/api/os', nova({ itens: [{ tipo: 'Bico injetor', serie: 'BI002' }] })); assert.equal(b.j.campos.retorno, true);
  assert.equal((await api(9, 'GET', '/api/os?q=0445110682')).j.lista.length, 1); assert.equal((await api(9, 'GET', '/api/os?q=hilux')).j.lista.length, 2);
});

test('repetir a criação após queda de rede não duplica', async t => {
  const { api, mock } = await mundo(t), b = nova(); let n = 0;
  mock.falhaDepois = (met, p) => met === 'POST' && p === '/v1/items/1078' && !n++;
  assert.equal((await api(9, 'POST', '/api/os', b)).s, 502);
  const r = await api(9, 'POST', '/api/os', b); assert.equal(r.s, 200); assert.equal(r.j.campos.numero, 1); assert.equal(mock.db.itens.size, 1);
  assert.equal(r.j.historico.length, 1);
});

test('permissões: técnico não mexe em cabeçalho, valores nem peças; laudo é dele', async t => {
  const { api } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova({ servicos: [{ descricao: 'Reparo', qtd: 1, valor: 300 }] }))).j;
  const itens = o.itens.map(i => ({ ...i, serie: 'TROCADA', resultado: 'Aprovado' }));
  const r = await api(7, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { clienteNome: 'X', laudo: 'ok', desconto: 100, sinal: 9 }, itens: itens.slice(0, 2), servicos: [{ ...o.servicos[0], valor: 1 }, { descricao: 'Limpeza', valor: 999 }], pecas: [{ descricao: 'z', avulsaMotivo: 'abc' }] });
  assert.equal(r.s, 200, JSON.stringify(r.j)); const n = r.j;
  assert.equal(n.campos.clienteNome, 'João Exemplo'); assert.equal(n.campos.laudo, 'ok'); assert.equal(n.campos.desconto, 0); assert.equal(n.campos.sinal, 0);
  assert.equal(n.itens.length, 5); assert.equal(n.itens[0].serie, 'BA-001'); assert.equal(n.itens[0].resultado, 'Aprovado'); assert.equal(n.itens[4].resultado, '');
  assert.equal(n.campos.totalMao, 300); assert.equal(n.pecas.length, 0);
  assert.equal((await api(7, 'POST', '/api/os', nova())).s, 403); assert.equal((await api(7, 'PUT', `/api/os/${o.id}`, { servicos: [] })).s, 403);
  assert.equal((await api(55, 'PUT', `/api/os/${o.id}`, {})).s, 403); assert.equal((await api(55, 'GET', '/api/os')).s, 200);
  assert.equal((await api(9, 'PUT', '/api/config', { perfis: { 9: 'admin' } })).s, 403); assert.equal((await api(9, 'POST', '/api/setup', { aplicar: true })).s, 403);
  assert.equal((await api(null, 'GET', '/api/os')).s, 401); assert.equal((await api('share:1', 'GET', '/api/os')).s, 401);
  assert.equal((await api(1, 'PUT', '/api/config', {}, { 'Sec-Fetch-Site': 'cross-site' })).s, 403);
});

test('edição simultânea é recusada em vez de sobrescrever', async t => {
  const { api } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j;
  assert.equal((await api(9, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { veiculo: 'Amarok' } })).s, 200);
  assert.equal((await api(1, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { veiculo: 'S10' } })).s, 409);
});

test('status: pronto grava data e tarefa, entrega calcula garantia, cancelar exige admin e motivo', async t => {
  const { api, mock, et } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j;
  const p = await api(7, 'POST', `/api/os/${o.id}/status`, { stageId: et('Pronto — cliente avisado') }); assert.equal(p.s, 200, JSON.stringify(p.j)); assert.ok(p.j.campos.pronto); assert.equal(p.j.historico.at(-1).por, 'U7');
  assert.equal(mock.db.tarefas.length, 1); assert.equal(mock.db.tarefas[0].responsibleId, 9); assert.deepEqual(mock.db.tarefas[0].ufCrmTask, ['T436_1']);
  const e = (await api(9, 'POST', `/api/os/${o.id}/status`, { stageId: et('Entregue / Encerrado') })).j; assert.equal(e.campos.garantiaAte, R.somaDias(e.campos.saida.slice(0, 10), 90));
  const c = et('Cancelada'); assert.equal((await api(9, 'POST', `/api/os/${o.id}/status`, { stageId: c, motivo: 'duplicada' })).s, 403); assert.equal((await api(1, 'POST', `/api/os/${o.id}/status`, { stageId: c })).s, 400);
  assert.equal((await api(1, 'POST', `/api/os/${o.id}/status`, { stageId: c, motivo: 'Aberta em duplicidade' })).j.campos.motivoCancel, 'Aberta em duplicidade');
  assert.equal((await api(1, 'PUT', `/api/os/${o.id}`, { campos: {} })).s, 409);
});

test('ronda acerta card movido no kanban e avisa parada uma única vez', async t => {
  const { api, mock, app, et } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j, it = mock.db.itens.get(o.id);
  it.stageId = et('Em produção'); it.movedTime = new Date(Date.now() - 5 * 864e5).toISOString();
  assert.deepEqual(await app.os.ronda(), { acertadas: 1, avisos: 0 }); assert.deepEqual(await app.os.ronda(), { acertadas: 0, avisos: 1 }); assert.deepEqual(await app.os.ronda(), { acertadas: 0, avisos: 0 });
  assert.equal(mock.db.notif[0].userId, 9); assert.match((await api(9, 'GET', `/api/os/${o.id}`)).j.historico.at(-1).por, /Kanban/);
});

test('fotos: acumula sem perder as anteriores e serve pelo tipo real', async t => {
  const { api } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j, png = Buffer.from('\x89PNG\r\n\x1a\nxxxx', 'latin1').toString('base64');
  for (let i = 1; i <= 3; i++) assert.equal((await api(7, 'POST', `/api/os/${o.id}/arquivo/fotosEntrada`, { nome: `f${i}.png`, base64: png })).j.arquivos.fotosEntrada.length, i);
  const a = (await api(9, 'GET', `/api/os/${o.id}`)).j.arquivos.fotosEntrada[0].id; assert.equal((await api(9, 'GET', `/api/os/${o.id}/arquivo/fotosEntrada/${a}`)).h.get('content-type'), 'image/png');
  const h = await api(7, 'POST', `/api/os/${o.id}/arquivo/fotosProcesso`, { nome: 'x.png', base64: Buffer.from('<script>').toString('base64') }); assert.equal((await api(9, 'GET', `/api/os/${o.id}/arquivo/fotosProcesso/${h.j.arquivos.fotosProcesso[0].id}`)).h.get('content-type'), 'application/octet-stream');
  assert.equal((await api(7, 'POST', `/api/os/${o.id}/arquivo/fotosEntrada`, { nome: 'x.html', base64: png })).s, 400);
});

test('dados internos danificados não são sobrescritos', async t => {
  const { api, mock } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j;
  mock.db.itens.get(o.id)[mock.camel('UF_CRM_12_OSQ_J_ITENS')] = '[{"cortado'; assert.equal((await api(9, 'PUT', `/api/os/${o.id}`, { campos: { veiculo: 'x' } })).s, 409);
});

test('tarefa para o laboratório, orçamento, relatórios e etapa renomeada', async t => {
  const { api, mock, et } = await mundo(t), o = (await api(10, 'POST', '/api/os', nova({ vendas: [{ descricao: 'Bico novo', produtoId: 31, serie: 'NV-1', valor: 1890, casco: true, cascoSerie: 'BI-001' }] }))).j;
  const tf = await api(9, 'POST', `/api/os/${o.id}/tarefa`, { responsavel: 7, titulo: 'Testar bicos', prazo: '2027-01-05T17:00' }); assert.equal(tf.s, 200, JSON.stringify(tf.j)); assert.equal(mock.db.tarefas[0].deadline, '2027-01-05T17:00:00-03:00');
  assert.equal((await api(9, 'POST', `/api/os/${o.id}/tarefa`, { responsavel: 999, titulo: 'Testar bicos' })).s, 400);
  assert.equal((await api(9, 'PUT', `/api/os/${o.id}`, { campos: { orcAprovado: true } })).s, 400); assert.ok((await api(9, 'PUT', `/api/os/${o.id}`, { campos: { orcAprovado: true, orcPor: 'João' } })).j.campos.orcData);
  const hoje = new Date(Date.now() - 108e5).toISOString().slice(0, 10), rel = (await api(1, 'GET', `/api/relatorios?de=${hoje}&ate=${hoje}`)).j; assert.equal(rel.vendas[0].series[0], 'NV-1'); assert.equal((await api(9, 'GET', `/api/relatorios?de=${hoje}&ate=${hoje}`)).s, 403);
  assert.equal((await api(9, 'GET', '/api/serie?s=NV-1')).j[0].vendida, true);
  mock.db.etapas.find(e => /PRONTO$/.test(e.statusId)).name = 'Liberada'; await api(1, 'POST', '/api/setup', {});
  assert.ok((await api(9, 'POST', `/api/os/${o.id}/status`, { stageId: et('Liberada') })).j.campos.pronto);
});

test('SPA não preparado responde com orientação', async t => { const { api } = await mundo(t, { preparar: false }); assert.equal((await api(1, 'GET', '/api/os')).s, 503); assert.ok((await api(1, 'GET', '/api/inicio')).j.faltam > 0); });

test('listas internas sumidas bloqueiam a edição em vez de virar OS sem itens', async t => {
  const { api, mock } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j;
  assert.equal(o.itens.length, 5);
  mock.db.itens.get(o.id)[mock.camel('UF_CRM_12_OSQ_J_ITENS')] = '';
  assert.equal((await api(9, 'GET', `/api/os/${o.id}`)).s, 409);
  assert.equal((await api(9, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { obsGerais: 'x' } })).s, 409);
});

test('numeração própria: sem buracos, sem repetir em aberturas simultâneas e com início configurável', async t => {
  const { api } = await mundo(t);
  const rs = await Promise.all([1, 2, 3].map(() => api(9, 'POST', '/api/os', nova())));
  assert.deepEqual(rs.map(r => r.j.campos.numero).sort(), [1, 2, 3]); assert.ok(rs.some(r => r.j.id !== r.j.campos.numero));
  assert.equal((await api(1, 'PUT', '/api/config', { proximaOs: 3 })).s, 400);
  assert.equal((await api(1, 'PUT', '/api/config', { proximaOs: 5000 })).s, 200);
  assert.equal((await api(9, 'POST', '/api/os', nova())).j.campos.numero, 5000);
  assert.equal((await api(1, 'GET', '/api/config')).j.proximaOs, 5001);
});
test('produto é achado por parte do nome', async t => {
  const { api } = await mundo(t), r = await api(9, 'GET', '/api/produtos?q=reparo');
  assert.equal(r.j.length, 1); assert.equal(r.j[0].preco, 145.9);
});

test('CRM: busca por telefone parcial, CNPJ e e-mail; a própria empresa não aparece', async t => {
  const { api } = await mundo(t), b = async q => (await api(9, 'GET', `/api/clientes?q=${encodeURIComponent(q)}`)).j.map(x => x.tipo + x.id);
  assert.deepEqual(await b('(62) 98888-7777'), ['contact13']); assert.deepEqual(await b('88887777'), ['contact13']);
  assert.deepEqual(await b('12345678000190'), ['company21']); assert.deepEqual(await b('frota@exemplo.com'), ['company21']);
  assert.deepEqual(await b('João Exemplo'), ['contact11']); assert.deepEqual(await b('quality'), []);
});
test('CRM: empresa traz CNPJ, endereço e contato; contato traz a empresa', async t => {
  const { api } = await mundo(t), e = (await api(9, 'GET', '/api/clientes/company/21')).j;
  assert.deepEqual([e.cpfCnpj, e.endCep, e.endRua, e.endNumero, e.endCidade, e.endUf], ['12.345.678/0001-90', '01310-100', 'Av. Modelo', '500', 'Goiânia', 'GO']);
  assert.deepEqual([e.companyId, e.contactId, e.contatoResp], [21, 13, 'CARLOS FROTA']);
  const c = (await api(9, 'GET', '/api/clientes/contact/13')).j;
  assert.deepEqual([c.nome, c.companyId, c.empresaNome, c.cpfCnpj], ['CARLOS FROTA', 21, 'Transportadora Exemplo Ltda', '12.345.678/0001-90']);
});
test('CRM: salvar vincula ao cadastro existente, cadastra o novo uma vez só e nunca chuta', async t => {
  const { api, vibe } = await mundo(t), abre = c => api(9, 'POST', '/api/os', { ...nova({ campos: c }), contactId: 0 });
  assert.equal((await abre({ clienteNome: 'joao exemplo', telefone: '62 99999-0001' })).j.contactId, 11);
  assert.equal((await abre({ clienteNome: 'Transp', cpfCnpj: '12345678000190', telefone: '' })).j.companyId, 21);
  const outro = (await abre({ clienteNome: 'Pedro Silva', telefone: '62999990001' })).j; assert.equal(outro.contactId, 0); assert.match(outro.aviso, /João Exemplo/);
  const [a, b] = await Promise.all([1, 2].map(() => abre({ clienteNome: 'Ana Nova', telefone: '(62) 97777-1234' })));
  assert.ok(a.j.contactId >= 100); assert.equal(a.j.contactId, b.j.contactId);
  const emp = (await abre({ clienteNome: 'Nova Frota Ltda', cpfCnpj: '98.765.432/0001-10', telefone: '6233445566', endCep: '01310-100', endUf: 'SP', endCidade: 'São Paulo' })).j;
  const d = (await vibe.get(`/v1/companies/${emp.companyId}`)).data; assert.deepEqual([d.ufCrm_101, d.ufCrm_102, String(d.ufCrm_107), d.phone], ['98.765.432/0001-10', 1310100, '1', '+556233445566']);
  const sem = (await api(9, 'POST', '/api/os', { ...nova({ campos: { clienteNome: 'Fulano', telefone: '62911112222' } }), contactId: 0, semCrm: true })).j; assert.equal(sem.contactId, 0); assert.equal(sem.aviso, '');
});
test('CRM fora do ar não impede abrir a OS', async t => {
  const { api, mock } = await mundo(t); mock.falha = (m, p) => p.startsWith('/v1/contacts');
  const r = await api(9, 'POST', '/api/os', { ...nova({ campos: { telefone: '62911113333' } }), contactId: 0 });
  assert.equal(r.s, 200); assert.equal(r.j.contactId, 0); assert.match(r.j.aviso, /falhou/);
});

const { createPublico, cnpjValido } = require('../lib/publico');
test('CNPJ e CEP: valida antes de consultar, normaliza e trata falha', async t => {
  assert.ok(cnpjValido('00000000000191')); assert.ok(cnpjValido('12ABC34501DE35')); assert.ok(!cnpjValido('00000000000192')); assert.ok(!cnpjValido('11111111111111'));
  const urls = [], resp = {}; const publico = createPublico({ buscar: async (u, op) => { urls.push(u); assert.ok(op.headers['User-Agent']); if (resp.cai) throw new Error('x'); return u.includes('viacep') ? { ok: true, status: 200, json: async () => (u.includes('99999999') ? { erro: 'true' } : { logradouro: 'Avenida Paulista', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP' }) } : { ok: true, status: 200, json: async () => ({ razao_social: 'BANCO X SA', descricao_situacao_cadastral: 'BAIXADA', descricao_tipo_de_logradouro: 'RUA', logradouro: 'SAO JOAO DA BARRA', numero: '10', bairro: 'ASA NORTE', municipio: 'BRASILIA', uf: 'DF', cep: '70040912' }) }; } });
  const { api } = await mundo(t, { publico });
  assert.equal((await api(9, 'GET', '/api/cnpj?n=00.000.000/0001-92')).s, 400); assert.equal(urls.length, 0);
  const c = (await api(9, 'GET', '/api/cnpj?n=00.000.000/0001-91')).j; assert.deepEqual([c.clienteNome, c.endRua, c.endCep, c.situacao], ['BANCO X SA', 'Rua Sao Joao da Barra', '70040-912', 'BAIXADA']);
  assert.equal((await api(9, 'GET', '/api/cep?n=01310-100')).j.endCidade, 'São Paulo'); assert.equal((await api(9, 'GET', '/api/cep?n=99999999')).s, 404);
  assert.equal((await api(55, 'GET', '/api/cep?n=01310100')).s, 403);
  resp.cai = true; assert.equal((await api(9, 'GET', '/api/cep?n=20040002')).s, 502);
});
test('automações: desligadas não fazem nada; ligadas criam uma tarefa por técnico e autorizam sem voltar status', async t => {
  const { api, mock, et } = await mundo(t), tar = () => mock.db.tarefas.filter(x => /^osq-tec/.test(x.xmlId || ''));
  await api(9, 'POST', '/api/os', nova()); assert.equal(tar().length, 0);
  assert.equal((await api(1, 'PUT', '/api/config', { tarefaTecnico: true, autoAutorizar: true })).s, 200);
  let o = (await api(9, 'POST', '/api/os', nova())).j; assert.equal(tar().length, 1); assert.equal(tar()[0].responsibleId, 7); assert.match(o.aviso, /Matheus/);
  o = (await api(1, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { obsGerais: 'x' } })).j; assert.equal(tar().length, 1);
  o = (await api(1, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { tecnico: 8 } })).j; assert.equal(tar().length, 2);
  o = (await api(1, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { tecnico: 7 } })).j; assert.equal(tar().length, 2);
  o = (await api(1, 'PUT', `/api/os/${o.id}`, { versao: o.versao, campos: { orcAprovado: true, orcPor: 'Cliente' } })).j; assert.equal(o.stageId, et('Autorizado')); assert.match(o.aviso, /Autorizado/);
  let p = (await api(9, 'POST', '/api/os', nova())).j; p = (await api(1, 'POST', `/api/os/${p.id}/status`, { stageId: et('Em produção') })).j;
  p = (await api(1, 'PUT', `/api/os/${p.id}`, { versao: p.versao, campos: { orcAprovado: true, orcPor: 'Cliente' } })).j; assert.equal(p.stageId, et('Em produção'));
  mock.falha = (m, x) => m === 'POST' && x === '/v1/tasks'; const f = await api(9, 'POST', '/api/os', nova()); assert.equal(f.s, 200); assert.match(f.j.aviso, /^OS salva/);
});

test('IA: chave própria, permissões, nada inventado e sem dados pessoais no laudo', async t => {
  const { createIa } = require('../lib/ia'); let resp = {}, st = 200; const idas = [];
  const ia = createIa({ base: 'http://ia', key: 'so-ia', buscar: async (u, o) => { idas.push([u, o]); return { ok: st === 200, status: st, json: async () => st === 200 ? { choices: [{ message: { content: JSON.stringify(resp) } }], text: 'olá' } : { error: { code: 'x' } } }; } });
  const { api, app } = await mundo(t, { ia });
  const cria = await api(9, 'POST', '/api/os', { chave: 'teste-ia-0001-aaaa', semCrm: true, campos: { clienteNome: 'Fulano Secreto', telefone: '62999990000', cpfCnpj: '529.982.247-25', veiculo: 'Hilux' }, itens: [{ tipo: 'Bico injetor', serie: 'AB1', laudo: 'retorno 85' }] });
  const id = (cria.j || cria.corpo || cria.body || cria).id; assert.ok(id);
  const st_ = r => r.status ?? r.s, cp = r => r.j || r.corpo || r.body || r;
  resp = { cliente: 'Ana', telefone: '11 91234-5678', documento: '', email: 'ana@inventado.com', quemAutoriza: '', veiculo: 'S10', defeito: 'falha', acessorios: '', observacoes: '', prioridade: 'Absurda', previsao: '2020-01-01', itens: [{ tipo: 'Bico injetor', quantidade: 3, marca: 'Bosch', modelo: '0445 999', series: ['ZX9', 'INVENTADA'], descricao: '' }, { tipo: 'Foguete', quantidade: 1, series: [] }] };
  const p = cp(await api(9, 'POST', '/api/ia/pedido', { texto: 'Ana deixou 3 bicos Bosch da S10, série ZX-9, falhando' }));
  assert.deepEqual([p.campos.clienteNome, p.campos.telefone, p.campos.email, p.campos.prioridade, p.campos.previsao], ['Ana', '', '', '', '']);
  assert.deepEqual(p.itens.map(i => [i.serie, i.modelo]), [['ZX9', ''], ['', ''], ['', '']]);
  assert.ok(idas.every(([, o]) => o.headers['X-Api-Key'] === 'so-ia'));
  resp = { laudo: 'Retorno de 85 e pressão de 1600.', recomendacao: '' };
  const l = cp(await api(1, 'POST', '/api/ia/laudo', { id })); assert.deepEqual(l.conferir, ['1600']);
  assert.ok(!/Secreto|99999|529/.test(idas.at(-1)[1].body));
  const n = idas.length;
  assert.equal(st_(await api(30, 'POST', '/api/ia/pedido', { texto: 'qualquer texto longo' })), 403);
  assert.equal(st_(await api(9, 'POST', '/api/ia/laudo', { id })), 403);
  app.config.dados.ia = false; assert.equal(st_(await api(9, 'POST', '/api/ia/pedido', { texto: 'qualquer texto longo' })), 503); app.config.dados.ia = true;
  assert.equal(idas.length, n);
  st = 402; assert.equal(st_(await api(9, 'POST', '/api/ia/pedido', { texto: 'qualquer texto longo' })), 503);
  for (let i = 0; i < 60; i++) try { ia.freio(77); } catch { assert.fail(); } assert.throws(() => ia.freio(77), /muitas vezes/);
});
