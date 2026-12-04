// One line of a shell command, split into the parts a code card colours differently. Joining the
// texts back gives the line unchanged, so what is shown is exactly what is copied.
export type ShellToken = {
  kind: "cmd" | "arg" | "flag" | "env" | "placeholder" | "op" | "space";
  text: string;
};

const ENV = /^[A-Z_][A-Z0-9_]*=/;

export const shellTokens = (line: string): ShellToken[] => {
  const out: ShellToken[] = [];
  // A command word comes at the start of the line or right after &&.
  let expectCmd = true;
  for (const [part, placeholder, space] of line.matchAll(/(<[^>]*>)|(\s+)|[^\s<]+/g)) {
    if (space) {
      out.push({ kind: "space", text: part });
      continue;
    }
    if (placeholder) {
      out.push({ kind: "placeholder", text: part });
      continue;
    }
    const env = part.match(ENV)?.[0];
    if (env) {
      out.push({ kind: "env", text: env });
      if (part.length > env.length) out.push({ kind: "arg", text: part.slice(env.length) });
      continue;
    }
    // A word glued to the token before it (0.0. then <yours>) continues that word.
    const glued = out.at(-1)?.kind !== "space" && out.length > 0;
    const kind =
      part === "&&" || part === "\\"
        ? "op"
        : part.startsWith("--")
          ? "flag"
          : expectCmd && !glued
            ? "cmd"
            : "arg";
    out.push({ kind, text: part });
    expectCmd = part === "&&";
  }
  return out;
};
