import { describe, expect, test } from "bun:test";
import { DEMO_RUNS_PER_HOUR, type DemoResult, demoRunner } from "../src/server/demo.ts";

const ORIGIN = "https://tryepitropos.vercel.app";

const setup = () => {
  const paid: { name: string; origin: string }[] = [];
  let now = 1_000_000;
  const run = demoRunner(
    async (name, origin) => {
      paid.push({ name, origin });
      return {
        status: 200,
        escrowId: `0.0.1@1.${paid.length}`,
        verdict: "pass",
      } satisfies DemoResult;
    },
    {
      good: "weather.epitropos.eth",
      stale: "stale.epitropos.eth",
      sus: "sus.epitropos.eth",
      silent: "silent.epitropos.eth",
    },
    ORIGIN,
    () => now,
  );
  return { run, paid, advance: (ms: number) => (now += ms) };
};

describe("demoRunner", () => {
  test("good pays the fresh seller and stale pays the stale one", async () => {
    const { run, paid } = setup();
    await run("good");
    const { run: run2, paid: paid2 } = setup();
    await run2("stale");
    expect(paid.map((p) => p.name)).toEqual(["weather.epitropos.eth"]);
    expect(paid2.map((p) => p.name)).toEqual(["stale.epitropos.eth"]);
  });

  test("sus pays the seller whose answer passes the check but is far from the reference", async () => {
    const { run, paid } = setup();
    await run("sus");
    expect(paid.map((p) => p.name)).toEqual(["sus.epitropos.eth"]);
  });

  test("silent pays the seller that never answers in time", async () => {
    const { run, paid } = setup();
    await run("silent");
    expect(paid.map((p) => p.name)).toEqual(["silent.epitropos.eth"]);
  });

  test("every payment goes to the configured origin, never one from the request", async () => {
    const { run, paid } = setup();
    await run("good");
    expect(paid[0]?.origin).toBe(ORIGIN);
  });

  test("an unknown kind is reported, so the route answers 404", () => {
    expect(setup().run("free")).toBe("unknown");
  });

  test("a second press within 5 s returns the same running escrow and pays once", async () => {
    const { run, paid, advance } = setup();
    const a = await run("good");
    advance(4_000);
    const b = await run("good");
    expect(b).toEqual(a);
    expect(paid).toHaveLength(1);
    advance(2_000);
    await run("good");
    expect(paid).toHaveLength(2);
  });

  test("after the hourly budget is spent the next press is limited, and it frees up an hour later", async () => {
    const { run, paid, advance } = setup();
    for (let i = 0; i < DEMO_RUNS_PER_HOUR; i++) {
      await run(i % 2 === 0 ? "good" : "stale");
      advance(6_000);
    }
    expect(run("good")).toBe("limited");
    expect(paid).toHaveLength(DEMO_RUNS_PER_HOUR);
    advance(3_600_000);
    expect(run("good")).not.toBe("limited");
  });
});
