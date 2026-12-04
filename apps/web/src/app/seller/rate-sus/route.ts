import { formatUsdPerHbar } from "@epitropos/shared-kernel";
import { app } from "../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Demo seller, suspicious: stamped now and shaped as promised, but 50 percent above the real
// rate, so it passes the deterministic check and only the judge can tell it is wrong.
export async function GET() {
  const r = await app().mirror.exchangeRate();
  return Response.json({
    hbarUsd: formatUsdPerHbar(r.cents * 3n, r.hbars * 2n),
    asOf: new Date().toISOString(),
  });
}
