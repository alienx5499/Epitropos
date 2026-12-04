import type { Hex } from "viem";

// ENSIP-31 payment-preference entries are ERC-7930 interoperable addresses (version 1):
// version(2) | chain type(2) | chain ref length(1) | chain ref | address length(1) | address.
// Hedera testnet is EVM chain id 296 on the eip155 chain type; native HBAR is the entry with no
// address, and an HTS token is its long-zero EVM address (shard 0, realm 0, token number).
export const HEDERA_TESTNET_CHAIN_ID = 296;
export const PAYMENT_PREFERENCE_KEY = "payment-preference";

const VERSION_AND_EIP155 = "00010000";

const byteHex = (n: number): string => n.toString(16).padStart(2, "0");

const entry = (chainId: number, addressHex: string): Hex => {
  const raw = chainId.toString(16);
  const ref = raw.length % 2 === 0 ? raw : `0${raw}`;
  return `0x${VERSION_AND_EIP155}${byteHex(ref.length / 2)}${ref}${byteHex(addressHex.length / 2)}${addressHex}`;
};

// `asset` is the promise's asset field: a Hedera token id, with 0.0.0 meaning HBAR.
export const paymentPreference = (asset: string): Hex => {
  const m = /^0\.0\.(\d+)$/.exec(asset);
  if (!m) throw new Error(`asset must be a Hedera token id, got ${asset}`);
  const num = BigInt(m[1] as string);
  return entry(HEDERA_TESTNET_CHAIN_ID, num === 0n ? "" : num.toString(16).padStart(40, "0"));
};
