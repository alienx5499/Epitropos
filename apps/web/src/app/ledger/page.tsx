import {
  countOutsidePayers,
  type LedgerPos,
  listLedger,
  parsePrev,
  payersNote,
} from "@epitropos/escrow";
import { hashscanAccount, hashscanTopic } from "@epitropos/shared-kernel";
import { after } from "next/server";
import { Sprite } from "../../components/art.tsx";
import { LedgerTable } from "../../components/ledger-table.tsx";
import { SiteFooter, SiteHeader } from "../../components/site-chrome.tsx";
import { app, reconcileThenSettle } from "../../server/composition-root.ts";
import { ledgerViewModel } from "../../server/ledger-view.ts";
import { statusLine } from "../../server/status-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { title: "Ledger" };

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; prev?: string }>;
}) {
  const q = await searchParams;
  const pos: LedgerPos = { cursor: q.cursor ?? null, prev: parsePrev(q.prev) };
  // After the response, like the ledger API: a reconcile run never holds up the render.
  after(reconcileThenSettle);
  const { deps, builders, mirror, escrow, topic, audit } = app();
  const [page, rate, checked] = await Promise.all([
    listLedger({ store: deps.store, builders }, pos.cursor),
    mirror.exchangeRate(),
    audit.latest(),
  ]);
  const vm = ledgerViewModel(page, rate, Boolean(process.env.TACHI_RECEIPTS_ADDRESS), pos);
  const t = vm.totals;
  const payers = await countOutsidePayers({ funders: mirror }, vm.outsidePayers);
  return (
    <>
      <SiteHeader current="ledger" />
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
            <a href="/status">{statusLine(checked, new Date())}</a>
          </p>
        </section>
        <section aria-label="Totals" className="totals">
          <div className="total total-outside">
            <p className="total-label">Outside income</p>
            <p className="total-hbar">
              {t.outsideIncome.hbar} <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.outsideIncome.usd}</p>
            <p className="total-note">{payersNote(payers)}</p>
            <Sprite name="jar" vw={26} className="ledger-jar" priority />
          </div>
          <div className="total">
            <p className="total-label">All income</p>
            <p className="total-hbar">
              {t.allIncome.hbar} <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.allIncome.usd}</p>
          </div>
          <div className="total">
            <p className="total-label">Hedera fees paid</p>
            <p className="total-hbar">
              {t.costs.hbar} <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.costs.usd}</p>
          </div>
          <div className="total">
            <p className="total-label">Inference paid</p>
            <p className="total-hbar">
              {t.inferenceCosts.hbar} <span className="unit">HBAR</span>
            </p>
            <p className="total-usd">${t.inferenceCosts.usd}</p>
          </div>
          <div className="total">
            <p className="total-label">Net</p>
            <p className="total-hbar">
              {t.net.hbar} <span className="unit">HBAR</span>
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
