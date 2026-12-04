import { viemTextReader } from "@epitropos/escrow/infrastructure";
import { EndpointNotFoundError } from "./errors.ts";

export type TextReader = (name: string, key: string) => Promise<string | null>;

export type EndpointSource = {
  readonly endpoint?: string;
  readonly ensRpcUrl?: string;
  // Seam for tests and for teams with their own ENS reader.
  readonly readText?: TextReader;
};

export const ESCROW_ENS_NAME = "epitropos.eth";
export const ENDPOINT_KEY = "agent-endpoint[web]";

const textReaderFor = (src: EndpointSource): TextReader => {
  if (src.readText) return src.readText;
  if (!src.ensRpcUrl) {
    throw new Error("pass endpoint, ensRpcUrl or readText: the package reads no env");
  }
  return viemTextReader(src.ensRpcUrl);
};

// Returns a resolver for the URL of one seller. The ENS record holds the base URL that ends in
// /api/call/, so the seller name is appended. An explicit endpoint skips ENS.
export const sellerUrlResolver = (src: EndpointSource) => {
  const read = src.endpoint ? null : textReaderFor(src);
  return async (seller: string): Promise<string> => {
    const base = src.endpoint ?? (await read?.(ESCROW_ENS_NAME, ENDPOINT_KEY));
    if (!base) throw new EndpointNotFoundError(ESCROW_ENS_NAME, ENDPOINT_KEY);
    return `${base}${encodeURIComponent(seller)}`;
  };
};
