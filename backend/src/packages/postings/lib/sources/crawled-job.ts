import { Effect, Result, Schema } from "effect";

import { builtinJobMetaSchema } from "#packages/job-scraper/builtin.schema";
import { djinniJobMetaSchema } from "#packages/job-scraper/djinni.schema";
import { indeedJobMetaSchema } from "#packages/job-scraper/indeed.schema";
import type { CrawledJob } from "#packages/job-scraper/schema";
import { type Job, jobSchema } from "#packages/structured-job/schema";

import * as builtin from "./builtin";
import * as djinni from "./djinni";
import * as indeed from "./indeed";
import { JobConversionFailed } from "./schema";

/**
 * Converts a crawled job to a validated job, dispatching by `crawled.source`; preserves offline
 * state.
 */
export const crawledJobToJob = Effect.fn("crawledJobToJob")(function* (
  url: URL,
  crawled: CrawledJob,
): Effect.fn.Return<Job, JobConversionFailed> {
  const encoded = sourceJob(crawled);
  if (Result.isFailure(encoded)) {
    return yield* Effect.fail(new JobConversionFailed({ url: url.href, reason: encoded.failure }));
  }
  const parsed = Schema.decodeUnknownResult(jobSchema)(encoded.success);
  if (Result.isFailure(parsed)) {
    return yield* Effect.fail(
      new JobConversionFailed({ url: url.href, reason: parsed.failure.message }),
    );
  }
  return parsed.success;
});

/**
 * The crawled job as an unvalidated encoded job, or why a field does not convert; the return type
 * makes the switch exhaustive.
 */
function sourceJob(crawled: CrawledJob): Result.Result<typeof jobSchema.Encoded, string> {
  switch (crawled.source) {
    case "djinni":
      return Result.succeed(djinni.documentToJob(crawled));
    case "builtin":
      return builtin.documentToJob(crawled);
    case "indeed":
      return indeed.documentToJob(crawled);
  }
}

/** The crawled job's source metadata in its encoded, JSON-safe form, as `jobs.meta` stores it. */
export function crawledJobMetadata(crawled: CrawledJob): Record<string, unknown> {
  switch (crawled.source) {
    case "djinni":
      return Schema.encodeSync(djinniJobMetaSchema)(crawled.metadata);
    case "builtin":
      return Schema.encodeSync(builtinJobMetaSchema)(crawled.metadata);
    case "indeed":
      return Schema.encodeSync(indeedJobMetaSchema)(crawled.metadata);
  }
}
