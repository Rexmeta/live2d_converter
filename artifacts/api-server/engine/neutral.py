"""Infer construction parameters, not cut-out textures, for a neutral 2D rig."""

import io
from copy import deepcopy
import base64
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from fitting import bound, color, rgb, draw
from landmarks import analyze, HELP
from master import thumbnail

ROOT = Path(__file__).resolve().parents[3] / ".cache/puppet"
Y, X = np.mgrid[-242:358, -300:300]
U = abs(X)


def median(frame, mask, default):
    return np.median(frame[mask], axis=0) if mask.sum() > 8 else default


def shapes(mask, frame, limit, area, offset=(300, 242)):
    # Local accessory motifs only, simplified before they become editable paths.
    contours, _ = cv.findContours(
        np.uint8(mask), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE
    )
    result = []
    for c in sorted(contours, key=cv.contourArea, reverse=True)[:limit]:
        if cv.contourArea(c) < area:
            break
        pts = cv.approxPolyDP(c, max(1.2, cv.arcLength(c, True) * 0.008), True).reshape(
            -1, 2
        )
        if len(pts) < 3:
            continue
        inside = cv.drawContours(np.zeros(mask.shape, np.uint8), [c], 0, 1, -1)
        result.append(
            dict(
                points=(pts - offset).tolist(),
                fill=color(median(frame, mask & (inside > 0), [245, 233, 211])),
            )
        )
    return result


def head(frame, labels, pts, source):
    valid = frame[:600, :, 3] > 105
    image = frame[:600, :, :3].astype(np.float32)
    gray = image.mean(2)
    skin = median(
        image, (labels == 4) & (U < 44) & (Y > 0) & (Y < 55), rgb(source["skin"])
    )
    hair = median(image, (labels == 1) & (U < 80) & (Y < -78), rgb(source["hair"]))
    faceWidth = bound((pts[4, 0] - pts[0, 0]) / 2, 86, 136)
    chin = bound(pts[2, 1], 86, 155)
    jaw = bound((pts[3, 0] - pts[1, 0]) / (2 * faceWidth), 0.52, 0.95)
    eyes = []
    for i, side in enumerate((-1, 1)):
        cluster = pts[11 + i * 6 : 17 + i * 6]
        eye = (labels == 2) & (abs(X - 55 * side) < 38) & (abs(Y) < 35)
        w = bound(np.ptp(cluster[:, 0]) * 0.54, 17, 37)
        h = bound((np.mean(cluster[3:, 1]) - np.mean(cluster[:3, 1])) * 0.56, 5, 28)
        iris = (
            eye
            & (abs(X - 55 * side) < 0.62 * w)
            & (abs(Y) < h)
            & (gray < skin.mean() * 0.81)
        )
        dark = iris & (gray < np.percentile(gray[iris], 75)) if iris.any() else iris
        shade = median(image, dark, rgb(source["iris"]))
        lower = median(image, iris & (Y > 0), shade * 1.23)
        tilt = bound(
            (cluster[0 if i == 0 else 2, 1] - cluster[2 if i == 0 else 0, 1]) * 0.22,
            -6,
            6,
        )
        eyes.append(
            dict(
                x=side * 55,
                y=0,
                w=w,
                h=h,
                tilt=tilt,
                iris=color(shade),
                light=color(lower),
                radius=bound(np.sqrt(iris.sum() / np.pi), w * 0.4, w * 0.8),
                brow=bound(-np.mean(pts[5 + 3 * i : 8 + 3 * i, 1]), h + 10, h + 43),
                observed=bool(eye.sum() > 100 and dark.sum() > 18 and h > 7),
            )
        )
    good = [e for e in eyes if e["observed"]]
    if not good:
        raise ValueError(HELP)
    if len(good) == 1:
        other = next(e for e in eyes if not e["observed"])
        other.update(good[0], x=other["x"], observed=False)
    # Resting expression is independent of a wink or squint in the source.
    for e in eyes:
        e["h"] = max(e["h"], max(t["h"] for t in eyes) * 0.91)
    lip = bound(np.mean(pts[24:28, 1]), chin * 0.46, chin * 0.79)
    if (
        not ((labels == 3) & (U < 45) & (abs(Y - lip) < 26)).any()
        and np.ptp(pts[24:28, 0]) < 8
    ):
        raise ValueError(HELP)
    face = dict(
        width=faceWidth,
        chin=chin,
        jaw=jaw,
        skin=color(skin),
        eyes=eyes,
        mouth=dict(y=lip, w=bound((pts[26, 0] - pts[24, 0]) * 0.55, 10, 30)),
        nose=bound(pts[23, 1], 14, lip - 14),
    )
    hairMask = (labels == 1) & valid
    # Keep the entire moving lash inside the cheek, including a wide eye.
    for eye in eyes:
        eye["w"] = min(eye["w"], faceWidth - 61)
    # Sample the crown separately from the lengths. Remove accidental single
    # pixels and limit the fringe above the entire eye movement envelope.
    crown = []
    fringe = []
    width = round(faceWidth * 1.06)
    similar = np.linalg.norm(image - hair, axis=2) < np.linalg.norm(
        image - skin, axis=2
    )
    for x in np.linspace(-width, width, 45):
        band = abs(X - x) < 3
        top = Y[band & hairMask & (Y < -35)]
        bottom = Y[band & hairMask & similar & (Y < 0)]
        crown.append(bound(np.percentile(top, 3) if len(top) > 8 else -110, -222, -60))
        e = eyes[int(x >= 0)]
        safety = -e["h"] * 1.15 - 6 if abs(abs(x) - 55) < e["w"] + 6 else -9
        fringe.append(
            bound(np.percentile(bottom, 97) if len(bottom) > 12 else -101, -130, safety)
        )

    # A constrained least-squares fit resists mask noise while retaining bangs.
    def smooth(values, weight):
        d = np.diff(np.eye(len(values)), n=2, axis=0)
        return (
            np.linalg.solve(np.eye(len(values)) + weight * d.T @ d, values)
            .round(2)
            .tolist()
        )

    crown = smooth(crown, 7)
    fringe = np.minimum(smooth(fringe, 0.42), fringe).tolist()
    lengths = []
    widths = []
    for side in (-1, 1):
        region = (
            hairMask
            & similar
            & (np.linalg.norm(image - hair, axis=2) < 105)
            & (X * side > faceWidth * 0.86)
            & (Y > 4)
        )
        # Stop at the first sustained gap. Similar-colored jackets below a
        # bare ear must never grow into a second, disconnected lock of hair.
        density = np.bincount(Y[region], minlength=360)
        gaps = np.flatnonzero(np.convolve(density, np.ones(26), "valid") < 112)
        if len(gaps):
            region &= Y < gaps[0] + 5
        lengths.append(
            bound(np.percentile(Y[region], 96) if region.sum() > 160 else 24, 22, 331)
        )
        widths.append(
            bound(
                np.percentile(U[region], 93) if region.sum() > 160 else width + 10,
                width + 8,
                217,
            )
        )
    # Width, color and separate lateral components indicate tied hair.
    saturation = np.ptp(image, axis=2)
    ornament = (
        valid
        & (U > faceWidth * 0.88)
        & (U < 198)
        & (Y > -162)
        & (Y < 25)
        & (saturation > max(47, np.ptp(hair) + 28))
        & (np.linalg.norm(image - hair, axis=2) > 57)
    )
    # Rejoin a thin tie split by highlights, without merging across the face.
    ornament = cv.morphologyEx(
        np.uint8(ornament), cv.MORPH_CLOSE, np.ones((4, 4), np.uint8)
    ).astype(bool)
    pins = shapes(ornament, image, 8, 44)
    split = []
    for side in (-1, 1):
        gap = (
            (X * side > width)
            & (X * side < widths[int(side > 0)] - 6)
            & (Y > -12)
            & (Y < 110)
            & ~valid
        )
        split.append(
            bool(
                lengths[int(side > 0)] > 65
                and gap.sum() > 260
                or any(
                    side * np.mean(np.array(pin["points"])[:, 0]) > width * 0.88
                    for pin in pins
                )
            )
        )
    if all(split) and min(lengths) > 105:
        # Corresponding ties with different tip heights often reflect head roll.
        lengths = [round(0.18 * l + 0.82 * np.mean(lengths), 2) for l in lengths]
        widths = [round(0.30 * w + 0.70 * np.mean(widths), 2) for w in widths]
    # Estimate small isolated strands above the crown from the alpha gap.
    tufts = []
    for side in (-1, 1):
        samples = []
        for x in range(28, round(width * 1.64), 3):
            rows = np.flatnonzero(
                valid[:126, 300 + side * x] & similar[:126, 300 + side * x]
            )
            if len(rows) < 2:
                continue
            parts = np.split(rows, np.where(np.diff(rows) > 1)[0] + 1)
            if 1 < len(parts[0]) <= 10 and (
                len(parts) == 1 or parts[1][0] - parts[0][-1] > 4
            ):
                samples.append([side * x, round(float(np.mean(parts[0])) - 242, 1)])
        if len(samples) >= 9:
            chunk = max(
                np.split(
                    np.array(samples),
                    np.where(np.abs(np.diff(np.array(samples)[:, 0])) > 8)[0] + 1,
                ),
                key=len,
            )
            if len(chunk) >= 9 and np.ptp(chunk[:, 1]) > 6:
                tufts.append(chunk.tolist())
    highlights = shapes(
        hairMask & (U < width - 4) & (Y < -54) & (gray > min(235, hair.mean() + 53)),
        image,
        15,
        10,
    )
    return face, dict(
        color=color(hair),
        width=width,
        crown=crown,
        fringe=fringe,
        lengths=lengths,
        widths=widths,
        tied=split,
        pins=pins,
        glints=highlights,
        tufts=tufts,
    )


def garment(frame, labels, face, source, hair):
    # Re-estimate the torso axis independently of head roll from clothing
    # midpoints. Reproject only measurements; no source sleeves are retained.
    start = face["chin"]
    samples = []
    torso = (
        np.isin(labels, [5, 6])
        if max(hair["lengths"]) > start
        else np.ones_like(labels, dtype=bool)
    )
    for y in range(round(start + 45), 320, 14):
        rows = (abs(Y - y) < 6) & (U < 188) & torso & (frame[:600, :, 3] > 128)
        if rows.sum() > 500:
            left, right = np.percentile(X[rows], [5, 95])
            if left < 0 < right:
                samples.append([y, (left + right) / 2, (right - left) / 2])
    if len(samples) > 4:
        ys, xs, ws = np.array(samples).T
        slope = bound(np.polyfit(ys, xs, 1)[0], -0.46, 0.46)
        offset = bound(np.median(xs - slope * (ys - start)), -29, 29)
        shoulder = bound(np.median(ws) * 0.93, 91, 153)
    else:
        slope, offset, shoulder = 0, 0, 116
    mx = np.float32(X + 300 + offset + slope * (Y - start))
    cloth = cv.remap(frame, mx, np.float32(Y + 242), cv.INTER_LINEAR)
    ok = cloth[:, :, 3] > 128
    c = cloth[:, :, :3].astype(np.float32)
    # Derive the garment palette from the lower chest. A separate neckline
    # and knot are described relative to the neck, independent of arm pose.
    below = Y - start
    region = ok & (below > 117) & (below < 248) & (U < shoulder * 0.77) & (U > 33)
    main = median(c, region, rgb(source["cloth"]))
    bib = median(c, ok & (below > 49) & (below < 90) & (U < 53), main)
    band = ok & (below > 97) & (below < 244) & (U < 49)
    accent = (
        band
        & (np.ptp(c, axis=2) > 46)
        & (np.linalg.norm(c - main, axis=2) > 62)
        & (np.linalg.norm(c - bib, axis=2) > 38)
    )
    contrast = np.linalg.norm(main - bib) > 53
    knot = bool(accent.sum() > 120 and accent.sum() < 0.45 * max(1, band.sum()))
    shade = median(c, accent, rgb(source["accent"]))
    # Estimate sleeve color separately, excluding background and scalp.
    sleeve = median(
        c,
        ok
        & (below > 117)
        & (below < 207)
        & (U > shoulder * 0.81)
        & (U < shoulder * 1.08),
        main,
    )
    if np.linalg.norm(sleeve - rgb(source["hair"])) < 40:
        sleeve = main
    # A long narrow center stripe with a lighter panel on each side is
    # a tie and lapels. A wide dark section alone is not a sailor collar.
    center = ok & (below > 80) & (below < 204) & (U < 8)
    side = ok & (below > 80) & (below < 204) & (U > 18) & (U < 35)
    stripe = median(c, center, main)
    field = median(c, side, main)
    tie = bool(
        not knot
        and center.sum() > 860
        and np.linalg.norm(stripe - field) > 59
        and (np.linalg.norm(c[center] - stripe, axis=1) < 38).mean() > 0.62
    )
    if tie:
        shade = stripe
    choker = (
        ok
        & (below > 9)
        & (below < 33)
        & (U < 26)
        & (c.mean(2) < rgb(face["skin"]).mean() * 0.55)
    )
    band = bool((choker.sum(axis=1) > 32).sum() in range(2, 11))
    return dict(
        tie=tie,
        choker=color(median(c, choker, main)) if band else None,
        shoulder=shoulder,
        cloth=color(main),
        sleeve=color(sleeve),
        collar=color(bib),
        contrast=bool(contrast),
        bow=knot,
        accent=color(shade),
    ), round(float(np.degrees(np.arctan(slope))), 2)


def compile_neutral(rig, data):
    def read(raw):
        return Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGBA")

    frame, labels, pts, pose = analyze(read(data["reference"]), ROOT)
    face, hair = head(frame, labels, pts, rig["profile"])
    suit, angle = garment(frame, labels, face, rig["profile"], hair)
    pose["torsoLean"] = angle
    if data.get("design"):
        # A paid pose proposal must not silently replace the source palette.
        for key in ("hair", "skin"):
            if (
                np.linalg.norm(rgb(data["design"][key]) - rgb(rig["profile"][key]))
                > 115
            ):
                raise ValueError(
                    "AI 보완 후 머리 또는 피부색이 크게 달라졌습니다. 원본에 가까운 정면 그림으로 다시 시도하세요."
                )
        for part, key, source in [(hair, "color", "hair"), (face, "skin", "skin")]:
            part[key] = color(0.6 * rgb(part[key]) + 0.4 * rgb(rig["profile"][source]))
    scope = rig["profile"]["scope"]
    rig["profile"].update(build=round(suit["shoulder"] / 116, 3), stature=1.18)
    skeleton = dict(
        neck=face["chin"] + 24,
        shoulder=face["chin"] + 61,
        elbow=face["chin"] + 206,
        wrist=face["chin"] + 368,
    )
    rig["neutral"] = dict(
        face=face, hair=hair, outfit=suit, skeleton=skeleton, sourcePose=pose
    )
    top = -min(hair["crown"] + [y for strand in hair["tufts"] for _, y in strand]) + 28
    bottom = {"face": face["chin"] + 115, "upper": face["chin"] + 316, "full": 1160}[
        scope
    ]
    rig.update(
        span=110,
        scale=round(min(480 / (max(hair["widths"]) + 27), 1170 / (top + bottom)), 4),
    )
    rig["eye"] = round(top * rig["scale"])
    return frame


def build_neutral(rig, data):
    if data.get("volume") or data.get("identity") or data["style"] != "illustration":
        raise ValueError("정자세는 일러스트 2D 전용입니다.")
    aligned = compile_neutral(rig, data)
    target = aligned[:600].astype(np.float32)
    s = rig["scale"]
    projection = np.float32(
        [[1 / s, 0, 300 - 512 / s], [0, 1 / s, 242 - rig["eye"] / s]]
    )
    # Minimize a local color/alpha residual in a common coordinate system.
    # Ignore the source mouth expression, background, arms and pose.
    face = rig["neutral"]["face"]
    region = (
        (U < 149)
        & (Y > -190)
        & (Y < face["chin"])
        & ((U > 39) | (Y < face["mouth"]["y"] - 22))
    )
    weights = np.float32(region) * (1 + 4 * ((abs(U - 55) < 32) & (abs(Y) < 26)))
    weights = weights.astype(np.float32)

    def premul(a):
        a = a.copy()
        a[:, :, :3] *= a[:, :, 3:4] / 255
        return cv.GaussianBlur(a, (7, 7), 2)

    target = premul(target)

    def residual():
        im = draw(rig)[0]
        a = cv.warpAffine(np.array(im), projection, (600, 600))
        diff = np.abs(premul(a.astype(np.float32)) - target).mean(2)
        return round(float((weights * diff).sum() / weights.sum()), 3)

    start = best = residual()
    for component in ["eyes", "jaw"]:
        base = deepcopy(face)
        selected = base
        for factor in (0.91, 1.09):
            trial = deepcopy(base)
            if component == "eyes":
                for e in trial["eyes"]:
                    e["h"] = bound(e["h"] * factor, 8, 29)
                    e["radius"] = bound(e["radius"] * factor, 6, e["w"] * 0.85)
            else:
                trial["jaw"] = bound(base["jaw"] * factor, 0.48, 0.98)
            rig["neutral"]["face"] = trial
            score = residual()
            if score < best:
                selected, best = trial, score
        face = rig["neutral"]["face"] = selected
    # Freeze the same anatomy for all treatments before rendering the requested look.
    style = data.get("artStyle") or "atelier"
    if style not in ("atelier", "anime", "cel", "romance", "caricature", "cat"):
        raise ValueError("지원하지 않는 화풍입니다.")
    rig["neutral"]["artStyle"] = style
    metrics = dict(initialResidual=start, finalResidual=best)
    warnings = []
    if any(not e["observed"] for e in face["eyes"]):
        warnings.append("가려진 눈은 반대쪽 눈을 참고해 그렸습니다.")
    if abs(rig["neutral"]["sourcePose"]["yawOffset"]) > 18:
        warnings.append("측면에서 보이지 않는 얼굴 윤곽은 추정했습니다.")
    if warnings:
        metrics["warning"] = " ".join(warnings)
    demo = draw(dict(rig, sample=dict(wink=1, jaw=0.8, smile=0.57, lookX=0.65)))[0]
    return {
        "눈높이 정렬": thumbnail(Image.fromarray(aligned)),
        "윙크와 발화": thumbnail(demo),
    }, metrics
