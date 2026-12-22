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
if [[ ! -d $base/testlibs/onnxruntime || ! -d $base/testlibs/cv2 || ! -d $base/testlibs/psd_tools ]]; then
  pip install --target "$base/testlibs" -r engine/requirements.txt
fi
# deepghs/anime_face_detection v1.4 nano (MIT), local inference only.
if [[ ! -s $base/face.onnx ]]; then
  curl --retry 3 -fsSL https://huggingface.co/deepghs/anime_face_detection/resolve/784dc4c0bb692351ddcdbe6131a050b17d3025d5/face_detect_v1.4_n/model.onnx -o "$base/face.tmp"
  echo "fd860b650a4377046842c3cd80d01b0b408bdfbdb4acee5759630f82c6ef04a9  $base/face.tmp" | sha256sum -c -
  mv "$base/face.tmp" "$base/face.onnx"
fi
if [[ ! -f $base/view.js || ! -f $base/mochi.mjs ]]; then
  mkdir -p "$base/mochi"
  curl -fsSL https://codeload.github.com/waifucave/Mochi2D/tar.gz/c9076b1e1454332750061774a80dccf999231264 | tar -xz -C "$base/mochi" --strip-components=1
  export NODE_PATH=$PWD/node_modules
  node_modules/.bin/esbuild "$base/mochi/src/lib/node.ts" --bundle --platform=node --format=esm --outfile="$base/mochi.mjs" --external:playwright
  node_modules/.bin/esbuild "$base/mochi/src/lib/index.ts" --bundle --minify --format=iife --global-name=Mochi --outfile="$base/view.js"
fi
