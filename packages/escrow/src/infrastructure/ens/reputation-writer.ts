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
import type { ReputationWriter } from "../../application/reputation-writer.ts";
import {
  applyVerdict,
  DEFAULT_PRUNE_RULE,
  decodeReputation,
  emptyReputation,
  encodeReputation,
  type PruneRule,
  REPUTATION_KEY,
  type ReputationVerdict,
} from "../../domain/reputation.ts";
import type { TextReader } from "./ens-resolver.ts";

export type TextWriter = (name: string, key: string, value: string) => Promise<void>;

// Reads the seller's record, applies the verdict, writes it back. Writes run one at a time, so
// two verdicts for one seller never overwrite each other and the agent's nonce stays in order.
// shortcut: the queue is unbounded, add a cap if verdicts ever arrive faster than blocks.
export class EnsReputationWriter implements ReputationWriter {
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly read: TextReader,
    private readonly write: TextWriter,
    private readonly rule: PruneRule = DEFAULT_PRUNE_RULE,
    private readonly log: (line: string) => void = console.warn,
  ) {}

  record(seller: string, verdict: ReputationVerdict, at: Date): Promise<void> {
    const run = this.tail.then(() => this.apply(seller, verdict, at));
    this.tail = run;
    return run;
  }

  // Never throws, so the queue cannot jam and a payout never waits on a failed write.
  private async apply(seller: string, verdict: ReputationVerdict, at: Date): Promise<void> {
    try {
      const name = normalize(seller);
      const raw = await this.read(name, REPUTATION_KEY);
      const current = raw ? decodeReputation(raw) : emptyReputation();
      // A record this code cannot read is not overwritten: it may be a newer format.
      if (!current) throw new Error("existing reputation record is not readable");
      const next = applyVerdict(current, verdict, at, this.rule);
      await this.write(name, REPUTATION_KEY, encodeReputation(next));
    } catch (e) {
      this.log(`reputation write for ${seller} failed: ${safeErrorText(e)}`);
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
