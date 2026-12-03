import { afterAll, describe, expect, test } from "bun:test";
import {
  isPublicAddress,
  SellerClient,
  type Transport,
} from "../../src/infrastructure/seller/seller-client.ts";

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

// The local demo seller path: plain http to localhost, allowed only when asked for.
const url = (path: string) => new URL(`http://localhost:${server.port}${path}`);
const client = new SellerClient({ allowLocal: true });

describe("SellerClient on the local demo path", () => {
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
    const r = await client.call(new URL("http://localhost:1/x"), 500);
    expect(r.status).toBe(0);
  });
});

describe("isPublicAddress", () => {
  const blocked = [
    "127.0.0.1",
    "127.255.255.254",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "100.127.255.255",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "febf::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "ff02::1",
  ];
  for (const ip of blocked) {
    test(`${ip} is not public`, () => expect(isPublicAddress(ip)).toBe(false));
  }

  for (const ip of ["93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700::6810:84e5"]) {
    test(`${ip} is public`, () => expect(isPublicAddress(ip)).toBe(true));
  }

  test("text that is not an address is not public", () => {
    expect(isPublicAddress("example.com")).toBe(false);
  });
});

describe("SellerClient on the public path", () => {
  const publicIp = "93.184.216.34";
  const setup = (addrs: string[], answer = { status: 200, text: '{"ok":true}' }) => {
    const sent: Parameters<Transport>[0][] = [];
    const lookups: string[] = [];
    const client = new SellerClient({
      resolve: async (host) => {
        lookups.push(host);
        return addrs;
      },
      transport: async (req) => {
        sent.push(req);
        return answer;
      },
    });
    return { client, sent, lookups };
  };

  test("a public https host is called on its pinned address with the original host name", async () => {
    const { client, sent } = setup([publicIp]);
    const r = await client.call(new URL("https://rates.example/rate?x=1"), 2500);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.ip).toBe(publicIp);
    expect(sent[0]?.url.hostname).toBe("rates.example");
    expect(sent[0]?.url.pathname).toBe("/rate");
  });

  test("a host with any private address among its answers is refused without connecting", async () => {
    const { client, sent } = setup([publicIp, "10.0.0.5"]);
    const r = await client.call(new URL("https://rates.example/rate"), 2500);
    expect(r).toMatchObject({ status: 0, timedOut: false });
    expect(sent).toHaveLength(0);
  });

  for (const ip of ["127.0.0.1", "169.254.169.254", "192.168.0.10", "::1", "fd00::1", "fe80::2"]) {
    test(`a host resolving to ${ip} is refused`, async () => {
      const { client, sent } = setup([ip]);
      expect((await client.call(new URL("https://rates.example/rate"), 2500)).status).toBe(0);
      expect(sent).toHaveLength(0);
    });
  }

  test("an IP literal host is refused before any lookup", async () => {
    const { client, sent, lookups } = setup([publicIp]);
    for (const u of ["https://93.184.216.34/rate", "https://[2606:4700::1]/rate"]) {
      expect((await client.call(new URL(u), 2500)).status).toBe(0);
    }
    expect(lookups).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  test("only port 443 is allowed", async () => {
    const { client, sent } = setup([publicIp]);
    expect((await client.call(new URL("https://rates.example:8443/rate"), 2500)).status).toBe(0);
    expect(sent).toHaveLength(0);
  });

  test("plain http to a public host is refused", async () => {
    const { client, sent } = setup([publicIp]);
    expect((await client.call(new URL("http://rates.example/rate"), 2500)).status).toBe(0);
    expect(sent).toHaveLength(0);
  });

  test("localhost over http is refused when local endpoints are not allowed", async () => {
    const { client, sent } = setup(["127.0.0.1"]);
    expect((await client.call(new URL("http://localhost:8787/rate"), 2500)).status).toBe(0);
    expect(sent).toHaveLength(0);
  });

  test("a redirect is not followed and comes back as its 3xx status, a failed check", async () => {
    const { client, sent } = setup([publicIp], { status: 302, text: "" });
    const r = await client.call(new URL("https://rates.example/rate"), 2500);
    expect(r.status).toBe(302);
    expect(sent).toHaveLength(1);
  });

  test("a host that does not resolve is a failed call", async () => {
    const { client } = setup([]);
    expect((await client.call(new URL("https://nowhere.example/rate"), 2500)).status).toBe(0);
  });
});
