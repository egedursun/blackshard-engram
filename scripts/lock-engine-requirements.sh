#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UV="${UV:-$(command -v uv || true)}"
if [ -z "$UV" ]; then
  UV="$(ls "$ROOT"/src-tauri/binaries/uv-* 2>/dev/null | head -n 1)"
fi
if [ -z "$UV" ]; then
  echo "uv not found; install it or run scripts/build-face-engine.sh first" >&2
  exit 1
fi

for pair in body:3.11 dna:3.12 face:3.10 image:3.12 music:3.12 perception:3.12 talk:3.11 voice:3.12; do
  engine="${pair%%:*}"
  python="${pair##*:}"
  dir="$ROOT/native/$engine-engine"
  for kind in requirements requirements-cuda; do
    [ -f "$dir/$kind.txt" ] || continue
    (cd "$dir" && UV_NO_CONFIG=1 "$UV" pip compile "$kind.txt" --universal --python-version "$python" \
      --index-strategy unsafe-best-match --generate-hashes --emit-index-url --no-header --quiet -o "$kind.lock")
    sed -i.bak -e '/^--index-url https:\/\/pypi.org\/simple$/d' -e '/./,$!d' "$dir/$kind.lock"
    rm -f "$dir/$kind.lock.bak"
    echo "locked $engine-engine/$kind.txt"
  done
done
