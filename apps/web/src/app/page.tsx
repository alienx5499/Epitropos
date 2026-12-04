import { DemoPanel } from "../components/demo-panel.tsx";
import { VisitorBuy } from "../components/visitor-buy.tsx";

export default function Home() {
  return (
    <main>
      <nav className="top">
        <a href="/">Demo</a>
        <a href="/ledger">Ledger</a>
      </nav>
      <h1>Epitropos</h1>
      <p className="lede">
        An x402 escrow on Hedera. Your payment waits in escrow while the seller's answer is checked
        against the promise it published on ENS. A pass pays the seller. A fail needs nobody: a
        scheduled refund returns your money by itself.
      </p>
      <DemoPanel />
      <VisitorBuy seller={process.env.DEMO_GOOD_SELLER || "weather.epitropos.eth"} />
    </main>
  );
}
