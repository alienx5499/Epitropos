"use client";

import { useEffect, useState } from "react";

const REPO = process.env.NEXT_PUBLIC_REPO_URL || "<repo url>";

// A visitor without a wallet buys with their own testnet key on their own machine; the payment
// still lands here and counts as outside income.
export function CliCommand({ seller }: { seller: string }) {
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
