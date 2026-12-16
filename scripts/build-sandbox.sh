#!/usr/bin/env bash
set -euo pipefail

BWRAP_VERSION="0.11.0"
BWRAP_SHA256="988fd6b232dafa04b8b8198723efeaccdb3c6aa9c1c7936219d5791a8b7a8646"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TRIPLE="${SANDBOX_TARGET:-$(rustc -vV | sed -n 's/^host: //p')}"
case "$TRIPLE" in
  *linux*) ;;
  *windows*)
    OUT="$ROOT/src-tauri/binaries"
    mkdir -p "$OUT"
    RUSTFLAGS="-C target-feature=+crt-static" cargo build --release --locked --manifest-path "$ROOT/crates/winbox/Cargo.toml" --target "$TRIPLE"
    cp "$ROOT/crates/winbox/target/$TRIPLE/release/blackshard-winbox.exe" "$OUT/blackshard-winbox-$TRIPLE.exe"
    echo "Bundled the Windows workspace sandbox helper for $TRIPLE."
    exit 0
    ;;
  *) echo "The workspace sandbox helpers are bundled only on Linux and Windows; nothing to do for $TRIPLE."; exit 0 ;;
esac

WORK="$ROOT/.build/sandbox"
OUT="$ROOT/src-tauri/binaries"
mkdir -p "$WORK" "$OUT"

ARCHIVE="bubblewrap-$BWRAP_VERSION.tar.xz"
if [ ! -f "$WORK/$ARCHIVE" ]; then
  curl -sSfL "https://github.com/containers/bubblewrap/releases/download/v$BWRAP_VERSION/$ARCHIVE" -o "$WORK/$ARCHIVE.part"
  mv "$WORK/$ARCHIVE.part" "$WORK/$ARCHIVE"
fi
ACTUAL="$(sha256sum "$WORK/$ARCHIVE" | cut -d' ' -f1)"
if [ "$ACTUAL" != "$BWRAP_SHA256" ]; then
  echo "bubblewrap archive checksum mismatch: $ACTUAL" >&2
  rm -f "$WORK/$ARCHIVE"
  exit 1
fi

rm -rf "$WORK/src"
mkdir -p "$WORK/src"
tar -xJf "$WORK/$ARCHIVE" -C "$WORK/src"
(
  cd "$WORK/src/bubblewrap-$BWRAP_VERSION"
  LDFLAGS="-static" meson setup build --prefer-static --default-library=static -Dselinux=disabled -Dman=disabled -Dtests=false -Dbash_completion=disabled -Dzsh_completion=disabled -Drequire_userns=false
  ninja -C build bwrap
)
install -m 755 "$WORK/src/bubblewrap-$BWRAP_VERSION/build/bwrap" "$OUT/blackshard-bwrap-$TRIPLE"

RUSTFLAGS="-C target-feature=+crt-static" cargo build --release --locked --manifest-path "$ROOT/crates/relay/Cargo.toml" --target "$TRIPLE"
install -m 755 "$ROOT/crates/relay/target/$TRIPLE/release/blackshard-relay" "$OUT/blackshard-relay-$TRIPLE"

"$OUT/blackshard-bwrap-$TRIPLE" --version
echo "Bundled bubblewrap $BWRAP_VERSION and the relay for $TRIPLE."
