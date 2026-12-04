import type { SellerReputation } from "@epitropos/escrow";
import { type Money, safeErrorText } from "@epitropos/shared-kernel";
import { Art, Sprite } from "../components/art.tsx";
import { DemoPanel } from "../components/demo-panel.tsx";
import { HeroStage } from "../components/hero-stage.tsx";
import { HowItWorks } from "../components/how-it-works.tsx";
import { LedgerStrip } from "../components/ledger-strip.tsx";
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
  pruned: "this seller was pruned after repeated failures",
} as const;

type LivePromise =
  | {
      terms: [string, string][];
      refundAfterSec: number;
      readAt: Date;
      price: Money;
      reputation: SellerReputation | null;
    }
  | { error: string; pruned?: true };

const readPromise = async (name: string): Promise<LivePromise> => {
  try {
    // Display may show a read up to a few minutes old while Sepolia is down, with its real time.
    const { value: parsed, readAt, reputation } = await directory().display(name);
    if (!parsed.ok && parsed.reason === "pruned") return { error: REASONS.pruned, pruned: true };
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
      reputation,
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
  const [live, stale, sus] = await Promise.all([
    readPromise(sellers.good),
    readPromise(sellers.stale),
    readPromise(sellers.sus),
  ]);
  const windowSec = "terms" in live ? live.refundAfterSec : null;
  return (
    <>
      <SiteHeader current="demo" />
      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-text">
            <p className="kicker">Hedera testnet · x402 · ENS on Sepolia</p>
            <h1 id="hero-title">Escrow that refunds by itself</h1>
            <p className="hero-lede">
              When an AI agent pays a seller that never answers, the money is gone. Epitropos holds
              each x402 payment on Hedera testnet and checks the answer against the promise in the
              seller's ENS name. A pass pays the seller. Anything else comes home on its own: the
              refund is a scheduled Hedera transaction, so it fires even if Epitropos is down.
            </p>
            <div className="hero-actions">
              <a className="button" href="#demo">
                Run the demo
              </a>
              <a className="button button-ghost" href="/ledger">
                See the ledger
              </a>
            </div>
          </div>
          {/* Until the promise can be read, the glass still runs a short loop; the note below names
              a real window only when it comes from ENS. */}
          <HeroStage windowSec={windowSec ?? IDLE_GLASS_SEC} />
        </section>
        {windowSec ? (
          <p className="wrap hero-note">
            The hourglass is running the {windowSec} second refund window that {sellers.good}{" "}
            promises in ENS. When the sand runs out it turns itself over.
          </p>
        ) : null}

        <section id="why" className="section" aria-labelledby="why-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="why-title">Agents pay each other now. Few of them answer.</h2>
              <p>
                Payments between agents are growing fast, yet most of the agents that could be paid
                never answer. Two numbers, both from public research.
              </p>
            </div>
          </div>
          <div className="wrap split why">
            <figure className="taped why-plate">
              <Art
                name="problem"
                widths={[1200, 2400]}
                ratio={[2400, 1350]}
                sizes="(min-width: 860px) 34rem, 100vw"
                alt="An empty market stall on a quay. A coin chute drops into a locked strongbox, and the causeway behind it lies broken in the shallows with nobody standing in between."
              />
              <figcaption>Paid, and nobody on the other side.</figcaption>
            </figure>
            <div className="why-text">
              <ol className="facts">
                <li className="sheet fact">
                  <span className="fact-figure">100M</span>
                  <span className="fact-text">
                    x402 payments on Base through Q1 2026, a large share of them from pay-to-mint
                    token farming.
                  </span>
                  <a
                    href="https://www.chainalysis.com/blog/x402-agentic-payments-adoption/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Chainalysis, Inside x402
                  </a>
                </li>
                <li className="sheet fact">
                  <span className="fact-figure">15%</span>
                  <span className="fact-text">
                    at best: the share of ERC-8004 agent registrations on Base with a live service
                    endpoint. On BSC it is 4%, on Ethereum 3%.
                  </span>
                  <a href="https://arxiv.org/abs/2606.26028" target="_blank" rel="noreferrer">
                    arXiv 2606.26028
                  </a>
                </li>
              </ol>
            </div>
          </div>
          <div className="wrap">
            <p className="why-close">
              An x402 payment is a plain transfer. Once it is sent there is no built-in way back, so
              a buyer agent that pays a seller who never answers simply loses the money. Epitropos
              makes the refund the default: the money comes home by itself unless the answer keeps
              the seller's promise.
            </p>
          </div>
        </section>

        <section id="demo" className="section" aria-labelledby="demo-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="demo-title">Try a paid call</h2>
              <p>
                Each button makes one real testnet payment and follows it from payment to payout or
                refund. One of them gives the AI judge a suspicious answer to catch. The demo buyer
                pays for you, or connect HashPack and pay from your own account. Every step links to
                HashScan.
              </p>
            </div>
            <DemoPanel
              sellers={[
                { kind: "good", name: sellers.good, priceTinybars: hbarPrice(live) },
                { kind: "stale", name: sellers.stale, priceTinybars: hbarPrice(stale) },
                { kind: "sus", name: sellers.sus, priceTinybars: hbarPrice(sus) },
              ]}
            />
          </div>
        </section>

        <section id="how" className="section" aria-labelledby="how-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="how-title">How a payment moves</h2>
              <p>
                One call, from the token leaving the buyer to the money landing with the seller or
                coming home on its own.
              </p>
            </div>
            <HowItWorks />
          </div>
        </section>

        <section className="section" aria-labelledby="promise-title">
          <div className="wrap split">
            <div className="promise-text">
              <h2 id="promise-title">The promise lives in the seller's name</h2>
              <p>
                Each seller publishes what it guarantees as an ENS text record on Sepolia, under the
                key <code>eth.epitropos.promise</code>. Epitropos reads it before it quotes a price,
                so the terms are public and fixed before any money moves.
              </p>
              <div className="promise-flag frames" aria-hidden="true">
                <Sprite name="banner1" vw={18} />
                <Sprite name="banner2" vw={18} />
                <Sprite name="banner3" vw={18} />
              </div>
            </div>
            <figure className="sheet promise-record">
              <figcaption>
                <span className="promise-name">{sellers.good}</span>
                <code>eth.epitropos.promise</code>
              </figcaption>
              {"terms" in live ? (
                <>
                  {live.reputation?.status === "pruned" ? (
                    <span className="stamp" data-pruned>
                      Pruned
                    </span>
                  ) : (
                    <span className="stamp">Read live</span>
                  )}
                  <dl className="terms">
                    {live.terms.map(([term, meaning]) => (
                      <div key={term}>
                        <dt>{term}</dt>
                        <dd>{meaning}</dd>
                      </div>
                    ))}
                  </dl>
                  {live.reputation ? (
                    <p className="promise-standing">
                      {live.reputation.passes} passed, {live.reputation.fails} failed,{" "}
                      {live.reputation.cancels} cancelled
                    </p>
                  ) : null}
                  <p className="promise-read">
                    Read from ENS on Sepolia at {live.readAt.toISOString().slice(11, 19)} UTC
                  </p>
                </>
              ) : (
                <>
                  {live.pruned ? (
                    <span className="stamp" data-pruned>
                      Pruned
                    </span>
                  ) : null}
                  <p className="promise-read">
                    {live.pruned
                      ? `Not shown: ${live.error}.`
                      : `Could not read the record right now (${live.error}).`}
                  </p>
                </>
              )}
            </figure>
          </div>
        </section>

        <section id="map" className="section" aria-labelledby="map-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="map-title">Every part, on one map</h2>
              <p>
                Nine parts and the two roads between them: the main causeway a payment takes, and
                the narrow one the refund comes home on. Pick a part to read what it does.
              </p>
            </div>
            <SystemMap />
          </div>
        </section>

        <section className="section" aria-labelledby="strip-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="strip-title">The ledger, right now</h2>
              <p>
                Every fee Epitropos earned and every Hedera fee it paid. Outside income counts only
                fees from accounts that are not the builder's own.
              </p>
            </div>
            <LedgerStrip />
            <a className="button button-ghost" href="/ledger">
              Open the ledger
            </a>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
