export type PayerCount = { readonly payers: number; readonly accounts: number };

// Accounts one wallet created and funded count as one payer. An account whose funder is not known
// counts as its own payer, so the count can only err high, never merge strangers.
export const countPayers = (
  accounts: readonly string[],
  funders: ReadonlyMap<string, string>,
): PayerCount => {
  const distinct = new Set(accounts);
  const groups = new Set([...distinct].map((a) => funders.get(a) ?? a));
  return { payers: groups.size, accounts: distinct.size };
};

export const payersNote = (c: PayerCount): string => {
  if (c.accounts === 0) return "No outside payer yet";
  const noun = c.payers === 1 ? "outside payer" : "outside payers";
  return c.payers === c.accounts
    ? `${c.payers} ${noun}`
    : `${c.payers} ${noun} (${c.accounts} accounts)`;
};
