import { expect, test } from "bun:test";
import { pollUntil } from "../src/lib/poll.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a dropped request does not stop polling", async () => {
  let calls = 0;
  const stop = pollUntil(async () => {
    calls++;
    if (calls === 1) throw new TypeError("Failed to fetch");
    return calls === 3;
  }, 1);
  await wait(30);
  stop();
  expect(calls).toBe(3);
});

test("stop ends polling", async () => {
  let calls = 0;
  const stop = pollUntil(async () => {
    calls++;
    return false;
  }, 1);
  stop();
  await wait(20);
  expect(calls).toBe(1);
});
