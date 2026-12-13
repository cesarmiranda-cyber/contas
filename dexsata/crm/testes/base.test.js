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
