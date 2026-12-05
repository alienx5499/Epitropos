import { getEscrow } from "@epitropos/escrow";
import { parsePaymentId } from "@epitropos/shared-kernel";
import { after } from "next/server";
import { escrowCache, NO_STORE } from "../../../../server/cache-headers.ts";
import { app, reconcileThenSettle } from "../../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let paymentId: ReturnType<typeof parsePaymentId>;
  try {
    paymentId = parsePaymentId(decodeURIComponent(id));
  } catch {
    return Response.json(
      { error: "bad_id" },
      { status: 400, headers: { "Cache-Control": NO_STORE } },
    );
  }
  // After the response, so a reconcile run never holds up a poll.
  after(reconcileThenSettle);
  const { deps, receipts } = app();
  const view = await getEscrow(
    { store: deps.store, receiptContract: receipts?.contract ?? null },
    paymentId,
  );
  return view
    ? Response.json(view, { headers: { "Cache-Control": escrowCache(view) } })
    : Response.json(
        { error: "unknown_escrow" },
        { status: 404, headers: { "Cache-Control": NO_STORE } },
      );
}
