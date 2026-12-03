import { formatUsdPerHbar } from "@epitropos/shared-kernel";
import { app } from "../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Demo seller, fresh: the current HBAR/USD rate from the mirror node, stamped now.
export async function GET() {
  const r = await app().mirror.exchangeRate();
  return Response.json({
    hbarUsd: formatUsdPerHbar(r.cents, r.hbars),
    asOf: new Date().toISOString(),
  });
}
