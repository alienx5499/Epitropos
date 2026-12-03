import { viemTextReader } from "@epitropos/escrow/infrastructure";
import { PrivateKey } from "@hiero-ledger/sdk";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import type { BuyDeps } from "./buy.ts";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env var ${name}`);
  return v;
};

// maxTinybars is the buyer's own cap: the agent refuses to sign any payment above it.
export const buyerDeps = (maxTinybars: string): BuyDeps => {
  const signer = createClientHederaSigner(
    need("BUYER_ACCOUNT_ID"),
    PrivateKey.fromStringECDSA(need("BUYER_PRIVATE_KEY")),
    { network: "hedera:testnet" },
  );
  const client = new x402Client().register("hedera:testnet", new ExactHederaScheme(signer));
  // HBAR is not a default x402 asset, so it has to be allowed by name.
  client.setSpendControls({
    allowedAssets: [
      { network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: maxTinybars },
    ],
  });
  const read = viemTextReader(need("SEPOLIA_RPC_URL"));
  return {
    fetchPaid: wrapFetchWithPayment(fetch, client),
    readEndpoint: () => read("epitropos.eth", "agent-endpoint[web]"),
    print: (line) => console.log(line),
  };
};
