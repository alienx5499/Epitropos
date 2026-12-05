import { describe, expect, test } from "bun:test";
import { parsePromise } from "@epitropos/escrow";
import { buildRecords, escrowRecords, PROMISE_KEY } from "./ens-records.ts";
import silent from "./promises/silent.json";
import stale from "./promises/stale.json";
import sus from "./promises/sus.json";
import weather from "./promises/weather.json";

const env = { payTo: "0.0.11645779", sellerBase: "https://epitropos.example/seller" };

describe("buildRecords", () => {
  test("writes exactly the three seller keys with the full name", () => {
    const r = buildRecords(weather, env);
    expect(r.name).toBe("weather.epitropos.eth");
    expect(r.texts.map((t) => t.key)).toEqual([
      "agent-context",
      "agent-endpoint[web]",
      PROMISE_KEY,
    ]);
  });

  test("keeps the price a string of tinybars and fills payTo from the environment", () => {
    const promise = JSON.parse(buildRecords(weather, env).texts[2]?.value ?? "{}");
    expect(typeof promise.price).toBe("string");
    expect(promise.price).toMatch(/^\d+$/);
    expect(promise.payTo).toBe("0.0.11645779");
  });

  test("every promise file parses with the same rules the escrow applies", () => {
    for (const file of [weather, stale, sus, silent]) {
      const r = buildRecords(file, env);
      const get = (k: string) => r.texts.find((t) => t.key === k)?.value ?? null;
      const out = parsePromise(r.name, {
        context: get("agent-context"),
        endpoint: get("agent-endpoint[web]"),
        promise: get(PROMISE_KEY),
      });
      expect(out.ok).toBe(true);
    }
  });

  test("the silent seller points at the route that never answers in time", () => {
    const endpoint = buildRecords(silent, env).texts[1]?.value;
    expect(endpoint).toEndWith("/seller/rate-silent");
  });

  test("the stale seller points at the cached route", () => {
    const endpoint = buildRecords(stale, env).texts[1]?.value;
    expect(endpoint).toBe("https://epitropos.example/seller/rate-cached");
  });

  test("the suspicious seller points at its own route", () => {
    expect(buildRecords(sus, env).name).toBe("sus.epitropos.eth");
    expect(buildRecords(sus, env).texts[1]?.value).toBe(
      "https://epitropos.example/seller/rate-sus",
    );
  });

  test("a seller base that is not https is refused", () => {
    expect(() => buildRecords(weather, { ...env, sellerBase: "http://x.example" })).toThrow();
  });
});

describe("escrowRecords", () => {
  test("lets buyers find the escrow by its own name", () => {
    const r = escrowRecords("https://epitropos.example");
    expect(r.name).toBe("epitropos.eth");
    expect(r.texts.find((t) => t.key === "agent-endpoint[web]")?.value).toBe(
      "https://epitropos.example/api/call/",
    );
  });

  test("publishes the ENSIP-26 context and MCP endpoint on the escrow name", () => {
    const r = escrowRecords("https://epitropos.example/");
    expect(r.texts.map((t) => t.key)).toEqual([
      "agent-context",
      "agent-endpoint[web]",
      "agent-endpoint[mcp]",
    ]);
    expect(r.texts.find((t) => t.key === "agent-endpoint[mcp]")?.value).toBe(
      "https://epitropos.example/api/mcp",
    );
  });
});
