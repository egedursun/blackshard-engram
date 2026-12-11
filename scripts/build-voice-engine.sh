#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

VOXCPM_REPO="https://github.com/OpenBMB/VoxCPM.git"
VOXCPM_COMMIT="19b6bf7590025418821a86dcb817504e0ad7e5df"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/voice"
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

fetch "$VOXCPM_REPO" "$VOXCPM_COMMIT" "$WORK/voxcpm"
"$PYTHON" -I "$ROOT/native/voice-engine/prepare.py" "$WORK/voxcpm" "$ROOT/src-tauri/resources/voice-engine"
echo "Ready: src-tauri/resources/voice-engine"
