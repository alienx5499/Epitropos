import type { ReputationMirror } from "@epitropos/escrow";
import {
  EnsReputationMirror,
  viemResolverLookup,
  viemTextWriter,
} from "@epitropos/escrow/infrastructure/ens";
import { type Hex, isAddress } from "viem";
import { mirroredSellers } from "./directory.ts";

// EPITROPOS_SELLER_RESOLVERS is name=address pairs, comma separated, as the publish script
// printed them. A malformed pair stops startup rather than letting a write go somewhere unchecked.
const sellerResolvers = (raw: string): Map<string, Hex> =>
  new Map(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((pair) => {
        const [name, address] = pair.split("=").map((s) => s.trim());
        if (!name || !address || !isAddress(address)) {
          throw new Error("EPITROPOS_SELLER_RESOLVERS must be name=0xaddress pairs");
        }
        return [name.toLowerCase(), address];
      }),
  );

// The only place EPITROPOS_AGENT_KEY is read. Returns null when the agent or its allowlist is not
// configured: verdicts still go to the store, only the public ENS copy is off. settled() is for a
// serverless host's keep-alive hook, so a mirror write finishes after the response.
export const reputationMirror = (): (ReputationMirror & { settled(): Promise<void> }) | null => {
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  const raw = process.env.EPITROPOS_AGENT_KEY;
  const sellers = mirroredSellers();
  if (!rpcUrl || !raw || sellers.size === 0) return null;
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
  return new EnsReputationMirror(viemTextWriter(rpcUrl, key), viemResolverLookup(rpcUrl), {
    sellers,
    resolvers: sellerResolvers(process.env.EPITROPOS_SELLER_RESOLVERS ?? ""),
  });
};
