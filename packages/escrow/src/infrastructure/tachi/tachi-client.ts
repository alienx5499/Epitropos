import { Permanent, safeErrorText, Transient } from "@epitropos/shared-kernel";
import { schnorr } from "@noble/curves/secp256k1";
import {
  buildCallTx,
  buildDeployTx,
  bytesToHex,
  type EVMCallRequest,
  type EVMReceipt,
  type EVMSigner,
  type EVMTx,
  type EVMTxCommon,
  evmAddressFromPubKey,
  evmTxHash,
  MAX_GAS_PER_EVM_CALL,
  MIN_GAS_PRICE,
  maxGasFeeSats,
  signEVMTx,
  TachiClient,
  toBytes,
} from "@tachibtc/tachi-sdk-ts";

// The daemon calls the receipts adapter and the deploy script both need.
export type TachiRpc = Pick<
  TachiClient,
  "evmCall" | "getAddressVtxos" | "getEvmNonce" | "sendEvmTx" | "getEvmReceipt"
>;

export type TachiKey = {
  // x-only public key hex: owns the VTXOs.
  readonly pubKey: string;
  // msg.sender of the key's EVM transactions.
  readonly address: string;
  readonly sign: EVMSigner;
};

export type SendOptions = { readonly receiptTimeoutMs: number; readonly pollMs: number };

// Blocks land about every 5 s; a minute covers a slow one with room.
const DEFAULT_SEND: SendOptions = { receiptTimeoutMs: 60_000, pollMs: 1_000 };

// Headroom over the simulated gas, as the Tachi docs advise.
const GAS_HEADROOM = 1.2;

export const tachiRpc = (baseUrl: string): TachiRpc => new TachiClient({ baseUrl });

export const tachiKey = (privateKeyHex: string): TachiKey => {
  const secret = toBytes(privateKeyHex, "private key");
  const pubKey = bytesToHex(schnorr.getPublicKey(secret));
  return { pubKey, address: evmAddressFromPubKey(pubKey), sign: (h) => schnorr.sign(h, secret) };
};

// The SDK rejects with plain Errors; sort them so callers never parse SDK messages.
export const classify = (err: unknown): Error => {
  if (err instanceof Transient || err instanceof Permanent) return err;
  const text = safeErrorText(err);
  return /timed out|request failed|failed: 5\d\d/.test(text)
    ? new Transient(text)
    : new Permanent(text);
};

const rpcCall = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (err) {
    throw classify(err);
  }
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The receipt endpoint rejects until the tx is in a block, so poll it up to the deadline.
const waitForReceipt = async (rpc: TachiRpc, hash: string, o: SendOptions): Promise<EVMReceipt> => {
  const deadline = Date.now() + o.receiptTimeoutMs;
  for (;;) {
    try {
      return await rpc.getEvmReceipt(hash);
    } catch (err) {
      if (Date.now() >= deadline) {
        throw new Transient(
          `no receipt for ${hash} after ${o.receiptTimeoutMs} ms: ${safeErrorText(err)}`,
        );
      }
    }
    await sleep(o.pollMs);
  }
};

export type EvmEstimate = {
  readonly gasUsed: number;
  readonly gasLimit: bigint;
  readonly fee: bigint;
};

// Simulates as the key (a deploy when `to` is omitted) and prices the gas limit; sends nothing.
export const estimateEvm = async (
  rpc: TachiRpc,
  key: TachiKey,
  sim: Omit<EVMCallRequest, "from">,
): Promise<EvmEstimate> => {
  const simulated = await rpcCall(() => rpc.evmCall({ ...sim, from: key.address }));
  if (simulated.status !== 1) {
    throw new Permanent(`simulation failed: ${simulated.error ?? "reverted"}`);
  }
  const gasLimit = BigInt(Math.ceil(simulated.gas_used * GAS_HEADROOM));
  if (gasLimit > MAX_GAS_PER_EVM_CALL) throw new Permanent(`needs ${gasLimit} gas, over the cap`);
  return {
    gasUsed: simulated.gas_used,
    gasLimit,
    fee: maxGasFeeSats({ gasLimit, gasPrice: MIN_GAS_PRICE }),
  };
};

// Simulates first, because a reverted tx still spends its inputs, gas and nonce. Then spends every
// spendable VTXO of the key, sends the change back to it, and waits for a successful receipt.
export const sendEvm = async (
  rpc: TachiRpc,
  key: TachiKey,
  sim: Omit<EVMCallRequest, "from">,
  build: (common: EVMTxCommon) => EVMTx,
  o: SendOptions = DEFAULT_SEND,
): Promise<{ hash: string; receipt: EVMReceipt }> => {
  const { gasLimit } = await estimateEvm(rpc, key, sim);
  const { hash, receipt } = await broadcastEvm(rpc, key, gasLimit, build, o);
  if (receipt.status !== 1) {
    throw new Permanent(`tx ${hash} failed on chain: ${receipt.error ?? "reverted"}`);
  }
  return { hash, receipt };
};

// Sends with a fixed gas limit and no simulation, and returns the receipt whatever its status.
// Only for a call meant to revert on chain (the rejected-action demo); everything else uses sendEvm.
export const broadcastEvm = async (
  rpc: TachiRpc,
  key: TachiKey,
  gasLimit: bigint,
  build: (common: EVMTxCommon) => EVMTx,
  o: SendOptions = DEFAULT_SEND,
): Promise<{ hash: string; receipt: EVMReceipt }> => {
  if (gasLimit > MAX_GAS_PER_EVM_CALL) throw new Permanent(`needs ${gasLimit} gas, over the cap`);
  const fee = maxGasFeeSats({ gasLimit, gasPrice: MIN_GAS_PRICE });
  const [owned, nonce] = await Promise.all([
    rpcCall(() => rpc.getAddressVtxos(key.pubKey)),
    rpcCall(() => rpc.getEvmNonce(key.pubKey)),
  ]);

  const spendable = owned.vtxos.filter((v) => !v.spent && !v.locked);
  const total = spendable.reduce((sum, v) => sum + BigInt(v.amount), 0n);
  if (total < fee) throw new Permanent(`key holds ${total} spendable sats, gas needs ${fee}`);
  const change = total - fee;

  const signed = await signEVMTx(
    build({
      inputs: spendable.map((v) => v.id),
      outputs: change > 0n ? [{ owner: key.pubKey, amount: change }] : [],
      pubKey: key.pubKey,
      nonce,
      gasLimit,
      gasPrice: MIN_GAS_PRICE,
    }),
    key.sign,
  );
  const sent = await rpcCall(() => rpc.sendEvmTx(signed));
  const check = sent.result as { code?: number; log?: string } | undefined;
  // Usually a race with another sender over the same VTXOs or nonce; the next run tries again.
  if (check?.code) throw new Transient(`broadcast refused (${check.code}): ${check.log ?? ""}`);

  const hash = await evmTxHash(signed);
  return { hash, receipt: await waitForReceipt(rpc, hash, o) };
};

// Builds a contract call for sendEvm or broadcastEvm.
export const callTx =
  (to: string, data: string) =>
  (common: EVMTxCommon): EVMTx =>
    buildCallTx({ ...common, to, data });

// A deploy is a send without `to`: the simulation runs the init code as the key.
export const deployEvm = (
  rpc: TachiRpc,
  key: TachiKey,
  initCode: string,
  o: SendOptions = DEFAULT_SEND,
): Promise<{ hash: string; receipt: EVMReceipt }> =>
  sendEvm(rpc, key, { data: initCode }, (common) => buildDeployTx({ ...common, initCode }), o);
