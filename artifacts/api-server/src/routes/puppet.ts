import { Router, json } from "express";
import { MakePuppetBody } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { draw, titles, guidance, type Drawing } from "../lib/redraw";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { loadAccess } from "./settings";
import { GeminiError, type GeminiAccess } from "../lib/gemini";
const router = Router();
const root = resolve(import.meta.dirname, "..");
const base = resolve(root, "../../.cache/puppet");
const MAX_REDRAWS = 2;

type Output = {
  error?: number;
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
  history: Entry[];
  advice?: string;
  result?: Result | Output;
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

function engine(
  input: unknown,
  timeout: number,
  script = "generate",
  progress?: (text: string) => void,
): Promise<Output> {
  return mkdtemp(join(tmpdir(), "puppet-")).then((dir) =>
    new Promise<Output>((ok, no) => {
      const child = execFile(
        "python3",
        [resolve(root, `engine/${script}.py`)],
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
          } else {
            try {
              ok(JSON.parse(out));
            } catch {
              no(new Error("engine response"));
            }
          }
        },
      );
      child.stderr?.on("data", (chunk) => {
        if (String(chunk).includes("IRU_COMPILE"))
          progress?.("레이어 조립 완료 · 모델 파일 변환");
        if (String(chunk).includes("IRU_VERIFY"))
          progress?.("눈 깜박임 · 입 · 고개 · 호흡 검사");
      });
      child.stdin?.on("error", no);
      child.stdin?.end(JSON.stringify(input));
    }).finally(() => rm(dir, { recursive: true, force: true })),
  );
}

type Entry = { at: number; text: string; image?: string; warning?: boolean };
function record(job: Job, text: string, warning = false, image?: string) {
  job.updated = Date.now();
  job.history.push({ at: job.updated, text, warning, image });
}
async function generate(
  data: {
    image: string;
    name: string;
    description: string;
    points: number[];
    repair?: boolean;
  },
  job: Job,
  access: GeminiAccess,
) {
  record(job, `참조 이미지 준비 · ${access.model}`);
  const prepared = await engine({ ...data, mode: "prepare" }, 40000);
  if (prepared.error) throw new Failure(prepared.message, prepared.error);
  const reference = Buffer.from(prepared.reference as string, "base64");
  async function checked(name: Drawing, extra?: Buffer) {
    let previous = "";
    job.stage = name;
    job.advice = guidance[name];
    for (let attempt = 0; ; attempt++) {
      const label =
        titles[name] + (attempt ? ` · 재생성 ${attempt}/${MAX_REDRAWS}` : "");
      record(job, `${label} 그리는 중`);
      let raw: Buffer;
      try {
        raw = await draw(
          access,
          name,
          extra ? [reference, extra] : [reference],
          previous,
          (text) => record(job, `${label}: ${text}`, true),
        );
      } catch (e) {
        if (e instanceof GeminiError) {
          job.advice =
            e.status === 429
              ? "사용 한도를 확인한 뒤 다시 시도하세요."
              : e.status === 422
                ? "설정에서 키와 선택 모델의 사용 권한을 확인하세요. 정책 거절이면 다른 이미지를 사용하세요."
                : "잠시 후 다시 시도하거나 설정에서 이미지 모델을 변경하세요.";
          throw new Failure(`${label} 요청: ${e.message}`, e.status);
        }
        throw new Failure(
          `${label}: Gemini 응답을 받지 못했습니다. 잠시 후 다시 시도하세요.`,
          502,
        );
      }
      record(
        job,
        `${label} 수신 · ${name === "parts" ? "행과 개수" : name === "base" ? "머리와 목 경계" : name === "hair" ? "몸체 정렬" : "파일"} 검사`,
      );
      const check = await engine(
        {
          name,
          image: raw.toString("base64"),
          base: name === "hair" ? extra?.toString("base64") : undefined,
        },
        30000,
        "inspect_sheet",
      );
      record(
        job,
        `${label}${check.png ? " · 검사 통과" : `: ${check.message}`}`,
        !check.png,
        check.preview as string | undefined,
      );
      if (check.png) return Buffer.from(check.png as string, "base64");
      previous = check.message;
      if (attempt >= MAX_REDRAWS || name === "portrait")
        throw new Failure(`${label}: ${previous}`);
    }
  }
  if (data.repair) {
    const portrait = await checked("portrait");
    record(job, "보정본에서 눈·입·턱 다시 분석");
    const result = await engine(
      { ...data, image: portrait.toString("base64"), repair: false },
      90000,
    );
    if (result.error)
      throw new Failure(`보정본 분석: ${result.message}`, result.error);
    job.result = result;
    record(
      job,
      result.review
        ? `보정본 검사: ${result.message}`
        : "보정본 기준점 확인 완료",
      Boolean(result.review),
    );
    return;
  }
  const layout = await engine({ name: "layout" }, 15000, "inspect_sheet");
  const base = await checked("base");
  const hair = await checked("hair", base);
  const parts = await checked(
    "parts",
    Buffer.from(layout.png as string, "base64"),
  );
  job.stage = "rig";
  job.advice =
    "파츠 보정 화면에서 양쪽 눈과 입, 턱 중심을 확인하세요. 위치가 정확한데도 반복되면 생성 기록의 마지막 단계와 오류 문구를 알려 주세요.";
  record(job, "레이어 조립 · Live2D 변환 시작");
  const built = await engine(
    {
      ...data,
      mode: "build",
      sheets: {
        base: base.toString("base64"),
        hair: hair.toString("base64"),
        parts: parts.toString("base64"),
      },
    },
    90000,
    "generate",
    (text) => record(job, text),
  );
  if (built.error) throw new Failure(built.message, built.error);
  job.result = {
    points: data.points,
    message: "",
    zip: built.zip as string,
    model: built.model as string,
  };
  job.stage = "done";
  record(job, "움직임 검사 통과 · ZIP 생성 완료");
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
      history: job.history,
      advice: job.advice,
    });
  } else {
    res.json(
      job.result
        ? { ...job.result, history: job.history }
        : {
            history: job.history,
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

router.post(
  "/puppet",
  requireAuth,
  json({ limit: "12mb" }),
  async (req, res) => {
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
    if (points.length || parsed.data.repair) {
      const { userId } = req as AuthedRequest;
      const access = await loadAccess(userId);
      if (!access) {
        fail("Gemini API 키가 없습니다. 설정 탭에서 키를 등록하세요.", 428);
        return;
      }
      const id = randomUUID();
      const job: Job = {
        userId,
        history: [],
        stage: "start",
        updated: Date.now(),
      };
      jobs.set(id, job);
      generate(parsed.data, job, access)
        .catch((err) => {
          job.failure =
            err instanceof Failure
              ? { status: err.status, message: err.message }
              : { status: 500, message: "모델 생성 엔진이 중단되었습니다." };
          if (job.history.at(-1)?.text !== job.failure.message)
            record(job, job.failure.message, true);
          req.log.error(
            { stage: job.stage, status: job.failure.status },
            "Model creation failed",
          );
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
      else
        fail(
          "얼굴 분석 엔진을 실행할 수 없습니다. 잠시 후 다시 시도하세요.",
          500,
        );
    } finally {
      analyzing = false;
    }
  },
);
export default router;
