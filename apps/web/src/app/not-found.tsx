import { HeroClock } from "../components/hero-clock.tsx";
import { SiteFooter, SiteHeader } from "../components/site-chrome.tsx";

export const metadata = { title: "Page not found" };

// Any unknown URL: the hourglass running and turning over, and the places a visitor most likely wanted.
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="not-found">
        <HeroClock windowSec={12} className="not-found-art" mount="stand" vw={18} />
        <h1>Nothing is held here</h1>
        <p>
          This page does not exist. If you were following a payment, its escrow page is linked from
          the ledger.
        </p>
        <p className="not-found-links">
          <a href="/">Home</a>
          <a href="/#demo">Try a paid call</a>
          <a href="/ledger">Ledger</a>
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
