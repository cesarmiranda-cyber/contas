'use strict';
// Consultas públicas de CNPJ (BrasilAPI) e CEP (ViaCEP). Só o número consultado sai daqui.
const { erro, txt } = require('./regras');
// CPF, CNPJ numérico ou CNPJ alfanumérico (em vigor desde 2026); '' quando não é documento completo.
const doc = s => { const d = String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); return /^(\d{11}|[0-9A-Z]{12}\d{2})$/.test(d) ? d : ''; };
function cnpjValido(d) {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(d) || /^(.)\1+$/.test(d)) return false;
  const dv = n => { let p = 2, s = 0; for (let i = n - 1; i >= 0; i--) { s += (d.charCodeAt(i) - 48) * p; p = p === 9 ? 2 : p + 1; } return s % 11 < 2 ? 0 : 11 - s % 11; };
  return dv(12) === +d[12] && dv(13) === +d[13];
}
const fmtCep = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : ''; };
const titulo = s => txt(s, 200).toLowerCase().replace(/(^|[\s.\-/(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/ (D[aeo]s?|E) /g, m => m.toLowerCase());

function createPublico({ cnpjUrl = 'https://brasilapi.com.br/api/cnpj/v1/', cepUrl = 'https://viacep.com.br/ws/', buscar = fetch } = {}) {
  const cache = new Map();
  // A BrasilAPI responde 403 ao cliente padrão do Node; por isso o app se identifica.
  async function pega(url, oque) {
    const c = cache.get(url); if (c && Date.now() - c.em < 864e5) return c.v;
    let r, j; try { r = await buscar(url, { headers: { 'User-Agent': 'ordem-de-servico/1.0', Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }); j = await r.json(); } catch { throw erro(502, `A consulta de ${oque} não respondeu. Preencha à mão ou tente de novo.`); }
    if (r.status === 404 || r.status === 400 || j?.erro) throw erro(404, `${oque} não encontrado.`);
    if (!r.ok) throw erro(502, `A consulta de ${oque} está indisponível agora. Preencha à mão ou tente de novo.`);
    if (cache.size > 500) cache.clear(); cache.set(url, { em: Date.now(), v: j }); return j;
  }
  return {
    async cnpj(v) {
      const d = doc(v); if (!cnpjValido(d)) throw erro(400, 'CNPJ inválido. Confira os números.');
      const j = await pega(cnpjUrl + d, 'CNPJ');
      return { clienteNome: txt(j.razao_social, 200), situacao: txt(j.descricao_situacao_cadastral, 40).toUpperCase(),
        endRua: titulo([j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(' ')), endNumero: txt([j.numero, j.complemento].filter(Boolean).join(' '), 60), endBairro: titulo(j.bairro || ''), endCidade: titulo(j.municipio || ''), endUf: txt(j.uf, 2), endCep: fmtCep(j.cep) };
    },
    async cep(v) {
      const d = String(v).replace(/\D/g, ''); if (d.length !== 8) throw erro(400, 'CEP inválido.');
      const j = await pega(`${cepUrl}${d}/json/`, 'CEP');
      return { endRua: txt(j.logradouro, 200), endBairro: txt(j.bairro, 100), endCidade: txt(j.localidade, 100), endUf: txt(j.uf, 2), endCep: fmtCep(d) };
    },
  };
}
module.exports = { createPublico, cnpjValido, doc };
