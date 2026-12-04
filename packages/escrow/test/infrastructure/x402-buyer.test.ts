import { describe, expect, test } from "bun:test";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";
import type { ClientHederaSigner } from "@x402/hedera";
import { hbarPayingFetch } from "../../src/infrastructure/x402/x402-buyer.ts";

const URL_ = "https://epitropos.example/api/call/weather.epitropos.eth";

const requirements = (over: Partial<PaymentRequirements> = {}): PaymentRequirements => ({
  scheme: "exact",
  network: "hedera:testnet",
  asset: "0.0.0",
  amount: "1500000000",
  payTo: "0.0.11640687",
  maxTimeoutSeconds: 60,
  extra: { feePayer: "0.0.9185802" },
  ...over,
});

// A seller that answers 402 first, then 200 once a payment header arrives.
const setup = (req: PaymentRequirements) => {
  const paid: string[] = [];
  const signed: PaymentRequirements[] = [];
  // The x402 wrapper always hands its fetch a Request.
  const base = (async (input: Request) => {
    const header = input.headers.get("PAYMENT-SIGNATURE");
    if (header) {
      paid.push(header);
      return new Response("ok", { status: 200 });
    }
    const body: PaymentRequired = {
      x402Version: 2,
      resource: { url: URL_, description: "call", mimeType: "application/json" },
      accepts: [req],
    };
    return Response.json(body, {
      status: 402,
      headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(body) },
    });
  }) as typeof fetch;
  const signer: ClientHederaSigner = {
    accountId: "0.0.5005",
    createPartiallySignedTransferTransaction: async (r) => {
      signed.push(r);
      return "c2lnbmVk";
    },
  };
  return { base, signer, paid, signed };
};

describe("hbarPayingFetch", () => {
  test("pays a testnet HBAR price up to the cap", async () => {
    const { base, signer, paid, signed } = setup(requirements());
    const res = await hbarPayingFetch(signer, "1500000000", base)(URL_);
    expect(res.status).toBe(200);
    expect(signed.map((r) => r.amount)).toEqual(["1500000000"]);
    expect(paid).toHaveLength(1);
  });

  test("never asks the signer for a price above the cap", async () => {
    const { base, signer, paid, signed } = setup(requirements({ amount: "1500000001" }));
    await expect(hbarPayingFetch(signer, "1500000000", base)(URL_)).rejects.toThrow(
      "spendControls",
    );
    expect(signed).toEqual([]);
    expect(paid).toEqual([]);
  });

  test("never pays on mainnet or in a token it was not told about", async () => {
    for (const over of [{ network: "hedera:mainnet" as const }, { asset: "0.0.429274" }]) {
      const { base, signer, signed } = setup(requirements(over));
      await expect(hbarPayingFetch(signer, "1500000000", base)(URL_)).rejects.toThrow();
      expect(signed).toEqual([]);
    }
  });
});
