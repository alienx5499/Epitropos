"use client";

import { useState } from "react";
import { EscrowTimeline } from "./escrow-timeline.tsx";

type Run = { kind: "good" | "stale"; escrowId: string | null; error: string | null };

export function DemoPanel() {
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Run | null>(null);

  const press = async (kind: Run["kind"]) => {
    setBusy(true);
    setRun({ kind, escrowId: null, error: null });
    try {
      const res = await fetch(`/api/demo/${kind}`, { method: "POST" });
      const body = (await res.json()) as { escrowId?: string | null; error?: string };
      setRun({
        kind,
        escrowId: body.escrowId ?? null,
        error: res.ok ? null : (body.error ?? "call failed"),
      });
    } catch (e) {
      setRun({ kind, escrowId: null, error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => press("good")}>
          Good call
        </button>
        <button type="button" disabled={busy} onClick={() => press("stale")}>
          Stale call
        </button>
      </div>
      {run ? (
        <div className="card">
          <div className="muted">
            {run.kind === "good"
              ? "weather.epitropos.eth, fresh answer"
              : "stale.epitropos.eth, old answer"}
          </div>
          {busy ? <p>Paying, starting the refund clock and calling the seller.</p> : null}
          {run.error ? <p className="error">{run.error}</p> : null}
          {run.escrowId ? <EscrowTimeline id={run.escrowId} /> : null}
        </div>
      ) : null}
    </section>
  );
}
