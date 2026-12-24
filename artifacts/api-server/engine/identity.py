"""Trace a subject into bounded, editable vector paths and independent facial parts."""

import base64
import io

import cv2 as cv
import numpy as np
from PIL import Image

from fitting import color, rgb

RETRY = "눈과 입을 분리하기 어렵습니다. 두 눈을 뜬 정면 일러스트를 더 크게 잘라 주세요."


def contours(mask, tolerance):
    # RETR_LIST preserves the opposite winding of holes (SVG and Canvas nonzero).
    rings, _ = cv.findContours(mask, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
    paths = []
    for ring in rings:
        if len(ring) < 2:
            continue
        points = cv.approxPolyDP(ring, tolerance, True).reshape(-1, 2)
        if len(points) > 1:
            paths.append("M" + " ".join(map(str, points.ravel().tolist())) + "Z")
    return "".join(paths)


def trace(frame, mask, count, detail=False):
    # Fit the palette only on visible colors. Give small areas (irises) their
    # own palette, so large hair/garment regions cannot crowd out highlights.
    x, y, w, h = cv.boundingRect(mask)
    if not w or not h:
        raise ValueError(RETRY)
    visible = mask[y : y + h, x : x + w] > 0
    crop = frame[y : y + h, x : x + w]
    pixels = crop[visible]
    # Seed a few clusters from saturated pixels to protect small ribbon and
    # accessory colors from getting averaged into skin or hair.
    sample = pixels[:: max(1, len(pixels) // 9000)]
    accents = sample[np.ptp(sample, axis=1) > 58]
    sample = np.vstack((sample, accents, accents))
    cv.setRNGSeed(41)
    _, _, palette = cv.kmeans(
        np.float32(sample),
        min(count, len(sample)),
        None,
        (cv.TERM_CRITERIA_MAX_ITER | cv.TERM_CRITERIA_EPS, 10, 0.3),
        1,
        cv.KMEANS_PP_CENTERS,
    )
    table = Image.new("P", (1, 1))
    table.putpalette(np.uint8(palette).tobytes())
    quantized = Image.fromarray(pixels.reshape(-1, 1, 3)).quantize(
        palette=table, dither=Image.Dither.NONE
    )
    labels = np.full((h, w), 255, np.uint8)
    labels[visible] = np.asarray(quantized).ravel()
    palette = np.array(quantized.getpalette()).reshape(-1, 3)
    # Paint a continuous undercoat so subpixel shared edges never reveal scenery.
    colors = np.argsort(-np.bincount(labels[visible]))
    paths = [[color(palette[colors[0]]), contours(np.uint8(visible), 0.65)]]
    if len(colors) > 1:
        # A coarse local underpainting fills subpixel gaps at fine boundaries.
        for group in np.unique(palette[colors].mean(1).astype(int) // 42):
            indices = colors[palette[colors].mean(1).astype(int) // 42 == group]
            mask = np.isin(labels, indices)
            if mask.any():
                paths.append(
                    [color(np.median(crop[mask], axis=0)), contours(np.uint8(mask), 1)]
                )
    for index in colors:
        path = contours(np.uint8(labels == index), 0.4 if detail else 0.58)
        if path:
            paths.append([color(palette[index]), path])
    return {"x": x, "y": y, "paths": paths}


def component(mask, x, y, radius):
    n, labels, stats, centers = cv.connectedComponentsWithStats(np.uint8(mask))
    if n < 2:
        return None
    dist = np.sum((centers[1:] - [x, y]) ** 2, axis=1) / radius**2
    idx = 1 + np.argmax(stats[1:, 4] / (1 + 6 * dist))
    return np.uint8(labels == idx)


def parts(frame, visible, obs, unit):
    inverse = cv.invertAffineTransform(np.array(obs["matrix"]))
    fit = obs["fit"]
    photo = obs["photo"]
    gray = frame.mean(2)
    yy, xx = np.ogrid[: frame.shape[0], : frame.shape[1]]
    skin = rgb(obs["skin"])
    remove = np.zeros_like(visible)
    eyes = []
    for side, (offset, dy, radius, opening, _) in zip((-1, 1), fit["eyes"]):
        x, y = inverse @ [200 + side * offset, 210 + dy, 1]
        rx = (radius + 5) * unit
        ry = (opening + (4 if photo else 10)) * unit
        if not photo:
            y += 6 * unit
            ry += 6 * unit
        zone = (((xx - x) / rx) ** 2 + ((yy - y) / ry) ** 2 < 1) & (visible > 0)
        if zone.sum() < 35:
            raise ValueError(RETRY)
        threshold = (
            min(np.percentile(gray[zone], 25) + 28, skin.mean() * 0.77)
            if photo
            else skin.mean() * 0.61
        )
        core = component(zone & (gray < threshold), x, y, rx)
        if core is None or core.sum() < max(9, 0.025 * zone.sum()):
            raise ValueError(RETRY)
        left, top, w, h = cv.boundingRect(core)
        if h < max(3, 0.22 * ry) or w < 0.52 * rx:
            raise ValueError(RETRY)
        # Follow the iris, not dark hair connected to an outer lash.
        pupil = component(zone & (gray < threshold * 0.68), x, y, rx)
        if pupil is None or pupil.sum() < 0.08 * core.sum():
            pupil = core
        cols = np.nonzero(pupil)[1]
        ix = np.median(cols)
        cx = 0.55 * (left + w / 2) + 0.45 * ix
        cy = top + h * 0.55
        rw = min(rx, w * 0.55)
        rh = min(ry, h * 0.56)
        ellipse = ((xx - cx) / rw) ** 2 + ((yy - cy) / rh) ** 2
        hull = cv.convexHull(cv.findNonZero(core))
        area = cv.fillConvexPoly(np.zeros_like(visible), hull, 1)
        pad = max(1, round(3 * unit))
        area = cv.dilate(
            area, cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1))
        )
        area |= np.uint8(ellipse < 0.84)
        area &= visible
        if not photo:
            # Protect fringe and side locks where they overlap the eye box.
            # Hair-colored pixels connected to a lock outside the box stay
            # with the base even while the eyelids close.
            hair = rgb(obs["hair"])
            similar = np.linalg.norm(frame - hair, axis=2) < 72
            radius = max(2, round(4 * unit))
            brush = cv.getStructuringElement(
                cv.MORPH_ELLIPSE, (radius * 2 + 1, radius * 2 + 1)
            )
            similar = cv.morphologyEx(np.uint8(similar), cv.MORPH_OPEN, brush) > 0
            _, labels = cv.connectedComponents(np.uint8(similar))
            outside = np.unique(labels[area == 0])
            lock = similar & np.isin(labels, outside)
            area[lock & (ellipse > 0.58) & (gray > 0.72 * hair.mean())] = 0
        # Keep the eyelid fixed during gaze. Split the inner iris from the
        # outer lash line and replace the exposed strip with sclera.
        ir = min(0.69 * rw, max(0.37 * rw, 0.58 * np.ptp(cols)))
        iy = cy + 0.12 * rh
        inner = np.uint8(
            (((xx - ix) / ir) ** 2 + ((yy - iy) / (0.82 * rh)) ** 2 < 1) & (area > 0)
        )
        if inner.sum() < 8:
            raise ValueError(RETRY)
        iris = trace(frame, inner, 26, True)
        rim = frame.copy()
        rim[inner > 0] = np.percentile(frame[area > 0], 92, axis=0)
        eyes.append(
            {
                "cx": float(cx),
                "cy": float(cy),
                "rx": float(rw),
                "ry": float(rh),
                "ink": color(np.percentile(frame[area > 0], 9, axis=0)),
                "rim": trace(rim, area, 25, True),
                "iris": iris,
            }
        )
        remove |= area
    span = eyes[1]["cx"] - eyes[0]["cx"]
    if (
        not 62 * unit < span < 172 * unit
        or abs(eyes[0]["cy"] - eyes[1]["cy"]) > 0.43 * span
    ):
        raise ValueError(RETRY)

    x, y = inverse @ [200, 210 + fit["mouth"], 1]
    zone = (
        ((xx - x) / (unit * (54 if photo else 40))) ** 2 + ((yy - y) / (unit * 25)) ** 2
        < 1
    ) & (visible > 0)
    if zone.sum() < 25:
        raise ValueError(RETRY)
    local = np.median(frame[zone], axis=0)
    delta = np.linalg.norm(frame.astype(np.float32) - local, axis=2)
    lips = component(zone & (delta > 26), x, y, unit * 26)
    if lips is None or lips.sum() < max(3, 4 * unit**2):
        raise ValueError(RETRY)
    left, top, width, height = cv.boundingRect(lips)
    if width < 6 * unit or width < height * 0.5:
        raise ValueError(RETRY)
    mouth = {
        "cx": left + width / 2,
        "cy": top + height / 2,
        "rx": max(width / 2, 10 * unit),
        "ink": color(np.percentile(frame[lips > 0], 12, axis=0) * 0.72),
        "tint": color(np.median(frame[lips > 0], axis=0)),
    }
    cv.ellipse(
        remove,
        (round(mouth["cx"]), round(mouth["cy"])),
        (round(width * 0.66 + 2), round(height * 0.7 + 2)),
        0,
        0,
        360,
        1,
        -1,
    )
    # Only the neutral skin under moving parts is repaired. Never redraw the
    # hair, accessories, outfit or outline from the shared character template.
    if photo:
        clean = cv.inpaint(frame, remove, max(2, round(5 * unit)), cv.INPAINT_TELEA)
    else:
        clean = frame.copy()
        # Prefer the unshaded bridge to the often tinted lower cheeks.
        bridge = (abs(xx - (eyes[0]["cx"] + eyes[1]["cx"]) / 2) < 14 * unit) & (
            abs(yy - (eyes[0]["cy"] + eyes[1]["cy"]) / 2) < 16 * unit
        )
        clean[remove > 0] = np.median(frame[bridge], axis=0) if bridge.any() else skin
        clean[(remove > 0) & zone] = local
    return clean, eyes, mouth


def compile_identity(rig, data):
    obs = data["observation"]
    im = Image.open(io.BytesIO(base64.b64decode(data["reference"]))).convert("RGBA")
    unit = 1 / np.linalg.norm(obs["matrix"][0][:2])
    if unit * 230 < 70:
        raise ValueError(RETRY)
    _, center = cv.invertAffineTransform(np.array(obs["matrix"])) @ [200, 210, 1]
    scope = rig["profile"]["scope"]
    extent = {"face": 182, "upper": 550, "full": im.height / unit}[scope]
    bottom = min(im.height, round(center + extent * unit))
    im = im.crop((0, 0, im.width, bottom))
    frame = np.array(im)
    visible = np.uint8(frame[:, :, 3] >= 102)
    clean, eyes, mouth = parts(frame[:, :, :3].copy(), visible, obs, unit)
    # Smooth quantization noise before tracing. Limit highly textured inputs.
    clean = cv.bilateralFilter(clean, 5, 22, 3)
    for count in (64, 32, 16):
        base = trace(clean, visible, count)
        if sum(len(d) for _, d in base["paths"]) < 820000:
            break
    else:
        raise ValueError(
            "그림이 너무 복잡합니다. 배경을 제거하거나 얼굴을 크게 잘라 주세요."
        )
    cx, cy = (sum(e[k] for e in eyes) / 2 for k in ("cx", "cy"))
    x, y, w, h = cv.boundingRect(visible)
    zoom = min(484 / max(cx - x, x + w - cx), 1150 / h)
    rig.update(
        eye=round((cy - y) * zoom + 25),
        span=(eyes[1]["cx"] - eyes[0]["cx"]) / unit,
        scale=zoom * unit,
        profile={"scope": scope, "style": "illustration"},
        identity={
            "cx": cx,
            "cy": cy,
            "unit": unit,
            "base": base,
            "eyes": eyes,
            "mouth": mouth,
        },
    )
