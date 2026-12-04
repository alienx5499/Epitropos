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

// The services Epitropos runs on; logos are the official files listed in assets/logos/SOURCES.md.
const BUILT_WITH = [
  {
    name: "Hedera",
    href: "https://hedera.com",
    use: "Payments, scheduled refunds, verdict log",
    logo: "hedera-logo-docs-black.svg",
  },
  {
    name: "x402",
    href: "https://x402.org",
    use: "HTTP payments for agents",
    logo: "x402-logo.svg",
  },
  {
    name: "ENS",
    href: "https://ens.domains",
    use: "Seller promises in text records",
    logo: "ens-logo-dark-blue.svg",
  },
  {
    name: "Tachi",
    href: "https://tachibtc.com",
    use: "Verdict receipts on Bitcoin Signet",
    logo: "tachi-favicon.svg",
    word: true,
  },
  {
    name: "Neon",
    href: "https://neon.com",
    use: "Escrow store",
    logo: "neon-logo-light-color.svg",
  },
] as const;

// The sky over the footer: two cloud strips in three layers drift by, receipts blow across, and a
// small hourglass turns itself over. Pure CSS motion; it stops for readers who ask for reduced motion.
function FooterSky() {
  return (
    <div className="footer-sky" aria-hidden="true">
      <Sprite name="sand" vw={70} className="cloud cloud-1" />
      <Sprite name="cloud-b" vw={55} className="cloud cloud-2" />
      <Sprite name="sand" vw={40} className="cloud cloud-3" />
      <Sprite name="page1" vw={8} className="page page-1" />
      <Sprite name="page2" vw={7} className="page page-2" />
      <Sprite name="page3" vw={6} className="page page-3" />
      <div className="sky-glass">
        <Sprite name="hg-posts" vw={8} className="sky-glass-posts" />
        <Sprite name="hg-full" vw={8} className="sky-glass-bulb" />
      </div>
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <FooterSky />
      <div className="footer-inner">
        <section className="built-with" aria-labelledby="built-title">
          <h2 id="built-title">Built with</h2>
          <ul>
            {BUILT_WITH.map((t) => (
              <li key={t.name}>
                <a
                  className="logo-chip"
                  href={t.href}
                  target="_blank"
                  rel="noreferrer"
                  title={t.use}
                >
                  {/* biome-ignore lint/performance/noImgElement: small static vector logo */}
                  <img src={`/logos/${t.logo}`} alt={"word" in t ? "" : t.name} height={20} />
                  {"word" in t ? <span>{t.name}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </section>
        <div className="footer-row">
          <p>
            <strong>Epitropos</strong> · escrow for agent payments over x402 on Hedera testnet, with
            seller promises in ENS on Sepolia.
          </p>
          <ul>
            <li>
              <a href="/#how">How it works</a>
            </li>
            <li>
              <a href="/ledger">Ledger</a>
            </li>
            {REPO ? (
              <>
                <li>
                  <a href={REPO} target="_blank" rel="noreferrer">
                    Source
                  </a>
                </li>
                <li>
                  <a href={`${REPO}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
                    MIT licence
                  </a>
                </li>
              </>
            ) : null}
          </ul>
        </div>
      </div>
    </footer>
  );
}
