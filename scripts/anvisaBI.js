#!/usr/bin/env node
// Baixa o painel público da Anvisa "Constituintes Autorizados para Uso em Suplementos Alimentares" (Power BI)
// e grava lib/dadosConstituintes.json. Sem dependências. Uso: node scripts/anvisaBI.js [saida.json]
// Atrás de proxy: NODE_USE_ENV_PROXY=1 node scripts/anvisaBI.js
// Hosts necessários: app.powerbi.com, wabi-brazil-south-d-primary-api.analysis.windows.net
const fs = require('fs'), path = require('path');
const KEY = '458ce16a-f74b-4e92-977a-e12e2927d746', HOST = 'wabi-brazil-south-d-primary-api.analysis.windows.net', DATASET = '1ea16037-e72d-4950-bdf2-11f2035c6340', REPORT = '7c135d66-9ea8-4dfc-bd0e-d7b0b78b1b7c', MODEL = 1819505, ENT = 'Contituintes IN 28';

async function post(body) {
  const r = await fetch(`https://${HOST}/public/reports/querydata?synchronous=true`, { method: 'POST', headers: { 'Content-Type': 'application/json;charset=UTF-8', 'X-PowerBI-ResourceKey': KEY }, body: JSON.stringify(body) });
  const t = await r.text(); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + t.slice(0, 200)); return JSON.parse(t);
}
const col = p => ({ Column: { Expression: { SourceRef: { Source: 'c' } }, Property: p }, Name: 'Consulta1.' + p });
function consulta(cols, extra, janela) {
  return { version: '1.0.0', queries: [{ Query: { Commands: [{ SemanticQueryDataShapeCommand: { Query: Object.assign({ Version: 2, From: [{ Name: 'c', Entity: ENT, Type: 0 }], Select: cols.map(col) }, extra || {}), Binding: { Primary: { Groupings: [{ Projections: cols.map((_, i) => i), Subtotal: 1 }] }, DataReduction: { DataVolume: 3, Primary: { Window: janela } }, Version: 1 } } }] }, QueryId: '', ApplicationContext: { DatasetId: DATASET, Sources: [{ ReportId: REPORT }] } }], cancelQueries: [], modelId: MODEL };
}
// decodifica o formato compacto do Power BI (DSR)
function decodifica(ds, n) {
  const dm = (ds.PH && ds.PH[0] && ds.PH[0].DM0) || [], dic = ds.ValueDicts || {}, out = []; let esq = null, prev = new Array(n).fill(null);
  for (const row of dm) {
    if (row.S) esq = row.S; const C = row.C || [], R = row.R || 0, O = row['Ø'] || 0, cur = new Array(n).fill(null); let k = 0;
    for (let j = 0; j < n; j++) {
      if (R & (1 << j)) { cur[j] = prev[j]; continue; }
      if (O & (1 << j)) { cur[j] = null; continue; }
      let v = C[k++]; const dn = esq && esq[j] && esq[j].DN; if (dn && dic[dn] && typeof v === 'number') v = dic[dn][v]; cur[j] = v;
    }
    out.push(cur); prev = cur;
  }
  return out;
}
async function tudo(cols, extra) {
  const linhas = []; let rt = null;
  for (let pg = 0; pg < 100; pg++) {
    const janela = { Count: 500 }; if (rt) janela.RestartTokens = rt;
    const r = await post(consulta(cols, extra, janela)), res = r.results[0].result;
    if (!res || !res.data) throw new Error('resposta sem dados: ' + JSON.stringify(r).slice(0, 300));
    const ds = res.data.dsr.DS[0]; linhas.push(...decodifica(ds, cols.length));
    if (ds.IC === true || !ds.RT || !ds.PH[0].DM0.length) break; rt = ds.RT;
  }
  return linhas;
}
async function main() {
  const C = ['Constituintes Autorizados', 'CAS', 'Especificações', 'Função', 'Alegações autorizadas e requisitos para uso da alegação', 'Requisitos de Rotulagem Complementar e outros', 'Outras Informações', 'Categoria'];
  const L = ['Nutriente/Substância Bioativa/Enzima', '0 a 6 meses', '7 a 11 meses', '1 a 3 anos', '4 a 8 anos ', '9 a 18 anos', 'Maiores 19 anos ', 'Lactantes', 'Gestantes ', 'Observações'];
  const cons = await tudo(C), lim = await tudo(L);
  const t = s => (s == null ? '' : String(s).replace(/\r/g, '').trim());
  const saida = { fonte: 'Anvisa — Painel Constituintes Autorizados (IN 28/2018)', baixadoEm: new Date().toISOString(),
    constituintes: cons.map(r => ({ nome: t(r[0]), cas: t(r[1]), especificacoes: t(r[2]), funcao: t(r[3]), alegacoes: t(r[4]), rotulagem: t(r[5]), outras: t(r[6]), categoria: t(r[7]) })).filter(x => x.nome),
    limites: lim.map(r => ({ nutriente: t(r[0]), g0_6m: t(r[1]), g7_11m: t(r[2]), g1_3a: t(r[3]), g4_8a: t(r[4]), g9_18a: t(r[5]), adulto: t(r[6]), lactantes: t(r[7]), gestantes: t(r[8]), obs: t(r[9]) })).filter(x => x.nutriente) };
  const dest = process.argv[2] || path.join(__dirname, '..', 'lib', 'dadosConstituintes.json');
  fs.writeFileSync(dest, JSON.stringify(saida, null, 1)); console.log('constituintes:', saida.constituintes.length, '| limites:', saida.limites.length, '->', dest);
}
if (require.main === module) main().catch(e => { console.error('Falhou:', e.message); process.exit(1); });
module.exports = { decodifica };
