#!/usr/bin/env bash
set -euo pipefail

export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false

AUDIO8_REPO="https://github.com/Edge0-AI/Audio8_TTS.git"
AUDIO8_COMMIT="0f8c4fade0cb14e38fbf737d0488553f16a0d658"
LLAMA_REPO="https://github.com/ggml-org/llama.cpp.git"
LLAMA_COMMIT="d854d98bae598388ecea1ed84396587e5edc326d"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/audio8"
TRIPLE="${AUDIO8_TARGET:-$(rustc -vV | sed -n 's/^host: //p')}"
JOBS="${AUDIO8_JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}"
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

if [ ! -d "$WORK/audio8/.git" ]; then
  git clone --quiet "$AUDIO8_REPO" "$WORK/audio8"
fi
git -C "$WORK/audio8" fetch --quiet origin "$AUDIO8_COMMIT" || true
git -C "$WORK/audio8" checkout --quiet "$AUDIO8_COMMIT"

if [ ! -d "$WORK/llama.cpp/.git" ]; then
  mkdir -p "$WORK/llama.cpp"
  git -C "$WORK/llama.cpp" init --quiet
  git -C "$WORK/llama.cpp" remote add origin "$LLAMA_REPO"
fi
if [ "$(git -C "$WORK/llama.cpp" rev-parse HEAD 2>/dev/null || true)" != "$LLAMA_COMMIT" ]; then
  git -C "$WORK/llama.cpp" fetch --quiet --depth 1 origin "$LLAMA_COMMIT"
  git -C "$WORK/llama.cpp" checkout --quiet FETCH_HEAD
fi

git -C "$WORK/llama.cpp" checkout --quiet -- .
git -C "$WORK/llama.cpp" clean -fdq
"$PYTHON" -I "$WORK/audio8/llama_cpp/prepare.py" --source "$WORK/llama.cpp"

"$PYTHON" -I "$ROOT/native/audio8-worker/integrate.py" "$WORK/llama.cpp" "$ROOT/native/audio8-worker"

PLATFORM_FLAGS=()
case "$TRIPLE" in
  *apple-darwin)
    ARCH="${TRIPLE%%-*}"
    [ "$ARCH" = "aarch64" ] && ARCH="arm64"
    PLATFORM_FLAGS+=(-DCMAKE_OSX_ARCHITECTURES="$ARCH" -DCMAKE_OSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-13.4}" -DGGML_ACCELERATE=ON)
    if [ "$ARCH" = "arm64" ]; then
      PLATFORM_FLAGS+=(-DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON)
    fi
    ;;
  *windows-msvc)
    PLATFORM_FLAGS+=(-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded)
    ;;
esac

BUILD="$WORK/build-$TRIPLE"
cmake -S "$WORK/llama.cpp" -B "$BUILD" \
  -C "$WORK/audio8/llama_cpp/cmake/common.cmake" \
  -DBUILD_SHARED_LIBS=OFF \
  -DLLAMA_BUILD_SERVER=OFF \
  -DAUDIO8_BUILD_SERVER=OFF \
  "${PLATFORM_FLAGS[@]}"
cmake --build "$BUILD" --config Release --parallel "$JOBS" --target audio8-worker

EXT=""
case "$TRIPLE" in *windows*) EXT=".exe" ;; esac
SOURCE="$(find "$BUILD" -type f -name "audio8-worker$EXT" | head -n 1)"
if [ -z "$SOURCE" ]; then
  echo "audio8-worker was built but could not be found." >&2
  exit 1
fi

mkdir -p "$ROOT/src-tauri/binaries"
cp "$SOURCE" "$ROOT/src-tauri/binaries/audio8-worker-$TRIPLE$EXT"
chmod 755 "$ROOT/src-tauri/binaries/audio8-worker-$TRIPLE$EXT" 2>/dev/null || true
echo "Ready: src-tauri/binaries/audio8-worker-$TRIPLE$EXT"
