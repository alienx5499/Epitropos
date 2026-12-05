import type { Light } from "@epitropos/escrow";
import type { healthViewModel } from "../server/status-view.ts";

// A small inked circle. Decorative: the words beside it carry the state.
const Dot = ({ light }: { light: Light }) => (
  <span className="dot" data-light={light} aria-hidden />
);

// The ledger's link to the status page.
export const StatusBadge = ({ light, text }: { light: Light; text: string }) => (
  <a className="status-badge" href="/status" data-light={light}>
    <Dot light={light} />
    <span className="badge-text">{text}</span>
    <span className="badge-go">View status →</span>
  </a>
);

export const StatusBoard = ({ vm }: { vm: ReturnType<typeof healthViewModel> }) => (
  <>
    <section className="sheet status-banner" data-light={vm.light} aria-labelledby="banner-title">
      <Dot light={vm.light} />
      <h2 id="banner-title">{vm.label}</h2>
      <p className="status-checked">{vm.checked}</p>
    </section>
    <section className="sheet" aria-label="Components">
      <ul className="component-list">
        {vm.components.map((c) => (
          <li key={c.key} className="component" data-light={c.light}>
            <Dot light={c.light} />
            <div className="component-main">
              <p className="component-name">
                {c.name} <span className="component-word">{c.word}</span>
              </p>
              <p className="component-text">{c.text}</p>
            </div>
            {c.latency ? <p className="component-latency">{c.latency}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  </>
);
