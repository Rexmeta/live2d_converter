"""Estimate the source pose in image space. The rig uses canonical coordinates."""

import cv2 as cv
import numpy as np
import onnxruntime as ort
from portrait import face_box

CENTER = np.array([300.0, 242.0])
FRAME = (600, 760)
HELP = "얼굴을 정면에 가깝게, 두 눈과 입이 보이게 잘라 주세요. 가려진 부위는 AI 보완을 선택할 수 있습니다."


def infer(root, name, image):
    path = root / (name + ".onnx")
    if not path.is_file():
        raise ValueError(
            "로컬 분석 모델을 준비하지 못했습니다. 서버에서 engine/setup.sh를 실행해 주세요."
        )
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(
        str(path), options, providers=["CPUExecutionProvider"]
    )
    return session.run(
        None,
        {"image": np.ascontiguousarray(image.transpose(2, 0, 1)[None], np.float32)},
    )[0][0]


def white(rgba):
    alpha = rgba[:, :, 3:4].astype(np.float32) / 255
    return rgba[:, :, :3].astype(np.float32) / 255 * alpha + (1 - alpha)


def analyze(im, root):
    box = face_box(im, root)
    if not box or box[2] < 58:
        raise ValueError(HELP)
    cx, cy, w, h, score = map(float, box)
    frame = np.array(im)
    size = max(w, h) * 1.25
    k = 256 / size
    trans = np.array([[k, 0, 128 - cx * k], [0, k, 128 - cy * k]])
    img = white(cv.warpAffine(frame, trans, (256, 256)))
    heat = infer(
        root, "landmarks", (img - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    )
    # Local soft argmax avoids snapping an eye corner to the four-pixel grid.
    points = []
    confidence = heat.max((1, 2))
    for channel in heat:
        iy, ix = np.unravel_index(channel.argmax(), channel.shape)
        yy, xx = np.mgrid[max(0, iy - 2) : iy + 3, max(0, ix - 2) : ix + 3]
        values = np.maximum(channel[yy.clip(0, 63), xx.clip(0, 63)], 0) ** 2
        if values.sum() < 0.001:
            raise ValueError(HELP)
        u, v = [np.average(coords, weights=values) for coords in (xx, yy)]
        points.append([cx + (u - 32) * size / 64, cy + (v - 32) * size / 64])
    points = np.array(points)
    left, right = points[11:17].mean(0), points[17:23].mean(0)
    mid = (left + right) / 2
    span = np.linalg.norm(right - left)
    angle = np.degrees(np.arctan2(*(right - left)[::-1]))
    if (
        not 0.24 * w < span < 0.85 * w
        or abs(angle) > 43
        or confidence[11:23].mean() < 0.35
    ):
        raise ValueError(HELP)
    scale = 110 / span
    M = cv.getRotationMatrix2D(tuple(mid), float(angle), float(scale))
    M[:, 2] += CENTER - mid
    p = points @ M[:, :2].T + M[:, 2] - CENTER
    yaw = (p[23, 0] + p[2, 0]) * 0.5
    if abs(yaw) > 36 or not 60 < p[2, 1] < 210 or not 22 < p[24:28, 1].mean() < p[2, 1]:
        raise ValueError(HELP)
    aligned = cv.warpAffine(frame, M, FRAME)
    labels = infer(root, "parsing", white(cv.resize(aligned[:600], (512, 512)))).argmax(
        0
    )
    labels = cv.resize(np.uint8(labels), (600, 600), interpolation=cv.INTER_NEAREST)
    labels[aligned[:600, :, 3] < 80] = 0
    stats = dict(
        matrix=M.tolist(),
        roll=round(float(angle), 2),
        yawOffset=round(float(yaw), 2),
        eyeDistance=round(float(span), 2),
        center=mid.round(2).tolist(),
        confidence=round(float(confidence[11:].mean()), 3),
        mouthGap=round(float(p[27, 1] - p[25, 1]), 2),
    )
    return aligned, labels, p, stats
