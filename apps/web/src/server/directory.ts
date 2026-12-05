import type { ReputationSource } from "@epitropos/escrow";
import { EnsResolver } from "@epitropos/escrow/infrastructure/ens";
import { viemTextReader } from "@epitropos/sdk";
import { SystemClock } from "@epitropos/shared-kernel";

// Kept apart from the composition root so the home page loads viem only, not the Hedera SDK,
// x402 or Neon.

// The ENS names the demo buttons pay; set per deployment, read live from Sepolia when used.
export const demoSellers = () => ({
  good: process.env.DEMO_GOOD_SELLER || "weather.epitropos.eth",
  stale: process.env.DEMO_STALE_SELLER || "stale.epitropos.eth",
  sus: process.env.DEMO_SUS_SELLER || "sus.epitropos.eth",
  silent: process.env.DEMO_SILENT_SELLER || "silent.epitropos.eth",
});

// Demo sellers that fail on purpose, so they stay callable after a prune and the demo can show it.
export const keptDemoSellers = (): string[] => {
  const d = demoSellers();
  return [d.stale, d.sus, d.silent];
};

const rpcUrl = (): string => {
  const url = process.env.SEPOLIA_RPC_URL;
  if (!url) throw new Error("missing env var SEPOLIA_RPC_URL");
  return url;
};

// The epitropos.eth subnames whose ENS reputation record Epitropos writes. Only these are mirrored,
// and only their record may stand in for a seller the store has not seen.
export const mirroredSellers = (): Set<string> =>
  new Set(
    (process.env.EPITROPOS_SELLERS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

// Local sellers on http://localhost are for a laptop demo only, never on a deployment.
const allowLocal = () => process.env.ALLOW_LOCAL_SELLERS === "1" && !process.env.VERCEL;

let display: EnsResolver | null = null;
let quoting: EnsResolver | null = null;

// For pages: needs only the public Sepolia RPC, so they can show live promises without any
// Hedera key or database. It never decides a payment, so it reads reputation from ENS alone.
export const directory = (): EnsResolver => {
  display ??= new EnsResolver(
    viemTextReader(rpcUrl()),
    SystemClock,
    { allowLocal: allowLocal() },
    null,
    mirroredSellers(),
  );
  return display;
};

// For quoting and paying: the store's reputation is the source of truth, the ENS record only a
// fallback for sellers the store has not seen.
export const quoteDirectory = (reputations: ReputationSource): EnsResolver => {
  quoting ??= new EnsResolver(
    viemTextReader(rpcUrl()),
    SystemClock,
    { allowLocal: allowLocal() },
    reputations,
    mirroredSellers(),
    new Set(keptDemoSellers().map((n) => n.toLowerCase())),
  );
  return quoting;
};
