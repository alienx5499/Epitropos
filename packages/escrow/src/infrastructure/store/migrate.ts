import { readFileSync } from "node:fs";
import type { Sql } from "./postgres-store.ts";

const SAFE_PREFIX = /^[a-z0-9_]*$/;

// `__` in schema.sql stands for the table prefix, so tests can work in tables of their own.
export const schemaStatements = (prefix = ""): string[] => {
  if (!SAFE_PREFIX.test(prefix)) throw new RangeError("table prefix must be [a-z0-9_]");
  const text = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
  return text
    .replace(/^--.*$/gm, "")
    .replaceAll("__", prefix)
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
};

// Idempotent: every statement is IF NOT EXISTS, and the cap backfill skips rows it already counted.
export const migrate = async (sql: Sql, prefix = ""): Promise<void> => {
  for (const statement of schemaStatements(prefix)) await sql(statement, []);
};
