import { viemTextReader } from "@epitropos/escrow/infrastructure";
import { hbarPayingFetch } from "@epitropos/escrow/infrastructure/x402-buyer";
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
export const buyerDeps = (maxTinybars: string): BuyDeps => {
  const signer = createClientHederaSigner(
    parseAccountId(need("BUYER_ACCOUNT_ID")),
    PrivateKey.fromStringECDSA(need("BUYER_PRIVATE_KEY")),
    { network: "hedera:testnet" },
  );
  const read = viemTextReader(need("SEPOLIA_RPC_URL"));
  return {
    fetchPaid: hbarPayingFetch(signer, maxTinybars),
    readEndpoint: () => read("epitropos.eth", "agent-endpoint[web]"),
    print: (line) => console.log(line),
  };
};
