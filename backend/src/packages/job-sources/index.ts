/**
 * Job sources: fetches a job page through `job-scraper` and converts the source's document to a
 * source-independent job. Everything that differs per job source, up to the job, lives here; no
 * database access.
 *
 * @packageDocumentation
 */
import { Effect } from "effect";
import { z } from "zod";

import type { MarkdownWithMeta } from "#lib/markdown";
import { type JobPageError, jobPageToMarkdown } from "#packages/job-scraper";
import { type Job, jobSchema } from "#packages/structured-job";

import * as djinni from "./lib/djinni";
import { JobConversionFailed } from "./lib/errors";
import type { JobSource } from "./lib/job-source";

export { JobConversionFailed };

/** Expected failures of fetching a job: reading its page, then converting it to a job. */
export type FetchJobError = JobPageError | JobConversionFailed;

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
  const parsed = jobSchema.safeParse(jobSource.documentToJob(document));
  if (!parsed.success) {
    return yield* Effect.fail(
      new JobConversionFailed({ url: url.href, reason: z.prettifyError(parsed.error) }),
    );
  }
  return parsed.data;
});
