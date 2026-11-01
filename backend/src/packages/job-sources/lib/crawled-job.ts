import { Effect, Result, Schema } from "effect";

import type { CrawledJob } from "#packages/job-scraper/schema";
import { type Job, jobSchema } from "#packages/structured-job/schema";

import { JobConversionFailed } from "../schema";
import * as djinni from "./djinni";

/**
 * Converts a crawled job to a validated job, dispatching by `crawled.source`; preserves offline
 * state, without a structured job.
 */
export const crawledJobToJob = Effect.fn("crawledJobToJob")(function* (
  url: URL,
  crawled: CrawledJob,
): Effect.fn.Return<Job, JobConversionFailed> {
  const parsed = Schema.decodeUnknownResult(jobSchema)(sourceJob(crawled));
  if (Result.isFailure(parsed)) {
    return yield* Effect.fail(
      new JobConversionFailed({ url: url.href, reason: parsed.failure.message }),
    );
  }
  return parsed.success;
});

/** The crawled job as an unvalidated encoded job; the return type makes the switch exhaustive. */
function sourceJob(crawled: CrawledJob): typeof jobSchema.Encoded {
  switch (crawled.source) {
    case "djinni":
      return djinni.documentToJob(crawled);
  }
}
