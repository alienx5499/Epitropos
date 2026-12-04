// Live check path benchmark: pays real testnet HBAR through a running Epitropos, so only on purpose.
// RUN_LIVE=1 bun --env-file=<path to .env> scripts/bench-check.ts --base https://<app> --good 20 --stale 10
// Prints p50, p95, min and max of what the buyer waits and of the route's own Server-Timing parts.
import { parseArgs } from "node:util";
import { PrivateKey } from "@hiero-ledger/sdk";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { parseServerTiming, printTable } from "./bench-stats.ts";
import { need } from "./env.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    good: { type: "string", default: "20" },
    stale: { type: "string", default: "10" },
    "good-seller": { type: "string", default: "weather.epitropos.eth" },
    "stale-seller": { type: "string", default: "stale.epitropos.eth" },
  },
});
if (process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1: every call pays testnet HBAR");
if (!values.base) throw new Error("--base <app url> is required");

const signer = createClientHederaSigner(
  need("BUYER_ACCOUNT_ID"),
  PrivateKey.fromStringECDSA(need("BUYER_PRIVATE_KEY")),
  { network: "hedera:testnet" },
);
const client = new x402Client().register("hedera:testnet", new ExactHederaScheme(signer));
client.setSpendControls({
  allowedAssets: [{ network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "2000000000" }],
});
const pay = wrapFetchWithPayment(fetch, client);

const samples: Record<string, number[]> = {};
const add = (k: string, v: number) => {
  samples[k] ??= [];
  samples[k].push(v);
};

const plan = [
  ...Array.from({ length: Number(values.good) }, () => values["good-seller"] as string),
  ...Array.from({ length: Number(values.stale) }, () => values["stale-seller"] as string),
];
// Sequential on purpose: each call is one buyer waiting, and parallel calls would share the
// escrow account's transaction queue and blur the numbers.
for (const [i, name] of plan.entries()) {
  const t = performance.now();
  const res = await pay(`${values.base.replace(/\/$/, "")}/api/call/${name}`);
  const total = performance.now() - t;
  await res.text();
  const verdict = res.headers.get("X-Epitropos-Verdict") ?? `HTTP ${res.status}`;
  console.log(`${i + 1}/${plan.length} ${name} ${verdict} ${total.toFixed(0)} ms`);
  if (res.status !== 200) continue;
  add(`buyer ${verdict}`, total);
  for (const [k, v] of Object.entries(parseServerTiming(res.headers.get("Server-Timing") ?? "")))
    add(k, v);
}
console.log("");
printTable(samples);
