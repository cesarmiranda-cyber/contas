#!/usr/bin/env bash
# Vigia os diários dos fluxos: uma linha por novo evento (início, resultado, erro); sai depois de ~8,5 min.
cd /root/.claude/projects/-home-user-contas/4d8770eb-a45b-513f-ad54-2aaf86e54f2c/subagents/workflows/ || exit 1
declare -A n0
for r in "$@"; do n0[$r]=$(wc -l < $r/journal.jsonl 2>/dev/null || echo 0); done
i=0
while [ $i -lt ${N:-34} ]; do
  for r in "$@"; do
    n=$(wc -l < $r/journal.jsonl 2>/dev/null || echo 0)
    if [ "$n" != "${n0[$r]}" ]; then
      tail -n $((n - ${n0[$r]})) $r/journal.jsonl | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const l of s.trim().split("\n")){try{const e=JSON.parse(l);console.log(process.argv[1]+": "+(e.type||"")+" "+(e.label||"")+" "+(e.error?("ERRO "+String(e.error).slice(0,160)):"")+(e.result?(" "+JSON.stringify(e.result).slice(0,140)):""))}catch(x){}}})' $r
      n0[$r]=$n
    fi
  done
  i=$((i+1)); sleep 15
done
echo "verificação periódica $(date -u +%H:%M)"
