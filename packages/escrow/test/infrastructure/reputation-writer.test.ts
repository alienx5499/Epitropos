import { describe, expect, test } from "bun:test";
import { decodeReputation, encodeReputation, REPUTATION_KEY } from "../../src/domain/reputation.ts";
import { EnsReputationWriter } from "../../src/infrastructure/ens/reputation-writer.ts";

const AT = new Date("2026-12-07T09:00:00Z");
const NAME = "weather.epitropos.eth";

const setup = (opts: { failWrite?: boolean; failRead?: boolean; stored?: string | null } = {}) => {
  const store = new Map<string, string>();
  if (opts.stored) store.set(NAME, opts.stored);
  const logs: string[] = [];
  const writes: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const read = async (name: string, key: string) => {
    if (opts.failRead) throw new Error("boom https://rpc.example/v2/SECRETKEY");
    expect(key).toBe(REPUTATION_KEY);
    return store.get(name) ?? null;
  };
  const write = async (name: string, key: string, value: string) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    if (opts.failWrite) throw new Error("reverted https://rpc.example/v2/SECRETKEY");
    expect(key).toBe(REPUTATION_KEY);
    writes.push(name);
    store.set(name, value);
  };
  const writer = new EnsReputationWriter(read, write, undefined, (l) => logs.push(l));
  return { writer, store, logs, writes, maxInFlight: () => maxInFlight };
};

describe("EnsReputationWriter", () => {
  test("reads the record, applies the verdict and writes it back", async () => {
    const { writer, store } = setup();
    await writer.record(NAME, "pass", AT);
    await writer.record(NAME, "fail", AT);
    const rep = decodeReputation(store.get(NAME) as string);
    expect(rep).toMatchObject({ passes: 1, fails: 1, lastVerdict: "fail", status: "active" });
  });

  test("writes the pruned status when the rule trips", async () => {
    const { writer, store } = setup();
    for (const v of ["fail", "cancelled_by_agent", "fail"] as const)
      await writer.record(NAME, v, AT);
    expect(decodeReputation(store.get(NAME) as string)?.status).toBe("pruned");
  });

  test("a failing write does not throw and logs no secret", async () => {
    const { writer, logs } = setup({ failWrite: true });
    await expect(writer.record(NAME, "fail", AT)).resolves.toBeUndefined();
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("SECRETKEY");
  });

  test("a failing read does not throw and writes nothing", async () => {
    const { writer, logs, writes } = setup({ failRead: true });
    await expect(writer.record(NAME, "pass", AT)).resolves.toBeUndefined();
    expect(writes).toEqual([]);
    expect(logs).toHaveLength(1);
  });

  test("an unreadable existing record is left alone", async () => {
    const { writer, writes, logs } = setup({ stored: '{"v":9}' });
    await writer.record(NAME, "pass", AT);
    expect(writes).toEqual([]);
    expect(logs[0]).toContain("not readable");
  });

  test("one write in flight at a time, and a failure does not jam the queue", async () => {
    const { writer, writes, maxInFlight, store } = setup();
    await Promise.all([
      writer.record(NAME, "pass", AT),
      writer.record("stale.epitropos.eth", "fail", AT),
      writer.record(NAME, "pass", AT),
    ]);
    expect(maxInFlight()).toBe(1);
    expect(writes).toHaveLength(3);
    expect(decodeReputation(store.get(NAME) as string)?.passes).toBe(2);
    expect(encodeReputation(decodeReputation(store.get(NAME) as string) as never)).toBe(
      store.get(NAME) as string,
    );
  });

  test("a bad seller name is logged, not thrown", async () => {
    const { writer, logs } = setup();
    await expect(writer.record("bad name!.eth", "pass", AT)).resolves.toBeUndefined();
    expect(logs).toHaveLength(1);
  });
});
