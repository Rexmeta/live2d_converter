import { Router, json } from "express";
import { MakePuppetBody } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
const router = Router();
const root = resolve(import.meta.dirname, "..");
const base = resolve(root, "../../.cache/puppet");
let running = false;
router.get("/puppet/view.js", async (_, res) => {
  const license = await readFile(join(root, "engine/Mochi2D-LICENSE"), "utf8");
  res
    .type("application/javascript")
    .send(
      `/* ${license} */\n` + (await readFile(join(base, "view.js"), "utf8")),
    );
});
router.post("/puppet", json({ limit: "12mb" }), async (req, res) => {
  const parsed = MakePuppetBody.safeParse(req.body);
  const fail = (message: string, status = 422) =>
    res.status(status).json({ model: "", zip: "", points: [], message });
  if (!parsed.success) {
    fail("입력값을 확인하세요.");
    return;
  }
  const { points, name, description, image } = parsed.data;
  if (
    !name.trim() ||
    name.length > 80 ||
    description.length > 4000 ||
    image.length > 11500000 ||
    (points.length &&
      (points.length !== 11 || points.some((n) => n < 0.005 || n > 0.995)))
  ) {
    fail("이미지 용량이나 기준점 위치를 확인하세요.");
    return;
  }
  if (running) {
    fail("다른 변환이 진행 중입니다. 잠시 후 다시 시도하세요.", 429);
    return;
  }
  running = true;
  let dir = "";
  try {
    dir = await mkdtemp(join(tmpdir(), "puppet-"));
    const result = await new Promise<string>((ok, no) => {
      const child = execFile(
        "python3",
        [resolve(root, "engine/generate.py")],
        {
          cwd: dir,
          timeout: 90000,
          maxBuffer: 36 * 1024 * 1024,
          env: {
            PATH: process.env.PATH,
            HOME: dir,
            PYTHONPATH: join(base, "testlibs"),
            JAVA_TOOL_OPTIONS: "-Xmx768m",
            LANG: "C.UTF-8",
          },
        },
        (err, out, stderr) => {
          if (err) {
            req.log.error(
              { stderr: stderr.slice(-500) },
              "Model creation failed",
            );
            no(err);
          } else ok(out);
        },
      );
      child.stdin?.on("error", no);
      child.stdin?.end(JSON.stringify(parsed.data));
    });
    const output = JSON.parse(result);
    res.set("Cache-Control", "no-store");
    if (output.error) fail(output.message, output.error);
    else res.json(output);
  } catch (err) {
    if ((err as { killed?: boolean }).killed)
      fail("처리 시간이 초과되었습니다. 작은 이미지로 다시 시도하세요.", 504);
    else
      fail(
        points.length
          ? "모델 생성 엔진이 중단되었습니다. 잠시 후 다시 시도하세요."
          : "얼굴 분석 엔진을 실행할 수 없습니다. 잠시 후 다시 시도하세요.",
        500,
      );
  } finally {
    running = false;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});
export default router;
