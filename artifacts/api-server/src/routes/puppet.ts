import { Router, json } from "express";
import { MakePuppetBody } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import {
  redrawSheets,
  redrawSheet,
  type SheetName,
  type Sheets,
} from "../lib/redraw";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { loadAccess } from "./settings";
import { GeminiError, type GeminiAccess } from "../lib/gemini";
const router = Router();
const root = resolve(import.meta.dirname, "..");
const base = resolve(root, "../../.cache/puppet");
const MAX_REDRAWS = 2;

type Output = {
  error?: number;
  sheet?: SheetName;
  message: string;
  [key: string]: unknown;
};
type Result = {
  points: number[];
  message: string;
  zip: string;
  model: string;
};
type Job = {
  userId: string;
  stage: string;
  result?: Result;
  failure?: { status: number; message: string };
  updated: number;
};
class Failure extends Error {
  constructor(
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}

let analyzing = false;
const jobs = new Map<string, Job>();
const active = () => [...jobs.values()].some((j) => !j.result && !j.failure);

function engine(input: unknown, timeout: number): Promise<Output> {
  return mkdtemp(join(tmpdir(), "puppet-")).then(
    (dir) =>
      new Promise<Output>((ok, no) => {
        const child = execFile(
          "python3",
          [resolve(root, "engine/generate.py")],
          {
            cwd: dir,
            timeout,
            maxBuffer: 80 * 1024 * 1024,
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
              console.error("engine failed", stderr.slice(-500));
              no(err);
            } else ok(JSON.parse(out));
          },
        );
        child.stdin?.on("error", no);
        child.stdin?.end(JSON.stringify(input));
      }).finally(() => rm(dir, { recursive: true, force: true })),
  );
}

async function generate(
  data: { image: string; name: string; description: string; points: number[] },
  job: Job,
  access: GeminiAccess,
) {
  const touch = (stage: string) => {
    job.stage = stage;
    job.updated = Date.now();
  };
  touch("prepare");
  const prepared = await engine({ ...data, mode: "prepare" }, 40000);
  if (prepared.error) throw new Failure(prepared.message, prepared.error);
  const reference = Buffer.from(prepared.reference as string, "base64");
  touch("draw");
  let sheets: Sheets;
  try {
    sheets = await redrawSheets(access, reference, touch);
    for (let attempt = 0; ; attempt++) {
      touch("rig");
      const built = await engine(
        {
          ...data,
          mode: "build",
          sheets: Object.fromEntries(
            Object.entries(sheets).map(([k, v]) => [k, v.toString("base64")]),
          ),
        },
        90000,
      );
      if (!built.error) {
        job.result = {
          points: data.points,
          message: "",
          zip: built.zip as string,
          model: built.model as string,
        };
        touch("done");
        return;
      }
      if (!built.sheet || attempt >= MAX_REDRAWS)
        throw new Failure(
          built.sheet
            ? "캐릭터 파츠를 안정적으로 그리지 못했습니다. 다른 이미지로 다시 시도하세요."
            : built.message,
          built.error,
        );
      touch("draw");
      const names: SheetName[] =
        built.sheet === "base" ? ["base", "hair"] : [built.sheet];
      for (const name of names)
        sheets[name] = await redrawSheet(access, name, reference, sheets.base);
    }
  } catch (err) {
    if (err instanceof Failure) throw err;
    if (err instanceof GeminiError) throw new Failure(err.message, err.status);
    console.error("image generation failed", err);
    throw new Failure(
      "이미지 생성 서비스를 사용할 수 없습니다. 잠시 후 다시 시도하세요.",
      502,
    );
  }
}

router.get("/puppet/view.js", async (_, res) => {
  const license = await readFile(join(root, "engine/Mochi2D-LICENSE"), "utf8");
  res
    .type("application/javascript")
    .send(
      `/* ${license} */\n` + (await readFile(join(base, "view.js"), "utf8")),
    );
});

router.get("/puppet/jobs/:id", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store");
  const job = jobs.get(String(req.params.id));
  if (!job || job.userId !== (req as AuthedRequest).userId) {
    res.status(404).json({
      points: [],
      model: "",
      zip: "",
      message: "생성 작업을 찾을 수 없습니다. 다시 시작하세요.",
    });
  } else if (job.failure) {
    res.status(job.failure.status).json({
      points: [],
      model: "",
      zip: "",
      message: job.failure.message,
    });
  } else {
    res.json(
      job.result ?? {
        points: [],
        model: "",
        zip: "",
        message: "",
        job: req.params.id,
        stage: job.stage,
      },
    );
  }
});

router.post("/puppet", requireAuth, json({ limit: "12mb" }), async (req, res) => {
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
  if (analyzing || active()) {
    fail("다른 변환이 진행 중입니다. 잠시 후 다시 시도하세요.", 429);
    return;
  }
  res.set("Cache-Control", "no-store");
  if (points.length) {
    const { userId } = req as AuthedRequest;
    const access = await loadAccess(userId);
    if (!access) {
      fail("Gemini API 키가 없습니다. 설정 탭에서 키를 등록하세요.", 428);
      return;
    }
    const id = randomUUID();
    const job: Job = { userId, stage: "start", updated: Date.now() };
    jobs.set(id, job);
    generate(parsed.data, job, access)
      .catch((err) => {
        job.failure =
          err instanceof Failure
            ? { status: err.status, message: err.message }
            : { status: 500, message: "모델 생성 엔진이 중단되었습니다." };
        req.log.error({ err }, "Model creation failed");
      })
      .finally(() => {
        job.updated = Date.now();
        setTimeout(() => jobs.delete(id), 15 * 60 * 1000).unref();
      });
    res.status(202).json({
      points: [],
      model: "",
      zip: "",
      message: "",
      job: id,
      stage: "start",
    });
    return;
  }
  analyzing = true;
  try {
    const output = await engine(parsed.data, 90000);
    if (output.error) fail(output.message, output.error);
    else res.json(output);
  } catch (err) {
    req.log.error({ err }, "Face analysis failed");
    if ((err as { killed?: boolean }).killed)
      fail("처리 시간이 초과되었습니다. 작은 이미지로 다시 시도하세요.", 504);
    else fail("얼굴 분석 엔진을 실행할 수 없습니다. 잠시 후 다시 시도하세요.", 500);
  } finally {
    analyzing = false;
  }
});
export default router;
