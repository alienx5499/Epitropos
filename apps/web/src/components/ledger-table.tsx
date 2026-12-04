import type { LedgerViewModel } from "../server/ledger-view.ts";

export function LedgerTable({ vm }: { vm: LedgerViewModel }) {
  return (
    <>
      <table className="ledger">
        <thead>
          <tr>
            <th>When (UTC)</th>
            <th>Kind</th>
            <th>Payer</th>
            <th className="num">HBAR</th>
            <th>Transaction</th>
          </tr>
        </thead>
        <tbody>
          {vm.rows.map((r) => (
            <tr key={r.key}>
              <td className="mono">{r.at}</td>
              <td>{r.kind}</td>
              <td className="mono">{r.payer}</td>
              <td className="mono num">{r.hbar}</td>
              <td>
                <a className="mono" href={r.txHref} target="_blank" rel="noreferrer">
                  {r.txId}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {vm.nextHref ? (
        <p>
          <a href={vm.nextHref}>Next page</a>
        </p>
      ) : null}
    </>
  );
}
