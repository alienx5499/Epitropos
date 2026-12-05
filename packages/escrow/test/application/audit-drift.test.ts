import { describe, expect, test } from "bun:test";
import { Transient, tinybar } from "@epitropos/shared-kernel";
import { FakeBalance, FakeStatusReader, FixedClock } from "@epitropos/testing";
import { auditDrift, healDrift } from "../../src/application/audit-drift.ts";
import type { ChainAudit } from "../../src/application/ports.ts";
import type { IncomingTransfer } from "../../src/domain/drift.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { buyer, pid, stored, t0 } from "../support/escrows.ts";

class FakeChain implements ChainAudit {
  transfers: IncomingTransfer[] = [];
  known = new Map<string, string | null>();
  resultCalls: (readonly string[])[] = [];
  failIncoming = false;

  async incoming() {
    if (this.failIncoming) throw new Transient("mirror down");
    return { transfers: this.transfers, truncated: false };
  }

  async results(ids: readonly string[]) {
    this.resultCalls.push(ids);
    return new Map(
      ids.filter((id) => this.known.has(id)).map((id) => [id, this.known.get(id) ?? null]),
    );
  }
}

// An hour after t0: every stored row is past its expiry and the mirror lag.
const now = new Date(t0.getTime() + 3_600_000);
const window = { from: new Date(t0.getTime() - 3_600_000), until: now };
const setup = () => ({
  store: new MemoryEscrowStore(),
  chain: new FakeChain(),
  statusReader: new FakeStatusReader(),
  balance: new FakeBalance(tinybar(10_000_000_000n)),
  clock: new FixedClock(now),
  float: new Set(["0.0.2"]),
});
const kinds = (r: { differences: readonly { kind: string }[] }) => r.differences.map((d) => d.kind);

describe("auditDrift", () => {
  test("a clean store reports nothing and the balance against what is held", async () => {
    const deps = setup();
    await stored(deps.store, 1, "paid_out");
    deps.chain.transfers = [
      { txId: pid(1), senders: [buyer], amount: tinybar(500_000_000n), at: t0 },
    ];
    deps.statusReader.set("0.0.5001", { executedAt: null, deleted: true, txId: null });
    const r = await auditDrift(deps, window);
    expect(r.differences).toEqual([]);
    expect(r.balance).toEqual({ mirror: "10000000000", held: "0" });
  });

  test("(a) a chain payment with no row is unmatched; a float top-up is not", async () => {
    const deps = setup();
    deps.chain.transfers = [
      { txId: "0.0.77@1796210731.1", senders: ["0.0.42"], amount: tinybar(5n), at: t0 },
      { txId: "0.0.2@1796210731.2", senders: ["0.0.2"], amount: tinybar(5n), at: t0 },
    ];
    const r = await auditDrift(deps, window);
    expect(r.differences.map((d) => d.txId)).toEqual(["0.0.77@1796210731.1"]);
  });

  test("(b) one status call covers running and final rows", async () => {
    const deps = setup();
    await stored(deps.store, 1, "clock_running");
    await stored(deps.store, 2, "paid_out");
    deps.statusReader.set("0.0.5001", { executedAt: t0, deleted: false, txId: "1.2" });
    deps.statusReader.set("0.0.5002", { executedAt: null, deleted: false, txId: null });
    const r = await auditDrift(deps, window);
    expect(deps.statusReader.calls).toHaveLength(1);
    expect(
      r.differences.filter((d) => d.kind === "schedule_mismatch").map((d) => d.scheduleId),
    ).toEqual(["0.0.5001", "0.0.5002"]);
  });

  test("(c) missing and failed transactions are reported, the receipt is never asked about", async () => {
    const deps = setup();
    await stored(deps.store, 1, "paid_out", {
      txs: { payment: pid(1), payout: "0.0.1@9.7", receipt: "0xabc" },
    });
    deps.chain.known.set(pid(1), null);
    deps.chain.known.set("0.0.1@9.7", "INSUFFICIENT_PAYER_BALANCE");
    const r = await auditDrift(deps, window);
    expect(deps.chain.resultCalls).toEqual([[pid(1), "0.0.1@9.7"]]);
    expect(kinds(r)).toEqual(["tx_missing", "tx_failed"]);
    expect(r.differences[1]?.paymentId).toBe(pid(1));
  });

  test("(c) at most 25 transactions are checked per run", async () => {
    const deps = setup();
    for (let n = 1; n <= 20; n++) await stored(deps.store, n, "paid_out");
    await auditDrift(deps, window);
    expect(deps.chain.resultCalls[0]).toHaveLength(25);
  });

  test("(d) an opened row long past expiry is stuck and names the opens step", async () => {
    const deps = setup();
    await stored(deps.store, 1, "opened", { scheduleId: null, txs: {} });
    const r = await auditDrift(deps, window);
    expect(r.differences).toMatchObject([{ kind: "stuck", fix: "opens" }]);
    expect(r.balance?.held).toBe("500000000");
  });

  test("a failing check is a note and the others still run", async () => {
    const deps = setup();
    deps.chain.failIncoming = true;
    await stored(deps.store, 1, "cancelling", { txs: {} });
    const r = await auditDrift(deps, window);
    expect(r.notes).toEqual(["payment check skipped: mirror down"]);
    expect(kinds(r)).toEqual(["stuck"]);
  });

  test("the mirror checks run together and their notes keep a fixed order", async () => {
    const deps = setup();
    await stored(deps.store, 1, "paid_out");
    let started = 0;
    let peak = 0;
    // The later a check is listed, the sooner it fails, so completion order is reversed.
    const fail = (ms: number) => async (): Promise<never> => {
      peak = Math.max(peak, ++started);
      await new Promise((r) => setTimeout(r, ms));
      throw new Transient("down");
    };
    const r = await auditDrift(
      {
        ...deps,
        chain: { incoming: fail(40), results: fail(20) },
        statusReader: { statuses: fail(30) },
        balance: { hbar: fail(10) },
      },
      window,
    );
    expect(peak).toBe(4);
    expect(r.notes).toEqual([
      "payment check skipped: down",
      "schedule check skipped: down",
      "transaction check skipped: down",
      "balance check skipped: down",
    ]);
    expect(r.balance).toBeNull();
  });
});

describe("healDrift", () => {
  test("runs each covered recovery once and only for kinds present", async () => {
    const deps = setup();
    await stored(deps.store, 1, "opened", { scheduleId: null, txs: {} });
    await stored(deps.store, 2, "opened", { scheduleId: null, txs: {} });
    await stored(deps.store, 3, "clock_running", { txs: {} });
    deps.statusReader.set("0.0.5003", { executedAt: null, deleted: true, txId: null });
    const calls: string[] = [];
    const healer = (name: string, fixed: number) => async () => {
      calls.push(name);
      return fixed;
    };
    const r = await healDrift(await auditDrift(deps, window), {
      opens: healer("opens", 2),
      payouts: healer("payouts", 0),
      refunds: async () => {
        throw new Error("boom");
      },
    });
    expect(calls).toEqual(["opens"]);
    expect(r.healed).toEqual([{ step: "opens", fixed: 2 }]);
    expect(r.notes).toEqual(["refunds recovery failed: boom"]);
  });
});
