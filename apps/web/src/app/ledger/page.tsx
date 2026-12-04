import { listLedger } from "@epitropos/escrow";
import { hashscanAccount, hashscanTopic } from "@epitropos/shared-kernel";
import { LedgerTable } from "../../components/ledger-table.tsx";
import { app, reconcileNow } from "../../server/composition-root.ts";
import { ledgerViewModel } from "../../server/ledger-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { cursor } = await searchParams;
  await reconcileNow();
  const { deps, builders, mirror, escrow, topic } = app();
  const [page, rate] = await Promise.all([
    listLedger({ store: deps.store, builders }, cursor ?? null),
    mirror.exchangeRate(),
  ]);
  const vm = ledgerViewModel(page, rate);
  const t = vm.totals;
  return (
    <main>
      <nav className="top">
        <a href="/">Demo</a>
        <a href="/ledger">Ledger</a>
      </nav>
      <h1>Ledger</h1>
      <p className="lede">
        Every fee Epitropos earned and every Hedera fee it paid, read from the mirror node. Escrow
        account{" "}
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
        . 1 HBAR = ${vm.hbarUsd} at the current Hedera rate.
      </p>
      <div className="card totals">
        <div>
          <div className="muted">All income</div>
          <div>{t.allIncome.hbar} HBAR</div>
          <div className="muted">${t.allIncome.usd}</div>
        </div>
        <div>
          <div className="muted">Outside income</div>
          <div>
            <span className="chip">{t.outsideIncome.hbar} HBAR</span>
          </div>
          <div className="muted">${t.outsideIncome.usd}</div>
        </div>
        <div>
          <div className="muted">Hedera fees paid</div>
          <div>{t.costs.hbar} HBAR</div>
          <div className="muted">${t.costs.usd}</div>
        </div>
        <div>
          <div className="muted">Net</div>
          <div>{t.net.hbar} HBAR</div>
          <div className="muted">${t.net.usd}</div>
        </div>
      </div>
      <p className="muted">
        Outside payers (not on the builder list):{" "}
        {vm.outsidePayers.length > 0 ? vm.outsidePayers.join(", ") : "none yet"}
      </p>
      <LedgerTable vm={vm} />
    </main>
  );
}
