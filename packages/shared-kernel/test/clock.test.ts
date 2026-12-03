import { expect, test } from "bun:test";
import { SystemClock } from "../src/clock.ts";

test("SystemClock returns the current time", () => {
  const before = Date.now();
  const t = SystemClock.now().getTime();
  expect(t).toBeGreaterThanOrEqual(before);
  expect(t).toBeLessThanOrEqual(Date.now());
});
