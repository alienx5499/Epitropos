import { type EndpointSource, sellerUrlResolver } from "./endpoint.ts";
import { CallFailedError } from "./errors.ts";

export type Quote = {
  readonly seller: string;
  readonly price: string;
  readonly asset: string;
  readonly payTo: string;
  readonly accepts: readonly unknown[];
};

type Accept = { amount?: string; asset?: string; payTo?: string };

// An unpaid GET: the escrow answers 402 with the payment terms and moves no money.
export const quote = async (
  seller: string,
  src: EndpointSource & { readonly fetch?: typeof fetch } = {},
): Promise<Quote> => {
  const res = await (src.fetch ?? fetch)(await sellerUrlResolver(src)(seller));
  const body = await res.text();
  if (res.status !== 402) throw new CallFailedError(res.status, body);
  const accepts: Accept[] = JSON.parse(body).accepts ?? [];
  const first = accepts[0] ?? {};
  return {
    seller,
    price: first.amount ?? "",
    asset: first.asset ?? "",
    payTo: first.payTo ?? "",
    accepts,
  };
};
