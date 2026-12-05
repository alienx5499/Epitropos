import { describe, expect, test } from "bun:test";
import { countPayers, payersNote } from "../../src/domain/payers.ts";

describe("countPayers", () => {
  test("accounts with the same funder count as one payer", () => {
    const funders = new Map([
      ["0.0.1", "0.0.50"],
      ["0.0.2", "0.0.50"],
      ["0.0.3", "0.0.60"],
    ]);
    expect(countPayers(["0.0.1", "0.0.2", "0.0.3"], funders)).toEqual({
      payers: 2,
      accounts: 3,
      unverified: 0,
    });
  });

  test("an account with no known creation is unverified, not an outside payer", () => {
    expect(countPayers(["0.0.1", "0.0.2"], new Map([["0.0.1", "0.0.50"]]))).toEqual({
      payers: 1,
      accounts: 2,
      unverified: 1,
    });
  });

  test("duplicates in the list and no accounts at all", () => {
    const one = new Map([["0.0.1", "0.0.9"]]);
    expect(countPayers(["0.0.1", "0.0.1"], one)).toEqual({ payers: 1, accounts: 1, unverified: 0 });
    expect(countPayers([], new Map())).toEqual({ payers: 0, accounts: 0, unverified: 0 });
  });
});

describe("payersNote", () => {
  test("wording follows the counts", () => {
    expect(payersNote({ payers: 0, accounts: 0, unverified: 0 })).toBe("No outside payer yet");
    expect(payersNote({ payers: 1, accounts: 1, unverified: 0 })).toBe("1 outside payer");
    expect(payersNote({ payers: 3, accounts: 3, unverified: 0 })).toBe("3 outside payers");
    expect(payersNote({ payers: 1, accounts: 4, unverified: 0 })).toBe(
      "1 outside payer (4 accounts)",
    );
    expect(payersNote({ payers: 2, accounts: 13, unverified: 1 })).toBe(
      "2 outside payers (13 accounts, 1 unverified)",
    );
    expect(payersNote({ payers: 0, accounts: 2, unverified: 2 })).toBe(
      "0 outside payers (2 accounts, 2 unverified)",
    );
  });
});
