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
# Small U2-Net (salient subject segmentation) and YuNet (photo landmarks).
fetch_model(){
  if [[ ! -s "$base/$1.onnx" ]]; then
    curl -fsSL --retry 3 "$2" -o "$base/$1.tmp"
    echo "$3  $base/$1.tmp" | sha256sum -c -
    mv "$base/$1.tmp" "$base/$1.onnx"
  fi
}
fetch_model segment https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8
fetch_model photo https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx 8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4
