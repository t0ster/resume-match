import { type Duration, Effect } from "effect";
import { HttpClient } from "effect/http";
import { type HTMLElement, parse } from "node-html-parser";

import {
  JobPageNotFound,
  JobPageRequestRejected,
  JobPageUnavailable,
  JobPageUnreadable,
} from "../schema";

/** Page content that is missing or not recognized; becomes {@link JobPageUnreadable}. */
export class UnrecognizedContent extends Error {}

/** A Cloudflare challenge page (403 whose body has `_cf_chl_opt`): the cause of its JobPageUnavailable. */
class CloudflareChallenge extends Error {}

const isChallenge = (error: { _tag: string; cause?: unknown }) =>
  error._tag === "JobPageUnavailable" && error.cause instanceof CloudflareChallenge;

/**
 * Runs a reader of a fetched page: {@link UnrecognizedContent} becomes {@link JobPageUnreadable};
 * other exceptions are defects.
 */
export function readPage<A>(url: URL, read: () => A): Effect.Effect<A, JobPageUnreadable> {
  return Effect.try({ try: read, catch: (cause) => cause }).pipe(
    Effect.catch((cause) =>
      cause instanceof UnrecognizedContent
        ? Effect.fail(new JobPageUnreadable({ url: url.href, reason: cause.message }))
        : Effect.die(cause),
    ),
  );
}

/** A link on a page, resolved against the page's URL; throws {@link UnrecognizedContent} if malformed. */
export function resolveLink(href: string, pageUrl: URL): URL {
  const url = URL.parse(href, pageUrl.href);
  if (!url) throw new UnrecognizedContent(`Malformed link "${href}"`);
  return url;
}

/** Undefined when the text is not JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Classifies fetch failures before HTTP details leave the scraper. */
function jobPageFetchFailure(
  url: string,
  status: number | undefined,
  cause?: unknown,
): JobPageUnavailable | JobPageRequestRejected {
  const transient =
    status === undefined ||
    status === 408 ||
    status === 425 ||
    status === 429 ||
    (status >= 500 && status <= 599);
  return transient
    ? new JobPageUnavailable({ url, status, cause })
    : new JobPageRequestRejected({ url, status, cause });
}

/**
 * Fetches and parses a job site page with the HTTP client. Times out after 30 seconds, aborting the
 * request. With `challengeRetryDelay`, a Cloudflare challenge is retried once after the delay (the
 * timeout applies per attempt) and is `JobPageUnavailable` if still challenged.
 */
export const fetchPage = Effect.fn("fetchPage")(function* (
  url: URL,
  options?: { readonly challengeRetryDelay?: Duration.Input },
): Effect.fn.Return<
  HTMLElement,
  JobPageNotFound | JobPageUnavailable | JobPageRequestRejected,
  HttpClient.HttpClient
> {
  const challengeRetryDelay = options?.challengeRetryDelay;
  const attempt = Effect.gen(function* () {
    const client = HttpClient.withScope(yield* HttpClient.HttpClient);
    const response = yield* client.get(url);
    const { status } = response;
    if (status === 404 || status === 410) {
      return yield* Effect.fail(new JobPageNotFound({ url: url.href, status }));
    }
    if (
      challengeRetryDelay !== undefined &&
      status === 403 &&
      (yield* response.text).includes("_cf_chl_opt")
    ) {
      return yield* Effect.fail(
        new JobPageUnavailable({ url: url.href, status, cause: new CloudflareChallenge() }),
      );
    }
    if (status < 200 || status >= 300) {
      return yield* Effect.fail(jobPageFetchFailure(url.href, status));
    }
    return yield* response.text;
  }).pipe(
    Effect.scoped,
    Effect.timeout("30 seconds"),
    Effect.catchTags({
      HttpClientError: (cause) =>
        Effect.fail(jobPageFetchFailure(url.href, cause.response?.status, cause)),
      TimeoutError: (cause) => Effect.fail(new JobPageUnavailable({ url: url.href, cause })),
    }),
  );
  const body = yield* challengeRetryDelay === undefined
    ? attempt
    : attempt.pipe(
        Effect.catchIf(isChallenge, () =>
          Effect.andThen(Effect.sleep(challengeRetryDelay), attempt),
        ),
      );
  return parse(body);
});

/** The element's text with whitespace collapsed; empty when absent. */
export function textOf(element: HTMLElement | null | undefined): string {
  return element?.text.replace(/\s+/g, " ").trim() ?? "";
}
