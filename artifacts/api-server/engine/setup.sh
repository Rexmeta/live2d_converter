#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
base=$PWD/../../.cache/puppet
mkdir -p "$base"
if [[ ! -x $base/ps2/bin/psd2live-headless ]]; then
  curl -fsSL https://github.com/tsunehimatoi/psd2live/releases/download/v4.0.0/PSD2Live-4.0.0-linux-x64-headless.tar.gz -o "$base/engine.tar.gz"
  echo "cd3700c9dc968aef66029e34d5d0cc1989e042fd9124bbad5b4ee2820d4dada1  $base/engine.tar.gz" | sha256sum -c -
  mkdir -p "$base/ps2"
  tar -xzf "$base/engine.tar.gz" -C "$base/ps2" --strip-components=1
fi
if [[ ! -d $base/testlibs/psd_tools ]]; then
  pip install --target "$base/testlibs" pillow==13.0.0 psd-tools==1.28.0 numpy==2.5.5
fi
if [[ ! -f $base/view.js || ! -f $base/mochi.mjs ]]; then
  mkdir -p "$base/mochi"
  curl -fsSL https://codeload.github.com/waifucave/Mochi2D/tar.gz/c9076b1e1454332750061774a80dccf999231264 | tar -xz -C "$base/mochi" --strip-components=1
  export NODE_PATH=$PWD/node_modules
  node_modules/.bin/esbuild "$base/mochi/src/lib/node.ts" --bundle --platform=node --format=esm --outfile="$base/mochi.mjs" --external:playwright
  node_modules/.bin/esbuild "$base/mochi/src/lib/index.ts" --bundle --minify --format=iife --global-name=Mochi --outfile="$base/view.js"
fi
