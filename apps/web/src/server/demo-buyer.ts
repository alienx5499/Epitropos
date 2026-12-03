import { PrivateKey } from "@hiero-ledger/sdk";
import { x402Client } from "@x402/core/client";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentRequired } from "@x402/core/types";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import type { DemoPay } from "./demo.ts";
import { type PaidCallDeps, paidCall } from "./paid-call.ts";

// The builder's own demo buyer pays in process: the same 402, signature and settle a remote
// agent goes through, without a second HTTP hop inside one function call.
export const demoBuyer = (
  deps: PaidCallDeps,
  buyerId: string,
  buyerKey: string,
  maxTinybars: string,
): DemoPay => {
  const signer = createClientHederaSigner(buyerId, PrivateKey.fromStringECDSA(buyerKey), {
    network: "hedera:testnet",
  });
  const client = new x402Client().register("hedera:testnet", new ExactHederaScheme(signer));
  client.setSpendControls({
    allowedAssets: [
      { network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: maxTinybars },
    ],
  });
  return async (name, origin) => {
    const resource = `${origin}/api/call/${encodeURIComponent(name)}`;
    const required = await paidCall(deps, name, null, resource);
    if (required.status !== 402) {
      return {
        status: required.status,
        escrowId: null,
        verdict: null,
        error: await required.text(),
      };
    }
    const payload = await client.createPaymentPayload((await required.json()) as PaymentRequired);
    const res = await paidCall(deps, name, encodePaymentSignatureHeader(payload), resource);
    return {
      status: res.status,
      escrowId: res.headers.get("X-Epitropos-Escrow"),
      verdict: res.headers.get("X-Epitropos-Verdict"),
      ...(res.status === 200 ? {} : { error: await res.text() }),
    };
  };
};
