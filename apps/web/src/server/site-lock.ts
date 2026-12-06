import { secretMatches } from "./cron-auth.ts";

export const LOCK_COOKIE = "epitropos_preview";

// What agents and buyers need keeps working while the pages are hidden: payments, sellers,
// the JSON APIs and discovery files.
const OPEN = [/^\/api\//, /^\/seller\//, /^\/\.well-known\//, /^\/(icon|apple-icon)\.png$/];

export type LockDecision = "open" | "unlock" | "locked";

// With no key configured the lock is off. The key arrives once in ?key= and lives in a cookie after.
export const siteLock = (
  key: string | undefined,
  path: string,
  query: string | null,
  cookie: string | undefined,
): LockDecision => {
  if (!key || OPEN.some((r) => r.test(path))) return "open";
  if (secretMatches(key, query)) return "unlock";
  return secretMatches(key, cookie) ? "open" : "locked";
};

export const LOCKED_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Epitropos</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;
background:#f3ecdf;color:#1d2b2a;font:16px/1.5 Georgia,serif;padding:16px;text-align:center}</style>
</head><body><main><h1>Epitropos</h1><p>The site opens soon. The API is live.</p></main></body></html>`;
