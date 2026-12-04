"use client";

import { useEffect, useRef, useState } from "react";
import { PAY_ERROR_TEXT } from "../lib/visitor-pay.ts";
import { useWallet } from "./wallet-provider.tsx";

// The masthead wallet button: Connect HashPack, or the connected testnet account with a small
// menu to disconnect. The wallet library loads only when it is pressed.
export function ConnectHashpack() {
  const hashpack = useWallet();
  const [open, setOpen] = useState(false);
  const [errorClosed, setErrorClosed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("pointerdown", close);
    };
  }, [open]);

  if (!hashpack.enabled) return null;
  const account = hashpack.wallet?.accountId;

  return (
    <div className="wallet-button" ref={box}>
      {account ? (
        <>
          <button
            type="button"
            className="button button-ghost button-small"
            aria-expanded={open}
            aria-controls="wallet-menu"
            onClick={() => setOpen(!open)}
          >
            <span className="wallet-dot" aria-hidden="true" />
            <span className="visually-hidden">HashPack account </span>
            <code>{account}</code>
          </button>
          {open ? (
            <div id="wallet-menu" className="wallet-menu">
              <p>Connected on Hedera testnet.</p>
              <a
                href={`https://hashscan.io/testnet/account/${account}`}
                target="_blank"
                rel="noreferrer"
              >
                View on HashScan
              </a>
              <button
                type="button"
                className="button button-small"
                onClick={() => {
                  setOpen(false);
                  void hashpack.disconnect();
                }}
              >
                Disconnect
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <button
          type="button"
          className="button button-small"
          disabled={hashpack.connecting}
          onClick={() => {
            setErrorClosed(false);
            void hashpack.connect();
          }}
        >
          {hashpack.connecting ? "Connecting" : "Connect"}
          <span className="hide-narrow">HashPack</span>
        </button>
      )}
      {hashpack.error && !account && !errorClosed ? (
        <div className="wallet-menu" role="status">
          <p>{PAY_ERROR_TEXT[hashpack.error]}</p>
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={() => setErrorClosed(true)}
          >
            Close
          </button>
        </div>
      ) : null}
    </div>
  );
}
