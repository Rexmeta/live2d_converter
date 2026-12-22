#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../../../.."
engine=$PWD/artifacts/api-server/engine
export PYTHONPATH="$PWD/.cache/puppet/testlibs:$engine"
export JAVA_TOOL_OPTIONS=-Xmx768m
python3 "$engine/redraw/assemble.py"
cd generated-artifacts/redraw
python3 - <<'PY'
from compile_psd import compile_psd
from pathlib import Path
model,card=compile_psd(dict(name='Iru',description=''))
Path('Iru-redrawn-Live2D.zip').write_bytes(model)
Path('Iru-redrawn-AIRI.zip').write_bytes(card)
PY
node "$engine/verify.mjs" Iru-redrawn-AIRI.zip
