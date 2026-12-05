import { DEFAULT_PAGE_SIZE, type PageSize } from "./ledger-nav.ts";

// Nobody needs a deeper offset than this; the real last page is found from the row count.
export const MAX_PAGE = 1000;

// User input: a plain positive integer, capped; anything else is page 1.
export const parsePageNumber = (raw: string | null | undefined): number =>
  raw && /^[1-9][0-9]{0,15}$/.test(raw) ? Math.min(Number(raw), MAX_PAGE) : 1;

export const lastPage = (count: number, size: number): number =>
  Math.max(1, Math.ceil(count / size));

// Newer is the page before, Older the page after; null where there is none.
export const pageNav = (page: number, pages: number) => ({
  newer: page > 1 ? page - 1 : null,
  older: page < pages ? page + 1 : null,
});

// Query for the website: defaults are left out, so the first page at 10 rows has none.
export const pageQuery = (page: number, size: PageSize): string => {
  const parts: string[] = [];
  if (page > 1) parts.push(`page=${page}`);
  if (size !== DEFAULT_PAGE_SIZE) parts.push(`size=${size}`);
  return parts.join("&");
};
