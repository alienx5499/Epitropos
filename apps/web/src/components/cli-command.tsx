"use client";

import { useEffect, useState } from "react";
import { REPO_URL } from "../lib/repo.ts";
import { shellTokens } from "../lib/shell-tokens.ts";
import { CodeCard } from "./code-card.tsx";
import { useCopy } from "./use-copy.ts";

// A visitor without a wallet buys with their own testnet key on their own machine; the payment
// still lands here and counts as outside income.
export function CliCommand({ seller }: { seller: string }) {
  const [origin, setOrigin] = useState("https://<this site>");
  const [copied, copyText] = useCopy();
  useEffect(() => setOrigin(window.location.origin), []);

  // One step per line, joined with shell line breaks, so the card reads without wrapping.
  const lines = [
    `git clone ${REPO_URL} epitropos &&`,
    "cd epitropos && bun install &&",
    "BUYER_ACCOUNT_ID=0.0.<yours>",
    "BUYER_PRIVATE_KEY=<your ECDSA key>",
    "RUN_LIVE=1",
    "bun apps/agent/src/main.ts",
    `--seller ${seller}`,
    `--via ${origin}/api/call/`,
  ];
  const command = lines.join(" \\\n  ");

  const copy = () => copyText(command);

  return (
    <CodeCard label="Terminal" copyLabel="Copy command" copied={copied} onCopy={copy}>
      {lines.map((line, i) => (
        <span key={line} className="code-line">
          {i > 0 ? "  " : null}
          {shellTokens(line).map((t, j) =>
            t.kind === "space" ? (
              t.text
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: tokens of a fixed line never reorder
              <span key={j} className={`tok-${t.kind}`}>
                {t.text}
              </span>
            ),
          )}
          {i < lines.length - 1 ? <span className="tok-op"> \</span> : null}
        </span>
      ))}
    </CodeCard>
  );
}
