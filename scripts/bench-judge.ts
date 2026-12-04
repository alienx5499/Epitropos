// CPU benchmarks for the only pure hot code: judge (10,000 answers x 5 runs) and ledger totals
// growth (1k, 10k, 100k rows). No network. Run: bun scripts/bench-judge.ts
import {
  judge,
  type LedgerEntry,
  parsePromise,
  type SellerResponse,
  totals,
} from "@epitropos/escrow";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { printTable } from "./bench-stats.ts";

const parsed = parsePromise("weather.epitropos.eth", {
  context: null,
  endpoint: "https://seller.example/rate",
  promise: JSON.stringify({
    v: 1,
    payTo: "0.0.7001",
    asset: "0.0.0",
    price: "1500000000",
    fields: ["hbarUsd", "asOf"],
    freshField: "asOf",
    maxAgeSec: 60,
    maxLatencyMs: 3000,
    refundAfterSec: 180,
  }),
});
if (!parsed.ok) throw new Error(parsed.detail);
const p = parsed.promise;
const now = new Date();

// A mix of passing, stale, slow and broken answers, like a real day.
const answers: SellerResponse[] = Array.from({ length: 10_000 }, (_, i) => ({
  status: i % 50 === 0 ? 500 : 200,
  latencyMs: i % 7 === 0 ? 3500 : 300,
  timedOut: false,
  body:
    i % 11 === 0
      ? { hbarUsd: "0.05" }
      : {
          hbarUsd: "0.050909",
          asOf: new Date(now.getTime() - (i % 3 === 0 ? 600 : 5) * 1000).toISOString(),
        },
}));

const perCall: number[] = [];
for (let run = 0; run < 5; run++) {
  const t = Bun.nanoseconds();
  for (const a of answers) judge(p, a, now);
  perCall.push((Bun.nanoseconds() - t) / 1e3 / answers.length);
}
console.log("judge, microseconds per answer (each sample is the mean of 10,000 answers)");
printTable({ judge: perCall });

console.log("\nledger totals, ms for the whole ledger (one pass, Set lookup)");
const growth: Record<string, number[]> = {};
for (const size of [1_000, 10_000, 100_000]) {
  const rows: LedgerEntry[] = Array.from({ length: size }, (_, i) => ({
    paymentId: parsePaymentId(`0.0.1@1.${i}`),
    at: now,
    payer: parseAccountId(`0.0.${9000 + (i % 40)}`),
    kind: i % 4 === 0 ? "cost" : "fee_income",
    amount: tinybar(25_000_000n),
    txId: `0.0.1@1.${i}`,
  }));
  const builders = new Set(Array.from({ length: 20 }, (_, i) => `0.0.${9000 + i}`));
  growth[`totals ${size / 1000}k`] = Array.from({ length: 5 }, () => {
    const t = Bun.nanoseconds();
    totals(rows, builders);
    return (Bun.nanoseconds() - t) / 1e6;
  });
}
printTable(growth);
