import Image from "next/image";
import { Sprite } from "./art.tsx";

const REPO = process.env.NEXT_PUBLIC_REPO_URL;

export function SiteHeader({ current }: { current: "demo" | "ledger" }) {
  return (
    <header className="site-header">
      <a href="/" className="brand" aria-label="Epitropos, home">
        <Image src="/art/logo-96.png" alt="" width={36} height={36} unoptimized />
        <span>Epitropos</span>
      </a>
      <nav aria-label="Main">
        <a href="/#demo" aria-current={current === "demo" ? "page" : undefined}>
          Demo
        </a>
        <a href="/#how" className="hide-narrow">
          How it works
        </a>
        <a href="/ledger" aria-current={current === "ledger" ? "page" : undefined}>
          Ledger
        </a>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <Sprite name="sand" vw={100} className="footer-sand" />
      <p className="footer-mark">Epitropos</p>
      <div className="footer-row">
        <p>
          Escrow for agent payments over x402. Payments and refunds on Hedera testnet, seller
          promises in ENS text records on Sepolia.
        </p>
        <ul>
          <li>
            <a href="/#demo">Run the demo</a>
          </li>
          <li>
            <a href="/ledger">Ledger</a>
          </li>
          {REPO ? (
            <li>
              <a href={REPO} target="_blank" rel="noreferrer">
                Source code
              </a>
            </li>
          ) : null}
        </ul>
      </div>
    </footer>
  );
}
