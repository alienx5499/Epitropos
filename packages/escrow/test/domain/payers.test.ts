import { describe, expect, test } from "bun:test";
import { countPayers, payersNote } from "../../src/domain/payers.ts";

describe("countPayers", () => {
  test("accounts with the same funder count as one payer", () => {
    const funders = new Map([
      ["0.0.1", "0.0.50"],
      ["0.0.2", "0.0.50"],
      ["0.0.3", "0.0.60"],
    ]);
    expect(countPayers(["0.0.1", "0.0.2", "0.0.3"], funders)).toEqual({ payers: 2, accounts: 3 });
  });

  test("an unknown funder makes the account its own payer", () => {
    expect(countPayers(["0.0.1", "0.0.2"], new Map([["0.0.1", "0.0.50"]]))).toEqual({
      payers: 2,
      accounts: 2,
    });
  });

  test("a funder that is itself a payer merges with its accounts", () => {
    const funders = new Map([["0.0.2", "0.0.1"]]);
    expect(countPayers(["0.0.1", "0.0.2"], funders)).toEqual({ payers: 1, accounts: 2 });
  });

  test("duplicates in the list and no accounts at all", () => {
    expect(countPayers(["0.0.1", "0.0.1"], new Map())).toEqual({ payers: 1, accounts: 1 });
    expect(countPayers([], new Map())).toEqual({ payers: 0, accounts: 0 });
  });
});

describe("payersNote", () => {
  test("wording follows the counts", () => {
    expect(payersNote({ payers: 0, accounts: 0 })).toBe("No outside payer yet");
    expect(payersNote({ payers: 1, accounts: 1 })).toBe("1 outside payer");
    expect(payersNote({ payers: 3, accounts: 3 })).toBe("3 outside payers");
    expect(payersNote({ payers: 1, accounts: 4 })).toBe("1 outside payer (4 accounts)");
  });
});
