// Loaded only in the browser, and only after a visitor presses Connect, so the WalletConnect,
// Hedera SDK and x402 code stay out of the first page load.
import { hbarPayingFetch } from "@epitropos/escrow/infrastructure/x402-buyer";
// The dApp side only: the package root also pulls in its wallet side, Reown AppKit and ethers.
import { DAppConnector } from "@hashgraph/hedera-wallet-connect/dist/lib/dapp/index.js";
import {
  HederaChainId,
  HederaJsonRpcMethod,
  HederaSessionEvent,
} from "@hashgraph/hedera-wallet-connect/dist/lib/shared/index.js";
import { LedgerId } from "@hiero-ledger/sdk";
import {
  type Outcome,
  type PayDeps,
  pickTestnetAccount,
  readTestnetBalance,
} from "./visitor-pay.ts";
import { connectorSignBytes, walletSigner } from "./wallet-signer.ts";

export type Wallet = PayDeps & {
  readonly accountId: string;
  readonly disconnect: () => Promise<void>;
};

let connector: Promise<DAppConnector> | null = null;

// One connector per page; a failed start clears it so the next press tries again.
const start = (projectId: string): Promise<DAppConnector> => {
  connector ??= (async () => {
    const origin = window.location.origin;
    const c = new DAppConnector(
      {
        name: "Epitropos",
        description: "Escrow for x402 calls on Hedera testnet",
        url: origin,
        icons: [`${origin}/icon.png`],
      },
      LedgerId.TESTNET,
      projectId,
      // Sign only: the x402 facilitator submits the transaction, so nothing else is requested.
      [HederaJsonRpcMethod.SignTransaction],
      [HederaSessionEvent.AccountsChanged, HederaSessionEvent.ChainChanged],
      [HederaChainId.Testnet],
    );
    await c.init({ logger: "error" });
    return c;
  })().catch((e) => {
    connector = null;
    throw e;
  });
  return connector;
};

const walletOf = (c: DAppConnector): Outcome<{ wallet: Wallet }> => {
  const picked = pickTestnetAccount(
    c.signers.map((s) => ({
      accountId: s.getAccountId().toString(),
      network: s.getLedgerId().toString(),
    })),
  );
  if (!picked.ok) return picked;
  const { accountId } = picked;
  const sign = connectorSignBytes(c, accountId);
  return {
    ok: true,
    wallet: {
      accountId,
      balanceOf: (id) => readTestnetBalance(id),
      payingFetch: (maxTinybars) => hbarPayingFetch(walletSigner(accountId, sign), maxTinybars),
      disconnect: () => c.disconnectAll().catch(() => undefined),
    },
  };
};

export const connectHashpack = async (projectId: string): Promise<Outcome<{ wallet: Wallet }>> => {
  const c = await start(projectId);
  // A session restored from an earlier visit needs no new approval.
  if (c.signers.length === 0) {
    const extension = c.extensions.find((x) => x.available && /hashpack/i.test(x.name ?? ""));
    if (extension) await c.connectExtension(extension.id);
    else await c.openModal(undefined, true);
  }
  return walletOf(c);
};

// After a reload: picks up the session WalletConnect kept, and never opens a prompt.
export const restoreHashpack = async (projectId: string): Promise<Wallet | null> => {
  const c = await start(projectId);
  if (c.signers.length === 0) return null;
  const r = walletOf(c);
  return r.ok ? r.wallet : null;
};
