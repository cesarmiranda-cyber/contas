#!/usr/bin/env bash
# Deploy no servidor Vibe. Variáveis: VIBE_APP_KEY, SERVER_ID, BITRIX_WEBHOOK (obrigatórias);
# BASE_VERSION (ex.: v1, a versão em que o código se baseia; exigido em servidores com time),
# ASAAS_API_KEY e ASAAS_ENV (sandbox|production) opcionais. Nada de segredo fica no repositório.
set -euo pipefail
: "${VIBE_APP_KEY:?}" "${SERVER_ID:?}"   # BITRIX_WEBHOOK é opcional: pode ser informado na tela Configurações
cd "$(dirname "$0")"
umask 077
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
tar czf "$T/app.tgz" server.js package.json lib public
T="$T" python3 - <<'PY' > "$T/deploy.json"
import base64, json, os
env = {"DATA_DIR": "/opt/data/state", "ASAAS_ENV": os.environ.get("ASAAS_ENV", "sandbox")}
if os.environ.get("BITRIX_WEBHOOK"): env["BITRIX_WEBHOOK"] = os.environ["BITRIX_WEBHOOK"]
if os.environ.get("ASAAS_API_KEY"): env["ASAAS_API_KEY"] = os.environ["ASAAS_API_KEY"]
print(json.dumps({
  "source": {"content": base64.b64encode(open(os.environ["T"]+"/app.tgz","rb").read()).decode()},
  "runtime": os.environ.get("RUNTIME", "node20"), "start": "cd /opt/app && node server.js", "port": 3000,
  "env": env, "dataDirs": ["/opt/data/state"], "healthPath": "/health",
  "displayName": "Contas e Licenças", "description": "Contas a receber e a pagar (Bitrix24 + Asaas), licenças Bitrix24 e assinaturas de apps com comissões.",
  "changelog": os.environ.get("CHANGELOG", "Atualização do app"),
  **({"baseVersionId": os.environ["BASE_VERSION"]} if os.environ.get("BASE_VERSION") else {})}))
PY
curl -sS -m 900 -X POST "https://vibecode.bitrix24.com/v1/infra/servers/$SERVER_ID/deploy" \
  -H @<(printf 'X-Api-Key: %s\n' "$VIBE_APP_KEY") -H "Content-Type: application/json" --data @"$T/deploy.json"
