import { describe, expect, test } from "bun:test";
// Relative on purpose: a package dependency would break installing the SDK outside the repo.
import * as kernel from "../../shared-kernel/src/index.ts";
import { ENDPOINT_KEY, ESCROW_ENS_NAME } from "../src/endpoint.ts";
import { hashscanTx } from "../src/protected-fetch.ts";

// The SDK copies these so it installs without the workspace; they must never drift.
describe("SDK copies of shared-kernel values", () => {
  test("escrow ENS name", () => expect(ESCROW_ENS_NAME).toBe(kernel.ESCROW_ENS_NAME));
  test("ENS endpoint key", () => expect(ENDPOINT_KEY).toBe(kernel.ENDPOINT_KEY));
  test.each(["0.0.9185802@1796218621.641600380", "1796218621.641600380"])(
    "hashscan link %s",
    (id) => expect(hashscanTx(id)).toBe(kernel.hashscanTx(id)),
  );
});
