import { after } from "next/server";
import { SiteFooter, SiteHeader } from "../../components/site-chrome.tsx";
import { StatusBoard } from "../../components/status-parts.tsx";
import { app, healthReport, reconcileThenSettle } from "../../server/composition-root.ts";
import { healthViewModel, statusViewModel } from "../../server/status-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { title: "Status" };

export default async function StatusPage() {
  // After the response: a due check runs then, and the next visit shows it.
  after(reconcileThenSettle);
  const [health, drift] = await Promise.all([healthReport(), app().audit.latest()]);
  const now = new Date();
  const board = healthViewModel(health, now);
  const vm = statusViewModel(drift, now);
  return (
    <>
      <SiteHeader current="status" />
      <main id="main" className="ledger-page status-page">
        <section className="section-head" aria-labelledby="status-title">
          <h1 id="status-title">Status</h1>
          <p>
            The store is a fast index; Hedera is the record. Every escrow row is compared with the
            mirror node, and the safe recovery steps fix what they already know how to fix.
          </p>
        </section>
        <StatusBoard vm={board} />
        <section className="sheet status-sheet" aria-label="Last check">
          <p className="status-line">
            {vm.line} <span className="stamp">{vm.stamp}</span>
          </p>
          {vm.rows.length > 0 ? (
            <ul className="status-list">
              {vm.rows.map((r) => (
                <li key={r.key}>
                  <span className="status-kind">{r.kind}</span> {r.detail}{" "}
                  <a href={r.href} target="_blank" rel="noreferrer">
                    {r.id}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {vm.healed.length > 0 ? (
            <>
              <h2>Self-healed</h2>
              <ul className="status-list">
                {vm.healed.map((h) => (
                  <li key={h.key}>{h.text}</li>
                ))}
              </ul>
            </>
          ) : null}
          {vm.balance ? <p className="status-note">{vm.balance}</p> : null}
          {vm.notes.map((n) => (
            <p key={n} className="status-note">
              {n}
            </p>
          ))}
        </section>
        <p className="status-foot">
          Checks run on every ledger visit and daily; nothing here moves money.
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
