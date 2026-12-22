// Run with node scripts/verify-airi.mjs card.zip [...]. Only public source is
// downloaded. No user file is sent, and no Cubism SDK is installed by this test.
import { build } from "esbuild";
import { readFile, writeFile, mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
import JSZip from "jszip";
const rev = "15ccd04a7ffe50ff94c28d12e35b44c65c3453c4";
const dir = await mkdtemp(join(tmpdir(), "airi-"));
const files = [
  "stage-ui/src/services/airi-card-import-export.ts",
  "stage-ui/src/services/avatar-model.ts",
  "stage-ui/src/types/airiCard.ts",
  "stage-ui/src/libs/voice/wake-words.ts",
  "stage-ui/src/stores/display-models.ts",
  "stage-ui-live2d/src/utils/live2d-validator.ts",
  "stage-ui-live2d/src/utils/decode-zip-filename.ts",
  "ccc/src/export/json.ts",
];
try {
  for (const path of files) {
    const dest = join(dir, path);
    await mkdir(dirname(dest), { recursive: true });
    let text = execFileSync(
      "curl",
      [
        "--max-time",
        "25",
        "--retry",
        "2",
        "-fsSL",
        `https://raw.githubusercontent.com/moeru-ai/airi/${rev}/packages/${path}`,
      ],
      { encoding: "utf8" },
    );
    // Isolate the format enum from the Vue store. AIRI receives our test store below.
    if (path.endsWith("display-models.ts"))
      text = text.match(/export enum DisplayModelFormat \{[^}]*\}/)[0];
    await writeFile(dest, text);
  }
  const outfile = join(dir, "check.cjs");
  await build({
    stdin: {
      contents: `export {importAiriCardPackage} from './${files[0]}';export {validateLive2DZip} from './${files[5]}';`,
      resolveDir: dir,
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    alias: { "@proj-airi/ccc": join(dir, files.at(-1)) },
    nodePaths: [join(import.meta.dirname, "node_modules")],
  });
  const { importAiriCardPackage, validateLive2DZip } = (await import(outfile))
    .default;
  async function check(file) {
    let report;
    const displayModelsStore = {
      async addDisplayModel(format, model) {
        assert.equal(format, "live2d-zip");
        report = await validateLive2DZip(model);
        return { id: "local-asset", format };
      },
    };
    const card = await importAiriCardPackage({ file, displayModelsStore });
    const ext = card.data.extensions.airi;
    assert.equal(ext.avatarModels[0].displayModelId, "local-asset");
    assert.equal(ext.avatarModels[0].type, "live2d");
    assert.equal(ext.defaultAvatarModelId, ext.avatarModels[0].id);
    return report;
  }
  for (const name of process.argv.slice(2)) {
    const bytes = await readFile(name);
    const report = await check(new File([bytes], basename(name)));
    console.log(name, JSON.stringify(report));
    assert.equal(report.status, "VALID");
    const outer = await JSZip.loadAsync(bytes);
    const path = "models/body-model.zip";
    const inner = await JSZip.loadAsync(
      await outer.file(path).async("uint8array"),
    );
    inner.remove(Object.keys(inner.files).find((p) => p.endsWith(".moc3")));
    outer.file(path, await inner.generateAsync({ type: "uint8array" }));
    const bad = await check(
      new File(
        [await outer.generateAsync({ type: "uint8array" })],
        "broken.zip",
      ),
    );
    assert.equal(bad.status, "INVALID");
    console.log("Missing MOC3 correctly rejected");
  }
} finally {
  await rm(dir, { force: true, recursive: true });
}
