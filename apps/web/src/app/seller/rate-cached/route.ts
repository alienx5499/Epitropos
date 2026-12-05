import { rateSeller } from "../../../server/demo-seller.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Demo seller, stale: the same real rate, honestly stamped with the time it took effect, which
// is up to an hour ago. A serverless snapshot taken "at boot" would turn fresh on every cold start.
export const GET = rateSeller((r) => ({ cents: r.cents, hbars: r.hbars, asOf: r.validFrom }));
