"use client";

import { type CSSProperties, useState } from "react";
import { Art } from "./art.tsx";

// Each part of the system, where it stands on the map (percent of the picture) and what it does.
const PARTS = [
  {
    key: "buyer",
    name: "Buyer agent",
    at: [9.2, 49.5],
    text: "Any x402 client. It asks for one paid call and pays the price the seller's promise names.",
  },
  {
    key: "x402",
    name: "x402",
    at: [26.5, 51],
    text: "The payment handshake. The x402 facilitator settles the buyer's payment into the escrow account on Hedera testnet.",
  },
  {
    key: "escrow",
    name: "Epitropos escrow",
    at: [49, 43.5],
    text: "Holds the payment, calls the seller and checks the answer. The promise is checked, then an AI judge running on Groq reads the answer against an independent price and can pull the money back early. A pass pays the seller, less a 3% fee; a fail refunds the full price.",
  },
  {
    key: "refund",
    name: "Scheduled refund",
    at: [44.6, 14],
    text: "A Hedera scheduled transfer back to the buyer, set when the payment lands. It runs at expiry unless a pass deletes it first.",
  },
  {
    key: "log",
    name: "HCS log",
    at: [65, 24],
    text: "A Hedera Consensus Service topic. Every verdict is appended to it, pass, fail or judge cancel, with the judge's reason.",
  },
  {
    key: "promise",
    name: "ENS promise",
    at: [71, 54],
    text: "A text record on Sepolia under eth.epitropos.promise: the price, the fields, how fresh, how fast and the refund window.",
  },
  {
    key: "seller",
    name: "Seller API",
    at: [90.8, 51.5],
    text: "The https endpoint named in the seller's ENS records. Its answer is what gets checked and judged.",
  },
  {
    key: "store",
    name: "Neon store",
    at: [49.2, 86.5],
    text: "Postgres on Neon. Every escrow and every ledger entry is kept here.",
  },
  {
    key: "receipts",
    name: "Bitcoin receipts",
    at: [91.6, 9.5],
    text: "When receipts are switched on, each final outcome is also written to a contract on Bitcoin Signet through Tachi.",
  },
] as const;

type Key = (typeof PARTS)[number]["key"];

// The architecture picture as a map: pick a part on the picture or in the list to read what it does.
export function SystemMap() {
  const [open, setOpen] = useState<Key>("escrow");
  return (
    <div className="map-grid">
      <figure className="taped map-plate">
        <div className="map-art">
          <Art
            name="map"
            widths={[1200, 2400, 3600]}
            ratio={[4800, 3000]}
            sizes="(min-width: 900px) 62vw, 100vw"
            alt="An illustrated map of a tidal flat. Causeways join a buyer's landing, an x402 toll arch, the Epitropos escrow house, a Neon vault, a Hedera hourglass tower, a records house, an ENS banner, a seller's stall and a lighthouse."
          />
          {PARTS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="map-spot"
              style={{ "--x": `${p.at[0]}%`, "--y": `${p.at[1]}%` } as CSSProperties}
              aria-label={p.name}
              aria-pressed={open === p.key}
              // The list beside the picture is the keyboard path; these spots repeat it for a pointer.
              tabIndex={-1}
              onClick={() => setOpen(p.key)}
            />
          ))}
        </div>
      </figure>
      <ul className="map-parts">
        {PARTS.map((p) => (
          <li key={p.key} data-open={open === p.key || undefined}>
            <button type="button" aria-expanded={open === p.key} onClick={() => setOpen(p.key)}>
              {p.name}
            </button>
            <p hidden={open !== p.key}>{p.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
