export type AccountId = string & { readonly __brand: "AccountId" };
export type PaymentId = string & { readonly __brand: "PaymentId" };

export const parseAccountId = (s: string): AccountId => {
  if (!/^0\.0\.\d+$/.test(s)) throw new RangeError(`not a Hedera account id: "${s}"`);
  return s as AccountId;
};

// A payment id is the Hedera transaction id of the settled payment.
export const parsePaymentId = (s: string): PaymentId => {
  if (!/^\d+\.\d+\.\d+@\d+\.\d+$/.test(s)) throw new RangeError(`not a transaction id: "${s}"`);
  return s as PaymentId;
};
