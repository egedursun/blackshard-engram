#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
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
"$PYTHON" -I "$ROOT/native/image-engine/prepare.py" "$ROOT/src-tauri/resources/image-engine"
echo "Ready: src-tauri/resources/image-engine"
