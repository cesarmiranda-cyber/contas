'use strict';
// O cliente do Bitrix24 (crm/bitrix.js) rodando por cima do Bitrix24 de mentira (crm/bitrix-falso.js).
// O formato que o de mentira devolve é conferido contra o portal de verdade por crm/testes/real.js (à mão, fora desta suíte).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const Bitrix = require('../bitrix');
const Falso = require('../bitrix-falso');
const IDS = require('../../bitrix/ids.json');
const ETAPAS = require('../../bitrix/etapas.json');
const CAMPOS = require('../../bitrix/campos.json');
const { Erro, dx, FUNIS } = require('../dominio/base');

const FORA = 'O Bitrix24 não respondeu. Tente de novo em instantes.';
const SUMIU = 'Registro não encontrado.';
const CPF = IDS.camposReaproveitados.contatoCpf, CNPJ = IDS.camposReaproveitados.empresaCnpj;
const b64 = (t) => Buffer.from(t).toString('base64');

// Tudo que foi para o console.error enquanto `fazer` rodava.
async function comLog(fazer) {
  const linhas = [], original = console.error;
  console.error = (...a) => linhas.push(a.join(' '));
  try { return { valor: await fazer(), linhas }; } finally { console.error = original; }
}
const calado = async (fazer) => (await comLog(fazer)).valor;
// As esperas (ms) que o cliente pediu ao relógio enquanto `fazer` rodava, fora o tempo limite de cada pedido.
// Medir o tempo de parede falharia com a máquina ocupada; o que se confere é o que foi pedido.
async function comEsperas(fazer, tempoLimite = 20000) {
  const pedidas = [], original = global.setTimeout;
  global.setTimeout = (f, ms, ...resto) => { pedidas.push(ms); return original(f, ms, ...resto); };
  try { const valor = await fazer(); return { valor, esperas: pedidas.filter((ms) => ms !== tempoLimite) }; } finally { global.setTimeout = original; }
}
// A recusa esperada (status null = Error comum, de quem chamou errado) e o que ela deixou no log.
async function recusa(fazer, status, mensagem) {
  let erro = null;
  const { linhas } = await comLog(async () => { try { await fazer(); } catch (e) { erro = e; } });
  assert.ok(erro, 'esperava uma recusa e a chamada deu certo');
  if (status === null) assert.equal(erro.status, undefined, `esperava um Error comum; veio status ${erro.status}: ${erro.message}`);
  else { assert.ok(erro instanceof Erro, `esperava um Erro com status; veio ${erro.stack}`); assert.equal(erro.status, status, erro.message); }
  if (mensagem instanceof RegExp) assert.match(erro.message, mensagem); else if (mensagem) assert.equal(erro.message, mensagem);
  return { erro, linhas };
}
// Outro cliente sobre o mesmo Bitrix24 de mentira, com esperas curtas entre as tentativas e sem o limitador de taxa (que tem
// os testes dele, em "fila, ritmo e prazo do pedido").
const cliente = (f, opcoes = {}, buscar = f.buscar) => Bitrix.criar(Falso.BASE, buscar, { esperas: [1, 2, 3], ritmo: 0, ...opcoes });
const pedidos = (f, metodo) => f.chamadas.filter((c) => c.metodo === metodo);
// As páginas de uma lista que foram pedidas, na ordem: as avulsas (start de cada pedido) e as que foram dentro de um batch.
const paginas = (f, metodo) => f.chamadas.flatMap((c) => (c.metodo === metodo ? [Number(c.params.start)]
  : c.metodo === 'batch' ? Object.values(c.params.cmd).filter((x) => x.startsWith(`${metodo}?`)).map((x) => Number(/(?:^|&)start=(\d+)/.exec(x.split('?')[1])[1])) : []));
function relogio(inicio = '2026-12-12T15:00:00Z') { let t = Date.parse(inicio); const r = () => new Date(t); r.avanca = (ms) => { t += ms; }; return r; }
// Um fetch de mentira com respostas prontas, para o que o Bitrix24 de mentira não faz (respostas adulteradas, quedas de rede).
const resposta = (status, corpo) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (typeof corpo === 'string') throw new SyntaxError('não é JSON'); return corpo; }, arrayBuffer: async () => new ArrayBuffer(0) });

describe('sem webhook', () => {
  test('toda chamada responde 503 e nada sai para a rede', async () => {
    let saiu = 0;
    for (const vazio of ['', undefined, null, '   ']) {
      const bx = Bitrix.criar(vazio, async () => { saiu++; return resposta(200, { result: 1 }); });
      assert.equal(bx.conectado, false);
      assert.equal(bx.dx('NUMERO'), 'UF_CRM_DX_NUMERO');
      bx.limparCache();
      // juntos só agrupa as leituras de quem chama: sem conexão, a função roda e cada leitura dela é que recusa.
      assert.equal(await bx.juntos(() => 'rodou'), 'rodou');
      await recusa(() => bx.juntos(() => bx.negocios('Chamados')), 503, 'Bitrix24 não conectado.');
      const funcoes = Object.keys(bx).filter((k) => typeof bx[k] === 'function' && k !== 'dx' && k !== 'limparCache' && k !== 'gravacoes' && k !== 'juntos');
      assert.ok(funcoes.length >= 35, 'a interface inteira está no cliente desligado');
      for (const nome of funcoes) await recusa(() => bx[nome](1, 2, 3), 503, 'Bitrix24 não conectado.');
    }
    assert.equal(saiu, 0);
  });
  test('a interface do contrato está toda lá, com ou sem conexão', () => {
    const contrato = ['chamar', 'todos', 'dic', 'dx', 'campos', 'limparCache', 'etapa', 'nomeEtapa', 'lista', 'nomeLista', 'negocios', 'negocio', 'criarNegocio', 'mudarNegocio', 'moverNegocio', 'apagarNegocio',
      'usuarios', 'nomeUsuario', 'contatos', 'contatoPorDoc', 'criarContato', 'mudarContato', 'corrigirContato', 'empresas', 'empresa', 'criarEmpresa', 'mudarEmpresa', 'comentarios', 'comentar',
      'filhos', 'subpasta', 'enviar', 'baixar', 'dentroDe', 'arquivoDentro', 'apagarArquivo', 'pasta', 'criarTarefa', 'mudarTarefa', 'concluirTarefa', 'apagarTarefa',
      'contar', 'gravacoes'];
    for (const bx of [Bitrix.criar(''), Falso.criar().bx]) for (const nome of contrato) assert.equal(typeof bx[nome], 'function', nome);
    assert.equal(Falso.criar().bx.conectado, true);
  });
  test('endereço fora do formato não conecta e não aparece no aviso', async () => {
    for (const ruim of ['http://portal.exemplo.invalid/rest/7/chaveSECRETA1234/', 'https://portal.exemplo.invalid/rest/7/chaveSECRETA1234/?x=1', 'https://portal.exemplo.invalid/outra/7/chaveSECRETA1234/',
      'https://usuario:senhaSECRETA@portal.exemplo.invalid/rest/7/chaveSECRETA1234/', 'chaveSECRETA1234']) {
      const { valor: bx, linhas } = await comLog(async () => Bitrix.criar(ruim, async () => resposta(200, { result: 1 })));
      assert.equal(bx.conectado, false);
      assert.equal(linhas.length, 1);
      assert.ok(!/SECRETA|portal\.exemplo/.test(linhas.join('\n')), 'o aviso não repete o endereço');
      await recusa(() => bx.dic(), 503);
    }
  });
  test('a função de rede é obrigatória', () => {
    assert.throws(() => Bitrix.criar(Falso.BASE, 'fetch'), /função de rede/);
  });
});

describe('chamar e todos', () => {
  test('chamar devolve o result; método que o Bitrix24 não conhece é 502, com o detalhe só no log', async () => {
    const f = Falso.criar();
    assert.match(await f.bx.chamar('server.time'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/);
    assert.deepEqual(f.chamadas.at(-1), { metodo: 'server.time', params: {} });
    const { erro, linhas } = await recusa(() => f.bx.chamar('crm.metodo.inventado', { a: 1 }), 502, FORA);
    assert.equal(erro.codigo, 'ERROR_METHOD_NOT_FOUND');
    assert.equal(linhas.length, 1);
    assert.match(linhas[0], /crm\.metodo\.inventado: ERROR_METHOD_NOT_FOUND/);
  });
  test('nome de método inválido nem sai', async () => {
    const f = Falso.criar();
    for (const ruim of ['', 'crm deal list', '../x', 'crm.deal.list?x=1', null, 7]) await recusa(async () => f.bx.chamar(ruim), null, /método inválido/);
    assert.equal(f.chamadas.length, 0);
  });
  test('todos junta as páginas: 50, 100, mais de 100', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 120; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    const l = await f.bx.todos('crm.deal.list', { select: ['ID', 'TITLE'], order: { ID: 'ASC' } });
    assert.equal(l.length, 120);
    assert.deepEqual(l.map((d) => d.TITLE), Array.from({ length: 120 }, (_, i) => `Chamado ${i + 1}`));
    assert.deepEqual(paginas(f, 'crm.deal.list'), [0, 50, 100]);
    // A 1ª página sozinha (traz o total); as outras duas num batch só: 2 pedidos em vez de 3.
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.list', 'batch']);
    // exatamente 50 e exatamente 100: sem pedido a mais
    f.chamadas.length = 0;
    assert.equal((await f.bx.todos('crm.deal.list', { filter: { '<=ID': 1050 }, select: ['ID'] })).length, 50);
    assert.deepEqual(paginas(f, 'crm.deal.list'), [0]);
    f.chamadas.length = 0;
    assert.equal((await f.bx.todos('crm.deal.list', { filter: { '<=ID': 1100 }, select: ['ID'] })).length, 100);
    assert.deepEqual(paginas(f, 'crm.deal.list'), [0, 50]);
  });
  test('todos lê as páginas que faltam em batch, até 50 por chamada, na ordem; lote 0 lê uma a uma', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 2600; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    f.chamadas.length = 0;
    const l = await f.bx.todos('crm.deal.list', { filter: { '>=ID': 1001, CATEGORY_ID: IDS.funis.Chamados }, select: ['ID', 'TITLE'], order: { ID: 'ASC' } });
    assert.equal(l.length, 2600);
    assert.deepEqual(l.map((d) => d.TITLE), Array.from({ length: 2600 }, (_, i) => `Chamado ${i + 1}`), 'na ordem, sem repetir nem pular');
    const lotes = pedidos(f, 'batch');
    assert.equal(pedidos(f, 'crm.deal.list').length, 1);
    assert.deepEqual(lotes.map((c) => Object.keys(c.params.cmd).length), [50, 1], '51 páginas que faltam: um batch de 50 e um de 1');
    // o filtro, a ordem e a seleção vão iguais em cada página
    assert.match(lotes[0].params.cmd.p0, /^crm\.deal\.list\?filter\[%3E%3DID\]=1001&filter\[CATEGORY_ID\]=\d+&select\[0\]=ID&select\[1\]=TITLE&order\[ID\]=ASC&start=50$/);
    f.chamadas.length = 0;
    const umaAUma = cliente(f, { lote: 0 });
    assert.equal((await umaAUma.todos('crm.deal.list', { select: ['ID'] }, 300)).length, 300);
    assert.deepEqual(f.chamadas.map((c) => c.metodo), Array(6).fill('crm.deal.list'));
  });
  test('todos com true/false/null no filtro lê página a página: no batch o "campo vazio" (false) viraria "" e a condição sumiria', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 120; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    f.chamadas.length = 0;
    const l = await f.bx.negocios('Chamados', { [dx('RESP1EM')]: false }, { select: ['ID'] });
    assert.equal(l.length, 120);
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.list', 'crm.deal.list', 'crm.deal.list']);
  });
  test('bx.contar: o total do Bitrix24 numa chamada só, com o ID; lista vazia no filtro é zero sem chamar', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 130; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    f.novo('Indicações', 'Rascunho', { TITLE: 'outro funil' });
    f.chamadas.length = 0;
    assert.equal(await f.bx.contar('Chamados'), 130);
    assert.equal(await f.bx.contar('Chamados', { STAGE_ID: [await f.bx.etapa('Chamados', 'Aberto')] }), 130);
    assert.equal(await f.bx.contar('Chamados', { STAGE_ID: [] }), 0);
    assert.deepEqual(pedidos(f, 'crm.deal.list').map((c) => c.params.select), [['ID'], ['ID']]);
  });
  test('todos corta no máximo pedido e avisa no log; máximo inválido é erro de quem chamou', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 120; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    const { valor, linhas } = await comLog(() => f.bx.todos('crm.deal.list', { select: ['ID'] }, 60));
    assert.equal(valor.length, 60);
    assert.deepEqual(paginas(f, 'crm.deal.list'), [0, 50], 'não busca a terceira página');
    assert.match(linhas.join('\n'), /passou de 60 itens/);
    const semCorte = await comLog(() => f.bx.todos('crm.deal.list', { select: ['ID'] }, 120));
    assert.equal(semCorte.valor.length, 120);
    assert.equal(semCorte.linhas.length, 0, 'lista que cabe no máximo não gera aviso');
    for (const ruim of [0, -1, 1.5, '10']) await recusa(() => f.bx.todos('crm.deal.list', {}, ruim), null, /max inválido/);
  });
  test('todos entende resultado que vem dentro de um objeto (tarefas)', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    for (let i = 1; i <= 60; i++) await f.bx.criarTarefa({ titulo: `Tarefa ${i}`, responsavelId: 905 });
    const l = await f.bx.todos('tasks.task.list', { filter: { RESPONSIBLE_ID: 905 }, select: ['ID', 'TITLE'] });
    assert.equal(l.length, 60);
    assert.deepEqual(Object.keys(l[0]).sort(), ['group', 'id', 'title']);
  });
  test('falha no meio das páginas derruba a lista inteira (nada de lista pela metade)', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 120; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    let n = 0;
    const bx = cliente(f, {}, async (url, o) => (String(url).endsWith('batch') && ++n === 1 ? resposta(500, { error: 'INTERNAL_SERVER_ERROR', error_description: 'x' }) : f.buscar(url, o)));
    await recusa(() => bx.todos('crm.deal.list', { select: ['ID'] }), 502, FORA);
    // a página que falha dentro do batch também derruba a lista inteira
    const noLote = cliente(f, {}, async (url, o) => { if (String(url).endsWith('batch')) f.falhar('crm.deal.list', 1); return f.buscar(url, o); });
    const { linhas } = await recusa(() => noLote.todos('crm.deal.list', { select: ['ID'] }, 3000), 502, FORA);
    assert.match(linhas.join('\n'), /no batch/);
    // e a página avulsa (lendo uma a uma)
    const umaAUma = cliente(f, { lote: 0 }, async (url, o) => (String(url).endsWith('crm.deal.list') && ++n === 3 ? resposta(500, { error: 'INTERNAL_SERVER_ERROR', error_description: 'x' }) : f.buscar(url, o)));
    await recusa(() => umaAUma.todos('crm.deal.list', { select: ['ID'] }), 502, FORA);
  });
});

describe('dicionário, etapas e listas', () => {
  test('dic traz as etapas dos 7 funis e as listas, como estão no portal', async () => {
    const f = Falso.criar();
    const m = await f.bx.dic();
    assert.deepEqual(Object.keys(m.etapas), FUNIS);
    for (const funil of FUNIS) assert.deepEqual(m.etapas[funil], ETAPAS[funil].map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo })));
    const listasDoArquivo = (defs) => Object.fromEntries(Object.entries(defs).filter(([, d]) => d.tipo === 'lista').map(([c, d]) => [c, d.lista]));
    assert.deepEqual(Object.fromEntries(Object.entries(m.listas).map(([c, l]) => [c, l.map((x) => x.nome)])), listasDoArquivo(CAMPOS.negocio));
    assert.deepEqual(Object.fromEntries(Object.entries(m.listasEmpresa).map(([c, l]) => [c, l.map((x) => x.nome)])), listasDoArquivo(CAMPOS.empresa));
    for (const l of [...Object.values(m.listas), ...Object.values(m.listasEmpresa)]) for (const item of l) assert.match(item.id, /^\d+$/, 'id de item de lista é texto');
    assert.ok(Object.isFrozen(m) && Object.isFrozen(m.etapas) && Object.isFrozen(m.etapas.Chamados[0]), 'o dicionário guardado não pode ser alterado por quem recebe');
  });
  test('dic fica guardado 10 minutos; limparCache e o tempo renovam', async () => {
    const r = relogio(), f = Falso.criar({ relogio: r });
    const conta = () => pedidos(f, 'crm.status.list').length;
    const a = await f.bx.dic();
    assert.equal(conta(), 7);
    assert.equal(await f.bx.dic(), a);
    r.avanca(9 * 60000 + 59000);
    await f.bx.dic();
    assert.equal(conta(), 7, 'ainda dentro dos 10 minutos');
    r.avanca(2000);
    assert.equal(await f.bx.dic(), a, 'venceu há pouco: a tela não espera, segue com o de antes');
    await new Promise((ok) => setTimeout(ok, 30));
    assert.equal(conta(), 14, 'e o novo já foi buscado por trás');
    assert.notEqual(await f.bx.dic(), a);
    r.avanca(41 * 60000);
    f.falhar('crm.status.list', 1);
    await recusa(() => f.bx.dic(), 502, FORA);            // vencido há muito: espera o novo (e diz se falhou)
    await new Promise((ok) => setTimeout(ok, 30));        // as outras buscas daquela carga terminam
    f.bx.limparCache();
    const antes = conta();
    await f.bx.dic();
    assert.equal(conta(), antes + 7);
  });
  test('pedidos simultâneos do dicionário viram uma busca só; falha não fica guardada', async () => {
    const f = Falso.criar();
    const [a, b, c] = await Promise.all([f.bx.dic(), f.bx.dic(), f.bx.etapa('Chamados', 'Aberto')]);
    assert.equal(a, b);
    assert.equal(c, ETAPAS.Chamados[0].id);
    assert.equal(pedidos(f, 'crm.status.list').length, 7);
    const g = Falso.criar();
    g.falhar('crm.status.list', 1);
    await recusa(() => g.bx.dic(), 502, FORA);
    assert.equal(Object.keys((await g.bx.dic()).etapas).length, 7, 'a tentativa seguinte busca de novo');
  });
  test('dois clientes não dividem o que guardam', async () => {
    const f = Falso.criar(), outro = cliente(f);
    await f.bx.dic();
    await outro.dic();
    assert.equal(pedidos(f, 'crm.status.list').length, 14, 'cada cliente buscou o seu');
    outro.limparCache();
    await f.bx.dic();
    assert.equal(pedidos(f, 'crm.status.list').length, 14, 'limpar um não limpa o outro');
    await outro.dic();
    assert.equal(pedidos(f, 'crm.status.list').length, 21);
    // dois Bitrix24 diferentes: cada cliente vê só o seu
    const g = Falso.criar();
    const id = f.novo('Chamados', 'Aberto', { TITLE: 'só no primeiro' });
    assert.equal((await f.bx.negocio(id)).TITLE, 'só no primeiro');
    await recusa(() => g.bx.negocio(id), 404, SUMIU);
  });
  test('etapa e nomeEtapa: sempre pelo nome', async () => {
    const f = Falso.criar();
    assert.equal(await f.bx.etapa('Indicações', 'Aguardando distribuição'), 'C17:FINAL_INVOICE');
    assert.equal(await f.bx.etapa('Trabalhista', 'Novo lead'), 'C21:NEW');
    assert.deepEqual(await f.bx.nomeEtapa('Trabalhista', 'C21:APOLOGY'), { nome: 'Desqualificado', tipo: 'P' });
    assert.deepEqual(await f.bx.nomeEtapa('Indicações', 'C17:WON'), { nome: 'Encerrada com êxito', tipo: 'G' });
    assert.deepEqual(await f.bx.nomeEtapa('Indicações', 'C17:NAO_EXISTE'), { nome: 'C17:NAO_EXISTE', tipo: 'A' });
    assert.deepEqual(await f.bx.nomeEtapa('Indicações', ''), { nome: '', tipo: 'A' });
    await recusa(() => f.bx.etapa('Indicações', 'Etapa que não existe'), null, /não existe no funil Indicações/);
    await recusa(() => f.bx.etapa('Indicações', 'Novo lead'), null, /não existe no funil/);         // etapa de outro funil
    await recusa(() => f.bx.etapa('Funil inventado', 'Aberto'), null, /Funil desconhecido/);
    await recusa(() => f.bx.nomeEtapa('Funil inventado', 'C1:NEW'), null, /Funil desconhecido/);
  });
  test('lista e nomeLista: nome ↔ id, de negócio e de empresa', async () => {
    const f = Falso.criar();
    const id = await f.bx.lista('TESE', 'Revisão de veículos');
    assert.equal(typeof id, 'string');
    assert.equal(id, f.lista('TESE', 'Revisão de veículos'));
    assert.equal(await f.bx.lista(dx('TESE'), 'Revisão de veículos'), id, 'aceita o nome completo do campo');
    assert.equal(await f.bx.nomeLista('TESE', id), 'Revisão de veículos');
    assert.equal(await f.bx.nomeLista('TESE', Number(id)), 'Revisão de veículos');
    for (const vazio of ['', null, undefined, false, '999999']) assert.equal(await f.bx.nomeLista('TESE', vazio), '');
    assert.equal(await f.bx.nomeLista('SITPORTAL', await f.bx.lista('SITPORTAL', 'Ativa')), 'Ativa');
    await recusa(() => f.bx.lista('TESE', 'Tese que não existe'), null, /não está na lista TESE/);
    await recusa(() => f.bx.lista('TESE', 'revisão de veículos'), null, /não está na lista/);       // maiúsculas contam
    await recusa(() => f.bx.lista('NUMERO', 'x'), null, /não é um campo de lista/);
    await recusa(() => f.bx.nomeLista('CAMPO_INVENTADO', '1'), null, /não é um campo de lista/);
  });
});

describe('campos(): códigos curtos e valores humanos → formato do Bitrix24', () => {
  test('cada tipo de bitrix/campos.json', async () => {
    const f = Falso.criar(), bx = f.bx;
    assert.deepEqual(await bx.campos({ NUMERO: 'SOL-2026-0001', PASTA: 123, RESUMO: 'Linha 1\nLinha 2' }), { [dx('NUMERO')]: 'SOL-2026-0001', [dx('PASTA')]: 123, [dx('RESUMO')]: 'Linha 1\nLinha 2' });
    assert.deepEqual(await bx.campos({ NUMERO: 2026 }), { [dx('NUMERO')]: '2026' }, 'número em campo de texto vira texto');
    assert.deepEqual(await bx.campos({ TESE: 'Revisão de veículos' }), { [dx('TESE')]: f.lista('TESE', 'Revisão de veículos') });
    assert.deepEqual(await bx.campos({ ORCVALOR: 2500, VLCAUSA: 1234.567, HONOR: '99.9' }), { [dx('ORCVALOR')]: '2500|BRL', [dx('VLCAUSA')]: '1234.57|BRL', [dx('HONOR')]: '99.9|BRL' });
    assert.deepEqual(await bx.campos({ LEMBRETES: 3 }), { [dx('LEMBRETES')]: 3 });
    assert.deepEqual(await bx.campos({ LEMBRETES: '4' }), { [dx('LEMBRETES')]: 4 });
    assert.deepEqual(await bx.campos({ ACPERC: 30.5 }), { [dx('ACPERC')]: 30.5 });
    assert.deepEqual(await bx.campos({ LIMPROT: '2026-12-20' }), { [dx('LIMPROT')]: '2026-12-20' });
    assert.deepEqual(await bx.campos({ URGENTE: true, AUDIENCIA: false }), { [dx('URGENTE')]: '1', [dx('AUDIENCIA')]: '0' });
    assert.deepEqual(await bx.campos({ URGENTE: 1, AUDIENCIA: '0' }), { [dx('URGENTE')]: '1', [dx('AUDIENCIA')]: '0' });
    assert.deepEqual(await bx.campos({ ADVOGADO: '905' }), { [dx('ADVOGADO')]: '905' });
    assert.deepEqual(await bx.campos({ ADVOGADO: 905 }), { [dx('ADVOGADO')]: '905' });
    assert.deepEqual(await bx.campos({ ITENS: ['Extrato', '', null, 'Comprovante de renda'] }), { [dx('ITENS')]: ['Extrato', 'Comprovante de renda'] });
    assert.deepEqual(await bx.campos({ TIPOPED: ['Horas extras', 'FGTS'] }), { [dx('TIPOPED')]: [f.lista('TIPOPED', 'Horas extras'), f.lista('TIPOPED', 'FGTS')] });
    assert.deepEqual(await bx.campos({ COMPROV: { nome: 'a/b: comprovante?.pdf', base64: 'JVBERi0=' } }), { [dx('COMPROV')]: { fileData: ['a b comprovante .pdf', 'JVBERi0='] } });
  });
  test('data e hora: sai sempre com o fuso de Brasília escrito', async () => {
    const bx = Falso.criar().bx, campo = dx('ENVEM');
    assert.equal((await bx.campos({ ENVEM: '2026-12-10T14:30:15Z' }))[campo], '2026-12-10T11:30:15-03:00');
    assert.equal((await bx.campos({ ENVEM: '2026-12-10T14:30:15.123Z' }))[campo], '2026-12-10T11:30:15-03:00');
    assert.equal((await bx.campos({ ENVEM: '2026-12-10T17:30:15+03:00' }))[campo], '2026-12-10T11:30:15-03:00');
    assert.equal((await bx.campos({ ENVEM: '2026-12-21T09:15' }))[campo], '2026-12-21T09:15:00-03:00', 'sem fuso é horário de Brasília');
    assert.equal((await bx.campos({ ENVEM: '2026-12-21T09:15:30' }))[campo], '2026-12-21T09:15:30-03:00');
    assert.equal((await bx.campos({ ENVEM: new Date('2026-12-11T01:00:00Z') }))[campo], '2026-12-10T22:00:00-03:00');
    for (const ruim of ['2026-12-10', '10/12/2026 14:30', '2026-13-10T10:00:00Z', '2026-12-10 14:30', 'amanhã', 1765377015000, new Date('x'), true]) await recusa(() => bx.campos({ ENVEM: ruim }), null, /ENVEM \(data e hora\) espera/);
  });
  test("'' e null limpam; undefined não mexe", async () => {
    const bx = Falso.criar().bx;
    assert.deepEqual(await bx.campos({ NUMERO: '', RESUMO: null, TESE: '', ORCVALOR: null, LEMBRETES: '', ACPERC: null, LIMPROT: '', ENVEM: null, ADVOGADO: '', COMPROV: null }),
      Object.fromEntries(['NUMERO', 'RESUMO', 'TESE', 'ORCVALOR', 'LEMBRETES', 'ACPERC', 'LIMPROT', 'ENVEM', 'ADVOGADO', 'COMPROV'].map((c) => [dx(c), ''])));
    assert.deepEqual(await bx.campos({ URGENTE: '', AUDIENCIA: null }), { [dx('URGENTE')]: '0', [dx('AUDIENCIA')]: '0' });
    assert.deepEqual(await bx.campos({ ITENS: [], TIPOPED: null, REGUA: '' }), { [dx('ITENS')]: [], [dx('TIPOPED')]: [], [dx('REGUA')]: [] });
    assert.deepEqual(await bx.campos({ NUMERO: undefined, TESE: undefined }), {});
    assert.deepEqual(await bx.campos({}), {});
  });
  test('valor errado é erro de quem chamou, com o código e o tipo na mensagem', async () => {
    const bx = Falso.criar().bx;
    const casos = { NUMERO: [{}, true, NaN], TESE: ['Tese inventada', 7, true], ORCVALOR: ['dois mil', '2.500,00', {}, NaN, Infinity, true], LEMBRETES: [3.5, 'três', true, 1e20], ACPERC: ['30,5', 'x', NaN],
      LIMPROT: ['20/12/2026', '2026-02-30', '2026-12-20T10:00:00Z', 20261220, new Date()], URGENTE: ['sim', 'Y', 2, 'true'], ADVOGADO: [0, -5, 'abc', '9.5', {}],
      COMPROV: ['arquivo.pdf', { nome: 'a.pdf' }, { base64: 'JVBERi0=' }, { nome: '', base64: 'JVBERi0=' }, { nome: 'a.pdf', base64: '' }] };
    for (const [codigo, ruins] of Object.entries(casos)) for (const v of ruins) await recusa(() => bx.campos({ [codigo]: v }), null, new RegExp(`^campos: (${codigo} \\(|"|a lista ${codigo})`));
    await recusa(() => bx.campos({ NUMERO: ['a', 'b'] }), null, /NUMERO aceita um valor só/);
    await recusa(() => bx.campos({ ITENS: 'Extrato' }), null, /ITENS aceita vários valores/);
    await recusa(() => bx.campos({ TIPOPED: ['FGTS', 'Pedido inventado'] }), null, /"Pedido inventado" não está na lista TIPOPED/);
    await recusa(() => bx.campos({ CODIGO_INVENTADO: 1 }), null, /código desconhecido "CODIGO_INVENTADO"/);
    await recusa(() => bx.campos({ [dx('NUMERO')]: 'x' }), null, /código desconhecido/);       // é código curto, não o nome do campo
    await recusa(() => bx.campos({ CODIGO: 'P-1' }), null, /código desconhecido "CODIGO" \(negocio\)/);   // campo de empresa pedido como de negócio
    await recusa(() => bx.campos({ NUMERO: 'x' }, 'pedido'), null, /entidade desconhecida/);
    for (const ruim of [null, undefined, 'NUMERO', ['NUMERO'], 7]) await recusa(() => bx.campos(ruim), null, /esperava um objeto/);
  });
  test('campos de empresa e de contato; só consulta o Bitrix24 quando há lista para resolver', async () => {
    const f = Falso.criar();
    assert.deepEqual(await f.bx.campos({ CODIGO: 'P-001', PACOTE: 1500, DIAVENC: 10, TERMOSVENC: '2027-11-01' }, 'empresa'), { [dx('CODIGO')]: 'P-001', [dx('PACOTE')]: '1500|BRL', [dx('DIAVENC')]: 10, [dx('TERMOSVENC')]: '2027-11-01' });
    assert.deepEqual(await f.bx.campos({ WHATSOK: true, PASTA: 4321, LGPDEM: '2026-12-01T12:00:00Z' }, 'contato'), { [dx('WHATSOK')]: '1', [dx('PASTA')]: 4321, [dx('LGPDEM')]: '2026-12-01T09:00:00-03:00' });
    await f.bx.campos({ TESE: '', TIPOPED: [] });
    assert.equal(f.chamadas.length, 0, 'sem item de lista para resolver, nenhum pedido');
    assert.deepEqual(await f.bx.campos({ SITPORTAL: 'Ativa' }, 'empresa'), { [dx('SITPORTAL')]: f.lista('SITPORTAL', 'Ativa') });
    assert.ok(f.chamadas.length > 0);
    assert.equal(typeof Bitrix.converter, 'function');
  });
  test('ida e volta: o que campos() monta fica gravado no formato do Bitrix24', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    const uf = await f.bx.campos({ NUMERO: 'SOL-2026-0007', TESE: 'Revisão de veículos', ORCVALOR: 2500.5, VLCAUSA: 100000, LEMBRETES: 3, ACPERC: 30.5, LIMPROT: '2026-12-20', ENVEM: '2026-12-10T14:30:15Z', URGENTE: true, AUDIENCIA: false,
      ADVOGADO: '905', ITENS: ['Extrato', 'Comprovante de renda'], TIPOPED: ['Horas extras', 'FGTS'], COMPROV: { nome: 'comprovante.pdf', base64: b64('%PDF-1.4') } });
    const id = await f.bx.criarNegocio('Indicações', 'Rascunho', { TITLE: 'Caso de teste', ...uf });
    const d = await f.bx.negocio(id, 'Indicações');
    assert.equal(d.ID, String(id));
    assert.equal(d[dx('NUMERO')], 'SOL-2026-0007');
    assert.equal(d[dx('TESE')], f.lista('TESE', 'Revisão de veículos'));
    assert.equal(d[dx('ORCVALOR')], '2500.5|BRL');
    assert.equal(d[dx('VLCAUSA')], '100000|BRL');
    assert.equal(d[dx('LEMBRETES')], '3');
    assert.equal(d[dx('ACPERC')], '30.5');
    assert.equal(d[dx('LIMPROT')], '2026-12-20T03:00:00+03:00');
    assert.equal(d[dx('ENVEM')], '2026-12-10T17:30:15+03:00');
    assert.equal(d[dx('URGENTE')], '1');
    assert.equal(d[dx('AUDIENCIA')], '0');
    assert.equal(d[dx('ADVOGADO')], '905');
    assert.deepEqual(d[dx('ITENS')], ['Extrato', 'Comprovante de renda']);
    assert.deepEqual(d[dx('TIPOPED')], [Number(f.lista('TIPOPED', 'Horas extras')), Number(f.lista('TIPOPED', 'FGTS'))], 'lista de vários volta com os ids em número');
    assert.deepEqual(Object.keys(d[dx('COMPROV')]), ['id', 'showUrl', 'downloadUrl']);
    assert.ok(!(dx('REPCOMP') in d), 'campo de arquivo sem arquivo nem aparece em crm.deal.get');
    assert.equal(d[dx('RESUMO')], '');
    assert.equal(d[dx('REUNIAOEM')], '');
  });
});

describe('negócios', () => {
  test('criarNegocio grava no funil e na etapa pedidos pelo nome', async () => {
    const f = Falso.criar();
    const id = await f.bx.criarNegocio('Indicações', 'Aguardando distribuição', { TITLE: 'Fulano × Banco', COMPANY_ID: 7, ASSIGNED_BY_ID: 905, [dx('NUMERO')]: 'SOL-2026-0001' });
    assert.equal(typeof id, 'number');
    const d = f.negocios.get(id);
    assert.equal(d.CATEGORY_ID, String(IDS.funis['Indicações']));
    assert.equal(d.STAGE_ID, 'C17:FINAL_INVOICE');
    assert.equal(d.STAGE_SEMANTIC_ID, 'P');
    assert.equal(d.CLOSED, 'N');
    assert.equal(d.OPENED, 'Y');
    assert.equal(d.COMPANY_ID, '7');
    assert.equal(d.ASSIGNED_BY_ID, '905');
    // quem chama não escolhe funil nem etapa por fora
    const outro = await f.bx.criarNegocio('Chamados', 'Aberto', { TITLE: 'x', CATEGORY_ID: IDS.funis.Faturas, STAGE_ID: 'C29:WON' });
    assert.equal(f.negocios.get(outro).CATEGORY_ID, String(IDS.funis.Chamados));
    assert.equal(f.negocios.get(outro).STAGE_ID, ETAPAS.Chamados[0].id);
    await recusa(() => f.bx.criarNegocio('Chamados', 'Etapa inventada', { TITLE: 'x' }), null, /não existe no funil Chamados/);
    await recusa(() => f.bx.criarNegocio('Funil inventado', 'Aberto', { TITLE: 'x' }), null, /Funil desconhecido/);
    await recusa(() => f.bx.criarNegocio('Chamados', 'Aberto', 'TITLE=x'), null, /campos são um objeto/);
    await recusa(() => f.bx.criarNegocio('Chamados', 'Aberto', { TITLE: 'x', CAMPO_INVENTADO: 1 }), 502, FORA);      // o falso recusa campo desconhecido
    assert.equal(f.negocios.size, 2);
  });
  test('negocio: bruto, e 404 se não existe, é de outro funil ou o id não presta', async () => {
    const f = Falso.criar();
    const id = f.novo('Indicações', 'Rascunho', { TITLE: 'Caso A', NUMERO: 'SOL-2026-0001' });
    const d = await f.bx.negocio(id, 'Indicações');
    assert.equal(d.TITLE, 'Caso A');
    assert.equal(d[dx('NUMERO')], 'SOL-2026-0001');
    assert.equal((await f.bx.negocio(String(id))).ID, String(id), 'sem funil vale qualquer um dos 7; id em texto serve');
    assert.equal((await f.bx.negocio(id, ['Trabalhista', 'Indicações'])).ID, String(id));
    await recusa(() => f.bx.negocio(id, 'Trabalhista'), 404, SUMIU);
    await recusa(() => f.bx.negocio(id, ['Trabalhista', 'Chamados']), 404, SUMIU);
    await recusa(() => f.bx.negocio(999999), 404, SUMIU);
    await recusa(() => f.bx.negocio(id, 'Funil inventado'), null, /Funil desconhecido/);
    const antes = f.chamadas.length;
    for (const ruim of [0, -1, 1.5, '', 'abc', '12abc', null, undefined, {}, [id], '0012', 1e16]) await recusa(() => f.bx.negocio(ruim), 404, SUMIU);
    assert.equal(f.chamadas.length, antes, 'id que não presta nem sai');
  });
  test('negócio de fora dos 7 funis nunca é entregue', async () => {
    const bx = Bitrix.criar(Falso.BASE, async () => resposta(200, { result: { ID: '5', TITLE: 'Venda de outro funil', CATEGORY_ID: '0' } }));
    await recusa(() => bx.negocio(5), 404, SUMIU);
    const estranho = Bitrix.criar(Falso.BASE, async () => resposta(200, { result: [] }));
    await recusa(() => estranho.negocio(5), 404, SUMIU);
  });
  test('negocios: só o funil pedido, com filtro bruto, ordem e máximo', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 130; i++) f.novo('Indicações', i % 2 ? 'Rascunho' : 'Aguardando distribuição', { TITLE: `Caso ${String(i).padStart(3, '0')}`, ADVOGADO: i <= 10 ? '905' : '907', DATE_CREATE: i <= 100 ? '2026-11-15T10:00:00-03:00' : '2026-12-05T10:00:00-03:00' });
    for (let i = 1; i <= 5; i++) f.novo('Trabalhista', 'Novo lead', { TITLE: `Lead ${i}`, ADVOGADO: '905' });
    f.chamadas.length = 0;
    const todos = await f.bx.negocios('Indicações');
    assert.equal(todos.length, 130, 'acima de 100: três páginas');
    assert.deepEqual(paginas(f, 'crm.deal.list'), [0, 50, 100]);
    assert.deepEqual(pedidos(f, 'crm.deal.list')[0].params.select, ['*', 'UF_*']);
    assert.ok(todos.every((d) => d.CATEGORY_ID === String(IDS.funis['Indicações'])));
    assert.ok(Number(todos[0].ID) > Number(todos[129].ID), 'sem ordem pedida: do mais novo para o mais antigo');
    assert.ok(dx('ADVOGADO') in todos[0], 'vem com os campos do projeto');
    assert.equal((await f.bx.negocios('Indicações', { [dx('ADVOGADO')]: '905' })).length, 10);
    assert.equal((await f.bx.negocios('Indicações', { '>=DATE_CREATE': '2026-12-01' })).length, 30);
    assert.equal((await f.bx.negocios('Indicações', { STAGE_ID: await f.bx.etapa('Indicações', 'Rascunho'), [dx('ADVOGADO')]: '907' })).length, 60);
    assert.deepEqual((await f.bx.negocios('Indicações', { [dx('ADVOGADO')]: '905' }, { ordem: { TITLE: 'ASC' } })).map((d) => d.TITLE).slice(0, 3), ['Caso 001', 'Caso 002', 'Caso 003']);
    assert.equal((await f.bx.negocios('Indicações', {}, { max: 7 })).length, 7);
    // corte que o chamador quer (sonda "existe algum?") não vai para o registro; o corte comum continua avisando
    const calado = await comLog(() => f.bx.negocios('Indicações', {}, { max: 1, quieto: true }));
    assert.equal(calado.valor.length, 1);
    assert.equal(calado.linhas.length, 0, 'quieto: sem aviso de corte');
    assert.match((await comLog(() => f.bx.negocios('Indicações', {}, { max: 1 }))).linhas.join('\n'), /passou de 1 itens/);
    // o funil pedido manda: filtro nenhum leva a outro funil
    assert.equal((await f.bx.negocios('Trabalhista', { CATEGORY_ID: IDS.funis['Indicações'] })).length, 5);
    assert.equal((await f.bx.negocios('Chamados')).length, 0);
    await recusa(() => f.bx.negocios('Funil inventado'), null, /Funil desconhecido/);
    for (const ruim of [null, 'x', ['a'], 7]) await recusa(() => f.bx.negocios('Indicações', ruim), null, /filtro é um objeto/);
  });
  test('negocios com select: consulta barata — os campos pedidos, mais ID, CATEGORY_ID e STAGE_ID; select que não presta é erro de quem chamou', async () => {
    const f = Falso.criar();
    const a = f.novo('Indicações', 'Rascunho', { TITLE: 'Caso A', ADVOGADO: '905', NUMERO: 'SOL-2026-0001', RESUMO: 'Resumo longo do caso A.' });
    f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Caso B', ADVOGADO: '907' });
    const lead = f.novo('Trabalhista', 'Novo lead', { TITLE: 'Lead' });
    const IND = String(IDS.funis['Indicações']);
    f.chamadas.length = 0;
    // a sonda "existe algum?": um negócio só, com o ID — o cliente junta CATEGORY_ID (é por ele que confere o funil) e STAGE_ID
    const sonda = await comLog(() => f.bx.negocios('Indicações', {}, { max: 1, quieto: true, select: ['ID'] }));
    assert.equal(sonda.valor.length, 1);
    assert.deepEqual(Object.keys(sonda.valor[0]).sort(), ['CATEGORY_ID', 'ID', 'STAGE_ID'], 'nada de negócio completo');
    assert.equal(sonda.linhas.length, 0);
    assert.deepEqual(pedidos(f, 'crm.deal.list').map((c) => c.params.select), [['ID', 'CATEGORY_ID', 'STAGE_ID']]);
    // campos padrão e do projeto pelo nome bruto; repetido não se repete; filtro, ordem e funil continuam valendo
    const l = await f.bx.negocios('Indicações', { [dx('ADVOGADO')]: '905' }, { select: ['TITLE', dx('NUMERO'), 'ID', 'TITLE'] });
    assert.deepEqual(l, [{ ID: String(a), TITLE: 'Caso A', CATEGORY_ID: IND, STAGE_ID: f.etapa('Indicações', 'Rascunho'), [dx('NUMERO')]: 'SOL-2026-0001' }]);
    assert.deepEqual(pedidos(f, 'crm.deal.list').at(-1).params.select, ['ID', 'CATEGORY_ID', 'STAGE_ID', 'TITLE', dx('NUMERO')]);
    assert.deepEqual((await f.bx.negocios('Indicações', {}, { select: [], ordem: { ID: 'ASC' } })).map((d) => d.ID), [String(a), String(a + 1)], 'lista vazia: só os três de sempre');
    assert.deepEqual(await f.bx.negocios('Trabalhista', { CATEGORY_ID: IND }, { select: ['ID'] }), [{ ID: String(lead), CATEGORY_ID: String(IDS.funis.Trabalhista), STAGE_ID: f.etapa('Trabalhista', 'Novo lead') }]);
    assert.deepEqual(await f.bx.negocios('Indicações', { ID: [] }, { select: ['ID'] }), [], 'filtro que não casa nada continua sem pedido');
    // sem select, como sempre: tudo, para os mapeadores do domínio
    const tudo = await f.bx.negocios('Indicações', { ID: a });
    assert.deepEqual(pedidos(f, 'crm.deal.list').at(-1).params.select, ['*', 'UF_*']);
    assert.equal(tudo[0][dx('RESUMO')], 'Resumo longo do caso A.');
    const antes = f.chamadas.length;
    for (const ruim of ['ID', [''], ['id'], [7], [null], ['TITLE, UF_*'], { ID: true }, null]) await recusa(() => f.bx.negocios('Indicações', {}, { select: ruim }), null, /select é uma lista de campos brutos/);
    assert.equal(f.chamadas.length, antes, 'select que não presta nem sai');
  });
  test('filtro: as armadilhas do Bitrix24 não passam caladas', async () => {
    const f = Falso.criar();
    const a = f.novo('Indicações', 'Rascunho', { TITLE: 'Com advogado', ADVOGADO: '905', ENVEM: '2026-12-10T14:30:15Z', LIMPROT: '2026-12-20' });
    const b = f.novo('Indicações', 'Rascunho', { TITLE: 'Sem advogado' });
    const ids = (l) => l.map((d) => Number(d.ID)).sort();
    f.chamadas.length = 0;
    // lista vazia: "igual a nenhum" não devolve nada e nem chama; "diferente de nenhum" sai do filtro
    assert.deepEqual(await f.bx.negocios('Indicações', { ID: [] }), []);
    assert.deepEqual(await f.bx.negocios('Indicações', { ID: [null, '', undefined] }), []);
    assert.equal(f.chamadas.length, 0);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { '!ID': [] })), [a, b]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { ID: [a, '', null] })), [a]);
    // "" e undefined: erro de quem chamou (o Bitrix24 devolveria tudo)
    for (const filtro of [{ [dx('ADVOGADO')]: '' }, { [`=${dx('ADVOGADO')}`]: '' }, { [dx('ADVOGADO')]: undefined }, { '>=DATE_CREATE': undefined }, { COMPANY_ID: undefined }]) await recusa(() => f.bx.negocios('Indicações', filtro), null, /veio sem valor/);
    // campo vazio: false ou null
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [dx('ADVOGADO')]: false })), [b]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [dx('ADVOGADO')]: null })), [b]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`!${dx('ADVOGADO')}`]: false })), [a]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`!${dx('ADVOGADO')}`]: '' })), [a]);
    // campo de data e hora do projeto: o cliente reescreve o instante na hora de Brasília, sem fuso
    f.chamadas.length = 0;
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`>=${dx('ENVEM')}`]: '2026-12-10T14:30:15Z' })), [a]);
    assert.equal(pedidos(f, 'crm.deal.list')[0].params.filter[`>=${dx('ENVEM')}`], '2026-12-10T11:30:15');
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`>=${dx('ENVEM')}`]: '2026-12-10T17:30:16+03:00' })), []);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`<=${dx('ENVEM')}`]: new Date('2026-12-10T14:30:15Z') })), [a]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`>=${dx('ENVEM')}`]: '2026-12-10' })), [a], 'só o dia: meia-noite de Brasília');
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { [`<=${dx('LIMPROT')}`]: new Date('2026-12-21T01:00:00Z') })), [a], 'Date em campo de data vira o dia de Brasília');
    assert.equal(pedidos(f, 'crm.deal.list').at(-1).params.filter[`<=${dx('LIMPROT')}`], '2026-12-20');
    // direto no Bitrix24 de mentira (sem passar por negocios) as mesmas armadilhas são recusadas, para o teste quebrar
    for (const [filtro, codigo] of [[{ ID: [] }, 'FALSO_FILTRO_VAZIO'], [{ TITLE: '' }, 'FALSO_FILTRO_VAZIO'], [{ [`>=${dx('ENVEM')}`]: '2026-12-10T14:30:15Z' }, 'FALSO_FILTRO_FUSO'],
      [{ [`>${dx('ORCVALOR')}`]: 100 }, 'FALSO_FILTRO_DINHEIRO'], [{ CAMPO_INVENTADO: 1 }, 'FALSO_CAMPO_DESCONHECIDO']]) {
      assert.equal((await recusa(() => f.bx.todos('crm.deal.list', { filter: filtro }), 502, FORA)).erro.codigo, codigo);
    }
  });
  test('filtro por DATE_CREATE e os outros instantes padrão: dia e hora sem fuso saem com o fuso de Brasília escrito', async () => {
    const f = Falso.criar({ relogio: relogio('2026-12-12T15:00:00Z') });
    const antes = f.novo('Indicações', 'Rascunho', { TITLE: 'Criado às 22h do dia 10 em Brasília', DATE_CREATE: '2026-12-10T22:00:00-03:00' });      // no fuso do portal já era dia 11
    const hoje = f.novo('Indicações', 'Rascunho', { TITLE: 'Criado agora' });
    const ids = (l) => l.map((d) => Number(d.ID)).sort();
    f.chamadas.length = 0;
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { '<DATE_CREATE': '2026-12-11' })), [antes], 'o dia é o de Brasília, não o do portal');
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { '>=DATE_CREATE': '2026-12-11' })), [hoje]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { '>=DATE_CREATE': '2026-12-10T22:00', '<DATE_CREATE': '2026-12-10T22:00:01' })), [antes]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { '>DATE_CREATE': '2026-12-11T01:00:00Z', '<=DATE_MODIFY': new Date('2026-12-12T15:00:00Z') })), [hoje]);
    assert.deepEqual(ids(await f.bx.negocios('Indicações', { '>=MOVED_TIME': '2026-12-12T12:00', '<LAST_ACTIVITY_TIME': '2026-12-13' })), [hoje]);
    assert.deepEqual(pedidos(f, 'crm.deal.list').map((p) => { const { CATEGORY_ID, ...resto } = p.params.filter; return resto; }), [
      { '<DATE_CREATE': '2026-12-11T00:00:00-03:00' }, { '>=DATE_CREATE': '2026-12-11T00:00:00-03:00' },
      { '>=DATE_CREATE': '2026-12-10T22:00:00-03:00', '<DATE_CREATE': '2026-12-10T22:00:01-03:00' },
      { '>DATE_CREATE': '2026-12-10T22:00:00-03:00', '<=DATE_MODIFY': '2026-12-12T12:00:00-03:00' },
      { '>=MOVED_TIME': '2026-12-12T12:00:00-03:00', '<LAST_ACTIVITY_TIME': '2026-12-13T00:00:00-03:00' },
    ]);
    // campo padrão que é só data passa como veio
    f.chamadas.length = 0;
    await f.bx.negocios('Indicações', { '>=CLOSEDATE': '2026-12-01' });
    assert.equal(pedidos(f, 'crm.deal.list')[0].params.filter['>=CLOSEDATE'], '2026-12-01');
    // empresas() faz o mesmo acerto
    f.empresa({ nome: 'Parceira' });
    assert.equal((await f.bx.empresas({ '>=DATE_CREATE': '2026-12-12' })).length, 1);
    assert.equal((await f.bx.empresas({ '>=DATE_CREATE': '2026-12-12T12:00:01' })).length, 0);
    assert.deepEqual(pedidos(f, 'crm.company.list').map((p) => p.params.filter['>=DATE_CREATE']), ['2026-12-12T00:00:00-03:00', '2026-12-12T12:00:01-03:00']);
    // direto no Bitrix24 de mentira, sem fuso é recusado: o de verdade não leria como hora de Brasília
    for (const semFuso of ['2026-12-11', '2026-12-10T22:00:00']) assert.equal((await recusa(() => f.bx.todos('crm.deal.list', { filter: { '<DATE_CREATE': semFuso } }), 502, FORA)).erro.codigo, 'FALSO_FILTRO_SEM_FUSO', semFuso);
    assert.equal((await f.bx.todos('crm.deal.list', { filter: { '<DATE_CREATE': '2026-12-11T00:00:00-03:00' } })).length, 1);
  });
  test('mudarNegocio, moverNegocio e apagarNegocio', async () => {
    const f = Falso.criar();
    const id = f.novo('Indicações', 'Rascunho', { TITLE: 'Caso A' });
    await f.bx.mudarNegocio(id, { TITLE: 'Caso A (mudado)', ...(await f.bx.campos({ ORCVALOR: 1999.99, URGENTE: true })) });
    assert.equal(f.negocios.get(id).TITLE, 'Caso A (mudado)');
    assert.equal(f.negocios.get(id)[dx('ORCVALOR')], '1999.99|BRL');
    const antes = f.chamadas.length;
    await f.bx.mudarNegocio(id, {});
    assert.equal(f.chamadas.length, antes, 'sem campos, sem pedido');
    await f.bx.moverNegocio(id, 'Indicações', 'Aguardando distribuição', await f.bx.campos({ DISTEM: '2026-12-11T10:00:00-03:00' }));
    assert.equal(f.negocios.get(id).STAGE_ID, 'C17:FINAL_INVOICE');
    assert.equal(f.negocios.get(id).PREVIOUS_STAGE_ID, 'C17:NEW');
    assert.equal(f.negocios.get(id)[dx('DISTEM')], '2026-12-11T16:00:00+03:00');
    await f.bx.moverNegocio(id, 'Indicações', 'Encerrada com êxito');
    assert.deepEqual([f.negocios.get(id).STAGE_SEMANTIC_ID, f.negocios.get(id).CLOSED], ['S', 'Y']);
    await recusa(() => f.bx.moverNegocio(id, 'Indicações', 'Novo lead'), null, /não existe no funil/);
    // etapa de outro funil: o Bitrix24 de verdade responderia que gravou sem mudar nada; o cliente confere o funil antes e não grava
    f.chamadas.length = 0;
    await recusa(() => f.bx.moverNegocio(id, 'Trabalhista', 'Novo lead', { COMMENTS: 'não pode gravar' }), 404, SUMIU);
    await recusa(() => f.bx.moverNegocio(999999, 'Indicações', 'Rascunho'), 404, SUMIU);
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.get', 'crm.deal.get'], 'só a leitura que confere o funil');
    assert.deepEqual([f.negocios.get(id).STAGE_ID, f.negocios.get(id).COMMENTS], ['C17:WON', null], 'recusa não deixa nada pela metade');
    // direto, sem passar por moverNegocio, o Bitrix24 de mentira recusa a etapa de outro funil e a troca de funil
    assert.equal((await recusa(() => f.bx.mudarNegocio(id, { STAGE_ID: 'C21:NEW', COMMENTS: 'x' }), 502, FORA)).erro.codigo, 'FALSO_ETAPA_DE_OUTRO_FUNIL');
    assert.equal((await recusa(() => f.bx.mudarNegocio(id, { CATEGORY_ID: IDS.funis.Trabalhista }), 502, FORA)).erro.codigo, 'FALSO_MUDANCA_DE_FUNIL');
    assert.deepEqual([f.negocios.get(id).STAGE_ID, f.negocios.get(id).COMMENTS, f.negocios.get(id).CATEGORY_ID], ['C17:WON', null, '17']);
    await recusa(() => f.bx.mudarNegocio(id, 'TITLE'), null, /campos são um objeto/);
    await recusa(() => f.bx.mudarNegocio(999999, { TITLE: 'x' }), 404, SUMIU);
    await recusa(() => f.bx.mudarNegocio('abc', { TITLE: 'x' }), 404, SUMIU);
    await f.bx.apagarNegocio(id);
    assert.equal(f.negocios.has(id), false);
    await recusa(() => f.bx.apagarNegocio(id), 404, SUMIU);
    await recusa(() => f.bx.negocio(id), 404, SUMIU);
  });
  test('campo de arquivo: "" não limpa no Bitrix24; o cliente descobre o arquivo e manda tirar', async () => {
    const f = Falso.criar();
    const id = await f.bx.criarNegocio('Faturas', 'A vencer', { TITLE: 'Fatura', ...(await f.bx.campos({ COMPROV: { nome: 'c.pdf', base64: b64('%PDF-1') }, REPCOMP: '' })) });
    const arquivo = f.negocios.get(id)[dx('COMPROV')].id;
    assert.ok(!(dx('REPCOMP') in f.negocios.get(id)));
    f.chamadas.length = 0;
    await f.bx.mudarNegocio(id, await f.bx.campos({ COMPROV: '', REPCOMP: null, NUMERO: 'F-1' }));
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.get', 'crm.deal.update']);
    assert.deepEqual(f.chamadas[1].params.fields, { [dx('COMPROV')]: { id: arquivo, remove: 'Y' }, [dx('NUMERO')]: 'F-1' }, 'o campo que já estava vazio sai do pedido');
    assert.ok(!(dx('COMPROV') in f.negocios.get(id)));
    // nada para limpar: lê, e não grava
    f.chamadas.length = 0;
    await f.bx.mudarNegocio(id, await f.bx.campos({ COMPROV: '' }));
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.get']);
    // trocar o arquivo não precisa de leitura
    f.chamadas.length = 0;
    await f.bx.mudarNegocio(id, await f.bx.campos({ COMPROV: { nome: 'novo.pdf', base64: b64('%PDF-2') } }));
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.update']);
    assert.notEqual(f.negocios.get(id)[dx('COMPROV')].id, arquivo);
    await recusa(() => f.bx.mudarNegocio(999999, { [dx('COMPROV')]: '' }), 404, SUMIU);
    // direto no Bitrix24 de mentira, "" em campo de arquivo é recusado (no de verdade o arquivo ficaria, calado)
    assert.equal((await recusa(() => f.bx.chamar('crm.deal.update', { id, fields: { [dx('COMPROV')]: '' } }), 502)).erro.codigo, 'FALSO_ARQUIVO_NAO_LIMPA');
  });
});

describe('pessoas', () => {
  test('usuarios: só os ativos, todas as páginas, guardados 5 minutos', async () => {
    const r = relogio(), f = Falso.criar({ relogio: r });
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes', cargo: 'Advogada' });
    f.usuario({ id: 902, nome: 'Carlos Mendes' });
    f.usuario({ id: 950, nome: 'Quem Saiu', ativo: false });
    for (let i = 1; i <= 118; i++) f.usuario({ id: 2000 + i, nome: `Pessoa ${i}` });
    const l = await f.bx.usuarios();
    assert.equal(l.length, 120, 'acima de 100: três páginas, sem o inativo');
    assert.equal(pedidos(f, 'user.get').length, 3);
    assert.deepEqual(l.find((u) => u.id === '905'), { id: '905', nome: 'Dra. Beatriz Lopes', cargo: 'Advogada', ativo: true });
    assert.deepEqual(l.find((u) => u.id === '902'), { id: '902', nome: 'Carlos Mendes', cargo: '', ativo: true });
    assert.ok(!l.some((u) => u.id === '950'));
    l[0].nome = 'alterado por quem recebeu';
    assert.notEqual((await f.bx.usuarios())[0].nome, 'alterado por quem recebeu', 'quem recebe a lista não mexe na guardada');
    assert.equal(pedidos(f, 'user.get').length, 3, 'segunda chamada sai do que está guardado');
    r.avanca(5 * 60000 + 1000);
    await f.bx.usuarios();
    assert.equal(pedidos(f, 'user.get').length, 6, 'passou dos 5 minutos');
    f.bx.limparCache();
    await f.bx.usuarios();
    assert.equal(pedidos(f, 'user.get').length, 9);
  });
  test('nomeUsuario: ativo sai da lista guardada; quem saiu é buscado pelo id; quem não existe é vazio', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    f.usuario({ id: 950, nome: 'Quem Saiu', ativo: false });
    assert.equal(await f.bx.nomeUsuario(905), 'Dra. Beatriz Lopes');
    assert.equal(await f.bx.nomeUsuario('905'), 'Dra. Beatriz Lopes');
    assert.equal(pedidos(f, 'user.get').length, 1);
    assert.equal(await f.bx.nomeUsuario(950), 'Quem Saiu');
    assert.equal(await f.bx.nomeUsuario(950), 'Quem Saiu');
    assert.equal(pedidos(f, 'user.get').length, 2, 'a busca avulsa também fica guardada');
    assert.equal(await f.bx.nomeUsuario(999999), '');
    const antes = f.chamadas.length;
    for (const ruim of [0, '', null, undefined, 'abc', -3]) assert.equal(await f.bx.nomeUsuario(ruim), '');
    assert.equal(f.chamadas.length, antes);
  });
  test('contatos: mapa por id, em lotes de 50', async () => {
    const f = Falso.criar();
    const ana = f.contato({ nome: 'Ana Maria da Silva', cpf: '123.456.789-09', telefone: '(51) 99999-0000', email: 'ana@exemplo.invalid', lgpdEm: '2026-12-01T12:00:00Z' });
    const rui = f.contato({ nome: 'Rui' });
    const m = await f.bx.contatos([ana, String(rui), ana, 0, 'x', null, 999999]);
    assert.equal(m.size, 2);
    assert.deepEqual(m.get(ana), { id: ana, nome: 'Ana Maria da Silva', cpf: '12345678909', telefone: '51999990000', email: 'ana@exemplo.invalid', lgpdEm: '2026-12-01T15:00:00+03:00' });
    assert.deepEqual(m.get(String(rui)), { id: rui, nome: 'Rui', cpf: '', telefone: '', email: '', lgpdEm: '' }, 'a chave serve em número ou em texto');
    assert.equal(pedidos(f, 'crm.contact.list').length, 1);
    f.chamadas.length = 0;
    assert.equal((await f.bx.contatos([])).size, 0);
    assert.equal((await f.bx.contatos(undefined)).size, 0);
    assert.equal((await f.bx.contatos(['abc', 0])).size, 0);
    assert.equal(f.chamadas.length, 0, 'sem id válido, sem pedido');
    assert.equal((await f.bx.contatos(ana)).size, 1, 'um id solto também serve');
    const muitos = Array.from({ length: 119 }, (_, i) => f.contato({ nome: `Cliente ${i + 1}` }));
    f.chamadas.length = 0;
    assert.equal((await f.bx.contatos([ana, ...muitos])).size, 120);
    assert.equal(pedidos(f, 'crm.contact.list').length, 3, '120 ids: três lotes de até 50');
    assert.ok(pedidos(f, 'crm.contact.list').every((c) => c.params.filter.ID.length <= 50));
  });
  test('contatoPorDoc acha pelo CPF, com ou sem pontuação, e nunca procura CPF incompleto', async () => {
    const f = Falso.criar();
    const ana = f.contato({ nome: 'Ana Silva', cpf: '12345678909' });
    const rui = await f.bx.chamar('crm.contact.add', { fields: { NAME: 'Rui', LAST_NAME: 'Souza', [CPF]: '987.654.321-00' } });       // gravado com pontos, como alguém digitaria no Bitrix24
    f.contato({ nome: 'Sem Documento' });
    assert.equal((await f.bx.contatoPorDoc('123.456.789-09')).id, ana);
    assert.equal((await f.bx.contatoPorDoc('12345678909')).nome, 'Ana Silva');
    assert.deepEqual(await f.bx.contatoPorDoc('98765432100'), { id: rui, nome: 'Rui Souza', cpf: '98765432100', telefone: '', email: '', lgpdEm: '' });
    assert.equal(await f.bx.contatoPorDoc('11122233344'), null);
    const antes = f.chamadas.length;
    for (const incompleto of ['', null, undefined, '123', '1234567890', '123456789012', 'abc']) assert.equal(await f.bx.contatoPorDoc(incompleto), null);
    assert.equal(f.chamadas.length, antes, 'CPF incompleto não vira filtro vazio');
  });
  test('criarContato', async () => {
    const f = Falso.criar();
    const id = await f.bx.criarContato({ nome: '  Ana  Maria da Silva ', cpf: '123.456.789-09', telefone: '(51) 99999-0000', email: ' ana@exemplo.invalid ' });
    const c = f.contatos.get(id);
    assert.deepEqual([c.NAME, c.LAST_NAME, c[CPF], c.OPENED], ['Ana', 'Maria da Silva', '12345678909', 'Y']);
    assert.deepEqual(c.PHONE.map((x) => [x.VALUE, x.VALUE_TYPE]), [['51999990000', 'MOBILE']]);
    assert.deepEqual(c.EMAIL.map((x) => [x.VALUE, x.VALUE_TYPE]), [['ana@exemplo.invalid', 'WORK']]);
    assert.deepEqual((await f.bx.contatos([id])).get(id), { id, nome: 'Ana Maria da Silva', cpf: '12345678909', telefone: '51999990000', email: 'ana@exemplo.invalid', lgpdEm: '' });
    const so = f.contatos.get(await f.bx.criarContato({ nome: 'Rui' }));
    assert.deepEqual([so.NAME, so.LAST_NAME || '', so[CPF], so.PHONE, so.EMAIL], ['Rui', '', '', undefined, undefined]);
    for (const sem of [{}, { nome: '' }, { nome: '   ' }, undefined]) await recusa(() => f.bx.criarContato(sem), 400, 'Informe o nome do cliente.');
    assert.equal(f.contatos.size, 2);
  });
  test('contatoPorDoc também acha o cliente pessoa jurídica pelo CNPJ, no mesmo campo, nas duas grafias', async () => {
    const f = Falso.criar();
    const loja = f.contato({ nome: 'Loja Estrela Móveis Ltda', cpf: '11.444.777/0001-61' });                // o ajudante guarda só os dígitos
    const padaria = await f.bx.chamar('crm.contact.add', { fields: { NAME: 'Padaria', LAST_NAME: 'Pão Quente Ltda', [CPF]: '11.222.333/0001-81',
      PHONE: [{ VALUE: '5133334444', VALUE_TYPE: 'WORK' }] } });                                           // gravado com a pontuação, como alguém digitaria no Bitrix24
    f.contato({ nome: 'Ana Silva', cpf: '12345678909' });
    f.chamadas.length = 0;
    assert.equal((await f.bx.contatoPorDoc('11444777000161')).id, loja);
    assert.equal((await f.bx.contatoPorDoc('11.444.777/0001-61')).nome, 'Loja Estrela Móveis Ltda');
    assert.deepEqual(await f.bx.contatoPorDoc('11222333000181'), { id: padaria, nome: 'Padaria Pão Quente Ltda', cpf: '11222333000181', telefone: '5133334444', email: '', lgpdEm: '' });
    assert.deepEqual(pedidos(f, 'crm.contact.list').at(-1).params.filter, { [CPF]: ['11222333000181', '11.222.333/0001-81'] }, 'as duas grafias num pedido só');
    assert.equal(await f.bx.contatoPorDoc('11.222.333/0001-82'), null);
    assert.equal(pedidos(f, 'crm.contact.list').length, 4, 'uma busca por documento');
    // o que volta é conferido dígito a dígito: resposta com outro documento não passa por este cliente
    const estranho = Bitrix.criar(Falso.BASE, async () => resposta(200, { result: [{ ID: '5', NAME: 'Outro', [CPF]: '11.222.333/0001-99' }, { ID: '6', NAME: 'Sem documento', [CPF]: null }] }));
    assert.equal(await estranho.contatoPorDoc('11222333000181'), null);
    assert.equal(await estranho.contatoPorDoc('12345678909'), null);
    const antes = f.chamadas.length;
    for (const incompleto of ['1122233300018', '112223330001811', '11.222.333/0001', '11222333000181000']) assert.equal(await f.bx.contatoPorDoc(incompleto), null);
    assert.equal(f.chamadas.length, antes, 'documento que não tem 11 nem 14 dígitos não vira filtro');
  });
  test('criarContato grava o consentimento (LGPD) com o acerto de fuso de campos(); valor que não é data e hora é erro de quem chamou', async () => {
    const f = Falso.criar();
    const ana = await f.bx.criarContato({ nome: 'Ana Maria', cpf: '12345678909', telefone: '51999990000', lgpdEm: '2026-12-12T14:30:00Z' });
    assert.equal(pedidos(f, 'crm.contact.add').at(-1).params.fields[dx('LGPDEM')], '2026-12-12T11:30:00-03:00', 'sai com o fuso de Brasília escrito');
    assert.equal(new Date((await f.bx.contatos([ana])).get(ana).lgpdEm).toISOString(), '2026-12-12T14:30:00.000Z', 'o instante é o mesmo');
    // 'AAAA-MM-DDTHH:MM' sem fuso é a hora de Brasília, como em campos()
    const rui = await f.bx.criarContato({ nome: 'Rui', lgpdEm: '2026-12-12T09:12' });
    assert.equal(new Date((await f.bx.contatos([rui])).get(rui).lgpdEm).toISOString(), '2026-12-12T12:12:00.000Z');
    // sem consentimento (ou vazio): o campo nem vai
    for (const sem of [undefined, null, '']) {
      const id = await f.bx.criarContato({ nome: 'Sem consentimento', lgpdEm: sem });
      assert.equal(dx('LGPDEM') in pedidos(f, 'crm.contact.add').at(-1).params.fields, false, String(sem));
      assert.equal((await f.bx.contatos([id])).get(id).lgpdEm, '');
    }
    const antes = f.contatos.size;
    for (const ruim of ['ontem', '2026-12-12', 1734000000000, true]) await recusa(() => f.bx.criarContato({ nome: 'Ana', lgpdEm: ruim }), null, /LGPDEM \(data e hora\)/);
    assert.equal(f.contatos.size, antes, 'consentimento que não presta não cria o contato');
  });
  test('mudarContato grava só o que vier: telefone e e-mail entram como mais um, o consentimento com o fuso de campos(); 404 para quem não existe', async () => {
    const f = Falso.criar();
    const id = f.contato({ nome: 'Rui Souza', cpf: '98765432100', email: 'rui@antigo.invalid' });
    f.chamadas.length = 0;
    await f.bx.mudarContato(id, { telefone: '(51) 98888-7777', lgpdEm: '2026-12-12T09:12' });
    assert.deepEqual(pedidos(f, 'crm.contact.update').map((c) => c.params), [{ id, fields: { PHONE: [{ VALUE: '51988887777', VALUE_TYPE: 'MOBILE' }], [dx('LGPDEM')]: '2026-12-12T09:12:00-03:00' } }]);
    const lido = (await f.bx.contatos([id])).get(id);
    assert.deepEqual({ ...lido, lgpdEm: new Date(lido.lgpdEm).toISOString() }, { id, nome: 'Rui Souza', cpf: '98765432100', telefone: '51988887777', email: 'rui@antigo.invalid', lgpdEm: '2026-12-12T12:12:00.000Z' });
    // o e-mail que já estava fica: o novo entra como mais um (id em texto também serve)
    await f.bx.mudarContato(String(id), { email: ' rui@novo.invalid ' });
    assert.deepEqual(f.contatos.get(id).EMAIL.map((x) => [x.VALUE, x.VALUE_TYPE]), [['rui@antigo.invalid', 'WORK'], ['rui@novo.invalid', 'WORK']]);
    assert.deepEqual([f.contatos.get(id).NAME, f.contatos.get(id)[CPF]], ['Rui', '98765432100'], 'o resto do contato não muda');
    // vazio não grava nada; sem nada a gravar, nem pede
    const antes = f.chamadas.length;
    await f.bx.mudarContato(id, {});
    await f.bx.mudarContato(id, { telefone: '', email: '   ', lgpdEm: undefined });
    assert.equal(f.chamadas.length, antes);
    // '' ou null no consentimento apaga
    await f.bx.mudarContato(id, { lgpdEm: null });
    assert.equal((await f.bx.contatos([id])).get(id).lgpdEm, '');
    // contato que não existe e id que não presta: 404 (o que não presta nem sai)
    await recusa(() => f.bx.mudarContato(999999, { telefone: '51988887777' }), 404, SUMIU);
    const depois = f.chamadas.length;
    for (const ruim of [0, -1, 'abc', null, undefined]) await recusa(() => f.bx.mudarContato(ruim, { telefone: '51988887777' }), 404, SUMIU);
    assert.equal(f.chamadas.length, depois);
    // erro de quem chamou: chave fora das três, campos que não são objeto, consentimento que não é data e hora — nada é gravado
    await recusa(() => f.bx.mudarContato(id, { telefone: '51977776666', nome: 'Outro' }), null, /campo desconhecido "nome"/);
    for (const ruim of ['telefone', null, ['51977776666']]) await recusa(() => f.bx.mudarContato(id, ruim), null, /objeto \{ telefone, email, lgpdEm \}/);
    await recusa(() => f.bx.mudarContato(id, { telefone: '51977776666', lgpdEm: 'ontem' }), null, /LGPDEM \(data e hora\)/);
    assert.equal(f.chamadas.length, depois);
    assert.equal(f.contatos.get(id).PHONE.length, 1);
    // Bitrix24 fora do ar não é "contato não existe"
    f.falhar('crm.contact.update', 1);
    await recusa(() => f.bx.mudarContato(id, { telefone: '51977776666' }), 502, FORA);
  });
  test('corrigirContato: o valor corrigido vira o principal; o que já estava mais abaixo troca de lugar; igual ou vazio não grava', async () => {
    const f = Falso.criar(), id = f.contato({ nome: 'Rui Souza', cpf: '98765432100', telefone: '51911112222' });
    await f.bx.mudarContato(id, { telefone: '51933334444' });
    const fones = () => f.contatos.get(id).PHONE.map((x) => x.VALUE);
    assert.deepEqual(await f.bx.corrigirContato(id, { telefone: '(51) 95555-6666', email: 'rui@novo.invalid' }), { telefone: true, email: true });
    assert.deepEqual(fones(), ['51955556666', '51933334444'], 'o errado sai, o outro fica');
    assert.deepEqual((await f.bx.contatos([id])).get(id).email, 'rui@novo.invalid', 'sem e-mail, entra como o primeiro');
    assert.deepEqual(await f.bx.corrigirContato(id, { telefone: '51933334444' }), { telefone: true });
    assert.deepEqual(fones(), ['51933334444', '51955556666'], 'número que já estava na lista é promovido e nenhum se perde');
    const antes = f.contatos.get(id).DATE_MODIFY, chamadas = pedidos(f, 'crm.contact.update').length;
    assert.deepEqual(await f.bx.corrigirContato(id, { telefone: '51 93333-4444', email: 'RUI@novo.invalid' }), {});
    assert.deepEqual(await f.bx.corrigirContato(id, {}), {});
    assert.equal(pedidos(f, 'crm.contact.update').length, chamadas); assert.equal(f.contatos.get(id).DATE_MODIFY, antes);
    await recusa(() => f.bx.corrigirContato(999999, { telefone: '51988887777' }), 404, SUMIU);
  });
  test('empresas e empresa: registro já convertido', async () => {
    const f = Falso.criar();
    const a = f.empresa({ nome: 'Banco Parceiro', cnpj: '11.222.333/0001-81', codigo: 'P-001', pacote: 1500, diaVenc: 10, finEmail: 'fin@parceira.invalid', finWhats: '51900000000', sitPortal: 'Ativa', termosEm: '2026-11-01T12:00:00Z', termosVenc: '2027-11-01' });
    const b = f.empresa({ nome: 'Alfa Financeira' });
    const c = f.empresa({ nome: 'Cliente comum', tipo: 'CUSTOMER' });
    const l = await f.bx.empresas();
    assert.deepEqual(l.map((e) => e.nome), ['Alfa Financeira', 'Banco Parceiro', 'Cliente comum'], 'por nome, quando não se pede ordem');
    assert.deepEqual(l[1], { id: a, nome: 'Banco Parceiro', tipo: 'PARTNER', codigo: 'P-001', cnpj: '11222333000181', pacote: 1500, diaVenc: 10, finEmail: 'fin@parceira.invalid', finWhats: '51900000000', sitPortal: 'Ativa',
      termosEm: '2026-11-01T15:00:00+03:00', termosVenc: '2027-11-01' });
    assert.deepEqual(l[0], { id: b, nome: 'Alfa Financeira', tipo: 'PARTNER', codigo: '', cnpj: '', pacote: 0, diaVenc: 0, finEmail: '', finWhats: '', sitPortal: '', termosEm: '', termosVenc: '' });
    assert.deepEqual((await f.bx.empresas({ COMPANY_TYPE: IDS.tipoEmpresaParceira })).map((e) => e.id).sort(), [a, b].sort());
    assert.deepEqual((await f.bx.empresas({}, { ordem: { ID: 'DESC' }, max: 2 })).map((e) => e.id), [c, b]);
    assert.deepEqual(await f.bx.empresa(a), l[1]);
    assert.deepEqual(await f.bx.empresa(String(b)), l[0]);
    for (const nada of [999999, 0, '', null, 'abc']) assert.equal(await f.bx.empresa(nada), null);
    assert.deepEqual(await f.bx.empresas({ ID: [] }), []);
    await recusa(() => f.bx.empresas({ [dx('CODIGO')]: '' }), null, /veio sem valor/);
    await recusa(() => f.bx.empresas('PARTNER'), null, /filtro é um objeto/);
    for (let i = 1; i <= 120; i++) f.empresa({ nome: `Parceira ${String(i).padStart(3, '0')}` });
    assert.equal((await f.bx.empresas()).length, 123, 'acima de 100: todas as páginas');
    f.falhar('crm.company.get', 1);
    await recusa(() => f.bx.empresa(a), 502, FORA);        // Bitrix24 fora do ar não é "empresa não existe"
  });
  test('criarEmpresa e mudarEmpresa', async () => {
    const f = Falso.criar();
    const id = await f.bx.criarEmpresa({ nome: ' Nova Parceira Ltda ', cnpj: '11.444.777/0001-61' });
    assert.deepEqual([f.empresas.get(id).TITLE, f.empresas.get(id).COMPANY_TYPE, f.empresas.get(id)[CNPJ], f.empresas.get(id).OPENED], ['Nova Parceira Ltda', 'PARTNER', '11444777000161', 'Y']);
    assert.equal(f.empresas.get(await f.bx.criarEmpresa({ nome: 'Cliente', tipo: 'CUSTOMER' })).COMPANY_TYPE, 'CUSTOMER');
    for (const sem of [{}, { nome: '  ' }, undefined]) await recusa(() => f.bx.criarEmpresa(sem), 400, 'Informe o nome da empresa.');
    await f.bx.mudarEmpresa(id, await f.bx.campos({ CODIGO: 'P-009', SITPORTAL: 'Ativa', PACOTE: 2000, TERMOSEM: '2026-12-01T12:00:00Z' }, 'empresa'));
    assert.deepEqual(await f.bx.empresa(id), { id, nome: 'Nova Parceira Ltda', tipo: 'PARTNER', codigo: 'P-009', cnpj: '11444777000161', pacote: 2000, diaVenc: 0, finEmail: '', finWhats: '', sitPortal: 'Ativa', termosEm: '2026-12-01T15:00:00+03:00', termosVenc: '' });
    const antes = f.chamadas.length;
    await f.bx.mudarEmpresa(id, {});
    assert.equal(f.chamadas.length, antes);
    await recusa(() => f.bx.mudarEmpresa(999999, { TITLE: 'x' }), 404, SUMIU);
    await recusa(() => f.bx.mudarEmpresa(id, null), null, /campos são um objeto/);
  });
});

describe('linha do tempo do negócio', () => {
  test('comentar e comentarios', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    const id = f.novo('Chamados', 'Aberto', { TITLE: 'Chamado' }), outro = f.novo('Chamados', 'Aberto', { TITLE: 'Outro' });
    assert.deepEqual(await f.bx.comentarios(id), []);
    const texto = '[Para a parceira] Primeira linha\nsegunda <b>linha</b> & "aspas"';
    const c1 = await f.bx.comentar(id, `  ${texto}  `);
    f.comentario(id, 'Do advogado', { autorId: 905, quando: '2026-12-01T10:00:00-03:00' });
    f.comentario(outro, 'De outro negócio');
    const l = await f.bx.comentarios(id);
    assert.equal(l.length, 2);
    assert.deepEqual(Object.keys(l[0]), ['id', 'quando', 'autorId', 'texto']);
    assert.deepEqual([l[0].id, l[0].texto, l[0].autorId], [c1, texto, '1']);
    assert.match(l[0].quando, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+03:00$/);
    assert.deepEqual([l[1].autorId, l[1].texto, l[1].quando], ['905', 'Do advogado', '2026-12-01T16:00:00+03:00']);
    for (const vazio of ['', '   ', null, undefined]) await recusa(() => f.bx.comentar(id, vazio), 400, 'Escreva a mensagem.');
    await recusa(() => f.bx.comentar('abc', 'oi'), 404, SUMIU);
    await recusa(() => f.bx.comentarios(0), 404, SUMIU);
    await recusa(() => f.bx.comentar(999999, 'oi'), 502, FORA);        // o Bitrix24 nega o comentário em negócio que não existe
    assert.deepEqual(await f.bx.comentarios(999999), [], 'negócio apagado: lista vazia, como no Bitrix24');
    for (let i = 1; i <= 118; i++) f.comentario(id, `Mensagem ${i}`);
    const todos = await f.bx.comentarios(id);
    assert.equal(todos.length, 120, 'acima de 100: todas as páginas');
    assert.ok(todos.every((c, i) => i === 0 || c.id > todos[i - 1].id), 'do mais antigo para o mais novo');
  });
});

describe('Drive', () => {
  const CLIENTES = IDS.drive.Clientes;
  test('subpasta acha ou cria; pasta devolve nome e pai', async () => {
    const f = Falso.criar();
    const id = await f.bx.subpasta(CLIENTES, '123.456.789-09 - Ana: Silva / ME');
    assert.equal(f.pastas.get(id).NAME, '123.456.789-09 - Ana Silva ME', 'nome limpo como no Portal');
    assert.deepEqual(await f.bx.pasta(id), { id, nome: '123.456.789-09 - Ana Silva ME', paiId: CLIENTES });
    f.chamadas.length = 0;
    assert.equal(await f.bx.subpasta(String(CLIENTES), '123.456.789-09 - Ana: Silva / ME'), id);
    assert.equal(pedidos(f, 'disk.folder.addsubfolder').length, 0, 'a que existe não é criada de novo');
    assert.deepEqual(await f.bx.pasta(IDS.drive.DEXSATA), { id: IDS.drive.DEXSATA, nome: 'DEXSATA', paiId: IDS.drive.armazenamento });
    assert.equal((await f.bx.pasta(IDS.drive.armazenamento)).paiId, 0, 'a raiz não tem pai');
    for (const nada of [999999, 0, '', 'abc', null]) assert.equal(await f.bx.pasta(nada), null);
    for (const ruim of ['', '   ', '///', null]) await recusa(() => f.bx.subpasta(CLIENTES, ruim), 400, 'Nome de pasta inválido.');
    await recusa(() => f.bx.subpasta(999999, 'x'), 404, SUMIU);
    await recusa(() => f.bx.subpasta('abc', 'x'), 404, SUMIU);
    // pasta que foi para a lixeira não é reaproveitada: nasce outra
    await f.bx.chamar('disk.folder.markdeleted', { id });
    assert.equal(await f.bx.pasta(id), null);
    assert.notEqual(await f.bx.subpasta(CLIENTES, '123.456.789-09 - Ana Silva ME'), id);
  });
  test('subpasta: dois pedidos ao mesmo tempo dão a mesma pasta; a existente é achada mesmo com mais de 50 irmãs', async () => {
    const f = Falso.criar();
    const [a, b, c] = await calado(() => Promise.all([f.bx.subpasta(CLIENTES, 'Mesma pasta'), f.bx.subpasta(CLIENTES, 'Mesma pasta'), f.bx.subpasta(CLIENTES, 'Mesma pasta')]));
    assert.ok(a === b && b === c);
    assert.equal([...f.pastas.values()].filter((p) => p.NAME === 'Mesma pasta').length, 1);
    for (let i = 1; i <= 120; i++) f.pasta(CLIENTES, `Cliente ${String(i).padStart(3, '0')}`);
    const ultima = f.pasta(CLIENTES, 'Zulmira');
    // mesmo que o Bitrix24 ignorasse o filtro pelo nome, o cliente passaria pelas páginas até achar
    const semFiltro = cliente(f, {}, (url, o) => { if (String(url).endsWith('disk.folder.getchildren')) { const p = JSON.parse(o.body); delete p.filter; return f.buscar(url, { ...o, body: JSON.stringify(p) }); } return f.buscar(url, o); });
    assert.equal(await semFiltro.subpasta(CLIENTES, 'Zulmira'), ultima);
    assert.equal([...f.pastas.values()].filter((p) => p.NAME === 'Zulmira').length, 1);
  });
  test('enviar, filhos e apagarArquivo', async () => {
    const r = relogio('2026-12-12T15:00:00Z'), f = Falso.criar({ relogio: r });
    const pasta = await f.bx.subpasta(CLIENTES, 'Cliente A'), sub = await f.bx.subpasta(pasta, 'Protocolos');
    const a = await f.bx.enviar(pasta, 'pedido: "inicial".pdf', b64('%PDF-1.4 conteúdo'));
    assert.deepEqual(a, { id: a.id, nome: 'pedido inicial .pdf', tamanho: Buffer.byteLength('%PDF-1.4 conteúdo'), em: '2026-12-12T15:00:00.000Z' });
    assert.equal(f.arquivos.get(a.id).bytes.toString(), '%PDF-1.4 conteúdo');
    const b = await f.bx.enviar(String(pasta), 'pedido inicial .pdf', b64('outro'));
    assert.equal(b.nome, 'pedido inicial  (1).pdf', 'nome repetido ganha um número, como no Bitrix24');
    assert.deepEqual((await f.bx.filhos(pasta)).map(({ nome, tipo, tamanho, paiId }) => ({ nome, tipo, tamanho, paiId })), [
      { nome: 'Protocolos', tipo: 'pasta', tamanho: 0, paiId: pasta }, { nome: 'pedido inicial .pdf', tipo: 'arquivo', tamanho: 18, paiId: pasta }, { nome: 'pedido inicial  (1).pdf', tipo: 'arquivo', tamanho: 5, paiId: pasta }]);
    assert.deepEqual(Object.keys((await f.bx.filhos(pasta))[0]), ['id', 'nome', 'tipo', 'tamanho', 'em', 'paiId']);
    assert.equal((await f.bx.filhos(pasta))[1].em, '2026-12-12T15:00:00.000Z');
    assert.deepEqual(await f.bx.filhos(sub), []);
    for (const [nome, conteudo, msg] of [['', b64('x'), 'Nome de arquivo inválido.'], ['///', b64('x'), 'Nome de arquivo inválido.'], ['a.pdf', '', 'O arquivo está vazio.'], ['a.pdf', null, 'O arquivo está vazio.'], ['a.pdf', Buffer.from('x'), 'O arquivo está vazio.']]) await recusa(() => f.bx.enviar(pasta, nome, conteudo), 400, msg);
    await recusa(() => f.bx.enviar(999999, 'a.pdf', b64('x')), 404, SUMIU);
    await recusa(() => f.bx.filhos(999999), 404, SUMIU);
    await recusa(() => f.bx.filhos('abc'), 404, SUMIU);
    // apagar manda para a lixeira do Drive; apagar de novo não é erro (como no Bitrix24); o que nunca existiu é 404
    await f.bx.apagarArquivo(b.id);
    assert.equal(f.arquivos.has(b.id), false);
    assert.equal((await f.bx.chamar('disk.file.get', { id: b.id })).DELETED_TYPE, '3');
    assert.deepEqual((await f.bx.filhos(pasta)).map((x) => x.nome), ['Protocolos', 'pedido inicial .pdf']);
    await f.bx.apagarArquivo(b.id);
    await recusa(() => f.bx.apagarArquivo(999999), 404, SUMIU);
    await recusa(() => f.bx.apagarArquivo(null), 404, SUMIU);
    for (let i = 1; i <= 120; i++) f.arquivo(sub, `protocolo ${i}.pdf`, 'x');
    assert.equal((await f.bx.filhos(sub)).length, 120, 'acima de 100: todas as páginas');
  });
  test('baixar devolve nome e bytes; lixeira, pasta e inexistente são 404', async () => {
    const f = Falso.criar();
    const pasta = await f.bx.subpasta(CLIENTES, 'Cliente A');
    const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x10, 0x80]);
    const a = await f.bx.enviar(pasta, 'binário.pdf', bytes.toString('base64'));
    const baixado = await f.bx.baixar(a.id);
    assert.equal(baixado.nome, 'binário.pdf');
    assert.ok(Buffer.isBuffer(baixado.bytes) && baixado.bytes.equals(bytes));
    assert.deepEqual(f.chamadas.at(-1), { metodo: 'download', params: { id: a.id } });
    await f.bx.apagarArquivo(a.id);
    await recusa(() => f.bx.baixar(a.id), 404, SUMIU);
    await recusa(() => f.bx.baixar(pasta), 404, SUMIU);
    await recusa(() => f.bx.baixar(999999), 404, SUMIU);
    await recusa(() => f.bx.baixar('abc'), 404, SUMIU);
    const b = await f.bx.enviar(pasta, 'grande.pdf', b64('x'.repeat(200)));
    await recusa(() => cliente(f, { maxDownload: 100 }).baixar(b.id), 413, /grande demais/);
    f.falhar('download', 1);
    await recusa(() => f.bx.baixar(b.id), 502, FORA);
  });
  test('baixar só vai ao próprio portal: endereço estranho na resposta é recusado sem sair', async () => {
    const f = Falso.criar();
    const a = await f.bx.enviar(await f.bx.subpasta(CLIENTES, 'Cliente A'), 'a.pdf', b64('%PDF'));
    const original = f.arquivos.get(a.id).DOWNLOAD_URL;
    for (const estranho of ['https://outro.exemplo.invalid/rest/1/x/download/?token=disk%7C1', original.replace('https://', 'http://'), original.replace('https://', 'https://usuario:senha@'),
      original.replace('falso.invalid', 'falso.invalid.exemplo.invalid'), original.replace('falso.invalid', 'falso.invalid:8443'), 'file:///etc/passwd', '/rest/1/x/download/?token=disk%7C1', '', null]) {
      const idas = [];
      const bx = cliente(f, {}, async (url, o) => {
        idas.push(String(url));
        const r = await f.buscar(url, o);
        if (!String(url).endsWith('disk.file.get')) return r;
        const d = await r.json();
        return resposta(200, { ...d, result: { ...d.result, DOWNLOAD_URL: estranho } });
      });
      const { erro, linhas } = await recusa(() => bx.baixar(a.id), 502, FORA);
      assert.equal(erro.codigo, 'ENDERECO_RECUSADO');
      assert.deepEqual(idas.map((u) => u.split('/').pop()), ['disk.file.get'], `nenhum pedido para ${estranho}`);
      assert.ok(!linhas.join('\n').includes('exemplo.invalid') && !linhas.join('\n').includes('senha'), 'o log não repete o endereço recusado');
    }
    // o endereço certo é pedido sem seguir redirecionamento
    let opcoesDoDownload = null;
    const bx = cliente(f, {}, (url, o) => { if (o.method === 'GET') opcoesDoDownload = o; return f.buscar(url, o); });
    await bx.baixar(a.id);
    assert.equal(opcoesDoDownload.redirect, 'error');
  });
  test('dentroDe sobe pelos pais: dentro, fora, pasta irmã de nome parecido', async () => {
    const f = Falso.criar();
    const cliente1 = await f.bx.subpasta(CLIENTES, '111 - Ana'), cliente2 = await f.bx.subpasta(CLIENTES, '111 - Ana (2)'), prot = await f.bx.subpasta(cliente1, 'Protocolos'), fundo = await f.bx.subpasta(prot, '2026');
    const naRaiz = f.arquivo(cliente1, 'a.pdf', 'x'), noFundo = f.arquivo(fundo, 'b.pdf', 'x'), doOutro = f.arquivo(cliente2, 'a.pdf', 'x'), doAcervo = f.arquivo(IDS.drive['Jurisprudências'], 'j.pdf', 'x');
    assert.equal(await f.bx.dentroDe(naRaiz, cliente1), true);
    assert.equal(await f.bx.dentroDe(String(noFundo), String(cliente1)), true, 'três níveis abaixo');
    assert.equal(await f.bx.dentroDe(noFundo, CLIENTES), true);
    assert.equal(await f.bx.dentroDe(noFundo, IDS.drive.DEXSATA), true);
    assert.equal(await f.bx.dentroDe(doOutro, cliente1), false, 'pasta irmã de nome parecido é outra pasta');
    assert.equal(await f.bx.dentroDe(naRaiz, cliente2), false);
    assert.equal(await f.bx.dentroDe(naRaiz, prot), false, 'arquivo de cima não está na subpasta');
    assert.equal(await f.bx.dentroDe(doAcervo, CLIENTES), false);
    assert.equal(await f.bx.dentroDe(naRaiz, IDS.drive.Acervo), false);
    // pastas
    assert.equal(await f.bx.dentroDe(fundo, cliente1, 'pasta'), true);
    assert.equal(await f.bx.dentroDe(cliente1, cliente1, 'pasta'), true, 'a própria raiz conta como dentro');
    assert.equal(await f.bx.dentroDe(cliente2, cliente1, 'pasta'), false);
    assert.equal(await f.bx.dentroDe(cliente1, fundo, 'pasta'), false, 'o pai não está dentro do filho');
    // tipo trocado, ids que não prestam, o que não existe
    assert.equal(await f.bx.dentroDe(fundo, cliente1), false, 'pasta pedida como arquivo');
    assert.equal(await f.bx.dentroDe(naRaiz, cliente1, 'pasta'), false, 'arquivo pedido como pasta');
    assert.equal(await f.bx.dentroDe(naRaiz, cliente1, 'outro'), false);
    const antes = f.chamadas.length;
    for (const [id, raiz] of [[0, cliente1], [naRaiz, 0], ['abc', cliente1], [naRaiz, null], [undefined, undefined]]) assert.equal(await f.bx.dentroDe(id, raiz), false);
    assert.equal(f.chamadas.length, antes);
    assert.equal(await f.bx.dentroDe(999999, cliente1), false);
    assert.equal(await f.bx.dentroDe(naRaiz, 999999), false);
  });
  test('dentroDe: lixeira, ciclo e profundidade são "não"; Bitrix24 fora do ar ou no limite é 502/503 (não vira "arquivo não encontrado")', async () => {
    const f = Falso.criar();
    const raiz = await f.bx.subpasta(CLIENTES, 'Cliente'), sub = await f.bx.subpasta(raiz, 'Sub');
    const a = f.arquivo(sub, 'a.pdf', 'x'), b = f.arquivo(sub, 'b.pdf', 'x');
    await f.bx.apagarArquivo(a);
    assert.equal(await f.bx.dentroDe(a, raiz), false, 'arquivo na lixeira');
    // pasta do meio na lixeira: o que está dentro dela não conta
    await f.bx.chamar('disk.folder.markdeleted', { id: sub });
    assert.equal(await f.bx.dentroDe(sub, raiz, 'pasta'), false);
    // ciclo: duas pastas que se apontam (dado corrompido) — a subida termina
    const x = f.pasta(CLIENTES, 'X'), y = f.pasta(x, 'Y'), noCiclo = f.arquivo(y, 'c.pdf', 'x');
    f.pastas.get(x).PARENT_ID = String(y);
    f.chamadas.length = 0;
    assert.equal(await f.bx.dentroDe(noCiclo, CLIENTES), false);
    assert.ok(f.chamadas.length <= 4, 'não fica rodando no ciclo');
    assert.equal(await f.bx.dentroDe(noCiclo, x), true, 'a raiz pedida ainda é achada antes de o ciclo fechar');
    // profundidade: sobe no máximo 12 níveis
    const cadeia = [f.pasta(CLIENTES, 'N1')];
    for (let i = 2; i <= 15; i++) cadeia.push(f.pasta(cadeia.at(-1), `N${i}`));
    const fundo = f.arquivo(cadeia.at(-1), 'fundo.pdf', 'x');
    assert.equal(await f.bx.dentroDe(fundo, cadeia[4]), true, '11 níveis acima');
    assert.equal(await f.bx.dentroDe(fundo, cadeia[3]), true, '12 níveis acima: o limite');
    assert.equal(await f.bx.dentroDe(fundo, cadeia[2]), false, '13 níveis acima: desiste');
    assert.equal(await f.bx.dentroDe(fundo, CLIENTES), false);
    // Bitrix24 fora do ar: não é "não" (a rota responderia 404 a um arquivo que existe) — recusa com 502, e fica no log
    const c = f.arquivo(raiz, 'c.pdf', 'x');
    assert.equal(await f.bx.dentroDe(c, CLIENTES), true);
    f.falhar('disk.folder.get', 1);
    const { linhas } = await recusa(() => f.bx.dentroDe(c, CLIENTES), 502, FORA);
    assert.match(linhas.join('\n'), /disk\.folder\.get/);
    f.falhar('disk.file.get', 1, 'rede');
    await recusa(() => cliente(f, { esperas: [] }).dentroDe(c, CLIENTES), 502, FORA);
    // no limite de pedidos (depois das novas tentativas): 503, "tente de novo"
    f.falhar('disk.file.get', 1, 'limite');
    await recusa(() => cliente(f, { esperas: [] }).dentroDe(c, CLIENTES), 503, FORA);
    assert.equal(b > 0, true);
  });
  test('arquivoDentro devolve o registro do arquivo e, com memo, lê cada pasta do caminho uma vez só; baixar com o registro não lê de novo', async () => {
    const f = Falso.criar();
    const raiz = await f.bx.subpasta(CLIENTES, 'Cliente'), sub = await f.bx.subpasta(raiz, 'Sub'), sub2 = await f.bx.subpasta(sub, 'Sub2');
    const ids = [1, 2, 3].map((i) => f.arquivo(sub2, `${i}.pdf`, `conteudo ${i}`));
    f.chamadas.length = 0;
    const memo = new Map();
    const lidos = [];
    for (const id of ids) lidos.push(await f.bx.arquivoDentro(id, raiz, memo));
    assert.deepEqual(lidos.map((x) => x && x.NAME), ['1.pdf', '2.pdf', '3.pdf']);
    assert.equal(pedidos(f, 'disk.folder.get').length, 2, 'Sub2 e Sub lidas uma vez para os três arquivos');
    f.chamadas.length = 0;
    const b = await f.bx.baixar(ids[0], { arquivo: lidos[0] });
    assert.equal(b.bytes.toString(), 'conteudo 1');
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['download'], 'um pedido só: o download');
    assert.equal(await f.bx.arquivoDentro(ids[0], CLIENTES + 999999, new Map()), null);
  });
});

describe('tarefas (espelho dos prazos)', () => {
  test('criarTarefa: prazo só com o dia vale até as 18h de Brasília; o negócio fica ligado', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    const caso = f.novo('Indicações', 'Rascunho', { TITLE: 'Caso' });
    const id = await f.bx.criarTarefa({ titulo: '  Protocolar a inicial  ', descricao: 'Prazo do caso SOL-2026-0001', responsavelId: '905', prazo: '2026-12-30', negocioId: caso });
    assert.equal(typeof id, 'number');
    const t = f.tarefas.get(id);
    assert.deepEqual([t.title, t.description, t.responsibleId, t.deadline, t.status], ['Protocolar a inicial', 'Prazo do caso SOL-2026-0001', '905', '2026-12-30T18:00:00-03:00', '2']);
    assert.deepEqual(t.ufCrmTask, [`D_${caso}`]);
    assert.deepEqual(pedidos(f, 'tasks.task.add')[0].params.fields, { TITLE: 'Protocolar a inicial', DESCRIPTION: 'Prazo do caso SOL-2026-0001', RESPONSIBLE_ID: 905, DEADLINE: '2026-12-30T18:00:00-03:00', UF_CRM_TASK: [`D_${caso}`] });
    assert.equal(f.tarefas.get(await f.bx.criarTarefa({ titulo: 'Com hora', responsavelId: 905, prazo: '2026-12-31T13:00:00Z' })).deadline, '2026-12-31T10:00:00-03:00');
    assert.equal(f.tarefas.get(await f.bx.criarTarefa({ titulo: 'Hora de Brasília', responsavelId: 905, prazo: '2026-12-31T09:30' })).deadline, '2026-12-31T09:30:00-03:00');
    const semPrazo = f.tarefas.get(await f.bx.criarTarefa({ titulo: 'Sem prazo nem negócio', responsavelId: 905 }));
    assert.deepEqual([semPrazo.deadline, semPrazo.ufCrmTask], [null, []]);
    const antes = f.tarefas.size;
    for (const ruim of [{ responsavelId: 905 }, { titulo: '   ', responsavelId: 905 }, { titulo: 'x' }, { titulo: 'x', responsavelId: 0 }, { titulo: 'x', responsavelId: 'abc' }, { titulo: 'x', responsavelId: 905, prazo: '30/12/2026' },
      { titulo: 'x', responsavelId: 905, prazo: '2026-02-30' }, { titulo: 'x', responsavelId: 905, negocioId: 'abc' }, { titulo: 'x', responsavelId: 905, campoInventado: 1 }, null, 'tarefa']) await recusa(() => f.bx.criarTarefa(ruim), null, /^criarTarefa|^tarefa: prazo/);
    assert.equal(f.tarefas.size, antes);
  });
  test('mudarTarefa, concluirTarefa e apagarTarefa', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    f.usuario({ id: 907, nome: 'Dra. Renata Moura' });
    const caso = f.novo('Indicações', 'Rascunho', { TITLE: 'Caso' });
    const id = await f.bx.criarTarefa({ titulo: 'Protocolar', responsavelId: 905, prazo: '2026-12-30', negocioId: caso });
    await f.bx.mudarTarefa(id, { titulo: 'Protocolar (reagendado)', prazo: '2027-01-05', responsavelId: 907 });
    assert.deepEqual([f.tarefas.get(id).title, f.tarefas.get(id).deadline, f.tarefas.get(id).responsibleId], ['Protocolar (reagendado)', '2027-01-05T18:00:00-03:00', '907']);
    assert.deepEqual(f.tarefas.get(id).ufCrmTask, [`D_${caso}`], 'o que não foi pedido não muda');
    await f.bx.mudarTarefa(String(id), { DESCRIPTION: 'campo bruto, em maiúsculas', prazo: '', negocioId: '' });
    assert.deepEqual([f.tarefas.get(id).description, f.tarefas.get(id).deadline, f.tarefas.get(id).ufCrmTask], ['campo bruto, em maiúsculas', null, []]);
    const antes = f.chamadas.length;
    await f.bx.mudarTarefa(id, {});
    await f.bx.mudarTarefa(id, { titulo: undefined });
    assert.equal(f.chamadas.length, antes, 'sem campos, sem pedido');
    for (const ruim of [{ titulo: '' }, { prazo: 'amanhã' }, { responsavelId: 'x' }, { outraChave: 1 }, 'x']) await recusa(() => f.bx.mudarTarefa(id, ruim), null, /^mudarTarefa|^tarefa: prazo/);
    await f.bx.concluirTarefa(id);
    assert.equal(f.tarefas.get(id).status, '5');
    await f.bx.concluirTarefa(id);                          // o Bitrix24 recusa concluir de novo; para quem chama, já está como queria
    assert.equal(f.tarefas.get(id).status, '5');
    await f.bx.apagarTarefa(id);
    assert.equal(f.tarefas.has(id), false);
    // o Bitrix24 responde com um erro genérico para a tarefa que não existe: o cliente confere e diz 404
    await recusa(() => f.bx.apagarTarefa(id), 404, SUMIU);
    await recusa(() => f.bx.concluirTarefa(id), 404, SUMIU);
    await recusa(() => f.bx.mudarTarefa(id, { titulo: 'x' }), 404, SUMIU);
    for (const ruim of [0, 'abc', null]) await recusa(() => f.bx.concluirTarefa(ruim), 404, SUMIU);
  });
  test('Bitrix24 fora do ar numa operação de tarefa é 502, não 404', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    const id = await f.bx.criarTarefa({ titulo: 'Protocolar', responsavelId: 905 });
    const bx = cliente(f, { esperas: [] });
    f.falhar('tasks.task.complete', 1, 'rede');
    await recusa(() => bx.concluirTarefa(id), 502, FORA);
    f.falhar('tasks.task.complete', 1);                     // recusa do Bitrix24…
    f.falhar('tasks.task.get', 1, 'rede');                  // …e a conferência também cai
    await recusa(() => bx.concluirTarefa(id), 502, FORA);
    f.falhar('tasks.task.update', 1);                       // recusa com a tarefa existindo e sem motivo conhecido: 502
    await recusa(() => bx.mudarTarefa(id, { titulo: 'x' }), 502, FORA);
    assert.equal(f.tarefas.get(id).status, '2');
    f.falhar('tasks.task.add', 1);
    await recusa(() => bx.criarTarefa({ titulo: 'x', responsavelId: 905 }), 502, FORA);
  });
});

describe('falhas, novas tentativas, fila e tempo limite', () => {
  test('erro do Bitrix24 vira 502 com mensagem fixa; o detalhe fica só no log; não há nova tentativa', async () => {
    const f = Falso.criar(), bx = cliente(f), id = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
    f.falhar('crm.deal.get', 1);
    const { erro, linhas } = await recusa(() => bx.negocio(id), 502, FORA);
    assert.equal(erro.codigo, 'INTERNAL_SERVER_ERROR');
    assert.equal(pedidos(f, 'crm.deal.get').length, 1);
    assert.equal(linhas.length, 1);
    assert.match(linhas[0], /^\d{4}-\d{2}-\d{2}T[\d:.]+Z Bitrix24 crm\.deal\.get: INTERNAL_SERVER_ERROR \(HTTP 500\)/);
    assert.equal((await bx.negocio(id)).TITLE, 'x', 'a falha não deixa o cliente travado');
  });
  test('limite de requisições e 503: tenta de novo até 3 vezes, com espera crescente', async () => {
    for (const tipo of ['limite', '503']) {
      const f = Falso.criar(), bx = cliente(f, { esperas: [15, 30, 45] }), id = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
      f.falhar('crm.deal.get', 3, tipo);
      const { valor: { valor, linhas }, esperas } = await comEsperas(() => comLog(() => bx.negocio(id)));
      assert.equal(valor.TITLE, 'x');
      assert.equal(pedidos(f, 'crm.deal.get').length, 4, `${tipo}: três falhas e o acerto`);
      assert.deepEqual(esperas, [15, 30, 45], 'espera cada vez mais entre as tentativas');
      assert.equal(linhas.length, 0, 'tentativa que deu certo no fim não suja o log');
      f.chamadas.length = 0;
      f.falhar('crm.deal.get', 4, tipo);
      const desistiu = await comEsperas(() => recusa(() => bx.negocio(id), 502, FORA));
      const { erro } = desistiu.valor;
      assert.equal(pedidos(f, 'crm.deal.get').length, 4, 'desiste depois da terceira nova tentativa');
      assert.deepEqual(desistiu.esperas, [15, 30, 45]);
      assert.equal(erro.codigo, tipo === 'limite' ? 'QUERY_LIMIT_EXCEEDED' : 'HTTP_503');
      f.falhar('crm.deal.get', 0, tipo);
    }
  });
  test('queda de rede: leitura tenta de novo; criação não (para não gravar duas vezes), salvo se o pedido nem saiu', async () => {
    const f = Falso.criar(), bx = cliente(f), id = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
    f.falhar('crm.deal.get', 2, 'rede');
    assert.equal((await bx.negocio(id)).TITLE, 'x');
    assert.equal(pedidos(f, 'crm.deal.get').length, 3);
    f.falhar('crm.deal.update', 1, 'rede');
    await bx.mudarNegocio(id, { TITLE: 'y' });
    assert.equal(f.negocios.get(id).TITLE, 'y', 'alteração pode repetir: gravar duas vezes o mesmo valor não duplica nada');
    for (const [metodo, fazer] of [['crm.deal.add', () => bx.criarNegocio('Chamados', 'Aberto', { TITLE: 'novo' })], ['crm.contact.add', () => bx.criarContato({ nome: 'Ana' })], ['crm.timeline.comment.add', () => bx.comentar(id, 'oi')],
      ['disk.folder.uploadfile', () => bx.enviar(IDS.drive.Clientes, 'a.pdf', b64('x'))], ['tasks.task.add', () => bx.criarTarefa({ titulo: 'x', responsavelId: 1 })]]) {
      f.chamadas.length = 0;
      f.falhar(metodo, 1, 'rede');
      await recusa(fazer, 502, FORA);
      assert.equal(pedidos(f, metodo).length, 1, `${metodo}: a conexão caiu depois de o pedido sair — não repete`);
    }
    assert.equal(f.negocios.size, 1);
    // o pedido nem chegou a sair (conexão recusada): repetir é seguro até para criar
    let recusadas = 2;
    const semSair = cliente(f, {}, async (url, o) => { if (recusadas-- > 0) throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) }); return f.buscar(url, o); });
    const novo = await semSair.criarNegocio('Chamados', 'Aberto', { TITLE: 'criado na terceira' });
    assert.equal(f.negocios.get(novo).TITLE, 'criado na terceira');
    assert.equal(f.negocios.size, 2);
  });
  test('tempo limite: pedido sem resposta é abortado e vira 502, sem nova tentativa', async () => {
    const f = Falso.criar(), bx = cliente(f, { tempoLimite: 40 }), id = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
    let abortado = false;
    const lento = cliente(f, { tempoLimite: 40 }, (url, o) => new Promise((_, recusar) => { o.signal.addEventListener('abort', () => { abortado = true; recusar(Object.assign(new Error('aborted'), { name: 'AbortError' })); }); }));
    const { valor: { erro, linhas }, esperas } = await comEsperas(() => recusa(() => lento.negocio(id), 502, FORA), null);
    assert.deepEqual(esperas, [40], 'um relógio só: o do tempo limite; nenhuma espera para tentar de novo');
    assert.equal(erro.codigo, 'TEMPO_ESGOTADO');
    assert.equal(abortado, true, 'o pedido pendurado é cancelado');
    assert.match(linhas.join('\n'), /sem resposta em 40 ms/);
    f.falhar('crm.deal.get', 1, 'lento');
    await recusa(() => bx.negocio(id), 502, FORA);
    assert.equal(pedidos(f, 'crm.deal.get').length, 1, 'não repete: o Bitrix24 pode ter recebido');
    assert.equal((await bx.negocio(id)).TITLE, 'x', 'a vaga na fila foi devolvida');
    // o padrão do contrato: 20 s por pedido, 2 simultâneos, 3 novas tentativas
    assert.equal(Bitrix.criar.length, 1);
  });
  test('no máximo 2 pedidos simultâneos por cliente; o resto espera na fila', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 12; i++) f.novo('Chamados', 'Aberto', { TITLE: `Chamado ${i}` });
    let ativos = 0, pico = 0;
    const contando = async (url, o) => { ativos++; pico = Math.max(pico, ativos); await new Promise((ok) => setTimeout(ok, 5)); try { return await f.buscar(url, o); } finally { ativos--; } };
    const bx = cliente(f, {}, contando);
    const l = await Promise.all([...f.negocios.keys()].map((id) => bx.negocio(id)));
    assert.equal(l.length, 12);
    assert.equal(pico, 2);
    // falha no meio não prende a fila
    pico = 0;
    f.falhar('crm.deal.get', 5);
    const r = await calado(() => Promise.allSettled([...f.negocios.keys()].map((id) => bx.negocio(id))));
    assert.deepEqual([r.filter((x) => x.status === 'rejected').length, r.filter((x) => x.status === 'fulfilled').length], [5, 7]);
    assert.equal(pico, 2);
    assert.equal(ativos, 0);
    // cada cliente tem a sua fila: dois clientes, até 4 ao mesmo tempo
    pico = 0;
    const outro = cliente(f, {}, contando);
    await Promise.all([...f.negocios.keys()].flatMap((id) => [bx.negocio(id), outro.negocio(id)]));
    assert.ok(pico > 2 && pico <= 4, `pico de ${pico}`);
    // o limite vale também para o download
    pico = 0;
    const arquivos = Array.from({ length: 6 }, (_, i) => f.arquivo(IDS.drive.Clientes, `a${i}.pdf`, 'x'));
    await Promise.all(arquivos.map((id) => bx.baixar(id)));
    assert.equal(pico, 2);
  });
  test('resposta sem JSON, JSON com erro e resposta de cabeça para baixo viram 502', async () => {
    const casos = [resposta(200, '<html>manutenção</html>'), resposta(200, { error: 'ACCESS_DENIED', error_description: 'Access denied' }), resposta(401, { error: 'INVALID_CREDENTIALS', error_description: 'Invalid credentials' }),
      resposta(200, null), resposta(200, ['a']), resposta(502, '<html>Bad Gateway</html>'), resposta(404, '')];
    for (const r of casos) {
      const bx = Bitrix.criar(Falso.BASE, async () => r, { esperas: [] });
      await recusa(() => bx.chamar('crm.deal.get', { id: 1 }), 502, FORA);
      await recusa(() => bx.dic(), 502, FORA);
    }
    const semId = Bitrix.criar(Falso.BASE, async () => resposta(200, { result: { task: {} } }), { esperas: [] });
    await recusa(() => semId.criarTarefa({ titulo: 'x', responsavelId: 1 }), 502, FORA);
  });
});

// O servidor roda cada pedido (e cada rotina) dentro de Bitrix.noPedido(sinal, fn): as chamadas do pedido dividem uma raia
// (no máximo `simultaneos` dele na fila do cliente ao mesmo tempo) e, quando o sinal dispara, saem da fila.
describe('pedido em curso: raia e desistência (Bitrix.noPedido)', () => {
  const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function ate(condicao, oQue, ms = 4000) {
    const limite = Date.now() + ms;
    while (!condicao()) { if (Date.now() > limite) throw new Error(`${oQue}: não aconteceu em ${ms} ms`); await esperar(2); }
  }
  // Rede em que cada chamada demora r.ms, anota a marca que veio no corpo e respeita o cancelamento.
  function rede(ms) {
    const r = { ms, chegadas: [], canceladas: [], noAr: 0, pico: 0 };
    r.buscar = (url, o) => new Promise((ok, falha) => {
      let marca = '', feito = false;
      try { marca = String(JSON.parse(o.body).marca || ''); } catch { /* sem marca */ }
      r.chegadas.push(marca);
      r.noAr++;
      r.pico = Math.max(r.pico, r.noAr);
      const h = setTimeout(() => { if (!feito) { feito = true; r.noAr--; ok(resposta(200, { result: marca })); } }, r.ms);
      o.signal.addEventListener('abort', () => {
        if (feito) return;
        feito = true;
        clearTimeout(h);
        r.noAr--;
        r.canceladas.push(marca);
        falha(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
      }, { once: true });
    });
    return r;
  }
  const muitas = (bx, prefixo, n) => Array.from({ length: n }, (_, i) => bx.chamar('fila.teste', { marca: `${prefixo}${i}` }));

  test('raia: as 30 chamadas de um pedido não passam na frente da chamada de outro pedido que chegou depois', async () => {
    const r = rede(8), bx = Bitrix.criar(Falso.BASE, r.buscar, { esperas: [] });
    const a = Bitrix.noPedido(null, () => Promise.all(muitas(bx, 'a', 30)));
    await ate(() => r.chegadas.length >= 1, 'o primeiro pedido começar');
    // Conta quantas passaram na frente a partir da entrada na fila (contar desde o começo dependeria da velocidade da máquina).
    let naEntrada = -1;
    assert.equal(await Bitrix.noPedido(null, () => { naEntrada = r.chegadas.length; return bx.chamar('fila.teste', { marca: 'b' }); }), 'b');
    const naFrente = r.chegadas.indexOf('b') - naEntrada;
    assert.ok(naFrente >= 0 && naFrente <= 1, `${naFrente} chamadas do primeiro pedido passaram na frente (${r.chegadas.join(' ')})`);
    assert.equal((await a).length, 30);
    assert.equal(r.pico, 2, 'a fila do cliente continua com no máximo 2 no ar');
    // noPedido devolve o que a função devolveu (ou a recusa dela), e a função roda com o pedido em curso.
    assert.equal(await Bitrix.noPedido(null, () => 7), 7);
    await assert.rejects(Bitrix.noPedido(null, () => { throw new Error('da função'); }), /da função/);
  });

  test('desistência: o que esperava vaga sai da fila sem chegar ao Bitrix24, o que estava no ar é cancelado e tudo recusa com o motivo', async () => {
    const r = rede(5000), bx = Bitrix.criar(Falso.BASE, r.buscar, { esperas: [] });
    const controle = new AbortController(), motivo = Object.assign(new Error('O pedido foi interrompido.'), { status: 499 });
    const { valor: resultados, linhas } = await comLog(async () => {
      const p = Bitrix.noPedido(controle.signal, () => Promise.allSettled(muitas(bx, 'a', 6)));
      await ate(() => r.chegadas.length >= 2, 'as duas primeiras chamadas');
      await esperar(10);
      controle.abort(motivo);
      return p;
    });
    assert.deepEqual(r.chegadas, ['a0', 'a1'], 'as que esperavam vaga não saíram');
    assert.deepEqual(r.canceladas.sort(), ['a0', 'a1'], 'as que estavam no ar foram canceladas');
    assert.deepEqual(resultados.map((x) => [x.status, x.reason]), Array.from({ length: 6 }, () => ['rejected', motivo]));
    assert.deepEqual(linhas, [], 'desistência de quem pediu não é falha do Bitrix24: nada no registro');
    // A fila não ficou presa, e outro pedido (ou chamada fora de pedido) é atendido.
    r.ms = 2;
    assert.equal(await Bitrix.noPedido(null, () => bx.chamar('fila.teste', { marca: 'depois' })), 'depois');
    assert.equal(await bx.chamar('fila.teste', { marca: 'fora' }), 'fora');
    // Sinal que já chegou disparado: nada sai para a rede.
    const ja = new AbortController();
    ja.abort(motivo);
    await assert.rejects(Bitrix.noPedido(ja.signal, () => bx.chamar('fila.teste', { marca: 'nunca' })), (e) => e === motivo);
    assert.ok(!r.chegadas.includes('nunca'));
  });

  test('desistência: no meio da espera para tentar de novo, não tenta mais', async () => {
    let chamadas = 0;
    const bx = Bitrix.criar(Falso.BASE, async () => { chamadas++; return resposta(503, { error: 'QUERY_LIMIT_EXCEEDED', error_description: 'Too many requests' }); }, { esperas: [60000, 60000, 60000] });
    const controle = new AbortController(), motivo = new Error('quem pediu foi embora');
    const p = Bitrix.noPedido(controle.signal, () => bx.chamar('crm.deal.get', { id: 1 }));
    await ate(() => chamadas >= 1, 'a primeira tentativa');
    await esperar(10);
    const { linhas } = await comLog(async () => {
      controle.abort(motivo);
      await assert.rejects(p, (e) => e === motivo);
    });
    assert.equal(chamadas, 1, 'não houve nova tentativa');
    assert.deepEqual(linhas, []);
  });

  test('desistência: o que fica guardado para todos (dicionário) não é cancelado por quem desistiu', async () => {
    const f = Falso.criar();
    let saidas = 0;
    const devagar = async (url, o) => { saidas++; await esperar(10); return f.buscar(url, o); };
    const bx = cliente(f, {}, devagar);
    const controle = new AbortController();
    const { valor: [a, b], linhas } = await comLog(async () => {
      const pa = Bitrix.noPedido(controle.signal, () => bx.dic());
      const pb = Bitrix.noPedido(null, () => bx.dic());
      await ate(() => saidas >= 1, 'a carga do dicionário começar');
      controle.abort(new Error('foi embora'));
      return Promise.allSettled([pa, pb]);
    });
    assert.equal(b.status, 'fulfilled', 'quem ficou recebe o dicionário');
    assert.ok(b.value.etapas.Chamados.length > 0);
    assert.equal(a.status, 'fulfilled', 'a carga é de todos: segue até o fim');
    assert.deepEqual(linhas, []);
    assert.equal(await bx.dic(), b.value, 'e ficou guardada');
  });
});

describe('o endereço do webhook nunca aparece', () => {
  const SEGREDO = 'chaveSUPERsecreta123456', WEBHOOK = `https://portal.exemplo.invalid/rest/7/${SEGREDO}/`;
  const limpo = (texto, oQue) => { assert.ok(!texto.includes(SEGREDO), `${oQue}: a chave do webhook vazou`); assert.ok(!/portal\.exemplo\.invalid/.test(texto), `${oQue}: o endereço do portal vazou`); assert.ok(!/\/rest\/7\//.test(texto), `${oQue}: o caminho do webhook vazou`); };
  test('nem no erro, nem no log, nem no objeto do cliente', async () => {
    const download = `${WEBHOOK}download/?token=disk%7CtokenSECRETOdoArquivo`;
    const redes = {
      'erro do Bitrix24 que repete o endereço': async (url) => resposta(400, { error: 'ERROR_CORE', error_description: `Falha ao chamar ${url} (webhook ${WEBHOOK})` }),
      'queda de rede com o endereço na mensagem': async (url) => { throw Object.assign(new TypeError(`fetch failed: ${url}`), { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${url}`), { code: 'ECONNRESET' }) }); },
      'exceção qualquer com o endereço': async (url) => { throw new Error(`Invalid URL: ${url} / chave ${SEGREDO}`); },
      'HTML de erro com o endereço': async (url) => resposta(500, `<html>${url}</html>`),
    };
    // o endereço de download também carrega a chave: quando o download falha, ele não pode ir para o log
    for (const falha of [async (url) => resposta(403, `proibido: ${url}`), async (url) => { throw new TypeError(`fetch failed: ${url}`); }]) {
      const bx = Bitrix.criar(WEBHOOK, async (url, o) => (o.method === 'GET' ? falha(url) : resposta(200, { result: { ID: '9', NAME: 'a.pdf', TYPE: 'file', DELETED_TYPE: '0', SIZE: '3', DOWNLOAD_URL: download } })), { esperas: [1] });
      const { erro, linhas } = await recusa(() => bx.baixar(9), 502, FORA);
      limpo(`${erro.message} ${erro.stack} ${linhas.join('\n')}`, 'download que falha');
      assert.ok(linhas.length >= 1 && !linhas.join('\n').includes('tokenSECRETOdoArquivo'), 'o endereço de download vazou');
    }
    for (const [caso, rede] of Object.entries(redes)) {
      const bx = Bitrix.criar(WEBHOOK, rede, { esperas: [1], tempoLimite: 200, ritmo: 0 });
      assert.equal(bx.conectado, true);
      limpo(JSON.stringify(bx) + Object.keys(bx).join(), `${caso}: objeto do cliente`);
      for (const fazer of [() => bx.chamar('crm.deal.get', { id: 1 }), () => bx.todos('crm.deal.list'), () => bx.dic(), () => bx.negocio(1), () => bx.negocios('Indicações'), () => bx.usuarios(), () => bx.empresa(1), () => bx.contatos([1]),
        () => bx.comentar(1, 'oi'), () => bx.filhos(1), () => bx.subpasta(1, 'x'), () => bx.enviar(1, 'a.pdf', b64('x')), () => bx.baixar(9), () => bx.apagarArquivo(1), () => bx.criarTarefa({ titulo: 'x', responsavelId: 1 }), () => bx.concluirTarefa(1)]) {
        const { erro, linhas } = await recusa(fazer, 502, FORA);
        limpo(`${erro.message} ${erro.stack} ${JSON.stringify(erro)} ${JSON.stringify(Object.getOwnPropertyNames(erro).map((k) => String(erro[k])))}`, `${caso}: erro`);
        assert.ok(linhas.length >= 1, `${caso}: a falha fica registrada`);
        limpo(linhas.join('\n'), `${caso}: log`);
      }
      const { erro, linhas } = await recusa(() => bx.dentroDe(9, 1), 502, FORA);
      limpo(`${erro.message} ${erro.stack} ${linhas.join('\n')}`, `${caso}: log do dentroDe`);
    }
  });
  test('o cliente fala só com o endereço do webhook, por POST com JSON', async () => {
    const idas = [];
    const bx = Bitrix.criar(WEBHOOK, async (url, o) => { idas.push({ url: String(url), metodo: o.method, tipo: o.headers['Content-Type'], corpo: JSON.parse(o.body), redirect: o.redirect, temSinal: !!o.signal }); return resposta(200, { result: [], total: 0 }); });
    await bx.todos('crm.deal.list', { filter: { ID: 1 } });
    assert.deepEqual(idas, [{ url: `${WEBHOOK}crm.deal.list`, metodo: 'POST', tipo: 'application/json', corpo: { filter: { ID: 1 }, start: 0 }, redirect: 'error', temSinal: true }]);
    assert.equal(Bitrix.criar(WEBHOOK.slice(0, -1), async () => resposta(200, { result: 1 })).conectado, true, 'com ou sem a barra no fim');
  });
});

describe('o Bitrix24 de mentira responde no formato do de verdade', () => {
  const direto = async (f, metodo, params = {}) => { const r = await f.buscar(`${Falso.BASE}${metodo}`, { method: 'POST', body: JSON.stringify(params) }); return { status: r.status, ...(await r.json()) }; };
  test('método desconhecido dá ERROR_METHOD_NOT_FOUND; f.chamadas registra tudo; f.falhar derruba os próximos pedidos', async () => {
    const f = Falso.criar();
    assert.deepEqual(await direto(f, 'crm.metodo.inventado', { a: 1 }), { status: 404, error: 'ERROR_METHOD_NOT_FOUND', error_description: 'Method not found!' });
    assert.deepEqual(f.chamadas, [{ metodo: 'crm.metodo.inventado', params: { a: 1 } }]);
    const ok = await direto(f, 'server.time');
    assert.deepEqual(Object.keys(ok), ['status', 'result', 'time']);
    assert.deepEqual(Object.keys(ok.time), ['start', 'finish', 'duration', 'processing', 'date_start', 'date_finish', 'operating_reset_at', 'operating']);
    f.falhar('server.time', 2);
    f.falhar(/^crm\.deal\./, 1, 'limite');
    assert.equal((await direto(f, 'server.time')).error, 'INTERNAL_SERVER_ERROR');
    assert.equal((await direto(f, 'server.time')).status, 500);
    assert.equal((await direto(f, 'server.time')).status, 200, 'depois das vezes pedidas, volta ao normal');
    assert.deepEqual([(await direto(f, 'crm.deal.list')).status, (await direto(f, 'crm.deal.list')).status], [503, 200]);
    assert.equal(f.chamadas.at(-2).falha, 'limite');
    assert.throws(() => f.falhar('x', 1, 'tipo inventado'), /tipo de falha desconhecido/);
    assert.throws(() => f.falhar(42), /nome do método ou uma expressão regular/);
    // conteúdo de arquivo não fica inteiro no registro dos pedidos
    await f.bx.enviar(IDS.drive.Clientes, 'grande.pdf', b64('x'.repeat(20000)));
    assert.ok(JSON.stringify(f.chamadas.at(-1)).length < 1000);
    assert.equal(f.arquivos.get([...f.arquivos.keys()][0]).bytes.length, 20000);
  });
  test('f.novo: códigos curtos com valor humano e campos brutos, guardados no formato do Bitrix24', async () => {
    const r = relogio('2026-12-12T15:00:00Z'), f = Falso.criar({ relogio: r });
    const id = f.novo('Indicações', 'Aguardando distribuição', { TITLE: 'Fulano × Banco', COMPANY_ID: 7, CONTACT_ID: '9', ASSIGNED_BY_ID: 905, DATE_CREATE: '2026-12-01T10:00:00-03:00', OPPORTUNITY: 1234.5,
      TESE: 'Revisão de veículos', ORCVALOR: 2500, URGENTE: true, ENVEM: '2026-12-10T14:30:15Z', ADVOGADO: '905', LIMPROT: '2026-12-20', ITENS: ['a', 'b'], [dx('NUMERO')]: 'SOL-2026-0001' });
    assert.equal(typeof id, 'number');
    const d = f.negocios.get(id);
    assert.deepEqual([d.ID, d.TITLE, d.COMPANY_ID, d.CONTACT_ID, d.ASSIGNED_BY_ID, d.CATEGORY_ID, d.STAGE_ID, d.OPPORTUNITY, d.CURRENCY_ID], [String(id), 'Fulano × Banco', '7', '9', '905', '17', 'C17:FINAL_INVOICE', '1234.50', 'BRL']);
    assert.deepEqual([d.DATE_CREATE, d.DATE_MODIFY], ['2026-12-01T16:00:00+03:00', '2026-12-01T16:00:00+03:00']);
    assert.deepEqual([d[dx('TESE')], d[dx('ORCVALOR')], d[dx('URGENTE')], d[dx('ENVEM')], d[dx('ADVOGADO')], d[dx('LIMPROT')], d[dx('NUMERO')]],
      [f.lista('TESE', 'Revisão de veículos'), '2500|BRL', '1', '2026-12-10T17:30:15+03:00', '905', '2026-12-20T03:00:00+03:00', 'SOL-2026-0001']);
    assert.deepEqual(d[dx('ITENS')], ['a', 'b']);
    const simples = f.negocios.get(f.novo('Chamados', 'Aberto'));
    assert.deepEqual([simples.DATE_CREATE, simples.COMPANY_ID, simples.CONTACT_ID, simples.IS_NEW, simples.OPPORTUNITY, simples.PREVIOUS_STAGE_ID], ['2026-12-12T18:00:00+03:00', null, null, 'Y', '0.00', '']);
    assert.throws(() => f.novo('Indicações', 'Etapa inventada', {}), /não existe no funil/);
    assert.throws(() => f.novo('Funil inventado', 'Aberto', {}), /funil desconhecido/);
    assert.throws(() => f.novo('Chamados', 'Aberto', { CAMPO_INVENTADO: 1 }), /campo desconhecido em f\.novo/);
    assert.throws(() => f.novo('Chamados', 'Aberto', { TESE: 'Tese inventada' }), /não está na lista TESE/);
    assert.throws(() => f.novo('Chamados', 'Aberto', { ORCVALOR: 'caro' }), /ORCVALOR/);
    assert.equal(f.etapa('Trabalhista', 'Desqualificado'), 'C21:APOLOGY');
    assert.throws(() => f.etapa('Trabalhista', 'Rascunho'), /não existe no funil/);
    assert.equal(f.negocios.size, 2);
  });
  test('etapa manda em STAGE_SEMANTIC_ID e CLOSED, como em bitrix/etapas.json', async () => {
    const f = Falso.criar();
    for (const funil of FUNIS) {
      for (const e of ETAPAS[funil]) {
        const d = f.negocios.get(f.novo(funil, e.nome, { TITLE: e.nome }));
        assert.deepEqual([d.STAGE_ID, d.STAGE_SEMANTIC_ID, d.CLOSED, d.CATEGORY_ID], [e.id, { A: 'P', G: 'S', P: 'F' }[e.tipo], e.tipo === 'A' ? 'N' : 'Y', String(IDS.funis[funil])], `${funil} › ${e.nome}`);
      }
    }
    const status = await direto(f, 'crm.status.list', { filter: { ENTITY_ID: 'DEAL_STAGE_21' } });
    assert.deepEqual(status.result.map((s) => s.STATUS_ID), ETAPAS.Trabalhista.map((e) => e.id));
    assert.deepEqual(Object.keys(status.result[0]), ['ID', 'ENTITY_ID', 'STATUS_ID', 'NAME', 'NAME_INIT', 'SORT', 'SYSTEM', 'COLOR', 'SEMANTICS', 'CATEGORY_ID', 'DESCRIPTION', 'EXTRA']);
    assert.equal(status.next, undefined);
    // mover fecha, reabre e anota a etapa anterior; etapa de outro funil e troca de funil são recusadas
    const id = f.novo('Trabalhista', 'Novo lead', { TITLE: 'Lead' });
    await f.bx.moverNegocio(id, 'Trabalhista', 'Desqualificado');
    assert.deepEqual([f.negocios.get(id).STAGE_SEMANTIC_ID, f.negocios.get(id).CLOSED, f.negocios.get(id).PREVIOUS_STAGE_ID, f.negocios.get(id).IS_NEW], ['F', 'Y', 'C21:NEW', 'N']);
    await f.bx.moverNegocio(id, 'Trabalhista', 'Em qualificação');
    assert.deepEqual([f.negocios.get(id).STAGE_SEMANTIC_ID, f.negocios.get(id).CLOSED, f.negocios.get(id).PREVIOUS_STAGE_ID], ['P', 'N', 'C21:APOLOGY']);
    assert.equal((await direto(f, 'crm.deal.update', { id, fields: { STAGE_ID: 'C17:NEW' } })).error, 'FALSO_ETAPA_DE_OUTRO_FUNIL');
    assert.equal((await direto(f, 'crm.deal.update', { id, fields: { CATEGORY_ID: 17 } })).error, 'FALSO_MUDANCA_DE_FUNIL');
    assert.equal((await direto(f, 'crm.deal.update', { id, fields: { CAMPO_INVENTADO: 1 } })).error, 'FALSO_CAMPO_DESCONHECIDO');
    assert.equal((await direto(f, 'crm.deal.add', { fields: { TITLE: 'x', CATEGORY_ID: 99 } })).error, 'FALSO_FUNIL_DESCONHECIDO');
    assert.deepEqual(await direto(f, 'crm.deal.get', { id: 999999 }), { status: 400, error: '', error_description: 'Not found' });
  });
  test('cliente que volta: quando um negócio é ganho, os outros do mesmo contato passam a IS_RETURN_CUSTOMER na hora', async () => {
    const f = Falso.criar(), contato = f.contato({ nome: 'Ana Silva' });
    const a = f.novo('Indicações', 'Rascunho', { TITLE: 'A', CONTACT_ID: contato }), b = f.novo('Trabalhista', 'Novo lead', { TITLE: 'B', CONTACT_ID: contato }), alheio = f.novo('Chamados', 'Aberto', { TITLE: 'De outro cliente' });
    const marcas = () => [a, b, alheio].map((id) => f.negocios.get(id).IS_RETURN_CUSTOMER);
    assert.deepEqual(marcas(), ['N', 'N', 'N']);
    await f.bx.moverNegocio(a, 'Indicações', 'Aguardando distribuição');
    assert.deepEqual(marcas(), ['N', 'N', 'N'], 'andar de etapa sem ganhar não marca ninguém');
    await f.bx.moverNegocio(a, 'Indicações', 'Encerrada com êxito');
    assert.deepEqual(marcas(), ['N', 'Y', 'N'], 'o outro negócio do mesmo contato é marcado sem ter sido gravado; o ganho e o de outro cliente, não');
    assert.equal(f.negocios.get(f.novo('Chamados', 'Aberto', { TITLE: 'C', CONTACT_ID: contato })).IS_RETURN_CUSTOMER, 'Y', 'e o que nasce depois já nasce marcado');
    // com empresa no negócio, o cliente é a empresa
    const empresa = f.empresa({ nome: 'Parceira' });
    const e1 = f.novo('Faturas', 'A vencer', { TITLE: 'Fatura 1', COMPANY_ID: empresa }), e2 = f.novo('Faturas', 'A vencer', { TITLE: 'Fatura 2', COMPANY_ID: empresa, CONTACT_ID: contato });
    assert.deepEqual([e1, e2].map((id) => f.negocios.get(id).IS_RETURN_CUSTOMER), ['N', 'N']);
    await f.bx.moverNegocio(e1, 'Faturas', ETAPAS.Faturas.find((x) => x.tipo === 'G').nome);
    assert.deepEqual([e1, e2].map((id) => f.negocios.get(id).IS_RETURN_CUSTOMER), ['N', 'Y']);
  });
  test('crm.deal.get e crm.deal.list: campo vazio, valor do negócio, select e UF_', async () => {
    const f = Falso.criar();
    const cheio = f.novo('Faturas', 'A vencer', { TITLE: 'Cheio', OPPORTUNITY: 1234.5, NUMERO: 'F-1', TESE: 'Revisão de veículos', ORCVALOR: 10, LEMBRETES: 2, ACPERC: 1.5, LIMPROT: '2026-12-20', ENVEM: '2026-12-10T14:30:15Z', URGENTE: true, ADVOGADO: '905', TIPOPED: ['FGTS'], ITENS: ['a'] });
    const vazio = f.novo('Faturas', 'A vencer', { TITLE: 'Vazio' });
    const lido = (await direto(f, 'crm.deal.get', { id: vazio })).result;
    // crm.deal.get: campo sem valor é "" (sim/não "0"; vários valores []; lista de vários nunca gravada false; arquivo nem aparece)
    for (const c of ['NUMERO', 'RESUMO', 'TESE', 'ORCVALOR', 'LEMBRETES', 'ACPERC', 'LIMPROT', 'ENVEM', 'ADVOGADO']) assert.equal(lido[dx(c)], '', c);
    assert.deepEqual([lido[dx('URGENTE')], lido[dx('ITENS')], lido[dx('TIPOPED')], dx('COMPROV') in lido, lido.OPPORTUNITY], ['0', [], false, false, '0.00']);
    assert.equal(Object.keys(lido).filter((k) => !k.startsWith('UF_')).length, 47, 'os 47 campos padrão do negócio');
    // crm.deal.list sem select: só os campos padrão, valor com 8 casas
    const semSelect = (await direto(f, 'crm.deal.list', { filter: { ID: [cheio, vazio] }, order: { ID: 'ASC' } })).result;
    assert.equal(Object.keys(semSelect[0]).length, 47);
    assert.ok(Object.keys(semSelect[0]).every((k) => !k.startsWith('UF_')), 'sem select, crm.deal.list não devolve UF_');
    assert.deepEqual([semSelect[0].OPPORTUNITY, semSelect[1].OPPORTUNITY, semSelect[0].ID], ['1234.50000000', '0.00000000', String(cheio)]);
    // com UF_*: texto, lista, dinheiro, inteiro, número, funcionário e arquivo vazios vêm null; data e data e hora vêm ""
    const [c, v] = (await direto(f, 'crm.deal.list', { filter: { ID: [cheio, vazio] }, select: ['ID', 'TITLE', 'UF_*'], order: { ID: 'ASC' } })).result;
    for (const k of ['NUMERO', 'RESUMO', 'TESE', 'ORCVALOR', 'LEMBRETES', 'ACPERC', 'ADVOGADO', 'COMPROV']) assert.equal(v[dx(k)], null, k);
    assert.deepEqual([v[dx('LIMPROT')], v[dx('ENVEM')], v[dx('URGENTE')], v[dx('ITENS')], v[dx('TIPOPED')]], ['', '', '0', [], false]);
    assert.deepEqual([c[dx('NUMERO')], c[dx('TESE')], c[dx('ORCVALOR')], c[dx('LEMBRETES')], c[dx('ACPERC')], c[dx('LIMPROT')], c[dx('ENVEM')], c[dx('URGENTE')], c[dx('ADVOGADO')]],
      ['F-1', f.lista('TESE', 'Revisão de veículos'), '10|BRL', '2', '1.5', '2026-12-20T03:00:00+03:00', '2026-12-10T17:30:15+03:00', '1', '905']);
    assert.deepEqual([c[dx('TIPOPED')], c[dx('ITENS')]], [[Number(f.lista('TIPOPED', 'FGTS'))], ['a']]);
    assert.deepEqual(Object.keys(c).filter((k) => !k.startsWith('UF_')), ['ID', 'TITLE']);
    // select pelo nome: só o pedido, mais o ID
    assert.deepEqual((await direto(f, 'crm.deal.list', { filter: { ID: cheio }, select: ['TITLE', dx('NUMERO')] })).result, [{ ID: String(cheio), TITLE: 'Cheio', [dx('NUMERO')]: 'F-1' }]);
    // limpar: o campo volta a ""; a lista de vários limpa fica []
    await f.bx.mudarNegocio(cheio, await f.bx.campos({ NUMERO: '', TESE: null, ORCVALOR: '', URGENTE: false, TIPOPED: [], ENVEM: '' }));
    const limpo = f.negocios.get(cheio);
    assert.deepEqual([limpo[dx('NUMERO')], limpo[dx('TESE')], limpo[dx('ORCVALOR')], limpo[dx('URGENTE')], limpo[dx('TIPOPED')], limpo[dx('ENVEM')]], ['', '', '', '0', [], '']);
  });
  test('listagem: páginas de 50 com next e total, filtros e ordem', async () => {
    const f = Falso.criar();
    for (let i = 1; i <= 120; i++) f.novo(i <= 100 ? 'Chamados' : 'Despesas', i <= 100 ? 'Aberto' : 'A pagar', { TITLE: `Negócio ${String(i).padStart(3, '0')}`, OPPORTUNITY: i, LEMBRETES: i % 3, CONTACT_ID: i % 2 ? 500 : undefined, ADVOGADO: i % 10 === 0 ? '905' : undefined });
    const p1 = await direto(f, 'crm.deal.list', { select: ['ID'] }), p2 = await direto(f, 'crm.deal.list', { select: ['ID'], start: 50 }), p3 = await direto(f, 'crm.deal.list', { select: ['ID'], start: 100 });
    assert.deepEqual([p1.result.length, p1.next, p1.total], [50, 50, 120]);
    assert.deepEqual([p2.result.length, p2.next, p2.total], [50, 100, 120]);
    assert.deepEqual([p3.result.length, p3.next, p3.total], [20, undefined, 120]);
    assert.deepEqual(p1.result[0], { ID: '1001' }, 'sem ordem pedida: ID crescente; ID em texto');
    const conta = async (filter) => (await direto(f, 'crm.deal.list', { filter, select: ['ID'] })).total;
    assert.equal(await conta({ CATEGORY_ID: IDS.funis.Despesas }), 20);
    assert.equal(await conta({ '!CATEGORY_ID': IDS.funis.Despesas }), 100);
    assert.equal(await conta({ '@CATEGORY_ID': [IDS.funis.Despesas, IDS.funis.Chamados] }), 120);
    assert.equal(await conta({ '>OPPORTUNITY': 100 }), 20);
    assert.equal(await conta({ '>=OPPORTUNITY': 100, '<OPPORTUNITY': 110 }), 10);
    assert.equal(await conta({ '%TITLE': 'gócio 01' }), 10);
    assert.equal(await conta({ TITLE: 'NEGÓCIO 007' }), 1, 'igualdade de texto sem olhar maiúsculas');
    assert.equal(await conta({ CONTACT_ID: 500 }), 60);
    assert.equal(await conta({ CONTACT_ID: 0 }), 60, 'sem contato');
    assert.equal(await conta({ [dx('ADVOGADO')]: 905 }), 12);
    assert.equal(await conta({ [dx('ADVOGADO')]: false }), 108);
    assert.equal(await conta({ [`>=${dx('LEMBRETES')}`]: 2 }), 40);
    assert.equal(await conta({ STAGE_SEMANTIC_ID: 'P', CLOSED: 'N' }), 120);
    assert.equal(await conta({ ID: [1001, 1002, 999999] }), 2);
    const ordem = async (order, n = 3) => (await direto(f, 'crm.deal.list', { order, select: ['ID', 'TITLE'] })).result.slice(0, n).map((d) => d.TITLE);
    assert.deepEqual(await ordem({ ID: 'DESC' }), ['Negócio 120', 'Negócio 119', 'Negócio 118']);
    assert.deepEqual(await ordem({ TITLE: 'ASC' }), ['Negócio 001', 'Negócio 002', 'Negócio 003']);
    assert.deepEqual(await ordem({ OPPORTUNITY: 'desc' }, 2), ['Negócio 120', 'Negócio 119']);
    assert.equal((await direto(f, 'crm.deal.list', { filter: 'ID=1' })).status, 400);
    // crm.*.userfield.list vem inteiro, sem páginas
    const campos = await direto(f, 'crm.deal.userfield.list', {});
    assert.deepEqual([campos.result.length, campos.next, campos.total], [Object.keys(CAMPOS.negocio).length, undefined, Object.keys(CAMPOS.negocio).length]);
    const tese = campos.result.find((c) => c.FIELD_NAME === dx('TESE'));
    assert.deepEqual([tese.USER_TYPE_ID, tese.MULTIPLE, tese.LIST.map((x) => x.VALUE)], ['enumeration', 'N', CAMPOS.negocio.TESE.lista]);
    assert.deepEqual(campos.result.find((c) => c.FIELD_NAME === dx('ORCVALOR')).SETTINGS, { DEFAULT_VALUE: '', DEFAULT_CURRENCY: 'BRL' });
  });
  test('datas no filtro: no campo do projeto, dia e hora sem fuso são os de Brasília; no campo padrão vale o fuso escrito', async () => {
    const f = Falso.criar();
    const id = f.novo('Indicações', 'Rascunho', { TITLE: 'x', ENVEM: '2026-12-10T22:00:00-03:00', DATE_CREATE: '2026-12-10T22:00:00-03:00' });      // já é dia 11 no fuso do portal
    assert.equal(f.negocios.get(id)[dx('ENVEM')], '2026-12-11T04:00:00+03:00');
    const conta = async (filter) => (await direto(f, 'crm.deal.list', { filter, select: ['ID'] })).total;
    assert.equal(await conta({ [`<${dx('ENVEM')}`]: '2026-12-11' }), 1, 'o dia do filtro começa à meia-noite de Brasília');
    assert.equal(await conta({ [`>=${dx('ENVEM')}`]: '2026-12-11' }), 0);
    assert.equal(await conta({ [`>=${dx('ENVEM')}`]: '2026-12-10T22:00:00' }), 1);
    assert.equal(await conta({ [`>${dx('ENVEM')}`]: '2026-12-10T22:00:00' }), 0);
    assert.equal(await conta({ '>=DATE_CREATE': '2026-12-11T01:00:00Z' }), 1, 'no campo padrão o fuso escrito vale');
    assert.equal(await conta({ '>DATE_CREATE': '2026-12-11T04:00:00+03:00' }), 0);
    assert.equal(await conta({ '<DATE_CREATE': '2026-12-11T00:00:00-03:00' }), 1);
    for (const semFuso of ['2026-12-11', '2026-12-10T22:00:00', '2026-12-10 22:00:00']) assert.equal((await direto(f, 'crm.deal.list', { filter: { '<DATE_CREATE': semFuso } })).error, 'FALSO_FILTRO_SEM_FUSO', semFuso);
    assert.equal((await direto(f, 'crm.deal.list', { filter: { [`>=${dx('ENVEM')}`]: '2026-12-10T22:00:00-03:00' } })).error, 'FALSO_FILTRO_FUSO');
  });
  test('ajudantes: usuário, empresa, contato, pasta, arquivo e comentário', async () => {
    const f = Falso.criar();
    assert.equal(f.usuario({ id: '905', nome: 'Dra. Beatriz Lopes', cargo: 'Advogada' }), 905);
    const u = (await direto(f, 'user.get', { ID: 905 })).result[0];
    assert.deepEqual([u.ID, u.ACTIVE, u.NAME, u.LAST_NAME, u.WORK_POSITION, typeof u.XML_ID], ['905', true, 'Dra.', 'Beatriz Lopes', 'Advogada', 'string']);
    f.usuario({ id: 906, nome: 'Lúcia Andrade' });
    assert.ok(!('WORK_POSITION' in f.usuarios.get(906)) && !('SECOND_NAME' in f.usuarios.get(906)), 'cargo e nome do meio vazios nem aparecem');
    assert.deepEqual(Object.keys(await direto(f, 'user.get', { ID: 999 })), ['status', 'result', 'time'], 'quem não existe: a resposta vem sem total');
    assert.deepEqual((await direto(f, 'user.get', { ID: 999 })).result, []);
    assert.throws(() => f.usuario({ nome: 'Sem id' }), /id numérico/);
    const e = f.empresa({ nome: 'Banco Parceiro', cnpj: '11.222.333/0001-81', codigo: 'P-001', pacote: 1500, sitPortal: 'Ativa' });
    assert.deepEqual([f.empresas.get(e).TITLE, f.empresas.get(e).COMPANY_TYPE, f.empresas.get(e)[CNPJ], f.empresas.get(e)[dx('PACOTE')], f.empresas.get(e)[dx('SITPORTAL')]], ['Banco Parceiro', 'PARTNER', '11222333000181', '1500|BRL', f.lista('SITPORTAL', 'Ativa')]);
    assert.throws(() => f.empresa({ cnpj: '1' }), /precisa de nome/);
    assert.throws(() => f.empresa({ nome: 'x', sitPortal: 'Situação inventada' }), /não está na lista/);
    const c = f.contato({ nome: 'Ana Maria Silva', cpf: '123.456.789-09', telefone: '(51) 99999-0000', email: 'ana@exemplo.invalid', lgpdEm: '2026-12-01T12:00:00Z' });
    assert.deepEqual([f.contatos.get(c).NAME, f.contatos.get(c).LAST_NAME, f.contatos.get(c)[CPF], f.contatos.get(c).HAS_PHONE, f.contatos.get(c)[dx('LGPDEM')]], ['Ana', 'Maria Silva', '12345678909', 'Y', '2026-12-01T15:00:00+03:00']);
    assert.throws(() => f.contato({ cpf: '1' }), /precisa de nome/);
    const p = f.pasta(IDS.drive.Clientes, 'Cliente A');
    assert.equal(f.pasta(IDS.drive.Clientes, 'Cliente A'), p, 'f.pasta acha a que já existe');
    assert.throws(() => f.pasta(999999, 'x'), /falso: /);
    const a = f.arquivo(p, 'doc.pdf', Buffer.from('%PDF'), { em: '2026-12-01T10:00:00-03:00' }), b = f.arquivo(p, 'doc.pdf', 'texto');
    assert.deepEqual([f.arquivos.get(a).NAME, f.arquivos.get(a).SIZE, f.arquivos.get(a).CREATE_TIME, f.arquivos.get(b).NAME], ['doc.pdf', '4', '2026-12-01T16:00:00+03:00', 'doc (1).pdf']);
    assert.equal((await f.bx.baixar(b)).bytes.toString(), 'texto');
    const n = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
    const k = f.comentario(n, 'Mensagem', { autorId: 905, quando: '2026-12-01T10:00:00-03:00' });
    assert.deepEqual(f.comentarios.get(k), { ID: String(k), ENTITY_ID: n, ENTITY_TYPE: 'deal', CREATED: '2026-12-01T16:00:00+03:00', COMMENT: 'Mensagem', AUTHOR_ID: '905' });
    assert.throws(() => f.comentario(999999, 'x'), /negócio que não existe/);
    for (const mapa of ['negocios', 'contatos', 'empresas', 'pastas', 'arquivos', 'tarefas', 'comentarios', 'usuarios']) assert.ok(f[mapa] instanceof Map, mapa);
    assert.equal(f.negocios.get(String(n)), f.negocios.get(n), 'os mapas aceitam o id em número ou em texto');
  });
  test('Drive e tarefas: quem acabou de criar recebe ids em número; lido depois, vem tudo em texto', async () => {
    const f = Falso.criar();
    f.usuario({ id: 905, nome: 'Dra. Beatriz Lopes' });
    const nova = (await direto(f, 'disk.folder.addsubfolder', { id: IDS.drive.Clientes, data: { NAME: 'Cliente A' } })).result;
    assert.deepEqual([typeof nova.ID, typeof nova.REAL_OBJECT_ID, nova.PARENT_ID, nova.DELETED_TYPE, nova.DELETED_BY, nova.TYPE], ['number', 'number', String(IDS.drive.Clientes), 0, null, 'folder']);
    const lida = (await direto(f, 'disk.folder.get', { id: nova.ID })).result;
    assert.deepEqual([lida.ID, lida.REAL_OBJECT_ID, lida.DELETED_TYPE, lida.DELETED_BY], [String(nova.ID), String(nova.ID), '0', '0']);
    assert.deepEqual(Object.keys(lida), ['ID', 'NAME', 'CODE', 'STORAGE_ID', 'TYPE', 'REAL_OBJECT_ID', 'PARENT_ID', 'DELETED_TYPE', 'CREATE_TIME', 'UPDATE_TIME', 'DELETE_TIME', 'CREATED_BY', 'UPDATED_BY', 'DELETED_BY', 'DETAIL_URL']);
    const repetida = await direto(f, 'disk.folder.addsubfolder', { id: IDS.drive.Clientes, data: { NAME: 'Cliente A' } });
    assert.deepEqual([repetida.status, repetida.error], [400, 'DISK_OBJ_22000']);
    const enviado = (await direto(f, 'disk.folder.uploadfile', { id: nova.ID, data: { NAME: 'a.pdf' }, fileContent: ['a.pdf', b64('%PDF')], generateUniqueName: true })).result;
    assert.deepEqual([typeof enviado.ID, typeof enviado.FILE_ID, typeof enviado.GLOBAL_CONTENT_VERSION, enviado.SIZE, enviado.DELETED_TYPE], ['number', 'number', 'number', '4', 0]);
    const arquivo = (await direto(f, 'disk.file.get', { id: enviado.ID })).result;
    assert.deepEqual(Object.keys(arquivo), ['ID', 'NAME', 'CODE', 'STORAGE_ID', 'TYPE', 'PARENT_ID', 'DELETED_TYPE', 'GLOBAL_CONTENT_VERSION', 'FILE_ID', 'SIZE', 'CREATE_TIME', 'UPDATE_TIME', 'DELETE_TIME', 'CREATED_BY', 'UPDATED_BY', 'DELETED_BY', 'DOWNLOAD_URL', 'DETAIL_URL']);
    assert.deepEqual([arquivo.ID, arquivo.FILE_ID, arquivo.GLOBAL_CONTENT_VERSION], [String(enviado.ID), String(enviado.FILE_ID), '1']);
    assert.deepEqual([(await direto(f, 'disk.file.markdeleted', { id: enviado.ID })).result.DELETED_TYPE, (await direto(f, 'disk.file.markdeleted', { id: enviado.ID })).result.DELETED_TYPE], [3, '3']);
    assert.deepEqual(await direto(f, 'disk.file.get', { id: 999999 }), { status: 400, error: 'ERROR_NOT_FOUND', error_description: "Could not find entity with id '999999'." });
    assert.equal((await direto(f, 'disk.folder.deletetree', { id: nova.ID })).result, true);
    assert.equal(f.pastas.has(nova.ID), false);
    // tarefas: datas no fuso de quem chama (-03:00); a resposta de add não traz os campos UF_; get com select traz só o pedido
    const criada = (await direto(f, 'tasks.task.add', { fields: { TITLE: 'T', RESPONSIBLE_ID: 905, DEADLINE: '2026-12-31T16:00:00Z', UF_CRM_TASK: ['D_7'] } })).result.task;
    assert.deepEqual([criada.title, criada.deadline, criada.status, criada.responsibleId, 'ufCrmTask' in criada, typeof criada.id, typeof criada.chatId, criada.outlookVersion], ['T', '2026-12-31T13:00:00-03:00', '2', '905', false, 'string', 'number', '1']);
    assert.match(criada.createdDate, /-03:00$/);
    assert.deepEqual(criada.responsible, { id: '905', name: 'Dra. Beatriz Lopes', link: '/company/personal/user/905/', icon: '/bitrix/images/tasks/default_avatar.png', workPosition: null });
    const lidaT = (await direto(f, 'tasks.task.get', { taskId: criada.id, select: ['ID', 'TITLE', 'STATUS', 'UF_CRM_TASK'] })).result.task;
    assert.deepEqual(Object.keys(lidaT), ['id', 'title', 'status', 'ufCrmTask', 'ufTaskWebdavFiles', 'ufMailMessage', 'favorite', 'group', 'action']);
    assert.deepEqual(lidaT.ufCrmTask, ['D_7']);
    assert.deepEqual((await direto(f, 'tasks.task.list', { filter: { '%TITLE': 'T' }, select: ['ID', 'TITLE'] })).result, { tasks: [{ id: criada.id, title: 'T', group: [] }] });
    assert.equal((await direto(f, 'tasks.task.complete', { taskId: criada.id })).result.task.status, '5');
    assert.deepEqual(await direto(f, 'tasks.task.complete', { taskId: criada.id }), { status: 400, error: '0', error_description: 'Esta atividade não é permitida.' });
    assert.equal((await direto(f, 'tasks.task.delete', { taskId: criada.id })).result.task, true);
    assert.deepEqual((await direto(f, 'tasks.task.get', { taskId: criada.id })).result, [], 'a tarefa apagada não dá erro: resultado vazio');
    assert.equal((await direto(f, 'tasks.task.delete', { taskId: criada.id })).error, '1048582');
  });
  test('é rápido com o volume do modo de exemplo, e cada um é independente', async () => {
    const inicio = process.cpuUsage(), f = Falso.criar(), g = Falso.criar();      // tempo de processador: não depende de a máquina estar ocupada
    for (let i = 1; i <= 400; i++) f.novo(FUNIS[i % 7], ETAPAS[FUNIS[i % 7]][0].nome, { TITLE: `Negócio ${i}`, NUMERO: `N-${i}`, ORCVALOR: i, ADVOGADO: String(900 + (i % 10)), ENVEM: '2026-12-10T14:30:15Z' });
    let total = 0;
    for (let volta = 0; volta < 5; volta++) for (const funil of FUNIS) total += (await f.bx.negocios(funil)).length;
    assert.equal(total, 2000);
    assert.equal((await f.bx.negocios('Indicações', { [dx('ADVOGADO')]: '907' })).length, 6);
    const gasto = process.cpuUsage(inicio), ms = Math.round((gasto.user + gasto.system) / 1000);
    assert.ok(ms < 3000, `montar 400 negócios e listar tudo 5 vezes gastou ${ms} ms de processador`);
    assert.equal(g.negocios.size, 0);
    assert.equal(g.chamadas.length, 0);
    assert.equal(Falso.BASE, 'https://falso.invalid/rest/1/x/');
  });
});

describe('a guarda do roteiro de conferência (crm/testes/real.js) só deixa mexer no que o roteiro criou', () => {
  const { guarda, limpar, MARCA, MARCA_PASTA, RESPONSAVEL } = require('./real');
  test('carregar o roteiro dentro da suíte não roda nada nem toca na rede', () => {
    assert.equal(typeof guarda, 'function');
    assert.equal(MARCA, '[TESTE AUTOMÁTICO - pode apagar]');
    assert.equal(RESPONSAVEL, 11);
  });
  test('barra antes de sair: método fora da lista, registro alheio, falta da marca, empresa, outro host', async () => {
    const f = Falso.criar(), g = guarda(f.buscar, 'falso.invalid'), bx = Bitrix.criar(Falso.BASE, g, { esperas: [] });
    f.usuario({ id: RESPONSAVEL, nome: 'Responsável de Teste' });
    const alheio = f.novo('Chamados', 'Aberto', { TITLE: 'Negócio de um cliente de verdade' }), pastaAlheia = f.pasta(IDS.drive.Clientes, 'Cliente de verdade'), arquivoAlheio = f.arquivo(pastaAlheia, 'a.pdf', 'x');
    const empresaAlheia = f.empresa({ nome: 'Parceira de verdade' });
    const tarefaAlheia = await f.bx.criarTarefa({ titulo: 'Tarefa de verdade', responsavelId: RESPONSAVEL });
    await bx.dic();                                              // leitura é livre: o dicionário já fica lido, para sobrar só o que a guarda tem de barrar
    f.chamadas.length = 0;
    const barrados = [
      () => bx.mudarNegocio(alheio, { TITLE: `${MARCA} x` }), () => bx.apagarNegocio(alheio), () => bx.comentar(alheio, `${MARCA} oi`),
      () => bx.criarNegocio('Chamados', 'Aberto', { TITLE: 'sem a marca' }), () => bx.criarNegocio('Chamados', 'Aberto', { TITLE: `${MARCA} com empresa`, COMPANY_ID: empresaAlheia }),
      () => bx.criarContato({ nome: 'Contato sem marca' }), () => bx.criarEmpresa({ nome: `${MARCA} empresa` }), () => bx.mudarEmpresa(empresaAlheia, { TITLE: 'x' }),
      () => bx.chamar('disk.folder.addsubfolder', { id: IDS.drive.Acervo, data: { NAME: `${MARCA_PASTA} 1` } }), () => bx.chamar('disk.folder.addsubfolder', { id: IDS.drive.Clientes, data: { NAME: 'pasta sem marca' } }),
      () => bx.enviar(pastaAlheia, 'a.pdf', b64('x')), () => bx.apagarArquivo(arquivoAlheio), () => bx.chamar('disk.folder.deletetree', { id: pastaAlheia }), () => bx.chamar('disk.file.delete', { id: arquivoAlheio }),
      () => bx.criarTarefa({ titulo: `${MARCA} tarefa`, responsavelId: 12 }), () => bx.criarTarefa({ titulo: 'tarefa sem marca', responsavelId: RESPONSAVEL }), () => bx.concluirTarefa(tarefaAlheia), () => bx.apagarTarefa(tarefaAlheia),
      () => bx.chamar('crm.deal.userfield.add', { fields: {} }), () => bx.chamar('crm.status.add', { fields: {} }), () => bx.chamar('user.update', { ID: 1 }), () => bx.chamar('batch', { cmd: {} }), () => bx.chamar('crm.contact.update', { id: 1, fields: {} }),
    ];
    for (const fazer of barrados) await recusa(fazer, 502, FORA);
    assert.equal(f.chamadas.length, 0, 'nenhum dos pedidos barrados chegou ao Bitrix24');
    assert.equal(g.violacoes.length, barrados.length);
    await assert.rejects(g('https://outro.exemplo.invalid/rest/1/x/crm.deal.list', { method: 'POST', body: '{}' }), /GUARDA/);
    await assert.rejects(g('http://falso.invalid/rest/1/x/crm.deal.list', { method: 'POST', body: '{}' }), /GUARDA/);
    assert.deepEqual([f.negocios.get(alheio).TITLE, f.pastas.has(pastaAlheia), f.arquivos.has(arquivoAlheio), f.tarefas.get(tarefaAlheia).status], ['Negócio de um cliente de verdade', true, true, '2']);
  });
  test('deixa passar o que é do roteiro: criar com a marca, mexer e apagar o que ele mesmo criou; leitura é livre', async () => {
    const f = Falso.criar(), g = guarda(f.buscar, 'falso.invalid'), bx = Bitrix.criar(Falso.BASE, g, { esperas: [] });
    f.usuario({ id: RESPONSAVEL, nome: 'Responsável de Teste' });
    const id = await bx.criarNegocio('Chamados', 'Aberto', { TITLE: `${MARCA} Chamados 1` });
    await bx.mudarNegocio(id, { TITLE: `${MARCA} Chamados 1 (mudado)` });
    await recusa(() => bx.mudarNegocio(id, { TITLE: 'perdeu a marca' }), 502, FORA);
    await bx.comentar(id, `${MARCA} comentário`);
    await recusa(() => bx.comentar(id, 'comentário sem marca'), 502, FORA);
    const pasta = await bx.subpasta(IDS.drive.Clientes, `${MARCA_PASTA} 1`), arquivo = await bx.enviar(pasta, `${MARCA_PASTA} a.pdf`, b64('x'));
    assert.equal((await bx.baixar(arquivo.id)).bytes.toString(), 'x');
    await bx.apagarArquivo(arquivo.id);
    const tarefa = await bx.criarTarefa({ titulo: `${MARCA} tarefa`, responsavelId: RESPONSAVEL, negocioId: id });
    await recusa(() => bx.mudarTarefa(tarefa, { responsavelId: 12 }), 502, FORA);
    await bx.concluirTarefa(tarefa);
    await bx.apagarTarefa(tarefa);
    await bx.chamar('disk.folder.deletetree', { id: pasta });
    await bx.apagarNegocio(id);
    assert.equal((await bx.usuarios()).length, 1);
    assert.equal(g.violacoes.length, 3);
    assert.deepEqual([f.negocios.size, f.tarefas.size, f.pastas.has(pasta)], [0, 0, false]);
    assert.throws(() => g.adotar('negocio', 5, 'Negócio de um cliente'), /não é adotado/);
    g.adotar('negocio', 5, `${MARCA} sobra`);
  });
  test('modo --limpar: acha e apaga só o que começa com a marca; o parecido fica', async () => {
    const f = Falso.criar(), g = guarda(f.buscar, 'falso.invalid'), bx = Bitrix.criar(Falso.BASE, g, { esperas: [] });
    f.usuario({ id: RESPONSAVEL, nome: 'Responsável de Teste' });
    f.usuario({ id: 12, nome: 'Outra Pessoa' });
    assert.deepEqual(await limpar(bx, g), [], 'portal sem sobra: nada a fazer');
    assert.equal(f.chamadas.some((c) => /delete|deletetree|markdeleted|update|add/.test(c.metodo)), false, 'sem sobra, só leitura');
    // sobras de um roteiro que tivesse parado no meio
    const negocio = f.novo('Chamados', 'Aberto', { TITLE: `${MARCA} Chamados 123` }), contato = f.contato({ nome: `${MARCA} Contato 123` });
    const pasta = f.pasta(IDS.drive.Clientes, `${MARCA_PASTA} 123`), arquivo = f.arquivo(pasta, 'a.pdf', 'x');
    const tarefa = await f.bx.criarTarefa({ titulo: `${MARCA} tarefa 123`, responsavelId: RESPONSAVEL });
    // parecidos que não são do roteiro: a marca no meio do título, pasta de cliente com o texto no nome, tarefa de outra pessoa, pasta fora de Clientes
    const citado = f.novo('Chamados', 'Aberto', { TITLE: `Dúvida sobre ${MARCA}` }), outroContato = f.contato({ nome: `Maria ${MARCA}` });
    const pastaDeCliente = f.pasta(IDS.drive.Clientes, `123.456.789-09 - Fulano ${MARCA_PASTA} 1`), pastaDeFora = f.pasta(IDS.drive.Acervo, `${MARCA_PASTA} 9`);
    const tarefaDeOutro = await f.bx.criarTarefa({ titulo: `${MARCA} tarefa de outra pessoa`, responsavelId: 12 });
    const apagados = [];
    assert.deepEqual(await limpar(bx, g, (linha) => apagados.push(linha)), []);
    assert.deepEqual(apagados.sort(), [`apagado: contato ${contato}`, `apagado: negocio ${negocio}`, `apagado: pasta ${pasta}`, `apagado: tarefa ${tarefa}`].sort());
    assert.deepEqual([f.negocios.has(negocio), f.contatos.has(contato), f.pastas.has(pasta), f.arquivos.has(arquivo), f.tarefas.has(tarefa)], [false, false, false, false, false]);
    assert.deepEqual([f.negocios.has(citado), f.contatos.has(outroContato), f.pastas.has(pastaDeCliente), f.pastas.has(pastaDeFora), f.tarefas.has(tarefaDeOutro)], [true, true, true, true, true]);
    assert.equal(g.violacoes.length, 0);
  });
});

// A4 e B8 da auditoria: a espera entre tentativas não segura a vaga da fila, o limitador de taxa (balde de fichas) e o prazo do
// pedido (Bitrix.noPedido(sinal, fn, { ate })) na chamada.
describe('fila, ritmo e prazo do pedido', () => {
  const pendurada = (o) => new Promise((_, recusar) => { o.signal.addEventListener('abort', () => recusar(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })), { once: true }); });

  test('enquanto dois pedidos dormem entre tentativas (limite do Bitrix24), a chamada de um terceiro não espera por eles', async () => {
    const f = Falso.criar(), bx = cliente(f, { esperas: [300, 300, 300] });
    await bx.dic();
    f.falhar('crm.deal.list', 6, 'limite');                  // as duas listas recusadas 3 vezes cada: 900 ms de espera para cada uma
    const t0 = Date.now();
    const a = Bitrix.noPedido(null, () => bx.negocios('Faturas', {})).then(() => Date.now() - t0);
    const b = Bitrix.noPedido(null, () => bx.negocios('Despesas', {})).then(() => Date.now() - t0);
    await new Promise((ok) => setTimeout(ok, 50));
    const t1 = Date.now();
    await Bitrix.noPedido(null, () => bx.chamar('crm.company.get', { id: 1 }).catch(() => null));
    const c = Date.now() - t1;
    assert.ok(c < 200, `a chamada do outro pedido esperou ${c} ms (as vagas estavam presas na espera entre tentativas)`);
    const [ta, tb] = await Promise.all([a, b]);
    assert.ok(ta >= 850 && tb >= 850, 'as duas listas esperaram as três tentativas');
    assert.equal(pedidos(f, 'crm.deal.list').length, 8);
  });

  test('limitador de taxa: a rajada sai na hora e o resto, no ritmo; ritmo 0 desliga; quem desiste na espera da ficha sai dela', async () => {
    const f = Falso.criar(), horas = [];
    const marcando = (url, o) => { horas.push(Date.now()); return f.buscar(url, o); };
    const bx = cliente(f, { ritmo: 10, rajada: 3 }, marcando);
    const t0 = Date.now();
    await Promise.all(Array.from({ length: 8 }, (_, i) => bx.chamar('server.time', { i })));
    const depois = horas.map((h) => h - t0);
    assert.ok(depois.slice(0, 3).every((ms) => ms < 60), `a rajada de 3 sai na hora (${depois})`);
    assert.ok(depois[7] >= 400, `as 5 seguintes, a 10 por segundo, levam uns 500 ms (${depois})`);
    for (let i = 4; i < 8; i++) assert.ok(depois[i] - depois[i - 1] >= 60, `uma a cada ~100 ms (${depois})`);
    // ritmo 0: sem espera nenhuma
    horas.length = 0;
    const livre = cliente(f, { ritmo: 0 }, marcando), t1 = Date.now();
    await Promise.all(Array.from({ length: 30 }, () => livre.chamar('server.time', {})));
    assert.ok(Date.now() - t1 < 300);
    // desistência na espera da ficha
    const lento = cliente(f, { ritmo: 1, rajada: 1 }, marcando);
    await lento.chamar('server.time', {});
    const controle = new AbortController(), motivo = new Erro(499, 'foi embora');
    const p = Bitrix.noPedido(controle.signal, () => lento.chamar('server.time', {}));
    setTimeout(() => controle.abort(motivo), 30);
    const t2 = Date.now();
    await assert.rejects(p, (e) => e === motivo);
    assert.ok(Date.now() - t2 < 300, 'saiu da espera da ficha logo que desistiu');
  });

  test('prazo do pedido: a chamada não espera além dele e a leitura que esgotou o tempo é repetida enquanto há prazo', async () => {
    const f = Falso.criar(), id = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
    // 1) tempoLimite 5 s, prazo do pedido em 300 ms: a chamada pendurada desiste em ~800 ms (o prazo + a folga), não em 5 s
    const pendura = cliente(f, { tempoLimite: 5000, esperas: [] }, (url, o) => pendurada(o));
    const t0 = Date.now();
    await calado(() => Bitrix.noPedido(null, () => pendura.negocio(id), { ate: Date.now() + 300 }).catch(() => null));
    assert.ok(Date.now() - t0 < 2000, `esperou ${Date.now() - t0} ms`);
    // 2) a leitura que esgotou o tempo de 100 ms é repetida (o prazo do pedido ainda tem uns 5 s) e dá certo na segunda
    let n = 0;
    const umaVez = (url, o) => (++n === 1 ? pendurada(o) : f.buscar(url, o));
    const lerDeNovo = cliente(f, { tempoLimite: 100, esperas: [1, 1, 1] }, umaVez);
    const d = await Bitrix.noPedido(null, () => lerDeNovo.negocio(id), { ate: Date.now() + 5000 });
    assert.equal(d.TITLE, 'x');
    assert.equal(n, 2);
    // 3) sem prazo (POST, rotina): tempo esgotado não se repete, como antes
    n = 0;
    await recusa(() => Bitrix.noPedido(null, () => lerDeNovo.negocio(id)), 502, FORA);
    assert.equal(n, 1);
    // 4) gravação nunca se repete por tempo esgotado, mesmo com prazo (o Bitrix24 pode ter gravado)
    n = 0;
    const grava = cliente(f, { tempoLimite: 100, esperas: [1, 1, 1] }, (url, o) => (String(url).endsWith('crm.deal.add') ? (n++, pendurada(o)) : f.buscar(url, o)));
    await recusa(() => Bitrix.noPedido(null, () => grava.criarNegocio('Chamados', 'Aberto', { TITLE: 'y' }), { ate: Date.now() + 5000 }), 502, FORA);
    assert.equal(n, 1);
    // 5) com prazo que já está no fim (menos de 1 s), não repete
    n = 0;
    await recusa(() => Bitrix.noPedido(null, () => lerDeNovo.negocio(id), { ate: Date.now() + 700 }), 502, FORA);
    assert.equal(n, 1);
  });

  test('bx.gravacoes muda a cada gravação (e nas mudanças do Bitrix24 de mentira feitas por fora); leitura não muda', async () => {
    const f = Falso.criar(), bx = f.bx;
    const g0 = bx.gravacoes();
    await bx.negocios('Chamados');
    assert.equal(bx.gravacoes(), g0, 'leitura não conta');
    const id = await bx.criarNegocio('Chamados', 'Aberto', { TITLE: 'x' });
    const g1 = bx.gravacoes();
    assert.ok(g1 > g0);
    f.novo('Chamados', 'Aberto', { TITLE: 'por fora' });
    assert.ok(bx.gravacoes() > g1);
    const g2 = bx.gravacoes();
    await bx.mudarNegocio(id, { TITLE: 'y' });
    assert.ok(bx.gravacoes() > g2);
  });

  test('moverNegocio com o negócio já lido não lê de novo, e a conferência do funil continua valendo', async () => {
    const f = Falso.criar(), bx = cliente(f), id = f.novo('Chamados', 'Aberto', { TITLE: 'x' });
    const d = await bx.negocio(id, 'Chamados');
    await bx.dic();
    f.chamadas.length = 0;
    await bx.moverNegocio(id, 'Chamados', 'Resolvido', { TITLE: 'y' }, { negocio: d });
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.update'], 'só a gravação');
    assert.equal(f.negocios.get(id).TITLE, 'y');
    f.chamadas.length = 0;
    await recusa(() => bx.moverNegocio(id, 'Indicações', 'Rascunho', {}, { negocio: d }), 404, SUMIU);
    assert.equal(f.chamadas.length, 0, 'de outro funil: nada é gravado');
    // o negócio de outro id não vale como "já lido": lê o de verdade
    const outro = f.novo('Chamados', 'Aberto', { TITLE: 'z' });
    f.chamadas.length = 0;
    await bx.moverNegocio(outro, 'Chamados', 'Resolvido', {}, { negocio: d });
    assert.deepEqual(f.chamadas.map((c) => c.metodo), ['crm.deal.get', 'crm.deal.update']);
  });
});
