import { CallFailedError, EndpointNotFoundError, type ProtectedResult } from "@epitropos/sdk";

export type BuyDeps = {
  readonly protectedFetch: (seller: string) => Promise<ProtectedResult>;
  readonly print: (line: string) => void;
};

// Pays through the escrow, which is found by its ENS record unless told where it is, and reports.
export const buy = async (deps: BuyDeps, seller: string): Promise<number> => {
  let r: ProtectedResult;
  try {
    r = await deps.protectedFetch(seller);
  } catch (e) {
    if (e instanceof EndpointNotFoundError) {
      deps.print("epitropos.eth has no agent-endpoint[web] record; pass --via <url>");
      return 1;
    }
    if (e instanceof CallFailedError) {
      deps.print(`call failed: HTTP ${e.status} ${e.body}`);
      return 1;
    }
    throw e;
  }
  deps.print(`${r.verdict.toUpperCase()}  ${seller}`);
  deps.print(`escrow   ${r.escrowId}`);
  deps.print(`payment  ${r.paymentTx}`);
  if (r.refundNote) deps.print(r.refundNote);
  deps.print(`answer   ${r.answer}`);
  return 0;
};
