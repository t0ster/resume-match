/**
 * The HTTP transport of every model client: one network timeout policy, so a stalled connection
 * fails the same way whichever client made the call. Model calls set no other timeout; a call
 * may run as long as it keeps the connection busy, and Restate's abort timeout bounds an attempt.
 */

/**
 * How long a model request may go without a byte sent or received before it fails with a
 * `TimeoutError` (Bun's socket idle timer). It covers connecting, waiting for response headers
 * and gaps in the body; it is not a deadline for the whole call. A call that can stay silent
 * longer must stream.
 */
const idleTimeoutMs = 5 * 60_000;

/** `fetch` with the model clients' network timeout; pass it as the `fetch` of every model client. */
export const modelFetch: typeof fetch = Object.assign(
  (input: string | URL | Request, init?: RequestInit) =>
    fetch(input, {
      ...init,
      timeout: idleTimeoutMs,
    } satisfies BunFetchRequestInit),
  { preconnect: fetch.preconnect },
);
