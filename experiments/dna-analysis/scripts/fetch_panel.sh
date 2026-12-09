#!/usr/bin/env bash
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="$ROOT/data/imputation"
BASE="https://bochet.gcc.biostat.washington.edu/beagle/1000_Genomes_phase3_v5a/b37.bref3"
mkdir -p "$D"
cd "$D"
fetch() {
  local c=$1
  [ -f "chr$c.bref3" ] && return
  curl -s --retry 3 -C - -o "chr$c.bref3.partial" "$BASE/chr$c.1kg.phase3.v5a.b37.bref3" && mv "chr$c.bref3.partial" "chr$c.bref3"
  echo "chr$c $(stat -f %z "chr$c.bref3" 2>/dev/null || stat -c %s "chr$c.bref3") $(date +%T)"
}
echo "start $(date +%T)"
for c in $(seq 1 22); do
  fetch "$c" &
  if [ $((c % 6)) -eq 0 ]; then
    wait
  fi
done
wait
echo "done $(date +%T)"
