#!/usr/bin/env bash
# Deploy no servidor Vibe. Obrigatórias: VIBE_APP_KEY, SERVER_ID. BITRIX_WEBHOOK (webhook de entrada do Bitrix24) pode ser definido depois.
# Opcional: DEPLOY_KEY (chave que gerencia o servidor, se for diferente da chave do app). EVENT_TOKEN, CHANGELOG, BASE_VERSION. Nenhum segredo fica no repositório.
set -euo pipefail
: "${VIBE_APP_KEY:?}" "${SERVER_ID:?}"
cd "$(dirname "$0")"
OUT="${TMPDIR:-/tmp}"
tar czf "$OUT/fila-app.tgz" server.js package.json lib public
python3 - "$OUT" <<PY > "$OUT/fila-deploy.json"
import base64, json, os, sys
out = sys.argv[1]
env = {"DATA_DIR": "/opt/data/state", "VIBE_APP_KEY": os.environ["VIBE_APP_KEY"]}
if os.environ.get("BITRIX_WEBHOOK"): env["BITRIX_WEBHOOK"] = os.environ["BITRIX_WEBHOOK"]
if os.environ.get("ANALISE_DUPLICADOS"): env["ANALISE_DUPLICADOS"] = "1"
if os.environ.get("APAGAR_CAMPOS"): env["APAGAR_CAMPOS"] = os.environ["APAGAR_CAMPOS"]
if os.environ.get("PREPARAR"): env["PREPARAR"] = "1"
if os.environ.get("ATIVAR"): env["ATIVAR"] = os.environ["ATIVAR"]
if os.environ.get("SYNC_EMPRESA"): env["SYNC_EMPRESA"] = os.environ["SYNC_EMPRESA"]
if os.environ.get("DIAG_DEPTS"): env["DIAG_DEPTS"] = os.environ["DIAG_DEPTS"]
if os.environ.get("DIAG_TIPO"): env["DIAG_TIPO"] = "1"
if os.environ.get("SPA_DUPLICADOS"): env["SPA_DUPLICADOS"] = os.environ["SPA_DUPLICADOS"]
if os.environ.get("DIAG_OPORT"): env["DIAG_OPORT"] = "1"
if os.environ.get("SYNC_RECENTES"): env["SYNC_RECENTES"] = os.environ["SYNC_RECENTES"]
if os.environ.get("DIAG_EMPRESA"): env["DIAG_EMPRESA"] = os.environ["DIAG_EMPRESA"]
env["SERVER_ID"] = os.environ["SERVER_ID"]
if os.environ.get("DIAG_CAMPO"): env["DIAG_CAMPO"] = os.environ["DIAG_CAMPO"]
if os.environ.get("DIAG_EMP_RAW"): env["DIAG_EMP_RAW"] = os.environ["DIAG_EMP_RAW"]
if os.environ.get("DIAG_VEND"): env["DIAG_VEND"] = os.environ["DIAG_VEND"]
if os.environ.get("DIAG_PROX"): env["DIAG_PROX"] = os.environ["DIAG_PROX"]
for k in ("LIMPAR_ABERTAS_ATE","LIMPAR_APLICAR","LIMPAR_SEM_PROXIMA","CONFIG_AJUSTE"):
    if os.environ.get(k): env[k] = os.environ[k]
if os.environ.get("NOVO_CICLO"): env["NOVO_CICLO"] = "1"
if os.environ.get("DIAG_CAMPOS36"): env["DIAG_CAMPOS36"] = "1"
if os.environ.get("AJUSTAR_DATAS"): env["AJUSTAR_DATAS"] = os.environ["AJUSTAR_DATAS"]
if os.environ.get("DIAG_CLASSES"): env["DIAG_CLASSES"] = "1"
if os.environ.get("DIAG_CONTATO"): env["DIAG_CONTATO"] = os.environ["DIAG_CONTATO"]
if os.environ.get("CAMPO_LINHAS"): env["CAMPO_LINHAS"] = os.environ["CAMPO_LINHAS"]
if os.environ.get("DIAG_POPULA"): env["DIAG_POPULA"] = "1"
if os.environ.get("DIAG_CARDS"): env["DIAG_CARDS"] = os.environ["DIAG_CARDS"]
if os.environ.get("GERAR_PROXIMA_EXCLUIDAS"): env["GERAR_PROXIMA_EXCLUIDAS"] = "1"
if os.environ.get("DIAG_E"): env["DIAG_E"] = "1"
if os.environ.get("DIAG_SUP"): env["DIAG_SUP"] = "1"
if os.environ.get("DIAG_ENC"): env["DIAG_ENC"] = "1"
if os.environ.get("DIAG_SUPREG"): env["DIAG_SUPREG"] = "1"
if os.environ.get("DIAG_DASH"): env["DIAG_DASH"] = os.environ["DIAG_DASH"]
if os.environ.get("DIAG_FORM"): env["DIAG_FORM"] = "1"
if os.environ.get("DIAG_DATAS"): env["DIAG_DATAS"] = "1"
if os.environ.get("DIAG_CICLO"): env["DIAG_CICLO"] = "1"
if os.environ.get("DIAG_FILTRO"): env["DIAG_FILTRO"] = os.environ["DIAG_FILTRO"]
if os.environ.get("EVENT_TOKEN"): env["EVENT_TOKEN"] = os.environ["EVENT_TOKEN"]
print(json.dumps({
  "source": {"content": base64.b64encode(open(out + "/fila-app.tgz","rb").read()).decode()},
  "runtime": "node20", "start": "cd /opt/app && node server.js", "port": 3000,
  "env": env, "dataDirs": ["/opt/data/state"], "healthPath": "/health",
  "displayName": "Registro de Visitas", "description": "Fila e registro de visitas comerciais da DLC (SPAs 1036 e 1032).",
  "changelog": os.environ.get("CHANGELOG", "Atualização do app"),
  **({"baseVersionId": os.environ["BASE_VERSION"]} if os.environ.get("BASE_VERSION") else {})}))
PY
curl -sS -m 900 -X POST "https://vibecode.bitrix24.com/v1/infra/servers/$SERVER_ID/deploy" \
  -H "X-Api-Key: ${DEPLOY_KEY:-$VIBE_APP_KEY}" -H "Content-Type: application/json" --data @"$OUT/fila-deploy.json"
