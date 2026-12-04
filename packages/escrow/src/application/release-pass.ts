import { type Escrow, transition } from "../domain/escrow.ts";
import { guardDecision, needsApproval } from "../domain/policy.ts";
import type { SellerPromise } from "../domain/promise.ts";
import { cancelByAgent } from "./agent-cancel.ts";
import type { AgentDeps } from "./agent-judge.ts";
import { claim, reread, type SettlePassDeps, settlePass } from "./settle-pass.ts";

export type ReleaseDeps = SettlePassDeps & { readonly agent?: AgentDeps };

// Where a passing answer goes after the judge: back to the buyer if it said cancel, to a person
// if the payment is too large for the agent or would pass the seller's cap, otherwise to the
// seller as before. A held escrow keeps its refund schedule, so waiting never puts the buyer's
// money at risk.
export const releasePass = async (
  deps: ReleaseDeps,
  e: Escrow,
  p: SellerPromise,
): Promise<Escrow> => {
  if (e.decision?.verdict === "cancel" && guardDecision(e, e.decision, deps.clock.now()).ok) {
    return cancelByAgent(deps, e);
  }
  if (deps.agent && needsApproval(deps.agent.policy, e.price)) {
    const held = await claim(deps.store, transition(e, "awaiting_approval"), e);
    return held ?? reread(deps.store, e.paymentId);
  }
  // The cap is enforced inside the claim, so two racing passes cannot both fit under it.
  return settlePass(deps, e.paymentId, p.payTo, deps.agent?.policy.sellerCap ?? null);
};
