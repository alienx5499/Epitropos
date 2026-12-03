import { type Asset, parseAccountId, parsePaymentId } from "@epitropos/shared-kernel";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader } from "@x402/core/http";
import {
  type FacilitatorClient,
  HTTPFacilitatorClient,
  x402ResourceServer,
} from "@x402/core/server";
import type { Network, PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { PaymentRejected } from "../../application/errors.ts";
import type { PaymentGateway, SettledPayment } from "../../application/ports.ts";
import type { SellerPromise } from "../../domain/promise.ts";

const assetId = (a: Asset) => (a === "HBAR" ? "0.0.0" : a.hts);

export class X402Facilitator implements PaymentGateway {
  private readonly server: x402ResourceServer;
  private ready: Promise<void> | null = null;

  constructor(
    facilitator: FacilitatorClient,
    private readonly escrowAccount: string,
    private readonly network: Network = "hedera:testnet",
  ) {
    this.server = new x402ResourceServer(facilitator).register(network, new ExactHederaScheme());
  }

  // One GET /supported per process; a failure clears it so the next call tries again.
  private init(): Promise<void> {
    this.ready ??= this.server.initialize().catch((e) => {
      this.ready = null;
      throw e;
    });
    return this.ready;
  }

  private async requirements(p: SellerPromise): Promise<PaymentRequirements[]> {
    await this.init();
    return this.server.buildPaymentRequirements({
      scheme: "exact",
      payTo: this.escrowAccount,
      price: { asset: assetId(p.price.asset), amount: p.price.minor.toString() },
      network: this.network,
      maxTimeoutSeconds: 60,
    });
  }

  private resource(p: SellerPromise, url: string) {
    return { url, description: `Escrowed call to ${p.name}`, mimeType: "application/json" };
  }

  async paymentRequired(p: SellerPromise, resource: string) {
    const body = await this.server.createPaymentRequiredResponse(
      await this.requirements(p),
      this.resource(p, resource),
    );
    const headers = new Headers({ "PAYMENT-REQUIRED": encodePaymentRequiredHeader(body) });
    return { status: 402 as const, headers, body };
  }

  async settle(p: SellerPromise, _resource: string, header: string): Promise<SettledPayment> {
    let payload: PaymentPayload;
    try {
      payload = decodePaymentSignatureHeader(header);
    } catch {
      throw new PaymentRejected("malformed_payment_header");
    }
    const match = this.server.findMatchingRequirements(await this.requirements(p), payload);
    if (!match) throw new PaymentRejected("no_matching_requirements");

    const verify = await this.server.verifyPayment(payload, match).catch((e: unknown) => {
      throw new PaymentRejected(e instanceof Error ? e.message : "verify_failed");
    });
    if (!verify.isValid) throw new PaymentRejected(verify.invalidReason ?? "invalid_payment");
    // No retry here: a settle that timed out may still land, and the buyer is the one to retry.
    const settled = await this.server.settlePayment(payload, match).catch((e: unknown) => {
      throw new PaymentRejected(e instanceof Error ? e.message : "settle_failed");
    });
    if (!settled.success) throw new PaymentRejected(settled.errorReason ?? "settle_failed");

    const payer = settled.payer ?? verify.payer;
    if (!payer) throw new PaymentRejected("payer_unknown");
    return {
      paymentId: parsePaymentId(settled.transaction),
      txId: settled.transaction,
      payer: parseAccountId(payer),
      amount: p.price,
    };
  }
}

// Hedera consensus takes 3 to 5 s, so 10 s per facilitator call leaves room without hanging.
export const x402OrgFacilitator = (escrowAccount: string, url = "https://x402.org/facilitator") =>
  new X402Facilitator(new HTTPFacilitatorClient({ url, timeoutMs: 10_000 }), escrowAccount);
