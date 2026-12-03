import type { SellerGateway } from "../../application/ports.ts";
import type { SellerResponse } from "../../domain/check.ts";

// Seller answers are judged, not trusted, so a body larger than this is cut off unread.
const MAX_BODY_BYTES = 256 * 1024;

const parseBody = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

export class SellerClient implements SellerGateway {
  // No retry: a second try would hide a slow first answer, which is itself a broken promise.
  async call(endpoint: URL, timeoutMs: number): Promise<SellerResponse> {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    try {
      const res = await fetch(endpoint, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" },
        redirect: "error",
      });
      const text = (await res.text()).slice(0, MAX_BODY_BYTES);
      return { status: res.status, latencyMs: elapsed(), body: parseBody(text), timedOut: false };
    } catch (e) {
      const timedOut = e instanceof DOMException && e.name === "TimeoutError";
      return { status: 0, latencyMs: elapsed(), body: null, timedOut };
    }
  }
}
