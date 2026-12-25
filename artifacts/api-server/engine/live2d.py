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
HIDDEN = "정자세 그림에서 눈을 분리하지 못했습니다. 다시 생성해 주세요."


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
    fringe = cv.dilate(np.uint8(removed), np.ones((7, 7), np.uint8)) > 0
    channels = [1] if key[1] > max(key[0], key[2]) else [0, 2]
    others = [c for c in range(3) if c not in channels]
    limit = rgb[:, :, others].max(axis=2)
    for c in channels:
        rgb[:, :, c] = np.where(fringe, np.minimum(rgb[:, :, c], limit), rgb[:, :, c])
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


def split(im, scope):
    """Return the placed canvas, the rig description and the rest composite."""
    _, labels, pts, stats = analyze(im, ROOT)
    M = np.array(stats["matrix"])
    inverse = cv.invertAffineTransform(M)
    pts = (pts + CENTER) @ inverse[:, :2].T + inverse[:, 2]
    full = np.zeros((600, 600), np.uint8) + labels
    labels = cv.warpAffine(full, M, im.size, flags=cv.INTER_NEAREST | cv.WARP_INVERSE_MAP)

    left, right = pts[11:17].mean(0), pts[17:23].mean(0)
    mid, span, chin = (left + right) / 2, np.linalg.norm(right - left), pts[2, 1]
    source = np.array(im)
    bottom = {"face": chin + 1.05 * span, "upper": chin + 2.9 * span, "full": im.height}[scope]
    bottom = int(min(im.height, bottom))
    ys, xs = np.nonzero(source[:bottom, :, 3] > 40)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    zoom = min(500 / max(mid[0] - x0, x1 - mid[0]), 1150 / (y1 - y0))
    size = (max(1, round((x1 - x0) * zoom)), max(1, round((y1 - y0) * zoom)))
    offset = (round(W / 2 - (mid[0] - x0) * zoom), 25)

    def place(array, mode, method):
        piece = Image.fromarray(array[y0:y1, x0:x1], mode).resize(size, method)
        canvas = Image.new(mode, (W, H), 0)
        canvas.paste(piece, offset)
        return np.array(canvas)

    frame = place(source, "RGBA", Image.Resampling.LANCZOS)
    labels = place(labels, "L", Image.Resampling.NEAREST)
    pts = (pts - [x0, y0]) * zoom + offset
    D = float(span * zoom)
    rgb = frame[:, :, :3].astype(np.float32)
    gray = rgb.mean(axis=2)
    visible = frame[:, :, 3] > 100
    yy, xx = np.mgrid[:H, :W]

    eyeY = float(pts[11:23, 1].mean())
    cheeks = visible & (labels == 4) & (yy > eyeY + 0.25 * D) & (yy < eyeY + 0.7 * D) & (abs(xx - W / 2) < 0.7 * D)
    skin = np.median(rgb[cheeks] if cheeks.sum() > 30 else rgb[visible & (labels == 4)], axis=0)
    tone = np.linalg.norm(rgb - skin, axis=2)
    hair = labels == 1

    eyes, removed, layers_mask = [], np.zeros((H, W), bool), []
    for start in (11, 17):
        ring = pts[start : start + 6]
        cx, cy = (ring.min(0) + ring.max(0)) / 2
        ew, eh = np.ptp(ring[:, 0]), np.ptp(ring[:, 1])
        hull = cv.convexHull(np.int32(np.round(ring)))
        inside = cv.fillConvexPoly(np.zeros((H, W), np.uint8), hull, 1) > 0
        # Stay close to the eye: side locks beside it must not join the layer.
        reach = grow(inside, 0.09 * D) & visible
        art = reach & ((labels == 2) | ((tone > 42) & (~hair | inside)))
        _, pieces = cv.connectedComponents(np.uint8(art))
        art &= np.isin(pieces, np.unique(pieces[inside & art]))
        if (art & inside).sum() < 0.18 * max(1, inside.sum()) or eh < 0.06 * D:
            raise ValueError(HIDDEN)
        art = fill(cv.morphologyEx(np.uint8(art | inside), cv.MORPH_CLOSE, np.ones((5, 5), np.uint8)))
        art = grow(art, 0.012 * D) & visible

        core = inside & (gray < skin.mean() * 0.82)
        if core.sum() < 8:
            core = inside & (gray <= np.percentile(gray[inside], 45))
        dark = core & (gray <= np.percentile(gray[core], 40))
        ix = float(np.median(xx[dark]))
        iy = float(cy + 0.06 * eh)
        # Take the whole iris: a ring left behind would show as a white arc.
        radius = float(np.clip((np.percentile(xx[core], 94) - np.percentile(xx[core], 6)) * 0.58, 0.3 * ew, 0.46 * ew))
        iris = ((xx - ix) ** 2 + (yy - iy) ** 2 < radius**2) & grow(inside, 0.015 * D) & art
        lash = art & (gray < min(95, skin.mean() * 0.48)) & (yy < iy - 0.7 * radius)
        white = art & ~iris & (gray > skin.mean() * 0.82) & (np.ptp(rgb, axis=2) < 70)
        sclera = np.median(rgb[white], axis=0) if white.sum() > 12 else np.array([244, 240, 244])
        back = frame.copy()
        back[iris & ~lash, :3] = sclera
        eyes.append(
            dict(
                art=layer(back, art),
                iris=layer(frame, iris & ~lash),
                lash=layer(frame, lash, 0.5) if lash.any() else None,
                clip=np.round(hull.reshape(-1, 2), 1).tolist(),
                cx=float(cx), cy=float(cy), w=float(ew), h=float(eh),
                ink=hexcolor(np.percentile(rgb[art], 6, axis=0)),
            )
        )
        removed |= grow(art, 0.035 * D) & (~hair | grow(art, 2))
        layers_mask.append(art)

    eyeMask = grow(layers_mask[0] | layers_mask[1], 0.02 * D)
    brows = []
    for start in (5, 8):
        line = np.int32(np.round(pts[start : start + 3]))
        band = cv.polylines(np.zeros((H, W), np.uint8), [line], False, 1, max(3, int(0.15 * D))) > 0
        art = band & visible & ~eyeMask & (tone > 34)
        art = cv.morphologyEx(np.uint8(art), cv.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
        # Keep only strokes that follow the brow line, not locks passing by.
        core = cv.polylines(np.zeros((H, W), np.uint8), [line], False, 1, max(2, int(0.04 * D))) > 0
        _, pieces = cv.connectedComponents(np.uint8(art))
        art &= np.isin(pieces, np.unique(pieces[core & art]))
        # A brow is a thin stroke: drop broad patches where a lock crosses it.
        thick = np.ones((max(5, int(0.07 * D)),) * 2, np.uint8)
        broad = cv.morphologyEx(np.uint8(visible & (tone > 34)), cv.MORPH_OPEN, thick) > 0
        art &= ~grow(broad, 2)
        art &= (xx >= line[:, 0].min() - 0.04 * D) & (xx <= line[:, 0].max() + 0.04 * D)
        # A band filled edge to edge is hair, not a separate brow: keep it still.
        if art.sum() < 12 or art.sum() > 0.6 * band.sum():
            brows.append(None)
            continue
        art = grow(art, 1) & ~eyeMask
        brows.append(layer(frame, art))
        removed |= grow(art, 0.025 * D) & ~eyeMask

    ring = pts[24:28]
    cx, cy = (ring.min(0) + ring.max(0)) / 2
    half = max(np.ptp(ring[:, 0]) / 2, 0.14 * D)
    tall = max(np.ptp(ring[:, 1]) / 2, 0.055 * D)
    zone = (((xx - cx) / (half * 1.25)) ** 2 + ((yy - cy) / (tall * 1.6)) ** 2 < 1) & visible
    around = grow(zone, 0.06 * D) & ~zone & visible & (labels == 4)
    local = np.median(rgb[around], axis=0) if around.sum() > 20 else skin
    lips = zone & (np.linalg.norm(rgb - local, axis=2) > 26)
    if lips.sum() < 6:
        lips = (((xx - cx) / half) ** 2 + ((yy - cy) / max(2, tall * 0.4)) ** 2 < 1) & visible
    lips = fill(cv.morphologyEx(np.uint8(lips), cv.MORPH_CLOSE, np.ones((5, 5), np.uint8)))
    mouth = dict(
        art=layer(frame, grow(lips, 1)),
        cx=float(cx), cy=float(cy), rx=float(half),
        ink=hexcolor(np.percentile(rgb[lips], 8, axis=0) * 0.8),
    )
    removed |= grow(lips, 0.03 * D)

    # Repair from bare skin only, so nearby hair colour cannot bleed under a lid.
    foreign = grow(removed, 0.12 * D) & ~removed & (tone > 40)
    filled = cv.inpaint(frame[:, :, :3].copy(), np.uint8(removed | foreign) * 255, 5, cv.INPAINT_TELEA)
    clean = frame[:, :, :3].copy()
    clean[removed] = filled[removed]

    # Bangs: a feathered forehead layer, sheared from its root by the player.
    top = eyeY - 0.95 * D
    low = min(e["cy"] - e["h"] / 2 for e in eyes) + 0.02 * D
    box = (yy > top) & (yy < low) & (abs(xx - W / 2) < 0.95 * D)
    bangs = hair & box & visible & ~removed
    front = None
    if bangs.sum() > 80:
        ramp = np.clip((yy - top) / (0.3 * D), 0, 1) * np.clip((0.95 * D - abs(xx - W / 2)) / (0.15 * D), 0, 1)
        soft = frame.copy()
        soft[:, :, 3] = np.uint8(frame[:, :, 3] * ramp)
        front = layer(soft, bangs)
        # Only the hanging edge can uncover skin, so only that edge is repaired.
        # Only where the layer is opaque, so no flat patch shows at its sides.
        strip = bangs & (ramp >= 1) & grow((labels == 4) & visible, 0.06 * D) & (yy > eyeY - 0.6 * D)
        repaired = clean.copy()
        repaired[strip] = skin
        clean[strip] = repaired[strip]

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
    for part in [*(p for e in eyes for p in (e["art"], e["iris"], e["lash"])), *brows, mouth["art"], info["bangs"]]:
        if part:
            piece = Image.open(io.BytesIO(base64.b64decode(part["src"].split(",", 1)[1])))
            rest.alpha_composite(piece, (part["x"], part["y"]))
    return dict(eye=eye, span=110, scale=scale, live2d=info), frame, rest


def build(data):
    keyed = cutout(decode(data["reference"]))
    parts, frame, rest = split(keyed, data["scope"])
    rig = dict(
        version=3,
        name=data["name"][:80],
        size=[W, H],
        profile=dict(scope=data["scope"], style="illustration"),
        solid=False,
        **parts,
    )
    proof = {
        "정자세 · 배경 제거": thumbnail(Image.fromarray(frame, "RGBA")),
        "Live2D 레이어 합성": thumbnail(rest),
    }
    warning = None
    if not all(parts["live2d"]["brows"]):
        warning = "눈썹 일부는 따로 분리하지 못해 고정된 상태로 표시합니다."
    return dict(message="", proof=proof, warning=warning, **package(rest, None, rig, data))


if __name__ == "__main__":
    try:
        result = build(json.load(sys.stdin))
    except (OSError, cv.error, Image.DecompressionBombError):
        result = dict(error=422, message="정자세 그림을 읽지 못했습니다. 다시 생성해 주세요.")
    except ValueError as error:
        result = dict(error=422, message=str(error))
    print(json.dumps(result))
