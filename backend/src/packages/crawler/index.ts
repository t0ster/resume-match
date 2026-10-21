/**
 * Crawling service: fetches job pages through `crawler-core`, converts each source's document to
 * a source-independent job, and saves jobs to the database.
 *
 * @packageDocumentation
 */
import { jobDescriptionToMarkdown } from "#packages/crawler-core";

import { upsertJob } from "./lib/store";
import { sourceDocumentToJob } from "./source-document-to-job";

/**
 * Crawls one job page and saves it, overwriting an existing job with the same ID but keeping its
 * structured job. Rejects unsupported sites and documents that do not convert to a valid job.
 * Returns the job ID.
 */
export async function crawlAndSaveJob(url: URL): Promise<string> {
  const crawled = await jobDescriptionToMarkdown(url);
  const job = sourceDocumentToJob({
    markdown: crawled.markdown,
    metadata: { ...crawled.metadata },
  });
  await upsertJob(job, crawled.metadata);
  return job.id;
}
