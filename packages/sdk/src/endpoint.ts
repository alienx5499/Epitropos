import { type TextReader, viemTextReader } from "./ens-text.ts";
import { EndpointNotFoundError } from "./errors.ts";

export type EndpointSource = {
  readonly endpoint?: string;
  readonly ensRpcUrl?: string;
  // Seam for tests and for teams with their own ENS reader.
  readonly readText?: TextReader;
};

export const ESCROW_ENS_NAME = "epitropos.eth";
// The SDK is installed outside this repo, so it keeps its own copy; a test pins it to shared-kernel.
export const ENDPOINT_KEY = "agent-endpoint[web]";

const textReaderFor = (src: EndpointSource): TextReader => {
  if (src.readText) return src.readText;
  if (!src.ensRpcUrl) {
    throw new Error("pass endpoint, ensRpcUrl or readText: the package reads no env");
  }
  return viemTextReader(src.ensRpcUrl);
};

// The base comes from ENS or the caller and decides where money is sent, so it must be an https
// URL on the paid-call path. Plain http is allowed only for a loopback host during local runs.
export const checkEndpoint = (base: string): string => {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error("escrow endpoint is not a valid URL");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error("escrow endpoint must use https");
  }
  if (!url.pathname.endsWith("/api/call/") || url.search || url.hash || url.username) {
    throw new Error(
      "escrow endpoint must end in /api/call/ with no query, fragment or credentials",
    );
  }
  return url.href;
};

// Returns a resolver for the URL of one seller. The ENS record holds the base URL that ends in
// /api/call/, so the seller name is appended. An explicit endpoint skips ENS.
export const sellerUrlResolver = (src: EndpointSource) => {
  const read = src.endpoint ? null : textReaderFor(src);
  return async (seller: string): Promise<string> => {
    const base = src.endpoint ?? (await read?.(ESCROW_ENS_NAME, ENDPOINT_KEY));
    if (!base) throw new EndpointNotFoundError(ESCROW_ENS_NAME, ENDPOINT_KEY);
    return `${checkEndpoint(base)}${encodeURIComponent(seller)}`;
  };
};
