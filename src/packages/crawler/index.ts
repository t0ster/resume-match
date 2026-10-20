/**
 * Crawling service: fetches job pages through `crawler-core`, converts each source's metadata to
 * source-independent job metadata, and saves jobs to the database.
 *
 * @packageDocumentation
 */
import { jobDescriptionToMarkdown } from "@/packages/crawler-core";

import { sourceJobMetadata } from "./job-metadata";
import { upsertJob } from "./lib/store";

/**
 * Crawls one job page and saves it, overwriting an existing job with the same ID. Rejects
 * unsupported sites and metadata that does not convert to valid job metadata. Returns the job ID.
 */
export async function crawlJob(url: URL): Promise<string> {
  const job = await jobDescriptionToMarkdown(url);
  const metadata = sourceJobMetadata({ ...job.metadata });
  await upsertJob(job, metadata);
  return metadata.id;
}
