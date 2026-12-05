// The store pages forward only (rows after a cursor), so going back needs the cursors of the pages
// already passed. They travel in the URL: `cursor` opens the current page and `prev` lists the
// cursors of the pages before it, oldest first, without the first page's null cursor.
export type LedgerPos = { readonly cursor: string | null; readonly prev: readonly string[] };

export const FIRST_PAGE: LedgerPos = { cursor: null, prev: [] };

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

// `next` is the cursor listLedger returned for the page at `pos`.
export const ledgerNav = (pos: LedgerPos, next: string | null): LedgerNav => {
  const { cursor } = pos;
  // A stack without a cursor means the first page, whatever the URL says.
  const prev = cursor === null ? [] : pos.prev;
  const page = cursor === null ? 1 : prev.length + 2;
  const older =
    next === null ? null : { cursor: next, prev: cursor === null ? [] : [...prev, cursor] };
  const newer = cursor === null ? null : { cursor: prev.at(-1) ?? null, prev: prev.slice(0, -1) };
  return { page, older, newer };
};

// Relative URL with the query for a position; the first page has none.
export const ledgerQuery = (pos: LedgerPos): string => {
  if (pos.cursor === null) return "";
  const q = `cursor=${encodeURIComponent(pos.cursor)}`;
  return pos.prev.length > 0 ? `${q}&prev=${pos.prev.map(encodeURIComponent).join(",")}` : q;
};
