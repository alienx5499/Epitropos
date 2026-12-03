import { formatUsdPerHbar } from "@epitropos/shared-kernel";
import { app } from "../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Demo seller, stale: the same real rate, honestly stamped with the time it took effect, which
// is up to an hour ago. A serverless snapshot taken "at boot" would turn fresh on every cold start.
export async function GET() {
  const r = await app().mirror.exchangeRate();
  return Response.json({
    hbarUsd: formatUsdPerHbar(r.cents, r.hbars),
    asOf: r.validFrom.toISOString(),
  });
}
