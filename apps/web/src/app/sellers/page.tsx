import { SiteFooter, SiteHeader } from "../../components/site-chrome.tsx";
import { demoSellers, mirroredSellers } from "../../server/directory.ts";
import { readPromise } from "../../server/read-promise.ts";

// Read live from ENS like the home page, rebuilt in the background at most every 60 s.
export const runtime = "nodejs";
export const revalidate = 60;
export const metadata = { title: "Sellers and their promises" };

const ENS_APP = "https://sepolia.app.ens.domains";

const lower = (names: string[]) => new Set(names.map((n) => n.toLowerCase()));

export default async function SellersPage() {
  const demo = demoSellers();
  const demoNames = lower([demo.good, demo.stale, demo.sus]);
  // Demo sellers that stay callable after a prune, so the demo can show a failure.
  const kept = lower([demo.stale, demo.sus]);
  const names = [
    ...new Map(
      [demo.good, demo.stale, demo.sus, ...mirroredSellers()].map((n) => [n.toLowerCase(), n]),
    ).values(),
  ];
  const sellers = await Promise.all(
    names.map(async (name) => ({ name, live: await readPromise(name) })),
  );
  return (
    <>
      <SiteHeader current="sellers" />
      <main id="main">
        <section className="section" aria-labelledby="sellers-title">
          <div className="wrap">
            <div className="section-head">
              <h1 id="sellers-title">Sellers and their promises</h1>
              <p>
                Each seller publishes its promise as an ENS text record on Sepolia. The terms below
                are read live. A seller that fails too often is pruned.
              </p>
            </div>
            <ul className="seller-list">
              {sellers.map(({ name, live }) => (
                <li key={name} className="sheet seller">
                  <h2>
                    <a href={`${ENS_APP}/${name}`} target="_blank" rel="noreferrer">
                      {name}
                    </a>
                  </h2>
                  {"terms" in live ? (
                    <>
                      {live.reputation?.status === "pruned" ? (
                        <span className="stamp" data-pruned>
                          Pruned
                        </span>
                      ) : null}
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
                  {demoNames.has(name.toLowerCase()) ? (
                    <p className="promise-read">
                      Demo seller.
                      {kept.has(name.toLowerCase())
                        ? " Kept callable even when pruned, to show failures."
                        : null}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
