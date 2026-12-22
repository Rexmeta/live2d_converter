import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { loadModelFromDisk } from "../../../.cache/puppet/mochi.mjs";
import { strict as assert } from "node:assert";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const dir = await mkdtemp(tmpdir() + "/verify-");
let prev;
try {
  for (const file of process.argv.slice(2)) {
    const data = unzipSync(readFileSync(file));
    const json = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
    const manifest = json(data["manifest.json"]);
    assert.equal(manifest.format, "airi-character-card");
    assert.equal(manifest.version, 1);
    assert.equal(manifest.card.spec, "chara_card_v3");
    const card = json(data[manifest.card.path]);
    assert.equal(card.spec, manifest.card.spec);
    assert.equal(card.spec_version, "3.0");
    assert(card.data.name);
    const res = manifest.resources.displayModel;
    assert.equal(res.format, "live2d-zip");
    const body = data[res.path];
    const inner = unzipSync(body);
    const settings = json(inner["avatar.model3.json"]).FileReferences;
    for (const f of [
      settings.Moc,
      settings.Physics,
      ...settings.Textures,
      ...settings.Expressions.map((e) => e.File),
      ...Object.values(settings.Motions)
        .flat()
        .map((e) => e.File),
    ])
      assert(inner[f].length);
    assert.notDeepEqual(inner[settings.Moc], prev);
    prev = inner[settings.Moc];
    const path = dir + "/model.zip";
    await writeFile(path, body);
    const m = await loadModelFromDisk(path);
    m.setEffect("idle", false);
    m.setEffect("eyeBlink", false);
    m.setEffect("breath", false);
    m.setEffect("physics", false);
    for (const expression of settings.Expressions) {
      await m.setExpression(expression.Name);
      m.update(0.2);
      m.clearExpression();
      m.update(1);
    }
    console.log(file, settings.Expressions.length, "expressions loaded");
    for (const name of Object.keys(settings.Motions)) {
      assert(await m.startMotion(name, 0, { priority: 3 }));
      let moved = false;
      const snapshot = () => m.instance.drawableVertices.map((a) => [...a]);
      m.update(0);
      const a = snapshot();
      for (let i = 0; i < 90; i++) {
        m.update(1 / 30);
        const b = snapshot();
        if (a.some((ar, i) => ar.some((v, j) => Math.abs(v - b[i][j]) > 1e-5)))
          moved = true;
      }
      assert(moved, name);
      console.log(file, name, "animated");
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
