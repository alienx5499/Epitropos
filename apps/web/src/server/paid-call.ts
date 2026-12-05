import {
  capFor,
  type Escrow,
  type OpenEscrowDeps,
  openEscrow,
  type PaymentGateway,
  PaymentRejected,
  type PromiseDirectory,
  type RunCheckDeps,
  runCheck,
  type SellerGateway,
} from "@epitropos/escrow";

export type PaidCallDeps = OpenEscrowDeps &
  RunCheckDeps & {
    readonly directory: PromiseDirectory;
    readonly gateway: PaymentGateway;
    readonly seller: SellerGateway;
  };

// Slower than promised already fails the check, so waiting longer only delays the verdict.
const SELLER_GRACE_MS = 500;

// What the buyer is told: the outcome of their money, which after a passing check can still be a
// cancel by the judge, a hold or a refund.
export const verdictHeader = (e: Escrow): string => {
  if (e.state === "agent_cancelling" || e.state === "cancelled_by_agent")
    return "cancelled_by_agent";
  if (e.state === "awaiting_approval") return "held";
  if (e.state === "refunded_late" || e.state === "refunded_direct") return "refunded";
  return e.verdict?.kind ?? e.state;
};

const ms = (t: number) => (performance.now() - t).toFixed(1);

// The paid call, free of any web framework: promise from ENS, payment, then refund clock and
// seller call side by side, then the verdict.
export const paidCall = async (
  deps: PaidCallDeps,
  name: string,
  paymentHeader: string | null,
  resource: string,
): Promise<Response> => {
  const t0 = performance.now();
  const parsed = (await deps.directory.lookup([name])).get(name);
  if (!parsed?.ok) {
    const reason = parsed?.reason ?? "missing_record";
    const detail = parsed?.ok === false ? parsed.detail : "no promise";
    return Response.json({ error: "promise_invalid", reason, detail }, { status: 424 });
  }
  const p = parsed.promise;
  const ens = ms(t0);
  // A seller at its daily cap would only be held and refunded, so the call is refused before the
  // buyer is quoted or pays: no money moves and no escrow is made. Our own sellers have no cap.
  // Keyed by the promise's normalised name, the same key the payout claim reserves under.
  const cap = capFor(deps.policy, p.name);
  if (cap && (await deps.store.sellerReserved(p.name)) + p.price.minor > cap.minor) {
    return Response.json(
      { error: "seller_daily_limit", detail: "this seller has reached its daily limit; try later" },
      { status: 429, headers: { "Retry-After": "3600" } },
    );
  }
  if (!paymentHeader) {
    const r = await deps.gateway.paymentRequired(p, resource);
    return Response.json(r.body, { status: r.status, headers: r.headers });
  }

  const t1 = performance.now();
  let settled: Awaited<ReturnType<PaymentGateway["settle"]>>;
  try {
    settled = await deps.gateway.settle(p, resource, paymentHeader);
  } catch (e) {
    if (!(e instanceof PaymentRejected)) throw e;
    return Response.json({ error: "payment_rejected", reason: e.reason }, { status: 402 });
  }
  const settle = ms(t1);

  const t2 = performance.now();
  const [, answer] = await Promise.all([
    openEscrow(deps, settled, p),
    deps.seller.call(p.endpoint, p.maxLatencyMs + SELLER_GRACE_MS),
  ]);
  const parallel = ms(t2);
  const escrow = await runCheck(deps, settled.paymentId, p, answer);

  const headers = new Headers({
    "X-Epitropos-Verdict": verdictHeader(escrow),
    "X-Epitropos-Escrow": escrow.paymentId,
    "Server-Timing": `ens;dur=${ens}, settle;dur=${settle}, parallel;dur=${parallel}, total;dur=${ms(t0)}`,
  });
  const body = answer.body;
  return typeof body === "string"
    ? new Response(body, { status: 200, headers })
    : Response.json(body, { status: 200, headers });
};
