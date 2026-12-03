import { hashscanTx } from "@epitropos/shared-kernel";

export type BuyDeps = {
  readonly fetchPaid: (url: string) => Promise<Response>;
  readonly readEndpoint: () => Promise<string | null>;
  readonly print: (line: string) => void;
};

// Finds the escrow through its ENS record unless told where it is, pays, and reports.
export const buy = async (deps: BuyDeps, seller: string, via?: string): Promise<number> => {
  const base = via ?? (await deps.readEndpoint());
  if (!base) {
    deps.print("epitropos.eth has no agent-endpoint[web] record; pass --via <url>");
    return 1;
  }
  const res = await deps.fetchPaid(`${base}${encodeURIComponent(seller)}`);
  if (res.status !== 200) {
    deps.print(`call failed: HTTP ${res.status} ${await res.text()}`);
    return 1;
  }
  const verdict = res.headers.get("X-Epitropos-Verdict") ?? "unknown";
  const escrow = res.headers.get("X-Epitropos-Escrow") ?? "";
  deps.print(`${verdict.toUpperCase()}  ${seller}`);
  deps.print(`escrow   ${escrow}`);
  deps.print(`payment  ${hashscanTx(escrow)}`);
  if (verdict === "fail")
    deps.print("the scheduled refund returns your payment by itself at expiry");
  deps.print(`answer   ${await res.text()}`);
  return 0;
};
