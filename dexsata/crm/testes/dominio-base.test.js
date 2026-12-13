'use strict';
// Leitores do domínio (crm/dominio/base.js) que os módulos passam a usar em vez das cópias locais: texto digitado (D.texto e
// D.oQueSeLe), dinheiro digitado (D.reais), número CNJ (D.cnj) e o pacote ZIP (D.zip). O ZIP é lido de volta aqui, byte a
// byte: assinaturas, CRC, diretório central, nomes em UTF-8 e o relógio de Brasília em cada arquivo.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const B = require('../dominio/base');
const D = require('../dominio');

const erro = (status, mensagem) => (e) => e instanceof B.Erro && e.status === status && (mensagem === undefined || e.message === mensagem);
const engano = (trecho) => (e) => e instanceof Error && e.status === undefined && e.message.includes(trecho);

test('o domínio exporta os leitores novos (D.texto, D.oQueSeLe, D.reais, D.cnj, D.zip)', () => {
  for (const nome of ['texto', 'oQueSeLe', 'reais', 'cnj', 'zip']) {
    assert.equal(typeof B[nome], 'function', `base.js: falta ${nome}`);
    assert.equal(D[nome], B[nome], `D.${nome} é o de base.js`);
  }
});

// ================= dinheiro =================
test('reais: número, "1234.56" ou como se digita em reais — sai em reais com centavos', () => {
  for (const [v, esperado] of [[10, 10], [0.01, 0.01], [1234.567, 1234.57], [1e9, 1e9], ['1234.56', 1234.56], ['1234.5', 1234.5], ['3.000,00', 3000], ['3000,5', 3000.5],
    ['3000,05', 3000.05], ['R$ 3.000', 3000], ['r$3.000,99', 3000.99], ['R$\u00a03.000,00', 3000], ['1.234', 1234], ['12.345.678,9', 12345678.9], ['1.23', 1.23], ['0,5', 0.5],
    [' 7 ', 7], ['0,01', 0.01], ['1.000.000.000', 1e9], ['007', 7]]) {
    assert.equal(B.reais(v, 'Valor'), esperado, JSON.stringify(v));
  }
});

test('reais: zero, negativo, acima do teto ou formato estranho é 400 "<nome>: valor inválido."; vazio é "informe" ou null quando opcional', () => {
  for (const v of ['1,234.56', '12,345', '1.2345', '1.234,567', '12.34.5', '1.2,50', '-5', '-5,00', 'R$ -5', '0', '0,00', '0.00', 0, -1, 0.004, 1e9 + 0.01, 1e10, Infinity, NaN,
    'abc', '5.', ',5', '.5', '5,', '1e3', '0x10', '1 000', '1_000', '3.000,00 reais', 'R$', '$ 10', '10 R$', true, false, [1], { valor: 1 }, '9'.repeat(41)]) {
    assert.throws(() => B.reais(v, 'Valor'), erro(400, 'Valor: valor inválido.'), JSON.stringify(v));
  }
  for (const v of [undefined, null, '', '   ']) {
    assert.throws(() => B.reais(v, 'Valor do orçamento'), erro(400, 'Valor do orçamento: informe o valor.'), JSON.stringify(v));
    assert.equal(B.reais(v, 'Valor', true), null, `opcional: ${JSON.stringify(v)}`);
  }
  assert.throws(() => B.reais('abc', 'Valor pago', true), erro(400, 'Valor pago: valor inválido.'), 'opcional preenchido errado continua errado');
});

// ================= texto =================
test('texto: sem caracteres de controle e sem marcas de direção; o mínimo conta o que se lê; só invisível é texto vazio', () => {
  assert.equal(B.texto('  Petição inicial  ', 'Título'), 'Petição inicial');
  assert.equal(B.texto('linha um\r\nlinha dois\rtrês', 'Texto'), 'linha um\nlinha dois\ntrês');
  assert.equal(B.texto('com\ttab e\u0000 nulo\u0007 e \u001b escape\u007f', 'Texto'), 'com\ttab e nulo e  escape');
  assert.equal(B.texto('contrato\u202Efdp.exe', 'Nome'), 'contratofdp.exe', 'a marca que inverte a direção sai');
  assert.equal(B.texto('\u202Aa\u202Bb\u202Cc\u202Dd\u202Ee\u2066f\u2067g\u2068h\u2069', 'Texto'), 'abcdefgh', 'U+202A a U+202E e U+2066 a U+2069');
  assert.equal(B.texto('  várias   linhas\n\n e\tespaços  ', 'Assunto', { linha: true }), 'várias linhas e espaços');
  // só invisível: opcional vale como "não escreveu"; obrigatório é "preencha"
  const SO_INVISIVEIS = '\u200B\u200C\u200D\u2060\uFEFF\u00AD\u202E\u2066\u2069\u3164\u115F\u1160\uFFA0\u2800\uFFFC\u0301', INVISIVEIS = `${SO_INVISIVEIS} \n\t`;
  assert.equal(B.texto(INVISIVEIS, 'Detalhe'), '');
  assert.equal(B.texto(undefined, 'Detalhe'), '');
  assert.equal(B.texto(null, 'Detalhe', { max: 10 }), '');
  assert.throws(() => B.texto(INVISIVEIS, 'Motivo', { min: 1 }), erro(400, 'Motivo: preencha.'));
  assert.throws(() => B.texto('', 'Motivo', { min: 10 }), erro(400, 'Motivo: preencha.'));
  assert.throws(() => B.texto(`ab${SO_INVISIVEIS}cd`.repeat(2), 'Motivo', { min: 10 }), erro(400, 'Motivo: escreva pelo menos 10 caracteres.'), 'o mínimo conta só o que se lê');
  assert.equal(B.texto(`ab${SO_INVISIVEIS}cd`.repeat(3), 'Motivo', { min: 10 }), `ab${SO_INVISIVEIS.replace(/[\u202E\u2066\u2069]/g, '')}cd`.repeat(3), 'passou do mínimo: o texto fica como veio, só sem as marcas de direção');
  assert.equal(B.texto('abcdefghij', 'Motivo', { min: 10 }), 'abcdefghij');
  // o máximo é sobre o texto que fica (recusa, não corte calado)
  assert.equal(B.texto('x'.repeat(500), 'Aviso', { max: 500 }), 'x'.repeat(500));
  assert.throws(() => B.texto('x'.repeat(501), 'Aviso', { max: 500 }), erro(400, 'Aviso: no máximo 500 caracteres.'));
  assert.equal(B.texto(`${'x'.repeat(500)}\u202E\u202C`, 'Aviso', { max: 500 }), 'x'.repeat(500), 'a marca removida não conta');
  assert.equal(B.texto('x'.repeat(2000), 'Texto'), 'x'.repeat(2000), 'máximo padrão: 2000');
  assert.throws(() => B.texto('x'.repeat(2001), 'Texto'), erro(400, 'Texto: no máximo 2000 caracteres.'));
  for (const v of [7, true, ['a'], { a: 1 }]) assert.throws(() => B.texto(v, 'Título'), erro(400, 'Título: texto inválido.'), JSON.stringify(v));
});

test('oQueSeLe: só letras, números, pontuação e símbolos, com os espaços entre eles', () => {
  assert.equal(B.oQueSeLe('  Olá,\u200B mundo!\u202E  '), 'Olá, mundo!');
  assert.equal(B.oQueSeLe('\u3164\u2800\u115F\u00AD\u200D'), '');
  assert.equal(B.oQueSeLe('R$ 1.000 → 50%'), 'R$ 1.000 → 50%');
  assert.equal(B.oQueSeLe('e\u0301'), 'é', 'acento combinado vira a letra acentuada (NFC)');
  for (const v of [undefined, null, '']) assert.equal(B.oQueSeLe(v), '');
  assert.equal(B.oQueSeLe(123), '123');
});

// ================= CNJ =================
test('cnj: devolve o número na máscara do CNJ, com ou sem pontuação na entrada; dígito verificador errado é 400', () => {
  const CNJ = '0001234-47.2026.8.21.0001';
  for (const v of ['00012344720268210001', CNJ, ' 0001234-47.2026.8.21.0001 ', '0001234 47 2026 8 21 0001', '0001234.47.2026.8.21.0001']) assert.equal(B.cnj(v), CNJ, v);
  assert.equal(D.cnj(CNJ, 'Processo'), CNJ);
  for (const v of ['0001234-48.2026.8.21.0001', '00012344720268210002', '0001234-47.2026.8.21.000', '0001234-47.2026.8.21.00011', 'abc', '0001234/47.2026.8.21.0001']) {
    assert.throws(() => B.cnj(v), erro(400, 'Número do processo: confira o número CNJ (20 dígitos, com os dígitos verificadores).'), v);
  }
  for (const v of [undefined, null, '', '  ', ' - . ', 12344720268210001, ['00012344720268210001']]) {
    assert.throws(() => B.cnj(v, 'Processo'), erro(400, 'Processo: informe o número CNJ (20 dígitos).'), JSON.stringify(v));
  }
  assert.ok(B.cnjValido(B.cnj('00012344720268210001')));
});

// ================= ZIP =================
// Lê o pacote como um descompactador leria: fim do diretório central, cada entrada do diretório e o cabeçalho local dela.
function lerZip(buf) {
  const fim = buf.length - 22;
  assert.equal(buf.readUInt32LE(fim), 0x06054b50, 'assinatura do fim do diretório central');
  assert.equal(buf.readUInt16LE(fim + 20), 0, 'sem comentário');
  const total = buf.readUInt16LE(fim + 10), tamanho = buf.readUInt32LE(fim + 12), inicio = buf.readUInt32LE(fim + 16);
  assert.equal(buf.readUInt16LE(fim + 8), total, 'entradas neste disco = entradas no total');
  assert.equal(inicio + tamanho, fim, 'o diretório central termina onde começa o fim');
  const entradas = [];
  let p = inicio;
  for (let i = 0; i < total; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, `assinatura da entrada ${i} do diretório central`);
    const e = {
      feitoPor: buf.readUInt16LE(p + 4), precisa: buf.readUInt16LE(p + 6), flags: buf.readUInt16LE(p + 8), metodo: buf.readUInt16LE(p + 10), hora: buf.readUInt16LE(p + 12), data: buf.readUInt16LE(p + 14),
      crc: buf.readUInt32LE(p + 16), comprimido: buf.readUInt32LE(p + 20), tamanho: buf.readUInt32LE(p + 24), extras: buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32), local: buf.readUInt32LE(p + 42),
    };
    const n = buf.readUInt16LE(p + 28);
    e.nomeBytes = buf.subarray(p + 46, p + 46 + n);
    e.nome = e.nomeBytes.toString('utf8');
    p += 46 + n + e.extras;
    const l = e.local;
    assert.equal(buf.readUInt32LE(l), 0x04034b50, `assinatura do cabeçalho local de ${e.nome}`);
    assert.deepEqual([buf.readUInt16LE(l + 4), buf.readUInt16LE(l + 6), buf.readUInt16LE(l + 8), buf.readUInt16LE(l + 10), buf.readUInt16LE(l + 12), buf.readUInt32LE(l + 14), buf.readUInt32LE(l + 18), buf.readUInt32LE(l + 22)],
      [e.precisa, e.flags, e.metodo, e.hora, e.data, e.crc, e.comprimido, e.tamanho], `cabeçalho local e diretório central dizem o mesmo de ${e.nome}`);
    const nl = buf.readUInt16LE(l + 26), xl = buf.readUInt16LE(l + 28);
    assert.ok(buf.subarray(l + 30, l + 30 + nl).equals(e.nomeBytes), `mesmo nome no cabeçalho local de ${e.nome}`);
    e.bytes = buf.subarray(l + 30 + nl + xl, l + 30 + nl + xl + e.comprimido);
    entradas.push(e);
  }
  assert.equal(p, fim, 'o diretório central tem exatamente as entradas contadas');
  return entradas;
}
const relogio = (e) => ({ ano: (e.data >> 9) + 1980, mes: (e.data >> 5) & 15, dia: e.data & 31, hora: e.hora >> 11, minuto: (e.hora >> 5) & 63, segundo: (e.hora & 31) * 2 });

test('zip: sem compressão, nomes em UTF-8, CRC e diretório central conferidos; o conteúdo volta igual', () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF', 'latin1'), docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('peça em Word')]);
  const vazio = Buffer.alloc(0), grande = Buffer.alloc(70000, 7);
  const pacote = B.zip([{ nome: 'Petição inicial.pdf', bytes: pdf }, { nome: 'Peça — réplica.docx', bytes: docx }, { nome: 'vazio.txt', bytes: vazio }, { nome: 'grande.bin', bytes: grande }], '2026-12-10T15:04:07.000Z');
  assert.ok(Buffer.isBuffer(pacote));
  assert.equal(pacote.readUInt32LE(0), 0x04034b50, 'começa pelo primeiro arquivo');
  const entradas = lerZip(pacote);
  assert.deepEqual(entradas.map((e) => e.nome), ['Petição inicial.pdf', 'Peça — réplica.docx', 'vazio.txt', 'grande.bin']);
  for (const [i, original] of [pdf, docx, vazio, grande].entries()) {
    const e = entradas[i];
    assert.deepEqual([e.feitoPor, e.precisa, e.flags, e.metodo, e.extras], [20, 20, 0x0800, 0, 0], `${e.nome}: versão 2.0, bit 11 (UTF-8), guardado sem compressão, sem extras`);
    assert.equal(e.crc, zlib.crc32(original) >>> 0, `${e.nome}: CRC-32`);
    assert.deepEqual([e.comprimido, e.tamanho], [original.length, original.length]);
    assert.ok(e.bytes.equals(original), `${e.nome}: conteúdo`);
  }
  assert.equal(entradas[0].local, 0);
  assert.equal(entradas[1].local, 30 + Buffer.byteLength('Petição inicial.pdf') + pdf.length, 'cada arquivo começa onde o anterior termina');
  // Uint8Array serve como Buffer; lista vazia é um pacote vazio válido
  const u8 = new Uint8Array([1, 2, 3, 4]);
  const [deU8] = lerZip(B.zip([{ nome: 'a.bin', bytes: u8.subarray(1) }], '2026-12-10T15:00:00.000Z'));
  assert.deepEqual([...deU8.bytes], [2, 3, 4]);
  assert.equal(deU8.crc, zlib.crc32(Buffer.from([2, 3, 4])) >>> 0);
  const nada = B.zip([], '2026-12-10T15:00:00.000Z');
  assert.equal(nada.length, 22);
  assert.deepEqual(lerZip(nada), []);
});

test('zip: nome repetido (sem diferenciar maiúsculas) vira "nome (2).ext"; nome perigoso ou vazio é limpo', () => {
  const b = Buffer.from('x');
  const nomes = (lista) => lerZip(B.zip(lista.map((nome) => ({ nome, bytes: b })), '2026-12-10T15:00:00.000Z')).map((e) => e.nome);
  assert.deepEqual(nomes(['Procuração.pdf', 'procuração.PDF', 'PROCURAÇÃO.pdf', 'Procuração (2).pdf', 'RG', 'rg', 'contrato.tar.gz', 'Contrato.tar.gz']),
    ['Procuração.pdf', 'procuração (2).PDF', 'PROCURAÇÃO (3).pdf', 'Procuração (2) (2).pdf', 'RG', 'rg (2)', 'contrato.tar.gz', 'Contrato.tar (2).gz']);
  assert.deepEqual(nomes(['../../etc/passwd', 'C:\\Windows\\win.ini', 'a/b.pdf', '..', '.', '', '   ', 'nota\u202Efdp.exe', 'com\u0000nulo\u0007.pdf', 'dois:pontos?*"<>|.pdf']),
    ['.. .. etc passwd', 'C Windows win.ini', 'a b.pdf', 'arquivo', 'arquivo (2)', 'arquivo (3)', 'arquivo (4)', 'notafdp.exe', 'com nulo.pdf', 'dois pontos.pdf']);
  const longo = nomes([`${'Ç'.repeat(200)}.pdf`, `${'a'.repeat(300)}`])
  assert.equal(longo[0], `${'Ç'.repeat(116)}.pdf`, 'nome longo perde o fim do nome, não a extensão');
  assert.equal(longo[1], 'a'.repeat(120));
  for (const n of nomes(['x/y', 'z\\w', '../a'])) assert.ok(!/[\\/]/.test(n) && n !== '..', n);
});

test('zip: data e hora de cada arquivo são as de Brasília no instante do pacote (ctx.agora())', () => {
  const um = (quando) => relogio(lerZip(B.zip([{ nome: 'a.pdf', bytes: Buffer.from('x') }], quando))[0]);
  assert.deepEqual(um('2026-12-10T15:04:07.000Z'), { ano: 2026, mes: 12, dia: 10, hora: 12, minuto: 4, segundo: 6 }, '12h04 em Brasília; o ZIP guarda segundos pares');
  assert.deepEqual(um('2026-12-11T02:30:00.000Z'), { ano: 2026, mes: 12, dia: 10, hora: 23, minuto: 30, segundo: 0 }, 'ainda é dia 10 em Brasília');
  assert.deepEqual(um('2027-01-01T02:59:59.999Z'), { ano: 2026, mes: 12, dia: 31, hora: 23, minuto: 59, segundo: 58 }, 'virada do ano: o de Brasília');
  assert.deepEqual(um('2026-03-01T12:00:00-03:00'), { ano: 2026, mes: 3, dia: 1, hora: 12, minuto: 0, segundo: 0 }, 'instante com fuso');
  assert.deepEqual(um(new Date('2026-12-10T15:04:07.000Z')), um('2026-12-10T15:04:07.000Z'), 'Date também serve');
  assert.deepEqual(um('1970-01-01T00:00:00.000Z'), { ano: 1980, mes: 1, dia: 1, hora: 0, minuto: 0, segundo: 0 }, 'antes de 1980: o menor que o ZIP guarda');
  assert.deepEqual(um('2200-06-01T12:00:00.000Z'), { ano: 2107, mes: 12, dia: 31, hora: 23, minuto: 59, segundo: 58 }, 'depois de 2107: o maior');
  // todos os arquivos do pacote levam o mesmo relógio, no cabeçalho local e no diretório central (lerZip confere os dois)
  const entradas = lerZip(B.zip([{ nome: 'a.pdf', bytes: Buffer.from('a') }, { nome: 'b.pdf', bytes: Buffer.from('b') }], '2026-12-10T15:04:07.000Z'));
  assert.deepEqual(entradas.map(relogio), [um('2026-12-10T15:04:07.000Z'), um('2026-12-10T15:04:07.000Z')]);
});

test('zip: lista, arquivo ou instante inválido é engano de quem programa (Error simples)', () => {
  const bom = { nome: 'a.pdf', bytes: Buffer.from('x') };
  for (const lista of [undefined, null, 'a.pdf', bom, { length: 1, 0: bom }]) assert.throws(() => B.zip(lista, '2026-12-10T15:00:00.000Z'), engano('zip: esperava a lista de arquivos'), JSON.stringify(lista));
  for (const a of [null, 'a.pdf', { nome: 'a.pdf' }, { nome: 'a.pdf', bytes: 'x' }, { nome: 'a.pdf', bytes: [1, 2] }, { nome: 7, bytes: Buffer.from('x') }, { bytes: Buffer.from('x') }]) {
    assert.throws(() => B.zip([bom, a], '2026-12-10T15:00:00.000Z'), engano('zip: cada arquivo é { nome (texto), bytes (Buffer) }.'), JSON.stringify(a));
  }
  for (const quando of [undefined, null, '', 'agora', 'amanhã às 10h', 1765378800000, new Date('x'), {}]) assert.throws(() => B.zip([bom], quando), engano('zip: quando é o instante do pacote'), String(quando));
});
