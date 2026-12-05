import { hbarPayingFetch } from "@epitropos/escrow/infrastructure/x402-buyer";
import { hashscanTx } from "@epitropos/shared-kernel";
import type { ClientHederaSigner } from "@x402/hedera";
import { type EndpointSource, sellerUrlResolver } from "./endpoint.ts";
import { CallFailedError } from "./errors.ts";

export type Verdict = "pass" | "fail" | "cancelled_by_agent" | "held" | "refunded" | "unknown";

export type ProtectedResult = {
  readonly verdict: Verdict;
  readonly escrowId: string;
  readonly paymentTx: string;
  readonly answer: string;
  readonly refundNote: string | null;
};

export type ProtectedFetchOptions = EndpointSource & {
  readonly signer: ClientHederaSigner;
  readonly network: "hedera:testnet";
  // Buyer's own cap in tinybars: no payment above it is ever signed. Default 20 HBAR.
  readonly maxTinybars?: string;
  readonly fetch?: typeof fetch;
};

const REFUND_NOTE = "the scheduled refund returns your payment by itself at expiry";
const NOTES: Readonly<Record<Verdict, string | null>> = {
  pass: null,
  fail: REFUND_NOTE,
  cancelled_by_agent:
    "the AI judge cancelled the payment and refunds it now; the scheduled refund is the backstop",
  held: `held for a person to approve; unless approved, ${REFUND_NOTE}`,
  refunded: "your payment was refunded",
  unknown: null,
};

// Any other header value is an escrow state that has no verdict yet, such as "opened".
const toVerdict = (raw: string | null): Verdict =>
  raw && raw !== "unknown" && Object.hasOwn(NOTES, raw) ? (raw as Verdict) : "unknown";

export const createProtectedFetch = (opts: ProtectedFetchOptions) => {
  const paying = hbarPayingFetch(opts.signer, opts.maxTinybars ?? "2000000000", opts.fetch);
  const urlFor = sellerUrlResolver(opts);

  return async (seller: string, init?: RequestInit): Promise<ProtectedResult> => {
    const res = await paying(await urlFor(seller), init);
    if (res.status !== 200) throw new CallFailedError(res.status, await res.text());
    const verdict = toVerdict(res.headers.get("X-Epitropos-Verdict"));
    const escrowId = res.headers.get("X-Epitropos-Escrow") ?? "";
    return {
      verdict,
      escrowId,
      paymentTx: escrowId ? hashscanTx(escrowId) : "",
      answer: await res.text(),
      refundNote: NOTES[verdict],
    };
  };
};
