#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

YOLOMT_REPO="https://github.com/NessimBenA/YoloMT.git"
YOLOMT_COMMIT="87ddcb6aa51f5b48dca2a6e8c4225b1912b6a48f"
LIGHTHOUSE_REPO="https://github.com/line/lighthouse.git"
LIGHTHOUSE_COMMIT="9b04316efe436d0cd4082e565e22b75f5f8bdb98"
CLIP_REPO="https://github.com/openai/CLIP.git"
CLIP_COMMIT="d05afc436d78f1c48dc0dbf8e5980a9d471f35f6"
CLAP_REPO="https://github.com/microsoft/CLAP.git"
CLAP_COMMIT="e8a6467b87cd85716e20c6a008126150d9740be0"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/perception"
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

fetch "$YOLOMT_REPO" "$YOLOMT_COMMIT" "$WORK/yolomt"
fetch "$LIGHTHOUSE_REPO" "$LIGHTHOUSE_COMMIT" "$WORK/lighthouse"
fetch "$CLIP_REPO" "$CLIP_COMMIT" "$WORK/clip"
fetch "$CLAP_REPO" "$CLAP_COMMIT" "$WORK/clap"
"$PYTHON" -I "$ROOT/native/perception-engine/prepare.py" "$WORK" "$ROOT/src-tauri/resources/perception-engine"
echo "Ready: src-tauri/resources/perception-engine"
