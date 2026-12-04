"use client";

import { formatHbar, tinybar } from "@epitropos/shared-kernel";
import { type ReactNode, useEffect, useState } from "react";
import type { Wallet } from "../lib/hashpack.ts";
import { errorKind, PAY_ERROR_TEXT, type PayErrorKind, payCall } from "../lib/visitor-pay.ts";
import { EscrowSteps, EscrowTimeline } from "./escrow-timeline.tsx";

const REPO = process.env.NEXT_PUBLIC_REPO_URL || "<repo url>";
const PROJECT_ID = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "";

type Kind = "good" | "stale";
// The seller's ENS name and its HBAR price in tinybars, both read by the server from ENS.
export type SellerOffer = { kind: Kind; name: string; priceTinybars: string | null };

const NOTES: Record<Kind, string> = {
  good: "Fresh answer. Passes the check and pays the seller.",
  stale: "Old answer. Fails the check, then refunds itself at expiry.",
};

const hbar = (tinybars: string | null) =>
  tinybars ? `${formatHbar(tinybar(BigInt(tinybars)))} HBAR` : null;

// A visitor without a wallet buys with their own testnet key on their own machine; the payment
// still lands here and counts as outside income.
function CliCommand({ seller }: { seller: string }) {
  const [origin, setOrigin] = useState("https://<this site>");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);

  const command = [
    `git clone ${REPO} epitropos && cd epitropos && bun install &&`,
    "BUYER_ACCOUNT_ID=0.0.<yours> BUYER_PRIVATE_KEY=<your ECDSA key> RUN_LIVE=1",
    `bun apps/agent/src/main.ts --seller ${seller} --via ${origin}/api/call/`,
  ].join(" \\\n  ");

  const copy = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
  };

  return (
    <div className="visitor-code">
      <pre>
        <code>{command}</code>
      </pre>
      <button type="button" className="button button-quiet" onClick={copy}>
        <span aria-live="polite">{copied ? "Copied" : "Copy command"}</span>
      </button>
    </div>
  );
}

function WalletPay({
  sellers,
  children,
}: {
  sellers: readonly SellerOffer[];
  children: ReactNode;
}) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState<"connect" | "pay" | null>(null);
  const [error, setError] = useState<PayErrorKind | null>(null);
  const [picked, setPicked] = useState<Kind>(sellers[0]?.kind ?? "good");
  const [run, setRun] = useState<{ escrowId: string; seller: string } | null>(null);
  const offer = sellers.find((s) => s.kind === picked) ?? null;
  const price = hbar(offer?.priceTinybars ?? null);

  const connect = async () => {
    setBusy("connect");
    setError(null);
    try {
      const { connectHashpack } = await import("../lib/hashpack.ts");
      const r = await connectHashpack(PROJECT_ID);
      if (r.ok) setWallet(r.wallet);
      else setError(r.error);
    } catch (e) {
      setError(errorKind(e));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    await wallet?.disconnect();
    setWallet(null);
    setRun(null);
  };

  const pay = async () => {
    if (!wallet || !offer) return;
    setBusy("pay");
    setError(null);
    setRun(null);
    const r = await payCall(wallet, {
      seller: offer.name,
      accountId: wallet.accountId,
      priceTinybars: offer.priceTinybars,
    });
    if (r.ok) setRun({ escrowId: r.escrowId, seller: offer.name });
    else setError(r.error);
    setBusy(null);
  };

  const status =
    busy === "connect"
      ? "Waiting for HashPack to approve the connection."
      : busy === "pay"
        ? "Approve the payment in HashPack. The escrow then sets the refund clock and calls the seller."
        : error
          ? PAY_ERROR_TEXT[error]
          : null;

  return (
    <>
      <div className="visitor-text">
        {children}
        <div className="wallet">
          {wallet ? (
            <p className="wallet-account">
              Connected <strong>{wallet.accountId}</strong> on Hedera testnet.{" "}
              <button type="button" className="wallet-disconnect" onClick={disconnect}>
                Disconnect
              </button>
            </p>
          ) : (
            <button type="button" className="button" disabled={busy !== null} onClick={connect}>
              Connect HashPack
            </button>
          )}
          <fieldset className="wallet-sellers" disabled={busy !== null}>
            <legend>Seller</legend>
            {sellers.map((s) => (
              <label key={s.kind} className="wallet-seller">
                <input
                  type="radio"
                  name="wallet-seller"
                  value={s.kind}
                  checked={picked === s.kind}
                  onChange={() => setPicked(s.kind)}
                />
                <span className="wallet-seller-name">{s.name}</span>
                <span className="wallet-seller-note">
                  {NOTES[s.kind]} {hbar(s.priceTinybars) ?? "No HBAR price published."}
                </span>
              </label>
            ))}
          </fieldset>
          <button
            type="button"
            className="button"
            disabled={!wallet || !price || busy !== null}
            onClick={pay}
          >
            {price ? `Pay ${price}` : "No price to pay"}
          </button>
          <p className="wallet-status" aria-live="polite">
            {status}
          </p>
          <details className="wallet-cli">
            <summary>Prefer a terminal? Run the buyer agent instead</summary>
            <CliCommand seller={sellers[0]?.name ?? ""} />
          </details>
        </div>
      </div>
      {run ? (
        <EscrowTimeline key={run.escrowId} id={run.escrowId} seller={run.seller} />
      ) : (
        <EscrowSteps
          escrow={null}
          seller={offer?.name ?? null}
          now={new Date()}
          idleLabel={busy === "pay" ? "Paying" : error ? "Not paid" : undefined}
        />
      )}
    </>
  );
}

export function VisitorBuy({ sellers }: { sellers: readonly SellerOffer[] }) {
  const intro = (
    <>
      <h2 id="visitor-title">Pay from your own account</h2>
      <p>
        {PROJECT_ID
          ? "Connect HashPack on Hedera testnet and pay one call into escrow. The wallet only signs, and never for more than the price in the seller's promise. The payment shows on the ledger as outside income."
          : "Run the buyer agent with your own Hedera testnet account. Your key stays on your machine. The payment shows on the ledger as outside income."}
      </p>
    </>
  );
  return (
    <section className="section visitor" aria-labelledby="visitor-title">
      {PROJECT_ID ? (
        <WalletPay sellers={sellers}>{intro}</WalletPay>
      ) : (
        <>
          <div className="visitor-text">{intro}</div>
          <CliCommand seller={sellers[0]?.name ?? ""} />
        </>
      )}
    </section>
  );
}
