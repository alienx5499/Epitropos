"use client";

import type { EscrowView } from "@epitropos/escrow";
import { useEffect, useState } from "react";
import { escrowSteps, IDLE_STEPS, outcome, type Step } from "../lib/escrow-steps.ts";
import { RefundClock } from "./refund-clock.tsx";

const STATUS_TEXT: Record<Step["status"], string> = {
  done: "Done",
  active: "In progress",
  pending: "Not yet",
  fail: "Failed",
  refund: "Refunded",
};

// Presentational: the escrow's steps, its outcome and, while a refund is due, the clock.
export function EscrowSteps({
  escrow,
  seller,
  now,
  idleLabel,
}: {
  escrow: EscrowView | null;
  seller: string | null;
  now: Date;
  idleLabel?: string;
}) {
  const steps = escrow ? escrowSteps(escrow) : IDLE_STEPS;
  const found = outcome(escrow);
  const result = !escrow && idleLabel ? { ...found, label: idleLabel, tone: "wait" } : found;
  const due = escrow?.verdict?.kind === "fail" && !escrow.txs.refund && escrow.expiresAt;
  return (
    <div className="escrow" data-tone={result.tone}>
      <div className="escrow-head">
        <div>
          <p className="escrow-seller">{seller ?? "No call yet"}</p>
          {escrow ? <p className="escrow-id">Escrow {escrow.paymentId}</p> : null}
        </div>
        <p className="escrow-outcome" aria-live="polite">
          {result.label}
        </p>
      </div>
      {due && escrow.expiresAt ? (
        <RefundClock
          startedAt={new Date(escrow.createdAt)}
          expiresAt={new Date(escrow.expiresAt)}
          now={now}
        />
      ) : null}
      <ol className="steps">
        {steps.map((s) => (
          <li key={s.key} className="step" data-status={s.status}>
            <span className="step-mark" aria-hidden="true" />
            <div className="step-body">
              <p className="step-title">
                {s.title}
                <span className="visually-hidden">, {STATUS_TEXT[s.status]}</span>
              </p>
              {s.detail ? <p className="step-detail">{s.detail}</p> : null}
              {s.link ? (
                <a
                  className="step-link"
                  href={s.link.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${s.link.what} ${s.link.id} on HashScan, opens in a new tab`}
                >
                  <span className="step-link-label">HashScan</span>
                  <span className="step-link-id">{s.link.id}</span>
                  <span aria-hidden="true">&#8599;</span>
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// One poll per open escrow, every 2 s, stopping once the escrow is final.
export function EscrowTimeline({ id, seller }: { id: string; seller: string }) {
  const [escrow, setEscrow] = useState<EscrowView | null>(null);
  const [now, setNow] = useState(() => new Date());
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

  const ticking = escrow?.verdict?.kind === "fail" && !escrow.txs.refund && escrow.expiresAt;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [ticking]);

  return <EscrowSteps escrow={escrow} seller={seller} now={now} idleLabel="Loading" />;
}
