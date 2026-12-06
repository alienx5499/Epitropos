import { parsePageNumber, parsePageSize, payersNote } from "@epitropos/escrow";
import { hashscanAccount, hashscanTopic } from "@epitropos/shared-kernel";
import { after } from "next/server";
import { Sprite } from "../../components/art.tsx";
import { AutoRefresh } from "../../components/auto-refresh.tsx";
import { LedgerTable } from "../../components/ledger-table.tsx";
import { SiteFooter, SiteHeader } from "../../components/site-chrome.tsx";
import { StatusBadge } from "../../components/status-parts.tsx";
import { app, receiptsLinked, reconcileThenSettle } from "../../server/composition-root.ts";
import { LEDGER_TTL_MS, ledgerByPage } from "../../server/ledger-data.ts";
import { ledgerViewModel } from "../../server/ledger-view.ts";
import { badgeView } from "../../server/status-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { title: "Ledger" };

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string }>;
}) {
  const q = await searchParams;
  // After the response, like the ledger API: a reconcile run never holds up the render.
  after(reconcileThenSettle);
  const { escrow, topic, audit } = app();
  // Cached for about 15 s, so a burst of visitors shares one read of the store and the mirror.
  const [{ view, rate, payers }, checked] = await Promise.all([
    ledgerByPage(parsePageNumber(q.page), parsePageSize(q.size)),
    audit.latest(),
  ]);
  const vm = ledgerViewModel(view, rate, receiptsLinked());
  const t = vm.totals;
  return (
    <>
      <SiteHeader current="ledger" />
      <AutoRefresh everyMs={LEDGER_TTL_MS} />
      <main id="main" className="ledger-page">
        <section className="section-head ledger-head" aria-labelledby="ledger-title">
          <h1 id="ledger-title">Ledger</h1>
          <p>
            Every fee Epitropos earned, every Hedera fee it paid and what its AI judge cost, read
            from the mirror node. Escrow account{" "}
            <a href={hashscanAccount(escrow)} target="_blank" rel="noreferrer">
              {escrow}
            </a>
            {topic ? (
              <>
                , check log{" "}
                <a href={hashscanTopic(topic)} target="_blank" rel="noreferrer">
                  {topic}
                </a>
              </>
            ) : null}
            . 1 HBAR is ${vm.hbarUsd} at the current Hedera rate.
          </p>
          <p className="ledger-status">
            <StatusBadge {...badgeView(checked, new Date())} />
          </p>
        </section>
        <section aria-label="Totals" className="totals">
          <div className="total total-outside">
            <p className="total-label">Outside income</p>
            <p className="total-hbar">
              <span title={`${t.outsideIncome.exact} HBAR`}>{t.outsideIncome.hbar}</span>{" "}
              <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.outsideIncome.usd}</p>
            <p className="total-note">{payersNote(payers)}</p>
            <Sprite name="jar" vw={26} className="ledger-jar" priority />
          </div>
          <div className="total">
            <p className="total-label">All income</p>
            <p className="total-hbar">
              <span title={`${t.allIncome.exact} HBAR`}>{t.allIncome.hbar}</span>{" "}
              <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.allIncome.usd}</p>
          </div>
          <div className="total">
            <p className="total-label">Hedera fees paid</p>
            <p className="total-hbar">
              <span title={`${t.costs.exact} HBAR`}>{t.costs.hbar}</span>{" "}
              <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.costs.usd}</p>
          </div>
          <div className="total">
            <p className="total-label">Inference paid</p>
            <p className="total-hbar">
              <span title={`${t.inferenceCosts.exact} HBAR`}>{t.inferenceCosts.hbar}</span>{" "}
              <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.inferenceCosts.usd}</p>
          </div>
          <div className="total">
            <p className="total-label">Net</p>
            <p className="total-hbar">
              <span title={`${t.net.exact} HBAR`}>{t.net.hbar}</span>{" "}
              <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.net.usd}</p>
          </div>
        </section>
        <section className="ledger-rows" aria-labelledby="rows-title">
          <h2 id="rows-title">Entries</h2>
          <p className="ledger-note">
            Outside income counts only fees from accounts not on the builder list.
          </p>
          <LedgerTable vm={vm} />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
