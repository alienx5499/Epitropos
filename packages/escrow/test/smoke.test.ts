import { expect, test } from "bun:test";
import { FEE_BPS } from "@epitropos/escrow";

test("fee rate is three percent in basis points", () => {
  expect(FEE_BPS).toBe(300n);
});
