import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { throttledSteps } from "../src/server/reconcile.ts";

const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((r) => {
    open = r;
  });
  return { opened, open };
};

describe("throttledSteps", () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  afterEach(() => warn.mockClear());

  test("a call while a run is going joins it instead of starting a second", async () => {
    let t = 0;
    let runs = 0;
    const g = gate();
    const slow = () => {
      runs++;
      return g.opened;
    };
    const run = throttledSteps(
      () => [["slow", slow]],
      10_000,
      () => t,
    );
    const first = run();
    t = 20_000; // the interval has passed, but the first run has not finished
    const second = run();
    expect(second).toBe(first);
    g.open();
    await Promise.all([first, second]);
    expect(runs).toBe(1);
  });

  test("a failing step is logged without its secrets and the later steps still run", async () => {
    const order: string[] = [];
    const run = throttledSteps(
      () => [
        ["refunds", async () => order.push("refunds")],
        [
          "payouts",
          async () => {
            throw new Error("HTTP request failed. URL: https://rpc.example/v2/SECRETKEY");
          },
        ],
        ["logs", async () => order.push("logs")],
      ],
      10_000,
      () => 0,
    );
    await run();
    expect(order).toEqual(["refunds", "logs"]);
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0]?.[0]);
    expect(text).toContain("payouts");
    expect(text).not.toContain("SECRETKEY");
  });

  test("runs at most once per interval", async () => {
    let t = 0;
    let runs = 0;
    const run = throttledSteps(
      () => [["count", async () => runs++]],
      10_000,
      () => t,
    );
    await run();
    t = 9_999;
    await run();
    expect(runs).toBe(1);
    t = 10_000;
    await run();
    expect(runs).toBe(2);
  });
});
