// The visitor's wallet payment, free of any wallet SDK: which account to use, the checks before
// asking for a signature, and plain words for every way it can fail.

export type PayErrorKind =
  | "wallet_rejected"
  | "wrong_network"
  | "mainnet_account"
  | "insufficient_balance"
  | "price_above_promise"
  | "no_price"
  | "promise_unavailable"
  | "payment_rejected"
  | "failed";

export const PAY_ERROR_TEXT: Record<PayErrorKind, string> = {
  wallet_rejected: "The wallet declined the request. Nothing was paid.",
  wrong_network: "HashPack is not on Hedera testnet. Switch it to testnet and connect again.",
  mainnet_account: "That account is not on Hedera testnet. Connect a testnet account instead.",
  insufficient_balance:
    "The account does not hold enough testnet HBAR for this call. The faucet at portal.hedera.com tops it up for free.",
  price_above_promise:
    "The escrow asked for more than the price in the seller's promise, so nothing was signed.",
  no_price: "This seller has no HBAR price in its promise right now.",
  promise_unavailable: "The seller's promise could not be read from ENS. Try again in a minute.",
  payment_rejected: "The escrow did not accept the payment.",
  failed: "The call did not go through. Try again.",
};

export type Outcome<T> = ({ ok: true } & T) | { ok: false; error: PayErrorKind };

export type WalletAccount = { readonly accountId: string; readonly network: string };

// The wallet may offer accounts on several networks; only a testnet one may pay.
export const pickTestnetAccount = (
  accounts: readonly WalletAccount[],
): Outcome<{ accountId: string }> => {
  const testnet = accounts.find((a) => a.network === "testnet");
  if (testnet) return { ok: true, accountId: testnet.accountId };
  if (accounts.some((a) => a.network === "mainnet")) return { ok: false, error: "mainnet_account" };
  return { ok: false, error: accounts.length ? "wrong_network" : "wallet_rejected" };
};

export const errorKind = (e: unknown): PayErrorKind => {
  const text = (e instanceof Error ? e.message : String(e)).toLowerCase();
  if (text.includes("spendcontrols")) return "price_above_promise";
  if (/reject|denied|declin|cancel/.test(text)) return "wallet_rejected";
  if (/insufficient/.test(text)) return "insufficient_balance";
  if (text.includes("wallet:") && /network|chain|ledger/.test(text)) return "wrong_network";
  return "failed";
};

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1/accounts/";

// Testnet balance in tinybars, or null when the account does not exist on testnet.
export const readTestnetBalance = async (
  accountId: string,
  get: typeof fetch = fetch,
): Promise<bigint | null> => {
  const res = await get(`${MIRROR}${encodeURIComponent(accountId)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`mirror node answered HTTP ${res.status}`);
  const body = (await res.json()) as { balance?: { balance?: number | string } };
  return BigInt(body.balance?.balance ?? 0);
};

export type PayDeps = {
  // A fetch that pays over x402 and refuses any price above maxTinybars (see hbarPayingFetch).
  readonly payingFetch: (maxTinybars: string) => (url: string) => Promise<Response>;
  readonly balanceOf: (accountId: string) => Promise<bigint | null>;
};

export type Order = {
  readonly seller: string;
  readonly accountId: string;
  readonly priceTinybars: string | null;
};

const fail = (error: PayErrorKind) => ({ ok: false, error }) as const;

const rejectionKind = async (res: Response): Promise<PayErrorKind> => {
  const body = (await res.json().catch(() => ({}))) as { reason?: unknown };
  const reason = String(body.reason ?? "");
  return /insufficient|preflight/.test(reason) ? "insufficient_balance" : "payment_rejected";
};

// One paid call: check the account can cover the promised price, then pay into escrow through
// the wallet and hand back the escrow id the timeline follows.
export const payCall = async (
  deps: PayDeps,
  order: Order,
): Promise<Outcome<{ escrowId: string }>> => {
  if (!order.priceTinybars || !/^[1-9]\d*$/.test(order.priceTinybars)) return fail("no_price");
  try {
    const balance = await deps.balanceOf(order.accountId);
    if (balance === null) return fail("mainnet_account");
    if (balance < BigInt(order.priceTinybars)) return fail("insufficient_balance");

    // The cap is the promise's own price, so the wallet is never asked to sign more.
    const res = await deps.payingFetch(order.priceTinybars)(
      `/api/call/${encodeURIComponent(order.seller)}`,
    );
    if (res.status === 424) return fail("promise_unavailable");
    if (res.status === 402) return fail(await rejectionKind(res));
    const escrowId = res.headers.get("X-Epitropos-Escrow");
    if (!res.ok || !escrowId) return fail("failed");
    return { ok: true, escrowId };
  } catch (e) {
    return fail(errorKind(e));
  }
};
