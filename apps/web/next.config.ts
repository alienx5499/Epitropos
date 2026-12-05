import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@epitropos/escrow", "@epitropos/sdk", "@epitropos/shared-kernel"],
  // The Hiero SDK loads gRPC and protobuf at runtime, which bundling breaks.
  serverExternalPackages: ["@hiero-ledger/sdk"],
  // Types are checked by the repo-wide tsc run, which uses a newer compiler than Next bundles.
  typescript: { ignoreBuildErrors: true },
  // Stops next dev from writing an AGENTS.md into the app folder.
  agentRules: false,
};

export default config;
