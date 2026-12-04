import { after } from "next/server";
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
  return paidCall(app().deps, decodeURIComponent(name), header, req.url);
}
