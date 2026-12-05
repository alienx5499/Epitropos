export type CreateTx = { transaction_id: string; entity_id: string | null };

export const funderPath = (account: string) =>
  `/api/v1/transactions?account.id=${account}&transactiontype=CRYPTOCREATEACCOUNT&result=success&order=asc&limit=5`;

// The payer of the transaction that created `account`; mirror ids read "0.0.payer-seconds-nanos".
// A listing can also hold creations that merely credit the account, so entity_id must match.
export const funderFrom = (
  account: string,
  txs: readonly CreateTx[] | undefined,
): string | null => {
  const created = txs?.find((t) => t.entity_id === account);
  return created ? (created.transaction_id.split("-")[0] ?? null) : null;
};
