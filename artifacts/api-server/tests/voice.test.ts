// Run with scripts/node_modules/.bin/tsx --test artifacts/api-server/tests/voice.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import {
  db,
  pool,
  userSettingsTable,
  voiceSynthesisRequestsTable,
} from "@workspace/db";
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
        "Idempotency-Key": randomUUID(),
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

test("Gemini retries share one result and one quota slot across server instances", async (t) => {
  const userId = randomUUID();
  let calls = 0;
  let begin!: () => void;
  let finish!: (wav: string) => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  const providerResult = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const makeServer = () => {
    const app = express();
    app.use(
      express.json(),
      (req, _res, next) => {
        Object.assign(req, { userId });
        next();
      },
      voiceRoutes(async () => {
        calls++;
        begin();
        return providerResult;
      }),
    );
    return app.listen(0, "127.0.0.1");
  };
  const firstServer = makeServer();
  const secondServer = makeServer();
  await Promise.all([
    once(firstServer, "listening"),
    once(secondServer, "listening"),
  ]);
  t.after(async () => {
    firstServer.close();
    secondServer.close();
    await db
      .delete(voiceSynthesisRequestsTable)
      .where(eq(voiceSynthesisRequestsTable.userId, userId));
    await db
      .delete(userSettingsTable)
      .where(eq(userSettingsTable.userId, userId));
  });
  const firstAddress = firstServer.address();
  const secondAddress = secondServer.address();
  assert(firstAddress && typeof firstAddress !== "string");
  assert(secondAddress && typeof secondAddress !== "string");
  const selection = {
    provider: "gemini",
    model: "gemini-3.8-flash-tts",
    voice: "Kore",
    speed: 1,
  } as const;
  const body = {
    text: "안녕하세요",
    selection,
    mode: "preview",
    confirmed: true,
  };
  const requestId = randomUUID();
  const send = (port: number, text = body.text) =>
    fetch(`http://127.0.0.1:${port}/speech`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gemini-api-key": "temporary-test-key",
        "Idempotency-Key": requestId,
      },
      body: JSON.stringify({ ...body, text }),
    });

  const firstResponse = send(firstAddress.port);
  await started;
  const duplicate = await send(secondAddress.port);
  assert.equal(duplicate.status, 409);
  assert.equal(calls, 1);

  finish("UklGRg==");
  assert.equal((await firstResponse).status, 200);
  const replay = await send(secondAddress.port);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { wav: "UklGRg==" });
  assert.equal((await send(secondAddress.port, "다른 문장")).status, 409);
  assert.equal(calls, 1);

  await db
    .update(voiceSynthesisRequestsTable)
    .set({ expiresAt: new Date(0) })
    .where(
      eq(voiceSynthesisRequestsTable.requestId, requestId),
    );
  assert.equal((await send(secondAddress.port)).status, 200);
  assert.equal(calls, 2);

  const [usage] = await db
    .select({
      minute: userSettingsTable.voiceMinute,
      count: userSettingsTable.voiceCount,
    })
    .from(userSettingsTable)
    .where(eq(userSettingsTable.userId, userId));
  assert.equal(usage.count, 2);
  assert.equal(Number.isInteger(usage.minute), true);
});

test("a disconnected Gemini request cannot be resent with the same request ID", async (t) => {
  const userId = randomUUID();
  let calls = 0;
  let begin!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  const app = express();
  app.use(
    express.json(),
    (req, _res, next) => {
      Object.assign(req, { userId });
      next();
    },
    voiceRoutes(
      async (_input, signal) =>
        new Promise<string>((_resolve, reject) => {
          calls++;
          begin();
          signal.addEventListener(
            "abort",
            () => reject(new Error("upstream aborted")),
            { once: true },
          );
        }),
    ),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await db
      .delete(voiceSynthesisRequestsTable)
      .where(eq(voiceSynthesisRequestsTable.userId, userId));
    await db
      .delete(userSettingsTable)
      .where(eq(userSettingsTable.userId, userId));
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  const requestId = randomUUID();
  const body = {
    text: "연결이 끊겼습니다",
    selection: {
      provider: "gemini",
      model: "gemini-3.8-flash-tts",
      voice: "Kore",
      speed: 1,
    },
    mode: "preview",
    confirmed: true,
  };
  const send = (signal?: AbortSignal) =>
    fetch(`http://127.0.0.1:${address.port}/speech`, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-gemini-api-key": "temporary-test-key",
        "Idempotency-Key": requestId,
      },
      body: JSON.stringify(body),
    });

  const disconnect = new AbortController();
  const abandonedRequest = send(disconnect.signal);
  await started;
  disconnect.abort();
  await assert.rejects(abandonedRequest);

  let retry: Response | undefined;
  for (let attempt = 0; attempt < 20; attempt++) {
    retry = await send();
    if (retry.status !== 409) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(retry?.status, 502);
  assert.equal(calls, 1);
  const [usage] = await db
    .select({ count: userSettingsTable.voiceCount })
    .from(userSettingsTable)
    .where(eq(userSettingsTable.userId, userId));
  assert.equal(usage.count, 1);
});

test.after(async () => {
  await pool.end();
});
