"use client";

import { SiteFooter, SiteHeader } from "../../components/site-chrome.tsx";

// Shown when the ledger cannot load, for example when Hedera or the store is unreachable.
export default function LedgerError({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <SiteHeader current="ledger" />
      <main id="main" className="ledger-page">
        <section className="section-head ledger-head" aria-labelledby="ledger-title">
          <h1 id="ledger-title">Ledger</h1>
          <p>The ledger could not be read from Hedera just now. Nothing was lost.</p>
          <button type="button" className="button" onClick={reset}>
            Try again
          </button>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
