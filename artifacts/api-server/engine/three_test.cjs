// Optional browser smoke test. Supply a neutral, useThree=true player and
// Playwright with Chromium on the development machine, never in production.
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const { resolve } = require("node:path");

async function run(file) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 835 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.context().setOffline(true);
    const open = async () => {
      await page.goto(pathToFileURL(resolve(file)).href);
      await page.waitForFunction(
        () =>
          window.IruMotion?.renderer?.() &&
          document.querySelector("section canvas").width > 300,
      );
    };
    await open();
    const result = await page.evaluate(() => {
      const current = IruMotion.renderer();
      IruMotion.pause(true);
      const images = new Set();
      for (const style of [
        "anime",
        "cel",
        "caricature",
        "atelier",
        "romance",
        "cat",
      ]) {
        if (!IruMotion.style(style)) throw Error(style);
        for (const yaw of [-24, 24]) {
          render(
            { ...blank(), hair: 0.5, jaw: 0.55, tilt: 0.2 },
            { ...lens.read(), yaw },
          );
          const pixels = canvas
            .getContext("2d")
            .getImageData(0, 0, canvas.width, canvas.height).data;
          if (!pixels.some((v, i) => i % 4 === 3 && v > 100))
            throw Error("Empty frame");
          images.add(canvas.toDataURL());
        }
      }
      return [
        current,
        images.size,
        IruMotion.renderer("flat"),
        IruMotion.renderer("three"),
        IruMotion.renderer(),
      ];
    });
    assert.deepEqual(result, ["three", 12, true, true, "three"]);
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind.includes("webgl")
          ? null
          : original.call(this, kind, ...args);
      };
    });
    await open();
    assert.deepEqual(
      await page.evaluate(() => [
        IruMotion.renderer(),
        IruMotion.renderer("three"),
        document.querySelector("#renderThree").disabled,
        canvas.toDataURL().length > 5000,
      ]),
      ["flat", false, true, true],
    );
    assert.deepEqual(errors, []);
    console.log(
      "Offline 2.5D, six styles, camera, mode switch and software fallback passed",
    );
  } finally {
    await browser.close();
  }
}
if (!process.argv[2])
  throw Error("Usage: node three_test.cjs path/to/index.html");
run(process.argv[2]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
