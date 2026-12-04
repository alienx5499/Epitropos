import {
  type EscrowStore,
  type EscrowView,
  getEscrow,
  listLedger,
  type PromiseDirectory,
  type SellerPromise,
} from "@epitropos/escrow";
import {
  hashscanSchedule,
  hashscanTx,
  type PaymentId,
  parsePaymentId,
  tachiscanTx,
} from "@epitropos/shared-kernel";
import { ledgerJson } from "./ledger-view.ts";
import { priceText, promiseTerms } from "./promise-terms.ts";

// The read-only agent tools, free of the MCP SDK so they are tested with plain fakes.
export type McpToolDeps = {
  readonly directory: PromiseDirectory;
  readonly store: EscrowStore;
  readonly builders: ReadonlySet<string>;
  readonly receiptContract: string | null;
  // Origin of this deployment, where /api/call/<name> takes the x402 payment.
  readonly origin: string;
};

export type ToolResult = { readonly ok: boolean; readonly data: Record<string, unknown> };

const MAX_OUTSIDE_PAYERS = 20;

const asset = (p: SellerPromise) => (p.price.asset === "HBAR" ? "HBAR" : p.price.asset.hts);

// The promise detail is the parser's fixed text; the resolver never puts RPC errors in it.
const lookup = async (
  deps: McpToolDeps,
  name: string,
): Promise<{ ok: true; p: SellerPromise } | { ok: false; res: ToolResult }> => {
  const parsed = (await deps.directory.lookup([name])).get(name);
  if (parsed?.ok) return { ok: true, p: parsed.promise };
  return {
    ok: false,
    res: {
      ok: false,
      data: {
        error: "promise_invalid",
        reason: parsed?.reason ?? "missing_record",
        detail: parsed?.ok === false ? parsed.detail : "no promise",
      },
    },
  };
};

export const readPromise = async (deps: McpToolDeps, name: string): Promise<ToolResult> => {
  const r = await lookup(deps, name);
  if (!r.ok) return r.res;
  const p = r.p;
  return {
    ok: true,
    data: {
      name: p.name,
      endpoint: p.endpoint.toString(),
      payTo: p.payTo,
      price: p.price.minor.toString(),
      asset: asset(p),
      fields: p.fields,
      freshField: p.freshField,
      maxAgeSec: p.maxAgeSec,
      maxLatencyMs: p.maxLatencyMs,
      refundAfterSec: p.refundAfterSec,
      terms: Object.fromEntries(promiseTerms(p)),
    },
  };
};

export const quoteCall = async (deps: McpToolDeps, seller: string): Promise<ToolResult> => {
  const r = await lookup(deps, seller);
  if (!r.ok) return r.res;
  const p = r.p;
  return {
    ok: true,
    data: {
      seller: p.name,
      price: p.price.minor.toString(),
      priceText: priceText(p.price),
      asset: asset(p),
      refundAfterSec: p.refundAfterSec,
      payUrl: `${deps.origin}/api/call/${encodeURIComponent(p.name)}`,
      note: "GET payUrl with your own x402 client: it answers 402 with the payment terms, and your client signs and pays; this tool moves no money.",
    },
  };
};

const links = (v: EscrowView) => ({
  txs: Object.fromEntries(
    Object.entries(v.txs)
      .filter(([kind, tx]) => kind !== "receipt" && tx)
      .map(([kind, tx]) => [kind, hashscanTx(tx as string)]),
  ),
  schedule: v.scheduleId ? hashscanSchedule(v.scheduleId) : null,
  receipt: v.receipt?.status === "written" && v.receipt.tx ? tachiscanTx(v.receipt.tx) : null,
});

export const getEscrowTool = async (deps: McpToolDeps, id: string): Promise<ToolResult> => {
  let paymentId: PaymentId;
  try {
    paymentId = parsePaymentId(id);
  } catch {
    return { ok: false, data: { error: "bad_id", detail: "expected a Hedera transaction id" } };
  }
  const view = await getEscrow(
    { store: deps.store, receiptContract: deps.receiptContract },
    paymentId,
  );
  if (!view) return { ok: false, data: { error: "unknown_escrow" } };
  return { ok: true, data: { ...view, links: links(view) } };
};

export const ledgerTotals = async (deps: McpToolDeps): Promise<ToolResult> => {
  const { totals } = ledgerJson(
    await listLedger({ store: deps.store, builders: deps.builders }, null),
  );
  return {
    ok: true,
    data: {
      unit: "tinybar (100000000 tinybar = 1 HBAR)",
      income: totals.allIncome,
      costs: totals.costs,
      inferenceCosts: totals.inferenceCosts,
      net: totals.net,
      outsideIncome: totals.outsideIncome,
      outsidePayers: totals.outsidePayers.slice(0, MAX_OUTSIDE_PAYERS),
      outsidePayerCount: totals.outsidePayers.length,
    },
  };
};
