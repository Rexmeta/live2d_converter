import { Router, json } from "express";
import { MakePuppetBody, type PuppetInput } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { drawMaster, drawGuide } from "../lib/redraw";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { loadAccess } from "./settings";
import { GeminiError } from "../lib/gemini";
import { partsRouter, storePack } from "./parts";
const router = Router();
router.use("/parts", partsRouter(engine));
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
  guide?: string;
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
async function generate(
  data: PuppetInput,
  job: Job,
  id: string,
  master?: string,
) {
  if (!master) {
    job.stage = "portrait";
    job.advice =
      "한 장의 이미지에서 가장 큰 피사체를 기준으로 그립니다. 캐릭터가 아닌 경우 마스코트 방식을 선택하세요.";
    const access = await loadAccess(job.userId);
    if (!access) throw new Failure("설정에서 Gemini API 키를 등록하세요.", 428);
    record(job, `입력 파일 확인 · ${access.model}`);
    const prepared = await engine({ ...data, mode: "prepare" }, 40000);
    if (prepared.error) throw new Failure(prepared.message, prepared.error);
    const reference = Buffer.from(prepared.reference as string, "base64");
    let correction = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      record(
        job,
        attempt
          ? "구도 변경 · 기준 그림 1회 보완"
          : "정면 기준 그림 생성 · 얼굴과 상반신 배치",
      );
      let raw: Buffer;
      try {
        raw = await drawMaster(
          access,
          reference,
          data.drawingStyle ?? "auto",
          correction,
          (t) => record(job, t, true),
        );
      } catch (e) {
        if (e instanceof GeminiError) {
          job.advice = e.message;
          throw new Failure(e.message, e.status);
        }
        throw new Failure(
          "Gemini 응답을 받지 못했습니다. 네트워크 연결을 확인하세요.",
          502,
        );
      }
      record(job, "배경 분리 · 얼굴 크기와 눈·입·턱 확인");
      const result = await engine(
        { image: raw.toString("base64"), mode: "master" },
        40000,
      );
      proofs(job, result);
      if (result.error) {
        if (attempt)
          throw new Failure(`기준 그림 검사: ${result.message}`, result.error);
        correction = result.message;
        record(job, correction, true);
        continue;
      }
      record(
        job,
        result.review
          ? `기준점 확인 필요 · ${result.message}`
          : result.message || "기준 그림 준비 완료",
        Boolean(result.review),
      );
      record(job, `파츠 구분도 생성 · 이미지 ${attempt + 2}/3`);
      try {
        const mask = await drawGuide(
          access,
          Buffer.from(result.preview as string, "base64"),
          (t) => record(job, t, true),
        );
        job.guide = mask.toString("base64");
      } catch (e) {
        record(
          job,
          `구분도 수신 실패 · ${e instanceof GeminiError ? e.message : "연결을 확인하세요."} 기준 그림으로 자동 분리합니다.`,
          true,
        );
      }
      job.result = { ...result, masterId: id };
      return;
    }
    return;
  }
  job.stage = "rig";
  job.advice =
    "기준 그림은 다시 그리지 않습니다. 위치 초기화 후 두 눈과 입, 턱을 확인하고 다시 생성하세요.";
  record(job, "승인된 기준 그림 재사용 · Gemini 추가 호출 없음");
  record(job, "몸통과 의상 분리 · 이마와 목 바탕 복원");
  record(job, "앞머리·좌우 옆머리·뒷머리 및 장식 분리 · 얼굴 레이어 구성");
  const built = await engine(
    {
      ...data,
      image: master,
      guide: jobs.get(data.masterId ?? "")?.guide,
      mode: "assemble",
    },
    90000,
    "generate",
    (text) => record(job, text),
  );
  proofs(job, built);
  if (built.error) throw new Failure(built.message, built.error);
  record(
    job,
    built.registered
      ? "구분도 정렬 검사 통과"
      : "구분도 미사용 · 자동 추정 결과에서 머리·장식·의상 경계를 확인하세요.",
    !built.registered,
  );
  let packId: string | undefined;
  try {
    packId = await storePack(
      job.userId,
      data.name,
      built.pack as Parameters<typeof storePack>[2],
    );
    record(
      job,
      `내 라이브러리 · 독립 파츠 ${(built.pack as { thumbs: string[] }).thumbs.filter(Boolean).length}개 저장 완료`,
    );
  } catch {
    record(
      job,
      "파츠 저장 실패 · ZIP은 정상입니다. 같은 기준 그림에서 다시 조립해 주세요.",
      true,
    );
  }
  job.result = {
    packId,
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
    if (analyzing || active()) {
      fail("다른 변환이 진행 중입니다. 잠시 후 다시 시도하세요.", 429);
      return;
    }
    res.set("Cache-Control", "no-store");
    if (points.length || parsed.data.repair) {
      const { userId } = req as AuthedRequest;
      let master: string | undefined;
      if (points.length) {
        const source = jobs.get(parsed.data.masterId ?? "");
        if (
          !source ||
          source.userId !== userId ||
          !source.result ||
          !("preview" in source.result) ||
          typeof source.result.preview !== "string"
        ) {
          fail(
            "기준 그림 보관 시간이 지났습니다. 뒤로 가서 다시 시작하세요.",
            410,
          );
          return;
        }
        master = source.result.preview;
      }
      const id = randomUUID();
      const job: Job = {
        userId,
        history: [],
        stage: "start",
        updated: Date.now(),
      };
      jobs.set(id, job);
      generate(parsed.data, job, id, master)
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
          setTimeout(
            () => jobs.delete(id),
            (points.length ? 15 : 60) * 60 * 1000,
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
