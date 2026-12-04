"use client";

import { useState } from "react";
import { EscrowSteps, EscrowTimeline } from "./escrow-timeline.tsx";

type Kind = "good" | "stale";
type Run = { kind: Kind; escrowId: string | null; error: string | null };

const CHOICES: Record<Kind, { title: string; expect: string }> = {
  good: { title: "Good call", expect: "Fresh answer. Passes the check and pays the seller." },
  stale: {
    title: "Stale call",
    expect: "Old answer. Fails the check, then refunds itself at expiry.",
  },
};

const ERRORS: Record<string, string> = {
  demo_hourly_limit: "The demo buyer has spent its allowance for this hour. Try again later.",
  unknown_demo: "That demo does not exist.",
};

export function DemoPanel({ sellers }: { sellers: Record<Kind, string> }) {
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Run | null>(null);

  const press = async (kind: Kind) => {
    setBusy(true);
    setRun({ kind, escrowId: null, error: null });
    try {
      const res = await fetch(`/api/demo/${kind}`, { method: "POST" });
      const body = (await res.json()) as { escrowId?: string | null; error?: string };
      const error = res.ok ? null : (body.error ?? "call_failed");
      setRun({ kind, escrowId: body.escrowId ?? null, error });
    } catch (e) {
      setRun({ kind, escrowId: null, error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const seller = run ? sellers[run.kind] : null;
  return (
    <div className="demo-grid">
      <div className="demo-controls">
        <div className="choices">
          {(Object.keys(CHOICES) as Kind[]).map((kind) => {
            const c = CHOICES[kind];
            return (
              <button
                key={kind}
                type="button"
                className={`choice choice-${kind}`}
                disabled={busy}
                aria-pressed={run?.kind === kind}
                onClick={() => press(kind)}
              >
                <span className="choice-title">{c.title}</span>
                <span className="choice-seller">{sellers[kind]}</span>
                <span className="choice-expect">{c.expect}</span>
              </button>
            );
          })}
        </div>
        <p className="demo-status" aria-live="polite">
          {busy
            ? "Paying into escrow, setting the refund clock and calling the seller."
            : run?.error
              ? (ERRORS[run.error] ?? `The call did not go through: ${run.error}`)
              : null}
        </p>
      </div>
      {run?.escrowId ? (
        <EscrowTimeline key={run.escrowId} id={run.escrowId} seller={seller ?? ""} />
      ) : (
        <EscrowSteps
          escrow={null}
          seller={seller}
          now={new Date()}
          idleLabel={busy ? "Paying" : run?.error ? "Not paid" : undefined}
        />
      )}
    </div>
  );
}
