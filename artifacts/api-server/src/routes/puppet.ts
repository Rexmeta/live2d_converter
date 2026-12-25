import { Router, json } from "express";
import { MakePuppetBody, type PuppetInput } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { accountModel } from "../lib/aiModels";
import { userGeminiKey } from "../lib/geminiKey";
const router = Router();
const root = resolve(import.meta.dirname, "..");
const base = resolve(root, "../../.cache/puppet");

type Output = {
  error?: number;
  message: string;
  [key: string]: unknown;
};
type Result = {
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
  delivered?: boolean;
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

// Development restarts wait for running jobs and for the app to collect their
// results, because both live only in memory.
let draining = false;
export const setDraining = (value: boolean) => {
  draining = value;
};
export const isIdle = () =>
  [...jobs.values()].every(
    (j) =>
      (j.result || j.failure) &&
      // Give up on a result nobody collects (app closed).
      (j.delivered || Date.now() - j.updated > 60_000),
  );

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
async function generate(data: PuppetInput, job: Job) {
  job.stage = "design";
  job.advice =
    "한 사람의 얼굴과 헤어스타일이 선명하게 보이는 참고 이미지를 선택하세요.";
  record(job, "배경 제외 · 캐릭터 외형 분석");
  // Confirmed outlines on an already drawn portrait: no AI call, only layering.
  if (data.restoration === "identity" && data.parts)
    return buildLive2d(data, job);
  const neutral = data.restoration === "neutral";
  if (data.useThree && !neutral)
    throw new Failure("Three.js 2.5D는 정자세 모드에서 사용할 수 있습니다.");
  if (
    neutral &&
    (data.volume ||
      data.description.trim() ||
      (data.style && data.style !== "illustration"))
  )
    throw new Failure(
      "정자세는 일러스트 2D와 2.5D를 지원합니다. 외형 변경이나 입체 3D는 다시 그리기를 선택하세요.",
    );
  const identity =
    data.restoration === "identity" ||
    (!data.restoration &&
      !data.complete &&
      !data.volume &&
      !data.description.trim() &&
      (!data.style || data.style === "illustration"));
  if (
    identity &&
    (data.volume ||
      data.complete ||
      data.description.trim() ||
      (data.style && data.style !== "illustration"))
  )
    throw new Failure(
      "원본 유지 모드는 2D 전용입니다. 외형 변경이나 3D는 다시 그리기를 선택하세요.",
    );
  const depth = data.restoration === "depth";
  const fit = depth || data.restoration === "fit";
  if (
    depth &&
    (data.scope !== "face" || data.volume || data.style !== "portrait")
  )
    throw new Failure("실사 3D는 얼굴 · 인물화 전용입니다.");
  if (fit && data.complete)
    throw new Failure("실험 모드에서는 AI 디자인 보완을 꺼 주세요.");
  const source = await engine(
    {
      image: data.image,
      fit,
      depth,
      identity,
      poseProposal: neutral && data.complete,
    },
    45000,
    "prepare",
  );
  proofs(job, source);
  if (source.error) throw new Failure(source.message, source.error);
  if (source.warning) record(job, String(source.warning), true);
  const scope = data.scope ?? "upper",
    style = data.style ?? "illustration";
  if (data.restoration === "identity")
    return generateLive2d(data, job, source.image as string, scope);
  let design: unknown;
  let reference = source.image;
  if (
    !identity &&
    scope === "full" &&
    (source.profile as { inferred: boolean } | undefined)?.inferred
  )
    record(
      job,
      "원본에서 하체 전체를 확인하지 못해 다리 비율과 하의·신발을 추정했습니다.",
      true,
    );
  if (data.complete) {
    const editor =
      (await accountModel(job.userId)).provider === "openai"
        ? "openai"
        : "gemini";
    record(
      job,
      `AI 기본 포즈 디자인 · ${editor === "openai" ? "OpenAI" : "Gemini"} · 유료 이미지 편집 1회`,
    );
    let image: string;
    try {
      const { designCharacter } = await import("../lib/character");
      image = await designCharacter(
        editor,
        source.image as string,
        scope,
        style,
        neutral
          ? "Retain the same anime character, eye shape, distinct left and right iris colors, hair silhouette, accessories, clothing, embroidery and linework. Only normalize pose and uncover hidden features."
          : data.description,
        await userGeminiKey(job.userId),
      );
    } catch {
      throw new Failure(
        "AI 디자인 요청이 실패했습니다. AI 디자인을 끄면 추가 비용 없이 코드로 그릴 수 있습니다.",
        502,
      );
    }
    record(job, "디자인 수신 · 색상과 비율 추출");
    const candidate = await engine({ image }, 45000, "prepare");
    if (candidate.error) throw new Failure(candidate.message, candidate.error);
    record(
      job,
      "AI 디자인 · 미리보기",
      false,
      (candidate.proof as Record<string, string>)["외형 참고"],
    );
    if (neutral) reference = candidate.image;
    if (!source.profile) source.profile = candidate.profile;
    else design = candidate.profile;
  }
  job.stage = "pose";
  job.advice = neutral
    ? "생성 기록에서 눈과 옷깃을 비교하세요. 제어 탭에서 눈 크기·입 위치·앞머리를 조절할 수 있습니다."
    : identity
      ? "원본과 기본 자세를 비교하세요. 눈이나 입이 어긋나면 정면에서 두 눈과 입이 잘 보이는 이미지를 사용하세요."
      : "생성 기록의 참고 이미지를 확인하세요. 안경·헤어 길이 등은 설명으로 지정할 수 있습니다.";
  record(
    job,
    neutral
      ? "눈 위치와 몸통 축을 따로 정렬 · 얼굴과 옷을 그려 원본과 비교"
      : identity
        ? "원본 윤곽과 색 영역 벡터화 · 눈과 입 분리"
        : "중립 포즈 설계 · 정면 시선, 입 다물기, 어깨와 팔 정렬",
  );
  const scenery = await backgroundImage(data);
  record(
    job,
    depth
      ? "얼굴 곡면 · 재질 피팅"
      : data.volume
        ? "3D 입체 메시와 텍스처 생성"
        : data.useThree
          ? "Three.js 2.5D · 얼굴과 몸통, 앞뒤 머리 곡면 구성"
          : "2D 라이브 표면 생성",
  );
  const built = await engine(
    {
      scope,
      style,
      profile: source.profile,
      observation: source.observation,
      identity,
      neutral,
      useThree: neutral && data.useThree,
      artStyle: neutral ? data.artStyle : undefined,
      reference: identity || fit || neutral ? reference : undefined,
      depth,
      design,
      description: data.description,
      volume: !!data.volume,
      backdrop: data.backdrop,
      scenery,
      name: data.name,
    },
    110000,
    "studio",
  );
  proofs(job, built);
  if (built.error) throw new Failure(built.message, built.error);
  if (built.warning) record(job, String(built.warning), true);
  job.result = {
    message: "",
    zip: built.zip as string,
    model: built.model as string,
  };
  job.stage = "done";
  record(job, "표정·음성·제스처·AI 에이전트 제어 코드 생성 완료");
}
async function backgroundImage(data: PuppetInput) {
  if (data.backdrop !== "custom") return undefined;
  if (!data.scenery) throw new Failure("배경 이미지를 선택하세요.");
  const bg = await engine(
    { image: data.scenery, background: true },
    18000,
    "prepare",
  );
  if (bg.error) throw new Failure(bg.message, bg.error);
  return bg.image as string;
}
// 원본 유지: Gemini draws the upright portrait, then its pixels are layered.
async function generateLive2d(
  data: PuppetInput,
  job: Job,
  image: string,
  scope: string,
) {
  job.stage = "pose";
  job.advice =
    "두 눈과 눈썹, 입이 잘 보이는 캐릭터 한 명의 이미지를 사용하세요.";
  const apiKey = await userGeminiKey(job.userId);
  record(
    job,
    `Gemini 정자세 그림 생성 · 눈과 눈썹 가림 제거 · 유료 이미지 편집 · ${apiKey ? "내 Gemini 키" : "Replit 크레딧"}`,
  );
  let portrait: { image: string; failed: string[] };
  try {
    const { neutralPortrait } = await import("../lib/character");
    portrait = await neutralPortrait(
      image,
      scope,
      () =>
        record(job, "눈·눈썹·자세 검사 미통과 · 한 번 더 생성 (추가 유료 편집)", true),
      apiKey,
    );
  } catch (error) {
    console.error("neutral portrait failed", String(error).slice(0, 300));
    throw new Failure(
      apiKey
        ? "내 Gemini 키로 정자세를 만들지 못했습니다. 키의 이미지 생성 권한과 사용 한도를 확인하세요."
        : "Gemini 정자세 생성에 실패했습니다. 잠시 후 다시 시도하세요.",
      502,
    );
  }
  if (!portrait.image)
    throw new Failure(
      "눈과 눈썹이 가려지지 않은 정면 그림을 만들지 못했습니다. 얼굴이 더 잘 보이는 이미지를 사용하세요.",
    );
  record(job, "배경 제거 · 눈과 입술 자동 점 배치");
  const drawn = await engine(
    { reference: portrait.image, scope },
    110000,
    "live2d",
  );
  proofs(job, drawn);
  if (drawn.error) throw new Failure(drawn.message, drawn.error);
  job.result = {
    message: "",
    zip: "",
    model: "",
    review: drawn.review,
  };
  job.stage = "done";
  record(job, "눈과 입술 점을 확인하고 확정하면 최종 생성합니다");
}
async function buildLive2d(data: PuppetInput, job: Job) {
  const scenery = await backgroundImage(data);
  job.stage = "pose";
  job.advice = "눈과 입술 점을 실제 윤곽에 맞춘 뒤 다시 확정하세요.";
  record(job, "확정한 윤곽으로 Live2D 파츠 레이어 분리");
  const built = await engine(
    {
      reference: data.image,
      parts: data.parts,
      scope: data.scope ?? "upper",
      name: data.name,
      backdrop: data.backdrop,
      scenery,
    },
    110000,
    "live2d",
  );
  proofs(job, built);
  if (built.error) throw new Failure(built.message, built.error);
  if (built.warning) record(job, String(built.warning), true);
  job.result = {
    message: "",
    zip: built.zip as string,
    model: built.model as string,
  };
  job.stage = "done";
  record(job, "Live2D식 라이브 아바타 생성 완료");
}
router.get("/puppet/jobs/:id", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store");
  const job = jobs.get(String(req.params.id));
  if (!job || job.userId !== (req as AuthedRequest).userId) {
    res.status(404).json({
      model: "",
      zip: "",
      message: "생성 작업을 찾을 수 없습니다. 다시 시작하세요.",
    });
  } else if (job.failure) {
    res.on("finish", () => (job.delivered = true));
    res.status(job.failure.status).json({
      model: "",
      zip: "",
      message: job.failure.message,
      history: job.history,
      advice: job.advice,
    });
  } else {
    if (job.result) res.on("finish", () => (job.delivered = true));
    res.json(
      job.result
        ? { ...job.result, history: job.history }
        : {
            history: job.history,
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
  json({ limit: "19mb" }),
  async (req, res) => {
    const parsed = MakePuppetBody.safeParse(req.body);
    const fail = (message: string, status = 422) =>
      res.status(status).json({ model: "", zip: "", message });
    if (draining)
      return void fail(
        "서버를 업데이트하는 중입니다. 잠시 후 다시 시도하세요.",
        503,
      );
    if (!parsed.success) {
      const field = parsed.error.issues[0].path[0];
      req.log.warn(
        {
          fields: parsed.error.issues.map((i) => ({
            path: i.path.join("."),
            code: i.code,
          })),
          contentType: req.headers["content-type"],
          bodyType: typeof req.body,
        },
        "Invalid avatar request",
      );
      return void fail(
        field === "scenery"
          ? "4.5MB 이하 배경 이미지를 선택하세요."
          : "외형 설정을 읽을 수 없습니다. 앱을 새로고침해 주세요.",
      );
    }
    const { name, description, image } = parsed.data;
    if (!name.trim() || name.length > 80)
      return void fail("캐릭터 이름을 1~80자로 입력하세요.");
    if (description.length > 4000)
      return void fail("캐릭터 설명을 4,000자 이내로 줄이세요.");
    if (!image || image.length > 11500000)
      return void fail("8MB 이하 이미지를 선택하세요.");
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
      generate(parsed.data, job)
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
          setTimeout(() => jobs.delete(id), 15 * 60 * 1000).unref();
        });
      res.status(202).json({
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
