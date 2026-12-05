import type { Money } from "@epitropos/shared-kernel";
import type { ChainAudit } from "../../application/ports.ts";
import type { IncomingTransfer } from "../../domain/drift.ts";
import { eachCapped, fromStamp, type MirrorNode, mirrorTxPath, sdkTxId } from "./mirror-node.ts";

const PAGE = 100;
// A day of payments at demo volume fits in a few pages; more waits for the next run.
const AUDIT_PAGES = 10;

type Leg = { account: string; amount: number };
export type MirrorCredit = {
  transaction_id: string;
  consensus_timestamp: string;
  result: string;
  transfers?: Leg[];
  token_transfers?: (Leg & { token_id: string })[];
};
type Page<K extends string, T> = { [key in K]?: T[] } & { links?: { next: string | null } };

// What the escrow gained in each asset, with the accounts that paid it; net, so a staking reward
// riding on an outgoing transfer is not a credit.
export const creditsOf = (t: MirrorCredit, escrow: string): IncomingTransfer[] => {
  if (t.result !== "SUCCESS" || t.transaction_id.startsWith(`${escrow}-`)) return [];
  const base = { txId: sdkTxId(t.transaction_id), at: fromStamp(t.consensus_timestamp) };
  const credit = (legs: readonly Leg[], asset: Money["asset"]): IncomingTransfer[] => {
    const net = legs.reduce((s, l) => (l.account === escrow ? s + BigInt(l.amount) : s), 0n);
    if (net <= 0n) return [];
    const senders = [...new Set(legs.filter((l) => l.amount < 0).map((l) => l.account))];
    return [{ ...base, senders, amount: { minor: net, asset } }];
  };
  const tokens = [...new Set((t.token_transfers ?? []).map((l) => l.token_id))];
  return [
    ...credit(t.transfers ?? [], "HBAR"),
    ...tokens.flatMap((id) =>
      credit(
        (t.token_transfers ?? []).filter((l) => l.token_id === id),
        { hts: id, decimals: 6 },
      ),
    ),
  ];
};

export class MirrorAudit implements ChainAudit {
  constructor(
    private readonly escrowAccount: string,
    private readonly mirror: MirrorNode,
  ) {}

  async incoming(q: { from: Date; until: Date }) {
    const params = new URLSearchParams({
      "account.id": this.escrowAccount,
      type: "credit",
      transactiontype: "CRYPTOTRANSFER",
      result: "success",
      order: "asc",
      limit: String(PAGE),
    });
    params.append("timestamp", `gte:${Math.floor(q.from.getTime() / 1000)}`);
    params.append("timestamp", `lte:${Math.ceil(q.until.getTime() / 1000)}`);
    const transfers: IncomingTransfer[] = [];
    let path: string | null = `/api/v1/transactions?${params}`;
    for (let page = 0; path && page < AUDIT_PAGES; page++) {
      const body: Page<"transactions", MirrorCredit> | null = await this.mirror.get(path);
      for (const t of body?.transactions ?? []) transfers.push(...creditsOf(t, this.escrowAccount));
      path = body?.links?.next ?? null;
    }
    return { transfers, truncated: path !== null };
  }

  // A schedule create and the transfer it ran share one id; the create is the escrow's own.
  async results(txIds: readonly string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    await eachCapped(txIds, async (id) => {
      const body = await this.mirror.get<{
        transactions?: { result: string; scheduled: boolean }[];
      }>(mirrorTxPath(id));
      const txs = body?.transactions ?? [];
      out.set(id, (txs.find((t) => !t.scheduled) ?? txs[0])?.result ?? null);
    });
    return out;
  }
}
