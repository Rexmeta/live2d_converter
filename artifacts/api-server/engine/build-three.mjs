// Built once during server setup. The exported player makes no CDN requests.
import { build } from "esbuild";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const root = import.meta.dirname;
const out = resolve(root, "../../../.cache/puppet");
const license = await readFile(
  resolve(root, "../node_modules/three/LICENSE"),
  "utf8",
);
const result = await build({
  entryPoints: [resolve(root, "motion/three-stage.js")],
  format: "iife",
  globalName: "IruThree",
  bundle: true,
  platform: "browser",
  target: "es2020",
  minify: true,
  write: false,
  legalComments: "inline",
  banner: { js: "/*!\n" + license + "\n*/" },
});
const source = result.outputFiles[0].text;
if (/<\/script/i.test(source)) throw Error("Invalid embedded script");
await mkdir(out, { recursive: true });
const temp = resolve(out, "three-" + process.pid + ".tmp");
await writeFile(temp, source);
await rename(temp, resolve(out, "three.js"));
