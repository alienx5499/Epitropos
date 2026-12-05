import { describe, expect, test } from "bun:test";
import { viemTextReader } from "../src/ens-text.ts";

describe("viemTextReader", () => {
  test("a failing RPC is asked once per call, not retried", async () => {
    let hits = 0;
    const srv = Bun.serve({
      port: 0,
      fetch: () => {
        hits++;
        return new Response("down", { status: 503 });
      },
    });
    try {
      const read = viemTextReader(`http://127.0.0.1:${srv.port}`);
      await expect(read("rates.epitropos.eth", "agent-context")).rejects.toThrow();
      expect(hits).toBe(1);
    } finally {
      srv.stop(true);
    }
  });
});
