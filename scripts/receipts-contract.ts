import { RECEIPTS_ABI } from "@epitropos/escrow/infrastructure";
import { tachiscanContract, tachiscanTx } from "@epitropos/shared-kernel";
import { decodeErrorResult, type Hex } from "viem";

// Pure parts of scripts/deploy-receipts.ts: run mode, the forge artifact and what gets printed.
export const ARTIFACT = "contracts/out/VerdictReceipts.sol/VerdictReceipts.json";

export type DeployMode = "dry" | "live";

// Sending needs RUN_LIVE=1; without it, or with --dry-run, the script stops after the simulation.
export const deployMode = (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): DeployMode => {
  const unknown = args.filter((a) => a !== "--dry-run");
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown[0]}; only --dry-run`);
  return env.RUN_LIVE === "1" && !args.includes("--dry-run") ? "live" : "dry";
};

// Takes the artifact text, or null when the file is missing.
export const parseBytecode = (artifact: string | null): string => {
  const hint = `run "cd contracts && forge build" to write ${ARTIFACT}`;
  if (artifact === null) throw new Error(`no compiled contract: ${hint}`);
  let code: unknown;
  try {
    code = (JSON.parse(artifact) as { bytecode?: { object?: unknown } }).bytecode?.object;
  } catch {
    throw new Error(`${ARTIFACT} is not JSON: ${hint}`);
  }
  if (typeof code !== "string" || !/^0x([0-9a-fA-F]{2})+$/.test(code)) {
    throw new Error(`${ARTIFACT} has no deploy bytecode: ${hint}`);
  }
  return code;
};

export const estimateLines = (e: {
  readonly gasUsed: number;
  readonly gasLimit: bigint;
  readonly fee: bigint;
}): string[] => [
  `simulated deploy: ${e.gasUsed} gas`,
  `gas limit with headroom: ${e.gasLimit}, at most ${e.fee} sats`,
];

export const deployLines = (address: string, hash: string): string[] => [
  `TACHI_RECEIPTS_ADDRESS=${address}`,
  `contract: ${tachiscanContract(address)}`,
  `deploy tx: ${tachiscanTx(hash)}`,
];

// Pure parts of scripts/receipt-rejected.ts.
export type RejectArgs = { readonly mode: DeployMode; readonly paymentId: string };

// --payment <escrow id> names an escrow that already has a receipt; RUN_LIVE=1 sends the reverting tx.
export const rejectArgs = (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): RejectArgs => {
  let paymentId: string | undefined;
  let dry = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--dry-run") dry = true;
    else if (a === "--payment" && args[i + 1]) paymentId = args[++i];
    else throw new Error(`unknown argument ${a}; use --payment <escrow id> [--dry-run]`);
  }
  if (!paymentId) throw new Error("--payment <escrow id> is required");
  return { mode: env.RUN_LIVE === "1" && !dry ? "live" : "dry", paymentId };
};

// Names a custom error from its revert payload, so the output reads AlreadyRecorded(0x..) not hex.
export const revertReason = (data: string | undefined, error?: string): string => {
  if (!data || data === "0x") return error ?? "reverted with no data";
  try {
    const { errorName, args } = decodeErrorResult({ abi: RECEIPTS_ABI, data: data as Hex });
    return `${errorName}(${(args ?? []).map(String).join(", ")})`;
  } catch {
    return error ?? data;
  }
};
