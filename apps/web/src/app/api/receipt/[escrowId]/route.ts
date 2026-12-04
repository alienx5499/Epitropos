import { tachiReceiptReader } from "@epitropos/escrow/infrastructure";
import { app } from "../../../../server/composition-root.ts";
import { verifyReceipt } from "../../../../server/receipt-verify.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ escrowId: string }> }) {
  const { escrowId } = await ctx.params;
  const { TACHI_RPC_URL: url, TACHI_RECEIPTS_ADDRESS: contract } = process.env;
  const ready = Boolean(url && contract);
  return verifyReceipt(
    {
      contract: ready ? (contract as string) : null,
      reader: tachiReceiptReader(url ?? "http://localhost", contract ?? ""),
      receiptTx: async (id) => (await app().deps.store.get(id))?.txs.receipt ?? null,
    },
    escrowId,
  );
}
