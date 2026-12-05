import { describe, expect, test } from "bun:test";
import { accountCreatedPath, funderFrom } from "../../src/infrastructure/hedera/mirror-funders.ts";

describe("account funders", () => {
  test("reads the account record without its transaction list", () => {
    expect(accountCreatedPath("0.0.11727131")).toBe(
      "/api/v1/accounts/0.0.11727131?transactions=false",
    );
  });

  test("the funder is the payer of the transaction that created the account", () => {
    const txs = [
      { transaction_id: "0.0.9-1796380000-1", entity_id: "0.0.555" },
      { transaction_id: "0.0.11715726-1796380528-452810608", entity_id: "0.0.11727131" },
    ];
    expect(funderFrom("0.0.11727131", txs)).toBe("0.0.11715726");
    expect(funderFrom("0.0.1", txs)).toBeNull();
  });
});
