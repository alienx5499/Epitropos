export type AccountId = string & { readonly __brand: "AccountId" };
export type PaymentId = string & { readonly __brand: "PaymentId" };

// HIP-15 account checksum for Hedera testnet (ledger id 0x01), as wallets like HashPack append
// it ("0.0.123-vfmkw"). Same arithmetic as the Hedera SDK's EntityIdHelper.
const TESTNET_LEDGER = [0x01];
const checksum = (addr: string): string => {
  const p3 = 26 ** 3;
  const p5 = 26 ** 5;
  const w = 31;
  const d = [...addr].map((ch) => (ch === "." ? 10 : Number(ch)));
  let s = 0;
  let s0 = 0;
  let s1 = 0;
  d.forEach((v, i) => {
    s = (w * s + v) % p3;
    if (i % 2 === 0) s0 = (s0 + v) % 11;
    else s1 = (s1 + v) % 11;
  });
  let sh = 0;
  for (const b of [...TESTNET_LEDGER, 0, 0, 0, 0, 0, 0]) sh = (w * sh + b) % p5;
  let c = (((((addr.length % 5) * 11 + s0) * 11 + s1) * p3 + s + sh) % p5) * 1000003;
  c %= p5;
  let out = "";
  for (let i = 0; i < 5; i++) {
    out = String.fromCharCode(97 + (c % 26)) + out;
    c = Math.floor(c / 26);
  }
  return out;
};

// Accepts "0.0.123" or the checksummed "0.0.123-abcde", checks the checksum against testnet and
// returns the plain id, so the same account always compares equal however it was pasted.
export const parseAccountId = (s: string): AccountId => {
  const m = /^(0\.0\.\d+)(?:-([a-z]{5}))?$/.exec(s);
  if (!m?.[1]) throw new RangeError(`not a Hedera account id: "${s}"`);
  if (m[2] !== undefined && m[2] !== checksum(m[1])) {
    throw new RangeError(`account id checksum does not match testnet: "${s}"`);
  }
  return m[1] as AccountId;
};

// A payment id is the Hedera transaction id of the settled payment.
export const parsePaymentId = (s: string): PaymentId => {
  if (!/^\d+\.\d+\.\d+@\d+\.\d+$/.test(s)) throw new RangeError(`not a transaction id: "${s}"`);
  return s as PaymentId;
};
