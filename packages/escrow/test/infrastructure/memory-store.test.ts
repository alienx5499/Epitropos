import { describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import { amend } from "../../src/domain/escrow.ts";
import { SELLER_CAP_WINDOW_HOURS } from "../../src/domain/policy.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { escrowFor, escrowStoreContract } from "../support/store-contract.ts";

escrowStoreContract("memory", () => new MemoryEscrowStore());

describe("seller cap window", () => {
  test("a seller at the cap is paid again once its window is over", async () => {
    let now = 0;
    const store = new MemoryEscrowStore(() => now);
    // Room for two of the 5 HBAR test payments.
    const cap = tinybar(1_000_000_000n);
    const claim = async (n: number) => {
      const e = escrowFor(n);
      await store.insertIfAbsent(e);
      return store.saveWithinSellerCap(amend(e, { costed: true }), 0, cap);
    };
    expect(await claim(1)).toBe(true);
    expect(await claim(2)).toBe(true);
    expect(await store.sellerReserved("rates.epitropos.eth")).toBe(1_000_000_000n);
    now += (SELLER_CAP_WINDOW_HOURS - 1) * 3_600_000;
    expect(await claim(3)).toBe(false);
    now += 3_600_000;
    expect(await store.sellerReserved("rates.epitropos.eth")).toBe(0n);
    expect(await claim(4)).toBe(true);
  });
});
