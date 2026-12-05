import { Analytics } from "@vercel/analytics/next";
import { GeistSerif } from "geist/font/serif";
import type { ReactNode } from "react";
import { WalletProvider } from "../components/wallet-provider.tsx";
import "./globals.css";
import "./chrome.css";
import "./pieces.css";
import "./hourglass.css";
import "./scenes.css";
import "./home.css";
import "./ledger.css";
import "./status.css";
import "./pages.css";
import "./loader.css";

const description =
  "Escrow for x402 agent payments on Hedera. A scheduled refund returns the money by itself unless the seller's answer keeps the promise in its ENS name.";

export const metadata = {
  // Absolute link previews need the public origin; APP_URL is the same value the demo pays to.
  metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
  title: { default: "Epitropos", template: "%s · Epitropos" },
  description,
  openGraph: { title: "Epitropos", description, type: "website" },
  twitter: { card: "summary_large_image", title: "Epitropos", description },
};

export const viewport = { themeColor: "#f2ede2" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={GeistSerif.variable}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <WalletProvider>{children}</WalletProvider>
        {/* Cookieless page views on Vercel Web Analytics. */}
        <Analytics />
      </body>
    </html>
  );
}
