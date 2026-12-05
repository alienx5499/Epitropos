import { after } from "next/server";
import { NO_STORE, withCache } from "../../../../server/cache-headers.ts";
import { app, reputationSettled } from "../../../../server/composition-root.ts";
import { paidCall } from "../../../../server/paid-call.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Settle, schedule, judge, delete and pay are each a Hedera round trip of a few seconds.
export const maxDuration = 60;

export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  after(reputationSettled);
  const header = req.headers.get("PAYMENT-SIGNATURE") ?? req.headers.get("X-PAYMENT");
  // 402 quotes and paid answers belong to one buyer; no cache may keep or share them.
  return withCache(await paidCall(app().deps, decodeURIComponent(name), header, req.url), NO_STORE);
}
