import { type PaymentId, tinybar, withRetry } from "@epitropos/shared-kernel";
import { ageSec, judge, type SellerResponse } from "../domain/check.ts";
import { amend, type Escrow, transition } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import type { SellerPromise } from "../domain/promise.ts";
import { StaleWrite, UnknownEscrow } from "./errors.ts";
import type { CheckLog, CheckLogEntry } from "./ports.ts";
import { type SettlePassDeps, settlePass } from "./settle-pass.ts";

export type RunCheckDeps = SettlePassDeps & { readonly checkLog: CheckLog };

const zeroLike = (e: Escrow) =>
  e.price.asset === "HBAR" ? tinybar(0n) : { ...e.price, minor: 0n };

const logEntry = (e: Escrow, p: SellerPromise, r: SellerResponse, now: Date): CheckLogEntry => {
  const pass = e.verdict?.kind === "pass";
  return {
    paymentId: e.paymentId,
    seller: e.seller,
    verdict: pass ? "pass" : "fail",
    reasons: e.verdict?.kind === "fail" ? e.verdict.reasons : [],
    latencyMs: r.latencyMs,
    ageSec: ageSec(p, r.body, now),
    price: e.price,
    fee: pass ? splitPayment(e.price).fee : zeroLike(e),
    scheduleId: e.scheduleId,
    at: now,
  };
};

// Writes the log outcome onto whatever state the escrow reached, retrying once on a race.
const recordLog = async (
  deps: RunCheckDeps,
  id: PaymentId,
  logged: PromiseSettledResult<{ txId: string }>,
): Promise<Escrow> => {
  for (let attempt = 0; ; attempt++) {
    const e = await deps.store.get(id);
    if (!e) throw new UnknownEscrow(id);
    const next =
      logged.status === "fulfilled"
        ? amend(e, { txs: { ...e.txs, log: logged.value.txId } })
        : amend(e, { logPending: true });
    try {
      await deps.store.save(next, e.version);
      return next;
    } catch (err) {
      if (!(err instanceof StaleWrite) || attempt > 0) throw err;
    }
  }
};

export const runCheck = async (
  deps: RunCheckDeps,
  paymentId: PaymentId,
  p: SellerPromise,
  r: SellerResponse,
): Promise<Escrow> => {
  const e = await deps.store.get(paymentId);
  if (!e) throw new UnknownEscrow(paymentId);
  if (e.state !== "clock_running") return e;

  const now = deps.clock.now();
  const verdict = judge(p, r, now);
  const judged = transition(e, verdict.kind === "pass" ? "passed" : "failed", { verdict });
  try {
    await deps.store.save(judged, e.version);
  } catch (err) {
    if (err instanceof StaleWrite) return (await deps.store.get(paymentId)) ?? e;
    throw err;
  }

  const [logged, settled] = await Promise.allSettled([
    withRetry(() => deps.checkLog.append(logEntry(judged, p, r, now)), {
      attempts: 3,
      baseMs: deps.retryBaseMs ?? 250,
      maxMs: 2000,
    }),
    verdict.kind === "pass" ? settlePass(deps, paymentId, p.payTo) : Promise.resolve(judged),
  ]);
  if (logged.status === "rejected") {
    console.warn(`check log failed for ${paymentId}, marked pending: ${String(logged.reason)}`);
  }
  const final = await recordLog(deps, paymentId, logged);
  if (settled.status === "rejected") throw settled.reason;
  return final;
};
