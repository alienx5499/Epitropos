import { listLedger } from "@epitropos/escrow";
import { after } from "next/server";
import { app, reconcileNow } from "../../../server/composition-root.ts";
import { ledgerJson } from "../../../server/ledger-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cursor = new URL(req.url).searchParams.get("cursor");
  // After the response, so a reconcile run never holds up a poll.
  after(reconcileNow);
  const { deps, builders } = app();
  return Response.json(ledgerJson(await listLedger({ store: deps.store, builders }, cursor)));
}
