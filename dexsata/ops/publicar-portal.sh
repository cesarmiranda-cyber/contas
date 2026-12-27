#!/usr/bin/env bash
# Publica portal-0.3.0.tgz no servidor do Portal do Parceiro (Vibe). Não toca na política de acesso. Segredos só em arquivo 600 apagado no fim.
set -euo pipefail
S=/tmp/claude-0/s/111833730562/scratchpad
SID=b8f84cf5-2bf2-4a17-9da2-0f7614903f06
umask 077
python3 - <<'E'
import json, base64, re, os
S = '/tmp/claude-0/s/111833730562/scratchpad/'
env = open('/home/user/contas/dexsata/portal/.env').read()
tok = re.search(r'^DX_INTERNO_TOKEN=(.+)$', env, re.M).group(1).strip()
chave = re.search(r'^DX_PORTAL_CHAVE=(.{32,})$', env, re.M).group(1).strip()  # cifra os dois passos: trocar obriga todos a reativar
wh = open(S + 'wh').read().strip()
assert re.match(r'^https://[a-z0-9.-]+/rest/\d+/[A-Za-z0-9]+/?$', wh)
body = {'source': {'content': base64.b64encode(open(S + 'portal-0.3.0.tgz', 'rb').read()).decode()},
  'runtime': 'node24', 'start': 'node /opt/app/portal/server.js', 'port': 3000,
  'env': {'DX_BITRIX_WEBHOOK': wh, 'DX_INTERNO_TOKEN': tok, 'DX_PORTAL_CHAVE': chave, 'DX_DB': '/opt/data/dexsata-portal/portal.db', 'NODE_ENV': 'production'},
  'dataDirs': ['/opt/data/dexsata-portal'], 'healthPath': '/saude'}
fd = os.open(S + 'deploy_portal.json', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600); os.write(fd, json.dumps(body).encode()); os.close(fd)
E
curl -sS --max-time 600 -X POST "https://vibecode.bitrix24.com/v1/infra/servers/$SID/deploy" -H @"$S/k_portal" -H 'Content-Type: application/json' -d @"$S/deploy_portal.json" -o "$S/deploy_p.json" -w 'HTTP %{http_code}\n' || true
rm -f "$S/deploy_portal.json"
python3 - <<'E'
import json
d = json.load(open('/tmp/claude-0/s/111833730562/scratchpad/deploy_p.json')); x = d.get('data', {}) or {}
print('sucesso:', d.get('success'), '· estado:', x.get('status'), '· reversão:', (x.get('rollback') or {}).get('status'))
print('passos com problema:', [(s.get('step'), s.get('status'), (s.get('stdout') or s.get('error') or '')[:300]) for s in x.get('steps', []) if s.get('status') != 'ok'])
if d.get('error'): print('erro:', json.dumps(d.get('error'), ensure_ascii=False)[:600])
E
