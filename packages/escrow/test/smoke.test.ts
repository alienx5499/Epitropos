import { expect, test } from "bun:test";
import { FEE_BPS } from "@epitropos/escrow";

test("fee rate is two percent in basis points", () => {
  expect(FEE_BPS).toBe(200n);
});
