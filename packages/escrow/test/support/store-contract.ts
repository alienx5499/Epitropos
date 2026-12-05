import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { StaleWrite } from "../../src/application/errors.ts";
import type { EscrowStore } from "../../src/application/ports.ts";
import { amend, type Escrow, newEscrow, transition } from "../../src/domain/escrow.ts";
import type { LedgerEntry } from "../../src/domain/ledger.ts";
import {
  applyVerdict,
  emptyReputation,
  type SellerReputation,
} from "../../src/domain/reputation.ts";

const t0 = new Date("2026-12-05T09:00:00Z");
const pid = (n: number) => parsePaymentId(`0.0.123@1796210730.${n}`);
export const escrowFor = (n: number): Escrow =>
  newEscrow(
    { paymentId: pid(n), payer: parseAccountId("0.0.9001"), amount: tinybar(500_000_000n) },
    "rates.epitropos.eth",
    t0,
  );
const ledgerRow = (n: number, minute: number): LedgerEntry => ({
  paymentId: pid(n),
  at: new Date(t0.getTime() + minute * 60_000),
  payer: parseAccountId("0.0.9001"),
  kind: "fee_income",
  amount: tinybar(25_000_000n),
  txId: `0.0.1@1796210730.${n}`,
});

// Every store adapter must pass this suite, so the in-memory and Postgres stores behave alike.
export const escrowStoreContract = (name: string, make: () => EscrowStore): void => {
  describe(`${name} escrow store`, () => {
    test("insertIfAbsent twice keeps the first escrow", async () => {
      const store = make();
      const first = await store.insertIfAbsent(escrowFor(1));
      const second = await store.insertIfAbsent({ ...escrowFor(1), seller: "other.eth" });
      expect(first.inserted).toBe(true);
      expect(second.inserted).toBe(false);
      expect(second.escrow.seller).toBe("rates.epitropos.eth");
    });

    test("get returns null for an unknown id", async () => {
      expect(await make().get(pid(99))).toBe(null);
    });

    test("save stores the next version", async () => {
      const store = make();
      const e = escrowFor(1);
      await store.insertIfAbsent(e);
      await store.save(transition(e, "clock_running", { scheduleId: "0.0.555" }), 0);
      const got = await store.get(pid(1));
      expect(got?.state).toBe("clock_running");
      expect(got?.scheduleId).toBe("0.0.555");
      expect(got?.version).toBe(1);
    });

    test("save with a wrong expectedVersion throws StaleWrite", async () => {
      const store = make();
      const e = escrowFor(1);
      await store.insertIfAbsent(e);
      await expect(store.save(transition(e, "clock_running"), 7)).rejects.toThrow(StaleWrite);
    });

    test("the second writer of the same version loses", async () => {
      const store = make();
      const e = escrowFor(1);
      await store.insertIfAbsent(e);
      await store.save(transition(e, "clock_running"), 0);
      await expect(store.save(transition(e, "refunded_direct"), 0)).rejects.toThrow(StaleWrite);
    });

    test("save of an escrow that was never inserted throws StaleWrite", async () => {
      await expect(make().save(transition(escrowFor(5), "clock_running"), 0)).rejects.toThrow(
        StaleWrite,
      );
    });

    test("listByState returns only matching states, up to the limit", async () => {
      const store = make();
      for (const n of [1, 2, 3]) await store.insertIfAbsent(escrowFor(n));
      await store.save(transition(escrowFor(2), "clock_running"), 0);
      await store.save(transition(escrowFor(3), "clock_running"), 0);
      const running = await store.listByState(["clock_running"], 10);
      expect(running.map((e) => e.paymentId).sort()).toEqual([pid(2), pid(3)]);
      expect(await store.listByState(["clock_running"], 1)).toHaveLength(1);
      expect(await store.listByState(["failed"], 10)).toHaveLength(0);
    });

    test("listCreatedBetween keeps the window, newest first, up to the limit", async () => {
      const store = make();
      const at = (minute: number) => new Date(t0.getTime() + minute * 60_000);
      for (const n of [1, 2, 3, 4])
        await store.insertIfAbsent({ ...escrowFor(n), createdAt: at(n) });
      const rows = await store.listCreatedBetween(at(2), at(3), 10);
      expect(rows.map((e) => e.paymentId)).toEqual([pid(3), pid(2)]);
      expect(await store.listCreatedBetween(at(0), at(9), 1)).toHaveLength(1);
    });

    test("ledgerPage walks 5 rows two at a time, newest first, ending with a null cursor", async () => {
      const store = make();
      for (const n of [3, 1, 5, 2, 4]) await store.appendLedger(ledgerRow(n, n));
      const a = await store.ledgerPage(null, 2);
      expect(a.rows.map((r) => r.paymentId)).toEqual([pid(5), pid(4)]);
      expect(a.next).not.toBe(null);
      const b = await store.ledgerPage(a.next, 2);
      expect(b.rows.map((r) => r.paymentId)).toEqual([pid(3), pid(2)]);
      expect(b.next).not.toBe(null);
      const c = await store.ledgerPage(b.next, 2);
      expect(c.rows.map((r) => r.paymentId)).toEqual([pid(1)]);
      expect(c.next).toBe(null);
    });

    test("ledgerRowsAt pages by offset in the same order and ledgerCount counts every row", async () => {
      const store = make();
      for (const n of [3, 1, 5, 2, 4]) await store.appendLedger(ledgerRow(n, n));
      expect(await store.ledgerCount()).toBe(5);
      expect((await store.ledgerRowsAt(0, 2)).map((r) => r.paymentId)).toEqual([pid(5), pid(4)]);
      expect((await store.ledgerRowsAt(4, 2)).map((r) => r.paymentId)).toEqual([pid(1)]);
      expect(await store.ledgerRowsAt(10, 2)).toEqual([]);
    });

    test("a page that ends exactly on the last row has no next cursor", async () => {
      const store = make();
      for (const n of [1, 2]) await store.appendLedger(ledgerRow(n, n));
      expect((await store.ledgerPage(null, 2)).next).toBe(null);
    });

    test("rows with the same timestamp are neither skipped nor repeated", async () => {
      const store = make();
      for (const n of [1, 2, 3]) await store.appendLedger(ledgerRow(n, 0));
      const a = await store.ledgerPage(null, 2);
      const b = await store.ledgerPage(a.next, 2);
      expect([...a.rows, ...b.rows].map((r) => r.paymentId)).toEqual([pid(3), pid(2), pid(1)]);
    });

    test("appendLedger twice for the same payment and kind keeps one row", async () => {
      const store = make();
      await store.appendLedger(ledgerRow(1, 1));
      await store.appendLedger(ledgerRow(1, 1));
      expect((await store.ledgerPage(null, 10)).rows).toHaveLength(1);
    });
    test("listUncosted returns final escrows that have no cost row yet", async () => {
      const store = make();
      for (const n of [1, 2, 3]) await store.insertIfAbsent(escrowFor(n));
      const done = transition(escrowFor(1), "refunded_direct");
      await store.save(done, 0);
      await store.save(transition(escrowFor(2), "refunded_direct"), 0);
      await store.save(amend(transition(escrowFor(2), "refunded_direct"), { costed: true }), 1);
      const got = await store.listUncosted(10);
      expect(got.map((e) => e.paymentId)).toEqual([pid(1)]);
      expect(await store.listUncosted(0)).toHaveLength(0);
    });

    test("listUnreceipted returns escrows that owe a receipt, least recently saved first", async () => {
      const store = make();
      const fail = { kind: "fail", reasons: ["stale"] } as const;
      const owed = (n: number, patch: Partial<Escrow>): Escrow => ({
        ...escrowFor(n),
        state: "refunded",
        verdict: fail,
        txs: { log: `0.0.1@4.${n}`, refund: `0.0.1@9.${n}` },
        ...patch,
      });
      await store.insertIfAbsent(owed(1, {}));
      await store.insertIfAbsent(owed(2, { state: "paid_out", verdict: { kind: "pass" } }));
      await store.insertIfAbsent(
        owed(3, { txs: { log: "0.0.1@4.3", refund: "0.0.1@9.3", receipt: "0xab" } }),
      );
      await store.insertIfAbsent(owed(4, { state: "refunded_direct", verdict: null }));
      await store.insertIfAbsent(owed(5, { state: "failed" }));
      await store.insertIfAbsent(owed(6, { txs: { refund: "0.0.1@9.6" }, logPending: true }));
      await store.insertIfAbsent(owed(7, { state: "refunded_late", txs: { log: "0.0.1@4.7" } }));
      await store.insertIfAbsent(
        owed(8, { state: "paid_out", txs: { log: "0.0.1@4.8", payout: "0.0.1@3.8" } }),
      );
      await store.save(amend(owed(1, {}), { costed: true }), 0);
      const got = await store.listUnreceipted(10);
      expect(got.map((e) => e.paymentId)).toEqual([pid(8), pid(1)]);
      expect((await store.listUnreceipted(1)).map((e) => e.paymentId)).toEqual([pid(8)]);
      expect(await store.listUnreceipted(0)).toHaveLength(0);
    });

    test("saveWithinSellerCap reserves per seller and refuses the claim that would pass the cap", async () => {
      const store = make();
      const cap = tinybar(1_000_000_000n);
      for (const n of [1, 2, 3]) await store.insertIfAbsent(escrowFor(n));
      await store.insertIfAbsent({ ...escrowFor(4), seller: "other.eth" });
      const claim = (n: number, seller?: string) => {
        const e = seller ? { ...escrowFor(n), seller } : escrowFor(n);
        return store.saveWithinSellerCap(amend(e, { costed: true }), 0, cap);
      };
      expect(await claim(1)).toBe(true);
      expect(await claim(2)).toBe(true);
      expect(await claim(3)).toBe(false);
      expect((await store.get(pid(3)))?.costed).toBe(false);
      expect(await claim(4, "other.eth")).toBe(true);
    });

    test("saveWithinSellerCap throws StaleWrite on a wrong version and reserves nothing", async () => {
      const store = make();
      await store.insertIfAbsent(escrowFor(1));
      await store.insertIfAbsent(escrowFor(2));
      const cap = tinybar(500_000_000n);
      await expect(store.saveWithinSellerCap(amend(escrowFor(1), {}), 7, cap)).rejects.toThrow(
        StaleWrite,
      );
      expect(await store.saveWithinSellerCap(amend(escrowFor(2), {}), 0, cap)).toBe(true);
    });

    test("save keeps the judge decision", async () => {
      const store = make();
      const e = escrowFor(1);
      await store.insertIfAbsent(e);
      const decided = amend(e, {
        decision: {
          verdict: "cancel",
          reason: "rate is 50% above the reference",
          model: "m",
          inputHash: "0xab",
          rate: { usdPerHbar: 0.05, source: "s", at: t0.toISOString() },
          costMicroUsd: 42,
        },
      });
      await store.save(decided, 0);
      expect(await store.get(pid(1))).toEqual(decided);
    });

    test("save keeps txs, verdict, expiry and flags", async () => {
      const store = make();
      const e = escrowFor(1);
      await store.insertIfAbsent(e);
      const next = transition(e, "clock_running", {
        expiresAt: new Date(t0.getTime() + 180_000),
        txs: { payment: "0.0.1@1.1", schedule: "0.0.1@1.2" },
      });
      await store.save(next, 0);
      const failed = transition(next, "failed", {
        verdict: { kind: "fail", reasons: ["stale"] },
        measured: { latencyMs: 300, ageSec: 610, at: new Date(t0.getTime() + 10_000) },
        logPending: true,
      });
      await store.save(failed, 1);
      expect(await store.get(pid(1))).toEqual(failed);
    });

    test("listLogPending returns only escrows whose log entry is still owed", async () => {
      const store = make();
      for (const n of [1, 2]) await store.insertIfAbsent(escrowFor(n));
      await store.save(amend(escrowFor(2), { logPending: true }), 0);
      expect((await store.listLogPending(10)).map((e) => e.paymentId)).toEqual([pid(2)]);
      expect(await store.listLogPending(0)).toHaveLength(0);
    });

    test("the payee survives insert and a payout attempt time survives save", async () => {
      const store = make();
      const e = newEscrow(
        { paymentId: pid(1), payer: parseAccountId("0.0.9001"), amount: tinybar(500_000_000n) },
        "rates.epitropos.eth",
        t0,
        parseAccountId("0.0.7001"),
      );
      await store.insertIfAbsent(e);
      expect((await store.get(pid(1)))?.payTo).toBe(parseAccountId("0.0.7001"));
      const tried = amend(e, { payoutTriedAt: new Date(t0.getTime() + 400_000) });
      await store.save(tried, 0);
      expect(await store.get(pid(1))).toEqual(tried);
    });
  });

  describe(`${name} reputation store`, () => {
    const rep = (n: number) =>
      Array.from({ length: n }).reduce<SellerReputation>(
        (r) => applyVerdict(r, "pass", t0),
        emptyReputation(),
      );
    const A = "a.epitropos.eth";
    const seeded = async (store: EscrowStore, ...ns: number[]) => {
      for (const n of ns) await store.insertIfAbsent(escrowFor(n));
      return store;
    };

    test("an unknown seller is absent, a saved one comes back with its version", async () => {
      const store = await seeded(make(), 1);
      expect((await store.reputations([A])).size).toBe(0);
      expect(await store.saveReputation(A, rep(2), 0, pid(1))).toBe(true);
      const hit = (await store.reputations([A, "b.epitropos.eth"])).get(A);
      expect(hit?.version).toBe(1);
      expect(hit?.rep.passes).toBe(2);
    });

    test("a save with the wrong version is refused, the right one bumps it", async () => {
      const store = await seeded(make(), 1, 2);
      await store.saveReputation(A, rep(1), 0, pid(1));
      await expect(store.saveReputation(A, rep(2), 0, pid(2))).rejects.toBeInstanceOf(StaleWrite);
      await expect(store.saveReputation(A, rep(2), 5, pid(2))).rejects.toBeInstanceOf(StaleWrite);
      expect(await store.saveReputation(A, rep(2), 1, pid(2))).toBe(true);
      const hit = (await store.reputations([A])).get(A);
      expect(hit).toMatchObject({ version: 2 });
      expect(hit?.rep.passes).toBe(2);
    });

    test("a first save for a seller that has none and expects a version is refused", async () => {
      const save = (await seeded(make(), 1)).saveReputation(A, rep(1), 3, pid(1));
      await expect(save).rejects.toBeInstanceOf(StaleWrite);
    });

    test("an escrow's verdict counts once, and counted escrows leave the retry list", async () => {
      const store = await seeded(make(), 1, 2, 3);
      await store.save(transition(escrowFor(1), "refunded_direct"), 0);
      await store.save({ ...escrowFor(2), state: "paid_out" }, 0);
      expect((await store.listUnreputed(10)).map((e) => e.paymentId)).toEqual([pid(2)]);
      expect(await store.saveReputation(A, rep(1), 0, pid(2))).toBe(true);
      expect(await store.saveReputation(A, rep(2), 1, pid(2))).toBe(false);
      expect((await store.reputations([A])).get(A)?.version).toBe(1);
      expect(await store.listUnreputed(10)).toEqual([]);
    });
  });
};
