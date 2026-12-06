"use client";

import { useEffect, useRef, useState } from "react";
import { type LedgerFigures, type LedgerJson, ledgerFigures } from "../lib/ledger-figures.ts";
import { LocalTime } from "./local-time.tsx";

type State = { kind: "wait" } | { kind: "failed" } | { kind: "ok"; figures: LedgerFigures };

// The ledger's totals and newest entries, read from /api/ledger once this part of the page is
// near the screen. Nothing is shown that the API did not return.
export function LedgerStrip() {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ kind: "wait" });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        try {
          const res = await fetch("/api/ledger", { cache: "no-store" });
          if (!res.ok) throw new Error(String(res.status));
          const figures = ledgerFigures((await res.json()) as LedgerJson);
          if (live) setState({ kind: "ok", figures });
        } catch {
          if (live) setState({ kind: "failed" });
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, []);

  const totals = state.kind === "ok" ? state.figures.totals : null;
  const latest = state.kind === "ok" ? state.figures.latest : [];
  return (
    <div className="strip-body" ref={ref} aria-live="polite" aria-busy={state.kind === "wait"}>
      {totals ? (
        <dl className="strip-totals">
          {totals.map((t) => (
            <div key={t.label}>
              <dt>{t.label}</dt>
              <dd className="figure">
                {t.hbar} <span className="unit">HBAR</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="strip-note">
          {state.kind === "wait"
            ? "Reading the ledger."
            : "The ledger could not be read just now. Nothing was lost."}
        </p>
      )}
      {latest.length > 0 ? (
        <ul className="strip-latest">
          {latest.map((r) => (
            <li key={r.key}>
              <span className="figure">
                {/* No seconds, so one entry stays on one line on a phone. */}
                <LocalTime iso={r.at} date seconds={false} />
              </span>
              <span className="strip-kind">{r.kind}</span>
              <a
                className="figure"
                href={r.href}
                target="_blank"
                rel="noreferrer"
                aria-label={`${r.hbar} HBAR, ${r.kind}, on HashScan, opens in a new tab`}
              >
                {r.hbar} HBAR <span aria-hidden="true">&#8599;</span>
              </a>
            </li>
          ))}
        </ul>
      ) : state.kind === "ok" ? (
        <p className="strip-note">No entries yet. The first paid call will show here.</p>
      ) : null}
    </div>
  );
}
