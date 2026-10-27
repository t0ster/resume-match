/**
 * Job sources: fetches a job page through `job-scraper` and converts the source's document to a
 * source-independent job. Everything that differs per job source, up to the job, lives here; no
 * database access.
 *
 * @packageDocumentation
 */
import { Effect, Result, Schema } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";
import {
  type JobPageError,
  type JobPageIdError,
  jobPageId,
  jobPageToMarkdown,
} from "#packages/job-scraper";
import { type Job, jobSchema } from "#packages/structured-job";

import * as djinni from "./lib/djinni";
import { JobConversionFailed } from "./lib/errors";
import type { JobSource } from "./lib/job-source";

export { JobConversionFailed };

/** Expected failures of fetching a job: reading its page, then converting it to a job. */
export type FetchJobError = JobPageError | JobConversionFailed;

/** Expected failures of identifying a job by URL: an unsupported site or not a job page. */
export type IdentifyJobError = JobPageIdError;

/**
 * The ID the job at `url` has once fetched, from the URL alone: no network access. URL
 * variants of one job posting share it, so a stored job can be found before fetching.
 */
export const identifyJob = Effect.fn("JobSources.identifyJob")(function* (
  url: URL,
): Effect.fn.Return<string, IdentifyJobError> {
  return yield* jobPageId(url);
});

/** Job sources by name, the document's `metadata.source`. */
const jobSources = new Map<string, JobSource>([["djinni", djinni]]);

/** A fetched job: the source-independent job and the source's own metadata, as published. */
export interface FetchedJob {
  job: Job;
  /** The job source's own metadata (e.g. Djinni frontmatter), kept as-is in `jobs.meta`. */
  sourceMetadata: Record<string, unknown>;
}

/** Fetches one job page and converts it to a job with its fetched offline state and no structured job. */
export const fetchJob = Effect.fn("JobSources.fetchJob")(function* (
  url: URL,
): Effect.fn.Return<FetchedJob, FetchJobError> {
  const { markdown, metadata } = yield* jobPageToMarkdown(url);
  const sourceMetadata = { ...metadata };
  const job = yield* sourceDocumentToJob(url, { markdown, metadata: sourceMetadata });
  return { job, sourceMetadata };
});

/**
 * Converts a job source document (Markdown and the source's own frontmatter) to a validated job
 * with the job source named by its `metadata.source`, preserving offline state, without a structured job. An
 * unknown source is a defect: `job-scraper` only produces documents of known sources.
 */
const sourceDocumentToJob = Effect.fn("sourceDocumentToJob")(function* (
  url: URL,
  document: MarkdownWithMeta,
): Effect.fn.Return<Job, JobConversionFailed> {
  const { source } = document.metadata;
  const jobSource = typeof source === "string" ? jobSources.get(source) : undefined;
  if (!jobSource)
    return yield* Effect.die(new Error(`Unknown job source ${JSON.stringify(source)}`));
  const parsed = Schema.decodeUnknownResult(jobSchema)(jobSource.documentToJob(document));
  if (Result.isFailure(parsed)) {
    return yield* Effect.fail(
      new JobConversionFailed({ url: url.href, reason: parsed.failure.message }),
    );
  }
  return parsed.success;
});
