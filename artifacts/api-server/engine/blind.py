"""Offline, permission-gated evaluation. Keep the key separate from raters."""

import base64
import csv
import hashlib
import io
import json
import random
import sys
from pathlib import Path

from PIL import Image

from prepare import prepare
from studio import studio

KINDS = ("photo", "illustration")


def panels(manifest, folder, seed):
    rng = random.Random(seed)
    rows = list(csv.DictReader(manifest.open()))
    if any(sum(r["kind"] == kind for r in rows) < 10 for kind in KINDS):
        raise ValueError("유형별 미사용 입력 10건 이상 필요")
    used = set()
    for r in rows:
        raw = Path(r["path"]).read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        if (
            r["kind"] not in KINDS
            or not r["permission"].strip()
            or r["unused"] != "yes"
            or digest in used
        ):
            raise ValueError("유형, 사용 허가 근거, 미사용 여부와 중복 확인 필요")
        used.add(digest)
    folder.mkdir(parents=True, exist_ok=False)
    rng.shuffle(rows)
    key = {}
    for i, r in enumerate(rows):
        photo = r["kind"] == "photo"
        code = f"{i:03}"
        raw = base64.b64encode(Path(r["path"]).read_bytes()).decode()
        src = prepare(dict(image=raw, fit=True, depth=photo))
        result = studio(
            dict(
                name="blind",
                style="portrait" if photo else "illustration",
                scope="face",
                depth=photo,
                profile=src["profile"],
                observation=src["observation"],
                reference=src["image"],
            )
        )
        improved = rng.choice("AB")
        key[code] = [r["kind"], improved]
        pair = [result["proof"][k] for k in ("코드 기본 포즈", "기존 결과")]
        if improved == "B":
            pair.reverse()
        panel = Image.new("RGB", (1260, 450), "#484258")
        from PIL import ImageDraw

        for j, encoded in enumerate([result["proof"]["정렬 원본"], *pair]):
            item = Image.open(io.BytesIO(base64.b64decode(encoded)))
            panel.paste(
                item, (420 * j + (420 - item.width) // 2, 30 + (420 - item.height) // 2)
            )
            ImageDraw.Draw(panel).text(
                (420 * j + 190, 7), ["Source", "A", "B"][j], fill="white"
            )
        panel.save(folder / (code + ".png"))
    folder.with_suffix(".key.json").write_text(json.dumps(key))


def score(key, votes):
    results = {k: {} for k in key}
    for r in csv.DictReader(votes.open()):
        person = r["rater"].strip()
        answers = results[r["id"]]
        if not person or person in answers or r["choice"] not in ("A", "B"):
            raise ValueError("잘못된 평가 또는 중복")
        answers[person] = r["choice"]
    for kind in KINDS:
        total = wins = 0
        for code, (group, better) in key.items():
            if group != kind:
                continue
            votes = results[code].values()
            if len(votes) < 3:
                raise ValueError("입력마다 독립 평가자 3명 이상 필요")
            total += 1
            wins += sum(v == better for v in votes) > len(votes) / 2
        if total < 10:
            raise ValueError("표본 부족")
        print(
            kind,
            wins,
            total,
            wins / total,
            "선호 목표 충족" if wins / total >= 0.8 else "미달",
        )


if __name__ == "__main__":
    if sys.argv[1] == "prepare":
        panels(Path(sys.argv[2]), Path(sys.argv[3]), int(sys.argv[4]))
    elif sys.argv[1] == "score":
        score(json.loads(Path(sys.argv[2]).read_text()), Path(sys.argv[3]))
    else:
        raise ValueError("prepare manifest.csv folder seed | score key.json votes.csv")
