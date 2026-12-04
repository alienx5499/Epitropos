import { type PaymentId, safeErrorText, withRetry } from "@epitropos/shared-kernel";
import { ageSec, judge, type SellerResponse } from "../domain/check.ts";
import { amend, type Escrow, transition } from "../domain/escrow.ts";
import type { SellerPromise } from "../domain/promise.ts";
import { decide } from "./agent-judge.ts";
import { checkLogEntry } from "./check-log-entry.ts";
import { StaleWrite, UnknownEscrow } from "./errors.ts";
import type { CheckLog } from "./ports.ts";
import { type ReleaseDeps, releasePass } from "./release-pass.ts";

export type RunCheckDeps = ReleaseDeps & { readonly checkLog: CheckLog };

const LOG_SAVE_TRIES = 5;

// Writes the log outcome onto whatever state the escrow reached, retrying on a race. After
// LOG_SAVE_TRIES lost races it marks the log pending instead, so retryCheckLogs writes it again
// and the escrow still gets its receipt.
const recordLog = async (
  deps: RunCheckDeps,
  id: PaymentId,
  logged: PromiseSettledResult<{ txId: string }>,
): Promise<Escrow> => {
  for (let attempt = 1; ; attempt++) {
    const e = await deps.store.get(id);
    if (!e) throw new UnknownEscrow(id);
    const next =
      logged.status === "fulfilled" && attempt <= LOG_SAVE_TRIES
        ? amend(e, { txs: { ...e.txs, log: logged.value.txId } })
        : amend(e, { logPending: true });
    try {
      await deps.store.save(next, e.version);
      return next;
    } catch (err) {
      if (!(err instanceof StaleWrite) || attempt >= LOG_SAVE_TRIES * 2) throw err;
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
  const measured = { latencyMs: r.latencyMs, ageSec: ageSec(p, r.body, now), at: now };
  const judged = transition(e, verdict.kind === "pass" ? "passed" : "failed", {
    verdict,
    measured,
  });
  const entry = checkLogEntry(judged);
  if (!entry) throw new Error(`judged escrow ${paymentId} has no log entry`);
  try {
    await deps.store.save(judged, e.version);
  } catch (err) {
    if (err instanceof StaleWrite) return (await deps.store.get(paymentId)) ?? e;
    throw err;
  }

  const agent = deps.agent;
  const decided =
    verdict.kind === "pass" && agent ? await decide({ ...deps, agent }, judged, p, r.body) : judged;
  const append = (x: Escrow) =>
    withRetry(() => deps.checkLog.append(checkLogEntry(x) ?? entry), {
      attempts: 3,
      baseMs: deps.retryBaseMs ?? 250,
      maxMs: 2000,
    });
  const settle = () =>
    verdict.kind === "pass" ? releasePass(deps, decided, p) : Promise.resolve(decided);

  // A cancel is logged after it runs so the entry carries its transaction ids; every other
  // outcome is logged beside the settlement, as before.
  let logged: PromiseSettledResult<{ txId: string }>;
  let settled: PromiseSettledResult<Escrow>;
  if (decided.decision?.verdict === "cancel") {
    settled = (await Promise.allSettled([settle()]))[0];
    logged = (
      await Promise.allSettled([append(settled.status === "fulfilled" ? settled.value : decided)])
    )[0];
  } else {
    [logged, settled] = await Promise.allSettled([append(decided), settle()]);
  }
  if (logged.status === "rejected") {
    console.warn(
      `check log failed for ${paymentId}, marked pending: ${safeErrorText(logged.reason)}`,
    );
  }
  const final = await recordLog(deps, paymentId, logged);
  if (settled.status === "rejected") throw settled.reason;
  return final;
};
