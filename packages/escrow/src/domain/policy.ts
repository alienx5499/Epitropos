import { type Money, tinybar } from "@epitropos/shared-kernel";
import type { AgentDecision } from "./decision.ts";
import { canCancel, type Escrow } from "./escrow.ts";

export type ReleasePolicy = {
  // A payment above this is never auto-paid; it waits for a person.
  readonly approvalThreshold: Money;
  // The most one seller may be paid in one window, counting payments already claimed, without a
  // person. The window opens with the seller's first claim and lasts SELLER_CAP_WINDOW_HOURS.
  readonly sellerCap: Money;
  // Epitropos's own sellers, lower case. Their payouts go to its own account, so there is no one
  // to protect and a flood of calls can never lock them.
  readonly uncappedSellers?: ReadonlySet<string>;
};

// A cap over all time would stop paying a busy seller for good; one per day keeps the guard.
export const SELLER_CAP_WINDOW_HOURS = 24;

// The cap a seller's payouts are held to, or null for one of Epitropos's own sellers.
export const capFor = (policy: ReleasePolicy, seller: string): Money | null =>
  policy.uncappedSellers?.has(seller.toLowerCase()) ? null : policy.sellerCap;

export const RELEASE_POLICY: ReleasePolicy = {
  approvalThreshold: tinybar(5_000_000_000n),
  sellerCap: tinybar(100_000_000_000n),
};

// A payment above the threshold, or in an asset with no known value, always waits for a person.
// The per-seller cap is not checked here: it needs every claim in flight, so the store enforces
// it atomically when the payout is claimed.
export const needsApproval = (policy: ReleasePolicy, price: Money): boolean =>
  price.asset !== "HBAR" || price.minor > policy.approvalThreshold.minor;

export type DecisionGuard = { readonly ok: true } | { readonly ok: false; readonly reason: string };

// A decision only counts while the escrow is open and unpaid. A cancel also needs a live refund
// schedule it can still delete before the schedule runs on its own.
export const guardDecision = (e: Escrow, d: AgentDecision, now: Date): DecisionGuard => {
  if (e.state !== "passed") return { ok: false, reason: `escrow is ${e.state}, not open` };
  if (d.verdict === "cancel" && (e.scheduleId === null || !canCancel(e, now))) {
    return { ok: false, reason: "refund schedule can no longer be deleted" };
  }
  return { ok: true };
};
