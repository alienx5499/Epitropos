import { type Money, safeErrorText } from "@epitropos/shared-kernel";
import { Art } from "../components/art.tsx";
import { DemoPanel } from "../components/demo-panel.tsx";
import { SiteFooter, SiteHeader } from "../components/site-chrome.tsx";
import { VisitorBuy } from "../components/visitor-buy.tsx";
import { demoSellers, directory } from "../server/directory.ts";
import { promiseTerms } from "../server/promise-terms.ts";

// The promise below is read live from ENS, never copied into the page. The page is rebuilt in the
// background at most every 60 s, matching the resolver's cache, and shows when the record was read.
export const runtime = "nodejs";
export const revalidate = 60;

// Fixed wording only: lookup details can name internal URLs, so they are never shown.
const REASONS = {
  missing_record: "no promise is published yet",
  bad_json: "the record is not valid JSON",
  bad_field: "the record has an invalid field",
} as const;

type LivePromise = { terms: [string, string][]; readAt: Date; price: Money } | { error: string };

const readPromise = async (name: string): Promise<LivePromise> => {
  try {
    // Display may show a read up to a few minutes old while Sepolia is down, with its real time.
    const { value: parsed, readAt } = await directory().display(name);
    if (!parsed.ok) {
      console.warn(`promise for ${name}: ${parsed.reason}: ${parsed.detail}`);
      return { error: REASONS[parsed.reason] };
    }
    if (!readAt) return { error: "no answer from ENS" };
    return { terms: promiseTerms(parsed.promise), readAt, price: parsed.promise.price };
  } catch (e) {
    // RPC errors can carry the provider URL and its key; only redacted text is logged.
    console.warn(`promise lookup for ${name} failed: ${safeErrorText(e)}`);
    return { error: "ENS could not be reached" };
  }
};

// The visitor's wallet pays HBAR only, so a seller priced in a token gets no pay button.
const hbarPrice = (p: LivePromise) =>
  "price" in p && p.price.asset === "HBAR" ? p.price.minor.toString() : null;

const STEPS: readonly string[] = [
  "The buyer agent pays into escrow over x402.",
  "Epitropos reads the seller's promise from ENS.",
  "The seller's answer is checked against it.",
  "Pass: the seller is paid and a 2% fee is kept.",
  "Fail: the scheduled refund fires by itself.",
  "Every verdict is written to a Hedera topic.",
];

export default async function Home() {
  const sellers = demoSellers();
  const [live, stale] = await Promise.all([readPromise(sellers.good), readPromise(sellers.stale)]);
  return (
    <>
      <SiteHeader current="demo" />
      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-text">
            <h1 id="hero-title">Escrow that refunds by itself</h1>
            <p className="hero-lede">
              Agent payments over x402 on Hedera testnet. The seller's answer is checked against the
              promise in its ENS name. A pass pays the seller. A fail needs nobody: a scheduled
              Hedera transaction returns the money at expiry.
            </p>
            <div className="hero-actions">
              <a className="button" href="#demo">
                Run the demo
              </a>
              <a className="text-link" href="/ledger">
                See the ledger
              </a>
            </div>
          </div>
          <Art
            name="hero"
            widths={[1280, 1920, 2560, 3840]}
            ratio={[1920, 1080]}
            sizes="100vw"
            className="hero-art"
            alt="A steward stands in a stone weighing house on a causeway across a tidal flat. A tall hourglass with rose sand turns on its roof while a small buyer walks toward it holding a token."
            priority
          />
        </section>

        <section id="demo" className="section demo" aria-labelledby="demo-title">
          <div className="section-head">
            <h2 id="demo-title">Try a paid call</h2>
            <p>
              Each button makes one real testnet payment from the demo buyer and follows it from
              payment to payout or refund. Every step links to HashScan.
            </p>
          </div>
          <DemoPanel sellers={sellers} />
        </section>

        <section className="section problem" aria-labelledby="problem-title">
          <Art
            name="problem"
            widths={[960, 1600, 2400]}
            ratio={[1600, 900]}
            sizes="(min-width: 960px) 55vw, 100vw"
            className="problem-art"
            alt="A seller's stall with a one way coin chute into a locked box. The causeway behind it breaks off halfway across the sand."
          />
          <div className="problem-text">
            <h2 id="problem-title">Paying first is a one way chute</h2>
            <p>
              An agent that pays an API per call pays before it sees the answer. If the answer is
              stale, empty or late, the money is already gone and there is nobody to ask.
            </p>
            <p>
              Epitropos stands in between. It holds the payment, and the moment it does, Hedera
              holds a refund that will run on its own unless the seller earns the money.
            </p>
          </div>
        </section>

        <section id="how" className="section how" aria-labelledby="how-title">
          <h2 id="how-title">How a payment moves</h2>
          <figure className="how-art">
            <Art
              name="how-it-works"
              widths={[1200, 2400, 3600]}
              ratio={[2700, 900]}
              sizes="(min-width: 1400px) 1360px, 100vw"
              alt="Six small scenes: a buyer drops a token into a strongbox, the steward reads a banner, weighs a crate, the token reaches the stall, the hourglass turns and the token rolls back, a scroll gets a stamp."
            />
          </figure>
          <ol className="how-steps">
            {STEPS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>

        <section className="section promise" aria-labelledby="promise-title">
          <Art
            name="check"
            widths={[1280, 1920, 2560]}
            ratio={[1920, 1080]}
            sizes="(min-width: 1400px) 1360px, 100vw"
            className="promise-art"
            alt="Inside the weighing house: an empty hook over a stone table with a strongbox and a clay jar. Through the arch, the causeway leads to the seller's stall."
          />
          <div className="promise-text">
            <h2 id="promise-title">The promise lives in the seller's name</h2>
            <p>
              Each seller publishes what it guarantees as an ENS text record on Sepolia, under the
              key <code>eth.epitropos.promise</code>. Epitropos reads it before it quotes a price,
              so the terms are public and fixed before any money moves.
            </p>
          </div>
          <figure className="promise-record">
            <figcaption>
              {sellers.good} <span>eth.epitropos.promise</span>
            </figcaption>
            {"terms" in live ? (
              <>
                <dl className="terms">
                  {live.terms.map(([term, meaning]) => (
                    <div key={term}>
                      <dt>{term}</dt>
                      <dd>{meaning}</dd>
                    </div>
                  ))}
                </dl>
                <p className="promise-read">
                  Read from ENS on Sepolia at {live.readAt.toISOString().slice(11, 19)} UTC
                </p>
              </>
            ) : (
              <p className="promise-read">Could not read the record right now ({live.error}).</p>
            )}
          </figure>
        </section>

        <VisitorBuy
          sellers={[
            { kind: "good", name: sellers.good, priceTinybars: hbarPrice(live) },
            { kind: "stale", name: sellers.stale, priceTinybars: hbarPrice(stale) },
          ]}
        />
      </main>
      <SiteFooter />
    </>
  );
}
