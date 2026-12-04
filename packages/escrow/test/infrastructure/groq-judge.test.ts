import { describe, expect, test } from "bun:test";
import { inputHashOf, type JudgeInput } from "../../src/domain/decision.ts";
import { GroqJudge } from "../../src/infrastructure/judge/groq-judge.ts";

const input: JudgeInput = {
  terms: {
    seller: "sus.epitropos.eth",
    endpoint: "https://x.example/rate",
    fields: ["hbarUsd"],
    freshField: "asOf",
    maxAgeSec: 60,
    maxLatencyMs: 2000,
  },
  answer: { hbarUsd: "0.0750" },
  reference: { usdPerHbar: 0.05, source: "coingecko", at: "2026-12-07T01:00:00.000Z" },
};

const reply = (content: unknown, usage = { prompt_tokens: 400, completion_tokens: 50 }) =>
  Response.json({ choices: [{ message: { content } }], usage });

const judgeWith = (http: (url: string, init: RequestInit) => Promise<Response>) =>
  new GroqJudge({
    apiKey: "test-key",
    model: "openai/gpt-oss-20b",
    inUsdPerMTok: 0.17,
    outUsdPerMTok: 0.36,
    fetch: http as unknown as typeof fetch,
    now: () => new Date("2026-12-07T01:00:05Z"),
  });

describe("GroqJudge", () => {
  test("sends a JSON mode chat request and returns the parsed verdict with cost and input hash", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const judge = judgeWith(async (url, init) => {
      seen = { url, init };
      return reply('{"verdict":"cancel","reason":"rate is 50% above the reference"}');
    });
    const d = await judge.judge(input);
    expect(d).toMatchObject({
      verdict: "cancel",
      reason: "rate is 50% above the reference",
      model: "openai/gpt-oss-20b",
      inputHash: inputHashOf(input),
      rate: input.reference,
      // 400 * 0.17 + 50 * 0.36 = 86 micro dollars.
      costMicroUsd: 86,
    });
    const s = seen as unknown as { url: string; init: RequestInit };
    expect(s.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(String(s.init.body));
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.model).toBe("openai/gpt-oss-20b");
    expect((s.init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
  });

  test("clamps a long reason to 200 characters", async () => {
    const long = JSON.stringify({ verdict: "trust", reason: "r".repeat(500) });
    const d = await judgeWith(async () => reply(long)).judge(input);
    expect(d.reason).toHaveLength(200);
  });

  test("a network error, an HTTP error and a timeout all fail open to trust", async () => {
    const failures = [
      async () => {
        throw new Error("network down");
      },
      async () => new Response("no", { status: 500 }),
      async () => {
        throw new DOMException("timed out", "TimeoutError");
      },
    ];
    for (const f of failures) {
      const d = await judgeWith(f).judge(input);
      expect(d).toMatchObject({ verdict: "trust", reason: "judge unavailable", costMicroUsd: 0 });
    }
  });

  test("bad JSON, an unknown verdict or extra keys fail open, still counting spent tokens", async () => {
    const bad = [
      "not json",
      '{"verdict":"refund","reason":"x"}',
      '{"verdict":"cancel","reason":"x","extra":1}',
      '{"verdict":"cancel"}',
      "[]",
      null,
    ];
    for (const content of bad) {
      const d = await judgeWith(async () => reply(content)).judge(input);
      expect(d).toMatchObject({ verdict: "trust", reason: "judge unavailable", costMicroUsd: 86 });
    }
  });

  test("a request that never answers is cut off by the 4 second timeout", async () => {
    const judge = judgeWith(
      (_url, init) =>
        new Promise((_res, rej) => {
          init.signal?.addEventListener("abort", () => rej(new Error("aborted")));
        }),
    );
    const t = performance.now();
    const d = await Promise.race([
      judge.judge(input),
      new Promise<null>((r) => setTimeout(() => r(null), 5500)),
    ]);
    expect(d?.reason).toBe("judge unavailable");
    expect(performance.now() - t).toBeLessThan(5000);
  }, 8000);
});
