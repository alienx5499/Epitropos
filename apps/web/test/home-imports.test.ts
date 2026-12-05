// Preload shared-kernel so Bun.build resolves its transitive @noble/hashes subpath inside isolated `bun test` runs.
import "@epitropos/shared-kernel";
import { expect, test } from "bun:test";

const HEAVY = [
  "@hiero-ledger/sdk",
  "@x402/hedera",
  "@x402/core",
  "@x402/fetch",
  "@neondatabase/serverless",
  "@hashgraph/",
  "@walletconnect/",
  "@reown/",
];

// A cold home page start should load viem for ENS and nothing from Hedera, x402, Neon or the
// wallet. The wallet code may only sit in a chunk loaded when a visitor presses Connect.
test("the home page module graph pulls in no Hedera, x402, Neon or wallet package", async () => {
  const out = await Bun.build({
    entrypoints: [new URL("../src/app/page.tsx", import.meta.url).pathname],
    target: "node",
    splitting: true,
    external: [
      "viem",
      "viem/*",
      "react",
      "react/*",
      "react-dom",
      "next",
      "next/*",
      ...HEAVY.map((p) => (p.endsWith("/") ? `${p}*` : p)),
    ],
  });
  expect(out.success).toBe(true);
  const entry = out.outputs.find((o) => o.kind === "entry-point");
  const code = (await entry?.text()) ?? "";
  expect(code.includes('from "viem"')).toBe(true);
  expect(HEAVY.filter((pkg) => code.includes(`"${pkg}`))).toEqual([]);
  // The wallet chunk exists, and the entry only reaches it through a dynamic import.
  const lazy = out.outputs.filter((o) => o.kind === "chunk");
  const lazyCode = (await Promise.all(lazy.map((o) => o.text()))).join("\n");
  expect(lazyCode.includes('"@hashgraph/hedera-wallet-connect/dist/lib/dapp')).toBe(true);
});
