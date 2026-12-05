"use client";

import { useState } from "react";
import { codeTokens } from "../lib/code-tokens.ts";

// A code card for text that is shown and copied exactly as written.
export function CopyCode({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
  };
  return (
    <div className="code-card">
      <div className="code-bar">
        <span>{label}</span>
        <button type="button" className="button button-small" onClick={copy}>
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      {/* Focusable so a keyboard can scroll a line wider than the card. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region */}
      <pre tabIndex={0}>
        <code>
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
        </code>
      </pre>
    </div>
  );
}
