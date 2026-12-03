// Scripts read secrets from the environment only, and name a missing variable without its value.
export const need = (name: string): string => {
  const v = process.env[name];
  if (v === undefined || v === "") throw new Error(`missing env var ${name}`);
  return v;
};

export const hashscanTx = (txId: string) => {
  const [account, time] = txId.split("@");
  return `https://hashscan.io/testnet/transaction/${account}-${time?.replace(".", "-")}`;
};
