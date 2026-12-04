"use client";

import { PoseSwap } from "./pose-swap.tsx";
import { type Turns, useTurns } from "./take-turns.ts";

// Five hermit crabs. Each pair of files shares one canvas, lined up on the shell, so swapping the
// peeking drawing for the empty shell reads as the crab ducking in. The fifth holds the coin.
const CRABS = {
  1: [298, 265, [119, 238]],
  2: [293, 256, [117, 234]],
  3: [277, 334, [111, 222]],
  4: [305, 239, [122, 244]],
  5: [334, 263, [134, 267]],
} as const;

export type CrabId = keyof typeof CRABS;

// Long rests, short ducks, and never more than one crab in its shell at a time.
const TURNS: Turns<CrabId> = {
  first: [2000, 20000],
  rest: [8000, 22000],
  hold: () => [700, 1800],
  again: 0.3,
};

// A row of crabs, each ducking on its own clock. Decorative only.
export function Crabs({
  ids,
  sizes,
  className,
}: {
  ids: readonly CrabId[];
  sizes: string;
  className?: string;
}) {
  const down = useTurns(ids, TURNS);
  return (
    <div className={className} aria-hidden="true">
      {ids.map((id) => {
        const [w, h, widths] = CRABS[id];
        return (
          <PoseSwap
            key={id}
            names={[`crab${id}-peek`, `crab${id}-hide`]}
            size={[w, h]}
            widths={widths}
            sizes={sizes}
            on={down.has(id)}
          />
        );
      })}
    </div>
  );
}
