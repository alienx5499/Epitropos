export type PayerCount = {
  readonly payers: number;
  readonly accounts: number;
  readonly unverified: number;
};

// Accounts one wallet created and funded count as one payer. An account whose creation cannot be
// found is unverified and left out of the payer count, so a hidden funder cannot pass as a stranger.
export const countPayers = (
  accounts: readonly string[],
  funders: ReadonlyMap<string, string>,
): PayerCount => {
  const distinct = new Set(accounts);
  const groups = new Set<string>();
  let unverified = 0;
  for (const a of distinct) {
    const funder = funders.get(a);
    if (funder === undefined) unverified++;
    else groups.add(funder);
  }
  return { payers: groups.size, accounts: distinct.size, unverified };
};

export const payersNote = (c: PayerCount): string => {
  if (c.accounts === 0) return "No outside payer yet";
  const noun = c.payers === 1 ? "outside payer" : "outside payers";
  if (c.payers === c.accounts) return `${c.payers} ${noun}`;
  const extra = c.unverified > 0 ? `, ${c.unverified} unverified` : "";
  return `${c.payers} ${noun} (${c.accounts} accounts${extra})`;
};
