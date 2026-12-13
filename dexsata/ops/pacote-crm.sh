#!/usr/bin/env bash
# Monta o pacote de publicação do CRM DEXSATA (sem testes, sem .env, sem banco) e mostra o que foi dentro.
# Uso: bash pacote-crm.sh            → gera crm-v2.tgz na pasta de rascunho
set -euo pipefail
S=/tmp/claude-0/s/111833730562/scratchpad
R="${FONTE:-/home/user/contas/dexsata}"
P="$S/pacote-crm"
rm -rf "$P"
mkdir -p "$P/lib" "$P/bitrix"
cp "$R/lib/regras.js" "$P/lib/"
cp "$R/bitrix/ids.json" "$R/bitrix/etapas.json" "$R/bitrix/campos.json" "$P/bitrix/"
( cd "$R" && tar cf - \
    --exclude='crm/testes' --exclude='crm/.env' --exclude='crm/.env.*' --exclude='crm/ARQUITETURA.md' \
    --exclude='*.db' --exclude='*.db-*' --exclude='*.tgz' --exclude='node_modules' --exclude='*.png' crm ) | ( cd "$P" && tar xf - )
# Entrega em etapas: SO_MODULOS="ia executiva perfis" deixa no pacote só esses módulos (rotas, tela e dados de exemplo).
if [ -n "${SO_MODULOS:-}" ]; then
  for pasta in "$P/crm/modulos" "$P/crm/public/telas" "$P/crm/demo"; do
    [ -d "$pasta" ] || continue
    for f in "$pasta"/*.js; do
      [ -e "$f" ] || continue
      n=$(basename "$f" .js); manter=0
      for m in $SO_MODULOS; do [ "$m" = "$n" ] && manter=1; done
      [ $manter = 1 ] || rm -f "$f"
    done
  done
  echo "pacote parcial: só os módulos $SO_MODULOS"
fi
# Nada de segredo dentro do pacote: endereço de webhook com segredo, chave do Vibe ou arquivo .env.
if grep -rIlE '/rest/[0-9]+/[A-Za-z0-9]{12,}/|vibe_(api|app)_[A-Za-z0-9]{20,}' "$P" ; then echo 'ATENÇÃO: há algo com cara de segredo no pacote (arquivos acima).' >&2; exit 2; fi
if find "$P" -name '.env*' | grep -q . ; then echo 'ATENÇÃO: há .env no pacote.' >&2; exit 2; fi
( cd "$P" && tar czf "$S/crm-v2.tgz" lib bitrix crm )
echo "pacote: $S/crm-v2.tgz  $(stat -c %s "$S/crm-v2.tgz") bytes  $(tar tzf "$S/crm-v2.tgz" | grep -vc '/$') arquivos  sha256 $(sha256sum "$S/crm-v2.tgz" | cut -c1-16)…"
tar tzf "$S/crm-v2.tgz" | grep -v '/$' | sed 's/^/  /'
