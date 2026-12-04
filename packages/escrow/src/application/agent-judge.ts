import { safeErrorText, tinybar } from "@epitropos/shared-kernel";
import {
  type AgentDecision,
  judgeInputOf,
  microUsdToTinybars,
  missingPromised,
  rejectedDecision,
  unavailableDecision,
} from "../domain/decision.ts";
import { amend, type Escrow } from "../domain/escrow.ts";
import { guardDecision, type ReleasePolicy } from "../domain/policy.ts";
import type { SellerPromise } from "../domain/promise.ts";
import type { AnswerJudge, ReferenceRate } from "./ports.ts";
import { claim, reread, type SettlePassDeps } from "./settle-pass.ts";

// Without these the escrow follows the deterministic path alone.
export type AgentDeps = {
  readonly judge: AnswerJudge;
  readonly rate: ReferenceRate;
  readonly policy: ReleasePolicy;
};

// Fails open: a missing reference or a judge that breaks its promise never stops a payment, since
// the scheduled refund still protects the buyer.
export const askJudge = async (
  agent: AgentDeps,
  p: SellerPromise,
  answer: unknown,
  now: Date,
): Promise<AgentDecision> => {
  try {
    const input = judgeInputOf(p, answer, await agent.rate.current());
    const missing = missingPromised(p, answer);
    if (missing.length > 0) {
      return rejectedDecision(input, `promised field missing: ${missing.join(", ")}`);
    }
    return await agent.judge.judge(input);
  } catch (err) {
    console.warn(`judge failed for ${p.name}: ${safeErrorText(err)}`);
    return unavailableDecision(now, "none", null);
  }
};

// Asks the judge about a passing answer and keeps its decision on the escrow. The inference is
// booked as a cost whether or not the decision still counts.
export const decide = async (
  deps: SettlePassDeps & { readonly agent: AgentDeps },
  e: Escrow,
  p: SellerPromise,
  answer: unknown,
): Promise<Escrow> => {
  const now = deps.clock.now();
  const d = await askJudge(deps.agent, p, answer, now);
  const tinybars = microUsdToTinybars(d.costMicroUsd, d.rate.usdPerHbar);
  // Independent writes: the cost row is idempotent per payment and the decision save is version checked.
  const [, saved] = await Promise.all([
    tinybars > 0n
      ? deps.store.appendLedger({
          paymentId: e.paymentId,
          at: now,
          payer: e.buyer,
          kind: "inference_cost",
          amount: tinybar(tinybars),
          txId: e.paymentId,
        })
      : Promise.resolve(),
    guardDecision(e, d, now).ok ? claim(deps.store, amend(e, { decision: d }), e) : null,
  ]);
  if (saved === null) return guardDecision(e, d, now).ok ? reread(deps.store, e.paymentId) : e;
  return saved;
};
