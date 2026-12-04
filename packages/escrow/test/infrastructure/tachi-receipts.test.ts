import { describe, expect, test } from "bun:test";
import { Permanent, parsePaymentId, Transient, tinybar } from "@epitropos/shared-kernel";
import { schnorr } from "@noble/curves/secp256k1";
import {
  type AddressVTXOsResponse,
  bytesToHex,
  type CometRPCResponse,
  type EVMCallRequest,
  type EVMCallResult,
  type EVMReceipt,
  type EVMTx,
  evmSigHash,
  type VTXOItem,
} from "@tachibtc/tachi-sdk-ts";
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  type Hex,
  keccak256,
  stringToBytes,
} from "viem";
import type { VerdictReceipt } from "../../src/domain/receipt.ts";
import { type TachiRpc, tachiKey } from "../../src/infrastructure/tachi/tachi-client.ts";
import {
  encodeReceipt,
  RECEIPTS_ABI,
  receiptDigest,
  TachiReceipts,
  ZERO_HASH,
} from "../../src/infrastructure/tachi/tachi-receipts.ts";

const CONTRACT = "0x1111111111111111111111111111111111111111";
const key = tachiKey("11".repeat(32));
const receipt = (n: number, patch: Partial<VerdictReceipt> = {}): VerdictReceipt => ({
  paymentId: parsePaymentId(`0.0.123@1796210730.${n}`),
  verdict: "fail",
  reasons: ["stale"],
  outcome: "refunded",
  price: tinybar(500_000_000n),
  logTx: `0.0.1@4.${n}`,
  settleTx: `0.0.1@9.${n}`,
  ...patch,
});
const vtxo = (id: string, amount: number, patch: Partial<VTXOItem> = {}): VTXOItem => ({
  id,
  owner: key.pubKey,
  amount,
  script: "",
  height: 1,
  spent: false,
  locked: false,
  ...patch,
});
const receiptLog = (paymentId: string, verdict: number, digest: Hex, decisionHash: Hex) => ({
  address: CONTRACT,
  topics: encodeEventTopics({
    abi: RECEIPTS_ABI,
    eventName: "Receipt",
    args: { id: keccak256(stringToBytes(paymentId)) },
  }) as string[],
  data: encodeAbiParameters(
    [{ type: "string" }, { type: "uint8" }, { type: "bytes32" }, { type: "bytes32" }],
    [paymentId, verdict, digest, decisionHash],
  ),
});
const entriesOf = (tx: EVMTx) => {
  const { args } = decodeFunctionData({ abi: RECEIPTS_ABI, data: `0x${bytesToHex(tx.data)}` });
  return args[0] as readonly {
    paymentId: string;
    verdict: number;
    digest: Hex;
    decisionHash: Hex;
  }[];
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Plays the chain: emits a Receipt event for every entry it does not hold yet.
class FakeTachi implements TachiRpc {
  sim: EVMCallResult = { status: 1, gas_used: 100_000, logs: [] };
  vtxos: VTXOItem[] = [vtxo("aa".repeat(32), 50_000)];
  refusals = 0;
  status: 0 | 1 = 1;
  misses = 0;
  sendDelayMs = 0;
  fail: Error | null = null;
  readonly onChain = new Set<string>();
  readonly sims: EVMCallRequest[] = [];
  readonly sent: EVMTx[] = [];
  inFlight = 0;
  maxInFlight = 0;

  async evmCall(req: EVMCallRequest): Promise<EVMCallResult> {
    if (this.fail) throw this.fail;
    this.sims.push(req);
    this.maxInFlight = Math.max(this.maxInFlight, ++this.inFlight);
    return this.sim;
  }
  async getAddressVtxos(): Promise<AddressVTXOsResponse> {
    return { pubkey: key.pubKey, count: this.vtxos.length, vtxos: this.vtxos };
  }
  async getEvmNonce(): Promise<bigint> {
    return 7n;
  }
  async sendEvmTx(tx: EVMTx): Promise<CometRPCResponse> {
    await sleep(this.sendDelayMs);
    if (this.refusals-- > 0) {
      this.inFlight--;
      return { id: 1, jsonrpc: "2.0", result: { code: 5, log: "spent input" } };
    }
    this.sent.push(tx);
    return { id: 1, jsonrpc: "2.0", result: { code: 0, log: "" } };
  }
  async getEvmReceipt(): Promise<EVMReceipt> {
    if (this.misses-- > 0) throw new Error("GET /tachi_evmReceipt failed: 404 Not Found");
    this.inFlight--;
    const tx = this.sent.at(-1) as EVMTx;
    const fresh = entriesOf(tx).filter((e) => !this.onChain.has(e.paymentId));
    for (const e of fresh) this.onChain.add(e.paymentId);
    const logs = fresh.map((e) => receiptLog(e.paymentId, e.verdict, e.digest, e.decisionHash));
    return { status: this.status, gas_used: 90_000, logs: this.status ? logs : [] };
  }
}

const setup = () => {
  const rpc = new FakeTachi();
  const ledger = new TachiReceipts({
    rpc,
    key,
    contract: CONTRACT,
    send: { receiptTimeoutMs: 1_000, pollMs: 0 },
  });
  return { rpc, ledger };
};

describe("encodeReceipt", () => {
  test("is canonical JSON in a fixed key order, and its digest is its sha256", () => {
    const json =
      '{"v":1,"paymentId":"0.0.123@1796210730.1","verdict":"fail","reasons":["stale"],"outcome":"refunded","price":"500000000","asset":"HBAR","logTx":"0.0.1@4.1","settleTx":"0.0.1@9.1"}';
    expect(encodeReceipt(receipt(1))).toBe(json);
    expect(receiptDigest(receipt(1))).toBe(
      "0x44b772df6af6540b75c881f5be2ded739d29bf6686322ee3d04e3d2e388148eb",
    );
  });

  test("an HTS price names its token", () => {
    const r = receipt(1, { price: { minor: 5n, asset: { hts: "0.0.429274", decimals: 6 } } });
    expect(encodeReceipt(r)).toContain('"price":"5","asset":"0.0.429274"');
  });
});

describe("TachiReceipts", () => {
  test("sends one record call holding every receipt, signed by the key", async () => {
    const { rpc, ledger } = setup();
    const rs = [receipt(1), receipt(2, { verdict: "pass", reasons: [], outcome: "paid_out" })];
    await ledger.record(rs);
    expect(rpc.sent).toHaveLength(1);
    const tx = rpc.sent[0] as EVMTx;
    expect(entriesOf(tx)).toEqual([
      {
        paymentId: rs[0]?.paymentId as string,
        verdict: 0,
        digest: receiptDigest(receipt(1)),
        decisionHash: ZERO_HASH,
      },
      {
        paymentId: rs[1]?.paymentId as string,
        verdict: 1,
        digest: receiptDigest(rs[1] as never),
        decisionHash: ZERO_HASH,
      },
    ]);
    expect(`0x${bytesToHex(tx.to)}`).toBe(CONTRACT);
    expect(tx.nonce).toBe(7n);
    expect(schnorr.verify(tx.signature as Uint8Array, await evmSigHash(tx), key.pubKey)).toBe(true);
  });

  test("carries the decision hash and the cancelled verdict into the call", async () => {
    const { rpc, ledger } = setup();
    const decisionHash = `0x${"ab".repeat(32)}`;
    await ledger.record([receipt(1, { verdict: "cancelled_by_agent", decisionHash })]);
    expect(entriesOf(rpc.sent[0] as EVMTx)[0]).toMatchObject({ verdict: 2, decisionHash });
  });

  test("simulates first, sizes gas with headroom and returns change to the key", async () => {
    const { rpc, ledger } = setup();
    rpc.vtxos.push(vtxo("bb".repeat(32), 9_000, { spent: true }));
    rpc.vtxos.push(vtxo("cc".repeat(32), 9_000, { locked: true }));
    await ledger.record([receipt(1)]);
    expect(rpc.sims[0]).toMatchObject({ from: key.address, to: CONTRACT });
    const tx = rpc.sent[0] as EVMTx;
    expect(tx.gasLimit).toBe(120_000n);
    expect(tx.inputs.map(bytesToHex)).toEqual(["aa".repeat(32)]);
    // 120,000 gas at 1 millisat each sets aside 120 sats.
    expect(tx.outputs).toEqual([{ owner: expect.any(Uint8Array), amount: 49_880n }]);
  });

  test("maps each id to the tx hash, or null when the chain already held it", async () => {
    const { rpc, ledger } = setup();
    rpc.onChain.add(receipt(2).paymentId);
    rpc.misses = 2;
    const got = await ledger.record([receipt(1), receipt(2)]);
    expect(got.get(receipt(1).paymentId)).toMatch(/^[0-9a-f]{64}$/);
    expect(got.get(receipt(2).paymentId)).toBe(null);
  });

  test("a simulation that reverts sends nothing and is permanent", async () => {
    const { rpc, ledger } = setup();
    rpc.sim = { status: 0, gas_used: 0, logs: [], error: "NotWriter()" };
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Permanent);
    expect(rpc.sent).toHaveLength(0);
  });

  test("too few spendable sats for the gas sends nothing", async () => {
    const { rpc, ledger } = setup();
    rpc.vtxos = [vtxo("aa".repeat(32), 50)];
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Permanent);
    expect(rpc.sent).toHaveLength(0);
  });

  test("a tx that failed on chain is permanent", async () => {
    const { rpc, ledger } = setup();
    rpc.status = 0;
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Permanent);
  });

  test("a refused broadcast is transient, so the next run tries again", async () => {
    const { rpc, ledger } = setup();
    rpc.refusals = 1;
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Transient);
  });

  test("timeouts and 5xx are transient, other HTTP errors permanent", async () => {
    const { rpc, ledger } = setup();
    rpc.fail = new Error("POST /tachi_evmCall timed out after 30000ms (rpc-signet.tachibtc.com)");
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Transient);
    rpc.fail = new Error("POST /tachi_evmCall failed: 503 Service Unavailable");
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Transient);
    rpc.fail = new Error("POST /tachi_evmCall failed: 400 Bad Request — bad data");
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Permanent);
  });

  test("no receipt before the deadline is transient", async () => {
    const { rpc } = setup();
    rpc.misses = 1_000_000;
    const ledger = new TachiReceipts({
      rpc,
      key,
      contract: CONTRACT,
      send: { receiptTimeoutMs: 0, pollMs: 0 },
    });
    await expect(ledger.record([receipt(1)])).rejects.toThrow(Transient);
  });

  test("two concurrent batches never overlap, and a failed one does not block the next", async () => {
    const { rpc, ledger } = setup();
    rpc.sendDelayMs = 5;
    rpc.refusals = 1;
    const [a, b] = await Promise.allSettled([
      ledger.record([receipt(1)]),
      ledger.record([receipt(2)]),
    ]);
    expect(rpc.maxInFlight).toBe(1);
    expect(a.status).toBe("rejected");
    expect(b.status).toBe("fulfilled");
  });

  test("an empty batch makes no call", async () => {
    const { rpc, ledger } = setup();
    expect((await ledger.record([])).size).toBe(0);
    expect(rpc.sims).toHaveLength(0);
  });
});
