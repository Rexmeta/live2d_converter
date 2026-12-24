"""Offline end-to-end checks for a sample and a same-palette, different haircut."""

import base64
import io
import json
import zipfile
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from fitting import draw
from identity import compile_identity
from master import encode
from prepare import prepare
from studio import studio


def unpack(result):
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(result["zip"]))) as z:
        assert z.read("index.html").decode() == result["model"]
        return json.loads(z.read("source/rig.json"))


def compare(source, rig, rendered):
    identity = rig["identity"]
    zoom = rig["scale"] / identity["unit"]
    transform = np.array(
        [
            [zoom, 0, rig["size"][0] / 2 - zoom * identity["cx"]],
            [0, zoom, rig["eye"] - zoom * identity["cy"]],
        ]
    )
    target = cv.warpAffine(np.asarray(source), transform, tuple(rig["size"]))
    a, b = target[:, :, 3] > 120, rendered[:, :, 3] > 120
    overlap = (a & b).sum() / (a | b).sum()
    diff = np.abs(target[:, :, :3].astype(float) - rendered[:, :, :3])
    error = diff[a & b].mean()
    print("silhouette IoU", round(overlap, 3), "foreground MAE", round(error, 2))
    assert overlap > 0.95 and error < 14
    return target, diff.mean(2)


def convert(image, options):
    source = prepare({"image": encode(image), "identity": True})
    data = dict(
        options,
        profile=source["profile"],
        identity=True,
        observation=source["observation"],
        reference=source["image"],
    )
    result = studio(data)
    rig = unpack(result)
    assert "function identityDesign" in result["model"]
    assert data["reference"] not in result["model"] and "texture" not in rig
    rest = np.array(draw(rig)[0])
    normalized = Image.open(io.BytesIO(base64.b64decode(data["reference"])))
    target, diff = compare(normalized, rig, rest)
    return rig, data, rest, target, diff


def run():
    path = Path(__file__).resolve().parents[2] / "iru/assets/images/iru.png"
    options = {"name": "Iru", "scope": "upper", "style": "illustration"}
    rig, data, rest, target, diff = convert(Image.open(path), options)
    r, g, b, alpha = target.astype(float).transpose(2, 0, 1)
    for accent in ((r > g + 50) & (r > b + 38), (b > r + 40) & (b > g + 22)):
        region = accent & (alpha > 160)
        assert region.sum() > 2000 and diff[region].mean() < 20
    animated = np.array(draw(dict(rig, sample={"lid": 1, "jaw": 1}))[0])
    change = np.abs(animated.astype(float) - rest).mean(2)
    for part in [*rig["identity"]["eyes"], rig["identity"]["mouth"]]:
        zoom = rig["scale"] / rig["identity"]["unit"]
        x = round(rest.shape[1] / 2 + zoom * (part["cx"] - rig["identity"]["cx"]))
        y = round(rig["eye"] + zoom * (part["cy"] - rig["identity"]["cy"]))
        assert change[y - 32 : y + 32, x - 32 : x + 32].mean() > 6
    assert not change[rig["eye"] + 300 :].any()
    # Render an independent input with the same skin, hair and garment colors.
    profile = dict(
        data["profile"],
        long=False,
        fringe=False,
        jacket=True,
        eyeSpan=0.425,
        jawWidth=0.74,
        eyeSize=0.88,
    )
    short = draw(unpack(studio(dict(options, profile=profile))))[0]
    short.thumbnail((540, 620))
    other, _, second, _, _ = convert(short, options)
    a, b = rest[:, :, 3] > 120, second[:, :, 3] > 120
    assert (a & b).sum() / (a | b).sum() < 0.87
    assert other["identity"]["base"]["paths"] != rig["identity"]["base"]["paths"]
    # Do not silently substitute a stock face on unsupported inputs.
    data["observation"]["matrix"][0][0] = 6
    try:
        compile_identity({"profile": options}, data)
    except ValueError as error:
        assert "정면" in str(error)
    else:
        raise AssertionError("tiny face accepted")


if __name__ == "__main__":
    run()
