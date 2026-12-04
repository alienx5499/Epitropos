import { expect, test } from "bun:test";

const HEAVY = ["@hiero-ledger/sdk", "@x402/hedera", "@x402/core", "@neondatabase/serverless"];

// A cold home page start should load viem for ENS and nothing from Hedera, x402 or Neon.
test("the home page module graph pulls in no Hedera, x402 or Neon package", async () => {
  const out = await Bun.build({
    entrypoints: [new URL("../src/app/page.tsx", import.meta.url).pathname],
    target: "node",
    external: ["viem", "viem/*", "react", "react/*", "react-dom", "next", "next/*", ...HEAVY],
  });
  expect(out.success).toBe(true);
  const code = (await out.outputs[0]?.text()) ?? "";
  expect(code.includes('from "viem"')).toBe(true);
  expect(HEAVY.filter((pkg) => code.includes(`"${pkg}`))).toEqual([]);
});
