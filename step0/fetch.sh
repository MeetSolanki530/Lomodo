#!/bin/bash
# Resumable segmented download: fetch.sh <url> <file> <total bytes> <segments>
# Keeps the existing prefix of <file>; safe to re-run after an interruption.
set -u
url=$1 out=$2 total=$3 n=$4
[ -f "$out.base" ] || stat -c %s "$out" > "$out.base"
base=$(cat "$out.base"); step=$(( (total-base+n-1)/n ))
seg(){ local i=$1 s=$((base+$1*step)) e p="$out.part$1" have want try
  e=$((s+step-1)); [ $e -ge $total ] && e=$((total-1)); want=$((e-s+1)); touch "$p"
  for try in $(seq 1 60); do
    have=$(stat -c %s "$p"); [ "$have" -ge "$want" ] && break
    curl -sS -L --fail --connect-timeout 20 --speed-limit 2000 --speed-time 30 -A step0-check -r $((s+have))-$e "$url" >> "$p" || sleep 3
  done
  [ "$(stat -c %s "$p")" = "$want" ]; }
pids=(); for i in $(seq 0 $((n-1))); do seg $i & pids+=($!); done
ok=0; for p in "${pids[@]}"; do wait $p || ok=1; done
[ $ok = 0 ] || { echo "incomplete: $out (re-run to resume)"; exit 1; }
truncate -s "$base" "$out"
for i in $(seq 0 $((n-1))); do cat "$out.part$i" >> "$out"; done
[ "$(stat -c %s "$out")" = "$total" ] || { echo "size mismatch: $out"; exit 1; }
grep " $out\$" model.sha256 | sha256sum -c && rm -f "$out".part* "$out.base"
