// Run with scripts/node_modules/.bin/tsx --test artifacts/api-server/tests/voice.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, pool, userSettingsTable } from "@workspace/db";
import { voiceRoutes } from "../src/routes/voice";

test("account isolation, explicit confirmation, switch, retry, quota and disconnect", async (t) => {
  const ids = [randomUUID(), randomUUID()];
  const app = express();
  let calls = 0;
  app.use(
    express.json(),
    (req, _res, next) => {
      Object.assign(req, { userId: ids[Number(req.get("account"))] });
      next();
    },
    voiceRoutes(async () => {
      if (++calls === 1) throw Error("offline");
      return "UklGRg==";
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await db
      .delete(userSettingsTable)
      .where(inArray(userSettingsTable.userId, ids));
    await pool.end();
  });
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const request = async (account: number, method = "GET", body?: object) =>
    fetch(
      `http://127.0.0.1:${addr.port}/${method === "POST" ? "speech" : ""}`,
      {
        method,
        headers: {
          account: String(account),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
  const selection = { model: "gpt-audio-mini", voice: "ash", speed: 1.2 };
  const input = {
    selection,
    mode: "avatar",
    text: "안녕하세요",
    confirmed: true,
  };
  assert.equal((await request(0, "PUT", { selection })).status, 200);
  assert.deepEqual((await (await request(0)).json()).selection, selection);
  assert.equal((await (await request(1)).json()).selection, undefined);
  assert.equal((await request(1, "POST", input)).status, 409);
  for (const patch of [
    { text: " " },
    { confirmed: false },
    { selection: { ...selection, voice: "fake" } },
    { text: "가".repeat(301) },
  ])
    assert.equal(
      (await request(0, "POST", { ...input, ...patch })).status,
      400,
    );
  assert.equal(calls, 0);
  assert.equal((await request(0, "POST", input)).status, 502);
  assert.equal((await request(0, "POST", input)).status, 200);
  const changed = { ...selection, voice: "echo" };
  await request(0, "PUT", { selection: changed });
  assert.equal((await request(0, "POST", input)).status, 409);
  assert.equal(
    (await request(0, "POST", { ...input, selection: changed })).status,
    200,
  );
  await request(0, "PUT", {});
  assert.equal(
    (await request(0, "POST", { ...input, selection: changed })).status,
    409,
  );
  assert.equal((await (await request(0)).json()).selection, undefined);
  t.mock.method(Date, "now", () => 180000);
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      request(1, "POST", { ...input, mode: "preview" }),
    ),
  );
  assert.equal(results.filter((x) => x.status === 429).length, 3);
  assert.equal(calls, 8);
});
