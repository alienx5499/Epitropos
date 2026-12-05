import { describe, expect, test } from "bun:test";
import { parseAccountId, tinybar } from "@epitropos/shared-kernel";
import { must } from "@epitropos/testing";
import { getEscrow } from "../../src/application/get-escrow.ts";
import { listLedger } from "../../src/application/list-ledger.ts";
import type { EscrowStore } from "../../src/application/ports.ts";
import type { Escrow, EscrowState } from "../../src/domain/escrow.ts";
import type { LedgerEntry } from "../../src/domain/ledger.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, stored, t0 } from "../support/escrows.ts";

// Any write during a query fails the test.
const readOnly = (store: EscrowStore): EscrowStore => {
  const deny = () => {
    throw new Error("query wrote to the store");
  };
  return {
    insertIfAbsent: deny,
    save: deny,
    appendLedger: deny,
    get: (id) => store.get(id),
    listByState: (s, l) => store.listByState(s, l),
    listCreatedBetween: (f, u, l) => store.listCreatedBetween(f, u, l),
    listLogPending: (l) => store.listLogPending(l),
    listUncosted: (l) => store.listUncosted(l),
    listUnreceipted: (l) => store.listUnreceipted(l),
    ledgerPage: (c, l) => store.ledgerPage(c, l),
    ledgerRowsAt: (o, l) => store.ledgerRowsAt(o, l),
    ledgerCount: () => store.ledgerCount(),
    ledgerTotals: (b) => store.ledgerTotals(b),
    saveWithinSellerCap: deny,
    sellerReserved: deny,
    reputations: (s) => store.reputations(s),
    saveReputation: deny,
    listUnreputed: (l) => store.listUnreputed(l),
  };
};

const fee = (n: number, payer: string, minor: bigint): LedgerEntry => ({
  paymentId: pid(n),
  at: new Date(t0.getTime() + n * 1000),
  payer: parseAccountId(payer),
  kind: "fee_income",
  amount: tinybar(minor),
  txId: `0.0.1@1.${n}`,
});

describe("getEscrow", () => {
  test("returns a view with money as strings and dates as ISO", async () => {
    const store = new MemoryEscrowStore();
    await stored(store, 1, "failed", { verdict: { kind: "fail", reasons: ["stale"] } });
    const v = must(await getEscrow({ store: readOnly(store) }, pid(1)));
    expect(v).toMatchObject({
      paymentId: pid(1),
      state: "failed",
      seller: "rates.epitropos.eth",
      price: "500000000",
      asset: "HBAR",
      scheduleId: "0.0.5001",
      expiresAt: new Date(t0.getTime() + 180_000).toISOString(),
      verdict: { kind: "fail", reasons: ["stale"] },
      final: false,
    });
  });

  test("receipts off: no receipt in the view, even for a receipted escrow", async () => {
    const store = new MemoryEscrowStore();
    await stored(store, 1, "refunded", {
      verdict: { kind: "fail", reasons: ["stale"] },
      txs: { log: "0.0.1@1.1", refund: "1.2", receipt: "0xabc" },
    });
    expect(must(await getEscrow({ store: readOnly(store) }, pid(1))).receipt).toBe(null);
  });

  describe("receipts on", () => {
    const contract = "0x1111111111111111111111111111111111111111";
    const view = async (state: EscrowState, patch: Partial<Escrow>) => {
      const store = new MemoryEscrowStore();
      await stored(store, 1, state, patch);
      return must(await getEscrow({ store: readOnly(store), receiptContract: contract }, pid(1)))
        .receipt;
    };
    const fail = { kind: "fail", reasons: ["stale"] } as const;

    test("a written receipt carries its tx and the contract", async () => {
      expect(await view("refunded", { verdict: fail, txs: { receipt: "0xabc" } })).toEqual({
        status: "written",
        tx: "0xabc",
        contract,
      });
    });

    test("a receipt found already on chain has no tx", async () => {
      expect(
        await view("paid_out", { verdict: { kind: "pass" }, txs: { receipt: "onchain" } }),
      ).toEqual({ status: "written", tx: null, contract });
    });

    test("a final escrow with a verdict and no receipt yet is pending", async () => {
      expect(await view("refunded", { verdict: fail, txs: { refund: "1.2" } })).toEqual({
        status: "pending",
      });
    });

    test("an open escrow, or one refunded with no verdict, owes no receipt", async () => {
      expect(await view("failed", { verdict: fail })).toBe(null);
      expect(await view("refunded_direct", { verdict: null })).toBe(null);
    });
  });

  test("an unknown id is null", async () => {
    expect(await getEscrow({ store: readOnly(new MemoryEscrowStore()) }, pid(9))).toBe(null);
  });
});

describe("listLedger", () => {
  test("splits builder and outside income without writing", async () => {
    const store = new MemoryEscrowStore();
    await store.appendLedger(fee(1, "0.0.100", 25_000_000n));
    await store.appendLedger(fee(2, "0.0.100", 25_000_000n));
    await store.appendLedger(fee(3, "0.0.9001", 30_000_000n));
    const out = await listLedger({ store: readOnly(store), builders: new Set(["0.0.100"]) }, null);
    expect(out.rows).toHaveLength(3);
    expect(out.next).toBe(null);
    expect(out.totals.allIncome.minor).toBe(80_000_000n);
    expect(out.totals.outsideIncome.minor).toBe(30_000_000n);
    expect(out.totals.outsidePayers).toEqual(["0.0.9001"]);
  });

  test("a page holds at most 10 rows by default and hands back a cursor", async () => {
    const store = new MemoryEscrowStore();
    for (let n = 0; n < 120; n++) await store.appendLedger(fee(n, "0.0.100", 1n));
    const out = await listLedger({ store: readOnly(store), builders: new Set() }, null);
    expect(out.rows).toHaveLength(10);
    expect(out.next).not.toBe(null);
    expect(out.totals.allIncome.minor).toBe(120n);
  });
});
