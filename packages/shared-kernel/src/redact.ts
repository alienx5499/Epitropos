// Error text for logs: provider URLs often carry an API key in the path or query, so they go.
export const safeErrorText = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]");
