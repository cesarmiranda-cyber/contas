// Junta, por módulo, os relatos (construção, retomadas e revisões) de todos os fluxos, em relatos/<módulo>.json.
// Também regenera pedidos-agentes.json com os pedidos e pendências de todos os agentes.
const fs = require('fs'), path = require('path');
const W = '/root/.claude/projects/-home-user-contas/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/subagents/workflows';
const S = '/tmp/claude-0/s/111833730562/scratchpad';
const porModulo = {}, pedidos = [];
for (const run of fs.readdirSync(W)) {
  const f = path.join(W, run, 'journal.jsonl');
  if (!fs.existsSync(f)) continue;
  const quando = fs.statSync(f).mtime.toISOString().slice(0, 16);
  // o label fica no evento "started"; o resultado vem depois com o mesmo id de chamada
  const labels = {};
  for (const l of fs.readFileSync(f, 'utf8').trim().split('\n')) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    const id = e.key;
    if (e.type === 'started' && e.label) labels[id] = e.label;
    if (e.type !== 'result' || !e.result || typeof e.result !== 'object') continue;
    const label = e.label || labels[id] || '';
    const r = e.result;
    const m = /(?:construir|revisar|retomar)[^:]*:\s*([a-z]+)/.exec(label);
    if (m) (porModulo[m[1]] = porModulo[m[1]] || []).push({ run, quando, etapa: label, relato: r });
    // etapa "módulos: a, b, c" da integração: um relato para vários módulos; cada um fica só com as linhas dele
    const g = /^m[óo]dulos:\s*(.+)$/.exec(label);
    if (g) for (const mod of g[1].split(',').map((x) => x.trim()).filter(Boolean)) {
      const doMod = (lista) => (Array.isArray(lista) ? lista : []).filter((x) => new RegExp('^\\W*' + mod + '\\b', 'i').test(String(x)));
      (porModulo[mod] = porModulo[mod] || []).push({ run, quando, etapa: 'integração (adoção da fundação) — ' + label, relato: { resumo: r.resumo, feitos: doMod(r.feitos), naoFeitos: doMod(r.naoFeitos), adotar: doMod(r.adotar), testes: r.testes } });
    }
    if ((r.pedidos && r.pedidos.length) || (r.pendencias && r.pendencias.length))
      pedidos.push({ run, quando, etapa: label, resumo: String(r.resumo || '').slice(0, 300), pedidos: r.pedidos || [], pendencias: r.pendencias || [] });
  }
}
fs.mkdirSync(path.join(S, 'relatos'), { recursive: true });
for (const [m, lista] of Object.entries(porModulo)) fs.writeFileSync(path.join(S, 'relatos', m + '.json'), JSON.stringify(lista, null, 1));
fs.writeFileSync(path.join(S, 'pedidos-agentes.json'), JSON.stringify(pedidos, null, 1));
console.log('relatos:', Object.entries(porModulo).map(([m, l]) => `${m}(${l.length})`).join(' '));
console.log('pedidos:', pedidos.length, 'agentes com pedidos;', pedidos.reduce((n, p) => n + p.pedidos.length, 0), 'pedidos;', pedidos.reduce((n, p) => n + p.pendencias.length, 0), 'pendências');
