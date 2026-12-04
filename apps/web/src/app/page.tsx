import { type Money, safeErrorText } from "@epitropos/shared-kernel";
import { Art, Sprite } from "../components/art.tsx";
import { DemoPanel } from "../components/demo-panel.tsx";
import { HeroStage } from "../components/hero-stage.tsx";
import { LedgerStrip } from "../components/ledger-strip.tsx";
import { Motion } from "../components/motion.tsx";
import { PaymentStory } from "../components/payment-story.tsx";
import { SiteFooter, SiteHeader } from "../components/site-chrome.tsx";
import { SystemMap } from "../components/system-map.tsx";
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

type LivePromise =
  | { terms: [string, string][]; refundAfterSec: number; readAt: Date; price: Money }
  | { error: string };

const readPromise = async (name: string): Promise<LivePromise> => {
  try {
    // Display may show a read up to a few minutes old while Sepolia is down, with its real time.
    const { value: parsed, readAt } = await directory().display(name);
    if (!parsed.ok) {
      console.warn(`promise for ${name}: ${parsed.reason}: ${parsed.detail}`);
      return { error: REASONS[parsed.reason] };
    }
    if (!readAt) return { error: "no answer from ENS" };
    return {
      terms: promiseTerms(parsed.promise),
      refundAfterSec: parsed.promise.refundAfterSec,
      readAt,
      price: parsed.promise.price,
    };
  } catch (e) {
    // RPC errors can carry the provider URL and its key; only redacted text is logged.
    console.warn(`promise lookup for ${name} failed: ${safeErrorText(e)}`);
    return { error: "ENS could not be reached" };
  }
};

// How long the hero hourglass takes to run out when no promise has been read yet.
const IDLE_GLASS_SEC = 60;

// The visitor's wallet pays HBAR only, so a seller priced in a token gets no pay button.
const hbarPrice = (p: LivePromise) =>
  "price" in p && p.price.asset === "HBAR" ? p.price.minor.toString() : null;

export default async function Home() {
  const sellers = demoSellers();
  const [live, stale] = await Promise.all([readPromise(sellers.good), readPromise(sellers.stale)]);
  const windowSec = "terms" in live ? live.refundAfterSec : null;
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
          {/* Until the promise can be read, the glass still runs a short loop; the note below names
              a real window only when it comes from ENS. */}
          <HeroStage windowSec={windowSec ?? IDLE_GLASS_SEC} />
          {windowSec ? (
            <p className="hero-note">
              The hourglass is running the {windowSec} second refund window that {sellers.good}{" "}
              promises in ENS. When the sand runs out it turns itself over.
            </p>
          ) : null}
        </section>

        <section id="demo" className="demo" aria-labelledby="demo-title">
          <div className="demo-inner">
            <div className="section-head">
              <h2 id="demo-title" data-reveal>
                Try a paid call
              </h2>
              <p data-reveal>
                Each button makes one real testnet payment and follows it from payment to payout or
                refund. The demo buyer pays for you, or connect HashPack and pay from your own
                account. Every step links to HashScan.
              </p>
            </div>
            <DemoPanel
              sellers={[
                { kind: "good", name: sellers.good, priceTinybars: hbarPrice(live) },
                { kind: "stale", name: sellers.stale, priceTinybars: hbarPrice(stale) },
              ]}
            />
          </div>
        </section>

        <section className="section problem" aria-labelledby="problem-title">
          <div
            className="scene problem-art"
            data-play
            role="img"
            aria-label="A buyer stands at a seller's stall beside a one way coin chute into a locked box. The causeway behind breaks off halfway across the sand."
          >
            <div className="scene-inner">
              <Art
                name="problem"
                widths={[960, 1600, 2400]}
                ratio={[1600, 900]}
                sizes="(min-width: 900px) 58vw, 100vw"
                className="plate"
              />
              <span className="problem-buyer">
                <Sprite name="buyer-ask" vw={10} className="problem-ask" />
                <Sprite name="buyer-down" vw={10} className="problem-down" />
              </span>
              <Sprite name="token-edge" vw={2} className="problem-coin" />
            </div>
          </div>
          <div className="problem-text">
            <h2 id="problem-title" data-reveal>
              Paying first is a one way chute
            </h2>
            <p data-reveal>
              An agent that pays an API per call pays before it sees the answer. If the answer is
              stale, empty or late, the money is already gone and there is nobody to ask.
            </p>
            <p data-reveal>
              Epitropos stands in between. It holds the payment, and the moment it does, Hedera
              holds a refund that will run on its own unless the seller earns the money.
            </p>
          </div>
        </section>

        <PaymentStory />

        <section className="promise" aria-labelledby="promise-title">
          <div className="promise-inner">
            <div className="promise-flag frames" aria-hidden="true">
              <Sprite name="banner1" vw={36} />
              <Sprite name="banner2" vw={36} />
              <Sprite name="banner3" vw={36} />
            </div>
            <div className="promise-text">
              <h2 id="promise-title" data-reveal>
                The promise lives in the seller's name
              </h2>
              <p data-reveal>
                Each seller publishes what it guarantees as an ENS text record on Sepolia, under the
                key <code>eth.epitropos.promise</code>. Epitropos reads it before it quotes a price,
                so the terms are public and fixed before any money moves.
              </p>
              <figure className="promise-record" data-reveal>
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
                  <p className="promise-read">
                    Could not read the record right now ({live.error}).
                  </p>
                )}
              </figure>
            </div>
          </div>
        </section>

        <section className="section map" aria-labelledby="map-title">
          <div className="section-head">
            <h2 id="map-title" data-reveal>
              Every part, on one map
            </h2>
            <p data-reveal>
              Nine parts and the two roads between them: the main causeway a payment takes, and the
              narrow one the refund comes home on. Pick a part to read what it does.
            </p>
          </div>
          <SystemMap />
        </section>

        <section className="strip" aria-labelledby="strip-title">
          <div className="strip-inner">
            <div className="section-head">
              <h2 id="strip-title" data-reveal>
                The ledger, right now
              </h2>
              <p data-reveal>
                Every fee Epitropos earned and every Hedera fee it paid. Outside income counts only
                fees from accounts that are not the builder's own.
              </p>
            </div>
            <LedgerStrip />
            <a className="button button-light" href="/ledger">
              Open the ledger
            </a>
          </div>
        </section>
      </main>
      <SiteFooter />
      <Motion />
    </>
  );
}
