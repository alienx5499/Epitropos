import { describe, expect, test } from "bun:test";
import { type DemoResult, demoRunner } from "../src/server/demo.ts";

const setup = () => {
  const paid: string[] = [];
  let now = 1_000_000;
  const run = demoRunner(
    async (name) => {
      paid.push(name);
      return {
        status: 200,
        escrowId: `0.0.1@1.${paid.length}`,
        verdict: "pass",
      } satisfies DemoResult;
    },
    { good: "weather.epitropos.eth", stale: "stale.epitropos.eth" },
    () => now,
  );
  return { run, paid, advance: (ms: number) => (now += ms) };
};

describe("demoRunner", () => {
  test("good pays the fresh seller and stale pays the stale one", async () => {
    const { run, paid } = setup();
    await run("good", "https://e.example");
    await new Promise((r) => setTimeout(r, 0));
    const { run: run2, paid: paid2 } = setup();
    await run2("stale", "https://e.example");
    expect(paid).toEqual(["weather.epitropos.eth"]);
    expect(paid2).toEqual(["stale.epitropos.eth"]);
  });

  test("an unknown kind is null, so the route answers 404", () => {
    expect(setup().run("free", "https://e.example")).toBe(null);
  });

  test("a second press within 5 s returns the same running escrow and pays once", async () => {
    const { run, paid, advance } = setup();
    const a = await run("good", "https://e.example");
    advance(4_000);
    const b = await run("good", "https://e.example");
    expect(b).toEqual(a);
    expect(paid).toHaveLength(1);
    advance(2_000);
    await run("good", "https://e.example");
    expect(paid).toHaveLength(2);
  });
});
