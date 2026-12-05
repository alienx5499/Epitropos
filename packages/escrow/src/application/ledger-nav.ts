// The store pages forward only (rows after a cursor), so going back needs the cursors of the pages
// already passed. They travel in the URL: `cursor` opens the current page and `prev` lists the
// cursors of the pages before it, oldest first, without the first page's null cursor. `size` is
// the rows per page; left out, it is the default.
export type LedgerPos = {
  readonly cursor: string | null;
  readonly prev: readonly string[];
  readonly size?: PageSize;
};

export const PAGE_SIZES = [5, 10, 25, 50, 75, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 10;

export const FIRST_PAGE: LedgerPos = { cursor: null, prev: [] };

// User input: only a listed size gets through, anything else is the default.
export const parsePageSize = (raw: string | null | undefined): PageSize =>
  PAGE_SIZES.find((s) => String(s) === raw) ?? DEFAULT_PAGE_SIZE;

// A hostile URL cannot make the stack grow without bound.
const MAX_PREV = 200;

export const parsePrev = (raw: string | null | undefined): string[] =>
  raw ? raw.split(",").filter(Boolean).slice(0, MAX_PREV) : [];

export type LedgerNav = {
  readonly page: number;
  // Where the Older and Newer links go; null when there is no such page.
  readonly older: LedgerPos | null;
  readonly newer: LedgerPos | null;
};

// `next` is the cursor listLedger returned for the page at `pos`. Both links keep the size.
export const ledgerNav = (pos: LedgerPos, next: string | null): LedgerNav => {
  const { cursor, size } = pos;
  // A stack without a cursor means the first page, whatever the URL says.
  const prev = cursor === null ? [] : pos.prev;
  const page = cursor === null ? 1 : prev.length + 2;
  const older =
    next === null ? null : { cursor: next, prev: cursor === null ? [] : [...prev, cursor], size };
  const newer =
    cursor === null ? null : { cursor: prev.at(-1) ?? null, prev: prev.slice(0, -1), size };
  return { page, older, newer };
};

// A new size starts again at the first page, since the old stack counted pages of another size.
export const resizedPos = (size: PageSize): LedgerPos => ({ ...FIRST_PAGE, size });

// Relative URL with the query for a position; the first page at the default size has none.
export const ledgerQuery = (pos: LedgerPos): string => {
  const parts: string[] = [];
  if (pos.cursor !== null) {
    parts.push(`cursor=${encodeURIComponent(pos.cursor)}`);
    if (pos.prev.length > 0) parts.push(`prev=${pos.prev.map(encodeURIComponent).join(",")}`);
  }
  if (pos.size !== undefined && pos.size !== DEFAULT_PAGE_SIZE) parts.push(`size=${pos.size}`);
  return parts.join("&");
};

// The position a page or API request asks for, from its raw query values.
export const parseLedgerPos = (q: {
  cursor?: string | null;
  prev?: string | null;
  size?: string | null;
}): LedgerPos => ({
  cursor: q.cursor ?? null,
  prev: parsePrev(q.prev),
  size: parsePageSize(q.size),
});
