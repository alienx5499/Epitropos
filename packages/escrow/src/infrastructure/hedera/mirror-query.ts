import { safeErrorText } from "@epitropos/shared-kernel";

export const MIRROR_PAGE = 100;
const FEE_CONCURRENCY = 5;

// Runs `fn` over `items`, at most FEE_CONCURRENCY at once. An item that fails is skipped, so one
// mirror hiccup does not throw away the rest; callers treat a missing answer as "not known yet".
export const eachCapped = async (
  items: readonly string[],
  fn: (item: string) => Promise<void>,
): Promise<void> => {
  const queue = [...items];
  const failed: string[] = [];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await fn(item);
      } catch (e) {
        failed.push(safeErrorText(e));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FEE_CONCURRENCY, queue.length) }, worker));
  if (failed.length > 0) console.warn(`mirror: ${failed.length} lookups skipped: ${failed[0]}`);
};

// Mirror timestamps are "seconds.nanos"; millisecond precision is enough for display and order.
export const fromStamp = (s: string) => new Date(Math.floor(Number(s) * 1000));

// "0.0.1@123.456" is the SDK form; the mirror wants "0.0.1-123-456".
export const mirrorTxPath = (id: string) => {
  if (!id.includes("@")) return `/api/v1/transactions?timestamp=${id}`;
  const [account, time] = id.split("@");
  return `/api/v1/transactions/${account}-${time?.replace(".", "-")}`;
};

// "0.0.1-123-000000456" is the mirror form; the SDK prints "0.0.1@123.000000456".
export const sdkTxId = (id: string) => {
  const [account, secs, nanos] = id.split("-");
  return `${account}@${secs}.${nanos}`;
};

// The account's successful transactions of one kind inside a time window, oldest first.
export const windowPath = (
  account: string,
  filter: Record<string, string>,
  q: { from: Date; until: Date },
) => {
  const params = new URLSearchParams({
    "account.id": account,
    ...filter,
    result: "success",
    order: "asc",
    limit: String(MIRROR_PAGE),
  });
  params.append("timestamp", `gte:${Math.floor(q.from.getTime() / 1000)}`);
  params.append("timestamp", `lte:${Math.ceil(q.until.getTime() / 1000)}`);
  return `/api/v1/transactions?${params}`;
};
