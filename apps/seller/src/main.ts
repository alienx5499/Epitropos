// Demo seller: /rate-sus answers with a fresh stamp on an inflated rate. /rate answers with the live HBAR/USD rate, /rate-cached with the rate taken at
// boot, whose asOf grows older every second, /rate-silent never answers in time. Run: bun apps/seller/src/main.ts
import { rateSource } from "./rate.ts";

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate";

const fetchRate = async () => {
  const res = await fetch(MIRROR, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`mirror exchange rate: HTTP ${res.status}`);
  const body = (await res.json()) as {
    current_rate: { cent_equivalent: number; hbar_equivalent: number };
  };
  return {
    cents: BigInt(body.current_rate.cent_equivalent),
    hbars: BigInt(body.current_rate.hbar_equivalent),
  };
};

const rates = rateSource(fetchRate, () => new Date());
await rates.boot();

const server = Bun.serve({
  port: Number(process.env.PORT ?? 8787),
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/rate") return Response.json(await rates.live());
    if (path === "/rate-sus") return Response.json(await rates.sus());
    if (path === "/rate-cached") return Response.json(await rates.cached());
    // Silent: answers long after the promised 3 s, like a seller that has gone down.
    if (path === "/rate-silent") {
      await Bun.sleep(15_000);
      return Response.json({ error: "seller_unavailable" }, { status: 503 });
    }
    return new Response("not found", { status: 404 });
  },
});
console.log(`demo seller on http://localhost:${server.port}`);
