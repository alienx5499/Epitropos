import { describe, expect, test } from "bun:test";
import { ageSec, judge, type SellerResponse } from "../../src/domain/check.ts";
import { parsePromise, type SellerPromise } from "../../src/domain/promise.ts";

const NOW_SEC = 1_796_210_730;
const now = new Date(NOW_SEC * 1000);

const promiseWith = (over: Record<string, unknown> = {}): SellerPromise => {
  const out = parsePromise("rates.epitropos.eth", {
    context: null,
    endpoint: "https://rates.example/rate",
    promise: JSON.stringify({
      v: 1,
      payTo: "0.0.7001",
      asset: "0.0.0",
      price: "500000000",
      fields: ["hbarUsd", "asOf"],
      freshField: "asOf",
      maxAgeSec: 60,
      maxLatencyMs: 2000,
      refundAfterSec: 180,
      ...over,
    }),
  });
  if (!out.ok) throw new Error(out.detail);
  return out.promise;
};

const iso = (secAgo: number) => new Date((NOW_SEC - secAgo) * 1000).toISOString();

const response = (over: Partial<SellerResponse> = {}): SellerResponse => ({
  status: 200,
  latencyMs: 300,
  body: { hbarUsd: "0.2", asOf: iso(5) },
  timedOut: false,
  ...over,
});

const reasons = (r: SellerResponse, p = promiseWith()) => {
  const v = judge(p, r, now);
  return v.kind === "fail" ? v.reasons : [];
};

describe("judge", () => {
  test("a fresh complete fast answer passes", () => {
    expect(judge(promiseWith(), response(), now)).toEqual({ kind: "pass" });
  });

  test("an answer 600 s old is stale", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: iso(600) } }))).toEqual(["stale"]);
  });

  test("a missing field and 2400 ms give both reasons in fixed order", () => {
    expect(reasons(response({ body: { asOf: iso(5) }, latencyMs: 2400 }))).toEqual([
      "missing_field",
      "too_slow",
    ]);
  });

  test("a null field counts as missing", () => {
    expect(reasons(response({ body: { hbarUsd: null, asOf: iso(5) } }))).toEqual(["missing_field"]);
  });

  test("a timeout fails with too_slow", () => {
    expect(reasons(response({ timedOut: true, status: 0, body: null, latencyMs: 2500 }))).toContain(
      "too_slow",
    );
  });

  test("a timeout does not also report a missing body", () => {
    expect(reasons(response({ timedOut: true, status: 0, body: null, latencyMs: 2500 }))).toEqual([
      "too_slow",
    ]);
  });

  test("status 500 fails with status_not_ok only", () => {
    expect(reasons(response({ status: 500, body: "boom" }))).toEqual(["status_not_ok"]);
  });

  test("status 199 and 300 are not ok, 299 is", () => {
    expect(reasons(response({ status: 199 }))).toEqual(["status_not_ok"]);
    expect(reasons(response({ status: 300 }))).toEqual(["status_not_ok"]);
    expect(reasons(response({ status: 299 }))).toEqual([]);
  });

  test("a text body fails with bad_json only", () => {
    expect(reasons(response({ body: "text" }))).toEqual(["bad_json"]);
  });

  test("an array or null body is bad_json", () => {
    expect(reasons(response({ body: [] }))).toEqual(["bad_json"]);
    expect(reasons(response({ body: null }))).toEqual(["bad_json"]);
  });

  test("a slow bad status reports both", () => {
    expect(reasons(response({ status: 502, body: "", latencyMs: 5000 }))).toEqual([
      "status_not_ok",
      "too_slow",
    ]);
  });

  test("latency equal to the limit passes", () => {
    expect(reasons(response({ latencyMs: 2000 }))).toEqual([]);
    expect(reasons(response({ latencyMs: 2001 }))).toEqual(["too_slow"]);
  });

  test("freshness reads epoch seconds", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: NOW_SEC - 5 } }))).toEqual([]);
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: NOW_SEC - 600 } }))).toEqual(["stale"]);
  });

  test("freshness reads epoch seconds sent as a string", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: String(NOW_SEC - 5) } }))).toEqual([]);
  });

  test("age equal to maxAgeSec passes, one second more is stale", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: iso(60) } }))).toEqual([]);
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: iso(61) } }))).toEqual(["stale"]);
  });

  test("a timestamp 120 s in the future is stale", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: iso(-120) } }))).toEqual(["stale"]);
  });

  test("a timestamp 20 s in the future is accepted as clock skew", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: iso(-20) } }))).toEqual([]);
  });

  test("a timestamp nobody can parse is stale", () => {
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: "yesterday" } }))).toEqual(["stale"]);
  });

  test("a missing freshField value that is not a listed field is stale", () => {
    const p = promiseWith({ fields: ["hbarUsd"] });
    expect(reasons(response({ body: { hbarUsd: "0.2" } }), p)).toEqual(["stale"]);
  });

  test("freshField null skips freshness", () => {
    const p = promiseWith({ freshField: undefined, fields: ["hbarUsd"] });
    expect(reasons(response({ body: { hbarUsd: "0.2", asOf: iso(9999) } }), p)).toEqual([]);
  });
});

describe("ageSec", () => {
  test("is whole seconds between the stamp and now", () => {
    expect(ageSec(promiseWith(), { asOf: iso(42) }, now)).toBe(42);
  });

  test("is null without a freshField or a readable stamp", () => {
    expect(ageSec(promiseWith({ freshField: undefined }), { asOf: iso(1) }, now)).toBe(null);
    expect(ageSec(promiseWith(), { asOf: "yesterday" }, now)).toBe(null);
    expect(ageSec(promiseWith(), "text", now)).toBe(null);
  });
});
