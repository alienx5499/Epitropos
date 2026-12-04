import { describe, expect, test } from "bun:test";
import type { Hex } from "viem";
import {
  applyVerdict,
  decodeReputation,
  emptyReputation,
  REPUTATION_KEY,
  type ReputationVerdict,
} from "../../src/domain/reputation.ts";
import { EnsReputationMirror } from "../../src/infrastructure/ens/reputation-mirror.ts";

const AT = new Date("2026-12-07T09:00:00Z");
const NAME = "weather.epitropos.eth";
const SELLERS = [NAME, "stale.epitropos.eth", "sus.epitropos.eth"];
const resolverOf = (name: string) =>
  `0x${(SELLERS.indexOf(name) + 1).toString().padStart(40, "0")}` as Hex;

const rep = (...vs: ReputationVerdict[]) =>
  vs.reduce((r, v) => applyVerdict(r, v, AT), emptyReputation());

const setup = (o: { live?: (name: string) => Hex | null; failWrite?: boolean } = {}) => {
  let t = 0;
  const logs: string[] = [];
  const writes: { to: Hex; name: string; value: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const mirror = new EnsReputationMirror(
    async (to, name, key, value) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      if (o.failWrite) throw new Error("reverted https://rpc.example/v2/SECRETKEY");
      expect(key).toBe(REPUTATION_KEY);
      writes.push({ to, name, value });
    },
    async (name) => (o.live ?? resolverOf)(name),
    {
      sellers: new Set([...SELLERS, "other.eth"]),
      resolvers: new Map([...SELLERS, "other.eth"].map((n) => [n, resolverOf(n)])),
      now: () => t,
    },
    (l) => logs.push(l),
  );
  return { mirror, logs, writes, advance: (ms: number) => (t += ms), max: () => maxInFlight };
};

describe("EnsReputationMirror", () => {
  test("an allowlisted seller is written to its pinned resolver", async () => {
    const { mirror, writes } = setup();
    mirror.publish(NAME, rep("pass"));
    await mirror.settled();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.to).toBe(resolverOf(NAME));
    expect(decodeReputation(writes[0]?.value as string, AT)?.passes).toBe(1);
  });

  test("a seller off the allowlist or outside epitropos.eth gets no write", async () => {
    const { mirror, writes, logs } = setup();
    mirror.publish("stranger.epitropos.eth", rep("fail"));
    mirror.publish("other.eth", rep("fail"));
    mirror.publish("bad name!.eth", rep("fail"));
    await mirror.settled();
    expect(writes).toHaveLength(0);
    expect(logs).toHaveLength(3);
  });

  test("a resolver that is not the published one is refused", async () => {
    const { mirror, writes, logs } = setup({ live: () => `0x${"9".repeat(40)}` });
    mirror.publish(NAME, rep("pass"));
    await mirror.settled();
    expect(writes).toHaveLength(0);
    expect(logs[0]).toContain("write refused");
  });

  test("one write per seller per minute; a later verdict carries the queued state", async () => {
    const { mirror, writes, advance } = setup();
    mirror.publish(NAME, rep("pass"));
    await mirror.settled();
    mirror.publish(NAME, rep("pass", "fail"));
    await mirror.settled();
    expect(writes).toHaveLength(1);
    advance(60_000);
    mirror.publish(NAME, rep("pass", "fail", "pass"));
    await mirror.settled();
    expect(writes).toHaveLength(2);
    expect(decodeReputation(writes[1]?.value as string, AT)?.passes).toBe(2);
  });

  test("one write in flight at a time across sellers", async () => {
    const { mirror, writes, max } = setup();
    for (const n of SELLERS) mirror.publish(n, rep("fail"));
    await mirror.settled();
    expect(max()).toBe(1);
    expect(writes.map((w) => w.name).sort()).toEqual([...SELLERS].sort());
  });

  test("a failing write is logged without secrets and never thrown", async () => {
    const { mirror, logs } = setup({ failWrite: true });
    expect(() => mirror.publish(NAME, rep("fail"))).not.toThrow();
    await mirror.settled();
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("SECRETKEY");
  });
});
