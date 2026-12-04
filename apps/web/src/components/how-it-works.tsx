import type { CSSProperties } from "react";
import { Art } from "./art.tsx";

// One payment in six postcards, each cut from the how-it-works drawing (1200 px wide files).
// The pass and the fail cards are the two wide panels, side by side in the drawing too.
const STEPS = [
  {
    h: 1245,
    title: "Paid into escrow",
    text: "The buyer agent pays over x402. In the same step Hedera is handed a refund scheduled for expiry.",
    alt: "A small buyer drops a token into a strongbox under a tall hourglass.",
  },
  {
    h: 1346,
    title: "The promise is read",
    text: "Epitropos reads the seller's promise from its ENS name: price, fields, freshness, speed, refund window.",
    alt: "The hooded steward looks through a spyglass at a blank banner and holds a sheet.",
  },
  {
    h: 1345,
    title: "The answer is weighed",
    text: "The seller's answer is checked against that promise before any money moves on.",
    alt: "The steward weighs a crate on a hanging balance.",
  },
  {
    h: 697,
    title: "Pass: the seller is paid",
    text: "The refund schedule is deleted. The seller gets the payment and Epitropos keeps a 2% fee.",
    alt: "A token rolls across a market stall into the seller's pot.",
  },
  {
    h: 698,
    refund: true,
    title: "Fail: it refunds itself",
    text: "Nobody sends anything. At expiry Hedera runs the scheduled transfer and the money goes home.",
    alt: "The hourglass turns over on its pins and the token rolls back along the causeway to the buyer.",
  },
  {
    h: 1328,
    title: "The verdict is logged",
    text: "Pass or fail, the verdict is written to a Hedera Consensus Service topic.",
    alt: "A long scroll on a stand gets a round stamp.",
  },
] as const;

// Each card takes its share of a row of three by its picture's shape, so the pictures in a row
// come out the same height.
const shape = (h: number) => 1200 / h;
const rowSum = (start: number) =>
  STEPS.slice(start, start + 3).reduce((sum, s) => sum + shape(s.h), 0);
const share = (i: number, h: number) => (shape(h) / rowSum(i < 3 ? 0 : 3)).toFixed(4);

export function HowItWorks() {
  return (
    <ol className="postcards">
      {STEPS.map((s, i) => (
        <li
          key={s.title}
          className="postcard"
          style={{ "--share": share(i, s.h) } as CSSProperties}
          data-refund={"refund" in s || undefined}
        >
          <Art
            name={`how-${i + 1}`}
            widths={[600, 1200]}
            ratio={[1200, s.h]}
            sizes={
              s.h < 1000
                ? "(min-width: 900px) 40vw, (min-width: 560px) 50vw, 100vw"
                : "(min-width: 900px) 24vw, (min-width: 560px) 50vw, 100vw"
            }
            alt={s.alt}
          />
          <h3>
            <span className="n" aria-hidden="true">
              {i + 1}
            </span>
            {s.title}
          </h3>
          <p>{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
