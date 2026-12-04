"use client";

import { useEffect, useState } from "react";
import type { Wallet } from "./hashpack.ts";
import { errorKind, type PayErrorKind } from "./visitor-pay.ts";

// The visitor's HashPack session. The wallet library loads only on the first Connect.
export function useHashpack(projectId: string) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<PayErrorKind | null>(null);

  // WalletConnect keeps its session in localStorage under "wc@2:" keys. Only when one exists is the
  // wallet library loaded on page load, so first-time visitors still get a light page.
  useEffect(() => {
    let hasSession = false;
    try {
      hasSession = Object.keys(window.localStorage).some((k) => k.startsWith("wc@2:"));
    } catch {
      return;
    }
    if (!hasSession) return;
    let live = true;
    // Shown as "connecting" while the saved session loads, so the button never flashes Connect.
    setConnecting(true);
    import("./hashpack.ts")
      .then(({ restoreHashpack }) => restoreHashpack(projectId))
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
