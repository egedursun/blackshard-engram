#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

AMPIXA_REPO="https://github.com/Ampixa/talkinghead.git"
AMPIXA_COMMIT="973b8d41c6bdc8f464608cd76da53d8da4c2dbbe"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/talk"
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

fetch "$AMPIXA_REPO" "$AMPIXA_COMMIT" "$WORK/ampixa"
"$PYTHON" -I "$ROOT/native/talk-engine/prepare.py" "$WORK/ampixa" "$ROOT/src-tauri/resources/talk-engine"
echo "Ready: src-tauri/resources/talk-engine"
