// Run with scripts/node_modules/.bin/tsx --test artifacts/api-server/tests/voice.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { db, pool, userSettingsTable } from "@workspace/db";
import { readGeminiAloud, voiceRoutes } from "../src/routes/voice";

test("Gemini TTS uses the selected voice and returns provider WAV audio", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(
      String(url),
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent",
    );
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "mock-key");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.contents[0].parts[0].text, "안녕하세요");
    assert.equal(
      body.generationConfig.speechConfig.voiceConfig.voice,
      "Kore",
    );
    assert.deepEqual(body.generationConfig.responseModalities, ["AUDIO"]);
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                { inlineData: { mimeType: "audio/wav", data: "UklGRg==" } },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });

  const wav = await readGeminiAloud(
    {
      text: "  안녕하세요  ",
      selection: {
        provider: "gemini",
        model: "gemini-3.8-flash-tts",
        voice: "Kore",
        speed: 1,
      },
      mode: "preview",
      confirmed: true,
    },
    new AbortController().signal,
    "mock-key",
  );
  assert.equal(wav, "UklGRg==");
});

test("account isolation, explicit confirmation, switch, retry, quota and disconnect", async (t) => {
  const ids = [randomUUID(), randomUUID()];
  const app = express();
  let calls = 0;
  const receivedKeys: string[] = [];
  app.use(
    express.json(),
    (req, _res, next) => {
      Object.assign(req, { userId: ids[Number(req.get("account"))] });
      next();
    },
    voiceRoutes(async (_speech, _signal, apiKey) => {
      receivedKeys.push(apiKey ?? "");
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
  const selection = {
    provider: "openai",
    model: "gpt-audio-mini",
    voice: "ash",
    speed: 1.2,
  } as const;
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

  const geminiSelection = {
    provider: "gemini",
    model: "gemini-3.8-flash-tts",
    voice: "Kore",
    speed: 1,
  } as const;
  const geminiInput = { ...input, selection: geminiSelection };
  assert.equal(
    (await request(0, "PUT", { selection: geminiSelection })).status,
    200,
  );
  assert.equal((await request(0, "POST", geminiInput)).status, 400);
  assert.equal(calls, 3);
  const geminiRequest = await fetch(
    `http://127.0.0.1:${addr.port}/speech`,
    {
      method: "POST",
      headers: {
        account: "0",
        "Content-Type": "application/json",
        "x-gemini-api-key": "temporary-test-key",
      },
      body: JSON.stringify(geminiInput),
    },
  );
  assert.equal(geminiRequest.status, 200);
  assert.equal(receivedKeys.at(-1), "temporary-test-key");
  assert.equal((await (await request(0)).json()).selection.provider, "gemini");

  t.mock.method(Date, "now", () => 180000);
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      request(1, "POST", { ...input, mode: "preview" }),
    ),
  );
  assert.equal(results.filter((x) => x.status === 429).length, 3);
  assert.equal(calls, 9);
});
