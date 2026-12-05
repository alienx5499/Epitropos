"use client";

import { useEffect, useState } from "react";

// How long a copy button says "Copied" before it offers to copy again.
export const COPIED_MS = 2000;

// Copies text and reports it for a moment, then resets so the button works again.
export function useCopy(): [boolean, (text: string) => Promise<void>] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };
  return [copied, copy];
}
