import { after } from "next/server";
import { app, cronAuthorized, reputationSettled } from "../../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A run reads up to ten mirror pages and may run recovery steps after.
export const maxDuration = 60;

// Vercel Cron sends Authorization: Bearer <CRON_SECRET>; anything else is turned away before the
// app is even built.
export async function GET(req: Request) {
  if (!cronAuthorized(req.headers.get("authorization"))) {
    return new Response("unauthorized", { status: 401 });
  }
  const report = await app().audit.run();
  // Healing can finish escrows, which queues ENS reputation writes.
  after(reputationSettled);
  return Response.json({
    at: report.at,
    differences: report.differences.length,
    healed: report.healed,
  });
}
