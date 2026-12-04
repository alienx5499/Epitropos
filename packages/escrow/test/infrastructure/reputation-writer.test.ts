import { describe, expect, test } from "bun:test";
import { StaleWrite } from "../../src/application/errors.ts";
import type { ReputationStore } from "../../src/application/reputation-writer.ts";
import {
  applyVerdict,
  decodeReputation,
  emptyReputation,
  encodeReputation,
  REPUTATION_KEY,
} from "../../src/domain/reputation.ts";
import { EnsReputationWriter } from "../../src/infrastructure/ens/reputation-writer.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";

const AT = new Date("2026-12-07T09:00:00Z");
const NAME = "weather.epitropos.eth";

type Opts = {
  failWrite?: boolean;
  failRead?: boolean;
  ens?: string | null;
  store?: ReputationStore;
};

const setup = (opts: Opts = {}) => {
  const store = opts.store ?? new MemoryEscrowStore();
  const mirror = new Map<string, string>();
  if (opts.ens) mirror.set(NAME, opts.ens);
  const logs: string[] = [];
  const writes: { name: string; value: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const read = async (name: string, key: string) => {
    if (opts.failRead) throw new Error("boom https://rpc.example/v2/SECRETKEY");
    expect(key).toBe(REPUTATION_KEY);
    return mirror.get(name) ?? null;
  };
  const write = async (name: string, key: string, value: string) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    if (opts.failWrite) throw new Error("reverted https://rpc.example/v2/SECRETKEY");
    expect(key).toBe(REPUTATION_KEY);
    writes.push({ name, value });
    mirror.set(name, value);
  };
  const writer = new EnsReputationWriter(store, read, write, undefined, (l) => logs.push(l));
  const stored = async (name = NAME) => (await store.reputations([name])).get(name);
  return { writer, store, stored, mirror, logs, writes, maxInFlight: () => maxInFlight };
};

describe("EnsReputationWriter", () => {
  test("the store holds the verdict as soon as record resolves, the mirror follows", async () => {
    const { writer, stored, mirror } = setup();
    await writer.record(NAME, "pass", AT);
    expect((await stored())?.rep.passes).toBe(1);
    await writer.settled();
    expect(decodeReputation(mirror.get(NAME) as string, AT)?.passes).toBe(1);
  });

  test("verdicts accumulate through the store's version check", async () => {
    const { writer, stored } = setup();
    await writer.record(NAME, "pass", AT);
    await writer.record(NAME, "fail", AT);
    const hit = await stored();
    expect(hit?.version).toBe(2);
    expect(hit?.rep).toMatchObject({ passes: 1, fails: 1, lastVerdict: "fail", status: "active" });
  });

  test("the prune rule trips and the pruned state is mirrored", async () => {
    const { writer, stored, mirror } = setup();
    for (const v of ["fail", "cancelled_by_agent", "fail"] as const)
      await writer.record(NAME, v, AT);
    await writer.settled();
    expect((await stored())?.rep.status).toBe("pruned");
    expect(decodeReputation(mirror.get(NAME) as string, AT)?.status).toBe("pruned");
  });

  test("a burst of verdicts costs fewer transactions than verdicts, the latest state winning", async () => {
    const { writer, writes, mirror } = setup();
    await Promise.all(
      (["pass", "pass", "fail", "pass", "pass", "pass"] as const).map((v) =>
        writer.record(NAME, v, AT),
      ),
    );
    await writer.settled();
    expect(writes.length).toBeLessThan(6);
    expect(decodeReputation(mirror.get(NAME) as string, AT)).toMatchObject({
      passes: 5,
      fails: 1,
    });
  });

  test("one mirror write in flight at a time across sellers", async () => {
    const { writer, writes, maxInFlight } = setup();
    await Promise.all([
      writer.record(NAME, "pass", AT),
      writer.record("stale.epitropos.eth", "fail", AT),
      writer.record("sus.epitropos.eth", "fail", AT),
    ]);
    await writer.settled();
    expect(maxInFlight()).toBe(1);
    expect(writes.map((w) => w.name).sort()).toEqual([
      "stale.epitropos.eth",
      "sus.epitropos.eth",
      NAME,
    ]);
  });

  test("a failing mirror write does not throw, keeps the store, and logs no secret", async () => {
    const { writer, logs, stored } = setup({ failWrite: true });
    await expect(writer.record(NAME, "fail", AT)).resolves.toBeUndefined();
    await writer.settled();
    expect((await stored())?.rep.fails).toBe(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("SECRETKEY");
  });

  test("an unreadable ENS record is rebuilt from the store, not skipped", async () => {
    const { writer, mirror, stored } = setup({ ens: '{"v":9}' });
    await writer.record(NAME, "pass", AT);
    await writer.settled();
    expect((await stored())?.rep.passes).toBe(1);
    expect(decodeReputation(mirror.get(NAME) as string, AT)?.passes).toBe(1);
  });

  test("an ENS read failure does not stop the first verdict from being stored and mirrored", async () => {
    const { writer, stored, writes } = setup({ failRead: true });
    await writer.record(NAME, "pass", AT);
    await writer.settled();
    expect((await stored())?.rep.passes).toBe(1);
    expect(writes).toHaveLength(1);
  });

  test("a seller the store has not seen starts from a valid ENS record", async () => {
    const seeded = encodeReputation(applyVerdict(emptyReputation(), "pass", AT));
    const { writer, stored } = setup({ ens: seeded });
    await writer.record(NAME, "fail", AT);
    expect((await stored())?.rep).toMatchObject({ passes: 1, fails: 1 });
  });

  test("a stale version is retried, other store errors are logged and not thrown", async () => {
    const inner = new MemoryEscrowStore();
    let first = true;
    const racing: ReputationStore = {
      reputations: (n) => inner.reputations(n),
      saveReputation: async (s, r, v) => {
        if (first) {
          first = false;
          await inner.saveReputation(s, applyVerdict(emptyReputation(), "pass", AT), 0);
          throw new StaleWrite(s);
        }
        return inner.saveReputation(s, r, v);
      },
    };
    const a = setup({ store: racing });
    await a.writer.record(NAME, "fail", AT);
    expect((await a.stored())?.rep).toMatchObject({ passes: 1, fails: 1 });

    const broken: ReputationStore = {
      reputations: async () => {
        throw new Error("db down https://u:p@db.example");
      },
      saveReputation: async () => {},
    };
    const b = setup({ store: broken });
    await expect(b.writer.record(NAME, "fail", AT)).resolves.toBeUndefined();
    expect(b.writes).toHaveLength(0);
    expect(b.logs[0]).not.toContain("u:p");
  });

  test("a bad seller name is logged, not thrown", async () => {
    const { writer, logs } = setup();
    await expect(writer.record("bad name!.eth", "pass", AT)).resolves.toBeUndefined();
    expect(logs).toHaveLength(1);
  });
});
