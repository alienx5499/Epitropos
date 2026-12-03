"use client";

import type { EscrowView } from "@epitropos/escrow";
import { useEffect, useState } from "react";

type Step = { label: string; done: boolean; waiting?: boolean; detail?: string };

const steps = (e: EscrowView): Step[] => {
  const pass = e.verdict?.kind === "pass";
  const fail = e.verdict?.kind === "fail";
  const base: Step[] = [
    { label: "Paid into escrow", done: true, detail: e.txs.payment },
    {
      label: "Refund clock started on Hedera",
      done: e.scheduleId !== null,
      detail: e.scheduleId ?? undefined,
    },
    {
      label: e.verdict
        ? `Verdict: ${pass ? "PASS" : `FAIL (${fail ? e.verdict.reasons.join(", ") : ""})`}`
        : "Checking the seller's answer",
      done: e.verdict !== null,
    },
  ];
  if (e.state === "refunded_direct")
    return [...base, { label: "Refunded directly", done: true, detail: e.txs.refund }];
  if (pass && e.state !== "refunded_late") {
    return [
      ...base,
      { label: "Refund schedule deleted", done: Boolean(e.txs.cancel), detail: e.txs.cancel },
      { label: "Seller paid, 2% fee kept", done: e.state === "paid_out", detail: e.txs.payout },
    ];
  }
  if (e.verdict) {
    return [
      ...base,
      {
        label: e.txs.refund ? "Refund fired by itself" : "Waiting for the refund to fire",
        done: Boolean(e.txs.refund),
        waiting: !e.txs.refund,
        detail: e.txs.refund,
      },
    ];
  }
  return base;
};

// One poll per open escrow, every 2 s, stopping once the escrow is final.
export function EscrowTimeline({ id }: { id: string }) {
  const [escrow, setEscrow] = useState<EscrowView | null>(null);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const res = await fetch(`/api/escrow/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (stop) return;
      if (res.ok) {
        const view = (await res.json()) as EscrowView;
        setEscrow(view);
        if (view.final) return;
      }
      timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id]);

  if (!escrow) return <p className="muted">Loading escrow {id}</p>;
  return (
    <ol className="timeline" aria-live="polite">
      {steps(escrow).map((s) => (
        <li key={s.label}>
          <span className={`dot ${s.done ? "done" : s.waiting ? "wait" : ""}`} aria-hidden />
          <div>
            <div>{s.label}</div>
            {s.detail ? <div className="mono muted">{s.detail}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
