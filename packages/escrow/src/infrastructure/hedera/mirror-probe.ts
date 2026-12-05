import type { Clock } from "@epitropos/shared-kernel";
import { type HealthProbe, type Reading, timed } from "../../application/health.ts";
import type { MirrorNode } from "./mirror-node.ts";
import { fromStamp } from "./mirror-query.ts";

// Hedera testnet reaches consensus every few seconds, so minutes of silence mean the mirror lags.
const LAG_MS = 2 * 60_000;

const span = (ms: number): string =>
  ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`;

export class MirrorProbe implements HealthProbe {
  readonly key = "hedera";
  readonly name = "Hedera testnet";

  constructor(
    private readonly mirror: Pick<MirrorNode, "get">,
    private readonly clock: Clock,
  ) {}

  async check(): Promise<Reading> {
    try {
      const { value, ms } = await timed(() =>
        this.mirror.get<{ transactions?: { consensus_timestamp: string }[] }>(
          "/api/v1/transactions?limit=1&order=desc",
        ),
      );
      const stamp = value?.transactions?.[0]?.consensus_timestamp;
      if (!stamp)
        return { light: "yellow", text: "mirror node has no transactions", latencyMs: ms };
      const age = this.clock.now().getTime() - fromStamp(stamp).getTime();
      return age > LAG_MS
        ? { light: "yellow", text: `mirror node is ${span(age)} behind`, latencyMs: ms }
        : {
            light: "green",
            text: `mirror node reachable, last consensus ${span(age)} ago`,
            latencyMs: ms,
          };
    } catch {
      return { light: "red", text: "mirror node unreachable" };
    }
  }
}
