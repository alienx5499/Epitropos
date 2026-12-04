import type { ReputationWriter } from "@epitropos/escrow";
import {
  EnsReputationWriter,
  viemTextReader,
  viemTextWriter,
} from "@epitropos/escrow/infrastructure/ens";
import type { Hex } from "viem";

// The only place EPITROPOS_AGENT_KEY is read. Returns null when the agent is not configured, so
// a deployment without it pays out exactly as before.
export const reputationWriter = (): ReputationWriter | null => {
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  const raw = process.env.EPITROPOS_AGENT_KEY;
  if (!rpcUrl || !raw) return null;
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
  return new EnsReputationWriter(viemTextReader(rpcUrl), viemTextWriter(rpcUrl, key));
};
