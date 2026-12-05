import { describe, expect, test } from "bun:test";
import { type PromiseRecords, parsePromise } from "../../src/domain/promise.ts";

const goodJson = {
  v: 1,
  payTo: "0.0.7001",
  asset: "0.0.0",
  price: "500000000",
  fields: ["hbarUsd", "asOf"],
  freshField: "asOf",
  maxAgeSec: 60,
  maxLatencyMs: 2000,
  refundAfterSec: 180,
};

const records = (over: Record<string, unknown> = {}, endpoint = "https://rates.example/rate") =>
  ({
    context: "Live HBAR rate",
    endpoint,
    promise: JSON.stringify({ ...goodJson, ...over }),
  }) satisfies PromiseRecords;

const badField = (r: PromiseRecords) => {
  const out = parsePromise("rates.epitropos.eth", r);
  expect(out.ok).toBe(false);
  if (!out.ok) expect(out.reason).toBe("bad_field");
};

describe("parsePromise", () => {
  test("reads the example promise", () => {
    const out = parsePromise("Rates.Epitropos.eth", records());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.promise.name).toBe("rates.epitropos.eth");
    expect(out.promise.price).toEqual({ minor: 500_000_000n, asset: "HBAR" });
    expect<string>(out.promise.payTo).toBe("0.0.7001");
    expect(out.promise.endpoint.href).toBe("https://rates.example/rate");
    expect(out.promise.fields).toEqual(["hbarUsd", "asOf"]);
    expect(out.promise.freshField).toBe("asOf");
    expect(out.promise.refundAfterSec).toBe(180);
  });

  test("a token asset id gives a six decimal token price", () => {
    const out = parsePromise("a.eth", records({ asset: "0.0.429274", price: "1000000" }));
    expect(out.ok && out.promise.price.asset).toEqual({ hts: "0.0.429274", decimals: 6 });
  });

  test("a missing freshField means no freshness rule", () => {
    const { freshField: _drop, ...rest } = goodJson;
    const out = parsePromise("a.eth", {
      context: null,
      endpoint: "https://x.example",
      promise: JSON.stringify(rest),
    });
    expect(out.ok && out.promise.freshField).toBe(null);
  });

  test("a missing promise record is missing_record", () => {
    const out = parsePromise("a.eth", { ...records(), promise: null });
    expect(out).toMatchObject({ ok: false, reason: "missing_record" });
  });

  test("a missing endpoint record is missing_record", () => {
    const out = parsePromise("a.eth", { ...records(), endpoint: null });
    expect(out).toMatchObject({ ok: false, reason: "missing_record" });
  });

  test("broken JSON is bad_json", () => {
    expect(parsePromise("a.eth", { ...records(), promise: "{" })).toMatchObject({
      ok: false,
      reason: "bad_json",
    });
  });

  test("JSON that is not an object is bad_json", () => {
    for (const promise of ["[]", "null", "5", '"x"']) {
      expect(parsePromise("a.eth", { ...records(), promise })).toMatchObject({
        ok: false,
        reason: "bad_json",
      });
    }
  });

  test("refundAfterSec outside 60 to 3600 is bad_field", () => {
    badField(records({ refundAfterSec: 30 }));
    badField(records({ refundAfterSec: 3601 }));
    expect(parsePromise("a.eth", records({ refundAfterSec: 60 })).ok).toBe(true);
    expect(parsePromise("a.eth", records({ refundAfterSec: 3600 })).ok).toBe(true);
  });

  test("an HBAR price at or under the 0.25 HBAR fee floor is bad_field", () => {
    // Every check keeps the floor, so nothing would be left to pay the seller or refund the buyer.
    badField(records({ price: "25000000" }));
    badField(records({ price: "20000000" }));
    expect(parsePromise("a.eth", records({ price: "25000001" })).ok).toBe(true);
  });

  test("a non positive or fractional latency is bad_field", () => {
    badField(records({ maxLatencyMs: 0 }));
    badField(records({ maxLatencyMs: 1.5 }));
  });

  test("a price that is a number is bad_field", () => {
    badField(records({ price: 5.5 }));
    badField(records({ price: 500 }));
  });

  test("a price string that is not whole minor units or is zero is bad_field", () => {
    badField(records({ price: "5.5" }));
    badField(records({ price: "-5" }));
    badField(records({ price: "0" }));
  });

  test("an endpoint that is not https is bad_field", () => {
    badField(records({}, "ftp://x"));
    badField(records({}, "http://rates.example/rate"));
    badField(records({}, "not a url"));
  });

  test("http://localhost is bad_field unless local endpoints are allowed", () => {
    badField(records({}, "http://localhost:8787/rate"));
    const local = parsePromise("a.eth", records({}, "http://localhost:8787/rate"), {
      allowLocal: true,
    });
    expect(local.ok).toBe(true);
  });

  test("allowLocal still refuses plain http to any other host", () => {
    const out = parsePromise("a.eth", records({}, "http://rates.example/rate"), {
      allowLocal: true,
    });
    expect(out.ok).toBe(false);
  });

  test("an unknown version is bad_field", () => {
    badField(records({ v: 2 }));
  });

  test("a bad payTo or asset id is bad_field", () => {
    badField(records({ payTo: "7001" }));
    badField(records({ asset: "HBAR" }));
  });

  test("fields must be a list of non empty names", () => {
    badField(records({ fields: "hbarUsd" }));
    badField(records({ fields: [""] }));
    badField(records({ fields: [1] }));
  });

  test("maxAgeSec must be a positive whole number", () => {
    badField(records({ maxAgeSec: 0 }));
    badField(records({ maxAgeSec: "60" }));
  });

  test("freshField that is not a string is bad_field", () => {
    badField(records({ freshField: 5 }));
  });
});
