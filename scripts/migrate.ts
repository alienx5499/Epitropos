// Creates the escrow and ledger tables in the Neon database. Safe to run twice.
// Run: RUN_LIVE=1 bun --env-file=<path to .env> scripts/migrate.ts
import { neonSql } from "@epitropos/escrow/infrastructure";
import { migrate } from "@epitropos/escrow/migrate";
import { need } from "./env.ts";

if (process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1 to write to the database");

await migrate(neonSql(need("DATABASE_URL")));
console.log("tables ready");
