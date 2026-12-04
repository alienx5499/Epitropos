import { EnsResolver, viemTextReader } from "@epitropos/escrow/infrastructure/ens";
import { SystemClock } from "@epitropos/shared-kernel";

// Kept apart from the composition root so the home page loads viem only, not the Hedera SDK,
// x402 or Neon.

// The ENS names the demo buttons pay; set per deployment, read live from Sepolia when used.
export const demoSellers = () => ({
  good: process.env.DEMO_GOOD_SELLER || "weather.epitropos.eth",
  stale: process.env.DEMO_STALE_SELLER || "stale.epitropos.eth",
  sus: process.env.DEMO_SUS_SELLER || "sus.epitropos.eth",
});

let ens: EnsResolver | null = null;

// Needs only the public Sepolia RPC, so pages can show live promises without any Hedera key.
export const directory = (): EnsResolver => {
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  if (!rpcUrl) throw new Error("missing env var SEPOLIA_RPC_URL");
  // Local sellers on http://localhost are for a laptop demo only, never on a deployment.
  const allowLocal = process.env.ALLOW_LOCAL_SELLERS === "1" && !process.env.VERCEL;
  ens ??= new EnsResolver(viemTextReader(rpcUrl), SystemClock, { allowLocal });
  return ens;
};
