import { describe, expect, test } from "bun:test";
import { parseAccountId, tinybar } from "@epitropos/shared-kernel";
import { promiseTerms } from "../src/server/promise-terms.ts";

const p = {
  name: "weather.epitropos.eth",
  endpoint: new URL("https://tryepitropos.vercel.app/seller/rate"),
  payTo: parseAccountId("0.0.7001"),
  price: tinybar(1_500_000_000n),
  fields: ["hbarUsd", "asOf"],
  freshField: "asOf",
  maxAgeSec: 60,
  maxLatencyMs: 3000,
  refundAfterSec: 180,
};

describe("promiseTerms", () => {
  test("states each promised term in plain words from the record itself", () => {
    expect(promiseTerms(p)).toEqual([
      ["Price", "15 HBAR per call, paid into escrow"],
      ["Fields", "The answer must carry hbarUsd and asOf"],
      ["Fresh", "asOf no older than 60 seconds"],
      ["Fast", "Answer within 3 seconds"],
      ["Refund", "Scheduled for 180 seconds after payment"],
      ["Paid to", "0.0.7001 on Hedera testnet"],
    ]);
  });

  test("a promise with no freshness field says so instead of inventing one", () => {
    const terms = promiseTerms({ ...p, freshField: null, fields: ["rate"], maxLatencyMs: 1500 });
    expect(terms).toContainEqual(["Fresh", "No freshness stamp promised"]);
    expect(terms).toContainEqual(["Fields", "The answer must carry rate"]);
    expect(terms).toContainEqual(["Fast", "Answer within 1.5 seconds"]);
  });
});
