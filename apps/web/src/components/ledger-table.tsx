import Link from "next/link";
import type { LedgerViewModel } from "../server/ledger-view.ts";
import { LocalTime } from "./local-time.tsx";

export function LedgerTable({ vm }: { vm: LedgerViewModel }) {
  return (
    <>
      <div className="table-scroll">
        <table className="ledger">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Kind</th>
              <th scope="col">Payer</th>
              <th scope="col" className="num">
                HBAR
              </th>
              <th scope="col">Transaction</th>
            </tr>
          </thead>
          <tbody>
            {vm.rows.map((r) => (
              <tr key={r.key}>
                <td className="figure">
                  <LocalTime iso={r.at} date />
                </td>
                <td>
                  <span className="kind" data-kind={r.kind}>
                    {r.kind}
                  </span>
                </td>
                <td className="figure">{r.payer}</td>
                <td className="figure num" title={`${r.exact} HBAR`}>
                  {r.hbar}
                </td>
                <td>
                  <a className="figure" href={r.txHref} target="_blank" rel="noreferrer">
                    {r.txId}
                  </a>
                  {r.verifyHref ? (
                    <a className="verify" href={r.verifyHref} target="_blank" rel="noreferrer">
                      Verify receipt
                    </a>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {vm.rows.length === 0 ? <p className="ledger-empty">No entries yet.</p> : null}
      {vm.olderHref || vm.newerHref ? (
        <nav className="ledger-next" aria-label="Entries pages">
          {vm.newerHref ? (
            <Link className="button button-ghost" href={vm.newerHref} rel="prev" scroll={false}>
              Newer
            </Link>
          ) : null}
          <span className="ledger-page-no">
            Page {vm.page} of {vm.pages}
          </span>
          {vm.olderHref ? (
            <Link className="button button-ghost" href={vm.olderHref} rel="next" scroll={false}>
              Older
            </Link>
          ) : null}
        </nav>
      ) : null}
      <nav className="ledger-sizes" aria-label="Rows per page">
        <span className="ledger-page-no">Rows per page</span>
        {vm.sizes.map((s) => (
          <Link
            key={s.size}
            className="ledger-size"
            href={s.href}
            scroll={false}
            aria-current={s.current ? "page" : undefined}
          >
            {s.size}
          </Link>
        ))}
      </nav>
    </>
  );
}
