import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ESCROW_STATES } from "../../src/domain/escrow.ts";
import { LEDGER_KINDS } from "../../src/domain/ledger.ts";
import { schemaStatements } from "../../src/infrastructure/store/migrate.ts";

const schema = readFileSync(
  new URL("../../src/infrastructure/store/schema.sql", import.meta.url),
  "utf8",
);
const listIn = (constraint: string, column: string): string[] => {
  const m = schema.match(new RegExp(`${constraint} CHECK \\(${column} IN \\(([^)]*)\\)\\)`));
  if (!m?.[1]) throw new Error(`no ${constraint} list in schema.sql`);
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1] ?? "");
};

describe("schema", () => {
  test("the escrow state constraint allows exactly the domain's states", () => {
    expect(listIn("__escrows_state_known", "state").sort()).toEqual([...ESCROW_STATES].sort());
  });

  test("the ledger kind constraint allows exactly the domain's kinds", () => {
    expect(listIn("__ledger_kind_known", "kind").sort()).toEqual([...LEDGER_KINDS].sort());
  });

  test("every constraint is dropped before it is added, so migrate can run again", () => {
    const statements = schemaStatements("t_");
    const added = statements.filter((s) => s.includes("ADD CONSTRAINT"));
    expect(added.length).toBeGreaterThan(0);
    for (const add of added) {
      const name = add.match(/ADD CONSTRAINT (\w+)/)?.[1] ?? "";
      const drop = statements.findIndex((s) => s.includes(`DROP CONSTRAINT IF EXISTS ${name}`));
      expect(drop).toBeGreaterThanOrEqual(0);
      expect(drop).toBeLessThan(statements.indexOf(add));
      expect(add).toContain("NOT VALID");
    }
  });

  test("the table prefix reaches every table and constraint name", () => {
    expect(schemaStatements("t_").some((s) => s.includes("__"))).toBe(false);
  });
});
