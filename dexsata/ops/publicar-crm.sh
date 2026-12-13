#!/usr/bin/env bash
# Publica o pacote crm-v2.tgz no servidor do CRM DEXSATA (Vibe). Não toca na política de acesso.
# O ambiente vai inteiro a cada publicação (o Vibe não guarda o anterior). Segredos só passam por arquivo 600 apagado no fim.
# Uso: bash pacote-crm.sh && node ver-pacote.js && bash publicar-crm.sh
set -euo pipefail
S=/tmp/claude-0/s/111833730562/scratchpad
SID=20dbb492-d50f-4001-87cc-0b887a95f460
umask 077
python3 - <<'E'
import json, base64, re, os
S = '/tmp/claude-0/s/111833730562/scratchpad/'
k = re.search(r'^VIBE_APP_KEY=(.+)$', open('/home/user/contas/dexsata/crm/.env').read(), re.M).group(1).strip()
wh = open(S + 'wh').read().strip()
assert re.match(r'^https://[a-z0-9.-]+/rest/\d+/[A-Za-z0-9]+/$', wh), 'endereço do webhook fora do formato esperado'
body = {
    'source': {'content': base64.b64encode(open(S + 'crm-v2.tgz', 'rb').read()).decode()},
    'runtime': 'node24', 'start': 'node /opt/app/crm/server.js', 'port': 3000,
    'env': {'VIBE_APP_KEY': k, 'DX_BITRIX_WEBHOOK': wh, 'DX_DATA_DIR': '/opt/data/dexsata', 'NODE_ENV': 'production', 'TZ': 'UTC'},
    'dataDirs': ['/opt/data/dexsata'], 'healthPath': '/saude',
}
fd = os.open(S + 'deploy_crm.json', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
os.write(fd, json.dumps(body).encode()); os.close(fd)
E
curl -sS --max-time 600 -X POST "https://vibecode.bitrix24.com/v1/infra/servers/$SID/deploy" -H @"$S/k_crm" -H 'Content-Type: application/json' -d @"$S/deploy_crm.json" -o "$S/deploy_crm2.json" -w 'HTTP %{http_code}\n' || true
rm -f "$S/deploy_crm.json"
chmod 600 "$S/deploy_crm2.json" 2>/dev/null || true
python3 - <<'E'
import json
d = json.load(open('/tmp/claude-0/s/111833730562/scratchpad/deploy_crm2.json'))
x = d.get('data', {}) or {}
print('sucesso:', d.get('success'), '· estado:', x.get('status'), '· versão guardada:', (x.get('source') or {}).get('savedVersionId'), '· reversão:', (x.get('rollback') or {}).get('status'))
ruins = [(s.get('step'), s.get('status'), (s.get('stdout') or s.get('error') or '')[:300]) for s in x.get('steps', []) if s.get('status') != 'ok']
if ruins: print('passos com problema:', ruins)
if d.get('error'): print('erro:', json.dumps(d.get('error'), ensure_ascii=False)[:600])
for w in d.get('warnings', []): print(' aviso:', w[:150])
E
curl -sS -H @"$S/k_crm" "https://vibecode.bitrix24.com/v1/infra/servers/$SID" | python3 -c "import json,sys;d=json.load(sys.stdin)['data'];print({k:d.get(k) for k in ('status','accessPolicy','appUrl','sleepAfterMinutes')})"
