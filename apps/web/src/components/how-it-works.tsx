import type { CSSProperties } from "react";
import { Art } from "./art.tsx";

// One payment in six postcards, each cut from the how-it-works drawing (1200 px wide files).
// Step 4 is a fork: the pass and the fail cards are the two branches of one check, side by side.
type Card = {
  n: string;
  art: string;
  h: number;
  title: string;
  text: string;
  alt: string;
  refund?: true;
};

const FIRST: readonly Card[] = [
  {
    n: "1",
    art: "how-1",
    h: 1245,
    title: "Paid into escrow",
    text: "The buyer agent pays over x402. In the same step Hedera is handed a refund scheduled for expiry.",
    alt: "A small buyer drops a token into a strongbox under a tall hourglass.",
  },
  {
    n: "2",
    art: "how-2",
    h: 1346,
    title: "Promise read",
    text: "Epitropos reads the seller's promise from its ENS name: price, fields, freshness, speed, refund window.",
    alt: "The hooded steward looks through a spyglass at a blank banner and holds a sheet.",
  },
  {
    n: "3",
    art: "how-3",
    h: 1345,
    title: "Answer weighed",
    text: "The promise is checked, then an AI judge reads the answer against an independent price and can pull the money back early.",
    alt: "The steward weighs a crate on a hanging balance.",
  },
];

const BRANCH: readonly [Card, Card] = [
  {
    n: "4a",
    art: "how-4",
    h: 697,
    title: "Pass: the seller is paid",
    text: "The judge trusts the answer. The refund schedule is deleted, the seller gets the payment and Epitropos keeps a 2% fee.",
    alt: "A token rolls along a market stall counter and hops into the seller's pot.",
  },
  {
    n: "4b",
    art: "how-5",
    h: 698,
    refund: true,
    title: "Fail: it refunds itself",
    text: "The check fails, or the judge cancels. A judge cancel refunds at once. Otherwise nobody sends anything: at expiry Hedera runs the scheduled transfer and the money, less the check fee, goes home.",
    alt: "The hourglass turns over on its pins and the token rolls back along the causeway to the buyer.",
  },
];

const LAST: Card = {
  n: "5",
  art: "how-6",
  h: 1328,
  title: "Verdict logged",
  text: "Pass, fail or judge cancel, the verdict and the judge's reason are written to a Hedera Consensus Service topic.",
  alt: "A long scroll on a stand gets a round stamp.",
};

// Each card takes its share of its row by its picture's shape, so the pictures in a row come out
// about the same height. Row two is the fork (two wide cards) and the last step.
const shape = (h: number) => 1200 / h;
const sum = (cards: readonly Card[]) => cards.reduce((s, c) => s + shape(c.h), 0);
const shareStyle = (part: number, row: number) =>
  ({ "--share": (part / row).toFixed(4) }) as CSSProperties;
const rowOne = sum(FIRST);
const rowTwo = sum(BRANCH) + shape(LAST.h);

function Postcard({ card, wide }: { card: Card; wide?: boolean }) {
  return (
    <>
      <Art
        name={card.art}
        widths={[600, 1200]}
        ratio={[1200, card.h]}
        sizes={
          wide
            ? "(min-width: 900px) 36vw, (min-width: 560px) 50vw, 100vw"
            : "(min-width: 900px) 24vw, (min-width: 560px) 50vw, 100vw"
        }
        alt={card.alt}
      />
      <h3>
        <span className="n" aria-hidden="true">
          {card.n}
        </span>
        <span className="visually-hidden">Step {card.n}. </span>
        {card.title}
      </h3>
      <p>{card.text}</p>
    </>
  );
}

export function HowItWorks() {
  return (
    <ol className="postcards">
      {FIRST.map((c) => (
        <li key={c.n} className="postcard" style={shareStyle(shape(c.h), rowOne)}>
          <Postcard card={c} />
        </li>
      ))}
      <li className="branch" style={shareStyle(sum(BRANCH), rowTwo)}>
        <p className="branch-label">
          <span className="n" aria-hidden="true">
            4
          </span>
          Either / or
        </p>
        <ul className="branch-cards">
          {BRANCH.map((c, i) => (
            <li key={c.n} className="postcard" data-refund={c.refund || undefined}>
              {i === 1 ? (
                <span className="branch-or" aria-hidden="true">
                  or
                </span>
              ) : null}
              <Postcard card={c} wide />
            </li>
          ))}
        </ul>
      </li>
      <li className="postcard" style={shareStyle(shape(LAST.h), rowTwo)}>
        <Postcard card={LAST} />
      </li>
    </ol>
  );
}
