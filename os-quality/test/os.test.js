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
  Object.assign(app.config.dados.perfis, { 7: 'tecnico', 9: 'atendimento', 10: 'administrativo', 30: 'leitura' });
  const api = async (u, met, p, corpo, h = {}) => {
    const r = await fetch(b + p, { method: met, headers: { ...(u ? { 'X-Vibe-User-Id': String(u), 'X-Vibe-User-Name-Encoded': `U${u}`, 'X-Vibe-User-Role': u === 1 ? 'ADMIN' : 'MEMBER' } : {}), 'Content-Type': 'application/json', ...h }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { s: r.status, j: await r.json().catch(() => null), h: r.headers };
  };
  t.after(() => { app.server.close(); app.server.closeAllConnections(); mock.server.close(); mock.server.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { mock, vibe, app, api, dir, et: n => mock.db.etapas.find(e => e.name === n).statusId };
}
let k = 0;
const nova = (x = {}) => ({ chave: `chave-de-teste-${String(++k).padStart(6, '0')}`, contactId: 11, assignedById: 9, campos: { clienteNome: 'João Exemplo', telefone: '+5562999990001', veiculo: 'Hilux 2.8 2019', defeito: 'Falhando <b>& fumaça', prioridade: 'Alta', previsao: '2037-01-12', tecnico: 7, ...x.campos },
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
  assert.equal(o.campos.prioridade, 'Alta'); assert.equal(o.campos.previsao, '2037-01-12'); assert.equal(o.campos.defeito, 'Falhando <b>& fumaça');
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
  assert.equal(r.s, 200, JSON.stringify(r.j)); const n = (await api(1, 'GET', `/api/os/${o.id}`)).j;   // o técnico não recebe valores: confere pelo administrador
  assert.equal(n.campos.clienteNome, 'João Exemplo'); assert.equal(n.campos.laudo, 'ok'); assert.equal(n.campos.desconto, 0); assert.equal(n.campos.sinal, 0);
  assert.equal(n.itens.length, 5); assert.equal(n.itens[0].serie, 'BA-001'); assert.equal(n.itens[0].resultado, 'Aprovado'); assert.equal(n.itens[4].resultado, '');
  assert.equal(n.campos.totalMao, 300); assert.equal(n.pecas.length, 0);
  assert.equal((await api(7, 'POST', '/api/os', nova())).s, 403); assert.equal((await api(7, 'PUT', `/api/os/${o.id}`, { servicos: [] })).s, 403);
  assert.equal((await api(55, 'PUT', `/api/os/${o.id}`, {})).s, 403); assert.equal((await api(55, 'GET', '/api/os')).s, 403); assert.equal((await api(30, 'PUT', `/api/os/${o.id}`, {})).s, 403); assert.equal((await api(30, 'GET', '/api/os')).s, 200);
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
  const p = await api(7, 'POST', `/api/os/${o.id}/status`, { stageId: et('Pronto para retirada') }); assert.equal(p.s, 200, JSON.stringify(p.j)); assert.ok(p.j.campos.pronto); assert.equal(p.j.historico.at(-1).por, 'U7');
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

// IA de mentira: devolve o que o teste mandar, por nome do esquema.
const iaFalsa = (resp, idas = []) => require('../lib/ia').createIa({ base: 'http://ia', key: 'so-ia', buscar: async (u, o) => { const b = typeof o.body === 'string' ? JSON.parse(o.body) : {}; idas.push(b); const v = resp[b.response_format?.json_schema.name]; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(v) } }], text: 'fala do cliente' }) }; } });

test('WhatsApp: só o canal da Quality, só arquivo da conversa, envio único e com permissão', async t => {
  const { api, mock } = await mundo(t, { ia: iaFalsa({}) }), z = mock.db.zap; mock.vaza = true;
  z.arquivos.push({ id: 51, chatId: 901, name: 'a.mpga', type: 'file', extension: 'mpga', size: 9, buf: Buffer.from('ID3abcdefghijkl') }, { id: 99, chatId: 903, name: 'x.pdf', extension: 'pdf', size: 9, buf: Buffer.from('%PDF') });
  z.diz(901, 500, '[b]Oi[/b] [URL=http://a.b]site[/URL]'); z.diz(901, 0, 'sistema'); z.diz(901, 500, '', 51); z.diz(903, 500, 'segredo de outra empresa');
  const l = await api(9, 'GET', '/api/conversas'); assert.equal(l.s, 200); assert.deepEqual(l.j.lista.map(x => x.chatId), [901, 902]); assert.equal(l.j.lista[0].nome, 'João Exemplo'); assert.equal(l.j.lista[0].espera, true);
  assert.equal((await api(7, 'GET', '/api/conversas')).s, 403); assert.equal((await api(30, 'GET', '/api/conversas/901')).s, 403);
  assert.equal((await api(9, 'GET', '/api/conversas/903')).s, 404); assert.equal((await api(9, 'GET', '/api/conversas/901/arquivo/99')).s, 404); assert.equal((await api(7, 'GET', '/api/conversas/901/arquivo/51')).s, 403);
  const a = await api(9, 'GET', '/api/conversas/901/arquivo/51'); assert.equal(a.s, 200); assert.equal(a.h.get('content-type'), 'audio/mpeg');
  const m = (await api(9, 'GET', '/api/conversas/901')).j.mensagens; assert.deepEqual(m.map(x => x.texto), ['Oi site', '']);
  const b = { texto: 'Olá', chave: 'chave-unica-de-envio-1' }; await Promise.all([api(9, 'POST', '/api/conversas/901', b), api(9, 'POST', '/api/conversas/901', b)]);
  assert.equal(z.msgs.filter(x => x.authorId === 9 && x.text === 'Olá').length, 1);
  assert.equal((await api(7, 'POST', '/api/conversas/901', { ...b, chave: 'chave-unica-de-envio-2' })).s, 403); assert.equal((await api(9, 'POST', '/api/conversas/903', { ...b, chave: 'chave-unica-de-envio-3' })).s, 404);
  mock.falhaDepois = (x, p) => p === '/v1/openlines/crm/messages'; const c = { texto: 'Dois', chave: 'chave-unica-de-envio-4' };
  assert.equal((await api(9, 'POST', '/api/conversas/901', c)).s, 502); assert.equal((await api(9, 'POST', '/api/conversas/901', c)).s, 502); assert.equal(z.msgs.filter(x => x.text === 'Dois').length, 1);
});

test('conversa vira rascunho e resposta do cliente só vale com a frase dele', async t => {
  const resp = { os: { cliente: 'Nome Ouvido Errado', telefone: '', documento: '', email: '', quemAutoriza: '', veiculo: 'S10', defeito: 'falha', acessorios: '', observacoes: '', prioridade: '', previsao: '', itens: [{ tipo: 'Outro', quantidade: 2, marca: '', modelo: '', series: [], descricao: 'bicos injetores' }] }, resposta: { decisao: 'autorizou', trecho: 'pode fazer' } };
  const { api, mock, app, et } = await mundo(t, { ia: iaFalsa(resp) }), z = mock.db.zap; z.diz(901, 500, 'S10 falha, 2 bicos injetores');
  const r = (await api(9, 'POST', '/api/conversas/901/rascunho')).j; assert.equal(r.campos.clienteNome, 'João Exemplo'); assert.equal(r.campos.telefone, '(62) 99999-0001'); assert.equal(r.contactId, 11); assert.deepEqual(r.itens.map(i => i.tipo), ['Bico injetor', 'Bico injetor']);
  const o = (await api(9, 'POST', '/api/os', nova())).j; await api(9, 'POST', `/api/os/${o.id}/status`, { stageId: et('Aguardando autorização do cliente') });
  z.diz(901, 500, 'quanto tempo demora?'); assert.equal((await api(9, 'GET', `/api/os/${o.id}/conversa`)).j.resposta.decisao, 'dúvida');
  z.diz(901, 500, 'Pode fazer, obrigado'); const c = (await api(9, 'GET', `/api/os/${o.id}/conversa`)).j; assert.deepEqual([c.resposta.decisao, c.resposta.trecho], ['autorizou', 'pode fazer']);
  assert.equal((await api(9, 'GET', `/api/os/${o.id}`)).j.campos.orcAprovado, false);
  const n = mock.db.notas?.length ?? 0; assert.equal((await app.as.ronda()).respostas, 1); assert.equal((await app.as.ronda()).respostas, 0);
});

test('bancada e orçamento: item certo, preço só da tabela', async t => {
  const resp = {}, { api, app } = await mundo(t, { ia: iaFalsa(resp) }), o = (await api(9, 'POST', '/api/os', nova())).j;
  resp.teste = { itens: [{ item: 2, resultado: 'Reprovado', observacao: 'retorno alto', medidas: [{ nome: 'Retorno', valor: '85 ml', faixa: '' }, { nome: 'Pressão', valor: '1600 bar', faixa: '' }] }, { item: 99, resultado: 'Aprovado', observacao: '', medidas: [] }] };
  const r = (await api(1, 'POST', '/api/ia/teste', { id: o.id, texto: 'bico 1 ruim, retorno 85' })).j; assert.deepEqual(r.itens.map(i => [i.id, i.resultado]), [[o.itens[1].id, 'Reprovado']]); assert.deepEqual(r.conferir, ['1600']); assert.match(r.valoresMedidos, /BI-001/);
  assert.equal((await api(9, 'POST', '/api/ia/teste', { id: o.id, texto: 'bico 1 ruim' })).s, 403);
  assert.equal((await api(9, 'POST', '/api/ia/orcamento', { id: o.id })).s, 400);
  assert.equal((await api(9, 'PUT', '/api/precos', { precos: [] })).s, 403); assert.equal((await api(1, 'PUT', '/api/precos', { precos: [{ nome: 'x', valor: -1 }] })).s, 400);
  assert.equal((await api(1, 'PUT', '/api/precos', { precos: [{ tipo: 'servico', nome: 'Reparo de bico', valor: 350 }, { tipo: 'peca', nome: 'Kit', valor: 95.5 }] })).s, 200);
  resp.orcamento = { linhas: [{ preco: 1, item: 2, quantidade: 1, valor: 1 }, { preco: 2, item: 2, quantidade: 1 }, { preco: 2, item: 3, quantidade: 1 }, { preco: 77, item: 1, quantidade: 1 }], semPreco: ['Válvula'] };
  const q = (await api(9, 'POST', '/api/ia/orcamento', { id: o.id })).j; assert.deepEqual(q.servicos.map(s => [s.descricao, s.valor, s.itemId]), [['Reparo de bico', 350, o.itens[1].id]]); assert.deepEqual(q.pecas.map(p => [p.qtd, p.valor]), [[2, 95.5]]);
  assert.equal((await api(9, 'PUT', `/api/os/${o.id}`, { versao: o.versao, servicos: q.servicos, pecas: q.pecas })).j.campos.total, 541);
  const pl = (await api(1, 'POST', '/api/precos/ler', { texto: 'Descrição\tPreço\nTeste de bico\t80,00\nVálvula Bosch\tF00VC01359\tpeça\t1.250,90\nReparo bomba CP3 - R$ 1.200\nLimpeza 120\nBico 0445110682\nKit reparo 2 vias R$ 95,5 un' })).j;
  assert.deepEqual(pl.linhas.map(l => [l.tipo, l.nome, l.codigo, l.valor, l.para]), [['servico', 'Teste de bico', '', 80, 'Bico injetor'], ['peca', 'Válvula Bosch', 'F00VC01359', 1250.9, ''], ['servico', 'Reparo bomba CP3', '', 1200, 'Bomba de alta'], ['servico', 'Limpeza', '', 120, ''], ['peca', 'Kit reparo 2 vias un', '', 95.5, '']]); assert.deepEqual(pl.fora, ['Bico 0445110682']);
});

test('gestão: sugestão pela fila, consulta calculada e resumo uma vez por dia', async t => {
  const resp = {}, { api, app, mock } = await mundo(t, { ia: iaFalsa(resp) }), cfg = app.config.dados;
  assert.equal((await api(9, 'POST', '/api/sugestao', { itens: 2 })).s, 400); cfg.tecnicos = [7, 8];
  const o = (await api(9, 'POST', '/api/os', nova({ campos: { entrada: '2026-01-02T08:00', previsao: '2026-01-05' } }))).j;
  const s = (await api(9, 'POST', '/api/sugestao', { itens: 2, prioridade: 'Normal' })).j; assert.equal(s.tecnico, 8); assert.ok(new Date(`${s.previsao}T12:00Z`).getUTCDay() % 6);
  const its = o.itens.map((i, k) => ({ ...i, resultado: k < 3 ? 'Reprovado' : 'Aprovado' })); await api(1, 'PUT', `/api/os/${o.id}`, { versao: o.versao, itens: its });
  resp.consulta = { assunto: 'ordens de serviço', medida: 'itens', situacao: 'todas', cliente: 'joao', veiculo: '', serie: '', tecnico: '', status: '', tipoItem: 'Bico injetor', marca: '', resultado: 'Reprovado', data: 'entrada', de: '', ate: '', agrupar: 'técnico' };
  const c = (await api(7, 'POST', '/api/ia/pergunta', { texto: 'quantos bicos do João reprovaram?' })).j; assert.equal(c.valor, 2); assert.equal((await api(7, 'POST', '/api/ia/pergunta', { texto: 'quantos bicos passaram?' })).j.valor, 4); assert.deepEqual(c.grupos, [{ nome: 'Matheus', valor: 2 }]);
  resp.consulta.assunto = 'outro'; assert.equal((await api(7, 'POST', '/api/ia/pergunta', { texto: 'qual a capital?' })).s, 400);
  resp.prioridades = { prioridades: [{ os: o.campos.numero, acao: 'Ligar para o cliente' }, { os: 555, acao: 'Inventada' }] };
  const r = (await api(7, 'GET', '/api/resumo')).j; assert.equal(r.atrasadas.length, 1); assert.deepEqual(r.prioridades.map(p => p.acao), ['Ligar para o cliente']);
  assert.match(app.as.textoResumo(r, i => `http://x/${i}`), /1 em aberto, 1 atrasada/); assert.equal((await api(30, 'GET', '/api/resumo')).s, 403);
  Object.assign(cfg, { resumoAtivo: true, resumoPara: [1], resumoHora: '00:00' }); const util = new Date(Date.now() - 108e5).getUTCDay() % 6 ? 1 : 0;
  assert.equal((await app.as.ronda()).resumos, util); assert.equal((await app.as.ronda()).resumos, 0);
});

test('auditoria: reabertura, garantia por item, aprovação, pendências, privacidade e conversa antiga', async t => {
  const { api, mock, et } = await mundo(t), cod = async (id, n, x = {}) => (await api(1, 'POST', `/api/os/${id}/status`, { stageId: et(n), ...x })).j;
  const its = nova().itens; its[0] = { ...its[0], garantiaDias: 10 }; const o = (await api(1, 'POST', '/api/os', nova({ itens: its }))).j, s0 = o.itens[0].serie, s1 = o.itens[1].serie;
  let r = await cod(o.id, 'Entregue / Encerrado', { conferir: true }); assert.ok(r.pendencias.some(p => /resultado/.test(p)) && r.pendencias.some(p => /laudo/.test(p))); assert.equal((await api(1, 'GET', `/api/os/${o.id}`)).j.stageId, o.stageId);
  await cod(o.id, 'Pronto para retirada'); r = await cod(o.id, 'Entregue / Encerrado'); assert.ok(r.campos.saida && r.campos.pronto);
  const g = async s => (await api(1, 'GET', `/api/serie?s=${s}`)).j[0].garantiaAte; assert.equal(await g(s1), r.campos.garantiaAte); assert.ok(await g(s0) < r.campos.garantiaAte);
  r = await cod(o.id, 'Em produção'); assert.deepEqual([r.campos.saida, r.campos.pronto, r.campos.garantiaAte], ['', '', '']);
  const put = async c => { const a = (await api(1, 'GET', `/api/os/${o.id}`)).j; return api(1, 'PUT', `/api/os/${o.id}`, { versao: a.versao, semCrm: true, ...c }); };
  r = (await put({ servicos: [{ descricao: 'Teste', valor: 100, qtd: 1 }], campos: { orcAprovado: true, orcPor: 'Ana', orcData: '2026-01-02T10:00' } })).j;
  r = (await put({ campos: { outros: 50 } })).j; assert.match(r.aviso, /mudou de R\$\s100,00 para R\$\s150,00/);
  r = (await put({ campos: { orcAprovado: false } })).j; assert.deepEqual([r.campos.orcData, r.campos.orcPor], ['', '']);
  assert.equal((await put({ campos: { saida: '2020-01-01T10:00' } })).s, 400);
  await cod(o.id, 'Cancelada', { motivo: 'aberta por engano' }); const o2 = (await api(1, 'POST', '/api/os', nova())).j; assert.equal(o2.campos.retorno, false);
  for (const p of ['/api/clientes?q=joao', '/api/clientes/contact/11']) { assert.equal((await api(30, 'GET', p)).s, 403); assert.equal((await api(9, 'GET', p)).s, 200); }
  const z = mock.db.zap; for (let i = 0; i < 230; i++) z.sessoes.push({ ...z.sessoes[0], id: -i, chatId: 5000 + i, userCode: `m|21|55629888${String(10000 + i)}|1` });
  assert.equal((await api(9, 'GET', '/api/conversas/5229')).s, 200); assert.equal((await api(9, 'GET', '/api/conversas/9999')).s, 404);
});

test('desempenho: lista atualizada sem reler, sem dado velho nem duplicado, numeração única e tela com cache', async t => {
  const { api, app, mock, et } = await mundo(t); await api(1, 'GET', '/api/os'); await api(7, 'GET', '/api/resumo').catch(() => {});
  const l = await Promise.all([1, 2, 3, 4].map(() => api(1, 'POST', '/api/os', nova()))); assert.deepEqual(l.map(x => x.j.campos.numero).sort(), [1, 2, 3, 4]);
  const id = l[0].j.id, r = (await api(1, 'POST', `/api/os/${id}/status`, { stageId: et('Em produção') })).j; assert.equal(r.versao, (await api(1, 'GET', `/api/os/${id}`)).j.versao);
  const v = (await api(1, 'GET', '/api/os')).j.lista; assert.equal(v.length, 4); assert.equal(v.find(o => o.id === id).stageId, et('Em produção')); assert.equal(v[0].itens, undefined); assert.equal(v[0].campos.laudo, undefined);
  const f = (await app.os.listar({ fresco: true })).lista; assert.deepEqual(v.map(o => [o.id, o.versao, o.stageId]).sort(), f.map(o => [o.id, o.versao, o.stageId]).sort());
  assert.equal((await api(1, 'GET', '/api/os?q=joao')).j.lista.length, 4);
  // Leitura que começou antes de uma gravação não pode sobrescrever o resultado dela.
  const velha = app.os.listar({ fresco: true }); await api(1, 'POST', `/api/os/${id}/status`, { stageId: et('Fase final') }); await velha;
  assert.equal((await app.os.listar()).lista.find(o => o.id === id).stageId, et('Fase final'));
  const a = await api(1, 'GET', '/app.js'), tag = a.h.get('etag'); assert.ok(tag && a.h.get('content-encoding') === 'gzip');
});

test('sem perfil não vê nada; não autorizada fica no quadro até a retirada', async t => {
  const { api, app, et } = await mundo(t), o = (await api(1, 'POST', '/api/os', nova({ campos: { entrada: '2026-01-02T08:00', previsao: '2026-01-05', tecnico: 7 } }))).j;
  for (const p of ['/api/inicio', '/api/os', `/api/os/${o.id}`, '/api/serie?s=BI-001', '/api/produtos?q=bico', `/api/os/${o.id}/arquivo/fotosEntrada/1`]) assert.equal((await api(31, 'GET', p)).s, 403, p);
  assert.equal((await api(30, 'GET', '/api/os')).s, 200); assert.equal((await api(1, 'PUT', '/api/config', { perfis: { 7: 'tecnico', 31: 'leitura' } })).s, 200);
  assert.equal((await api(31, 'GET', '/api/os')).s, 200); assert.equal((await api(30, 'GET', '/api/os')).s, 403);
  const r = (await api(1, 'POST', `/api/os/${o.id}/status`, { stageId: et('Aguardando devolução') })).j; assert.equal(r.stageId, et('Aguardando devolução'));
  const f = await app.as.resumo(true); assert.deepEqual([f.abertas, f.devolucao.length, f.atrasadas.length, f.hoje.length], [1, 1, 0, 0]);
  await api(1, 'POST', `/api/os/${o.id}/status`, { stageId: et('Não autorizado / devolvido sem reparo') }); assert.equal((await app.as.resumo(true)).abertas, 0);
});

test('as telas dividem o mesmo escopo: nenhum nome repetido entre os arquivos', () => {
  const vm = require('node:vm'), le = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  assert.doesNotThrow(() => new vm.Script(`${le('inteligente.js')}\n${le('app.js')}`));
});

test('perfil Técnico: nenhuma resposta traz valor nem contato, e salvar não apaga o que ele não vê', async t => {
  const { api, app, et } = await mundo(t), TEL = '62987654321', CPF = '52998224725', PRECO = /1234[.,]5|1\.234,5|2469|2\.469|3703|3\.703|777[.,]7/;
  const c0 = nova({ campos: { telefone: `+55${TEL}`, telefone2: '62912345678', cpfCnpj: CPF, email: 'cliente@exemplo.test', endRua: 'Rua Secreta', statusPgto: 'Parcial', sinal: 777.7 }, servicos: [{ descricao: 'Reparo', tipo: 'Reparo', qtd: 2, valor: 1234.5, tecnico: 7 }], pecas: [{ descricao: 'Kit', avulsaMotivo: 'fora do cadastro', qtd: 1, valor: 777.7 }] });
  let o = (await api(10, 'POST', '/api/os', c0)).j; const id = o.id;
  await api(10, 'POST', `/api/os/${id}/arquivo/autorizacaoArq`, { nome: 'a.png', base64: 'iVBORw0KGgo=' }); o = (await api(10, 'PUT', `/api/os/${id}`, { campos: { orcAprovado: true, orcPor: 'Maria' } })).j;
  const arq = (await api(1, 'GET', `/api/os/${id}`)).j.arquivos.autorizacaoArq[0].id, vistos = [];
  const tec = async (...a) => { const r = await api(7, ...a); vistos.push([a.slice(0, 2).join(' '), r]); return r; };
  const v = (await tec('GET', `/api/os/${id}`)).j; await tec('GET', '/api/os'); await tec('GET', '/api/os?q=BI-001'); await tec('GET', '/api/resumo'); await tec('GET', '/api/serie?s=BI-001'); await tec('GET', '/api/produtos?q=bico'); await tec('GET', '/api/inicio');
  assert.equal(v.campos.clienteNome, 'João Exemplo'); assert.equal(v.campos.orcAprovado, true); assert.equal(v.servicos[0].descricao, 'Reparo');
  // Devolve a OS como recebeu (com zeros), mudando laudo e quantidade: os valores reais ficam.
  const s = await tec('PUT', `/api/os/${id}`, { ...v, campos: { ...v.campos, laudo: 'Bico gasto' }, servicos: [{ ...v.servicos[0], qtd: 3 }] }); assert.equal(s.s, 200); assert.match(s.j.aviso, /total mudou/);
  const p = await tec('POST', `/api/os/${id}/status`, { stageId: et('Entregue / Encerrado'), conferir: true }); assert.ok(p.j.pendencias.some(x => /pagamento/i.test(x)));
  await tec('POST', `/api/os/${id}/status`, { stageId: et('Em produção') }); await tec('POST', `/api/os/${id}/arquivo/fotosProcesso`, { nome: 'b.png', base64: 'iVBORw0KGgo=' });
  for (const [q, r] of vistos) { const x = JSON.stringify(r.j); assert.equal(r.s, 200, q); assert.ok(!x.includes(TEL.slice(2)) && !x.includes('912345678') && !x.includes(CPF) && !x.includes('cliente@exemplo') && !x.includes('Rua Secreta'), `contato em ${q}`); assert.doesNotMatch(x, PRECO, `valor em ${q}`); assert.doesNotMatch(x, /"preco"|autorizacaoArq/, q); }
  for (const [m, u] of [['GET', `/api/os/${id}/arquivo/autorizacaoArq/${arq}`], ['POST', `/api/os/${id}/arquivo/autorizacaoArq`], ['GET', '/api/precos'], ['GET', '/api/conversas'], ['GET', `/api/os/${id}/conversa`], ['GET', '/api/clientes?q=joao'], ['GET', '/api/relatorios?de=2026-01-01&ate=2027-12-31'], ['GET', '/api/config'], ['POST', '/api/ia/mensagem']]) assert.equal((await api(7, m, u, m === 'POST' ? { nome: 'x.png', base64: 'aaaa', id } : undefined)).s, 403, u);
  const f = (await api(1, 'GET', `/api/os/${id}`)).j; assert.deepEqual([f.campos.telefone, f.campos.cpfCnpj, f.campos.sinal, f.campos.statusPgto, f.servicos[0].valor, f.servicos[0].qtd, f.pecas[0].valor, f.campos.laudo], [`+55${TEL}`, CPF, 777.7, 'Parcial', 1234.5, 3, 777.7, 'Bico gasto']);
  assert.equal((await api(1, 'GET', '/api/os')).j.lista[0].campos.telefone, `+55${TEL}`, 'esconder não altera o cache dos outros'); assert.ok((await api(9, 'GET', `/api/os/${id}`)).j.campos.total > 0);
  assert.equal(app.config.dados.perfis[7], 'tecnico');
});

test('toda mudança de perfil fica registrada, com quem fez', async t => {
  const { api, app } = await mundo(t), ler = async () => (await api(1, 'GET', '/api/config')).j.acessos;
  assert.deepEqual(await ler(), []); const pf = { ...app.config.dados.perfis };
  await api(1, 'PUT', '/api/config', { perfis: pf, diasParada: 5 }); assert.equal((await ler()).length, 0, 'salvar sem mudar perfil não registra');
  await api(1, 'PUT', '/api/config', { perfis: { ...pf, 7: 'tecatende', 9: 'sem' } }); const l = await ler();
  assert.deepEqual(l.map(a => [a.id, a.de, a.para, a.por]).sort((a, b) => a[0] - b[0]), [[7, 'Técnico', 'Técnico e atendimento', 'U1'], [9, 'Atendimento', 'Sem acesso', 'U1']]); assert.match(l[0].em, /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  assert.equal((await api(1, 'PUT', '/api/config', { acessos: [] })).j.acessos.length, 2, 'não dá para apagar pela tela');
  assert.equal((await api(10, 'PUT', '/api/config', { perfis: { 10: 'admin' } })).s, 403);
});

test('perfis da empresa: criar, ajustar, usar e excluir, com o servidor obedecendo na hora', async t => {
  const { api, app } = await mundo(t), salva = (u, b) => api(u, 'POST', '/api/papeis', b), por = (l, n) => l.find(p => p.nome === n);
  const r = await salva(1, { nome: 'Recepção', pode: ['criar', 'config', 'inventada', '__proto__'] }); assert.equal(r.s, 200, JSON.stringify(r.j)); const rec = por(r.j.papeis, 'Recepção');
  assert.deepEqual([...rec.pode].sort(), ['cabecalho', 'cliente', 'criar', 'itens', 'itensTecnico', 'verContato'], 'traz o que exige e nunca "config"');
  assert.equal((await api(1, 'PUT', '/api/config', { perfis: { ...app.config.dados.perfis, 31: rec.id } })).s, 200);
  const o = await api(31, 'POST', '/api/os', nova({ servicos: [{ descricao: 'Teste', qtd: 1, valor: 80 }] })); assert.equal(o.s, 200, JSON.stringify(o.j)); assert.equal(o.j.campos.telefone, '+5562999990001'); assert.equal(o.j.servicos.length, 0, 'não lança serviço'); assert.ok(!('autorizacaoArq' in o.j.arquivos));
  await api(9, 'PUT', `/api/os/${o.j.id}`, { servicos: [{ descricao: 'Teste', qtd: 1, valor: 1234.5 }] }); const v = (await api(31, 'GET', `/api/os/${o.j.id}`)).j; assert.equal(v.campos.total, 0); assert.doesNotMatch(JSON.stringify(v), /1234/); assert.equal(v.campos.telefone, '+5562999990001');
  assert.equal((await api(31, 'POST', `/api/os/${o.j.id}/status`, { stageId: v.stageId })).s, 403); assert.equal((await api(31, 'GET', '/api/relatorios?de=2026-01-01&ate=2027-01-01')).s, 403);
  // Vê valores, mas não o contato.
  await salva(1, { id: rec.id, nome: 'Recepção', pode: ['pecas'] }); const w = (await api(31, 'GET', `/api/os/${o.j.id}`)).j; assert.equal(w.campos.total, 1234.5); assert.equal(w.campos.telefone, ''); assert.ok(!JSON.stringify(w).includes('999990001')); assert.equal((await api(31, 'POST', '/api/os', nova())).s, 403);
  // Quem não é administrador não mexe em perfis, e os fixos não mudam.
  for (const u of [7, 10, 31]) { assert.equal((await salva(u, { id: rec.id, nome: 'X1', pode: ['desconto'] })).s, 403); assert.equal((await api(u, 'POST', `/api/papeis/${rec.id}/apagar`)).s, 403); }
  for (const id of ['admin', 'sem']) assert.equal((await salva(1, { id, nome: 'Outro', pode: ['criar'] })).s, 400); assert.equal((await salva(1, { id: 'constructor', nome: 'Outro', pode: [] })).s, 404);
  assert.equal((await salva(1, { nome: 'recepcao', pode: [] })).s, 400); assert.equal((await salva(1, { nome: ' ', pode: [] })).s, 400);
  await api(1, 'PUT', '/api/config', { mudaPerfis: { 9: rec.id } }); assert.equal((await api(1, 'POST', `/api/papeis/${rec.id}/apagar`)).s, 409); await api(1, 'PUT', '/api/config', { perfis: { 7: 'tecnico' } });
  assert.equal((await api(1, 'POST', `/api/papeis/${rec.id}/apagar`)).s, 200); assert.equal((await api(1, 'PUT', '/api/config', { perfis: { 7: 'tecnico', 31: rec.id } })).s, 200); assert.equal((await api(31, 'GET', '/api/os')).s, 403, 'perfil excluído não dá acesso');
  // Perfil de fábrica: ajusta e volta.
  await salva(1, { id: 'tecnico', nome: 'Bancada', pode: ['laudo'] }); assert.equal((await api(7, 'GET', '/api/inicio')).j.eu.papelNome, 'Bancada'); assert.equal((await api(7, 'POST', `/api/os/${o.j.id}/status`, { stageId: v.stageId })).s, 403);
  const z = (await api(1, 'POST', '/api/papeis/tecnico/apagar')).j; assert.equal(por(z.papeis, 'Técnico').pode.includes('status'), true); assert.match(z.acessos[0].texto, /padrão/);
  await api(1, 'GET', '/api/inicio'); const c = (await api(1, 'GET', '/api/config')).j; assert.equal(c.visitas[1].admin, true); assert.equal(c.visitas[7].admin, false); assert.ok(c.acessos.some(a => a.perfil && /retirado: .*etapa/i.test(a.texto)));
});

test('auditoria: acesso retirado não volta, perfil de quem saiu não trava a exclusão e o app abre com disco cheio', async t => {
  const { api, app, dir, vibe } = await mundo(t), P = () => app.config.dados.perfis;
  // Duas abas de administradores: a segunda só mexe em outra pessoa.
  await api(1, 'PUT', '/api/config', { mudaPerfis: { 7: 'sem' } }); await api(1, 'PUT', '/api/config', { mudaPerfis: { 31: 'leitura' }, diasParada: 5 });
  assert.equal(P()[7], undefined); assert.equal(P()[31], 'leitura'); assert.equal(P()[9], 'atendimento'); assert.equal((await api(7, 'GET', '/api/os')).s, 403);
  assert.equal((await api(1, 'PUT', '/api/config', { mudaPerfis: { 31: 'naoexiste' } })).s, 409); assert.equal(P()[31], 'leitura'); assert.equal((await api(9, 'PUT', '/api/config', { mudaPerfis: { 9: 'admin' } })).s, 403);
  await api(1, 'POST', '/api/papeis', { nome: 'Temporário', pode: ['criar'] }); const id = Object.keys(app.config.dados.papeis)[0];
  await api(1, 'PUT', '/api/config', { mudaPerfis: { 99999: id, 9: id } }); assert.match((await api(1, 'POST', `/api/papeis/${id}/apagar`)).j.erro, /^1 pessoa usa/);
  assert.notEqual((await api(9, 'POST', '/api/ia/transcrever', { base64: 'aaaa', tipo: 'audio/mpeg' })).s, 403, 'quem abre OS pode ditar');
  await api(1, 'PUT', '/api/config', { mudaPerfis: { 9: 'atendimento' } }); assert.equal((await api(1, 'POST', `/api/papeis/${id}/apagar`)).s, 200); assert.equal(P()[99999], undefined);
  // Configuração danificada volta à cópia anterior; sem cópia, não parte.
  const f = path.join(dir, 'config.json'); fs.writeFileSync(f, '{"perf'); const b = createApp({ vibe, spa: 1078, dataDir: dir }); assert.equal(b.config.dados.perfis[9], 'atendimento'); assert.ok(fs.existsSync(f + '.ruim'));
  fs.writeFileSync(f, ''); fs.writeFileSync(f + '.bak', ''); assert.throws(() => createApp({ vibe, spa: 1078, dataDir: dir }));
  app.config.dados.visitas = {}; app.config.gravar = () => { throw new Error('ENOSPC'); };
  assert.equal((await api(9, 'GET', '/api/inicio')).s, 200); assert.equal((await api(9, 'POST', '/api/os', nova())).s, 200); assert.equal((await api(1, 'PUT', '/api/config', { diasParada: 9 })).s, 500, 'salvar configuração avisa que falhou');
});

test('auditoria: relatório só soma o autorizado, datas impossíveis e OS esvaziada são recusadas', async t => {
  const { api, app, mock, et } = await mundo(t), hoje = app.os.agoraBR().slice(0, 10), rel = async () => (await api(1, 'GET', `/api/relatorios?de=${hoje}&ate=${hoje}`)).j;
  const v = { servicos: [{ descricao: 'Reparo', qtd: 1, valor: 500, tecnico: 7, inicio: `${hoje}T08:00`, fim: `${hoje}T10:00` }], vendas: [{ descricao: 'Bico novo', qtd: 1, valor: 900 }] }, prev = { previsao: '' };
  const cria = async x => { const r = await api(1, 'POST', '/api/os', nova({ ...x, campos: { ...prev, ...x?.campos } })); assert.equal(r.s, 200, JSON.stringify(r.j)); return r.j; }, move = (id, n) => api(1, 'POST', `/api/os/${id}/status`, { stageId: et(n) });
  const o = await cria(v); let r = await rel(); assert.deepEqual(r.tecnicos, [{ id: 7, servicos: 0, horas: 2, valor: 0 }]); assert.equal(r.vendas.length, 0);
  await move(o.id, 'Em produção'); r = await rel(); assert.equal(r.tecnicos[0].valor, 500); assert.equal(r.vendas[0].valor, 900);
  await move(o.id, 'Não autorizado / devolvido sem reparo'); r = await rel(); assert.equal(r.tecnicos[0].valor, 0); assert.equal(r.vendas.length, 0);
  await api(1, 'POST', '/api/os', { ...nova({ vendas: v.vendas, campos: prev }), itens: [] }); assert.equal((await rel()).vendas[0].valor, 900, 'venda de balcão não tem orçamento');
  for (const c of [{ previsao: '2020-01-01' }, { entrada: '2099-01-01T08:00' }]) assert.equal((await api(1, 'POST', '/api/os', nova({ campos: c }))).s, 400);
  const p = await cria({ campos: { sinal: 900 }, servicos: [{ descricao: 'T', qtd: 1, valor: 100 }] }); assert.match(p.aviso, /já pago.*maior que o total/);
  assert.equal((await api(1, 'PUT', `/api/os/${p.id}`, { itens: [] })).s, 400);
  const s = await api(1, 'PUT', `/api/os/${p.id}`, { servicos: [{ descricao: 'T', qtd: 1, valor: 100, itemId: p.itens[0].id }] }); assert.equal(s.j.servicos[0].itemId, p.itens[0].id);
  const s2 = await api(1, 'PUT', `/api/os/${p.id}`, { itens: p.itens.slice(1) }); assert.equal(s2.j.servicos[0].itemId, '');
  // OS antiga não vira retorno por causa de uma OS aberta depois dela.
  const a = await cria({ itens: [{ tipo: 'Bico injetor', serie: 'ANT-1' }] }), b = await cria({ itens: [{ tipo: 'Bico injetor', serie: 'NOVA-9' }] });
  assert.equal((await api(1, 'PUT', `/api/os/${a.id}`, { itens: [{ ...a.itens[0], serie: 'NOVA-9' }] })).j.campos.retorno, false); assert.equal((await api(1, 'PUT', `/api/os/${b.id}`, { itens: [{ ...b.itens[0], marca: 'Bosch' }, { tipo: 'Outro', descricao: 'x', serie: 'z1z' }] })).j.campos.retorno, true);
  await move(p.id, 'Não autorizado / devolvido sem reparo'); await api(1, 'PUT', `/api/os/${p.id}`, { servicos: [{ descricao: 'T', qtd: 1, valor: 450 }] }); await app.os.emDia(); assert.ok(JSON.stringify(mock.db).includes('alterada depois de encerrada'));
});

test('OS entregue fica travada: só o pagamento muda, e só quem pode reabre', async t => {
  const { api, app, mock, et } = await mundo(t), o = (await api(1, 'POST', '/api/os', nova({ servicos: [{ descricao: 'Reparo', qtd: 1, valor: 500 }], pecas: [{ descricao: 'Kit', produtoId: 32, qtd: 1, valor: 50, desconto: 5 }], vendas: [{ descricao: 'Bico', serie: 'V-1', valor: 90 }] }))).j, U = `/api/os/${o.id}`;
  const move = (u, n, x) => api(u, 'POST', `${U}/status`, { stageId: et(n), ...x }), ler = async u => (await api(u, 'GET', U)).j;
  await move(9, 'Entregue / Encerrado');
  // A tela devolve a OS inteira: sem mudar nada além do pagamento, passa em qualquer perfil.
  for (const u of [10, 1]) { const v = await ler(u), r = await api(u, 'PUT', U, { ...v, campos: { ...v.campos, statusPgto: 'Pago', formaPgto: 'Pix', sinal: u } }); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual([r.j.campos.statusPgto, r.j.campos.sinal, r.j.campos.total], ['Pago', u, 635]); }
  const v = await ler(1);
  for (const b of [{ campos: { laudo: 'outro' } }, { campos: { garantiaDias: 365 } }, { campos: { saida: '' } }, { campos: { orcAprovado: true, orcPor: 'x' } }, { campos: { desconto: 10 } }, { itens: v.itens.slice(1) }, { servicos: [{ ...v.servicos[0], valor: 900 }] }, { vendas: [] }, { contactId: 0 }, { assignedById: 7 }]) { const r = await api(1, 'PUT', U, b); assert.equal(r.s, 409, JSON.stringify(b)); assert.match(r.j.erro, /já foi entregue/); }
  assert.equal((await api(7, 'PUT', U, { campos: { laudo: 'técnico' } })).s, 409); assert.equal((await api(1, 'POST', `${U}/arquivo/fotosEntrega`, { nome: 'a.png', base64: 'iVBORw0KGgo=' })).s, 409);
  const f = await ler(1); assert.deepEqual([f.campos.laudo, f.campos.total, f.itens.length, f.campos.saida], ['', 635, 5, v.campos.saida]);
  for (const u of [7, 9, 10]) assert.equal((await move(u, 'Em produção')).s, 403); assert.match((await move(1, 'Em produção', { conferir: true })).j.pendencias[0], /garantia são zeradas/);
  assert.equal((await move(1, 'Em produção')).s, 200); await app.os.emDia(); assert.match(JSON.stringify(mock.db), /Entrega anterior: \d\d\/\d\d\/\d{4} \d\d:\d\d, garantia até/);
  // Correção: com a data antiga preenchida, a garantia não recomeça.
  assert.equal((await api(9, 'PUT', U, { campos: { entrada: '2026-11-30T08:00', previsao: '', saida: '2026-12-01T10:00' } })).s, 200); const z = (await move(9, 'Entregue / Encerrado')).j; assert.equal(z.campos.saida, '2026-12-01T10:00'); assert.equal(z.campos.garantiaAte, '2027-03-01');
  await api(1, 'POST', '/api/papeis', { nome: 'Gerente', pode: ['reabrir'] }); await api(1, 'PUT', '/api/config', { mudaPerfis: { 9: Object.keys(app.config.dados.papeis)[0] } }); assert.equal((await move(9, 'Em produção')).s, 200);
});

test('Bitrix instável: repetir o que já entrou não vira conflito e a tarefa que faltou é criada depois', async t => {
  const { api, app, mock, vibe, et } = await mundo(t), o = (await api(9, 'POST', '/api/os', nova())).j, U = `/api/os/${o.id}`;
  const c = { ...o, campos: { ...o.campos, veiculo: 'S10 2.8' } }; assert.equal((await api(9, 'PUT', U, c)).s, 200);
  const r = await api(9, 'PUT', U, c); assert.equal(r.s, 200, 'mesma gravação repetida com a versão antiga'); assert.equal(r.j.campos.veiculo, 'S10 2.8');
  const x = await api(9, 'PUT', U, { ...c, campos: { ...c.campos, defeito: 'outro' } }); assert.equal(x.s, 409); assert.equal((await api(9, 'PUT', U, { ...o })).s, 409, 'quem ia desfazer a mudança do outro é avisado');
  const post = vibe.post; vibe.post = (p, ...a) => (p === '/v1/tasks' ? Promise.reject(new Error('fora do ar.')) : post(p, ...a));
  assert.match((await api(9, 'POST', `${U}/status`, { stageId: et('Pronto para retirada') })).j.aviso, /tenta de novo/); await app.os.ronda(); assert.equal(mock.db.tarefas.length, 0); assert.ok(app.config.dados.faltaTarefa[o.id]);
  vibe.post = post; await app.os.ronda(); assert.equal(mock.db.tarefas.length, 1); await app.os.ronda(); assert.equal(mock.db.tarefas.length, 1); assert.deepEqual(app.config.dados.faltaTarefa, {});
});

test('WhatsApp: usa o vínculo real da conversa e avisa quando o negócio foi apagado', async t => {
  const caso = async muda => {
    const w = await mundo(t, { ia: iaFalsa({}) }), z = w.mock.db.zap; Object.assign(z.sessoes.find(x => x.chatId === 901), muda);
    const g = await w.api(9, 'GET', '/api/conversas/901'), r = await w.api(9, 'POST', '/api/conversas/901', { texto: 'Olá', chave: 'chave-do-vinculo-0001' }), d = await w.api(9, 'GET', '/api/conversas/901');
    return [g.j.conversa.travada, r.s, z.msgs.filter(m => m.text === 'Olá').length, d.j.conversa.travada, r.j.erro || ''];
  };
  assert.deepEqual((await caso({ crmEntityType: 'contact', crmEntityId: 11, preso: ['deal', 77] })).slice(0, 4), [false, 200, 1, false], 'sessão diz contato, conversa presa a negócio vivo');
  assert.deepEqual((await caso({ crmEntityType: 'deal', crmEntityId: 5, preso: ['deal', 77] })).slice(0, 4), [false, 200, 1, false], 'negócio trocado: corrige e envia uma vez só');
  const a = await caso({ crmEntityType: 'contact', crmEntityId: 11, preso: ['deal', 77], apagado: true }); assert.deepEqual(a.slice(0, 4), [true, 409, 0, true]); assert.match(a[4], /negócio ligado a ela foi apagado/); assert.doesNotMatch(a[4], /CRM entity/);
  const b = await caso({ crmEntityType: 'deal', crmEntityId: 77, apagado: true, preso: ['deal', 78] }); assert.deepEqual(b.slice(1, 4), [409, 0, true]);
});

test('Documento em PDF: anexo só na conversa do cliente da OS, uma vez, com permissão e sem link', async t => {
  const { api, mock } = await mundo(t), z = mock.db.zap, n0 = await api(9, 'POST', '/api/os', nova({ pecas: [{ descricao: 'Kit reparo', produtoId: 32, qtd: 2, valor: 100 }] })), o = n0.j; assert.equal(n0.s, 200, JSON.stringify(n0.j)); const b = { tipo: 'recibo', texto: 'Segue a nota', chave: 'chave-do-documento-0001' };
  const [r1, r2] = await Promise.all([api(9, 'POST', `/api/os/${o.id}/enviar`, b), api(9, 'POST', `/api/os/${o.id}/enviar`, b)]); assert.equal(r1.s, 200, JSON.stringify(r1.j)); assert.equal(r2.s, 200);
  const arq = z.arquivos.filter(a => a.extension === 'pdf'); assert.equal(arq.length, 1); assert.equal(arq[0].chatId, 901); assert.equal(arq[0].name, `OS-${o.campos.numero}-Recebimento.pdf`); assert.equal(arq[0].buf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(z.msgs.at(-1).text, 'Segue a nota'); await new Promise(r => setTimeout(r, 150)); assert.equal(mock.db.coment.filter(c => /em PDF enviado pelo WhatsApp/.test(c.comment)).length, 1); assert.ok(!mock.db.log.some(l => /public-link/.test(l)));
  assert.equal((await api(7, 'POST', `/api/os/${o.id}/enviar`, { ...b, chave: 'chave-do-documento-0002' })).s, 403); assert.equal((await api(7, 'GET', `/api/os/${o.id}/pdf/orcamento`)).s, 403); assert.equal((await api(9, 'GET', `/api/os/${o.id}/pdf/orcamento`)).s, 200);
  assert.equal((await api(9, 'POST', `/api/os/${o.id}/enviar`, { ...b, tipo: 'laudo', chave: 'chave-do-documento-0003' })).s, 400); assert.equal((await api(9, 'POST', `/api/os/${o.id}/enviar`, { ...b, tipo: 'constructor', chave: 'chave-do-documento-0004' })).s, 400);
  mock.falhaDepois = (m, p) => /\/files$/.test(p); const c = { ...b, chave: 'chave-do-documento-0005' }; assert.equal((await api(9, 'POST', `/api/os/${o.id}/enviar`, c)).s, 502); assert.equal((await api(9, 'POST', `/api/os/${o.id}/enviar`, c)).s, 502); assert.equal(z.arquivos.filter(a => a.extension === 'pdf').length, 2); mock.falhaDepois = null;
  mock.barraEntrada = true; const e = await api(9, 'POST', `/api/os/${o.id}/enviar`, { ...b, chave: 'chave-do-documento-0006' }); assert.equal(e.s, 409); assert.match(e.j.erro, /não foi enviado/); mock.barraEntrada = false;
  const outra = (await api(9, 'POST', '/api/os', { ...nova(), campos: { ...nova().campos, telefone: '+5562911110000' } })).j; assert.equal((await api(9, 'POST', `/api/os/${outra.id}/enviar`, { ...b, chave: 'chave-do-documento-0007' })).s, 404); assert.equal(z.arquivos.filter(a => a.extension === 'pdf').length, 2);
});

test('Funil Quality: card em "Abertura de OS" vira uma OS só, com o cliente, sem duplicar nem sobrescrever', async t => {
  const { app, mock, api } = await mundo(t), n = mock.db.zap.negocios, os = () => [...mock.db.itens.values()], F = { categoryId: 9, stageId: 'C9:UC_74BM0A', assignedById: 9 };
  n.push({ id: 501, contactId: 11, title: 'x', sourceId: 'UC_4ABDQC', ufCrmQiPreqVeiculo: 'Hilux 2.8 2019', ufCrmQiPreqResumo: 'Bico falhando', ...F }, { id: 502, contactId: 11, title: 'y', ...F, stageId: 'C9:EXECUTING' }, { id: 503, contactId: 11, title: 'z', ...F, categoryId: 5 });
  const [a, b] = await Promise.all([app.funil.olhar(), app.funil.olhar()]); assert.equal(a, 1); assert.equal(b, 1); assert.equal(await app.funil.olhar(), 0); assert.equal(os().length, 1);
  const o = (await api(1, 'GET', `/api/os/${os()[0].id}`)).j, c = o.campos; assert.equal(o.contactId, 11); assert.equal(o.assignedById, 9); assert.equal(c.numero, 1); assert.match(c.clienteNome, /João/); assert.ok(c.telefone); assert.equal(c.veiculo, 'Hilux 2.8 2019'); assert.equal(c.origem, 'WhatsApp'); assert.match(c.obsInternas, /negócio 501/); assert.match(c.obsInternas, /Bico falhando/);
  assert.equal(o.itens.length, 0); assert.equal(o.stageId, mock.db.etapas[0].statusId); await new Promise(r => setTimeout(r, 100));
  assert.equal(mock.db.coment.filter(x => x.entityType === 'deal' && x.entityId === 501 && /OS 1 aberta/.test(x.comment)).length, 1); assert.equal(mock.db.notif.filter(x => x.userId === 9).length, 1);
  // Registro do app perdido: reconhece a OS pelo Bitrix e não mexe no que a oficina já escreveu.
  const s = await api(1, 'PUT', `/api/os/${o.id}`, { ...o, campos: { ...c, defeito: 'Anotado na bancada' } }); assert.equal(s.s, 200, JSON.stringify(s.j));
  app.config.dados.funilFeitos = {}; assert.equal(await app.funil.olhar(), 0); assert.equal(os().length, 1); assert.equal((await api(1, 'GET', `/api/os/${o.id}`)).j.campos.defeito, 'Anotado na bancada');
  // Cliente com OS aberta à mão há pouco: não abre a segunda, avisa no card.
  const mao = (await api(9, 'POST', '/api/os', nova())).j; n.push({ id: 504, contactId: 11, title: 'w', ...F }); assert.equal(await app.funil.olhar(), 0); assert.equal(os().length, 2); assert.equal(app.config.dados.funilFeitos[504], mao.id);
  // Passou pela etapa enquanto o app dormia; card antigo e card sem contato.
  n.push({ id: 505, contactId: 0, title: 'Cliente sem cadastro', ...F, stageId: 'C9:UC_JM1H8A', previousStageId: F.stageId, movedTime: new Date(Date.now() + 1000).toISOString() }, { id: 506, contactId: 0, title: 'antigo', ...F, stageId: 'C9:UC_JM1H8A', previousStageId: F.stageId, movedTime: '2026-01-01T00:00:00Z' });
  assert.equal(await app.funil.olhar(), 1); assert.equal(os().length, 3);
  app.config.dados.funilAbre = false; n.push({ id: 507, contactId: 0, title: 'desligado', ...F }); assert.equal(await app.funil.olhar(), 0); app.config.dados.funilAbre = true;
  // Queda depois de gravar: a próxima volta encontra a OS em vez de repetir.
  mock.falhaDepois = (m, p) => m === 'POST' && p === '/v1/items/1078'; assert.equal(await app.funil.olhar(), 0); mock.falhaDepois = null; assert.equal(await app.funil.olhar(), 0); assert.equal(os().length, 4);
});
