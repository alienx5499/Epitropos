import { describe, expect, test } from "bun:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import { x402Client } from "@x402/core/client";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { X402Facilitator } from "../../src/infrastructure/x402/x402-facilitator.ts";
import { promise } from "../support/promise.ts";

// Pays 0.01 HBAR from the demo buyer to the escrow on testnet. Run only on purpose.
const live = process.env.RUN_LIVE === "1";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env var ${name}`);
  return v;
};

describe.skipIf(!live)("x402 on hedera:testnet (live)", () => {
  test("a buyer pays 0.01 HBAR into escrow through the x402.org facilitator", async () => {
    const escrow = need("ESCROW_ACCOUNT_ID");
    const buyer = need("BUYER_ACCOUNT_ID");
    const key = PrivateKey.fromStringECDSA(need("BUYER_PRIVATE_KEY"));
    const p = promise({ price: "1000000" });
    const gw = new X402Facilitator(
      new HTTPFacilitatorClient({ url: "https://x402.org/facilitator", timeoutMs: 10_000 }),
      escrow,
    );
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const header = req.headers.get("PAYMENT-SIGNATURE");
        if (!header) {
          const r = await gw.paymentRequired(p, req.url);
          return Response.json(r.body, { status: 402, headers: r.headers });
        }
        // Money holds bigint minor units, which JSON cannot encode, so send only what the test reads.
        const s = await gw.settle(p, req.url, header);
        return Response.json({
          paymentId: String(s.paymentId),
          payer: String(s.payer),
          txId: s.txId,
        });
      },
    });
    try {
      const signer = createClientHederaSigner(buyer, key, { network: "hedera:testnet" });
      const client = new x402Client().register("hedera:testnet", new ExactHederaScheme(signer));
      // HBAR is not a default x402 asset, so the buyer allows it explicitly up to the price.
      client.setSpendControls({
        allowedAssets: [
          { network: "hedera:testnet", asset: "0.0.0", maxAmountPerPayment: "1000000" },
        ],
      });
      const res = await wrapFetchWithPayment(fetch, client)(`http://127.0.0.1:${server.port}/call`);
      const body = (await res.json()) as { paymentId: string; payer: string };
      expect(res.status).toBe(200);
      expect(body.payer).toBe(buyer);
      console.log(`payment ${body.paymentId}`);
    } finally {
      server.stop(true);
    }
  }, 60_000);
});
