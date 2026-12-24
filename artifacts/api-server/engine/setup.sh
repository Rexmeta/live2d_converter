#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
base=$PWD/../../.cache/puppet
mkdir -p "$base"
if [[ ! -d $base/testlibs/onnxruntime || ! -d $base/testlibs/cv2 ]]; then
  pip install --target "$base/testlibs" -r engine/requirements.txt
fi
# deepghs/anime_face_detection v1.4 nano (MIT), local inference only.
if [[ ! -s $base/face.onnx ]]; then
  curl --retry 3 -fsSL https://huggingface.co/deepghs/anime_face_detection/resolve/784dc4c0bb692351ddcdbe6131a050b17d3025d5/face_detect_v1.4_n/model.onnx -o "$base/face.tmp"
  echo "fd860b650a4377046842c3cd80d01b0b408bdfbdb4acee5759630f82c6ef04a9  $base/face.tmp" | sha256sum -c -
  mv "$base/face.tmp" "$base/face.onnx"
fi
