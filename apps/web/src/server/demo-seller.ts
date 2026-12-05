import { formatUsdPerHbar } from "@epitropos/shared-kernel";
import { app } from "./composition-root.ts";

type Rate = { cents: bigint; hbars: bigint; validFrom: Date };
type Quoted = { cents: bigint; hbars: bigint; asOf: Date };

// One demo seller route: the real mirror rate, priced and stamped the way that seller behaves.
export const rateSeller = (quote: (r: Rate) => Quoted) => async () => {
  const q = quote(await app().mirror.exchangeRate());
  return Response.json({ hbarUsd: formatUsdPerHbar(q.cents, q.hbars), asOf: q.asOf.toISOString() });
};
