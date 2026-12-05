import { describe, expect, test } from "bun:test";
import { Transient, tinybar } from "@epitropos/shared-kernel";
import { FakeBalance, FixedClock } from "@epitropos/testing";
import { checkHealth, type HealthProbe } from "../../src/application/health.ts";
import {
  driftProbe,
  escrowAccountProbe,
  judgeProbe,
  refundsProbe,
  storeProbe,
} from "../../src/application/health-probes.ts";
import type { EscrowStore } from "../../src/application/ports.ts";
import { unavailableDecision } from "../../src/domain/decision.ts";
import type { DriftReport } from "../../src/domain/drift.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { stored, t0 } from "../support/escrows.ts";

const clock = new FixedClock(new Date(t0.getTime() + 3_600_000));
const fixed = (key: string, light: "green" | "yellow" | "red" | "grey"): HealthProbe => ({
  key,
  name: key,
  check: async () => ({ light, text: "x" }),
});

describe("checkHealth", () => {
  test("the worst light wins and grey is ignored", async () => {
    const r = await checkHealth([fixed("a", "green"), fixed("b", "grey"), fixed("c", "yellow")], {
      timeoutMs: 100,
      now: t0,
    });
    expect(r.overall).toBe("yellow");
    expect(r.components.map((c) => c.key)).toEqual(["a", "b", "c"]);
    const red = await checkHealth([fixed("a", "yellow"), fixed("b", "red")], {
      timeoutMs: 100,
      now: t0,
    });
    expect(red.overall).toBe("red");
  });

  test("a probe that never answers shows yellow not answering, the rest still report", async () => {
    const hung: HealthProbe = { key: "h", name: "h", check: () => new Promise(() => {}) };
    const r = await checkHealth([hung, fixed("ok", "green")], { timeoutMs: 20, now: t0 });
    expect(r.components[0]).toMatchObject({ light: "yellow", text: "not answering" });
    expect(r.components[1]?.light).toBe("green");
  });

  test("a probe that throws never crashes the run and leaks no error text", async () => {
    const boom: HealthProbe = {
      key: "b",
      name: "b",
      check: async () => {
        throw new Error("https://rpc.example/key-123 refused");
      },
    };
    const r = await checkHealth([boom], { timeoutMs: 50, now: t0 });
    expect(r.components[0]).toMatchObject({ light: "yellow", text: "not answering" });
    expect(JSON.stringify(r)).not.toContain("key-123");
  });
});

describe("escrow account probe", () => {
  test("green above the float, yellow below it, yellow when unreadable", async () => {
    expect((await escrowAccountProbe(new FakeBalance(tinybar(900_000_000n))).check()).light).toBe(
      "green",
    );
    expect((await escrowAccountProbe(new FakeBalance(tinybar(100_000_000n))).check()).light).toBe(
      "yellow",
    );
    const broken = { hbar: async () => Promise.reject(new Transient("mirror https://x/k")) };
    const r = await escrowAccountProbe(broken).check();
    expect(r).toMatchObject({ light: "yellow", text: "balance not readable" });
  });
});

describe("store probe", () => {
  test("green on a database, yellow on memory, red when the query fails", async () => {
    const store = new MemoryEscrowStore();
    expect((await storeProbe(store, true).check()).light).toBe("green");
    expect((await storeProbe(store, false).check()).light).toBe("yellow");
    const down = {
      listByState: async () => Promise.reject(new Error("db")),
    } as unknown as EscrowStore;
    expect((await storeProbe(down, true).check()).light).toBe("red");
  });
});

describe("scheduled refunds probe", () => {
  test("green with nothing late, red once an escrow is stuck past expiry", async () => {
    const store = new MemoryEscrowStore();
    await stored(store, 1, "paid_out");
    expect((await refundsProbe(store, clock).check()).light).toBe("green");
    await stored(store, 2, "clock_running");
    const r = await refundsProbe(store, clock).check();
    expect(r).toMatchObject({ light: "red", text: "1 escrow is past expiry" });
  });
});

describe("AI judge probe", () => {
  test("no key is yellow without touching the store", async () => {
    const untouched = {} as EscrowStore;
    expect((await judgeProbe(false, untouched, clock).check()).light).toBe("yellow");
  });

  test("a key is green, and yellow once the last judgment fell back", async () => {
    const store = new MemoryEscrowStore();
    const recent = new Date(clock.now().getTime() - 60_000);
    expect((await judgeProbe(true, store, clock).check()).light).toBe("green");
    const e = await stored(store, 1, "paid_out", { createdAt: recent });
    expect((await judgeProbe(true, store, clock).check()).light).toBe("green");
    const failed = new MemoryEscrowStore();
    await stored(failed, 2, "paid_out", {
      createdAt: recent,
      decision: unavailableDecision(recent, "m", null),
    });
    expect(e.decision).toBeNull();
    expect((await judgeProbe(true, failed, clock).check()).light).toBe("yellow");
  });
});

describe("drift probe", () => {
  const report = (p: Partial<DriftReport>): DriftReport => ({
    at: new Date(clock.now().getTime() - 120_000).toISOString(),
    from: t0.toISOString(),
    until: t0.toISOString(),
    differences: [],
    balance: null,
    healed: [],
    notes: [],
    ...p,
  });
  const light = async (r: DriftReport | null) =>
    (await driftProbe({ lastAudit: async () => r }, clock).check()).light;
  const stuck = {
    kind: "stuck" as const,
    paymentId: null,
    txId: null,
    scheduleId: null,
    detail: "d",
    fix: null,
  };

  test("clear is green, healed or stale or partial is yellow, open is red, never is grey", async () => {
    expect(await light(report({}))).toBe("green");
    expect(await light(report({ healed: [{ step: "refunds", fixed: 1 }] }))).toBe("yellow");
    expect(await light(report({ healed: [{ step: "refunds", fixed: 0 }] }))).toBe("green");
    expect(await light(report({ notes: ["mirror check skipped"] }))).toBe("yellow");
    expect(await light(report({ at: new Date(t0.getTime()).toISOString() }))).toBe("yellow");
    expect(await light(report({ differences: [stuck] }))).toBe("red");
    expect(await light(null)).toBe("grey");
  });
});
