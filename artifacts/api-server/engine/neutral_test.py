"""Regression tests using local models and the production pose/ZIP compiler."""

import io
import base64
import json
import subprocess
import zipfile
from pathlib import Path
import numpy as np
from PIL import Image
from prepare import prepare, encode
from identity_test import unpack
from fitting import draw
from studio import studio

HERE = Path(__file__).resolve().parent
OPTIONS = dict(name="Iru", style="illustration", scope="upper")


def convert(image, scope="upper", art_style="atelier"):
    source = prepare(dict(image=encode(image)))
    data = dict(
        OPTIONS,
        scope=scope,
        profile=source["profile"],
        reference=source["image"],
        neutral=True,
        artStyle=art_style,
        useThree=art_style == "anime",
    )
    result = studio(data)
    rig = unpack(result)
    assert "identity" not in rig and source["image"] not in result["model"]
    assert "texture" not in rig and "function neutralDesign" in result["model"]
    assert result["metrics"]["finalResidual"] <= result["metrics"]["initialResidual"]
    n = rig["neutral"]
    assert n["artStyle"] == art_style
    print(
        scope,
        n["sourcePose"]["roll"],
        n["hair"]["lengths"],
        result["metrics"],
        flush=True,
    )
    assert [e["y"] for e in n["face"]["eyes"]] == [0, 0]
    assert (
        n["skeleton"]["neck"]
        < n["skeleton"]["shoulder"]
        < n["skeleton"]["elbow"]
        < n["skeleton"]["wrist"]
    )
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(result["zip"]))) as archive:
        assert bool(rig.get("useThree")) == data["useThree"]
        for file in ("source/three.js", "source/three-stage.js"):
            assert (file in archive.namelist()) == data["useThree"]
        if data["useThree"]:
            bundle = archive.read("source/three.js")
            assert b"MIT License" in bundle and bundle in archive.read("index.html")
            assert archive.read("source/three-stage.js") == (HERE / "motion/three-stage.js").read_bytes()
        else:
            assert "var IruThree=" not in result["model"]
        for script in ("neutral.js", "anime.js"):
            assert archive.read("source/" + script) == (HERE / "motion" / script).read_bytes()
            assert archive.read("source/" + script) in archive.read("index.html")
    subprocess.run(
        ["node", str(HERE / "neutral_test.cjs")],
        input=json.dumps(rig).encode(),
        check=True,
    )
    return rig, source


def run():
    im = Image.open(HERE.parents[1] / "iru/assets/images/iru.png").convert("RGBA")
    rig, source = convert(im, art_style="anime")
    n = rig["neutral"]
    assert all(n["hair"]["tied"]) and n["hair"]["pins"]
    assert n["outfit"]["bow"] and n["outfit"]["contrast"] and not n["outfit"]["tie"]
    assert (
        min(n["hair"]["lengths"]) > 165 and abs(np.diff(n["hair"]["lengths"])[0]) < 30
    )
    # Closing the eyes and opening the mouth cannot affect the coat.
    base = np.array(draw(rig)[0]).astype(float)
    talk = np.array(draw(dict(rig, sample=dict(jaw=1, lid=1)))[0])
    diff = np.abs(base - talk).mean(2)
    assert not diff[rig["eye"] + 240 :].any()
    for x, y in [(-55, 0), (55, 0), (0, n["face"]["mouth"]["y"])]:
        u, v = round(512 + x * rig["scale"]), round(rig["eye"] + y * rig["scale"])
        assert diff[v - 14 : v + 14, u - 14 : u + 14].mean() > 10
    # Tilt the same input in the opposite direction. Head and shoulder axes
    # must not inherit the captured rotation in any scope.
    rotated = im.rotate(-17, resample=Image.Resampling.BICUBIC, expand=True)
    tilted, _ = convert(rotated, "face", "romance")
    assert 12 < tilted["neutral"]["sourcePose"]["roll"] - n["sourcePose"]["roll"] < 22
    assert tilted["neutral"]["outfit"]["bow"]
    # Same palette, short haircut and jacket. Sleeves are not hair.
    profile = dict(
        source["profile"],
        long=False,
        fringe=False,
        jacket=True,
        eyeSpan=0.425,
        jawWidth=0.74,
        eyeSize=0.88,
    )
    short = draw(unpack(studio(dict(OPTIONS, profile=profile))))[0]
    short.thumbnail((540, 620))
    other, _ = convert(short, "full", "cat")
    other = other["neutral"]
    assert max(other["hair"]["lengths"]) < 60 and not any(other["hair"]["tied"])
    assert not other["outfit"]["bow"] and other["outfit"]["tie"]
    assert abs(other["face"]["width"] - n["face"]["width"]) > 12
    # A blank upload may not fall back to a stock face.
    try:
        studio(
            dict(
                OPTIONS,
                profile=source["profile"],
                reference=encode(Image.new("RGBA", (320, 320))),
                neutral=True,
            )
        )
    except ValueError:
        pass
    else:
        raise AssertionError("Blank image accepted")


if __name__ == "__main__":
    run()
