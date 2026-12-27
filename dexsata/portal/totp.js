'use strict';
// Confirmação em dois passos do Portal: códigos de 6 dígitos do app autenticador (Google Authenticator, Microsoft Authenticator…),
// pelo padrão TOTP (RFC 6238 sobre o HOTP da RFC 4226), sem serviço de fora. Só node:crypto.
//
//   const T = require('./totp');
//   const s = T.novoSegredo();                     → Buffer de 20 bytes (160 bits, o tamanho que a RFC 4226 recomenda)
//   T.base32(s) / T.deBase32(texto)                → a chave em texto (RFC 4648, sem "=") que o app aceita digitada
//   T.codigo(s, passo, { digitos, algoritmo })     → '123456' do passo de 30 s (passo = Math.floor(segundos / 30))
//   T.conferir(s, '123456', { agoraMs, janela: 1, ultimoPasso }) → o passo aceito (número) ou null
//   T.uri({ segredo, conta, emissor })             → 'otpauth://totp/…' (o que vai no QR code)
//
// conferir aceita o passo atual e um para cada lado (relógio do celular um pouco adiantado ou atrasado) e nunca um passo igual
// ou anterior a ultimoPasso: o mesmo código não serve duas vezes (quem olhou por cima do ombro não reaproveita).
const crypto = require('node:crypto');

const PASSO_S = 30, DIGITOS = 6;
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
  let bits = 0, valor = 0, s = '';
  for (const b of buf) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { s += ALFABETO[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) s += ALFABETO[(valor << (5 - bits)) & 31];
  return s;
}
function deBase32(texto) {
  const t = String(texto || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, valor = 0; const out = [];
  for (const c of t) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('chave base32 inválida');
    valor = (valor << 5) | i; bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const novoSegredo = () => crypto.randomBytes(20);

// HOTP (RFC 4226): HMAC do contador de 8 bytes, truncamento dinâmico, módulo 10^dígitos.
function codigo(segredo, passo, { digitos = DIGITOS, algoritmo = 'sha1' } = {}) {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(passo));
  const h = crypto.createHmac(algoritmo, segredo).update(c).digest();
  const o = h[h.length - 1] & 0x0f;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digitos).padStart(digitos, '0');
}
const passoDe = (ms) => Math.floor(ms / 1000 / PASSO_S);

function conferir(segredo, texto, { agoraMs = Date.now(), janela = 1, ultimoPasso = -1 } = {}) {
  const t = String(texto || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(t)) return null;
  const atual = passoDe(agoraMs), alvo = Buffer.from(t);
  let aceito = null;
  // Confere todos os passos da janela (tempo igual, acerte ou não) e fica com o mais recente que bate.
  for (let d = -janela; d <= janela; d++) {
    const p = atual + d;
    if (p < 0) continue;
    const ok = crypto.timingSafeEqual(Buffer.from(codigo(segredo, p)), alvo);
    if (ok && p > ultimoPasso) aceito = p;
  }
  return aceito;
}

function uri({ segredo, conta, emissor = 'DEXSATA' }) {
  const rotulo = `${encodeURIComponent(emissor)}:${encodeURIComponent(conta)}`;
  return `otpauth://totp/${rotulo}?secret=${base32(segredo)}&issuer=${encodeURIComponent(emissor)}`;
}
// A chave em grupos de 4 letras, para digitar no app sem se perder.
const agrupada = (segredo) => base32(segredo).replace(/(.{4})/g, '$1 ').trim();

module.exports = { base32, deBase32, novoSegredo, codigo, conferir, passoDe, uri, agrupada, PASSO_S };
