"use client";

import { useEffect, useState } from "react";

const REPO = process.env.NEXT_PUBLIC_REPO_URL || "<repo url>";
const WALLET_READY = Boolean(process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID);

// Until HashPack signing over WalletConnect is wired in, a visitor buys with their own testnet
// key on their own machine; the payment still lands here and counts as outside income.
export function VisitorBuy({ seller }: { seller: string }) {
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
    <section>
      <h2>Buy with your own account</h2>
      <p className="muted">
        {WALLET_READY
          ? "Wallet signing is configured but not enabled in this build."
          : "Pay from your own Hedera testnet account. Your key stays on your machine."}
      </p>
      <pre className="card mono" style={{ whiteSpace: "pre-wrap" }}>
        {command}
      </pre>
      <button type="button" onClick={copy}>
        {copied ? "Copied" : "Copy command"}
      </button>
    </section>
  );
}
