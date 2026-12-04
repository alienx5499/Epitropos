import { expect, test } from "bun:test";
import { TURN_MS, windowPhase } from "../src/lib/refund-window.ts";

test("the sand runs down over one refund window", () => {
  expect(windowPhase(0, 180)).toEqual({ round: 0, left: 1, turning: false });
  expect(windowPhase(90_000, 180)).toEqual({ round: 0, left: 0.5, turning: false });
});

test("when the window is over the glass turns, with no sand left", () => {
  expect(windowPhase(180_000, 180)).toEqual({ round: 0, left: 0, turning: true });
  expect(windowPhase(180_000 + TURN_MS - 1, 180).turning).toBe(true);
});

test("after the turn a new round starts full", () => {
  expect(windowPhase(180_000 + TURN_MS, 180)).toEqual({ round: 1, left: 1, turning: false });
});
