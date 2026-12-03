import { describe, expect, test } from "bun:test";
import { Permanent, Transient, withRetry, withTimeout } from "../src/retry.ts";

const fast = { attempts: 3, baseMs: 0, maxMs: 0 };

describe("withRetry", () => {
  test("retries a Transient failure until it succeeds", async () => {
    let calls = 0;
    const out = await withRetry(async () => {
      calls++;
      if (calls < 3) throw new Transient("busy");
      return "ok";
    }, fast);
    expect(out).toBe("ok");
    expect(calls).toBe(3);
  });

  test("gives up after the attempt cap with the last error", async () => {
    let calls = 0;
    const run = withRetry(async () => {
      calls++;
      throw new Transient(`busy ${calls}`);
    }, fast);
    await expect(run).rejects.toThrow("busy 3");
    expect(calls).toBe(3);
  });

  test("never retries a Permanent failure", async () => {
    let calls = 0;
    const run = withRetry(async () => {
      calls++;
      throw new Permanent("INVALID_SIGNATURE");
    }, fast);
    await expect(run).rejects.toThrow(Permanent);
    expect(calls).toBe(1);
  });

  test("a custom isRetryable can stop retries early", async () => {
    let calls = 0;
    const run = withRetry(
      async () => {
        calls++;
        throw new Transient("busy");
      },
      { ...fast, isRetryable: () => calls < 2 },
    );
    await expect(run).rejects.toThrow(Transient);
    expect(calls).toBe(2);
  });
});

describe("withTimeout", () => {
  test("rejects with Transient when the work is slower than the cap", async () => {
    const slow = new Promise((r) => setTimeout(r, 200));
    await expect(withTimeout(slow, 20, "slow thing")).rejects.toThrow(Transient);
  });

  test("passes the value through when the work is fast", async () => {
    expect(await withTimeout(Promise.resolve(7), 50, "fast")).toBe(7);
  });
});
