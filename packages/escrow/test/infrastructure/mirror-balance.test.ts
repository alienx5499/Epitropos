import { describe, expect, test } from "bun:test";
import { MirrorNode } from "../../src/infrastructure/hedera/mirror-node.ts";

const mirrorWith = (status: number, body: unknown, seen: string[] = []) =>
  new MirrorNode("0.0.11640687", (async (url: string) => {
    seen.push(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch);

describe("MirrorNode.hbar", () => {
  test("reads the escrow balance from the mirror account endpoint", async () => {
    const seen: string[] = [];
    const m = mirrorWith(200, { balance: { balance: 104083670105 } }, seen);
    expect((await m.hbar()).minor).toBe(104083670105n);
    expect(seen[0]).toBe("https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.11640687");
  });

  test("an unknown account or missing balance is a transient error, never zero", async () => {
    await expect(mirrorWith(404, {}).hbar()).rejects.toThrow("no balance");
    await expect(mirrorWith(200, {}).hbar()).rejects.toThrow("no balance");
  });
});
