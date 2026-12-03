import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Epitropos",
  description: "x402 escrow on Hedera with a refund clock that fires on its own.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
