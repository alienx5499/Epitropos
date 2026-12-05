import { type HealthProbe, type Reading, timed } from "../../application/health.ts";
import type { PromiseRead } from "./ens-resolver.ts";

// Reads one real promise through the same directory the pages use. The directory is built on
// first use, so a missing RPC setting shows as yellow here instead of failing the page.
export class EnsProbe implements HealthProbe {
  readonly key = "ens";
  readonly name = "ENS on Sepolia";

  constructor(
    private readonly directory: () => { display(name: string): Promise<PromiseRead> },
    private readonly seller: string,
  ) {}

  async check(): Promise<Reading> {
    try {
      const { value: read, ms } = await timed(() => this.directory().display(this.seller));
      if (read.stale || !read.readAt) {
        return { light: "yellow", text: "serving an older read", latencyMs: ms };
      }
      return read.value.ok
        ? { light: "green", text: "promise record read", latencyMs: ms }
        : {
            light: "yellow",
            text: "answering, but the promise record is unreadable",
            latencyMs: ms,
          };
    } catch {
      return { light: "yellow", text: "not answering" };
    }
  }
}
