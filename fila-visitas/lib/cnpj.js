'use strict';
// Consulta de CNPJ na Receita (BrasilAPI; ReceitaWS como reserva) e atualização do cadastro da empresa no Bitrix24.
// Nada é gravado sem a pessoa marcar os campos: primeiro `comparar` (só leitura), depois `salvar` (só o que foi marcado).
const { request } = require('./http');

const CAMPO_CNPJ = ['UF_CRM_1551201820', 'UF_CRM_1707212349092', 'UF_CRM_REGISTER'];   // onde o CNPJ aparece no cadastro (o primeiro é o "CNPJ" manual)
const CAMPO_FANTASIA = 'UF_CRM_1551202694';
const TTL_CACHE = 24 * 3600e3;

const digitos = s => String(s || '').replace(/\D/g, '');
function cnpjValido(c) {
  c = digitos(c); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = n => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += +c[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) === +c[12] && dv(13) === +c[13];
}
const formataCnpj = c => { c = digitos(c); return c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'); };
const normaliza = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const titulo = s => String(s || '').toLowerCase().replace(/(^|[\s(/-])(\S)/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Da|De|Do|Das|Dos|E)\b/g, m => m.toLowerCase());
const erro = (msg, status = 400) => Object.assign(new Error(msg), { status });

function createCnpj({ bitrix, store }) {
  const cache = new Map(), voando = new Map(), travas = new Map();
  let ultimoReceitaWS = 0;

  // ---- Receita ----
  function deBrasilApi(j) {
    const tels = [j.ddd_telefone_1, j.ddd_telefone_2].map(digitos).filter(t => t.length >= 10);
    return { razao: j.razao_social || '', fantasia: j.nome_fantasia || '', situacao: j.descricao_situacao_cadastral || '', situacaoData: j.data_situacao_cadastral || '',
      cep: digitos(j.cep), logradouro: [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(' '), numero: j.numero || '', complemento: j.complemento || '', bairro: j.bairro || '', municipio: j.municipio || '', uf: j.uf || '',
      telefones: tels, email: String(j.email || '').toLowerCase(), atividade: j.cnae_fiscal_descricao || '', porte: j.porte || j.descricao_porte || '', fonte: 'BrasilAPI' };
  }
  function deReceitaWs(j) {
    const tels = String(j.telefone || '').split('/').map(digitos).filter(t => t.length >= 10);
    return { razao: j.nome || '', fantasia: j.fantasia || '', situacao: j.situacao || '', situacaoData: j.data_situacao || '',
      cep: digitos(j.cep), logradouro: j.logradouro || '', numero: j.numero || '', complemento: j.complemento || '', bairro: j.bairro || '', municipio: j.municipio || '', uf: j.uf || '',
      telefones: tels, email: String(j.email || '').toLowerCase(), atividade: (j.atividade_principal && j.atividade_principal[0] && j.atividade_principal[0].text) || '', porte: j.porte || '', fonte: 'ReceitaWS' };
  }
  async function buscarReceita(c) {
    let motivo = '';
    try {
      const r = await request(`https://brasilapi.com.br/api/cnpj/v1/${c}`, { timeout: 10000, retries: 0 });
      if (r.ok && r.json && r.json.razao_social) return deBrasilApi(r.json);
      if (r.status === 404) throw erro('CNPJ não encontrado na Receita. Confira os números.', 404);
      motivo = `BrasilAPI ${r.status}`;
    } catch (e) { if (e.status === 404) throw e; motivo = `BrasilAPI: ${e.message}`; }
    if (Date.now() - ultimoReceitaWS < 20e3) throw erro('A Receita está limitando consultas agora. Tente de novo em alguns segundos.', 429);   // a ReceitaWS aceita ~3 por minuto
    ultimoReceitaWS = Date.now();
    try {
      const r = await request(`https://receitaws.com.br/v1/cnpj/${c}`, { timeout: 12000, retries: 0 });
      if (r.ok && r.json && r.json.status !== 'ERROR' && r.json.nome) return deReceitaWs(r.json);
      if (r.json && r.json.status === 'ERROR') throw erro(`Receita: ${r.json.message || 'CNPJ não encontrado'}`, 404);
      motivo += `; ReceitaWS ${r.status}`;
    } catch (e) { if (e.status) throw e; motivo += `; ReceitaWS: ${e.message}`; }
    store.log('erro', `Consulta CNPJ ${c} falhou (${motivo})`);
    throw erro('Não consegui consultar a Receita agora. Tente de novo em alguns minutos.', 502);
  }
  async function consultar(cnpj) {
    const c = digitos(cnpj);
    if (!cnpjValido(c)) throw erro('CNPJ inválido. Confira os números.');
    const k = cache.get(c); if (k && Date.now() - k.em < TTL_CACHE) return { ...k.dados, doCache: true, consultadoEm: k.em };
    if (voando.has(c)) return voando.get(c);
    const p = buscarReceita(c).then(d => { cache.set(c, { dados: d, em: Date.now() }); if (cache.size > 300) cache.delete(cache.keys().next().value); return { ...d, consultadoEm: Date.now() }; }).finally(() => voando.delete(c));
    voando.set(c, p); return p;
  }

  // ---- Bitrix ----
  async function lerEmpresa(id) {
    const [e, rqs] = await Promise.all([
      bitrix.call('crm.company.get', { id }).then(r => r.result),
      bitrix.call('crm.requisite.list', { filter: { ENTITY_TYPE_ID: 4, ENTITY_ID: id }, select: ['ID', 'PRESET_ID', 'RQ_COMPANY_NAME', 'RQ_COMPANY_FULL_NAME'], order: { ID: 'ASC' } }).then(r => r.result || []),
    ]);
    if (!e) throw erro('Empresa não encontrada no Bitrix24.', 404);
    const req = rqs[0] || null;
    const ends = req ? ((await bitrix.call('crm.address.list', { filter: { ENTITY_TYPE_ID: 8, ENTITY_ID: req.ID } })).result || []) : [];
    const cnpjCampo = CAMPO_CNPJ.map(k => ({ k, v: String(e[k] || '').trim() })).find(x => digitos(x.v).length === 14);
    return { e, req, end: ends.find(a => a.ADDRESS_1 || a.CITY || a.POSTAL_CODE) || ends[0] || null, cnpjAtual: cnpjCampo ? digitos(cnpjCampo.v) : '', cnpjCampo: cnpjCampo ? cnpjCampo.k : '' };
  }
  const multi = (e, k) => (Array.isArray(e[k]) ? e[k] : []).map(x => String(x.VALUE || '').trim()).filter(Boolean);
  const enderecoNovo = r => ({ A1: [r.logradouro, r.numero].filter(Boolean).join(', '), A2: [r.complemento, r.bairro].filter(Boolean).join(' | '), CITY: titulo(r.municipio), PROVINCE: r.uf, POSTAL_CODE: r.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') });
  const enderecoTxt = a => a ? [a.ADDRESS_1, a.ADDRESS_2, a.CITY, a.PROVINCE, a.POSTAL_CODE].filter(Boolean).join(' — ') : '';
  const fone = d => d.replace(/^55(?=\d{10,11}$)/, '');
  const mesmoFone = (a, b) => { a = fone(digitos(a)); b = fone(digitos(b)); return a && b && a.slice(-8) === b.slice(-8); };

  function montarLinhas(rec, at, cnpjUsado) {
    const linhas = [], n = enderecoNovo(rec), end = at.end;
    const razaoAtual = (at.req && (at.req.RQ_COMPANY_FULL_NAME || at.req.RQ_COMPANY_NAME)) || '';
    linhas.push({ key: 'razao', rotulo: 'Razão social', atual: razaoAtual, novo: rec.razao, igual: normaliza(razaoAtual) === normaliza(rec.razao), marcado: true });
    const endIgual = end && normaliza(end.ADDRESS_1) === normaliza(n.A1) && digitos(end.POSTAL_CODE) === digitos(n.POSTAL_CODE) && normaliza(end.CITY) === normaliza(n.CITY);
    linhas.push({ key: 'endereco', rotulo: 'Endereço', atual: enderecoTxt(end), novo: [n.A1, n.A2, n.CITY, n.PROVINCE, n.POSTAL_CODE].filter(Boolean).join(' — '), igual: !!endIgual, marcado: true });
    const tels = multi(at.e, 'PHONE'), novosTels = rec.telefones.filter(t => !tels.some(x => mesmoFone(x, t)));
    linhas.push({ key: 'telefone', rotulo: 'Telefone', atual: tels.join(' · '), novo: novosTels.map(t => `+55${fone(t)}`).join(' · '), igual: !novosTels.length, marcado: true, nota: 'Será adicionado; os telefones atuais são mantidos.' });
    const mails = multi(at.e, 'EMAIL').map(x => x.toLowerCase()), novoMail = rec.email && !mails.includes(rec.email) ? rec.email : '';
    linhas.push({ key: 'email', rotulo: 'E-mail', atual: mails.join(' · '), novo: novoMail, igual: !novoMail, marcado: true, nota: 'Será adicionado; os e-mails atuais são mantidos.' });
    const fantasiaAtual = String(at.e[CAMPO_FANTASIA] || '').trim();
    linhas.push({ key: 'fantasia', rotulo: 'Nome fantasia', atual: fantasiaAtual, novo: rec.fantasia, igual: !rec.fantasia || normaliza(fantasiaAtual) === normaliza(rec.fantasia), marcado: false });
    if (!at.cnpjAtual) linhas.push({ key: 'cnpj', rotulo: 'CNPJ (campo da empresa)', atual: '', novo: formataCnpj(cnpjUsado), igual: false, marcado: true, nota: 'A empresa não tinha CNPJ cadastrado.' });
    return linhas;
  }

  async function comparar(empresaId, cnpjInformado) {
    const at = await lerEmpresa(empresaId);
    const cnpj = digitos(cnpjInformado) || at.cnpjAtual;
    if (!cnpj) return { empresa: { id: empresaId, titulo: at.e.TITLE }, semCnpj: true };
    const rec = await consultar(cnpj);
    return { empresa: { id: empresaId, titulo: at.e.TITLE }, cnpj: formataCnpj(cnpj), origemCnpj: digitos(cnpjInformado) ? 'informado' : at.cnpjCampo, diferenteDoCadastro: !!(at.cnpjAtual && digitos(cnpjInformado) && at.cnpjAtual !== digitos(cnpjInformado)),
      receita: { razao: rec.razao, fantasia: rec.fantasia, situacao: rec.situacao, situacaoData: rec.situacaoData, atividade: rec.atividade, porte: rec.porte, fonte: rec.fonte, doCache: !!rec.doCache, consultadoEm: rec.consultadoEm },
      ativa: /ativa/i.test(rec.situacao), linhas: montarLinhas(rec, at, cnpj) };
  }

  async function salvar(empresaId, cnpjInformado, chaves, quem) {
    const permitidas = new Set(['razao', 'endereco', 'telefone', 'email', 'fantasia', 'cnpj']);
    const sel = [...new Set((chaves || []).filter(k => permitidas.has(k)))];
    if (!sel.length) throw erro('Marque pelo menos um campo para atualizar.');
    const ant = travas.get(empresaId) || Promise.resolve();
    const exec = ant.catch(() => {}).then(async () => {
      const at = await lerEmpresa(empresaId), cnpj = digitos(cnpjInformado) || at.cnpjAtual;
      if (!cnpj) throw erro('Informe o CNPJ.');
      const rec = await consultar(cnpj), linhas = montarLinhas(rec, at, cnpj), feitos = [], campos = {};
      let reqId = at.req && +at.req.ID;
      const garanteReq = async () => { if (reqId) return reqId; const r = await bitrix.call('crm.requisite.add', { fields: { ENTITY_TYPE_ID: 4, ENTITY_ID: empresaId, PRESET_ID: 1, NAME: 'Pessoa jurídica', ACTIVE: 'Y' } }); reqId = +r.result; return reqId; };
      for (const k of sel) {
        const l = linhas.find(x => x.key === k); if (!l || l.igual) continue;
        if (k === 'razao') { const id = await garanteReq(); await bitrix.call('crm.requisite.update', { id, fields: { RQ_COMPANY_FULL_NAME: rec.razao, RQ_COMPANY_NAME: rec.razao } }); feitos.push(`razão social: ${rec.razao}`); }
        else if (k === 'endereco') {
          const id = await garanteReq(), n = enderecoNovo(rec), f = { ADDRESS_1: n.A1, ADDRESS_2: n.A2, CITY: n.CITY, PROVINCE: n.PROVINCE, POSTAL_CODE: n.POSTAL_CODE, COUNTRY: 'Brasil' };
          const tipo = at.end ? +at.end.TYPE_ID : 6;
          await bitrix.call(at.end ? 'crm.address.update' : 'crm.address.add', { fields: { ...f, TYPE_ID: tipo, ENTITY_TYPE_ID: 8, ENTITY_ID: id } });
          feitos.push(`endereço: ${l.novo}`);
        }
        else if (k === 'telefone') { campos.PHONE = rec.telefones.filter(t => !multi(at.e, 'PHONE').some(x => mesmoFone(x, t))).map(t => ({ VALUE: `+55${fone(t)}`, VALUE_TYPE: 'WORK' })); feitos.push(`telefone(s): ${l.novo}`); }
        else if (k === 'email') { campos.EMAIL = [{ VALUE: l.novo, VALUE_TYPE: 'WORK' }]; feitos.push(`e-mail: ${l.novo}`); }
        else if (k === 'fantasia') { campos[CAMPO_FANTASIA] = rec.fantasia; feitos.push(`nome fantasia: ${rec.fantasia}`); }
        else if (k === 'cnpj') { campos[CAMPO_CNPJ[0]] = formataCnpj(cnpj); feitos.push(`CNPJ: ${formataCnpj(cnpj)}`); }
      }
      if (Object.keys(campos).length) await bitrix.call('crm.company.update', { id: empresaId, fields: campos });
      if (feitos.length) {
        const resumo = `Cadastro atualizado pelo app Registro de Visitas com dados da Receita Federal (${rec.fonte}, CNPJ ${formataCnpj(cnpj)}). Situação cadastral: ${rec.situacao || 'não informada'}.\n${feitos.map(x => '• ' + x).join('\n')}`;
        await bitrix.call('crm.timeline.comment.add', { fields: { ENTITY_ID: empresaId, ENTITY_TYPE: 'company', COMMENT: resumo, AUTHOR_ID: quem || undefined } }).catch(() => {});
        store.log('cadastro', `Empresa ${empresaId} atualizada pela Receita por ${quem}: ${feitos.join('; ')}`, { empresa: empresaId });
      }
      return { ok: true, atualizados: feitos, nada: !feitos.length };
    });
    travas.set(empresaId, exec); exec.finally(() => { if (travas.get(empresaId) === exec) travas.delete(empresaId); }).catch(() => {});
    return exec;
  }
  return { consultar, comparar, salvar };
}
module.exports = { createCnpj, cnpjValido, digitos, formataCnpj };
