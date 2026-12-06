import { describe, expect, test } from "bun:test";
import { add, tinybar, usdc6 } from "@epitropos/shared-kernel";
import { FEE_BPS, MIN_FEE_TINYBARS, splitPayment } from "../../src/domain/fee.ts";

describe("splitPayment", () => {
  test("rate is three percent and the floor is 0.5 HBAR", () => {
    expect(FEE_BPS).toBe(300n);
    expect(MIN_FEE_TINYBARS).toBe(50_000_000n);
  });

  test("percent wins above the floor: 1000 HBAR pays 30 HBAR", () => {
    const { fee, seller } = splitPayment(tinybar(100_000_000_000n));
    expect(fee.minor).toBe(3_000_000_000n);
    expect(seller.minor).toBe(97_000_000_000n);
  });

  test("the floor wins below it: 5 HBAR pays 0.5 HBAR, not 0.15", () => {
    const { fee, seller } = splitPayment(tinybar(500_000_000n));
    expect(fee.minor).toBe(50_000_000n);
    expect(seller.minor).toBe(450_000_000n);
  });

  test("the two rules meet at 16.67 HBAR", () => {
    expect(splitPayment(tinybar(1_666_666_700n)).fee.minor).toBe(50_000_001n);
    expect(splitPayment(tinybar(1_666_666_600n)).fee.minor).toBe(50_000_000n);
  });

  test("a price under the floor gives the whole price as fee, never a negative share", () => {
    const { fee, seller } = splitPayment(tinybar(10_000_000n));
    expect(fee.minor).toBe(10_000_000n);
    expect(seller.minor).toBe(0n);
  });

  test("a token price uses the percent only, since the floor is in tinybars", () => {
    const { fee, seller } = splitPayment(usdc6("0.0.429274", 1_000_000n));
    expect(fee.minor).toBe(30_000n);
    expect(seller.minor).toBe(970_000n);
  });

  test("fee plus seller share equals the price for 1000 prices of both assets", () => {
    let seed = 12345n;
    const next = () => {
      seed = (seed * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
      return seed % 100_000_000_000n;
    };
    for (let i = 0; i < 1000; i++) {
      const n = next();
      const price = i % 2 === 0 ? tinybar(n) : usdc6("0.0.429274", n);
      const { fee, seller } = splitPayment(price);
      expect(add(fee, seller)).toEqual(price);
    }
  });
});
