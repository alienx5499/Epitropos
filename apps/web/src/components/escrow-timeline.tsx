"use client";

import type { EscrowView } from "@epitropos/escrow";
import { hashscanSchedule, hashscanTx } from "@epitropos/shared-kernel";
import { useEffect, useState } from "react";
import { countdown } from "../lib/countdown.ts";

type Step = {
  label: string;
  done: boolean;
  waiting?: boolean;
  link?: { href: string; text: string };
};

const tx = (id: string | undefined) => (id ? { href: hashscanTx(id), text: id } : undefined);

const steps = (e: EscrowView): Step[] => {
  const pass = e.verdict?.kind === "pass";
  const reasons = e.verdict?.kind === "fail" ? e.verdict.reasons.join(", ") : "";
  const base: Step[] = [
    { label: "Paid into escrow", done: true, link: tx(e.txs.payment) },
    {
      label: "Refund clock started on Hedera",
      done: e.scheduleId !== null,
      link: e.scheduleId ? { href: hashscanSchedule(e.scheduleId), text: e.scheduleId } : undefined,
    },
    {
      label: e.verdict
        ? `Verdict: ${pass ? "PASS" : `FAIL (${reasons})`}`
        : "Checking the seller's answer",
      done: e.verdict !== null,
    },
  ];
  if (e.state === "refunded_direct") {
    return [...base, { label: "Refunded directly", done: true, link: tx(e.txs.refund) }];
  }
  if (pass && e.state !== "refunded_late") {
    return [
      ...base,
      { label: "Refund schedule deleted", done: Boolean(e.txs.cancel), link: tx(e.txs.cancel) },
      { label: "Seller paid, fee kept", done: e.state === "paid_out", link: tx(e.txs.payout) },
    ];
  }
  if (!e.verdict) return base;
  const refunded = Boolean(e.txs.refund);
  return [
    ...base,
    {
      label: refunded ? "Refund fired by itself, nobody sent it" : "Waiting for the refund to fire",
      done: refunded,
      waiting: !refunded,
      link: tx(e.txs.refund),
    },
  ];
};

// One poll per open escrow, every 2 s, stopping once the escrow is final.
export function EscrowTimeline({ id }: { id: string }) {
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

  const waiting = escrow?.verdict?.kind === "fail" && !escrow.txs.refund && escrow.expiresAt;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  if (!escrow) return <p className="muted">Loading escrow {id}</p>;
  return (
    <>
      {waiting && escrow.expiresAt ? (
        <p>
          <span className="countdown">{countdown(new Date(escrow.expiresAt), now)}</span>{" "}
          <span className="muted">until Hedera runs the refund on its own</span>
        </p>
      ) : null}
      <ol className="timeline" aria-live="polite">
        {steps(escrow).map((s) => (
          <li key={s.label}>
            <span className={`dot ${s.done ? "done" : s.waiting ? "wait" : ""}`} aria-hidden />
            <div>
              <div>{s.label}</div>
              {s.link ? (
                <a className="mono" href={s.link.href} target="_blank" rel="noreferrer">
                  {s.link.text}
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
