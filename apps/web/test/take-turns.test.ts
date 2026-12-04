import { expect, test } from "bun:test";
import { startTurns, type Turns } from "../src/components/take-turns.ts";

// A clock we step by hand, so the test needs no real waiting.
function fakeClock() {
  let now = 0;
  const queue: { at: number; fn: () => void; live: boolean }[] = [];
  return {
    schedule: (fn: () => void, ms: number) => {
      const item = { at: now + ms, fn, live: true };
      queue.push(item);
      return () => {
        item.live = false;
      };
    },
    run(until: number) {
      for (;;) {
        const next = queue.filter((q) => q.live).sort((a, b) => a.at - b.at)[0];
        if (!next || next.at > until) return;
        next.live = false;
        now = next.at;
        next.fn();
      }
    },
  };
}

const TURNS: Turns<string> = {
  first: [1000, 5000],
  rest: [2000, 4000],
  hold: () => [500, 1500],
  again: 0.5,
};

test("creatures take turns: never two in their second pose at once, and each gets a turn", () => {
  const clock = fakeClock();
  const on = new Set<string>();
  const seen = new Set<string>();
  let most = 0;
  startTurns(
    ["a", "b", "c"],
    TURNS,
    (id, isOn) => {
      if (isOn) on.add(id);
      else on.delete(id);
      seen.add(id);
      most = Math.max(most, on.size);
    },
    clock.schedule,
  );
  clock.run(600_000);
  expect(most).toBe(1);
  expect(seen.size).toBe(3);
});

test("stopping cancels every pending turn", () => {
  const clock = fakeClock();
  let calls = 0;
  const stop = startTurns(["a"], TURNS, () => calls++, clock.schedule);
  stop();
  clock.run(600_000);
  expect(calls).toBe(0);
});
