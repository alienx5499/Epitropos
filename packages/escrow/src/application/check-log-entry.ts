import { tinybar } from "@epitropos/shared-kernel";
import type { Escrow } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import type { CheckLogEntry } from "./ports.ts";

const zeroLike = (e: Escrow) =>
  e.price.asset === "HBAR" ? tinybar(0n) : { ...e.price, minor: 0n };

// The HCS record of a judged escrow, built from the escrow alone so a retry writes the same entry.
export const checkLogEntry = (e: Escrow): CheckLogEntry | null => {
  if (e.verdict === null || e.measured === null) return null;
  const pass = e.verdict.kind === "pass";
  return {
    paymentId: e.paymentId,
    seller: e.seller,
    verdict: pass ? "pass" : "fail",
    reasons: e.verdict.kind === "fail" ? e.verdict.reasons : [],
    latencyMs: e.measured.latencyMs,
    ageSec: e.measured.ageSec,
    price: e.price,
    fee: pass ? splitPayment(e.price).fee : zeroLike(e),
    scheduleId: e.scheduleId,
    at: e.measured.at,
  };
};
