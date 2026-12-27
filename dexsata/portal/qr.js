'use strict';
// QR code mínimo do Portal (ISO/IEC 18004), sem biblioteca de fora: só o que a confirmação em dois passos precisa — texto em
// modo byte (UTF-8), versões 1 a 40, correção de erro M (15%) por padrão. Desenha em SVG (para <img src="data:image/svg+xml…">).
//
//   const QR = require('./qr');
//   QR.matriz('otpauth://totp/…', { nivel: 'M', mascara })  → { versao, nivel, mascara, tamanho, modulos: [[true|false…]…] }
//   QR.svg('otpauth://totp/…')                              → '<svg …>…</svg>' (margem de 4 módulos, como a norma pede)
//   QR.dataUri('…')                                         → 'data:image/svg+xml;base64,…'
//
// Desenho conforme a implementação de referência de Project Nayuki (domínio público na descrição do algoritmo): padrões de
// localização, alinhamento e tempo, bits de formato (BCH 15,5 com máscara 0x5412), bits de versão (BCH 18,6 a partir da 7),
// Reed-Solomon sobre GF(256) com o polinômio 0x11D, intercalação dos blocos, as 8 máscaras e a escolha da de menor penalidade.
// Conferido em portal/portal.test.js: vetores conhecidos de Reed-Solomon e de formato, uma matriz de referência produzida por
// outro codificador e a leitura de volta (formato, máscara, blocos, síndromes zeradas e o texto).

const NIVEIS = { L: 1, M: 0, Q: 3, H: 2 };   // os 2 bits de formato de cada nível
const ORDEM = { L: 0, M: 1, Q: 2, H: 3 };
// Por versão (índice 0 sem uso): códigos de correção por bloco e número de blocos, de cada nível (L, M, Q, H).
const ECC_POR_BLOCO = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const BLOCOS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

// ---------- Reed-Solomon em GF(2^8), polinômio 0x11D ----------
function mult(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function divisor(grau) {
  const r = new Array(grau).fill(0); r[grau - 1] = 1;
  let raiz = 1;
  for (let i = 0; i < grau; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = mult(r[j], raiz); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    raiz = mult(raiz, 0x02);
  }
  return r;
}
function resto(dados, div) {
  const r = div.map(() => 0);
  for (const b of dados) {
    const f = b ^ r.shift(); r.push(0);
    div.forEach((c, i) => { r[i] ^= mult(c, f); });
  }
  return r;
}

// ---------- capacidade ----------
function modulosDeDados(v) {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
  return r;
}
const codigosDeDados = (v, nivel) => Math.floor(modulosDeDados(v) / 8) - ECC_POR_BLOCO[ORDEM[nivel]][v] * BLOCOS[ORDEM[nivel]][v];
function posicoesAlinhamento(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, passo = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2, r = [6];
  for (let p = v * 4 + 17 - 7; r.length < n; p -= passo) r.splice(1, 0, p);
  return r;
}

// ---------- os códigos (dados + correção, intercalados) ----------
function codigos(bytes, v, nivel) {
  const bitsContagem = v <= 9 ? 8 : 16, bits = [];
  const por = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
  por(0b0100, 4); por(bytes.length, bitsContagem); for (const b of bytes) por(b, 8);
  const cap = codigosDeDados(v, nivel) * 8;
  por(0, Math.min(4, cap - bits.length));
  por(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) por(pad, 8);
  const dados = [];
  for (let i = 0; i < bits.length; i += 8) dados.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const nBlocos = BLOCOS[ORDEM[nivel]][v], ecc = ECC_POR_BLOCO[ORDEM[nivel]][v], total = Math.floor(modulosDeDados(v) / 8);
  const curtos = nBlocos - (total % nBlocos), tamCurto = Math.floor(total / nBlocos), div = divisor(ecc), blocos = [];
  for (let i = 0, k = 0; i < nBlocos; i++) {
    const d = dados.slice(k, k + tamCurto - ecc + (i < curtos ? 0 : 1)); k += d.length;
    const e = resto(d, div);
    if (i < curtos) d.push(0);
    blocos.push(d.concat(e));
  }
  const r = [];
  for (let i = 0; i < blocos[0].length; i++) blocos.forEach((b, j) => { if (i !== tamCurto - ecc || j >= curtos) r.push(b[i]); });
  return r;
}

// ---------- a matriz ----------
const MASCARAS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
function bitsDeFormato(nivel, mascara) {
  const d = (NIVEIS[nivel] << 3) | mascara;
  let r = d;
  for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
  return ((d << 10) | r) ^ 0x5412;
}
function bitsDeVersao(v) {
  let r = v;
  for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
  return (v << 12) | r;
}
function desenhar(v, nivel, cods, mascara) {
  const n = v * 4 + 17, m = [], fixo = [];
  for (let y = 0; y < n; y++) { m.push(new Array(n).fill(false)); fixo.push(new Array(n).fill(false)); }
  const pos = (x, y, escuro) => { m[y][x] = escuro; fixo[y][x] = true; };
  for (let i = 0; i < n; i++) { pos(6, i, i % 2 === 0); pos(i, 6, i % 2 === 0); }
  const localizador = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
      if (x >= 0 && x < n && y >= 0 && y < n) pos(x, y, d !== 2 && d !== 4);
    }
  };
  localizador(3, 3); localizador(n - 4, 3); localizador(3, n - 4);
  const al = posicoesAlinhamento(v);
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pos(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // os bits de formato (as duas cópias e o módulo escuro fixo); alvo: a matriz onde escrever
  const formato = (alvo, msk) => {
    const b = bitsDeFormato(nivel, msk), bit = (i) => ((b >>> i) & 1) === 1, put = (x, y, e) => { alvo[y][x] = e; fixo[y][x] = true; };
    for (let i = 0; i <= 5; i++) put(8, i, bit(i));
    put(8, 7, bit(6)); put(8, 8, bit(7)); put(7, 8, bit(8));
    for (let i = 9; i < 15; i++) put(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) put(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) put(8, n - 15 + i, bit(i));
    put(8, n - 8, true);
  };
  formato(m, 0);
  if (v >= 7) {
    const b = bitsDeVersao(v);
    for (let i = 0; i < 18; i++) { const bit = ((b >>> i) & 1) === 1, a = n - 11 + (i % 3), c = Math.floor(i / 3); pos(a, c, bit); pos(c, a, bit); }
  }
  // os dados, em zigue-zague de baixo para cima, duas colunas por vez, pulando a coluna 6 (tempo)
  let i = 0;
  for (let dir = n - 1; dir >= 1; dir -= 2) {
    if (dir === 6) dir = 5;
    for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
      const x = dir - j, subindo = ((dir + 1) & 2) === 0, y = subindo ? n - 1 - k : k;
      if (!fixo[y][x] && i < cods.length * 8) { m[y][x] = ((cods[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
  const aplicada = (msk) => {
    const c = m.map((l) => l.slice());
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixo[y][x] && MASCARAS[msk](x, y)) c[y][x] = !c[y][x];
    formato(c, msk);
    return c;
  };
  if (mascara !== undefined) return { mascara, modulos: aplicada(mascara) };
  let melhor = null;
  for (let msk = 0; msk < 8; msk++) { const mod = aplicada(msk), p = penalidade(mod); if (!melhor || p < melhor.p) melhor = { p, mascara: msk, modulos: mod }; }
  return melhor;
}
// Penalidade da norma (regras 1 a 4): sequências da mesma cor, blocos 2×2, padrões parecidos com o localizador e o equilíbrio de cor.
function penalidade(m) {
  const n = m.length; let p = 0, escuros = 0;
  const linha = (get) => {
    for (let a = 0; a < n; a++) {
      let corrida = 1;
      for (let b = 1; b <= n; b++) {
        if (b < n && get(a, b) === get(a, b - 1)) corrida++;
        else { if (corrida >= 5) p += 3 + corrida - 5; corrida = 1; }
      }
      const s = Array.from({ length: n }, (_, b) => (get(a, b) ? '1' : '0')).join('');
      for (const padrao of ['10111010000', '00001011101']) for (let k = s.indexOf(padrao); k >= 0; k = s.indexOf(padrao, k + 1)) p += 40;
    }
  };
  linha((a, b) => m[a][b]); linha((a, b) => m[b][a]);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
  for (const l of m) for (const c of l) if (c) escuros++;
  const total = n * n, k = Math.ceil(Math.abs(escuros * 20 - total * 10) / total) - 1;
  return p + Math.max(0, k) * 10;
}

function matriz(texto, { nivel = 'M', mascara, versaoMinima = 1 } = {}) {
  if (!(nivel in NIVEIS)) throw new Error('nível de correção inválido');
  const bytes = [...Buffer.from(String(texto), 'utf8')];
  let v = Math.max(1, versaoMinima);
  for (; v <= 40; v++) {
    const cabe = codigosDeDados(v, nivel) * 8;
    if (4 + (v <= 9 ? 8 : 16) + bytes.length * 8 <= cabe) break;
  }
  if (v > 40) throw new Error('texto grande demais para um QR code');
  const d = desenhar(v, nivel, codigos(bytes, v, nivel), mascara);
  return { versao: v, nivel, mascara: d.mascara, tamanho: v * 4 + 17, modulos: d.modulos };
}
function svg(texto, op = {}) {
  const { tamanho, modulos } = matriz(texto, op), margem = 4, lado = tamanho + margem * 2;
  let caminho = '';
  modulos.forEach((l, y) => l.forEach((escuro, x) => { if (escuro) caminho += `M${x + margem} ${y + margem}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges"><rect width="${lado}" height="${lado}" fill="#fff"/><path d="${caminho}" fill="#000"/></svg>`;
}
const dataUri = (texto, op) => `data:image/svg+xml;base64,${Buffer.from(svg(texto, op)).toString('base64')}`;

module.exports = { matriz, svg, dataUri, interno: { mult, divisor, resto, codigos, codigosDeDados, modulosDeDados, posicoesAlinhamento, bitsDeFormato, bitsDeVersao, MASCARAS } };
