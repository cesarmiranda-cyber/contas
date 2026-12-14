#!/usr/bin/env bash
# Refaz as imagens do anexo do relatório: uma por página do PDF, no modo de exemplo, com a persona da página.
# PNG em 1500 px de largura; JPEG recortado nos primeiros 2200 px de altura e reduzido para 1100 px de largura.
set -u
RASC=/tmp/claude-0/s/111833730562/scratchpad
DEST=$RASC/relatorio-img
APP=/home/user/contas/dexsata
mkdir -p "$DEST"
cd "$APP" || exit 1
TELAS=(
  "p11 905 #prazos" "p12 905 #prazo/1" "p13 905 #pasta/1001" "p14 902 #publicacoes" "p15 903 #anuencias"
  "p16 903 #cadastro" "p17 906 #funil" "p18 906 #followup" "p19 907 #trabalhista/1002" "p20 904 #acordos"
  "p21 901 #executiva" "p22 904 #dre" "p23 904 #faturas" "p24a 903 #ia" "p24b 906 #simulacao" "p25 901 #perfis"
)
falhas=0
for t in "${TELAS[@]}"; do
  set -- $t
  if node crm/testes/navegador.js --persona "$2" --rota "$3" --saida "$DEST/$1.png" --largura 1500 2> "$DEST/$1.err" > /dev/null; then
    python3 - "$DEST/$1.png" "$DEST/$1.jpg" <<'EOF'
import sys
from PIL import Image
a = Image.open(sys.argv[1]).convert('RGB')
a = a.crop((0, 0, a.width, min(a.height, 2200)))
a = a.resize((1100, round(a.height * 1100 / a.width)), Image.LANCZOS)
a.save(sys.argv[2], quality=82, optimize=True)
EOF
    echo "$1 ok ($2 $3)"
  else
    falhas=$((falhas + 1)); echo "$1 FALHOU ($2 $3): $(grep -v ExperimentalWarning "$DEST/$1.err" | grep -v trace-warnings | tail -2 | tr '\n' ' ')"
  fi
done
echo "imagens: ${#TELAS[@]} pedidas, $falhas falhas"
