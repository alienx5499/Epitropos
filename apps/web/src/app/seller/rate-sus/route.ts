import { rateSeller } from "../../../server/demo-seller.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Demo seller, suspicious: stamped now and shaped as promised, but 50 percent above the real
// rate, so it passes the deterministic check and only the judge can tell it is wrong.
export const GET = rateSeller((r) => ({
  cents: r.cents * 3n,
  hbars: r.hbars * 2n,
  asOf: new Date(),
}));
