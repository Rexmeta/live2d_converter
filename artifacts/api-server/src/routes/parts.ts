import { Router, json } from "express";
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, packs, recipes } from "@workspace/db";
import { MixPartsBody } from "@workspace/api-zod";
import { requireAuth, type AuthedRequest } from "../middlewares/requireAuth";

type Bundle = Pick<
  typeof packs.$inferInsert,
  "tags" | "thumbs" | "shape" | "layers"
>;
export async function storePack(owner: string, name: string, bundle: Bundle) {
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(bundle.layers))
    .digest("hex");
  const [row] = await db
    .insert(packs)
    .values({ ...bundle, owner, name, id: randomUUID(), fingerprint })
    .onConflictDoUpdate({
      target: [packs.owner, packs.fingerprint],
      set: { name },
    })
    .returning({ id: packs.id });
  return row.id;
}
export async function ownedLayers(owner: string, sources: string[]) {
  const ids = [...new Set(sources.filter(Boolean))];
  const rows = await db
    .select({ id: packs.id, layers: packs.layers })
    .from(packs)
    .where(and(eq(packs.owner, owner), inArray(packs.id, ids)));
  return rows.length === ids.length
    ? Object.fromEntries(rows.map((r) => [r.id, r.layers]))
    : null;
}
export function partsRouter(
  engine: (
    data: unknown,
    timeout: number,
    script: string,
  ) => Promise<{ error?: number; message: string }>,
) {
  const api = Router();
  let pending = 0,
    building = false;
  api.use(requireAuth, json({ limit: "32kb" }), (_, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.get("/", async (req, res) => {
    const owner = (req as AuthedRequest).userId;
    const [items, saved] = await Promise.all([
      db
        .select({
          id: packs.id,
          name: packs.name,
          tags: packs.tags,
          shape: packs.shape,
          slots: sql<
            number[]
          >`(select coalesce(json_agg(pos-1 order by pos), '[]'::json) from jsonb_array_elements_text(${packs.thumbs}) with ordinality as piece(png,pos) where png <> '')`,
        })
        .from(packs)
        .where(eq(packs.owner, owner))
        .orderBy(desc(packs.created)),
      db
        .select({
          name: recipes.name,
          description: recipes.description,
          sources: recipes.sources,
          color: recipes.color,
        })
        .from(recipes)
        .where(eq(recipes.owner, owner))
        .orderBy(desc(recipes.created)),
    ]);
    res.json({ packs: items, recipes: saved });
  });
  api.get("/thumbs", async (req, res) => {
    const ids = String(req.query.ids || "").split(",");
    if (ids.length > 40) return void res.sendStatus(400);
    res.json(
      await db
        .select({ id: packs.id, thumbs: packs.thumbs })
        .from(packs)
        .where(
          and(
            eq(packs.owner, (req as AuthedRequest).userId),
            inArray(packs.id, ids),
          ),
        ),
    );
  });
  api.post("/mix", async (req, res) => {
    const parsed = MixPartsBody.safeParse(req.body);
    if (!parsed.success || !parsed.data.name.trim())
      return void res
        .status(422)
        .json({ message: "이름과 파츠 선택을 확인하세요." });
    const { sources, name, description, color, build } = parsed.data;
    const owner = (req as AuthedRequest).userId;
    if (pending >= 3 || (build && building))
      return void res
        .status(429)
        .json({ message: "조합 처리 중입니다. 잠시 후 다시 시도하세요." });
    pending++;
    if (build) building = true;
    try {
      const layers = await ownedLayers(owner, sources);
      if (!layers)
        return void res.status(404).json({
          message:
            "내 라이브러리에 없는 파츠입니다. 새로고침 후 다시 선택하세요.",
        });
      const detailed = sources.length === 28;
      if (
        new Set(
          Object.values(layers).map((v) => (v as { origin?: string }).origin),
        ).size > 1 ||
        (!detailed && sources.length !== 4) ||
        !sources[0] ||
        (!detailed && sources.includes("")) ||
        Object.values(layers).some(
          (v) => ((v as { version?: number }).version === 2) !== detailed,
        )
      )
        return void res
          .status(422)
          .json({ message: "기존 세트와 독립 파츠는 별도로 조합하세요." });
      const result = await engine(
        { ...parsed.data, packs: layers },
        build ? 90000 : 20000,
        "library",
      );
      if (result.error)
        return void res.status(result.error).json({ message: result.message });
      if (build) {
        try {
          await db.insert(recipes).values({
            id: randomUUID(),
            owner,
            sources,
            name,
            description,
            color,
          });
        } catch {
          result.message =
            "레시피를 저장하지 못했습니다. ZIP을 먼저 내려받아 주세요.";
        }
      }
      res.json(result);
    } catch {
      res.status(500).json({
        message:
          "파츠 조립을 완료하지 못했습니다. 다른 세트를 선택하거나 잠시 후 다시 시도하세요.",
      });
    } finally {
      pending--;
      if (build) building = false;
    }
  });
  return api;
}
