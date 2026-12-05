"use client";

import { formatHbar, tinybar } from "@epitropos/shared-kernel";
import { useEffect, useState } from "react";
import { loadRun, saveRun } from "../lib/last-run.ts";
import { PAY_ERROR_TEXT, payCall } from "../lib/visitor-pay.ts";
import { Sprite } from "./art.tsx";
import { CliCommand } from "./cli-command.tsx";
import { EscrowSteps, EscrowTimeline } from "./escrow-timeline.tsx";
import { Loader } from "./loader.tsx";
import { useWallet } from "./wallet-provider.tsx";

type Kind = "good" | "stale" | "sus" | "silent";
type Payer = "demo" | "wallet";
// The seller's ENS name and its HBAR price in tinybars, both read by the server from ENS.
export type SellerOffer = { kind: Kind; name: string; priceTinybars: string | null };
type Run = { kind: Kind; escrowId: string | null; error: string | null };

const CHOICES: Record<Kind, { title: string; expect: string }> = {
  good: { title: "Good call", expect: "Fresh answer. Passes the check and pays the seller." },
  stale: {
    title: "Stale call",
    expect: "Old answer. Fails the check, then refunds itself at expiry.",
  },
  silent: {
    title: "Silent seller",
    expect: "No answer in time. Epitropos gives up, then the money refunds itself at expiry.",
  },
  sus: {
    title: "Suspicious answer",
    expect: "Passes the check, but the price is far off. The AI judge pulls the money back.",
  },
};

const DEMO_ERRORS: Record<string, string> = {
  demo_hourly_limit: "The demo buyer has spent its allowance for this hour. Try again later.",
  unknown_demo: "That demo does not exist.",
};

const hbar = (tinybars: string | null) =>
  tinybars ? `${formatHbar(tinybar(BigInt(tinybars)))} HBAR` : null;

// One paid call, paid either by the demo buyer or by the visitor's own HashPack wallet. Only the
// wallet payment counts as outside income on the ledger.
export function DemoPanel({ sellers }: { sellers: readonly SellerOffer[] }) {
  const hashpack = useWallet();
  const [payer, setPayer] = useState<Payer>("demo");
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const byKind = new Map(sellers.map((s) => [s.kind, s]));

  // A call started before the visitor left the page comes back on its timeline.
  useEffect(() => {
    const saved = loadRun();
    if (saved && saved.kind in CHOICES) {
      setRun({ kind: saved.kind as Kind, escrowId: saved.escrowId, error: null });
    }
  }, []);

  const payWithDemo = async (kind: Kind): Promise<Run> => {
    try {
      const res = await fetch(`/api/demo/${kind}`, { method: "POST" });
      const body = (await res.json()) as { escrowId?: string | null; error?: string };
      const error = res.ok ? null : (body.error ?? "call_failed");
      return { kind, escrowId: body.escrowId ?? null, error };
    } catch (e) {
      return { kind, escrowId: null, error: String(e) };
    }
  };

  const payWithWallet = async (kind: Kind): Promise<Run> => {
    const offer = byKind.get(kind);
    if (!hashpack.wallet || !offer) return { kind, escrowId: null, error: "no_wallet" };
    const r = await payCall(hashpack.wallet, {
      seller: offer.name,
      accountId: hashpack.wallet.accountId,
      priceTinybars: offer.priceTinybars,
    });
    return r.ok
      ? { kind, escrowId: r.escrowId, error: null }
      : { kind, escrowId: null, error: PAY_ERROR_TEXT[r.error] };
  };

  const press = async (kind: Kind) => {
    setBusy(true);
    setRun({ kind, escrowId: null, error: null });
    const done = await (payer === "wallet" ? payWithWallet(kind) : payWithDemo(kind));
    if (done.escrowId) saveRun(kind, done.escrowId);
    setRun(done);
    setBusy(false);
  };

  const walletMode = payer === "wallet";
  const needsWallet = walletMode && !hashpack.wallet;
  const seller = run ? (byKind.get(run.kind)?.name ?? null) : null;
  const status = busy
    ? walletMode
      ? "Approve the payment in HashPack. The escrow then sets the refund clock and calls the seller."
      : "Paying into escrow, setting the refund clock and calling the seller."
    : hashpack.connecting
      ? "Waiting for HashPack to approve the connection."
      : hashpack.error
        ? PAY_ERROR_TEXT[hashpack.error]
        : run?.error
          ? (DEMO_ERRORS[run.error] ?? run.error)
          : null;

  return (
    <div className="demo-grid">
      <div className="sheet demo-controls">
        <span className="demo-cutout" aria-hidden="true">
          <Sprite name="buyer-token" vw={5} />
        </span>
        {hashpack.enabled ? (
          <fieldset className="payer" disabled={busy}>
            <legend>Who pays</legend>
            <label className="payer-option">
              <input
                type="radio"
                name="payer"
                checked={payer === "demo"}
                onChange={() => setPayer("demo")}
              />
              <span>Demo buyer</span>
            </label>
            <label className="payer-option">
              <input
                type="radio"
                name="payer"
                checked={walletMode}
                onChange={() => setPayer("wallet")}
              />
              <span>My HashPack wallet</span>
            </label>
          </fieldset>
        ) : null}
        {walletMode ? (
          <div className="wallet">
            {hashpack.wallet ? (
              <p className="wallet-account">
                Connected <strong>{hashpack.wallet.accountId}</strong> on Hedera testnet. This
                payment counts as outside income.{" "}
                <button type="button" className="wallet-disconnect" onClick={hashpack.disconnect}>
                  Disconnect
                </button>
              </p>
            ) : (
              <>
                <p className="wallet-account">
                  Connect HashPack with the button at the top right, or here. Both use the same
                  wallet.
                </p>
                <button
                  type="button"
                  className="button"
                  disabled={hashpack.connecting}
                  onClick={hashpack.connect}
                >
                  Connect HashPack
                </button>
              </>
            )}
          </div>
        ) : null}
        <div className="choices">
          {(Object.keys(CHOICES) as Kind[]).map((kind) => {
            const c = CHOICES[kind];
            const offer = byKind.get(kind);
            const price = hbar(offer?.priceTinybars ?? null);
            return (
              <button
                key={kind}
                type="button"
                className={`choice choice-${kind}`}
                disabled={busy || needsWallet || (walletMode && !price)}
                aria-pressed={run?.kind === kind}
                onClick={() => press(kind)}
              >
                <span className="choice-title">
                  {c.title}
                  {walletMode && price ? ` · ${price}` : ""}
                </span>
                <span className="choice-seller">{offer?.name}</span>
                <span className="choice-expect">
                  {c.expect}
                  {walletMode && !price ? " No HBAR price published yet." : ""}
                </span>
              </button>
            );
          })}
        </div>
        <p className="demo-status" aria-live="polite">
          {busy ? <Loader size="inline" label={status ?? "Paying"} /> : status}
        </p>
        <details className="wallet-cli">
          <summary>Prefer a terminal? Run the buyer agent with your own key</summary>
          <CliCommand seller={byKind.get("good")?.name ?? ""} />
        </details>
      </div>
      {run?.escrowId ? (
        <EscrowTimeline key={run.escrowId} id={run.escrowId} seller={seller ?? ""} />
      ) : (
        <EscrowSteps
          escrow={null}
          seller={seller}
          now={new Date()}
          idleLabel={busy ? "Paying" : run?.error ? "Not paid" : undefined}
        />
      )}
    </div>
  );
}
