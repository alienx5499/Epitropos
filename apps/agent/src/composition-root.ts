import { createProtectedFetch } from "@epitropos/sdk";
import { parseAccountId } from "@epitropos/shared-kernel";
import { PrivateKey } from "@hiero-ledger/sdk";
import { createClientHederaSigner } from "@x402/hedera";
import type { BuyDeps } from "./buy.ts";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env var ${name}`);
  return v;
};

// maxTinybars is the buyer's own cap: the agent refuses to sign any payment above it.
export const buyerDeps = (maxTinybars: string, endpoint?: string): BuyDeps => {
  const signer = createClientHederaSigner(
    parseAccountId(need("BUYER_ACCOUNT_ID")),
    PrivateKey.fromStringECDSA(need("BUYER_PRIVATE_KEY")),
    { network: "hedera:testnet" },
  );
  return {
    protectedFetch: createProtectedFetch({
      signer,
      network: "hedera:testnet",
      endpoint,
      // A --via run never reads ENS, so it needs no RPC url.
      ensRpcUrl: endpoint ? undefined : need("SEPOLIA_RPC_URL"),
      maxTinybars,
    }),
    print: (line) => console.log(line),
  };
};
