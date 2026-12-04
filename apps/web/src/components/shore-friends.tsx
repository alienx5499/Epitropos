"use client";

import { Sprite } from "./art.tsx";
import { PoseSwap } from "./pose-swap.tsx";
import { type Turns, useTurns } from "./take-turns.ts";

// Two starfish and a snail on the sand. Same pairing as the crabs: two drawings on one canvas.
const FRIENDS = {
  pale: [["star-pale", "star-pale-wave"], 285, 252, [100, 200]],
  green: [["star-green", "star-green-curl"], 210, 185, [90, 180]],
  snail: [["snail-out", "snail-hid"], 279, 203, [110, 220]],
} as const;

type FriendId = keyof typeof FRIENDS;
const IDS = Object.keys(FRIENDS) as FriendId[];

// The pale one waves for a second, the green one curls and the snail hides for a few; long rests
// between, and one at a time.
const TURNS: Turns<FriendId> = {
  first: [4000, 12000],
  rest: [10000, 25000],
  hold: (id) => (id === "pale" ? [900, 1100] : [2500, 5000]),
};

export function ShoreFriends({ className }: { className?: string }) {
  const on = useTurns(IDS, TURNS);
  return (
    <div className={className} aria-hidden="true">
      {IDS.map((id) => {
        const [names, w, h, widths] = FRIENDS[id];
        return (
          <PoseSwap
            key={id}
            names={names}
            size={[w, h]}
            widths={widths}
            sizes="(min-width: 640px) 3.75rem, 2.75rem"
            on={on.has(id)}
            className={`friend friend-${id}`}
          />
        );
      })}
      {/* A stamped receipt washed up in the one gap left, so every gap between crabs holds
          something: each verdict on Epitropos gets a receipt. */}
      <Sprite name="page2" vw={5} className="friend friend-receipt" />
    </div>
  );
}
