#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="$ROOT/data"
mkdir -p "$D/tools/bin"
cd "$D/tools"
if ! ls -d jdk-*-jre >/dev/null 2>&1; then
  curl -sL -o jre.tar.gz "https://api.adoptium.net/v3/binary/latest/21/ga/mac/aarch64/jre/hotspot/normal/eclipse"
  tar xzf jre.tar.gz
  rm jre.tar.gz
fi
uv python install 3.11
ln -sf "$(uv python find 3.11)" "$D/tools/bin/python3.11"
cd "$D"
[ -d venv ] || uv venv -q --python 3.12 venv
VIRTUAL_ENV="$D/venv" uv pip install "gnomancer @ git+https://github.com/codebase/gnomancer@a13e79aa4587f16b424e617cc602188f0ac685e3"
export JAVA_HOME="$(ls -d "$D"/tools/jdk-*-jre)/Contents/Home"
export GNOMANCER_HOME="$D/gnomancer"
export PATH="$D/tools/bin:$PATH"
"$D/venv/bin/python" -c "
import gnomancer.setup_cmd as s
install = s._pip_install
s._pip_install = lambda spec: None if 'yhaplo' in spec else install(spec)
raise SystemExit(s.run([]))
"
