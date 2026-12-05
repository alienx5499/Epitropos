import { FEE_BPS, MIN_FEE_TINYBARS } from "@epitropos/escrow";
import { CliCommand } from "../../components/cli-command.tsx";
import { CopyCode } from "../../components/copy-code.tsx";
import { SiteFooter, SiteHeader } from "../../components/site-chrome.tsx";
import { REPO_URL } from "../../lib/repo.ts";
import { demoSellers } from "../../server/directory.ts";

export const metadata = {
  title: "Use Epitropos from your agent",
  description:
    "Protect an x402 call with the escrow from the SDK, the MCP server or the command line.",
};

// Follows the deployment so a preview or self-hosted copy shows its own MCP address.
const MCP_URL = process.env.APP_URL
  ? new URL("/api/mcp", process.env.APP_URL).href
  : "https://epitropos.0xprabal.com/api/mcp";

const SDK_CODE = `# the SDK is not on npm yet, so install it from a clone of the repo
git clone ${REPO_URL} epitropos
(cd epitropos/packages/sdk && bun install)
bun add ./epitropos/packages/sdk @x402/hedera @hiero-ledger/sdk

import { createProtectedFetch } from "@epitropos/sdk";
import { PrivateKey } from "@hiero-ledger/sdk";
import { createClientHederaSigner } from "@x402/hedera";

const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(key), {
  network: "hedera:testnet",
});
const protectedFetch = createProtectedFetch({
  signer,
  network: "hedera:testnet",
  ensRpcUrl: sepoliaRpcUrl,
});
const r = await protectedFetch("weather.epitropos.eth");
console.log(r.verdict, r.paymentTx, r.answer);`;

const MCP_CONFIG = JSON.stringify(
  { mcpServers: { epitropos: { type: "http", url: MCP_URL } } },
  null,
  2,
);

const TOOLS = [
  ["read_promise", "the promise a seller published in ENS"],
  ["quote_call", "the price, refund window and x402 URL for a paid call"],
  ["get_escrow", "the state, verdict and HashScan links of one escrow"],
  ["ledger_totals", "the escrow's own fee income and costs"],
] as const;

const VERDICTS = [
  ["pass", "the answer kept the promise and the seller was paid"],
  ["fail", "the answer broke the promise and the payment goes back"],
  ["cancelled_by_agent", "the AI judge cancelled a suspicious answer and the payment came back"],
  ["held", "a person must approve the payout, or the scheduled refund returns the payment"],
  ["refunded", "the payment already went back to you"],
] as const;

const hbar = (tinybars: bigint) => Number(tinybars) / 1e8;

// The fee comes from the domain, so this page cannot drift from what the escrow charges.
export default function IntegratePage() {
  const seller = demoSellers().good;
  return (
    <>
      <SiteHeader current="integrate" />
      <main id="main" className="integrate-page">
        <section className="section" aria-labelledby="integrate-title">
          <div className="wrap">
            <div className="section-head">
              <h1 id="integrate-title">Use Epitropos from your agent</h1>
              <p>
                Your agent pays a seller through the escrow. If the answer keeps the seller's ENS
                promise, the seller is paid. If not, the payment comes back. Pick the way that fits
                your agent. All three run on Hedera testnet with test HBAR.
              </p>
            </div>
          </div>
        </section>

        <section id="sdk" className="section" aria-labelledby="sdk-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="sdk-title">SDK</h2>
              <p>
                <code>createProtectedFetch</code> wraps an x402 call in one function. You bring the
                signer, so the key stays yours. The package is installed from the repo for now,
                because it is not on npm yet. Pass <code>maxTinybars</code> to cap what one call may
                spend; the default is 20 HBAR.
              </p>
            </div>
            <CopyCode label="TypeScript" code={SDK_CODE} />
          </div>
        </section>

        <section id="mcp" className="section" aria-labelledby="mcp-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="mcp-title">MCP</h2>
              <p>
                The MCP server is read-only. It reads promises, quotes a call and checks an escrow,
                and no tool moves money or needs a key. Your agent pays with its own x402 client.
                Add this to your Claude Desktop or Cursor config. For Claude Code, run{" "}
                <code>claude mcp add --transport http epitropos {MCP_URL}</code>.
              </p>
            </div>
            <CopyCode label="mcp.json" code={MCP_CONFIG} />
            <ul className="tool-list">
              {TOOLS.map(([name, what]) => (
                <li key={name}>
                  <code>{name}</code> <span>{what}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="cli" className="section" aria-labelledby="cli-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="cli-title">Command line</h2>
              <p>
                The buyer agent in this repo pays one seller from your own testnet account and
                prints what came back. Fill in your account id and ECDSA key.
              </p>
            </div>
            <CliCommand seller={seller} />
          </div>
        </section>

        <section id="result" className="section" aria-labelledby="result-title">
          <div className="wrap">
            <div className="section-head">
              <h2 id="result-title">What you get back</h2>
              <p>
                Every call returns a <code>verdict</code>, the <code>escrowId</code>, a HashScan
                link to the payment and the seller's answer.
              </p>
            </div>
            <dl className="sheet verdicts">
              {VERDICTS.map(([name, what]) => (
                <div key={name}>
                  <dt>
                    <code>{name}</code>
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
            <p className="fee-line">
              The escrow keeps {Number(FEE_BPS) / 100}% of the price, at least{" "}
              {hbar(MIN_FEE_TINYBARS)} HBAR, on every check. On a pass the seller is paid the rest;
              on a fail or a judge cancel, the rest comes back to you. You pay the price.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
