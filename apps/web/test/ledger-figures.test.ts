import { expect, test } from "bun:test";
import { type LedgerJson, ledgerFigures, signedHbar } from "../src/lib/ledger-figures.ts";

const json: LedgerJson = {
  rows: [1, 2, 3, 4].map((n) => ({
    paymentId: `0.0.123@1796210730.${n}`,
    at: `2026-12-06T09:00:0${n}.000Z`,
    payer: "0.0.9001",
    kind: n === 4 ? "cost" : "fee_income",
    tinybars: "30000000",
    txId: `0.0.1@1796210730.${n}`,
  })),
  totals: {
    allIncome: "90000000",
    outsideIncome: "90000000",
    costs: "100000000",
    inferenceCosts: "5000000",
    net: "-10000000",
  },
};

test("totals are shown in HBAR and a loss keeps its minus sign", () => {
  const f = ledgerFigures(json);
  expect(f.totals.map((t) => t.hbar)).toEqual(["0.9000", "0.9000", "1.0000", "0.0500", "-0.1000"]);
  expect(signedHbar("0")).toBe("0.0000");
});

test("only the newest three entries are listed, each with its HashScan link", () => {
  const f = ledgerFigures(json);
  expect(f.latest.length).toBe(3);
  expect(f.latest[0]).toMatchObject({
    time: "2026-12-06 09:00:01 UTC",
    kind: "fee income",
    hbar: "0.3000",
  });
  expect(f.latest[0]?.href).toContain("0.0.1");
});

test("an empty ledger gives zero totals and no entries", () => {
  const f = ledgerFigures({
    rows: [],
    totals: { allIncome: "0", outsideIncome: "0", costs: "0", inferenceCosts: "0", net: "0" },
  });
  expect(f.latest).toEqual([]);
  expect(f.totals.every((t) => t.hbar === "0.0000")).toBe(true);
});
