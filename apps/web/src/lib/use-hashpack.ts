"use client";

import { useState } from "react";
import type { Wallet } from "./hashpack.ts";
import { errorKind, type PayErrorKind } from "./visitor-pay.ts";

// The visitor's HashPack session. The wallet library loads only on the first Connect.
export function useHashpack(projectId: string) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<PayErrorKind | null>(null);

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
