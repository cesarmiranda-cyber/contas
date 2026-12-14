'use strict';
// Ajudantes puros do domínio (crm/dominio/base.js): formatos do Bitrix24, números de caso, validação de arquivo e CNJ.
// No fim, as partes puras da base do navegador (crm/public/base.js, carregada num contexto sem navegador: DX.juntarTexto,
// DX.ui.colunas, DX.ui.conversa…) e as opções da linha de comando de crm/testes/navegador.js. O resto da base do navegador
// (casca, menu, modais, cliques) é conferido no navegador de verdade, por crm/testes/base.navegador.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const B = require('../dominio/base');
const Portal = require('../../portal/bitrix');
const IDS = require('../../bitrix/ids.json');

const b64 = (texto) => Buffer.from(texto, 'latin1').toString('base64');
const PDF = b64('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('conteúdo do documento')]).toString('base64');
const erro = (status, mensagem) => (e) => e instanceof B.Erro && e.status === status && (mensagem === undefined || e.message === mensagem);

test('Erro carrega o status e é um Error', () => {
  const e = new B.Erro(404, 'Registro não encontrado.');
  assert.ok(e instanceof Error);
  assert.equal(e.status, 404);
  assert.equal(e.message, 'Registro não encontrado.');
});

test('dx monta o nome do campo', () => {
  assert.equal(B.dx('NUMERO'), 'UF_CRM_DX_NUMERO');
});

test('sim: só o que o Bitrix24 usa como verdadeiro', () => {
  for (const v of ['1', 1, true, 'Y']) assert.equal(B.sim(v), true, String(v));
  for (const v of ['0', 0, false, 'N', '', null, undefined, '2', 'sim', [], {}]) assert.equal(B.sim(v), false, JSON.stringify(v));
});

test('dinheiro: "N|BRL" vira número; vazio ou ilegível vale 0', () => {
  assert.equal(B.dinheiro('2500|BRL'), 2500);
  assert.equal(B.dinheiro('1234.56|BRL'), 1234.56);
  assert.equal(B.dinheiro('0.1|BRL'), 0.1);
  assert.equal(B.dinheiro('-30|BRL'), -30);
  assert.equal(B.dinheiro('1500'), 1500);
  assert.equal(B.dinheiro(10.5), 10.5);
  for (const v of ['', null, undefined, false, 'abc', '|BRL', NaN, Infinity, {}, []]) assert.equal(B.dinheiro(v), 0, JSON.stringify(v));
});

test('moeda: número vira "N|BRL" com duas casas no máximo', () => {
  assert.equal(B.moeda(2500), '2500|BRL');
  assert.equal(B.moeda(1234.56), '1234.56|BRL');
  assert.equal(B.moeda(1234.567), '1234.57|BRL');
  assert.equal(B.moeda(10.5), '10.5|BRL');
  assert.equal(B.moeda(0.1 + 0.2), '0.3|BRL');
  assert.equal(B.moeda(1.005), '1.01|BRL');
  assert.equal(B.moeda(0), '0|BRL');
  assert.equal(B.moeda(-0), '0|BRL');
  assert.equal(B.moeda(-5.5), '-5.5|BRL');
  assert.equal(B.moeda('12.30'), '12.3|BRL');
  assert.equal(B.moeda(' 7 '), '7|BRL');
});

test('moeda: vazio limpa o campo; o que não é número é erro de quem chamou', () => {
  for (const v of ['', null, undefined]) assert.equal(B.moeda(v), '');
  for (const v of ['abc', '1,5', '2500|BRL', NaN, Infinity, -Infinity, 1e14, {}, [], true]) assert.throws(() => B.moeda(v), /moeda: valor inválido/, JSON.stringify(v));
});

test('moeda e dinheiro são inversos', () => {
  for (const n of [0, 1, 0.01, 99.99, 2500, 1234.56, 100000, 1e9]) assert.equal(B.dinheiro(B.moeda(n)), n);
});

test('dia: os dez primeiros caracteres de uma data de verdade', () => {
  assert.equal(B.dia('2026-12-20T03:00:00+03:00'), '2026-12-20');
  assert.equal(B.dia('2026-12-20'), '2026-12-20');
  assert.equal(B.dia('2026-12-20 10:00:00'), '2026-12-20');
  assert.equal(B.dia('2024-02-29'), '2024-02-29');
  for (const v of ['', null, undefined, 20261220, '2026-02-30', '2026-13-01', '2025-02-29', '20/12/2026', '2026-12-20x', '2026-12-2', 'amanhã', {}, []]) assert.equal(B.dia(v), '', JSON.stringify(v));
});

test('dia de um Date é o dia em Brasília', () => {
  assert.equal(B.dia(new Date('2026-12-20T02:30:00Z')), '2026-12-19');
  assert.equal(B.dia(new Date('2026-12-20T03:00:00Z')), '2026-12-20');
  assert.equal(B.dia(new Date('não é data')), '');
});

test('ler: JSON ou o padrão', () => {
  assert.deepEqual(B.ler('{"a":1}', {}), { a: 1 });
  assert.deepEqual(B.ler('[1,2]', []), [1, 2]);
  assert.equal(B.ler('0', 9), 0);
  assert.equal(B.ler('false', true), false);
  for (const v of ['', 'x', '{', 'null', undefined, null]) assert.deepEqual(B.ler(v, { padrao: true }), { padrao: true }, JSON.stringify(v));
});

test('marcas das mensagens são as do Portal do Parceiro', () => {
  assert.equal(B.MARCA_DEXSATA, '[Para a parceira]');
  assert.equal(B.MARCA_PARCEIRA, '[Portal do Parceiro]');
  assert.equal(B.MARCA_DEXSATA, Portal.MARCA_DEXSATA);
  assert.equal(B.MARCA_PARCEIRA, Portal.MARCA_PARCEIRA);
});

test('FUNIS e CATEGORIAS_DRIVE', () => {
  assert.deepEqual([...B.FUNIS], ['Indicações', 'Trabalhista', 'Diligências da parceira', 'Publicações', 'Chamados', 'Faturas', 'Despesas']);
  assert.deepEqual([...B.FUNIS], Object.keys(IDS.funis));
  assert.deepEqual([...B.CATEGORIAS_DRIVE], ['Pedido da parceira', 'Retornos da parceira', 'Juízo e decisões', 'Protocolos', 'Peças do escritório', 'Indicação e termos aceitos', 'Documentos do cliente']);
  assert.ok(Object.isFrozen(B.FUNIS) && Object.isFrozen(B.CATEGORIAS_DRIVE));
  assert.throws(() => { B.FUNIS.push('Outro'); }, TypeError);
});

test('numeroCaso: SOL e TRB com ano, CH sem ano, quatro dígitos', () => {
  assert.equal(B.numeroCaso('Indicações', 7, 2026), 'SOL-2026-0007');
  assert.equal(B.numeroCaso('Indicações', '1234', 2027), 'SOL-2027-1234');
  assert.equal(B.numeroCaso('Indicações', 12345, 2026), 'SOL-2026-12345');
  assert.equal(B.numeroCaso('Trabalhista', 123, 2026), 'TRB-2026-0123');
  assert.equal(B.numeroCaso('Trabalhista', 1, '2026'), 'TRB-2026-0001');
  assert.equal(B.numeroCaso('Chamados', '12'), 'CH-0012');
  assert.equal(B.numeroCaso('Chamados', 12, 2026), 'CH-0012');
});

test('numeroCaso: sem ano, vale o ano corrente em Brasília', () => {
  const ano = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date());
  assert.equal(B.numeroCaso('Indicações', 5), `SOL-${ano}-0005`);
});

test('numeroCaso: funil sem número próprio devolve vazio; entrada errada é erro', () => {
  for (const funil of ['Diligências da parceira', 'Publicações', 'Faturas', 'Despesas']) assert.equal(B.numeroCaso(funil, 3, 2026), '');
  assert.throws(() => B.numeroCaso('Outro funil', 1, 2026), /funil desconhecido/);
  assert.throws(() => B.numeroCaso(undefined, 1, 2026), /funil desconhecido/);
  for (const id of [0, -1, 1.5, NaN, '', 'abc', null, undefined, '1e3', {}]) assert.throws(() => B.numeroCaso('Indicações', id, 2026), /id inválido/, JSON.stringify(id));
  for (const ano of [0, 99, 1999, 3000, 2026.5, 'abc', null]) assert.throws(() => B.numeroCaso('Indicações', 1, ano), /ano inválido/, JSON.stringify(ano));
});

test('nomeArquivo tira o que o Drive não aceita', () => {
  assert.equal(B.nomeArquivo('  contrato  social.pdf '), 'contrato social.pdf');
  assert.equal(B.nomeArquivo('a/b\\c:d*e?f"g<h>i|j'), 'a b c d e f g h i j');
  assert.equal(B.nomeArquivo('linha1\nlinha2\ttab\u0000fim'), 'linha1 linha2 tab fim');
  assert.equal(B.nomeArquivo('123.456.789-09 - João da Silva'), '123.456.789-09 - João da Silva');
  assert.equal(B.nomeArquivo('x'.repeat(200)).length, 120);
  for (const v of ['', null, undefined, 0, false, '///', '   ']) assert.equal(B.nomeArquivo(v), '', JSON.stringify(v));
  assert.equal(B.nomeArquivo(12345), '12345');
});

test('nomeArquivo é a mesma limpeza do Portal (a pasta do cliente tem de sair igual nos dois apps)', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '../../portal/bitrix.js'), 'utf8');
  const linha = /^const limpo = (.+);$/m.exec(fonte);
  assert.ok(linha, 'portal/bitrix.js não tem mais a função limpo: confira se a limpeza continua igual');
  const limpoDoPortal = new Function(`return ${linha[1]}`)();
  for (const v of ['12345678909 - Maria Aparecida', ' a  b ', 'a/b\\c:d*e?f"g<h>i|j', 'com\nquebra', 'y'.repeat(300), '', null, undefined, 'Ação & Reação (2ª via).pdf', 'SOL-2026-0007']) {
    assert.equal(B.nomeArquivo(v), limpoDoPortal(v), JSON.stringify(v));
  }
});

test('pdf: aceita o arquivo certo e devolve nome limpo e base64', () => {
  assert.deepEqual(B.pdf('contrato.pdf', PDF), { nome: 'contrato.pdf', base64: PDF });
  assert.deepEqual(B.pdf('  Procuração: João/Maria.PDF ', ` ${PDF}\n`), { nome: 'Procuração João Maria.PDF', base64: PDF });
  assert.equal(B.pdf('.pdf', PDF).nome, 'documento.pdf');
});

test('pdf: nome longo é cortado sem perder a extensão', () => {
  const r = B.pdf(`${'relatório '.repeat(40)}final.pdf`, PDF);
  assert.ok(r.nome.endsWith('.pdf'));
  assert.ok(r.nome.length <= 100, String(r.nome.length));
  assert.ok(r.nome.startsWith('relatório relatório'));
});

test('pdf: recusa o que não é PDF', () => {
  for (const nome of ['contrato.docx', 'contrato', 'contrato.pdf.exe', '', 'pdf']) assert.throws(() => B.pdf(nome, PDF), erro(400, 'Envie o documento em PDF.'), nome);
  for (const [nome, conteudo] of [[null, PDF], [undefined, PDF], [12, PDF], ['a.pdf', null], ['a.pdf', undefined], ['a.pdf', Buffer.from('%PDF-')], ['a.pdf', {}]]) {
    assert.throws(() => B.pdf(nome, conteudo), erro(400, 'Envie o documento em PDF.'));
  }
  const invalidos = ['', '   ', 'não é base64!', b64('GIF89a imagem'), b64('PK\u0003\u0004 docx'), `${PDF}*`, `${PDF.replace(/=+$/, '')}A====`, 'JVBERi0x=A', b64('%PDF').slice(0, 5)];
  for (const conteudo of invalidos) assert.throws(() => B.pdf('a.pdf', conteudo), erro(400, 'O arquivo não é um PDF válido.'), conteudo);
});

test('pdf: limite de tamanho', () => {
  const grande = b64('%PDF-1.4 ') + 'A'.repeat(14 * 1024 * 1024);
  assert.throws(() => B.pdf('a.pdf', grande), erro(413, 'O PDF passa de 10 MB.'));
  const bytes = Buffer.from(PDF, 'base64').length;
  assert.equal(B.pdf('a.pdf', PDF, bytes).nome, 'a.pdf');
  assert.throws(() => B.pdf('a.pdf', PDF, bytes - 1), erro(413));
  assert.throws(() => B.pdf('a.pdf', b64('%PDF-1.4 ') + 'A'.repeat(3 * 1024 * 1024), 2 * 1024 * 1024), erro(413, 'O PDF passa de 2 MB.'));
});

test('word: só .docx com a assinatura certa', () => {
  assert.deepEqual(B.word('Modelo de petição.docx', DOCX), { nome: 'Modelo de petição.docx', base64: DOCX });
  assert.throws(() => B.word('modelo.doc', DOCX), erro(400, 'Envie o documento em Word (.docx).'));
  assert.throws(() => B.word('modelo.pdf', DOCX), erro(400, 'Envie o documento em Word (.docx).'));
  assert.throws(() => B.word('modelo.docx', PDF), erro(400, 'O arquivo não é um documento Word (.docx) válido.'));
  assert.throws(() => B.word('modelo.docx', 'UEsDBA' + 'A'.repeat(14 * 1024 * 1024)), erro(413, 'O documento passa de 10 MB.'));
});

test('cnjValido: 20 dígitos e dígito verificador pelo módulo 97', () => {
  for (const n of ['0001234-47.2026.8.21.0001', '5000123-61.2024.4.04.7100', '0000001-20.2011.5.02.0001', '9999999-35.2099.9.99.9999', '00012344720268210001', ' 0001234-47.2026.8.21.0001 ']) {
    assert.equal(B.cnjValido(n), true, n);
  }
  // os vetores acima batem com a conta feita por outro caminho: DD = 98 − ((NNNNNNN·10^13 + AAAAJTROOOO·100) mod 97)
  const dd = (n, resto) => String(98n - ((BigInt(n) * 10n ** 13n + BigInt(resto) * 100n) % 97n)).padStart(2, '0');
  assert.equal(dd('0001234', '20268210001'), '47');
  assert.equal(dd('5000123', '20244047100'), '61');
});

test('cnjValido: recusa dígito errado, tamanho errado e o que não é número', () => {
  for (const n of ['0001234-48.2026.8.21.0001', '0001235-47.2026.8.21.0001', '0001234-47.2025.8.21.0001', '0001234-47.2026.8.21.000', '0001234-47.2026.8.21.00011', '', null, undefined, 'abc', '0001234/47.2026.8.21.0001', 12344720268210001, {}]) {
    assert.equal(B.cnjValido(n), false, JSON.stringify(n));
  }
});

/* ───────────── Base do navegador (crm/public/base.js), sem navegador ───────────── */

// Carrega a base num contexto com window e document de mentira. A casca só parte no DOMContentLoaded, que aqui não vem: sobra a
// biblioteca DX, que monta o HTML como texto e não precisa de página.
function baseDoNavegador() {
  const nada = () => {};
  const janela = { addEventListener: nada, matchMedia: () => ({ matches: false, addEventListener: nada }) };
  const contexto = vm.createContext({ window: janela, document: { readyState: 'loading', addEventListener: nada }, setInterval: nada, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/base.js'), 'utf8'), contexto, { filename: 'crm/public/base.js' });
  return janela.DX;
}
const DX = baseDoNavegador();
const html = (h) => String(h);
// as notas sob os rótulos do gráfico de colunas: [classe, texto]
const notasDe = (h) => [...html(h).matchAll(/<text class="(dx-g-rn[^"]*)"[^>]*>([^<]*)<\/text>/g)].map((m) => [m[1], m[2]]);

test('DX.juntar devolve DX.H: sempre "verdadeiro", então "|| alternativa" nunca vale', () => {
  const vazio = DX.juntar([null, undefined, false, '']);
  assert.equal(html(vazio), '');
  assert.ok(vazio, 'DX.H vazio continua sendo objeto');
  assert.equal(vazio || 'alternativa', vazio);
  assert.equal(html(DX.juntar(['Réplica', null, 'Ana <C.> Prado', '', false], ' · ')), 'Réplica · Ana &lt;C.&gt; Prado');
});

test('DX.juntarTexto: texto puro, pulando null, undefined, false e "" — e "" quando nada sobra', () => {
  assert.equal(DX.juntarTexto(['Réplica', null, 'Ana C. Prado', undefined, '', false], ' · '), 'Réplica · Ana C. Prado');
  for (const nada of [[], null, undefined, [null, undefined, false, '']]) {
    assert.equal(DX.juntarTexto(nada, ' · '), '', JSON.stringify(nada));
    assert.equal(DX.juntarTexto(nada, ' · ') || 'Sem título', 'Sem título', 'a alternativa vale quando nada sobra');
  }
  assert.equal(typeof DX.juntarTexto(['a']), 'string');
  assert.equal(DX.juntarTexto(['a', 'b']), 'ab', 'sem separador, como em DX.juntar');
  assert.equal(DX.juntarTexto([0, 'prazos'], ' '), '0 prazos', 'zero é valor: não some');
  assert.equal(DX.juntarTexto(['<b>Ana</b>', '"x" & \'y\''], ' · '), '<b>Ana</b> · "x" & \'y\'', 'é texto: nada é escapado');
});

test('DX.juntarTexto: DX.H na lista (ou no separador) entra como o texto dele; DX.H vazio some', () => {
  assert.equal(DX.juntarTexto([DX.H`<b>${'Ana & Cia'}</b>`, DX.H``, 'fatal 10/12'], DX.H` · `), 'Ana & Cia · fatal 10/12');
  assert.equal(DX.juntarTexto([DX.juntar(['Réplica', 'Ana'], ' · '), 'hoje'], ' — '), 'Réplica · Ana — hoje');
  // com texto simples, é o que DX.juntar mostraria
  const lista = ['Emenda à inicial', null, 'Maria A. Souza', '', 'fatal 10/12'];
  assert.equal(DX.juntarTexto(lista, ' · '), html(DX.juntar(lista, ' · ')));
});

test('DX.ui.colunas: cada nota é texto ou { texto, tom }; com tom a nota sai pintada (lucro e prejuízo no mesmo gráfico)', () => {
  const g = DX.ui.colunas({ rotulos: ['Set', 'Out', 'Nov', 'Dez'], formato: 'dinheiro', series: [{ nome: 'Resultado', valores: [41900, -6400, 0, 100] }],
    notas: [{ texto: '+ R$ 41.900', tom: 'verde' }, { texto: '− R$ 6.400', tom: 'vermelho' }, { texto: '', tom: 'verde' }, '+ R$ 100'] });
  assert.deepEqual(notasDe(g), [['dx-g-rn tom t-verde', '+ R$ 41.900'], ['dx-g-rn tom t-vermelho', '− R$ 6.400'], ['dx-g-rn', '+ R$ 100']]);
  // as notas em texto continuam como eram
  assert.deepEqual(notasDe(DX.ui.colunas({ rotulos: ['Jun', 'Jul'], series: [{ valores: [1, 2] }], notas: ['+22 mil', '+24 mil'] })), [['dx-g-rn', '+22 mil'], ['dx-g-rn', '+24 mil']]);
});

test('DX.ui.colunas: nota de tom fora da base sai sem cor; o texto é escapado; zero aparece; vazio some', () => {
  const g = DX.ui.colunas({ rotulos: ['A', 'B', 'C', 'D'], series: [{ nome: 'x', valores: [1, 2, 3, 4] }],
    notas: [{ texto: '<img src=x>', tom: 'marinho' }, { texto: 'a', tom: '" onload="x' }, { texto: 0, tom: 'laranja' }, null] });
  assert.deepEqual(notasDe(g), [['dx-g-rn', '&lt;img src=x&gt;'], ['dx-g-rn', 'a'], ['dx-g-rn tom t-laranja', '0']]);
  assert.doesNotMatch(html(g), /onload|<img/);
});

test('DX.ui.colunas: nota com forma curta (data-curto, só quando é outra) e com o valor cheio numa linha a mais da dica da coluna', () => {
  const g = html(DX.ui.colunas({ rotulos: ['Mai', 'Jun', 'Jul'], formato: 'dinheiro', series: [{ nome: 'Entradas', valores: [10, 20, 30] }],
    notas: [{ texto: '+2,8 mil', curto: '+3 mil', tom: 'verde', dica: 'Resultado: R$ 2.812,00' }, { texto: '+20 mil', curto: '+20 mil', tom: 'verde' }, { texto: '+1 mil', curto: '<b>', dica: '' }] }));
  // no HTML a nota sai sempre cheia: a curta só entra no navegador, enquanto a nota encostaria na vizinha (base.navegador.js e dre.navegador.js)
  assert.deepEqual(notasDe(g), [['dx-g-rn tom t-verde', '+2,8 mil'], ['dx-g-rn tom t-verde', '+20 mil'], ['dx-g-rn', '+1 mil']]);
  assert.deepEqual([...g.matchAll(/data-curto="([^"]*)"/g)].map((m) => m[1]), ['+3 mil', '&lt;b&gt;'], 'data-curto só onde a forma curta é outra, escapado');
  assert.deepEqual([...g.matchAll(/class="dx-g-grupo" data-dica="([^"]*)"/g)].map((m) => m[1]),
    ['Mai\nEntradas: R$ 10,00\nResultado: R$ 2.812,00', 'Jun\nEntradas: R$ 20,00', 'Jul\nEntradas: R$ 30,00'], 'a dica da coluna ganha a linha do valor cheio; sem dica, fica como era');
});

test('DX.ui.conversa abre no fim; com { comeco: true }, no começo (a classe troca o column-reverse)', () => {
  const msgs = [{ de: 'cliente', texto: 'Oi' }, { de: 'ia', texto: 'Olá!' }];
  assert.match(html(DX.ui.conversa(msgs)), /^<div class="dx-conversa" role="log"/);
  assert.match(html(DX.ui.conversa(msgs, { comeco: false })), /^<div class="dx-conversa" role="log"/);
  assert.match(html(DX.ui.conversa(msgs, { comeco: true, altura: 340 })), /^<div class="dx-conversa comeco" role="log" aria-label="Conversa" style="max-height:340px">/);
  const css = fs.readFileSync(path.join(__dirname, '../public/base.css'), 'utf8');
  assert.match(css, /\.dx-conversa\.comeco \{ flex-direction: column; \}/);
});

test('DX.fecharModais está no objeto DX, ao lado de DX.fecharModal (o funcionamento é conferido em base.navegador.js)', () => {
  assert.equal(typeof DX.fecharModais, 'function');
  assert.equal(typeof DX.fecharModal, 'function');
});

/* ───────────── Linha de comando da imagem avulsa (crm/testes/navegador.js) ───────────── */

const { lerOpcoes } = require('./navegador');

test('navegador.js: --tolerar (pode repetir) vira expressão regular; --real e --janela não levam valor', () => {
  const o = lerOpcoes(['--real', '--usuario', '905', '--rota', '#pasta/1001', '--saida', '/tmp/x.png', '--tolerar', 'status of 404', '--tolerar', '^console: .*favicon', '--janela', '--clicar', '[data-a="x"]', '--clicar', '#y']);
  assert.deepEqual(o, { real: true, usuario: '905', rota: '#pasta/1001', saida: '/tmp/x.png', tolerar: [/status of 404/, /^console: .*favicon/], janela: true, clicar: ['[data-a="x"]', '#y'] });
  assert.ok(o.tolerar[0].test('console: Failed to load resource: the server responded with a status of 404 (Not Found)'));
  assert.deepEqual(lerOpcoes(['--saida', '/x.png']), { clicar: [], tolerar: [], saida: '/x.png' });
});

test('navegador.js: --tolerar sem expressão (toleraria tudo) ou com expressão inválida é erro', () => {
  assert.throws(() => lerOpcoes(['--saida', '/x.png', '--tolerar']), /--tolerar precisa de uma expressão regular/);
  assert.throws(() => lerOpcoes(['--tolerar', '', '--saida', '/x.png']), /--tolerar precisa de uma expressão regular/);
  assert.throws(() => lerOpcoes(['--tolerar', 'status of (404']), /--tolerar: "status of \(404" não é uma expressão regular válida/);
});

test('navegador.js carrega sem subir o servidor do CRM (base.navegador.js só usa a imagem)', () => {
  assert.ok(!Object.keys(require.cache).some((k) => k.endsWith(path.join('crm', 'server.js'))), 'crm/server.js não foi carregado');
});

/* ───────────── Relógio falso dos roteiros (crm/testes/relogio.js, DX_RELOGIO) ───────────── */

const { spawnSync } = require('node:child_process');
const RELOGIO = JSON.stringify(path.join(__dirname, 'relogio.js'));
const semRelogio = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'DX_RELOGIO'));
const rodarComRelogio = (valor, codigo) => spawnSync(process.execPath, ['-e', codigo], { env: valor === undefined ? semRelogio : { ...semRelogio, DX_RELOGIO: valor }, encoding: 'utf8' });

test('relogio.js: sem DX_RELOGIO não mexe em nada', () => {
  const r = rodarComRelogio(undefined, `const D = Date, P = Intl.DateTimeFormat.prototype.formatToParts; const R = require(${RELOGIO});
    console.log(JSON.stringify([R.deslocamento, Date === D, Intl.DateTimeFormat.prototype.formatToParts === P]));`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [0, true, true]);
  assert.equal(r.stderr, '', 'nem o aviso do relógio falso');
});

test('relogio.js: com DX_RELOGIO, o "agora" do processo começa no instante pedido e anda dali; data com argumento não muda', () => {
  const r = rodarComRelogio('2027-01-04T13:00:00Z', `require(${RELOGIO}); const a = Date.now(), d = new Date(), f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
    console.log(JSON.stringify([d.toISOString().slice(0, 16), d instanceof Date, Date.name, Date.length, typeof Date(), String(Date()).includes('2027'), new Date(2020, 0, 1).getFullYear(),
      new Date('2026-12-14T15:00:00Z').toISOString(), f.format(), f.formatToParts().find((p) => p.type === 'day').value, f.format(new Date('2026-12-14T15:00:00Z')), Date.now() >= a && Date.now() - a < 5000]));`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['2027-01-04T13:00', true, 'Date', 7, 'string', true, 2020, '2026-12-14T15:00:00.000Z', '2027-01-04', '04', '2026-12-14', true]);
  assert.match(r.stderr, /\(relógio falso, DX_RELOGIO\) agora = 2027-01-04T13:00:00\.\d{3}Z · Brasília segunda-feira, 4 de janeiro de 2027 às 10:00/);
});

test('relogio.js: DX_RELOGIO que não é instante para o roteiro antes de começar (código 2)', () => {
  const r = rodarComRelogio('amanhã', `require(${RELOGIO}); console.log('não devia chegar aqui');`);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /DX_RELOGIO: "amanhã" não é um instante \(ex\.: 2027-01-04T13:00:00Z\)\./);
});

test('relogio.js: deslocamentoDe — sem valor é 0; com valor, o instante menos o agora', () => {
  const { deslocamentoDe } = require('./relogio');
  assert.equal(deslocamentoDe(undefined), 0);
  assert.equal(deslocamentoDe(''), 0);
  assert.equal(deslocamentoDe('2027-01-04T13:00:00Z', Date.parse('2027-01-04T12:00:00Z')), 3600000);
  assert.equal(deslocamentoDe('2027-01-01T02:50:00Z', Date.parse('2027-01-01T02:50:00Z')), 0);
  assert.throws(() => deslocamentoDe('ontem'), /DX_RELOGIO: "ontem" não é um instante/);
});
