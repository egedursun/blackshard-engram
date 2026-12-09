#!/usr/bin/env bash
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="$ROOT/data"
export JAVA_HOME="$(ls -d "$D"/tools/jdk-*-jre)/Contents/Home"
export GNOMANCER_HOME="$D/gnomancer"
export PATH="$D/tools/bin:$PATH"
RUNS="$D/runs"
cd "$D"
mkdir -p "$RUNS"
INPUTS=(
  "a-23andme-v5:openhumans/person-a/chip-23andme-v5.txt"
  "a-ancestrydna:openhumans/person-a/chip-ancestrydna.txt"
  "b-23andme-v5:openhumans/person-b/chip-23andme-2018.txt"
  "c-23andme-v3:openhumans/person-c/chip-23andme-2016.txt"
  "c-23andme-v3-restored:openhumans/person-c/chip-23andme-2016.header-restored.txt"
  "corpas-23andme-v2:corpas/chip-23andme-v2.txt"
  "a-wgs:openhumans/person-a/wgs-30x-2.vcf"
  "b-wgs:openhumans/person-b/wgs-nebula.vcf.gz"
  "c-wgs:openhumans/person-c/wgs-giab-benchmark-grch38.vcf.gz"
  "corpas-wgs:corpas/wgs-grch38-snp.vcf.gz"
  "fmt-ftdna-2022:openhumans/formats/ftdna-2022.csv"
  "fmt-myheritage-2026:openhumans/formats/myheritage-2026.csv"
  "fmt-myheritage-2018:openhumans/formats/myheritage-2018-csv.csv"
  "fmt-myheritage-2026-vcf:openhumans/formats/myheritage-2026-vcf.vcf"
  "fmt-livingdna-fixture:formats/livingdna-snps-fixture.csv"
)
for item in "${INPUTS[@]}"; do
  name="${item%%:*}"
  file="${item#*:}"
  if [ -f "$RUNS/$name/summary.json" ]; then
    echo "== skip $name"
    continue
  fi
  echo "== start $name $(date +%T)"
  extra="--ancestry"
  case "$name" in fmt-*) extra="--no-ancestry" ;; esac
  /usr/bin/time -l "$D/venv/bin/gnomancer" "$D/$file" --out "$RUNS/$name" $extra > "$RUNS/$name.log" 2> "$RUNS/$name.time"
  code=$?
  secs=$(awk '/real/{print $1; exit}' "$RUNS/$name.time")
  rss=$(awk '/maximum resident set size/{printf "%.0f", $1/1048576}' "$RUNS/$name.time")
  echo "== done $name exit=$code ${secs}s ${rss}MB"
done
echo "== all done"
