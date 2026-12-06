import { feeOf, type Money, sub, tinybar } from "@epitropos/shared-kernel";

// The seller's commission on a passed check, in basis points: 300 is three percent.
export const FEE_BPS = 300n;

// 0.5 HBAR floor: one check costs Epitropos about 0.26 HBAR in Hedera fees whatever the price
// (the schedule create is most of it), and only passes earn, so a pass also covers a failed check.
export const MIN_FEE_TINYBARS = 50_000_000n;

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
