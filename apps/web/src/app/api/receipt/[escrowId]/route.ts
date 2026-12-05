import { app, receiptReads } from "../../../../server/composition-root.ts";
import { verifyReceipt } from "../../../../server/receipt-verify.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ escrowId: string }> }) {
  const { escrowId } = await ctx.params;
  return verifyReceipt(
    {
      ...receiptReads(),
      receiptTx: async (id) => (await app().deps.store.get(id))?.txs.receipt ?? null,
    },
    escrowId,
  );
}
