"use client";

import { codeTokens } from "../lib/code-tokens.ts";
import { CodeCard } from "./code-card.tsx";
import { useCopy } from "./use-copy.ts";

// A code card for text that is shown and copied exactly as written.
export function CopyCode({ label, code }: { label: string; code: string }) {
  const [copied, copyText] = useCopy();
  const copy = () => copyText(code);
  return (
    <CodeCard label={label} copyLabel="Copy" copied={copied} onCopy={copy}>
      {codeTokens(code).map((t, i) =>
        t.kind === "plain" ? (
          t.text
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: tokens of a fixed sample never reorder
          <span key={i} className={`tok-${t.kind}`}>
            {t.text}
          </span>
        ),
      )}
    </CodeCard>
  );
}
