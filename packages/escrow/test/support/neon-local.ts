// Preload for CI: points the Neon HTTP driver at a local proxy in front of a plain Postgres.
// Run: bun test --preload ./packages/escrow/test/support/neon-local.ts
import { neonConfig } from "@neondatabase/serverless";

neonConfig.fetchEndpoint = () => `http://localhost:${process.env.NEON_PROXY_PORT ?? "4444"}/sql`;
neonConfig.useSecureWebSocket = false;
neonConfig.poolQueryViaFetch = true;
