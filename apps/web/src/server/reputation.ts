import type { ReputationStore, ReputationWriter } from "@epitropos/escrow";
import {
  EnsReputationWriter,
  viemTextReader,
  viemTextWriter,
} from "@epitropos/escrow/infrastructure/ens";
import type { Hex } from "viem";

// The only place EPITROPOS_AGENT_KEY is read. `store` is the same store the escrows use. Returns
// null when the agent is not configured, so a deployment without it pays out exactly as before.
// The writer also has settled(), which a serverless host can hand to its keep-alive hook so the
// ENS mirror write finishes after the response.
export const reputationWriter = (
  store: ReputationStore,
): (ReputationWriter & { settled(): Promise<void> }) | null => {
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  const raw = process.env.EPITROPOS_AGENT_KEY;
  if (!rpcUrl || !raw) return null;
  const key = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
  return new EnsReputationWriter(store, viemTextReader(rpcUrl), viemTextWriter(rpcUrl, key));
};
