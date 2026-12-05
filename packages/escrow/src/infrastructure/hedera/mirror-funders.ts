export type CreateTx = { transaction_id: string; entity_id: string | null };

// The account record names its own creation time, so the creating transaction is found directly
// however many accounts this account has created since.
export const accountCreatedPath = (account: string) =>
  `/api/v1/accounts/${account}?transactions=false`;

// The payer of the transaction that created `account`; mirror ids read "0.0.payer-seconds-nanos".
// entity_id must match, so a transaction that does not name this account is never read as its creation.
export const funderFrom = (
  account: string,
  txs: readonly CreateTx[] | undefined,
): string | null => {
  const created = txs?.find((t) => t.entity_id === account);
  return created ? (created.transaction_id.split("-")[0] ?? null) : null;
};
