import { ESCROW_ENS_NAME, safeErrorText } from "@epitropos/shared-kernel";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  type Hex,
  http,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import type { ReputationMirror } from "../../application/reputation-writer.ts";
import {
  encodeReputation,
  REPUTATION_KEY,
  type SellerReputation,
} from "../../domain/reputation.ts";
import { dnsName } from "./dns-name.ts";

// Sends setText for one name to the resolver `to`.
export type TextWriter = (to: Hex, name: string, key: string, value: string) => Promise<void>;
// The resolver ENS currently returns for a name; null when it has none.
export type ResolverLookup = (name: string) => Promise<Hex | null>;

export type MirrorConfig = {
  // Seller names Epitropos publishes; nothing else is ever written.
  readonly sellers: ReadonlySet<string>;
  // The resolver the publish script recorded for each seller: the only allowed target.
  readonly resolvers: ReadonlyMap<string, Hex>;
  readonly minIntervalMs?: number;
  readonly now?: () => number;
};

const PARENT_SUFFIX = `.${ESCROW_ENS_NAME}`;
const MIN_INTERVAL_MS = 60_000;

// Mirror writes are agent transactions, so only allowlisted epitropos.eth subnames are written,
// only to their published resolver, and at most once per seller per interval. Writes run one at a
// time and coalesce, so a burst of verdicts costs one transaction carrying the latest state.
export class EnsReputationMirror implements ReputationMirror {
  private readonly dirty = new Map<string, SellerReputation>();
  private readonly lastWrite = new Map<string, number>();
  private running = false;
  private idle: Promise<void> = Promise.resolve();

  constructor(
    private readonly write: TextWriter,
    private readonly resolverOf: ResolverLookup,
    private readonly config: MirrorConfig,
    private readonly log: (line: string) => void = console.warn,
  ) {}

  publish(seller: string, rep: SellerReputation): void {
    let name: string;
    try {
      name = normalize(seller);
    } catch {
      this.log("reputation mirror skipped: seller is not a valid ENS name");
      return;
    }
    const allowed =
      name.endsWith(PARENT_SUFFIX) &&
      this.config.sellers.has(name) &&
      this.config.resolvers.has(name);
    if (!allowed) {
      this.log(`reputation mirror skipped for ${name}: not an allowlisted seller`);
      return;
    }
    this.dirty.set(name, rep);
    this.kick();
  }

  // Resolves when every mirror write started so far has finished; a serverless host passes this
  // to its keep-alive hook, and tests await it.
  settled(): Promise<void> {
    return this.idle;
  }

  private now(): number {
    return (this.config.now ?? Date.now)();
  }

  // shortcut: a seller written inside the interval stays queued until its next verdict; the store
  // already holds the truth, so the public copy only lags.
  private due(): [string, SellerReputation] | undefined {
    const gap = this.config.minIntervalMs ?? MIN_INTERVAL_MS;
    for (const entry of this.dirty) {
      const last = this.lastWrite.get(entry[0]);
      if (last === undefined || this.now() - last >= gap) return entry;
    }
    return undefined;
  }

  private kick(): void {
    if (this.running) return;
    this.running = true;
    this.idle = this.drain();
  }

  // No await between the last due() check and `running = false`, so a publish arriving now
  // either lands before the check or starts a new drain.
  private async drain(): Promise<void> {
    try {
      for (let next = this.due(); next; next = this.due()) {
        const [name, rep] = next;
        this.dirty.delete(name);
        this.lastWrite.set(name, this.now());
        try {
          await this.writePinned(name, rep);
        } catch (e) {
          this.log(`reputation mirror for ${name} failed: ${safeErrorText(e)}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async writePinned(name: string, rep: SellerReputation): Promise<void> {
    const pinned = this.config.resolvers.get(name) as Hex;
    const live = await this.resolverOf(name);
    if (live?.toLowerCase() !== pinned.toLowerCase()) {
      throw new Error(`resolver of ${name} is not the published one, write refused`);
    }
    await this.write(pinned, name, REPUTATION_KEY, encodeReputation(rep));
  }
}

const setTextAbi = parseAbi(["function setText(bytes name, string key, string value)"]);

// A record is at most 256 bytes, so a fresh write stays well under this; a cap keeps a bad
// estimate from spending more.
const MIRROR_GAS = 300_000n;

const sepoliaTransport = (rpcUrl: string) => http(rpcUrl, { timeout: 20_000, retryCount: 0 });

export const viemResolverLookup = (rpcUrl: string): ResolverLookup => {
  const pub = createPublicClient({ chain: sepolia, transport: sepoliaTransport(rpcUrl) });
  return async (name) => (await pub.getEnsResolver({ name })) ?? null;
};

// Signs with the agent key, which holds the setText role for the reputation key only.
export const viemTextWriter = (rpcUrl: string, privateKey: Hex): TextWriter => {
  const transport = sepoliaTransport(rpcUrl);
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
  return async (to, name, key, value) => {
    const hash = await wallet.sendTransaction({
      to,
      gas: MIRROR_GAS,
      data: encodeFunctionData({
        abi: setTextAbi,
        functionName: "setText",
        args: [dnsName(name), key, value],
      }),
    });
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 60_000 });
    if (receipt.status !== "success") throw new Error(`setText reverted: ${hash}`);
  };
};
