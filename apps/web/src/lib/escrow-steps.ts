import type { EscrowView } from "@epitropos/escrow";
import {
  formatHbar,
  hashscanSchedule,
  hashscanTx,
  tachiscanContract,
  tachiscanTx,
  tinybar,
} from "@epitropos/shared-kernel";

export type StepStatus = "done" | "active" | "pending" | "fail" | "refund";
export type Step = {
  readonly key: string;
  readonly title: string;
  readonly detail?: string;
  readonly status: StepStatus;
  readonly link?: {
    readonly href: string;
    readonly id: string;
    readonly what: string;
    readonly site: string;
  };
};
export type Outcome = { readonly label: string; readonly tone: "idle" | "wait" | "ok" | "refund" };

const txLink = (what: string, id: string | undefined) =>
  id ? { href: hashscanTx(id), id, what, site: "HashScan" } : undefined;

const utcTime = (iso: string) => `${iso.slice(11, 19)} UTC`;

// Shown before any call, so the path a payment takes is visible from the start.
export const IDLE_STEPS: readonly Step[] = [
  { key: "paid", title: "Paid into escrow", status: "pending" },
  { key: "clock", title: "Refund clock set on Hedera", status: "pending" },
  { key: "check", title: "Answer checked against the ENS promise", status: "pending" },
  { key: "end", title: "Seller paid, or buyer refunded", status: "pending" },
];

const receiptStep = (r: EscrowView["receipt"]): Step[] => {
  if (!r) return [];
  if (r.status === "pending") {
    return [{ key: "receipt", title: "Receipt pending", status: "active" }];
  }
  const link = r.tx
    ? { href: tachiscanTx(r.tx), id: r.tx, what: "Receipt transaction" }
    : { href: tachiscanContract(r.contract), id: r.contract, what: "Receipt contract" };
  return [
    {
      key: "receipt",
      title: "Receipt on Bitcoin Signet",
      status: "done",
      link: { ...link, site: "Tachi explorer" },
    },
  ];
};

const outcomeSteps = (e: EscrowView): Step[] => {
  const pass = e.verdict?.kind === "pass";
  const base: Step[] = [
    {
      key: "paid",
      title: "Paid into escrow",
      detail: e.asset === "HBAR" ? `${formatHbar(tinybar(BigInt(e.price)))} HBAR` : undefined,
      status: "done",
      link: txLink("Payment", e.txs.payment),
    },
    {
      key: "clock",
      title: "Refund clock set on Hedera",
      detail: e.expiresAt ? `Refund scheduled for ${utcTime(e.expiresAt)}` : undefined,
      status: e.scheduleId ? "done" : "active",
      link: e.scheduleId
        ? {
            href: hashscanSchedule(e.scheduleId),
            id: e.scheduleId,
            what: "Schedule",
            site: "HashScan",
          }
        : undefined,
    },
    e.verdict === null
      ? { key: "check", title: "Checking the answer against the ENS promise", status: "active" }
      : pass
        ? { key: "check", title: "Answer kept the promise", status: "done" }
        : {
            key: "check",
            title: "Answer broke the promise",
            detail: `Failed: ${e.verdict.reasons.join(", ")}`,
            status: "fail",
          },
  ];
  if (e.state === "refunded_direct") {
    return [
      ...base,
      {
        key: "refund",
        title: "Refunded directly",
        status: "refund",
        link: txLink("Refund", e.txs.refund),
      },
    ];
  }
  if (e.verdict === null) {
    return [...base, { key: "end", title: "Seller paid, or buyer refunded", status: "pending" }];
  }
  if (pass && e.state !== "refunded_late") {
    return [
      ...base,
      {
        key: "cancel",
        title: "Refund schedule deleted",
        status: e.txs.cancel ? "done" : "active",
        link: txLink("Schedule delete", e.txs.cancel),
      },
      {
        key: "payout",
        title: "Seller paid, fee kept",
        status: e.state === "paid_out" ? "done" : "pending",
        link: txLink("Payout", e.txs.payout),
      },
    ];
  }
  const refunded = Boolean(e.txs.refund);
  return [
    ...base,
    {
      key: "refund",
      title: refunded ? "Refund fired by itself" : "Waiting for the clock to run out",
      detail: refunded ? "Hedera ran the scheduled transfer. No server sent it." : undefined,
      status: refunded ? "refund" : "active",
      link: txLink("Refund", e.txs.refund),
    },
  ];
};

export const escrowSteps = (e: EscrowView): Step[] => [
  ...outcomeSteps(e),
  ...receiptStep(e.receipt),
];

export const outcome = (e: EscrowView | null): Outcome => {
  if (!e) return { label: "Waiting for a call", tone: "idle" };
  if (e.state === "paid_out") return { label: "Paid out", tone: "ok" };
  if (e.txs.refund) return { label: "Refunded", tone: "refund" };
  if (e.verdict === null) return { label: "Checking", tone: "wait" };
  if (e.verdict.kind === "fail" || e.state === "refunded_late")
    return { label: "Refund scheduled", tone: "refund" };
  return { label: "Paying the seller", tone: "wait" };
};
