import type { ReactNode } from "react";

// The frame every code sample shares: a label, a copy button and a scrollable block.
export function CodeCard(p: {
  label: string;
  copyLabel: string;
  copied: boolean;
  onCopy: () => void;
  children: ReactNode;
}) {
  return (
    <div className="code-card">
      <div className="code-bar">
        <span>{p.label}</span>
        <button type="button" className="button button-small" onClick={p.onCopy}>
          <span aria-live="polite">{p.copied ? "Copied" : p.copyLabel}</span>
        </button>
      </div>
      {/* Focusable so a keyboard can scroll a line wider than the card. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region */}
      <pre tabIndex={0}>
        <code>{p.children}</code>
      </pre>
    </div>
  );
}
