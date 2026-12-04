import { expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import { FakePayoutHistory } from "@epitropos/testing";
import { sentBefore } from "../../src/application/mirror-sent.ts";
import { RECOVER_AFTER_SEC } from "../../src/application/recover-payouts.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { buyer, stored, t0 } from "../support/escrows.ts";

test("queries from creation until the wait after the last attempt and returns the match", async () => {
  const e = await stored(new MemoryEscrowStore(), 1, "cancelling");
  const history = new FakePayoutHistory();
  history.set("m", "0.0.1@5.5");
  const q = { memo: "m", to: buyer, amount: tinybar(1n) };
  const last = t0.getTime() + 1000;
  expect(await sentBefore(history, e, q, last)).toBe("0.0.1@5.5");
  expect(history.calls).toEqual([
    { ...q, from: e.createdAt, until: new Date(last + RECOVER_AFTER_SEC * 1000) },
  ]);
  expect(await sentBefore(history, e, { ...q, memo: "other" }, last)).toBeNull();
});
