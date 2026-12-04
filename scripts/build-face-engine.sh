#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

LAM_REPO="https://github.com/aigc3d/LAM.git"
LAM_COMMIT="339573649dd93df4cba8093a964e85a80d1b61f3"
A2E_REPO="https://github.com/aigc3d/LAM_Audio2Expression.git"
A2E_COMMIT="02a703c3ea7d8e360eb43098eca85ee98a083529"
UV_VERSION="${UV_VERSION:-0.13.6}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/face"
TRIPLE="${FACE_TARGET:-$(rustc -vV | sed -n 's/^host: //p')}"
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

fetch "$LAM_REPO" "$LAM_COMMIT" "$WORK/lam"
fetch "$A2E_REPO" "$A2E_COMMIT" "$WORK/a2e"
"$PYTHON" -I "$ROOT/native/face-engine/prepare.py" "$WORK/lam" "$WORK/a2e" "$ROOT/src-tauri/resources/face-engine"

EXT=""
case "$TRIPLE" in
  *windows*) ARCHIVE="uv-$TRIPLE.zip"; EXT=".exe" ;;
  *) ARCHIVE="uv-$TRIPLE.tar.gz" ;;
esac
mkdir -p "$ROOT/src-tauri/binaries" "$WORK/uv"
curl -sSfL "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/$ARCHIVE" -o "$WORK/uv/$ARCHIVE"
curl -sSfL "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/$ARCHIVE.sha256" -o "$WORK/uv/$ARCHIVE.sha256"
EXPECTED="$(cut -d' ' -f1 "$WORK/uv/$ARCHIVE.sha256")"
ACTUAL="$("$PYTHON" -c "import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest())" "$WORK/uv/$ARCHIVE")"
if [ "$EXPECTED" != "$ACTUAL" ]; then
  echo "uv archive checksum mismatch" >&2
  exit 1
fi
rm -rf "$WORK/uv/out" && mkdir -p "$WORK/uv/out"
case "$ARCHIVE" in
  *.zip) "$PYTHON" -c "import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$WORK/uv/$ARCHIVE" "$WORK/uv/out" ;;
  *) tar -xzf "$WORK/uv/$ARCHIVE" -C "$WORK/uv/out" ;;
esac
UV_BIN="$(find "$WORK/uv/out" -type f -name "uv$EXT" | head -n 1)"
cp "$UV_BIN" "$ROOT/src-tauri/binaries/uv-$TRIPLE$EXT"
chmod 755 "$ROOT/src-tauri/binaries/uv-$TRIPLE$EXT" 2>/dev/null || true
echo "Ready: src-tauri/resources/face-engine and src-tauri/binaries/uv-$TRIPLE$EXT"
