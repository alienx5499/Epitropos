import Image from "next/image";
import type { CSSProperties } from "react";
import { REPO_URL } from "../lib/repo.ts";
import { Sprite } from "./art.tsx";
import { BeachProps } from "./beach-props.tsx";
import { ConnectHashpack } from "./connect-hashpack.tsx";
import { Crabs } from "./crabs.tsx";
import { FooterClouds } from "./footer-clouds.tsx";
import { Gulls } from "./gull.tsx";
import { ShoreFriends } from "./shore-friends.tsx";

export function SiteHeader({
  current,
}: {
  current?: "demo" | "ledger" | "integrate" | "sellers" | "status";
}) {
  return (
    <header className="masthead">
      <a href="/" className="brand" aria-label="Epitropos, home">
        <Image src="/art/logo-96.png" alt="" width={34} height={34} unoptimized />
        <span aria-hidden="true">Epitropos</span>
      </a>
      <nav className="nav" aria-label="Main">
        <a href="/#demo" aria-current={current === "demo" ? "page" : undefined}>
          Try it
        </a>
        <a href="/#how" className="hide-narrow">
          How it works
        </a>
        <a href="/#map" className="hide-narrow">
          Map
        </a>
        <a href="/integrate" aria-current={current === "integrate" ? "page" : undefined}>
          Integrate
        </a>
        <a
          href="/sellers"
          className="hide-narrow"
          aria-current={current === "sellers" ? "page" : undefined}
        >
          Sellers
        </a>
        <a href="/ledger" aria-current={current === "ledger" ? "page" : undefined}>
          Ledger
        </a>
      </nav>
      <ConnectHashpack />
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
    logo: "ens-logo-blue.svg",
  },
  {
    name: "Tachi",
    href: "https://tachibtc.com",
    use: "Verdict receipts on Bitcoin Signet",
    logo: "tachi-favicon.svg",
    word: true,
  },
  {
    name: "HashPack",
    href: "https://www.hashpack.app",
    use: "Visitors pay a call from their own wallet",
    logo: "hashpack-mark.png",
    word: true,
  },
  {
    name: "Groq",
    href: "https://groq.com",
    use: "Inference for the AI judge",
    logo: "groq-logo.svg",
  },
  {
    name: "Neon",
    href: "https://neon.com",
    use: "Escrow store",
    logo: "neon-logo-light-color.svg",
  },
  {
    name: "MCP",
    href: "https://modelcontextprotocol.io",
    use: "Agent tools at /api/mcp",
    logo: "mcp-mark.svg",
    word: true,
  },
  {
    name: "Next.js",
    href: "https://nextjs.org",
    use: "The web app",
    logo: "nextjs-logotype-light.svg",
  },
  {
    name: "Bun",
    href: "https://bun.sh",
    use: "Runtime, tests and tooling",
    logo: "bun-logo.svg",
    word: true,
  },
] as const;

// Sun glints on the water: right offset, top offset, twinkle seconds, delay. Under the sun, at the right.
const SEA_GLINTS = [
  ["10%", "12%", "3.2s", "0s"],
  ["14%", "30%", "4.1s", "1.3s"],
  ["7%", "46%", "3.7s", "2.1s"],
  ["19%", "20%", "4.6s", "0.6s"],
  ["26%", "40%", "3.4s", "2.8s"],
] as const;

// The sky over the footer: a sun behind two cloud strips in three layers that drift by, receipts
// blowing across and now and then a gull. Under it the tide line, then the sand with five hermit
// crabs, two starfish, a snail and the credits. Motion is CSS apart from the timers that pick when
// the gull flies and who changes pose; all of it stops for readers who ask for reduced motion.
function FooterSky() {
  return (
    <div className="footer-sky" aria-hidden="true">
      <span className="sun">
        <Sprite name="sun-a" vw={13} className="sun-a" />
        <Sprite name="sun-b" vw={13} className="sun-b" />
      </span>
      <FooterClouds />
      <Sprite name="page1" vw={8} className="page page-1" />
      <Sprite name="page2" vw={7} className="page page-2" />
      <Sprite name="page3" vw={6} className="page page-3" />
      <Gulls />
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      {/* The shore runs the full width and the credits sit on the same sand below the creatures. */}
      <div className="footer-scene">
        <FooterSky />
        <div className="tide" aria-hidden="true">
          <span className="sea-swell sea-swell-a" />
          <span className="sea-swell sea-swell-b" />
          <span className="sea-swell sea-swell-c" />
          <span className="sea-foam" />
          {SEA_GLINTS.map(([x, y, t, d]) => (
            <span
              key={`${x}-${y}`}
              className="sea-glint"
              style={{ "--x": x, "--y": y, "--t": t, "--d": d } as CSSProperties}
            />
          ))}
        </div>
        <div className="footer-sand">
          <div className="shore">
            <Crabs
              ids={[1, 2, 3, 4, 5]}
              sizes="(min-width: 640px) 5rem, 3.5rem"
              className="shore-crabs"
            />
            <ShoreFriends className="shore-friends" />
            <BeachProps />
          </div>
        </div>
        <div className="footer-credits">
          <div className="footer-inner">
            <div className="footer-about">
              <p className="footer-mark">Epitropos</p>
              <nav aria-label="Footer">
                <a href="/#demo">Try it</a>
                <a href="/#how">How it works</a>
                <a href="/integrate">Integrate</a>
                <a href="/sellers">Sellers</a>
                <a href="/ledger">Ledger</a>
                <a href="/status">Status</a>
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  Source
                </a>
                <a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
                  MIT licence
                </a>
              </nav>
            </div>
            <section className="built-with" aria-labelledby="built-title">
              <h2 id="built-title">Built with</h2>
              {/* The main five on the first row, the rest below; every gap the same. */}
              {[BUILT_WITH.slice(0, 5), BUILT_WITH.slice(5)].map((row) => (
                <ul key={row[0]?.name}>
                  {row.map((t) => (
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
              ))}
            </section>
          </div>
        </div>
      </div>
    </footer>
  );
}
