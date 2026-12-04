import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { safeErrorText } from "@epitropos/shared-kernel";
import type { SellerGateway } from "../../application/ports.ts";
import type { SellerResponse } from "../../domain/check.ts";

// Seller answers are judged, not trusted, so a body larger than this is cut off unread.
const MAX_BODY_BYTES = 256 * 1024;

export type Resolve = (host: string) => Promise<string[]>;
export type Transport = (req: {
  ip: string;
  url: URL;
  signal: AbortSignal;
  maxBytes: number;
}) => Promise<{ status: number; text: string }>;

const v4 = (ip: string): number => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);

const inV4 = (ip: string, base: string, bits: number): boolean =>
  Math.floor(v4(ip) / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits));

const PRIVATE_V4: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3],
];

// The seller URL comes from an ENS record anyone can write, so every address it resolves to
// must be on the public internet before the escrow connects to it.
export const isPublicAddress = (ip: string): boolean => {
  const family = isIP(ip);
  if (family === 4) return !PRIVATE_V4.some(([base, bits]) => inV4(ip, base, bits));
  if (family !== 6) return false;
  const lower = ip.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPublicAddress(mapped[1]);
  if (lower === "::" || lower === "::1") return false;
  const first = Number.parseInt(lower.split(":")[0] || "0", 16);
  const linkLocal = (first & 0xffc0) === 0xfe80;
  const uniqueLocal = (first & 0xfe00) === 0xfc00;
  const multicast = (first & 0xff00) === 0xff00;
  return !(linkLocal || uniqueLocal || multicast);
};

const dnsResolve: Resolve = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

// Connects to the address that was checked, so a second DNS answer cannot swap in a private
// one; SNI, certificate check and Host still use the seller's own name.
const pinnedHttps: Transport = ({ ip, url, signal, maxBytes }) =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        host: ip,
        servername: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: { host: url.hostname, accept: "application/json" },
        signal,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size <= maxBytes) chunks.push(c);
          else res.destroy();
        });
        res.on("close", () =>
          resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });

const parseBody = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const isTimeout = (e: unknown) =>
  (e instanceof DOMException || e instanceof Error) &&
  (e.name === "TimeoutError" || e.name === "AbortError");

export class SellerClient implements SellerGateway {
  private readonly resolve: Resolve;
  private readonly transport: Transport;
  private readonly allowLocal: boolean;

  constructor(o: { resolve?: Resolve; transport?: Transport; allowLocal?: boolean } = {}) {
    this.resolve = o.resolve ?? dnsResolve;
    this.transport = o.transport ?? pinnedHttps;
    this.allowLocal = o.allowLocal ?? false;
  }

  // No retry: a second try would hide a slow first answer, which is itself a broken promise.
  async call(endpoint: URL, timeoutMs: number): Promise<SellerResponse> {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const local =
        this.allowLocal && endpoint.protocol === "http:" && endpoint.hostname === "localhost";
      const { status, text } = local
        ? await this.localFetch(endpoint, signal)
        : await this.publicFetch(endpoint, signal);
      return { status, latencyMs: elapsed(), body: parseBody(text), timedOut: false };
    } catch (e) {
      if (!isTimeout(e))
        console.warn(`seller call to ${endpoint.host} failed: ${safeErrorText(e)}`);
      return { status: 0, latencyMs: elapsed(), body: null, timedOut: isTimeout(e) };
    }
  }

  private async publicFetch(url: URL, signal: AbortSignal) {
    if (url.protocol !== "https:") throw new Error("seller endpoint must be https");
    if (url.port !== "" && url.port !== "443") throw new Error("seller endpoint must use port 443");
    if (isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0) throw new Error("seller host is an IP");
    const addrs = await this.resolve(url.hostname);
    const ip = addrs[0];
    if (!ip || !addrs.every(isPublicAddress)) throw new Error("seller host is not public");
    return this.transport({ ip, url, signal, maxBytes: MAX_BODY_BYTES });
  }

  private async localFetch(url: URL, signal: AbortSignal) {
    const res = await fetch(url, {
      signal,
      redirect: "manual",
      headers: { accept: "application/json" },
    });
    return { status: res.status, text: (await res.text()).slice(0, MAX_BODY_BYTES) };
  }
}
