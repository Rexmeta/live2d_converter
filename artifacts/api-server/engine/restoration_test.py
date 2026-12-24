"""Development-only reproducible fixtures. Never treat this as a blind test."""

import base64
import io
import json
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

from fitting import draw
from master import thumbnail
from prepare import prepare
from studio import studio

HERE = Path(__file__).resolve().parent
SAMPLE = HERE.parents[1] / "iru/assets/images/iru.png"


def run(path, mode, scope="face", volume=False, output=None):
    raw = base64.b64encode(path.read_bytes()).decode()
    start = time.monotonic()
    src = prepare(dict(image=raw, fit=mode != "classic", depth=mode == "depth"))
    options = dict(
        name="Iru",
        style="illustration" if path == SAMPLE else "portrait",
        scope=scope,
        volume=volume,
        profile=src["profile"],
        description="플리츠 스커트" if scope == "full" else "",
    )
    result = studio(
        dict(
            **options,
            reference=src["image"],
            observation=src.get("observation"),
            depth=mode == "depth",
        )
    )
    elapsed = round(time.monotonic() - start, 3)
    payload = base64.b64decode(result["zip"])
    metrics = result["metrics"]
    print(path.name, mode, scope, volume, elapsed, len(payload), metrics, flush=True)
    if metrics:
        assert len(metrics["iterations"]) == 4 and "기존 결과" in result["proof"]
    with (
        zipfile.ZipFile(io.BytesIO(payload)) as z,
        tempfile.TemporaryDirectory() as folder,
    ):
        html = z.read("index.html").decode()
        assert html == result["model"]
        assert raw not in html and src["image"] not in html
        rig = json.loads(z.read("source/rig.json"))
        assert not set(rig) & {"reference", "matrix", "observation", "image"}
        assert bool(rig.get("head")) == (mode == "depth")
        assert ("volume" in rig) == volume
        for item in z.namelist():
            if item.startswith("source/"):
                z.extract(item, folder)
                if item.endswith(".js"):
                    assert z.read(item).decode() in html
        subprocess.run(
            ["node", str(HERE / "replay_test.mjs"), folder + "/source"], check=True
        )
        assert result["proof"]["코드 기본 포즈"] == thumbnail(draw(rig)[0])
        if output:
            output.mkdir(exist_ok=True, parents=True)
            (output / "index.html").write_text(html)
            (output / "stages.json").write_text(
                json.dumps(
                    dict(
                        profile=src["profile"],
                        observation=src.get("observation"),
                        metrics=metrics,
                    )
                )
            )
            for k, v in {**src["proof"], **result["proof"]}.items():
                (output / (k + ".jpg")).write_bytes(base64.b64decode(v))
            if rig.get("head"):
                for yaw in [-45, 0, 45]:
                    draw(
                        dict(
                            rig,
                            camera=dict(yaw=yaw),
                            sample=dict(jaw=0.8, lid=int(not yaw)),
                        )
                    )[0].save(output / f"{yaw}.png")
        return rig


if __name__ == "__main__":
    try:
        prepare(
            dict(
                image=base64.b64encode(SAMPLE.read_bytes()).decode(),
                fit=True,
                depth=True,
            )
        )
    except ValueError as e:
        assert "실사" in str(e)
    else:
        raise AssertionError("illustration accepted as photo")
    for path in [SAMPLE, *map(Path, sys.argv[1:])]:
        run(path, "classic")
        for mode in ["fit"] if path == SAMPLE else ["fit", "depth"]:
            rig = run(
                path,
                mode,
                output=HERE.parents[2]
                / "generated-artifacts"
                / "restoration"
                / path.stem
                / mode,
            )
            # Same palette, different anatomy must not collapse to one design.
            import copy

            twin = copy.deepcopy(rig)
            f = twin["profile"]["fit"]
            f["eyes"][0][0] += 9
            f["nr"] *= 0.63
            f["chin"] -= 12
            assert draw(rig)[0].tobytes() != draw(twin)[0].tobytes()
    for volume in (False, True):
        run(SAMPLE, "fit", "full", volume)
    run(SAMPLE, "fit", "upper", True)
