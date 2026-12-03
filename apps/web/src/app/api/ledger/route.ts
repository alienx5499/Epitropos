import { listLedger } from "@epitropos/escrow";
import { app, reconcileNow } from "../../../server/composition-root.ts";
import { ledgerJson } from "../../../server/ledger-view.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cursor = new URL(req.url).searchParams.get("cursor");
  await reconcileNow();
  const { deps, builders } = app();
  return Response.json(ledgerJson(await listLedger({ store: deps.store, builders }, cursor)));
}
