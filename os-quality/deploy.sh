#!/usr/bin/env bash
# Publica no servidor Vibe. A chave (VIBE_API_KEY) vem do ambiente ou do .env local, que nunca vai para o git nem para o pacote.
# BASE_VERSION (ex.: v3) quando o servidor já tem versão publicada; CHANGELOG opcional.
set -euo pipefail
cd "$(dirname "$0")"; umask 077
if [ -z "${VIBE_API_KEY:-}" ] && [ -f .env ]; then VIBE_API_KEY=$(sed -n 's/^VIBE_API_KEY=//p' .env | tail -1); fi
# Chave só de IA (VIBE_IA_KEY), guardada à parte em .ia/.env.
if [ -z "${VIBE_IA_KEY:-}" ] && [ -f .ia/.env ]; then VIBE_IA_KEY=$(sed -n 's/^VIBE_API_KEY=//p' .ia/.env | tail -1); fi
export VIBE_IA_KEY="${VIBE_IA_KEY:-}"
: "${VIBE_API_KEY:?Falta a chave VIBE_API_KEY}"; export VIBE_API_KEY
export SERVER_ID="${SERVER_ID:-63a6721f-af1f-4dbb-80c9-812b128f408a}" PORTAL="${PORTAL:-originallocacoes.bitrix24.com.br}" API=https://vibecode.bitrix24.com
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; export T
printf 'X-Api-Key: %s\n' "$VIBE_API_KEY" > "$T/h"
P=$(curl -fsS -m 60 "$API/v1/me" -H @"$T/h" | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"].get("portal",""))')
[ "$P" = "$PORTAL" ] || { echo "Esta chave é do portal '$P', não de '$PORTAL'. Nada foi publicado."; exit 1; }
tar czf "$T/app.tgz" server.js package.json LICENSE-pdfjs.txt lib public scripts
python3 - <<'PY' > "$T/d.json"
import base64, json, os
e = os.environ
print(json.dumps({"source": {"content": base64.b64encode(open(e["T"] + "/app.tgz", "rb").read()).decode()},
  "runtime": e.get("RUNTIME", "node24"), "start": "cd /opt/app && node server.js", "port": 3000, "healthPath": "/health",
  "env": {"VIBE_API_KEY": e["VIBE_API_KEY"], "SPA_ID": e.get("SPA_ID", "1078"), "DATA_DIR": "/opt/data/os-quality", **({"VIBE_IA_KEY": e["VIBE_IA_KEY"]} if e["VIBE_IA_KEY"] else {})}, "dataDirs": ["/opt/data/os-quality"],
  "displayName": "Ordem de Serviço Quality", "description": "Abertura e acompanhamento das ordens de serviço da Quality Diesel, gravadas no SPA Ordem Serviço Quality.",
  "changelog": e.get("CHANGELOG", "Primeira versão"), **({"baseVersionId": e["BASE_VERSION"]} if e.get("BASE_VERSION") else {})}))
PY
curl -sS -m 900 -X POST "$API/v1/infra/servers/$SERVER_ID/deploy" -H @"$T/h" -H 'Content-Type: application/json' --data @"$T/d.json"; echo
