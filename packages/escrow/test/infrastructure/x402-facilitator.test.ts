import { describe, expect, test } from "bun:test";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { FacilitatorClient } from "@x402/core/server";
import type {
  PaymentPayload,
  PaymentRequirements,
  SettleResponse,
  SupportedResponse,
  VerifyResponse,
} from "@x402/core/types";
import { PaymentRejected } from "../../src/application/errors.ts";
import { X402Facilitator } from "../../src/infrastructure/x402/x402-facilitator.ts";
import { promise } from "../support/promise.ts";

const ESCROW = "0.0.11640687";
const RESOURCE = "https://epitropos.example/api/call/rates.epitropos.eth";

class FakeFacilitator implements FacilitatorClient {
  verified: PaymentRequirements[] = [];
  settled: PaymentRequirements[] = [];
  verifyResult: VerifyResponse = { isValid: true, payer: "0.0.9001" };
  settleResult: SettleResponse = {
    success: true,
    payer: "0.0.9001",
    transaction: "0.0.9185802@1796218621.641600380",
    network: "hedera:testnet",
  };
  supportedCalls = 0;

  async getSupported(): Promise<SupportedResponse> {
    this.supportedCalls++;
    return {
      kinds: [
        {
          x402Version: 2,
          scheme: "exact",
          network: "hedera:testnet",
          extra: { feePayer: "0.0.9185802" },
        },
      ],
      extensions: [],
      signers: {},
    };
  }

  async verify(_p: PaymentPayload, r: PaymentRequirements): Promise<VerifyResponse> {
    this.verified.push(r);
    return this.verifyResult;
  }

  async settle(_p: PaymentPayload, r: PaymentRequirements): Promise<SettleResponse> {
    this.settled.push(r);
    return this.settleResult;
  }
}

const headerFor = async (gw: X402Facilitator, over: Partial<PaymentRequirements> = {}) => {
  const { body } = await gw.paymentRequired(promise(), RESOURCE);
  const accepted = { ...(body as { accepts: PaymentRequirements[] }).accepts[0], ...over };
  return encodePaymentSignatureHeader({
    x402Version: 2,
    resource: { url: RESOURCE, description: "", mimeType: "application/json" },
    accepted: accepted as PaymentRequirements,
    payload: { transaction: "base64-signed-transfer" },
  });
};

describe("X402Facilitator", () => {
  test("paymentRequired asks for the promise price in HBAR, paid to the escrow", async () => {
    const gw = new X402Facilitator(new FakeFacilitator(), ESCROW);
    const res = await gw.paymentRequired(promise(), RESOURCE);
    expect(res.status).toBe(402);
    const accepts = (res.body as { accepts: PaymentRequirements[] }).accepts;
    expect(accepts).toHaveLength(1);
    expect(accepts[0]).toMatchObject({
      scheme: "exact",
      network: "hedera:testnet",
      payTo: ESCROW,
      asset: "0.0.0",
      amount: "500000000",
      extra: { feePayer: "0.0.9185802" },
    });
    const header = res.headers.get("PAYMENT-REQUIRED");
    expect(decodePaymentRequiredHeader(header ?? "").accepts[0]?.amount).toBe("500000000");
  });

  test("the facilitator's supported list is read once per process", async () => {
    const f = new FakeFacilitator();
    const gw = new X402Facilitator(f, ESCROW);
    await Promise.all([
      gw.paymentRequired(promise(), RESOURCE),
      gw.paymentRequired(promise(), RESOURCE),
    ]);
    expect(f.supportedCalls).toBe(1);
  });

  test("a settled payment maps the Hedera tx id and the payer", async () => {
    const f = new FakeFacilitator();
    const gw = new X402Facilitator(f, ESCROW);
    const s = await gw.settle(promise(), RESOURCE, await headerFor(gw));
    expect(s as unknown).toEqual({
      paymentId: "0.0.9185802@1796218621.641600380",
      txId: "0.0.9185802@1796218621.641600380",
      payer: "0.0.9001",
      amount: { minor: 500_000_000n, asset: "HBAR" },
    });
    expect(f.settled).toHaveLength(1);
  });

  test("a failed settle throws PaymentRejected with the facilitator reason", async () => {
    const f = new FakeFacilitator();
    f.settleResult = {
      success: false,
      errorReason: "insufficient_funds",
      transaction: "",
      network: "hedera:testnet",
    };
    const gw = new X402Facilitator(f, ESCROW);
    const run = gw.settle(promise(), RESOURCE, await headerFor(gw));
    await expect(run).rejects.toThrow(PaymentRejected);
    await expect(run).rejects.toThrow("insufficient_funds");
  });

  test("an invalid payment is rejected before settling", async () => {
    const f = new FakeFacilitator();
    f.verifyResult = { isValid: false, invalidReason: "invalid_signature" };
    const gw = new X402Facilitator(f, ESCROW);
    await expect(gw.settle(promise(), RESOURCE, await headerFor(gw))).rejects.toThrow(
      "invalid_signature",
    );
    expect(f.settled).toHaveLength(0);
  });

  test("a payment for a smaller amount matches no requirement", async () => {
    const f = new FakeFacilitator();
    const gw = new X402Facilitator(f, ESCROW);
    const header = await headerFor(gw, { amount: "1" });
    await expect(gw.settle(promise(), RESOURCE, header)).rejects.toThrow(PaymentRejected);
    expect(f.verified).toHaveLength(0);
  });

  test("a header that is not a payment is rejected", async () => {
    const gw = new X402Facilitator(new FakeFacilitator(), ESCROW);
    await expect(gw.settle(promise(), RESOURCE, "not-base64-json")).rejects.toThrow(
      PaymentRejected,
    );
  });
});
