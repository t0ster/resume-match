/**
 * Job sources: fetches a job page through `job-scraper` and converts the source's document to a
 * source-independent job. Everything that differs per job source, up to the job, lives here; no
 * database access.
 *
 * @packageDocumentation
 */
import { Effect } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";
import { type JobPageError, jobPageToMarkdown } from "#packages/job-scraper";
import { type Job, jobSchema } from "#packages/structured-job";

import * as djinni from "./lib/djinni";
import type { JobSource } from "./lib/job-source";

/** Job sources by name, the document's `metadata.source`. */
const jobSources = new Map<string, JobSource>([["djinni", djinni]]);

/** A fetched job: the source-independent job and the source's own metadata, as published. */
export interface FetchedJob {
  job: Job;
  /** The job source's own metadata (e.g. Djinni frontmatter), kept as-is in `jobs.meta`. */
  sourceMetadata: Record<string, unknown>;
}

/**
 * Fetches one job page and converts it to a job, online and without a structured job. A page that
 * does not convert to a valid job is, for now, a defect.
 */
export function fetchJob(url: URL): Effect.Effect<FetchedJob, JobPageError> {
  return jobPageToMarkdown(url).pipe(
    Effect.map(({ markdown, metadata }) => {
      const sourceMetadata = { ...metadata };
      return { job: sourceDocumentToJob({ markdown, metadata: sourceMetadata }), sourceMetadata };
    }),
  );
}

/**
 * Converts a job source document (Markdown and the source's own frontmatter) to a validated job
 * with the job source named by its `metadata.source`: online, without a structured job. Throws on
 * unknown sources or metadata that does not convert to a valid job.
 */
function sourceDocumentToJob(document: MarkdownWithMeta): Job {
  const { source } = document.metadata;
  const jobSource = typeof source === "string" ? jobSources.get(source) : undefined;
  if (!jobSource) throw new Error(`Unknown job source ${JSON.stringify(source)}`);
  return jobSchema.parse(jobSource.documentToJob(document));
}
