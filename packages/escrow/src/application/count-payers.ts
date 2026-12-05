import { countPayers, type PayerCount } from "../domain/payers.ts";
import type { AccountFunders } from "./ports.ts";

export const countOutsidePayers = async (
  deps: { readonly funders: AccountFunders },
  accounts: readonly string[],
): Promise<PayerCount> => countPayers(accounts, await deps.funders.funders(accounts));
