#!/usr/bin/env bash
# Roda a suíte do servidor e todos os roteiros de navegador do CRM; grava as contagens em numeros.json.
# Uso: bash contar-tudo.sh [paralelo=3]
set -u
RASC=/tmp/claude-0/s/111833730562/scratchpad
APP=/home/user/contas/dexsata
OUT=$RASC/contagem-$(date -u +%H%M)
mkdir -p "$OUT"
cd "$APP" || exit 1
node --test crm/testes/*.test.js > "$OUT/suite.txt" 2>&1
PASS=$(grep -E '^# pass ' "$OUT/suite.txt" | awk '{print $3}')
FAIL=$(grep -E '^# fail ' "$OUT/suite.txt" | awk '{print $3}')
ls crm/testes/*.navegador.js | xargs -P "${1:-3}" -I{} sh -c 'n=$(basename {} .navegador.js); node {} > '"$OUT"'/nav-$n.txt 2>&1; echo "$n $?" >> '"$OUT"'/codigos.txt'
node -e '
const fs = require("fs"), out = process.argv[1];
const nav = {};
for (const f of fs.readdirSync(out).filter((f) => f.startsWith("nav-"))) {
  const t = fs.readFileSync(out + "/" + f, "utf8");
  const m = [...t.matchAll(/(\d+)\s+verifica[çc][õo]es,\s+(\d+)\s+falhas?/g)].pop();
  nav[f.slice(4, -4)] = m ? { verificacoes: +m[1], falhas: +m[2] } : { verificacoes: 0, falhas: -1, erro: t.trim().split("\n").slice(-3).join(" | ").slice(0, 300) };
}
const codigos = Object.fromEntries(fs.readFileSync(out + "/codigos.txt", "utf8").trim().split("\n").map((l) => l.split(" ")));
const total = Object.values(nav).reduce((a, r) => a + r.verificacoes, 0);
const falhas = Object.values(nav).reduce((a, r) => a + Math.max(0, r.falhas), 0);
const r = { quando: new Date().toISOString(), suite: { passaram: +process.argv[2] || 0, falharam: +process.argv[3] || 0 }, navegador: nav, codigos, total, falhas, pasta: out };
fs.writeFileSync("/tmp/claude-0/s/111833730562/scratchpad/numeros.json", JSON.stringify(r, null, 1));
console.log("suíte:", r.suite.passaram, "passaram,", r.suite.falharam, "falharam");
console.log("roteiros:", Object.keys(nav).length, "·", total, "verificações ·", falhas, "falhas");
for (const [k, v] of Object.entries(nav)) if (v.falhas !== 0 || codigos[k] !== "0") console.log("  ATENÇÃO", k, JSON.stringify(v), "código", codigos[k]);
' "$OUT" "$PASS" "$FAIL"
