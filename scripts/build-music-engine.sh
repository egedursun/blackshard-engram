#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

ACE_REPO="https://github.com/ace-step/ACE-Step-1.5.git"
ACE_COMMIT="ca1e85fe9430179831e6bc6be790c332190a3866"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/music"
PYTHON=""
for candidate in python3 python py; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c "import sys; sys.exit(sys.version_info < (3, 9))" >/dev/null 2>&1; then
    PYTHON="$(command -v "$candidate")"
    break
  fi
done
if [ -z "$PYTHON" ]; then
  echo "Python 3.9 or newer is required." >&2
  exit 1
fi
mkdir -p "$WORK"

fetch() {
  local repo="$1" commit="$2" dir="$3"
  if [ ! -d "$dir/.git" ]; then
    mkdir -p "$dir"
    git -C "$dir" init --quiet
    git -C "$dir" remote add origin "$repo"
  fi
  if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" != "$commit" ]; then
    git -C "$dir" fetch --quiet --depth 1 origin "$commit"
    git -C "$dir" checkout --quiet FETCH_HEAD
  fi
}

fetch "$ACE_REPO" "$ACE_COMMIT" "$WORK/ace-step"
"$PYTHON" -I "$ROOT/native/music-engine/prepare.py" "$WORK/ace-step" "$ROOT/src-tauri/resources/music-engine"
echo "Ready: src-tauri/resources/music-engine"
