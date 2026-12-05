import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";

export type TextReader = (name: string, key: string) => Promise<string | null>;

// Reads go through the Universal Resolver; multicall batching folds same-tick reads into one call.
// No retries: viem's default 3 retries turn the 4 s budget into 17 s while an RPC hangs.
export const viemTextReader = (
  rpcUrl: string,
  universalResolverAddress?: `0x${string}`,
): TextReader => {
  const client = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl, { timeout: 4000, retryCount: 0 }),
    batch: { multicall: true },
  });
  return async (name, key) =>
    (await client.getEnsText({ name, key, universalResolverAddress })) ?? null;
};
