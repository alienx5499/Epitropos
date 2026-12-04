"use client";

import { createContext, type ReactNode, useContext } from "react";
import { useHashpack } from "../lib/use-hashpack.ts";

const PROJECT_ID = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "";

type HashpackSession = ReturnType<typeof useHashpack> & { enabled: boolean };

const WalletContext = createContext<HashpackSession | null>(null);

// One HashPack session for the whole page, shared by the masthead button and the demo panel.
// Without a Reown project id there is no wallet option anywhere.
export function WalletProvider({ children }: { children: ReactNode }) {
  const session = useHashpack(PROJECT_ID);
  return (
    <WalletContext.Provider value={{ ...session, enabled: PROJECT_ID !== "" }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): HashpackSession {
  const session = useContext(WalletContext);
  if (!session) throw new Error("useWallet needs a WalletProvider above it");
  return session;
}
