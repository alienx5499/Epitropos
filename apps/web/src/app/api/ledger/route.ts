import { DEFAULT_PAGE_SIZE, parseLedgerPos } from "@epitropos/escrow";
import { after } from "next/server";
import { LEDGER_CACHE } from "../../../server/cache-headers.ts";
import { reconcileThenSettle } from "../../../server/composition-root.ts";
import { ledgerByCursor } from "../../../server/ledger-data.ts";
import { ledgerJson } from "../../../server/ledger-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const pos = parseLedgerPos({ cursor: q.get("cursor"), prev: q.get("prev"), size: q.get("size") });
  // After the response, so a reconcile run never holds up a poll.
  after(reconcileThenSettle);
  // Keyed by cursor and size, never by page number: agents walk the exact keyset cursors.
  const page = await ledgerByCursor(pos.cursor, pos.size ?? DEFAULT_PAGE_SIZE);
  return Response.json(ledgerJson(page, pos), { headers: { "Cache-Control": LEDGER_CACHE } });
}
