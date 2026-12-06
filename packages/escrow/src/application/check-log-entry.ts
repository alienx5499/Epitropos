import { decisionHash } from "../domain/decision.ts";
import type { Escrow } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import type { CheckLogEntry } from "./ports.ts";

// The HCS record of a judged escrow, built from the escrow alone so a retry writes the same entry.
export const checkLogEntry = (e: Escrow): CheckLogEntry | null => {
  if (e.verdict === null || e.measured === null) return null;
  const pass = e.verdict.kind === "pass";
  // The fee is the seller's commission: only a pass the judge let through pays the seller.
  const paid = pass && e.decision?.verdict !== "cancel";
  return {
    paymentId: e.paymentId,
    seller: e.seller,
    verdict: pass ? "pass" : "fail",
    reasons: e.verdict.kind === "fail" ? e.verdict.reasons : [],
    latencyMs: e.measured.latencyMs,
    ageSec: e.measured.ageSec,
    price: e.price,
    fee: paid ? splitPayment(e.price).fee : { ...e.price, minor: 0n },
    scheduleId: e.scheduleId,
    at: e.measured.at,
    ...(e.decision && {
      agent: {
        decision: e.decision,
        decisionHash: decisionHash(e.decision),
        cancelTx: e.txs.cancel ?? null,
        refundTx: e.txs.refund ?? null,
      },
    }),
  };
};
