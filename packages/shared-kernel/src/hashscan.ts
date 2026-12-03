const BASE = "https://hashscan.io/testnet";

// SDK ids look like "0.0.1@123.456"; HashScan wants "0.0.1-123-456". A bare consensus
// timestamp (how a scheduled refund is known) is already a valid HashScan transaction key.
export const hashscanTx = (txId: string): string => {
  const [account, time] = txId.split("@");
  return time
    ? `${BASE}/transaction/${account}-${time.replace(".", "-")}`
    : `${BASE}/transaction/${txId}`;
};

export const hashscanSchedule = (id: string) => `${BASE}/schedule/${id}`;
export const hashscanAccount = (id: string) => `${BASE}/account/${id}`;
export const hashscanTopic = (id: string) => `${BASE}/topic/${id}`;
