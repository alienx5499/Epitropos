import { parsePromise, type SellerPromise } from "../../src/domain/promise.ts";

// The SPEC F2 example promise, with fields a test wants changed.
export const promise = (
  over: Record<string, unknown> = {},
  name = "rates.epitropos.eth",
): SellerPromise => {
  const out = parsePromise(name, {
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
