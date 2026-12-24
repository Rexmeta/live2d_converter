"""Transient observations in eye-centred design units. No image in the rig."""

import base64
import io
import json
import subprocess
import time
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from master import thumbnail
from portrait import face_box, photo_face


def bound(x, a, b):
    return round(float(np.clip(x, a, b)), 2)


def rgb(c):
    return np.array(list(bytes.fromhex(c[1:])), float)


def color(c):
    return "#" + bytes(np.uint8(np.clip(c, 0, 255))).hex()


def observe(im, root, a, depth):
    face = photo_face(im, root)
    if depth and not face:
        raise ValueError("실사 3D는 두 눈과 입이 선명한 정면 인물 사진이 필요합니다.")
    if face:
        w, h = face[2:4]
        points = np.reshape(face[4:14], (5, 2))
        x, y = points[:2].mean(0)
        roll = np.degrees(np.arctan2(*(points[1] - points[0])[::-1]))
        conf = face[-1]
    else:
        x, y, w, h, conf = map(float, face_box(im, root))
        y -= h * 0.06
        roll = 0
        # Paired dark cores reject one-sided fringe and preserve the residual eye tilt.
        image = np.asarray(im)
        gray = image[:, :, :3].mean(2)
        yy, xx = np.mgrid[: im.height, : im.width]
        centers = []
        for side in [-1, 1]:
            zone = (
                (abs((xx - x) / w - side * 0.24) < 0.13)
                & (abs(yy - y) < h * 0.16)
                & (image[:, :, 3] > 150)
            )
            if zone.sum() < 30:
                break
            core = zone & (gray < np.percentile(gray[zone], 23))
            if core.sum() < 16:
                break
            centers.append([np.median(xx[core]), np.median(yy[core])])
        if len(centers) == 2:
            dx, dy = np.subtract(*centers[::-1])
            roll = bound(np.degrees(np.arctan2(dy, dx)), -18, 18)
            x, y = np.mean(centers, axis=0)
    scale = 230 / w
    M = cv.getRotationMatrix2D((float(x), float(y)), float(roll), scale)
    M[:, 2] += [200 - x, 210 - y]
    yaw = 0
    smile = 0
    span = a["eyeSpan"] * 230
    nose = 43
    mouth = 78
    lip = a["mouth"]
    if face:
        q = points @ M[:, :2].T + M[:, 2] - [200, 210]
        span = np.linalg.norm(q[1] - q[0])
        yaw = bound(q[2, 0] / 65, -0.67, 0.67)
        nose = bound(q[2, 1], 32, 76)
        mouth = bound(q[3:, 1].mean(), nose + 20, 114)
        lip = bound(np.ptp(q[3:, 0]) / 2, 20, 54)
        if depth and (abs(yaw) > 0.48 or w < 90 or abs(roll) > 32 or conf < 0.88):
            raise ValueError("얼굴을 더 크게, 정면에서 기울이지 않고 촬영해 주세요.")
    M[0, 2] -= yaw * 18
    # Weak perspective: warp the observed frontal plane, not the generated avatar.
    img = cv.warpAffine(np.asarray(im), M, (400, 480))
    C = img[:, :, :3].astype(float)
    valid = img[:, :, 3] > 120
    Y, X = np.mgrid[-210:270, -200:200]
    U = abs(X)
    L = C.mean(2)

    def med(mask, default):
        values = C[mask & valid]
        return np.median(values, 0) if len(values) > 18 else rgb(default)

    cheeks = (U > 25) & (U < 76) & (Y > 19) & (Y < 51)
    skin = med(cheeks, a["skin"])
    hair = med((U < 88) & (Y < -112) & (Y > -176), a["hair"])
    tone = np.linalg.norm(C - skin, axis=2)
    flesh = valid & (tone < max(47, skin.mean() * 0.32))
    dark = valid & (L < skin.mean() * (0.68 if face else 0.72))
    eyes = []
    jaw = []
    quality = []
    chin = bound((face[1] + h - y) * scale if face else h * scale * 0.56, 116, 186)
    for side in [-1, 1]:
        ex = span / 2
        dx = side * X - ex
        mask = dark & (abs(dx) < (30 if face else 41)) & (Y > -15) & (Y < 18)
        yy = Y[mask]
        xx = dx[mask]
        good = len(xx) > 45 and np.ptp(xx) > 10
        quality.append(int(good))
        tilt = a["tilt"]
        ey = 0
        radius = 23 if face else 34
        opening = 9 if face else 21
        if good:
            lo, hi = np.percentile(xx, [3, 97])
            radius = bound((hi - lo) * 0.57, 17, 27 if face else 40)
            ey = bound(np.median(yy), -7, 7)
            ex += bound((hi + lo) / 2, -8, 8)
            tilt = bound(-np.polyfit(xx, yy, 1)[0] * radius, -7, 7)
            opening = bound(
                np.ptp(np.percentile(yy, [5, 95])) * 0.62, 6, 10 if face else 26
            )
        eyes.append([bound(ex - side * yaw * 9, 43, 70), ey, radius, opening, tilt])
        edge = []
        for t in np.linspace(0, 0.96, 19):
            prior = 112 * (1 - t**3) ** 0.62
            area = (
                flesh
                & (abs(Y - t * chin) < 4)
                & (side * X > prior * 0.46)
                & (side * X < prior * 1.25)
            )
            edge.append(
                bound(
                    np.percentile(U[area], 97) if area.sum() > 48 else prior,
                    prior * 0.74,
                    prior * 1.14,
                )
            )
        # Fit a smooth jaw envelope; avoid notches from shadows, bangs or earrings.
        t = np.linspace(0, 0.96, 19)
        prior = 112 * (1 - t**3) ** 0.62
        regular = np.clip(np.array(edge) - prior, -13, 12)
        correction = np.polyval(np.polyfit(t, regular, 3), t)
        jaw.append(np.round(prior + correction, 2).tolist())
    # Detect nostril and lip baselines independently from the captured mouth opening.
    na = dark & (abs(Y - nose) < 10) & (abs(X - yaw * 47) < 26)
    nr = (
        bound(np.ptp(np.percentile(X[na], [5, 95])) * 0.56, 9, 25)
        if na.sum() > 16
        else (19 if face else 6)
    )
    lips = (
        (abs(Y - mouth) < (12 if face else 19))
        & (U < max(34, lip))
        & valid
        & (L < skin.mean() * 0.81)
    )
    if lips.sum() > 20:
        my = np.median(Y[lips])
        smile = bound((my - mouth) / 14, -0.6, 0.8) if face else 0
        mouth = bound(my, nose + 18, chin - 20)
        if not face:
            lip = bound(np.ptp(np.percentile(X[lips], [4, 96])) * 0.55, 8, 33)
    # Piecewise hairline and crown. Missing columns are regularized, not mirrored.
    fringe = []
    crown = []
    for k in range(-120, 121, 6):
        strip = abs(X - k) < 4
        hairmask = (
            strip
            & valid
            & (Y < (-52 if face else -24))
            & ((L < skin.mean() * 0.68) if face else (tone > 44))
        )
        rows = Y[hairmask]
        top = Y[strip & valid & (Y < -50)]
        crown.append(bound(np.percentile(top, 3) if len(top) else -160, -199, -128))
        fringe.append(
            bound(np.percentile(rows, 96) if len(rows) > 28 else -92, -127, -30)
        )
    if face:
        fringe = np.round(
            np.convolve(np.pad(fringe, 3, mode="edge"), np.ones(7) / 7, "valid"), 2
        ).tolist()
        hair = med((U < 96) & (Y < -111) & (L < skin.mean() * 0.65), a["hair"])
    # Isolated high-chroma ornaments (geometric moments, never image crops).
    jewel = (
        valid
        & (U > 91)
        & (Y > -116)
        & (Y < 120)
        & (np.ptp(C, axis=2) > 78)
        & (tone > 68)
    )
    gems = []
    for contour in sorted(
        cv.findContours(np.uint8(jewel), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)[0],
        key=cv.contourArea,
        reverse=True,
    ):
        i, j, b, d = cv.boundingRect(contour)
        if 4 <= b <= 32 and 4 <= d <= 40 and cv.contourArea(contour) > 16:
            gems.append(
                [
                    i + b / 2 - 200,
                    j + d / 2 - 210,
                    b / 2,
                    d / 2,
                    color(
                        med(
                            jewel
                            & (abs(X + 200 - i - b / 2) < b / 2)
                            & (abs(Y + 210 - j - d / 2) < d / 2),
                            a["accent"],
                        )
                    ),
                ]
            )
            if len(gems) == 8:
                break
    garment = []
    trim = []
    A = np.asarray(im)
    bottom = np.nonzero(A[:, :, 3] > 120)[0].max()
    lower = []
    if not a["inferred"]:
        for t in np.linspace(0.49, 0.92, 16):
            row = round(y + t * (bottom - y))
            xs = np.flatnonzero(A[row, :, 3] > 120)
            if len(xs) < 10:
                break
            lower.append(bound(np.ptp(xs) / (w * a["build"]) * 62, 80, 134))
    for t in np.linspace(0, 1, 17):
        row = int(
            y
            + h * 0.85
            + t * (bottom - y - h * 0.85) * (0.31 if not a["inferred"] else 0.86)
        )
        if not a["topVisible"] or not 0 <= row < im.height:
            break
        xs = np.flatnonzero(A[row, :, 3] > 120)
        xs = xs[abs(xs - x) < 1.5 * w]
        if len(xs) < w * 0.3:
            break
        garment.append(
            [
                bound(np.percentile((xs - x) / w, [5, 95])[i] * side * 105, 92, 146)
                for i, side in enumerate([-1, 1])
            ]
        )
        trim.append(color(np.median(A[row, xs, :3], axis=0)))
    # Estimate diffuse albedo and illumination contrast separately from facial depth.
    contrast = (
        med(cheeks & (X > 0), a["skin"]) - med(cheeks & (X < 0), a["skin"])
    ).mean()
    ridge = med((U < 8) & (Y > 12) & (Y < nose), a["skin"]).mean() - skin.mean()
    warning = conf < 0.6 or not all(quality) or w < 110 or abs(yaw) > 0.35
    # Smooth anatomical regions, paired across the key light. No spatial color map.
    beard = med((U > 23) & (U < 63) & (Y > mouth + 12) & (Y < chin - 15), a["skin"])
    beard_amount = bound((skin.mean() - beard.mean() - 15) / 105, 0, 0.48)
    brow = []
    for side in [-1, 1]:
        line = []
        for d in np.linspace(29, 84, 9):
            mask = valid & (abs(X - side * d) < 4) & (Y < -13) & (Y > -41)
            if mask.sum() > 20:
                threshold = np.percentile(L[mask], 25)
                line.append(bound(np.median(Y[mask & (L <= threshold)]), -36, -16))
            else:
                line.append(-23)
        brow.append(line)
    fit = dict(
        lower=lower,
        brow=brow,
        beard=beard_amount,
        eyes=eyes,
        jaw=jaw,
        chin=chin,
        nose=nose,
        nr=nr,
        depth=bound(24 + ridge * 0.14 + nr * 0.18, 21, 38),
        mouth=mouth,
        lip=lip,
        lipColor=color(med(lips, a["skin"]) * 0.71 + skin * [0.31, 0.15, 0.18]),
        fringe=fringe,
        crown=crown,
        gems=gems,
        garment=garment,
        trim=trim,
        confidence=[round(float(conf), 3), *quality, int(len(garment) == 17)],
        rough=bound(0.62 - abs(contrast) / 230, 0.32, 0.75),
    )
    return dict(
        matrix=M.tolist(),
        light=bound(contrast / 80, -0.85, 0.85),
        yaw=yaw,
        smile=smile,
        photo=bool(face),
        fit=fit,
        skin=color(skin),
        hair=color(hair),
    ), (
        "낮은 관측 신뢰도 · 눈이나 윤곽을 일부 추정했습니다. 밝은 정면 이미지를 권장합니다."
        if warning
        else ""
    )


def draw(rig, timeout=12):
    try:
        res = subprocess.run(
            ["node", str(Path(__file__).with_name("pose.cjs"))],
            input=json.dumps(rig, allow_nan=False).encode(),
            capture_output=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        raise ValueError("복원 시간이 초과되었습니다. 기본 모드로 다시 시도해 주세요.")
    if res.returncode:
        raise ValueError("기본 포즈를 그리지 못했습니다. 벡터 렌더러를 확인하세요.")
    if rig.get("head"):
        return Image.frombytes("RGBA", (420, 488), res.stdout), None

    def decode(raw):
        return (
            Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGBA")
            if raw
            else None
        )

    return tuple(map(decode, json.loads(res.stdout)))


def optimize(rig, data):
    from copy import deepcopy

    obs = data["observation"]
    deadline = time.monotonic() + 22
    reference = np.asarray(
        Image.open(io.BytesIO(base64.b64decode(data["reference"]))).convert("RGBA")
    )
    target = cv.warpAffine(reference, np.array(obs["matrix"]), (400, 480))
    Y, X = np.mgrid[-210:270, -200:200]
    U = abs(X)
    valid = target[:, :, 3] > 120
    source = target[:, :, :3].astype(float)
    gray = source.mean(2)

    def project(candidate):
        yaw = obs["yaw"]
        head = candidate.get("head")
        s = 1 if head else candidate["scale"]
        image, _ = draw(
            dict(
                candidate,
                solid=False,
                camera=dict(yaw=float(np.degrees(yaw)), light=obs["light"]),
                sample=dict(smile=obs["smile"], turn=0 if head else yaw),
            ),
            max(0.1, deadline - time.monotonic()),
        )
        # Compare in the captured view after removing global translation/roll/scale.
        ox = 210 if head else 512
        oy = 244 if head else candidate["eye"]
        k = 1 if head else np.cos(yaw)
        mat = np.array(
            [
                [k / s, 0, 200 - k * ox / s - (96 * yaw if head else 0)],
                [0, 1 / s, 210 - oy / s],
            ]
        )
        return cv.warpAffine(np.asarray(image), mat, (400, 480))

    def measure(candidate):
        frame = project(candidate)
        visible = frame[:, :, 3] > 120
        rendered = frame[:, :, :3].astype(float)
        diff = source - rendered
        zone = (U < 157) & (Y < 117) & (Y > -198)
        contour = np.mean((visible != valid)[zone])
        mask = valid & visible & zone
        if mask.sum() < 1200:
            raise ValueError(
                "얼굴 관측 영역이 작습니다. 더 선명한 정면 이미지를 선택하세요."
            )
        residual = {}
        errors = []
        moves = []
        for name, area in [
            ("skin", (U < 78) & (U > 30) & (Y > 22) & (Y < 49)),
            ("hair", (U < 90) & (Y < -109)),
        ]:
            m = area & mask
            if m.sum() > 80:
                residual[name] = np.median(diff[m], axis=0)
        for x, y, w, h in [
            (-54, 0, 31, 17),
            (54, 0, 31, 17),
            (0, obs["fit"]["mouth"], 37, 14),
            (0, obs["fit"]["nose"], 22, 9),
        ]:
            m = (abs(X - x) < w) & (abs(Y - y) < h) & mask
            if not m.any():
                moves.append([0, 0])
                continue

            def center(l):
                weights = np.maximum(0, np.percentile(l, 80) - l) + 0.1
                return np.average(np.stack([X[m], Y[m]]), axis=1, weights=weights)

            d = center(gray[m]) - center(rendered[m].mean(1))
            moves.append(d)
            errors.append(np.linalg.norm(d))
        feature = float(np.mean(errors)) if errors else 40
        mae = float(np.abs(diff[mask]).mean())
        score = mae + contour * 110 + feature * 2
        return (
            dict(
                contour=round(float(contour), 4),
                feature=round(feature, 3),
                mae=round(mae, 3),
                score=round(float(score), 3),
            ),
            residual,
            moves,
            frame,
        )

    before = draw(dict(rig, solid=False))[0]
    base = measure(rig)[0]
    candidate = deepcopy(rig)
    a = candidate["profile"]
    a["fit"] = deepcopy(obs["fit"])
    if data.get("depth"):
        candidate["head"] = True
    for key in ("skin", "hair"):
        if a[key] == data["profile"][key]:
            a[key] = obs[key]
    best = None
    trace = []
    for i in range(4):
        metrics, residual, moves, frame = measure(candidate)
        trace.append(metrics)
        if best is None or metrics["score"] < best[0]:
            best = (metrics["score"], deepcopy(candidate), frame)
        if i == 3:
            break
        f = a["fit"]
        gain = 0.64 / (1 + i * 0.4)
        for key, diff in residual.items():
            if data["profile"][key] == rig["profile"][key]:
                a[key] = color(rgb(a[key]) + gain * np.clip(diff, -25, 25))
        for j, (dx, dy) in enumerate(moves[:2]):
            eye = f["eyes"][j]
            eye[0] = bound(eye[0] + gain * (1 if j else -1) * dx, 41, 70)
            eye[1] = bound(eye[1] + gain * dy, -9, 9)
        f["mouth"] = bound(
            f["mouth"] + gain * moves[2][1], f["nose"] + 17, f["chin"] - 16
        )
        f["nose"] = bound(f["nose"] + gain * moves[3][1], 30, f["mouth"] - 16)
        if candidate.get("head"):
            # Differential bridge/cheek luminance cancels exposure offset. Keep a
            # strong prior because low-frequency shading alone cannot recover depth.
            mask = valid & (frame[:, :, 3] > 120)
            ridge = mask & (U < 10) & (Y > 12) & (Y < f["nose"])
            lateral = mask & (U > 14) & (U < 28) & (Y > 12) & (Y < f["nose"])
            if ridge.sum() > 40 and lateral.sum() > 40:
                contrast = np.median(source[ridge]) - np.median(source[lateral])
                rendered = frame[:, :, :3].astype(float)
                delta = contrast - (
                    np.median(rendered[ridge]) - np.median(rendered[lateral])
                )
                f["depth"] = bound(f["depth"] + gain * delta * 0.1, 21, 40)
        for j in range(41):
            x = j * 6 + 80
            rows = np.flatnonzero(frame[:164, x, 3] > 120)
            obsrows = np.flatnonzero(valid[:164, x])
            if len(rows) and len(obsrows):
                f["crown"][j] = bound(
                    f["crown"][j] + gain * (obsrows[0] - rows[0]), -202, -128
                )
    rig.update(best[1])
    proof = {
        "기존 결과": thumbnail(before),
        "관측 시점 피팅": thumbnail(Image.fromarray(best[2])),
    }
    if rig["profile"]["scope"] == "face":
        # Match the eye plane and pixel scale of the neutral render. Keep the
        # untouched, uncropped reference separately in the generation history.
        m = np.array(obs["matrix"])
        m[:, 2] += [10, 34 if rig.get("head") else 2]
        crop = cv.warpAffine(reference, m, (420, 488))
        proof["정렬 원본"] = thumbnail(Image.fromarray(crop))
    return proof, dict(classic=base, iterations=trace)
