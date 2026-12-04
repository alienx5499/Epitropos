const BASE = "https://signet.tachibtcscan.com";

export const tachiscanTx = (hash: string) => `${BASE}/tx/${hash}`;
export const tachiscanContract = (address: string) => `${BASE}/evm/contract/${address}`;
