import { Router, json } from "express";
import { MakePuppetBody, type PuppetInput } from "@workspace/api-zod";
import { execFile } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { design, paintDetail, detailNames } from "../lib/redraw";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";
import { loadAccess } from "./settings";
import { GeminiError } from "../lib/gemini";
import { partsRouter, storePack } from "./parts";
import { analyze, paintSession, type Session } from "../lib/restore";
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
  original?: string;
  session?: Session;
  art?: { plan: Record<string, unknown>; items: unknown; base: unknown };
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
        if (String(chunk).includes("PIX_EYES"))
          progress?.("홍채와 흰자 분리 · 가려진 피부색 복원");
        if (String(chunk).includes("PIX_HAIR"))
          progress?.("머리카락과 목 경계 보완 · 눈 감기 확인");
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
  art?: Job["art"],
  session?: Session,
) {
  if (
    (!session &&
      !art &&
      (!data.drawingStyle || data.drawingStyle === "local")) ||
    (art?.plan.pixel && data.repair)
  ) {
    job.stage = "portrait";
    job.advice =
      "눈·입·턱을 확인하고 한 명의 정면 얼굴과 목이 보이는 이미지를 사용하세요.";
    const original = art ? jobs.get(data.masterId!)?.original : data.image;
    if (!original)
      throw new Failure(
        "원본 보관 시간이 지났습니다. 이미지를 다시 선택하세요.",
        410,
      );
    record(
      job,
      data.points.length
        ? "변경한 기준점으로 원본 다시 복원"
        : "원본 해상도와 얼굴 위치 분석 · 외부 이미지 API 사용 안 함",
    );
    const output = await engine(
      { image: original, points: data.points },
      60000,
      "pixel",
      (text) => record(job, text),
    );
    proofs(job, output);
    if (output.error) throw new Failure(output.message, output.error);
    job.original = original;
    job.art = {
      plan: { pixel: true },
      items: output.items,
      base: output.points,
    };
    delete output.items;
    record(
      job,
      `원본 기반 레이어 ${Object.keys(job.art.items as object).length}개 복원 · 합성본 확인`,
    );
    if (output.message) record(job, output.message, true);
    job.result = { ...output, masterId: id };
    return;
  }
  if (!art) {
    job.stage = "portrait";
    job.advice =
      "이미지를 읽고 형태와 색을 설계합니다. 원본 픽셀은 모델에 사용하지 않습니다.";
    const access = await loadAccess(job.userId);
    if (!access) throw new Failure("설정에서 Gemini API 키를 등록하세요.", 428);
    const faithful = !!session || data.drawingStyle === "faithful";
    const step = (input: Record<string, unknown>) =>
      engine(input, 45000, "restore");
    const log = (text: string, warn = false, image?: string) =>
      record(job, text, warn, image);
    if (session) {
      job.advice =
        "기존 레이어를 유지합니다. 실패한 파츠만 선택해 다시 그리세요.";
      const output = await paintSession(
        access,
        session,
        data.detailSlots ?? [],
        step,
        log,
        data.redrawOnly,
      );
      job.session = output.state;
      job.art = output.art;
      job.result = { ...output.result, masterId: id };
      return;
    }
    if (faithful)
      job.advice =
        "얼굴이 한 명만 보이는 정면 이미지를 사용하세요. 원본의 보이는 부분을 우선 보존합니다.";
    record(job, "입력 확인 · 캐릭터 디자인 분석");
    const prepared = await engine({ ...data, mode: "prepare" }, 40000);
    if (prepared.error) throw new Failure(prepared.message, prepared.error);
    if (faithful) {
      const state = await analyze(
        access,
        prepared.reference as string,
        step,
        log,
      );
      const output = await paintSession(access, state, [], step, log);
      job.session = state;
      job.result = { ...output.result, masterId: id };
      return;
    }
    const plan = await design(
      access,
      prepared.reference as string,
      data.drawingStyle ?? "auto",
      (t) => record(job, t),
    ).catch((e) => {
      const msg =
        e instanceof GeminiError
          ? e.message
          : "Gemini 설계 응답이 지연되었습니다. 연결 상태를 확인하세요.";
      job.advice = msg;
      throw new Failure(msg, e instanceof GeminiError ? e.status : 502);
    });
    const slots = [...new Set(data.detailSlots ?? [])].filter((n) =>
      Object.hasOwn(detailNames, n),
    );
    record(job, "투명 캔버스별 작화 · 두상, 눈과 입, 목과 의상, 머리카락");
    const draft = await engine({ mode: "draft", plan, slots }, 50000, "studio");
    if (draft.error) throw new Failure(draft.message, draft.error);
    const guides = draft.guides as Record<number, string>;
    const passes: Record<number, string> = {};
    const failed: string[] = [];
    const pending = slots.filter((n) => guides[n]);
    record(
      job,
      `독립 레이어 ${Object.keys(draft.items as object).length}개 완성 · 추가 작화 ${pending.length}개`,
    );
    let stop = false;
    const worker = async () => {
      while (pending.length && !stop) {
        const index = pending.shift()!;
        const label = detailNames[index][0];
        record(job, `${label} 단독 채색 요청 · ${access.model}`);
        try {
          const painted = await paintDetail(
            access,
            index,
            guides[index],
            String(plan.artDirection),
            (t) => record(job, t, true),
          );
          passes[index] = painted.toString("base64");
          record(job, `${label} 채색 수신`);
        } catch (e) {
          const info = e instanceof GeminiError ? e.message : "응답 시간 초과";
          failed.push(label);
          record(job, `${label} · ${info} 기본 작화를 유지합니다.`, true);
          if (e instanceof GeminiError && [403, 404, 429].includes(e.status))
            stop = true;
        }
      }
    };
    await Promise.all([worker(), worker()]);
    for (const index of pending) failed.push(detailNames[index][0]);
    record(job, "각 파츠의 윤곽·여백·색상 검사 후 첫 합성");
    const proof = await engine(
      {
        mode: "proof",
        items: draft.items,
        base: draft.points,
        points: draft.points,
        passes,
      },
      55000,
      "studio",
    );
    proofs(job, proof);
    if (proof.error) throw new Failure(proof.message, proof.error);
    for (const n of proof.rejected as number[]) {
      failed.push(detailNames[n][0]);
      record(
        job,
        `${detailNames[n][0]} · 윤곽이나 색상이 달라 추가 채색 제외`,
        true,
      );
    }
    job.art = { plan, items: proof.items, base: draft.points };
    delete proof.items;
    delete proof.rejected;
    if (failed.length) {
      proof.review = true;
      proof.message = `${failed.join(", ")}: 추가 채색을 적용하지 않았습니다. 기본 작화를 확인한 뒤 조립하세요.`;
      record(job, proof.message, true);
    } else record(job, "독립 작화와 조립 위치 확인 완료");
    job.result = { ...proof, masterId: id };
    return;
  }
  job.stage = "rig";
  job.advice =
    "완성된 개별 레이어는 유지됩니다. 위치 초기화 후 다시 조립하세요.";
  record(job, "검토한 독립 레이어 조립 · 추가 Gemini 호출 없음");
  if (data.interactive)
    record(job, "코드 모션 · 기준점과 레이어 연결, 음성·제스처 컨트롤 생성");
  const built = await engine(
    {
      mode: "build",
      interactive: !!data.interactive,
      ...art,
      points: data.points,
      name: data.name,
      description: data.description,
    },
    110000,
    "studio",
    (text) => record(job, text),
  );
  proofs(job, built);
  if (built.error) throw new Failure(built.message, built.error);
  record(job, "파츠 원본 PSD 및 투명 PNG 묶음 제작 완료");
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
    sourcesZip: built.sourcesZip,
    interactive: !!built.interactive,
    points: data.points,
    message: "",
    zip: built.zip as string,
    model: built.model as string,
  };
  job.stage = "done";
  record(
    job,
    data.interactive
      ? "독립 실행 플레이어 · 제어 코드와 ZIP 생성 완료"
      : "움직임 검사 통과 · ZIP 생성 완료",
  );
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
      let art: Job["art"];
      let session: Session | undefined;
      if (!points.length && parsed.data.masterId) {
        const prior = jobs.get(parsed.data.masterId);
        if (!prior?.session || prior.userId !== userId)
          return void fail(
            "원본 분석 보관 시간이 지났습니다. 다시 분석하세요.",
            410,
          );
        session = prior.session;
      }
      if (points.length) {
        const source = jobs.get(parsed.data.masterId ?? "");
        if (!source?.art || source.userId !== userId) {
          fail("독립 작화 보관 시간이 지났습니다. 새로 설계하세요.", 410);
          return;
        }
        art = source.art;
      }
      const id = randomUUID();
      const job: Job = {
        userId,
        history: [],
        stage: "start",
        updated: Date.now(),
      };
      jobs.set(id, job);
      generate(parsed.data, job, id, art, session)
        .catch((err) => {
          job.failure =
            err instanceof Failure || err instanceof GeminiError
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
