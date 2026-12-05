import { Sprite } from "../components/art.tsx";
import { SiteFooter, SiteHeader } from "../components/site-chrome.tsx";

export const metadata = { title: "Page not found" };

// Any unknown URL: the drained hourglass, and the three places a visitor most likely wanted.
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="not-found">
        <Sprite name="hg-empty" vw={18} className="not-found-art" />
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
