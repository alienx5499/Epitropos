// A code sample split into the parts a code card colours, in the same palette as the shell card.
// Joining the texts back gives the sample unchanged, so what is shown is exactly what is copied.
export type CodeToken = {
  kind: "comment" | "string" | "keyword" | "placeholder" | "plain";
  text: string;
};

// A comment starts at a line start or after a space, so the // in https:// stays part of the URL.
const PATTERN =
  /((?<=^|\s)(?:#|\/\/)[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)|(<[^<>\n]+>)|\b(import|from|const|await|new|export|return|async|function)\b/g;

export const codeTokens = (code: string): CodeToken[] => {
  const out: CodeToken[] = [];
  let at = 0;
  for (const m of code.matchAll(PATTERN)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ kind: "plain", text: code.slice(at, i) });
    const kind = m[1] ? "comment" : m[2] ? "string" : m[3] ? "placeholder" : "keyword";
    out.push({ kind, text: m[0] });
    at = i + m[0].length;
  }
  if (at < code.length) out.push({ kind: "plain", text: code.slice(at) });
  return out;
};
