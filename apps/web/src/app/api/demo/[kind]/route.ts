import { after } from "next/server";
import { app, reputationSettled } from "../../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Settle, schedule, judge, delete and pay are each a Hedera round trip of a few seconds.
export const maxDuration = 60;

export async function POST(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const run = app().runDemo(kind);
  if (run === "unknown") return Response.json({ error: "unknown_demo" }, { status: 404 });
  if (run === "limited") return Response.json({ error: "demo_hourly_limit" }, { status: 429 });
  after(reputationSettled);
  const result = await run;
  return Response.json(result, { status: result.status === 200 ? 200 : 502 });
}
