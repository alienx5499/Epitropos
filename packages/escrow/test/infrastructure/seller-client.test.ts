import { afterAll, describe, expect, test } from "bun:test";
import { SellerClient } from "../../src/infrastructure/seller/seller-client.ts";

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/ok") return Response.json({ hbarUsd: "0.2841", asOf: "2026-12-05T09:00:00Z" });
    if (path === "/slow") {
      await new Promise((r) => setTimeout(r, 3000));
      return Response.json({ late: true });
    }
    if (path === "/boom") return new Response("oops", { status: 500 });
    return new Response("plain text", { headers: { "content-type": "text/plain" } });
  },
});
afterAll(() => server.stop(true));

const url = (path: string) => new URL(`http://127.0.0.1:${server.port}${path}`);
const client = new SellerClient();

describe("SellerClient", () => {
  test("a 200 JSON answer is parsed and timed", async () => {
    const r = await client.call(url("/ok"), 2500);
    expect(r.status).toBe(200);
    expect(r.timedOut).toBe(false);
    expect(r.body).toEqual({ hbarUsd: "0.2841", asOf: "2026-12-05T09:00:00Z" });
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(r.latencyMs).toBeLessThan(1000);
  });

  test("a seller slower than the timeout is aborted and marked timedOut", async () => {
    const t = performance.now();
    const r = await client.call(url("/slow"), 2500);
    expect(r.timedOut).toBe(true);
    expect(performance.now() - t).toBeLessThan(2700);
  });

  test("a 500 is returned as a status, never thrown", async () => {
    const r = await client.call(url("/boom"), 2500);
    expect(r.status).toBe(500);
    expect(r.timedOut).toBe(false);
  });

  test("a non-JSON body comes back as the raw string", async () => {
    expect((await client.call(url("/text"), 2500)).body).toBe("plain text");
  });

  test("a refused connection is a failed call, not a throw", async () => {
    const r = await client.call(new URL("http://127.0.0.1:1/x"), 500);
    expect(r.status).toBe(0);
  });
});
