import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { type HealthProbe, type Reading, timed } from "../../application/health.ts";

type Health = Pick<TachiClient, "getHealth">;

// The daemon speaks Tachi's own HTTP API, not Ethereum JSON-RPC, so its /health stands in for
// eth_chainId. Without a daemon URL and a contract the receipts are simply not deployed yet.
export class TachiProbe implements HealthProbe {
  readonly key = "receipts";
  readonly name = "Tachi receipts";

  constructor(private readonly client: Health | null) {}

  async check(): Promise<Reading> {
    const client = this.client;
    if (!client) return { light: "grey", text: "not deployed yet" };
    try {
      const { ms } = await timed(() => client.getHealth());
      return { light: "green", text: "node answering", latencyMs: ms };
    } catch {
      return { light: "yellow", text: "not answering" };
    }
  }
}

export const tachiProbe = (baseUrl: string | undefined, contract: string | undefined): TachiProbe =>
  new TachiProbe(baseUrl && contract ? new TachiClient({ baseUrl }) : null);
