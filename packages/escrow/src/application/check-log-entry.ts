import { tinybar } from "@epitropos/shared-kernel";
import { decisionHash } from "../domain/decision.ts";
import type { Escrow } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import type { CheckLogEntry } from "./ports.ts";

// The agent sent the money back, so the platform kept no fee even though the check passed.
const keepsFee = (e: Escrow) => e.state !== "agent_cancelling" && e.state !== "cancelled_by_agent";

const zeroLike = (e: Escrow) =>
  e.price.asset === "HBAR" ? tinybar(0n) : { ...e.price, minor: 0n };

// The HCS record of a judged escrow, built from the escrow alone so a retry writes the same entry.
export const checkLogEntry = (e: Escrow): CheckLogEntry | null => {
  if (e.verdict === null || e.measured === null) return null;
  const pass = e.verdict.kind === "pass";
  const earned = pass && keepsFee(e);
  return {
    paymentId: e.paymentId,
    seller: e.seller,
    verdict: pass ? "pass" : "fail",
    reasons: e.verdict.kind === "fail" ? e.verdict.reasons : [],
    latencyMs: e.measured.latencyMs,
    ageSec: e.measured.ageSec,
    price: e.price,
    fee: earned ? splitPayment(e.price).fee : zeroLike(e),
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
