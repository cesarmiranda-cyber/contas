'use strict';
// Consulta de CNPJ na Receita Federal por APIs públicas (BrasilAPI; ReceitaWS como reserva).
const { request } = require('./http');
const R = require('./rules');

const HDR = { 'User-Agent': 'Mozilla/5.0 (compatible; ContasApp/1.0)', Accept: 'application/json' };
const t = v => String(v ?? '').trim();
const fone = v => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 10 ? d : ''; };

function deBrasilApi(j, cnpj) {
  return {
    cnpj, razaoSocial: t(j.razao_social), fantasia: t(j.nome_fantasia), situacao: t(j.descricao_situacao_cadastral),
    telefone: fone(j.ddd_telefone_1), email: t(j.email).toLowerCase(), abertura: t(j.data_inicio_atividade), porte: t(j.porte || j.descricao_porte),
    natureza: t(j.natureza_juridica), atividade: t(j.cnae_fiscal_descricao),
    endereco: { logradouro: [t(j.descricao_tipo_de_logradouro), t(j.logradouro)].filter(Boolean).join(' '), numero: t(j.numero), complemento: t(j.complemento), bairro: t(j.bairro), cidade: t(j.municipio), uf: t(j.uf), cep: t(j.cep).replace(/\D/g, '') },
    socios: (j.qsa || []).map(s => t(s.nome_socio)).filter(Boolean).slice(0, 10), fonte: 'BrasilAPI (Receita Federal)',
  };
}
function deReceitaWs(j, cnpj) {
  return {
    cnpj, razaoSocial: t(j.nome), fantasia: t(j.fantasia), situacao: t(j.situacao),
    telefone: fone(String(j.telefone || '').split('/')[0]), email: t(j.email).toLowerCase(), abertura: t(j.abertura), porte: t(j.porte),
    natureza: t(j.natureza_juridica), atividade: t(j.atividade_principal?.[0]?.text),
    endereco: { logradouro: t(j.logradouro), numero: t(j.numero), complemento: t(j.complemento), bairro: t(j.bairro), cidade: t(j.municipio), uf: t(j.uf), cep: t(j.cep).replace(/\D/g, '') },
    socios: (j.qsa || []).map(s => t(s.nome)).filter(Boolean).slice(0, 10), fonte: 'ReceitaWS (Receita Federal)',
  };
}

async function consultarCnpj(valor) {
  const cnpj = R.digits(valor);
  if (cnpj.length !== 14 || !R.validDoc(cnpj)) { const e = new Error('CNPJ inválido.'); e.status = 400; throw e; }
  const falhas = [];
  try {
    const r = await request(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { timeout: 12000, retries: 1, headers: HDR });
    if (r.ok && r.json?.razao_social) return deBrasilApi(r.json, cnpj);
    if (r.status === 404) { const e = new Error('CNPJ não encontrado na Receita Federal.'); e.status = 404; throw e; }
    falhas.push(`BrasilAPI ${r.status}`);
  } catch (e) { if (e.status) throw e; falhas.push('BrasilAPI: ' + (e.cause?.code || e.message)); }
  try {
    const r = await request(`https://receitaws.com.br/v1/cnpj/${cnpj}`, { timeout: 12000, retries: 0, headers: HDR });
    if (r.ok && r.json && r.json.status !== 'ERROR' && r.json.nome) return deReceitaWs(r.json, cnpj);
    falhas.push(`ReceitaWS ${r.json?.message || r.status}`);
  } catch (e) { falhas.push('ReceitaWS: ' + (e.cause?.code || e.message)); }
  const e = new Error('Não foi possível consultar a Receita agora (' + falhas.join('; ') + '). Preencha manualmente ou tente de novo.'); e.status = 502; throw e;
}
module.exports = { consultarCnpj, deBrasilApi, deReceitaWs };
