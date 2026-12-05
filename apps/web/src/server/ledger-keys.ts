import type { PageSize } from "@epitropos/escrow";

// The website asks by page number, the API by keyset cursor. The prefixes keep the two apart, and
// both carry the size, so no key can answer for another.
export const pageKey = (page: number, size: PageSize): string => `page|${size}|${page}`;
export const cursorKey = (cursor: string | null, size: PageSize): string =>
  `cursor|${size}|${cursor ?? ""}`;
