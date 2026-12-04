import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import type { ClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";

// The buyer side of x402, shared by the CLI agent and the browser wallet. Only Hedera testnet is
// registered, and an HBAR payment above maxTinybars is refused before the signer is asked.
export const hbarPayingFetch = (
  signer: ClientHederaSigner,
  maxTinybars: string,
  base: typeof fetch = fetch,
) => {
  const client = new x402Client().register("hedera:testnet", new ExactHederaScheme(signer));
  // HBAR is not a default x402 asset, so it has to be allowed by name.
  client.setSpendControls({
    allowedAssets: [
      { network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: maxTinybars },
    ],
  });
  return wrapFetchWithPayment(base, client);
};
