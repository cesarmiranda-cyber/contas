'use strict';
// Linha digitável de boleto (47 dígitos) e de conta de consumo/tributo (48 dígitos): confere os dígitos verificadores e tira valor e vencimento.
const dig = v => String(v || '').replace(/\D/g, '');
const mod10 = s => { let t = 0, m = 2; for (let i = s.length - 1; i >= 0; i--) { const p = +s[i] * m; t += p > 9 ? p - 9 : p; m = 3 - m; } return (10 - t % 10) % 10; };
const soma11 = s => { let t = 0, m = 2; for (let i = s.length - 1; i >= 0; i--) { t += +s[i] * m; m = m === 9 ? 2 : m + 1; } return t % 11; };
const dvBoleto = s => { const d = 11 - soma11(s); return d === 0 || d === 10 || d === 11 ? 1 : d; };
const dvConsumo11 = s => { const r = soma11(s); return r <= 1 ? 0 : 11 - r; };
const DIA = 864e5, BASE = Date.UTC(1997, 9, 7), iso = t => new Date(t).toISOString().slice(0, 10);
// O fator de vencimento chegou a 9999 em 21/02/2025 e recomeçou em 1000: vale a data mais próxima de hoje.
function vencimentoDe(fator, hoje) {
  const f = Number(fator); if (f < 1000) return ''; const h = Date.parse(hoje + 'T00:00:00Z'), a = BASE + f * DIA, b = a + 9000 * DIA; return iso(Math.abs(a - h) <= Math.abs(b - h) ? a : b);
}
function lerLinha(v, hoje) {
  const l = dig(v);
  if (l.length === 47) {
    const campos = [[l.slice(0, 9), l[9]], [l.slice(10, 20), l[20]], [l.slice(21, 31), l[31]]]; if (!campos.every(([c, d]) => mod10(c) === +d)) return null;
    const livre = campos[0][0].slice(4) + campos[1][0] + campos[2][0], cod = l.slice(0, 4) + l.slice(33) + livre; if (dvBoleto(cod) !== +l[32]) return null;
    return { tipo: 'boleto', linha: l, banco: l.slice(0, 3), valor: Number(l.slice(37)) / 100, vencimento: vencimentoDe(l.slice(33, 37), hoje) };
  }
  if (l.length === 48 && l[0] === '8') {
    const dv = '67'.includes(l[2]) ? mod10 : '89'.includes(l[2]) ? dvConsumo11 : null; if (!dv) return null;
    const b = [0, 12, 24, 36].map(i => l.slice(i, i + 12)); if (!b.every(x => dv(x.slice(0, 11)) === +x[11])) return null;
    const cod = b.map(x => x.slice(0, 11)).join(''); if (dv(cod.slice(0, 3) + cod.slice(4)) !== +cod[3]) return null;
    return { tipo: 'consumo', linha: l, banco: '', valor: '68'.includes(l[2]) ? Number(cod.slice(4, 15)) / 100 : 0, vencimento: '' };
  }
  return null;
}
module.exports = { lerLinha, vencimentoDe, mod10, dvBoleto, dvConsumo11 };
