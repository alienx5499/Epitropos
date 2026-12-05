import { listLedger, parseLedgerPos } from "@epitropos/escrow";
import { after } from "next/server";
import { LEDGER_CACHE } from "../../../server/cache-headers.ts";
import { app, reconcileThenSettle } from "../../../server/composition-root.ts";
import { ledgerJson } from "../../../server/ledger-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const pos = parseLedgerPos({ cursor: q.get("cursor"), prev: q.get("prev"), size: q.get("size") });
  // After the response, so a reconcile run never holds up a poll.
  after(reconcileThenSettle);
  const { deps, builders } = app();
  const page = await listLedger({ store: deps.store, builders }, pos.cursor, pos.size);
  return Response.json(ledgerJson(page, pos), { headers: { "Cache-Control": LEDGER_CACHE } });
}
