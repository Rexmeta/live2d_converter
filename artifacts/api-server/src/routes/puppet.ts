import { Router, json } from "express";
import { MakePuppetBody, type PuppetInput } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
const router = Router();
const root = resolve(import.meta.dirname, "..");
const base = resolve(root, "../../.cache/puppet");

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
  original?: string;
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

const jobs = new Map<string, Job>();
const active = () => [...jobs.values()].some((j) => !j.result && !j.failure);

function engine(
  input: unknown,
  timeout: number,
  script: string,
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
function proofs(job: Job, output: Output) {
  for (const [name, image] of Object.entries(
    (output.proof ?? {}) as Record<string, string>,
  ))
    record(
      job,
      `${name} · ${output.error && name === "기준 그림" ? "구도 확인 필요" : "미리보기"}`,
      !!output.error && name === "기준 그림",
      image,
    );
  delete output.proof;
}
async function generate(data: PuppetInput, job: Job, id: string) {
  if (!data.masterId) {
    job.stage = "prepare";
    job.advice =
      "한 명의 정면 이미지를 선택해 주세요. 원본 밖 신체는 AI 완성을 켜야 추가됩니다.";
    record(job, "원본 배경 제거 · 캐릭터 윤곽 검사");
    const opts = {
      scope: data.scope ?? "original",
      style: data.style ?? "original",
    };
    let out = await engine(
      { ...opts, image: data.image, reference: !!data.complete },
      45000,
      "prepare",
    );
    proofs(job, out);
    if (out.error) throw new Failure(out.message, out.error);
    if (data.complete) {
      record(job, "AI로 부족한 범위와 화풍 완성 중 · 이미지 편집 1회");
      let image: string;
      try {
        const { completeCharacter } =
          await import("@workspace/integrations-openai-ai-server");
        image = await completeCharacter(
          out.image as string,
          opts.scope,
          opts.style,
          data.description,
        );
      } catch {
        throw new Failure(
          "AI로 캐릭터를 완성하지 못했습니다. 잠시 후 다시 시도하거나 AI 완성을 끄고 원본 범위를 선택하세요.",
          502,
        );
      }
      record(job, "완성 이미지 수신 · 배경 재분리와 구도 검사");
      out = await engine(
        { image, scope: opts.scope, style: "original" },
        45000,
        "prepare",
      );
      proofs(job, out);
      if (out.error) throw new Failure(out.message, out.error);
    }
    job.original = out.image as string;
    record(job, "캐릭터 완성 · 확인 후 동작 기준점을 찾습니다.");
    job.result = {
      prepared: true,
      masterId: id,
      preview: job.original,
      width: out.width,
      height: out.height,
      points: [],
      message: out.message,
      model: "",
      zip: "",
    };
    return;
  }
  const previous = jobs.get(data.masterId);
  if (!previous || previous.userId !== job.userId)
    throw new Failure("캐릭터 보관 시간이 지났습니다. 다시 준비하세요.", 410);
  const image = previous.original;
  if (!image)
    throw new Failure("캐릭터 보관 시간이 지났습니다. 다시 준비하세요.", 410);
  if (!data.points.length) {
    job.stage = "portrait";
    job.advice = "눈과 입이 보이는 정면 캐릭터를 선택하세요.";
    record(job, "캐릭터 윤곽과 표정 기준점 분석");
    const output = await engine({ image }, 60000, "pixel");
    if (output.error) throw new Failure(output.message, output.error);
    job.original = image;
    record(job, "동작 기준점 계산 완료 · 위치를 확인하세요.");
    if (output.message) record(job, output.message, true);
    job.result = { ...output, masterId: id };
    return;
  }
  job.stage = "rig";
  job.advice = "눈·입·턱이 캐릭터 안에 있는지 확인하고 위치를 조정하세요.";
  record(job, "단일 표면에 표정·시선·음성 제어 연결");
  let scenery: string | undefined;
  if (data.backdrop === "custom") {
    if (!data.scenery) throw new Failure("배경 이미지를 선택하세요.");
    const bg = await engine(
      { image: data.scenery, background: true },
      18000,
      "prepare",
    );
    if (bg.error) throw new Failure(bg.message, bg.error);
    scenery = bg.image as string;
  }
  record(
    job,
    data.volume ? "3D 입체 메시와 텍스처 생성" : "2D 라이브 표면 생성",
  );
  const built = await engine(
    {
      volume: !!data.volume,
      backdrop: data.backdrop,
      scenery,
      image,
      points: data.points,
      name: data.name,
      description: data.description,
    },
    110000,
    "studio",
  );
  proofs(job, built);
  if (built.error) throw new Failure(built.message, built.error);
  job.result = {
    points: data.points,
    message: "",
    zip: built.zip as string,
    model: built.model as string,
  };
  job.stage = "done";
  record(job, "실시간 장면과 카메라 · 독립 실행 파일 생성 완료");
}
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
    const fields = [
      "왼쪽 눈 가로 위치",
      "왼쪽 눈 세로 위치",
      "오른쪽 눈 가로 위치",
      "오른쪽 눈 세로 위치",
      "입 가로 위치",
      "입 세로 위치",
      "턱 가로 위치",
      "턱 세로 위치",
      "눈 크기",
      "입 크기",
      "얼굴 크기",
    ];
    const badPoint = (index: number) =>
      fail(
        `${fields[index] ?? "기준점"} 값을 읽을 수 없습니다. 위치 초기화를 누른 뒤 다시 조정하세요.`,
      );
    if (!parsed.success) {
      const [field, index] = parsed.error.issues[0].path;
      if (field === "points") badPoint(Number(index));
      else if (field === "image")
        fail(
          "이미지가 전달되지 않았습니다. 뒤로 가서 이미지를 다시 선택하세요.",
        );
      else if (field === "name" || field === "description")
        fail(
          "캐릭터 이름이나 설명을 읽을 수 없습니다. 뒤로 가서 다시 입력하세요.",
        );
      else fail("보정 설정을 읽을 수 없습니다. 앱을 새로고침해 주세요.");
      return;
    }
    const { points, name, description, image } = parsed.data;
    if (!name.trim() || name.length > 80)
      return void fail("캐릭터 이름을 1~80자로 입력하세요.");
    if (description.length > 4000)
      return void fail("캐릭터 설명을 4,000자 이내로 줄이세요.");
    if ((!image && !parsed.data.masterId) || image.length > 11500000)
      return void fail("8MB 이하 이미지를 선택하세요.");
    if (points.length && !parsed.data.masterId)
      return void fail("완성한 캐릭터를 먼저 확인하세요.");
    if (points.length) {
      if (points.length !== fields.length)
        return void fail(
          "기준점이 부족합니다. 뒤로 가서 이미지를 다시 분석하세요.",
        );
      const invalid = points.findIndex((n) => n < 0.005 || n > 0.995);
      if (invalid >= 0) return void badPoint(invalid);
      if (points[0] >= points[2])
        return void fail(
          "화면 기준으로 왼쪽 눈을 오른쪽 눈보다 왼쪽에 놓으세요.",
        );
      if (points[5] <= Math.max(points[1], points[3]))
        return void fail("입 중심을 양쪽 눈보다 아래에 놓으세요.");
      if (points[7] <= points[5])
        return void fail("턱 중심을 입 아래에 놓으세요.");
    }
    if (active()) {
      fail("다른 변환이 진행 중입니다. 잠시 후 다시 시도하세요.", 429);
      return;
    }
    res.set("Cache-Control", "no-store");
    {
      const { userId } = req as AuthedRequest;
      const id = randomUUID();
      const job: Job = {
        userId,
        history: [],
        stage: "start",
        updated: Date.now(),
      };
      jobs.set(id, job);
      generate(parsed.data, job, id)
        .catch((err) => {
          job.failure =
            err instanceof Failure
              ? { status: err.status, message: err.message }
              : { status: 500, message: "장면 생성 엔진이 중단되었습니다." };
          if (job.history.at(-1)?.text !== job.failure.message)
            record(job, job.failure.message, true);
          req.log.error(
            { stage: job.stage, status: job.failure.status },
            "Model creation failed",
          );
        })
        .finally(() => {
          job.updated = Date.now();
          setTimeout(
            () => jobs.delete(id),
            (job.original || !points.length ? 60 : 15) * 60 * 1000,
          ).unref();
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
  },
);
export default router;
