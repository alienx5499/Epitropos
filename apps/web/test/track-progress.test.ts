import { expect, test } from "bun:test";
import { beatAt, trackProgress } from "../src/lib/track-progress.ts";

test("progress runs from 0 at the top of the track to 1 at its last screen", () => {
  expect(trackProgress(200, 5000, 1000)).toBe(0);
  expect(trackProgress(0, 5000, 1000)).toBe(0);
  expect(trackProgress(-2000, 5000, 1000)).toBe(0.5);
  expect(trackProgress(-4000, 5000, 1000)).toBe(1);
  expect(trackProgress(-9000, 5000, 1000)).toBe(1);
});

test("a track no taller than the viewport stays at 0", () => {
  expect(trackProgress(-300, 800, 1000)).toBe(0);
});

test("six beats split the track evenly and the end belongs to the last beat", () => {
  expect(beatAt(0, 6)).toBe(0);
  expect(beatAt(0.17, 6)).toBe(1);
  expect(beatAt(0.99, 6)).toBe(5);
  expect(beatAt(1, 6)).toBe(5);
});
