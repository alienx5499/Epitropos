import { useId } from "react";

// A small inked hourglass for waits. The sand runs down, the glass turns over, and it runs again.
// `inline` is the same glass beside its caption, for a panel that is still waiting on data.
export function Loader({
  label = "Waiting on the tide…",
  size = "page",
}: {
  label?: string;
  size?: "page" | "inline";
}) {
  const id = useId();
  const inside = `${id}-in`;
  const upper = `${id}-up`;
  const lower = `${id}-low`;
  return (
    <span className="loader" data-size={size} role="status" aria-live="polite">
      <span className="visually-hidden">Loading</span>
      <svg className="loader-glass" viewBox="0 0 24 28" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={inside}>
            <path d="M6.5 3H17.5C17.5 9 12.6 11.5 12.6 14C12.6 16.5 17.5 19 17.5 25H6.5C6.5 19 11.4 16.5 11.4 14C11.4 11.5 6.5 9 6.5 3Z" />
          </clipPath>
          <clipPath id={upper}>
            <rect x="0" y="3" width="24" height="11" />
          </clipPath>
          <clipPath id={lower}>
            <rect x="0" y="14" width="24" height="11" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${inside})`}>
          <g clipPath={`url(#${upper})`}>
            <rect className="loader-top" x="0" y="3" width="24" height="11" />
          </g>
          <line className="loader-stream" x1="12" y1="14" x2="12" y2="25" />
          <g clipPath={`url(#${lower})`}>
            <rect className="loader-pile" x="0" y="14" width="24" height="11" />
          </g>
        </g>
        <g className="loader-ink">
          <path d="M4 3H20M4 25H20" />
          <path d="M6.5 3C6.5 9 11.4 11.5 11.4 14C11.4 16.5 6.5 19 6.5 25M17.5 3C17.5 9 12.6 11.5 12.6 14C12.6 16.5 17.5 19 17.5 25" />
        </g>
      </svg>
      <span className="loader-label">{label}</span>
    </span>
  );
}
