import type { LedgerViewModel } from "../server/ledger-view.ts";

export function LedgerTable({ vm }: { vm: LedgerViewModel }) {
  return (
    <>
      <div className="table-scroll">
        <table className="ledger">
          <thead>
            <tr>
              <th scope="col">When (UTC)</th>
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
                <td className="figure">{r.at}</td>
                <td>
                  <span className="kind" data-kind={r.kind}>
                    {r.kind}
                  </span>
                </td>
                <td className="figure">{r.payer}</td>
                <td className="figure num">{r.hbar}</td>
                <td>
                  <a className="figure" href={r.txHref} target="_blank" rel="noreferrer">
                    {r.txId}
                  </a>
                  {r.verifyHref ? (
                    <a className="verify" href={r.verifyHref} target="_blank" rel="noreferrer">
                      Verify on Bitcoin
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
            <a className="button button-ghost" href={vm.newerHref} rel="prev">
              Newer
            </a>
          ) : null}
          <span className="ledger-page-no">Page {vm.page}</span>
          {vm.olderHref ? (
            <a className="button button-ghost" href={vm.olderHref} rel="next">
              Older
            </a>
          ) : null}
        </nav>
      ) : null}
    </>
  );
}
