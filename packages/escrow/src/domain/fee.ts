import { feeOf, type Money, sub, tinybar } from "@epitropos/shared-kernel";

// Platform fee rate in basis points: 200 is two percent.
export const FEE_BPS = 200n;

// 0.25 HBAR floor per check: covers the Hedera fees one check costs (schedule create,
// delete or scheduled transfer, payout and log message) at an HBAR price down to about 5 cents.
export const MIN_FEE_TINYBARS = 25_000_000n;

export const splitPayment = (price: Money): { fee: Money; seller: Money } => {
  const percent = feeOf(price, FEE_BPS);
  // The floor is in tinybars, so it only applies to HBAR prices.
  const wanted =
    price.asset === "HBAR" && percent.minor < MIN_FEE_TINYBARS
      ? tinybar(MIN_FEE_TINYBARS)
      : percent;
  // A price under the floor never gives the seller a negative share.
  const fee = wanted.minor > price.minor ? price : wanted;
  return { fee, seller: sub(price, fee) };
};
