import { rateSeller } from "../../../server/demo-seller.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Demo seller, fresh: the current HBAR/USD rate from the mirror node, stamped now.
export const GET = rateSeller((r) => ({ cents: r.cents, hbars: r.hbars, asOf: new Date() }));
