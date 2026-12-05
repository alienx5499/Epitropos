export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// How long the silent seller keeps the caller waiting: well past the 3 s its promise allows.
const HANG_MS = 15_000;

// Demo seller, silent: takes the payment's call and never answers in time, like a seller that has
// gone down. Epitropos gives up at the promised latency and the scheduled refund brings the money home.
export async function GET() {
  await new Promise((r) => setTimeout(r, HANG_MS));
  return Response.json({ error: "seller_unavailable" }, { status: 503 });
}
