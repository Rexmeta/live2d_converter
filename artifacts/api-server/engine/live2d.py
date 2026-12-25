"""원본 유지: split a neutral-pose illustration into Live2D-style layers.

The input is the upright portrait on a flat key colour. Pixels are never
redrawn: eyes, brows, mouth and bangs are cut into their own layers and the
skin beneath them is repaired, so the player can move each one separately.
"""

import base64
import io
import json
import sys

import cv2 as cv
import numpy as np
from PIL import Image

from interactive import package
from landmarks import CENTER, analyze
from master import encode, thumbnail
from prepare import ROOT, decode, isolate

W, H = 1024, 1200
BAD_PARTS = "눈과 입술 점의 위치를 확인해 주세요. 윤곽이 너무 작거나 크거나 서로 뒤집혀 있습니다."


def cutout(im):
    """Key out the flat studio colour; fall back to the matting model."""
    rgb = np.asarray(im.convert("RGB")).astype(np.float32)
    border = np.concatenate((rgb[:8].reshape(-1, 3), rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)))
    key = np.median(border, axis=0)
    if np.mean(np.linalg.norm(border - key, axis=1) < 60) < 0.85 or np.ptp(key) < 120:
        return isolate(im)
    dist = np.linalg.norm(rgb - key, axis=2)
    near = np.uint8(dist < 110)
    _, labels = cv.connectedComponents(near, connectivity=4)
    edge = np.unique(np.concatenate((labels[0], labels[-1], labels[:, 0], labels[:, -1])))
    # Outer backdrop plus pure key-colour pockets enclosed by hair or arms.
    removed = (np.isin(labels, edge[edge > 0]) & (near > 0)) | (dist < 60)
    alpha = cv.GaussianBlur(cv.erode(np.uint8(~removed) * 255, np.ones((3, 3), np.uint8)), (3, 3), 0.7)
    fringe = cv.dilate(np.uint8(removed), np.ones((25, 25), np.uint8)) > 0
    channels = [1] if key[1] > max(key[0], key[2]) else [0, 2]
    others = [c for c in range(3) if c not in channels]
    limit = rgb[:, :, others].max(axis=2)
    for c in channels:
        rgb[:, :, c] = np.where(fringe, np.minimum(rgb[:, :, c], limit), rgb[:, :, c])
    # A green backdrop also reflects into hair far from the edge. A character
    # that really wears green is left alone.
    if key[1] > max(key[0], key[2]):
        excess = rgb[:, :, 1] - np.maximum(rgb[:, :, 0], rgb[:, :, 2])
        if np.mean(excess[alpha > 200] > 30) < 0.02:
            rgb[:, :, 1] -= np.maximum(excess, 0)
    out = Image.fromarray(np.uint8(np.dstack((rgb, alpha))), "RGBA")
    if (alpha > 128).mean() < 0.05:
        raise ValueError("배경을 제거한 뒤 캐릭터가 남지 않았습니다. 다시 생성해 주세요.")
    return out


def fill(mask):
    rings, _ = cv.findContours(np.uint8(mask), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
    return cv.drawContours(np.zeros(mask.shape, np.uint8), rings, -1, 1, -1) > 0


def grow(mask, n):
    n = max(1, int(round(n)))
    return cv.dilate(np.uint8(mask), cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * n + 1, 2 * n + 1))) > 0


def layer(frame, mask, feather=0.8):
    alpha = np.float32(mask) * frame[:, :, 3]
    if feather:
        alpha = np.minimum(cv.GaussianBlur(np.float32(grow(mask, 1)) * 255, (0, 0), feather), frame[:, :, 3])
    ys, xs = np.nonzero(alpha > 2)
    if not len(xs):
        return None
    x, y, r, b = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    crop = np.dstack((frame[y:b, x:r, :3], np.uint8(alpha[y:b, x:r])))
    return dict(x=int(x), y=int(y), src="data:image/png;base64," + encode(Image.fromarray(crop, "RGBA")))


def hexcolor(c):
    return "#" + "".join("%02x" % int(v) for v in np.clip(c, 0, 255))


def place(im, scope):
    """Crop to the requested scope and centre the face on the rig canvas."""
    _, _, pts, stats = analyze(im, ROOT)
    inverse = cv.invertAffineTransform(np.array(stats["matrix"]))
    pts = (pts + CENTER) @ inverse[:, :2].T + inverse[:, 2]
    left, right = pts[11:17].mean(0), pts[17:23].mean(0)
    mid, span, chin = (left + right) / 2, np.linalg.norm(right - left), pts[2, 1]
    source = np.array(im)
    bottom = {"face": chin + 1.05 * span, "upper": chin + 2.9 * span, "full": im.height}[scope]
    bottom = int(min(im.height, bottom))
    ys, xs = np.nonzero(source[:bottom, :, 3] > 40)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    zoom = min(500 / max(mid[0] - x0, x1 - mid[0]), 1150 / (y1 - y0))
    size = (max(1, round((x1 - x0) * zoom)), max(1, round((y1 - y0) * zoom)))
    piece = Image.fromarray(source[y0:y1, x0:x1], "RGBA").resize(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (W, H), 0)
    canvas.paste(piece, (round(W / 2 - (mid[0] - x0) * zoom), 25))
    return canvas


def measure(frame):
    """Landmarks and part labels in canvas coordinates."""
    _, labels, pts, stats = analyze(Image.fromarray(frame, "RGBA"), ROOT)
    M = np.array(stats["matrix"])
    inverse = cv.invertAffineTransform(M)
    pts = (pts + CENTER) @ inverse[:, :2].T + inverse[:, 2]
    labels = cv.warpAffine(np.uint8(labels), M, (W, H), flags=cv.INTER_NEAREST | cv.WARP_INVERSE_MAP)
    D = float(np.linalg.norm(pts[17:23].mean(0) - pts[11:17].mean(0)))
    return labels, pts, D


def smooth(points):
    """Closed Catmull-Rom curve through the handles (same as the editor)."""
    p = np.asarray(points, np.float64)
    t = np.linspace(0, 1, 12, endpoint=False)[:, None]
    out = []
    for i in range(len(p)):
        a, b, c, d = (p[(i + k - 1) % len(p)] for k in range(4))
        out.append(
            0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3)
        )
    return np.concatenate(out)


def polygon(points):
    mask = np.zeros((H, W), np.uint8)
    cv.fillPoly(mask, [np.int32(np.round(smooth(points) * 4))], 1, cv.LINE_8, 2)
    return mask > 0


def radial(mask, count, start=np.pi):
    """Outline handles clockwise from the left, on the edge of the mask."""
    ys, xs = np.nonzero(mask)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    ring = cv.findContours(np.uint8(mask), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE)[0]
    edge = np.concatenate(ring).reshape(-1, 2).astype(float)
    angle = np.arctan2(edge[:, 1] - cy, edge[:, 0] - cx)
    points = []
    for i in range(count):
        target = start + 2 * np.pi * i / count
        gap = np.abs(np.angle(np.exp(1j * (angle - target))))
        near = edge[gap <= max(gap.min(), 0.07)]
        points.append(near[np.argmax(np.hypot(near[:, 0] - cx, near[:, 1] - cy))])
    return np.round(np.array(points), 1).tolist()


def around(rgb, visible, mask, D):
    """Median colour of the skin ring surrounding a part."""
    ring = grow(mask, 0.12 * D) & ~grow(mask, 0.04 * D) & visible
    pixels = rgb[ring]
    bright = pixels[pixels.mean(1) >= np.percentile(pixels.mean(1), 45)]
    return np.median(bright, axis=0)


def suggest(frame):
    """Automatic outlines the user then fine-tunes by hand."""
    labels, pts, D = measure(frame)
    rgb = frame[:, :, :3].astype(np.float32)
    gray = rgb.mean(axis=2)
    lab = cv.cvtColor(frame[:, :, :3].copy(), cv.COLOR_RGB2LAB).astype(np.float32)
    visible = frame[:, :, 3] > 100
    yy, xx = np.mgrid[:H, :W]
    parts = {}
    for name, start in (("leftEye", 11), ("rightEye", 17)):
        ring = pts[start : start + 6]
        inside = cv.fillConvexPoly(np.zeros((H, W), np.uint8), cv.convexHull(np.int32(np.round(ring))), 1) > 0
        skin = around(rgb, visible, inside, D)
        near = grow(inside, 0.05 * D) & visible
        # Lashes reach further than the eye itself; brows and hair stay out.
        lashes = grow(inside, 0.11 * D) & visible & (gray < skin.mean() * 0.55) & (labels != 1) & (yy > ring[:, 1].min() - 0.09 * D)
        art = inside | (near & (labels == 2)) | lashes
        art = fill(cv.morphologyEx(np.uint8(art), cv.MORPH_CLOSE, np.ones((5, 5), np.uint8)))
        _, pieces = cv.connectedComponents(np.uint8(art))
        parts[name] = radial(np.isin(pieces, np.unique(pieces[inside & art])), 12)

    ring = pts[24:28]
    cx, cy = (ring.min(0) + ring.max(0)) / 2
    half = max(np.ptp(ring[:, 0]) / 2, 0.2 * D)
    tall = max(np.ptp(ring[:, 1]) / 2, 0.07 * D)
    zone = (((xx - cx) / (half * 1.2)) ** 2 + ((yy - cy) / (tall * 1.5)) ** 2 < 1) & visible
    skin = around(rgb, visible, zone, D)
    skinA = cv.cvtColor(np.uint8([[skin]]), cv.COLOR_RGB2LAB)[0, 0, 1]
    lips = zone & ((lab[:, :, 1] > skinA + 7) | (gray < skin.mean() * 0.62))
    lips = cv.morphologyEx(np.uint8(lips), cv.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    count, pieces, sizes, _ = cv.connectedComponentsWithStats(lips)
    lips = fill(pieces == 1 + np.argmax(sizes[1:, 4])) if count > 1 else np.zeros((H, W), bool)
    ys, xs = np.nonzero(lips)
    if lips.sum() < 0.008 * D * D or np.ptp(xs) < half:
        lips = (((xx - cx) / half) ** 2 + ((yy - cy) / tall) ** 2 < 1) & visible
    parts["mouth"] = radial(lips, 12)
    a, b = np.array(parts["mouth"][0]), np.array(parts["mouth"][6])
    seam = []
    for f in (0.25, 0.5, 0.75):
        x = int(a[0] + (b[0] - a[0]) * f)
        column = np.nonzero(lips[:, x])[0]
        line = a[1] + (b[1] - a[1]) * f
        if len(column) > 4:
            inner = column[len(column) // 5 : -max(1, len(column) // 5)]
            darkest = inner[np.argmin(gray[inner, x])]
            # Follow a real lip line only; otherwise stay between the corners.
            if gray[darkest, x] < np.median(gray[inner, x]) - 18:
                line = darkest
        seam.append([float(x), float(round(line, 1))])
    parts["seam"] = seam
    return parts


def harmonic(image, hole):
    """Smooth membrane fill: continues the surrounding shading with no edge."""
    valid = np.float32(~hole)[..., None]
    h, w = hole.shape
    if min(h, w) > 12:
        size = (max(1, w // 2), max(1, h // 2))
        weight = cv.resize(valid, size, interpolation=cv.INTER_AREA)[..., None]
        coarse = cv.resize(image * valid, size, interpolation=cv.INTER_AREA) / np.maximum(weight, 1e-4)
        missing = weight[..., 0] < 1e-3
        coarse = harmonic(coarse, missing)
        start = cv.resize(coarse, (w, h), interpolation=cv.INTER_LINEAR)
    else:
        mean = image[~hole].mean(0) if (~hole).any() else image.mean((0, 1))
        start = np.broadcast_to(mean, image.shape)
    out = np.where(hole[..., None], start, image).astype(np.float32)
    for _ in range(60):
        out[hole] = cv.blur(out, (3, 3), borderType=cv.BORDER_REPLICATE)[hole]
    return out


def repair(frame, removed, foreign, D):
    """Paint skin under the moving parts from clean skin only."""
    ys, xs = np.nonzero(removed)
    pad = int(0.25 * D) + 4
    y0, y1 = max(0, ys.min() - pad), min(H, ys.max() + pad)
    x0, x1 = max(0, xs.min() - pad), min(W, xs.max() + pad)
    crop = frame[y0:y1, x0:x1, :3].astype(np.float32)
    target = removed[y0:y1, x0:x1]
    hole = target | foreign[y0:y1, x0:x1] | (frame[y0:y1, x0:x1, 3] < 200)
    filled = harmonic(crop.copy(), hole)
    # Match the fine grain of the neighbouring skin so the patch is not glassy.
    detail = crop - cv.GaussianBlur(crop, (0, 0), 1.5)
    ring = grow(target, 0.08 * D) & ~hole
    if ring.sum() > 50:
        grain = min(4.0, float(np.median(np.abs(detail[ring].mean(1)))) * 1.4)
        noise = np.random.default_rng(41).normal(0, grain, target.shape)
        filled += np.float32(noise)[..., None]
    out = frame[:, :, :3].copy()
    out[y0:y1, x0:x1][target] = np.uint8(np.clip(filled, 0, 255))[target]
    return out


def cut(frame, mask, D):
    """A part plus a fading ring of its own skin: identical to the art at rest."""
    core = grow(mask, 0.03 * D)
    distance = cv.distanceTransform(np.uint8(~core), cv.DIST_L2, 5)
    ramp = np.clip(1 - distance / max(2.0, 0.045 * D), 0, 1)
    soft = frame.copy()
    soft[:, :, 3] = np.uint8(frame[:, :, 3] * ramp)
    return soft, ramp > 0, core


def checked(parts):
    for name, count in (("leftEye", 12), ("rightEye", 12), ("mouth", 12), ("seam", 3)):
        p = np.asarray(parts.get(name), np.float64)
        if p.shape != (count, 2) or not np.isfinite(p).all() or (p < 0).any() or (p[:, 0] >= W).any() or (p[:, 1] >= H).any():
            raise ValueError(BAD_PARTS)
    left, right, mouth = (np.mean(parts[n], axis=0) for n in ("leftEye", "rightEye", "mouth"))
    if not left[0] < right[0] or mouth[1] <= max(left[1], right[1]):
        raise ValueError(BAD_PARTS)
    a, b = parts["mouth"][0], parts["mouth"][6]
    xs = [a[0], *(p[0] for p in parts["seam"]), b[0]]
    if any(q <= p for p, q in zip(xs, xs[1:])):
        raise ValueError(BAD_PARTS)


def split(frame, parts):
    """Return the rig description and the rest composite."""
    checked(parts)
    labels, pts, D = measure(frame)
    rgb = frame[:, :, :3].astype(np.float32)
    gray = rgb.mean(axis=2)
    visible = frame[:, :, 3] > 100
    yy, xx = np.mgrid[:H, :W]
    hair = labels == 1
    removed, foreign = np.zeros((H, W), bool), np.zeros((H, W), bool)

    eyes, eyeArea = [], np.zeros((H, W), bool)
    for name in ("leftEye", "rightEye"):
        shape = polygon(parts[name]) & visible
        area = shape.sum()
        if not 0.012 * D * D < area < 0.6 * D * D:
            raise ValueError(BAD_PARTS)
        ys, xs = np.nonzero(shape)
        ew, eh = float(np.ptp(xs) + 1), float(np.ptp(ys) + 1)
        cx, cy = float(xs.min() + ew / 2), float(ys.min() + eh / 2)
        skin = around(rgb, visible, shape, D)
        inner = cv.erode(np.uint8(shape), np.ones((3, 3), np.uint8), iterations=max(1, int(0.022 * D))) > 0
        saturation = np.ptp(rgb, axis=2)
        core = inner & ((saturation > max(55, np.ptp(skin) + 20)) | (gray < skin.mean() * 0.45))
        if core.sum() < 12:
            core = inner & (gray <= np.percentile(gray[shape], 35))
        ix, iy = (float(np.median(xx[core])), float(np.median(yy[core]))) if core.any() else (cx, cy)
        radius = float(np.clip(np.sqrt(core.sum() / np.pi) * 1.1, 0.16 * ew, 0.34 * ew))
        iris = ((xx - ix) ** 2 + (yy - iy) ** 2 < radius**2) & inner
        white = inner & ~iris & (saturation < 60) & (gray > np.percentile(gray[shape], 60))
        sclera = np.median(rgb[white], axis=0) if white.sum() > 12 else np.array([232, 226, 230])
        soft, spread, core_ = cut(frame, shape, D)
        back = soft.copy()
        if iris.any():
            hole = grow(iris, 1) & inner
            back[hole, :3] = sclera
            blurred = cv.GaussianBlur(back[:, :, :3], (0, 0), 1.2)
            back[hole, :3] = blurred[hole]
        eyes.append(
            dict(
                art=layer(back, spread, 0),
                iris=layer(frame, iris) if iris.any() else None,
                clip=np.round(smooth(parts[name])[::3], 1).tolist(),
                left=parts[name][int(np.argmin([p[0] for p in parts[name]]))],
                right=parts[name][int(np.argmax([p[0] for p in parts[name]]))],
                cx=cx, cy=cy, w=ew, h=eh,
                ink=hexcolor(np.percentile(rgb[shape], 8, axis=0)),
            )
        )
        removed |= core_
        eyeArea |= spread

    brows = []
    for start in (5, 8):
        line = np.int32(np.round(pts[start : start + 3]))
        band = cv.polylines(np.zeros((H, W), np.uint8), [line], False, 1, max(3, int(0.27 * D))) > 0
        skin = around(rgb, visible, band & ~eyeArea, D)
        art = band & visible & ~eyeArea & (gray < skin.mean() - 38)
        spine = cv.polylines(np.zeros((H, W), np.uint8), [line], False, 1, max(2, int(0.05 * D))) > 0
        _, pieces = cv.connectedComponents(np.uint8(art))
        art &= np.isin(pieces, np.unique(pieces[spine & art]))
        art &= (xx >= line[:, 0].min() - 0.05 * D) & (xx <= line[:, 0].max() + 0.05 * D)
        # A band filled edge to edge is hair, not a separate brow: keep it still.
        brows.append(art if 12 <= art.sum() <= 0.75 * band.sum() else None)

    # Brows move as a pair; one moving alone looks like a twitch.
    if all(art is not None for art in brows):
        for i, art in enumerate(brows):
            soft, spread, core_ = cut(frame, art, D)
            brows[i] = layer(soft, spread & ~eyeArea, 0)
            removed |= core_ & ~eyeArea
    else:
        brows = [None, None]

    shape = polygon(parts["mouth"]) & visible
    if not 0.006 * D * D < shape.sum() < 0.7 * D * D:
        raise ValueError(BAD_PARTS)
    soft, spread, core_ = cut(frame, shape, D)
    seam = [parts["mouth"][0], *parts["seam"], parts["mouth"][6]]
    sx, sy = np.array(seam, np.float64).T
    below = yy > np.interp(xx, sx, sy)
    mouth = dict(
        upper=layer(soft, spread & ~below, 0),
        lower=layer(soft, spread & below, 0),
        seam=np.round(np.array(seam), 1).tolist(),
    )
    if not mouth["upper"] or not mouth["lower"]:
        raise ValueError(BAD_PARTS)
    removed |= core_
    everything = removed.copy()

    # Neighbouring hair, lashes and shadows must not tint the repaired skin.
    cheek = around(rgb, visible, shape, D)
    foreign |= grow(removed, 0.07 * D) & ~removed & (hair | (gray < cheek.mean() * 0.62))

    # Bangs: a feathered forehead layer, sheared from its root by the player.
    eyeY = float(np.mean([e["cy"] for e in eyes]))
    top = eyeY - 0.95 * D
    low = min(e["cy"] - e["h"] / 2 for e in eyes) + 0.02 * D
    box = (yy > top) & (yy < low) & (abs(xx - W / 2) < 0.95 * D)
    bangs = hair & box & visible & ~everything
    front = None
    if bangs.sum() > 80:
        ramp = np.clip((yy - top) / (0.3 * D), 0, 1) * np.clip((0.95 * D - abs(xx - W / 2)) / (0.15 * D), 0, 1)
        soft = frame.copy()
        soft[:, :, 3] = np.uint8(frame[:, :, 3] * ramp)
        front = layer(soft, bangs)
        # Only the hanging, fully opaque edge can uncover skin.
        strip = bangs & (ramp >= 1) & grow((labels == 4) & visible, 0.05 * D) & (yy > eyeY - 0.6 * D)
        removed |= strip
        foreign |= hair & grow(strip, 0.06 * D) & ~strip

    clean = repair(frame, removed, foreign, D)
    base = np.dstack((clean, frame[:, :, 3]))
    scale = D / 110
    eye = round(eyeY)
    info = dict(
        unit=D,
        chin=float((pts[2, 1] - eye) / scale),
        base=dict(x=0, y=0, src="data:image/png;base64," + encode(Image.fromarray(base, "RGBA"))),
        eyes=eyes,
        brows=brows,
        mouth=mouth,
        bangs=dict(front, top=float(top), height=float(low - top)) if front else None,
    )
    rest = Image.fromarray(base, "RGBA")
    for part in [*(p for e in eyes for p in (e["art"], e["iris"])), *brows, mouth["upper"], mouth["lower"], info["bangs"]]:
        if part:
            piece = Image.open(io.BytesIO(base64.b64decode(part["src"].split(",", 1)[1])))
            rest.alpha_composite(piece, (part["x"], part["y"]))
    return dict(eye=eye, span=110, scale=scale, live2d=info), rest


def review(data):
    """Step 1: the upright portrait and suggested outlines, awaiting confirmation."""
    frame = place(cutout(decode(data["reference"])), data["scope"])
    parts = suggest(np.array(frame))
    return dict(
        message="",
        proof={"정자세 · 배경 제거": thumbnail(frame)},
        review=dict(image=encode(frame), parts=parts),
    )


def build(data):
    """Step 2: layer the confirmed portrait with the confirmed outlines."""
    image = decode(data["reference"])
    if image.size != (W, H):
        raise ValueError("확인한 정자세 그림이 아닙니다. 다시 생성해 주세요.")
    parts, rest = split(np.array(image), data["parts"])
    rig = dict(
        version=3,
        name=data["name"][:80],
        size=[W, H],
        profile=dict(scope=data["scope"], style="illustration"),
        solid=False,
        **parts,
    )
    warning = None
    if not all(parts["live2d"]["brows"]):
        warning = "눈썹은 따로 분리하지 못해 고정된 상태로 표시합니다."
    proof = {"Live2D 레이어 합성": thumbnail(rest)}
    return dict(message="", proof=proof, warning=warning, **package(rest, None, rig, data))


if __name__ == "__main__":
    try:
        data = json.load(sys.stdin)
        result = build(data) if data.get("parts") else review(data)
    except (OSError, cv.error, Image.DecompressionBombError):
        result = dict(error=422, message="정자세 그림을 읽지 못했습니다. 다시 생성해 주세요.")
    except ValueError as error:
        result = dict(error=422, message=str(error))
    print(json.dumps(result))
