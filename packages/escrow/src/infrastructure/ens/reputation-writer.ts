import { safeErrorText } from "@epitropos/shared-kernel";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  type Hex,
  http,
  parseAbi,
  toHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { StaleWrite } from "../../application/errors.ts";
import type { ReputationStore, ReputationWriter } from "../../application/reputation-writer.ts";
import {
  applyVerdict,
  DEFAULT_PRUNE_RULE,
  decodeReputation,
  emptyReputation,
  encodeReputation,
  type PruneRule,
  REPUTATION_KEY,
  type ReputationVerdict,
  type SellerReputation,
} from "../../domain/reputation.ts";
import type { TextReader } from "./ens-resolver.ts";

export type TextWriter = (name: string, key: string, value: string) => Promise<void>;

const STORE_RETRIES = 5;

// The store holds the authoritative reputation and is updated at once, so a failing seller stops
// being quoted without waiting for a transaction. The ENS record is a public mirror: writes to it
// run one at a time and coalesce, so a burst of verdicts for one seller costs one transaction
// carrying the latest state.
export class EnsReputationWriter implements ReputationWriter {
  private readonly dirty = new Map<string, SellerReputation>();
  private running = false;
  private idle: Promise<void> = Promise.resolve();
  private storeTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: ReputationStore,
    private readonly read: TextReader,
    private readonly write: TextWriter,
    private readonly rule: PruneRule = DEFAULT_PRUNE_RULE,
    private readonly log: (line: string) => void = console.warn,
  ) {}

  // Resolves once the store holds the verdict; the ENS mirror follows in the background, so a
  // payout never waits on a transaction. Never rejects.
  async record(seller: string, verdict: ReputationVerdict, at: Date): Promise<void> {
    try {
      const name = normalize(seller);
      // One store update at a time in this process, so verdicts arriving together do not spend
      // their retries racing each other; the version check still guards other processes.
      const run = this.storeTail.then(() => this.updateStore(name, verdict, at));
      this.storeTail = run.then(
        () => undefined,
        () => undefined,
      );
      this.dirty.set(name, await run);
      this.kick();
    } catch (e) {
      this.log(`reputation update for ${seller} failed: ${safeErrorText(e)}`);
    }
  }

  // Resolves when every mirror write queued so far has finished; a serverless host passes this
  // to its keep-alive hook, and tests await it.
  settled(): Promise<void> {
    return this.idle;
  }

  private async updateStore(
    name: string,
    verdict: ReputationVerdict,
    at: Date,
  ): Promise<SellerReputation> {
    for (let attempt = 0; attempt < STORE_RETRIES; attempt++) {
      const hit = (await this.store.reputations([name])).get(name);
      const base = hit?.rep ?? (await this.seed(name, at));
      const next = applyVerdict(base, verdict, at, this.rule);
      try {
        await this.store.saveReputation(name, next, hit?.version ?? 0);
        return next;
      } catch (e) {
        if (!(e instanceof StaleWrite)) throw e;
      }
    }
    throw new Error("reputation changed under every retry");
  }

  // First verdict for a seller the store has not seen: carry over a valid ENS record, if any.
  // An unreadable one is not copied; the mirror is rebuilt from the store afterwards.
  private async seed(name: string, at: Date): Promise<SellerReputation> {
    try {
      const raw = await this.read(name, REPUTATION_KEY);
      return (raw ? decodeReputation(raw, at, this.rule) : null) ?? emptyReputation();
    } catch {
      return emptyReputation();
    }
  }

  private kick(): void {
    if (this.running) return;
    this.running = true;
    this.idle = this.drain();
  }

  // No await between the last emptiness check and `running = false`, so a record arriving now
  // either lands before the check or starts a new drain.
  private async drain(): Promise<void> {
    try {
      while (this.dirty.size > 0) {
        const [name, rep] = this.dirty.entries().next().value as [string, SellerReputation];
        this.dirty.delete(name);
        try {
          await this.write(name, REPUTATION_KEY, encodeReputation(rep));
        } catch (e) {
          this.log(`reputation mirror for ${name} failed: ${safeErrorText(e)}`);
        }
      }
    } finally {
      this.running = false;
    }
  }
}

const setTextAbi = parseAbi(["function setText(bytes name, string key, string value)"]);

// Signs with the agent key, which holds the setText role for the reputation key only. The
// resolver is looked up fresh each time: ENSv2 resolvers can change under a name.
export const viemTextWriter = (rpcUrl: string, privateKey: Hex): TextWriter => {
  const transport = http(rpcUrl, { timeout: 20_000, retryCount: 0 });
  const pub = createPublicClient({ chain: sepolia, transport });
  // viem's own error can echo the key, so it is replaced.
  const account = (() => {
    try {
      return privateKeyToAccount(privateKey);
    } catch {
      throw new Error("agent key is not a valid private key");
    }
  })();
  const wallet = createWalletClient({ chain: sepolia, transport, account });
  return async (name, key, value) => {
    const resolver = await pub.getEnsResolver({ name });
    const hash = await wallet.sendTransaction({
      to: resolver,
      data: encodeFunctionData({
        abi: setTextAbi,
        functionName: "setText",
        args: [toHex(packetToBytes(name)), key, value],
      }),
    });
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 60_000 });
    if (receipt.status !== "success") throw new Error(`setText reverted: ${hash}`);
  };
};
