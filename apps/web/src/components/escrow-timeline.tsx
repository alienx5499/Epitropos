"use client";

import type { EscrowView } from "@epitropos/escrow";
import { useEffect, useState } from "react";
import { escrowSteps, IDLE_STEPS, outcome, refundDue, type Step } from "../lib/escrow-steps.ts";
import { pollUntil } from "../lib/poll.ts";
import { Crabs } from "./crabs.tsx";
import { RefundClock } from "./refund-clock.tsx";

// A 64-character hash wraps across lines; the full id stays in the link and its label.
const shortId = (id: string) => (id.length > 24 ? `${id.slice(0, 10)}…${id.slice(-8)}` : id);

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
  const due = refundDue(escrow);
  return (
    <div className="sheet escrow" data-tone={result.tone}>
      <div className="escrow-head">
        <div>
          <p className="escrow-seller">{seller ?? "No call yet"}</p>
          {escrow ? <p className="escrow-id">Escrow {escrow.paymentId}</p> : null}
        </div>
        <p className="escrow-outcome" aria-live="polite">
          {result.label}
        </p>
      </div>
      {escrow && due && escrow.expiresAt ? (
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
                  aria-label={`${s.link.what} ${s.link.id} on ${s.link.site}, opens in a new tab`}
                >
                  <span className="step-link-label">{s.link.site}</span>
                  <span className="step-link-id">{shortId(s.link.id)}</span>
                  <span aria-hidden="true">&#8599;</span>
                </a>
              ) : null}
              {s.verify ? (
                <a className="step-verify" href={s.verify.href} target="_blank" rel="noreferrer">
                  Verify on Bitcoin
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {!escrow && !seller ? <Crabs ids={[2, 5]} sizes="5rem" className="escrow-crabs" /> : null}
    </div>
  );
}

// One poll per open escrow, every 2 s, stopping once the escrow is final and any receipt is in.
export function EscrowTimeline({ id, seller }: { id: string; seller: string }) {
  const [escrow, setEscrow] = useState<EscrowView | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let live = true;
    const stop = pollUntil(async () => {
      const res = await fetch(`/api/escrow/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!live) return true;
      if (!res.ok) return false;
      const view = (await res.json()) as EscrowView;
      setEscrow(view);
      return view.final && view.receipt?.status !== "pending";
    }, 2000);
    return () => {
      live = false;
      stop();
    };
  }, [id]);

  const ticking = refundDue(escrow);
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [ticking]);

  return <EscrowSteps escrow={escrow} seller={seller} now={now} idleLabel="Loading" />;
}
