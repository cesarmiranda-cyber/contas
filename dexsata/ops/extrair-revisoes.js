// Junta os resultados da revisão de segurança (wf_8df86583-9c6) e da revisão final (wf_c0750fed-642)
// em seguranca-resumo.json e revisao-resumo.json, para o relatório. Só lê os diários dos fluxos.
const fs = require('fs'), path = require('path');
const W = '/root/.claude/projects/-home-user-contas/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/subagents/workflows';
const S = '/tmp/claude-0/s/111833730562/scratchpad';
function ler(run) {
  const f = path.join(W, run, 'journal.jsonl');
  const labels = {}, res = {};
  for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (e.type === 'started' && e.label) labels[e.key] = e.label;
    if (e.type === 'result' && e.result && typeof e.result === 'object') res[e.label || labels[e.key] || e.key] = e.result;
  }
  return res;
}
const seg = ler('wf_8df86583-9c6');
const achados = [];
for (const [k, r] of Object.entries(seg)) if (k.startsWith('procurar:')) for (const a of r.achados || []) achados.push({ dim: k.slice(10), id: a.id, gravidade: a.gravidade, area: a.area, titulo: a.titulo, onde: a.onde });
const correcoes = Object.entries(seg).filter(([k]) => k.startsWith('corrigir:') || k === 'conferir o conjunto')
  .map(([k, r]) => ({ etapa: k, corrigidos: r.corrigidos || [], refutados: r.refutados || [], decisoes: r.decisoes || [], pendentes: r.pendentes || [], testes: r.testes }));
fs.writeFileSync(path.join(S, 'seguranca-resumo.json'), JSON.stringify({ achados, correcoes }, null, 1));

const fin = ler('wf_c0750fed-642');
const telas = {};
for (const [k, r] of Object.entries(fin)) {
  const m = /^revisar:\s*([a-z]+)/.exec(k);
  if (m) telas[m[1]] = { resumo: r.resumo, achados: r.achados || [], pendencias: r.pendencias || [], pedidos: r.pedidos || [], desvios: r.desvios || [], testes: r.testes, navegador: r.navegador };
}
const outros = {};
for (const k of ['verificar a base', 'contrato', 'conferir o conjunto']) if (fin[k]) outros[k] = fin[k];
fs.writeFileSync(path.join(S, 'revisao-resumo.json'), JSON.stringify({ telas, outros }, null, 1));
console.log('segurança:', achados.length, 'achados,', correcoes.length, 'etapas de correção');
console.log('revisão:', Object.keys(telas).length, 'telas (' + Object.keys(telas).join(', ') + '); outros:', Object.keys(outros).join(', ') || '—');
