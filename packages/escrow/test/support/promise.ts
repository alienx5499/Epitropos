import { parsePromise, type SellerPromise } from "../../src/domain/promise.ts";

// The SPEC F2 example promise as a seller publishes it.
export const PROMISE_FIELDS = {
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

// The example seller's ENS text records.
export const ensRecords: Record<string, string> = {
  "agent-context": "HBAR/USD rate",
  "agent-endpoint[web]": "https://rates.example/rate",
  "eth.epitropos.promise": JSON.stringify(PROMISE_FIELDS),
};

// The example promise, with fields a test wants changed.
export const promise = (
  over: Record<string, unknown> = {},
  name = "rates.epitropos.eth",
): SellerPromise => {
  const out = parsePromise(name, {
    context: null,
    endpoint: "https://rates.example/rate",
    promise: JSON.stringify({ ...PROMISE_FIELDS, ...over }),
  });
  if (!out.ok) throw new Error(out.detail);
  return out.promise;
};
