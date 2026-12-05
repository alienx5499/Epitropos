"use client";

import { useEffect, useState } from "react";
import type { Wallet } from "./hashpack.ts";
import { errorKind, type PayErrorKind } from "./visitor-pay.ts";

// The visitor's HashPack session. The wallet library loads only on the first Connect.
export function useHashpack(projectId: string) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<PayErrorKind | null>(null);

  // WalletConnect keeps its sessions in an IndexedDB database. Only a browser that already has it
  // loads the wallet library on page load, so first-time visitors still get a light page.
  useEffect(() => {
    let live = true;
    const hasSession = async () => {
      try {
        const dbs = (await indexedDB.databases?.()) ?? [];
        return dbs.some((d) => d.name === "WALLET_CONNECT_V2_INDEXED_DB");
      } catch {
        return false;
      }
    };
    hasSession()
      .then((saved) => {
        if (!saved || !live) return null;
        // Shown as "connecting" while the saved session loads, so the button never flashes Connect.
        setConnecting(true);
        return import("./hashpack.ts");
      })
      .then((m) => (m ? m.restoreHashpack(projectId) : null))
      .then((w) => {
        if (live && w) setWallet(w);
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setConnecting(false);
      });
    return () => {
      live = false;
    };
  }, [projectId]);

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const { connectHashpack } = await import("./hashpack.ts");
      const r = await connectHashpack(projectId);
      if (r.ok) setWallet(r.wallet);
      else setError(r.error);
    } catch (e) {
      setError(errorKind(e));
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    await wallet?.disconnect();
    setWallet(null);
  };

  return { wallet, connecting, error, connect, disconnect };
}
