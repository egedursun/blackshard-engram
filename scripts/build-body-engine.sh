#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

SAM_REPO="https://github.com/facebookresearch/sam-3d-body.git"
SAM_COMMIT="b5c765a0d89d789985e186d396315e7590887b94"
DINO_REPO="https://github.com/facebookresearch/dinov3.git"
DINO_COMMIT="6876159a11b4df116f30f667f8c9888617df0751"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/body"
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

fetch "$SAM_REPO" "$SAM_COMMIT" "$WORK/sam-3d-body"
fetch "$DINO_REPO" "$DINO_COMMIT" "$WORK/dinov3"
"$PYTHON" -I "$ROOT/native/body-engine/prepare.py" "$WORK/sam-3d-body" "$WORK/dinov3" "$ROOT/src-tauri/resources/body-engine"
echo "Ready: src-tauri/resources/body-engine"
