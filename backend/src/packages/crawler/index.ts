/**
 * Crawling service: fetches job pages through `crawler-core`, converts each source's document to
 * a source-independent job, and saves jobs to the database.
 *
 * Crawling runs on Restate: {@link crawlerService} crawls and saves jobs, publishing
 * `job-crawled` on the event bus for each.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { RestatePromise } from "@restatedev/restate-sdk";

import { jobDescriptionToMarkdown } from "#packages/crawler-core";
import { publishDomainEvent } from "#packages/eventbus";

import { upsertJob } from "./lib/store";
import { type CrawlJobResult, type CrawlJobsOutput, crawlJobsInputSchema } from "./schema";
import { sourceJob } from "./source-job";

export type { CrawlJobResult, CrawlJobsInput, CrawlJobsOutput } from "./schema";

/** Job pages crawled at once by one `Crawler/crawlJobs` call; keeps load on job sites low. */
const crawlConcurrency = 4;

/**
 * Crawl retries: transient fetch failures recover within a few attempts; unsupported sites and
 * pages that do not convert to a valid job fail every attempt.
 */
const crawlRetryPolicy = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 5 } };

/**
 * Crawls one job page and saves it, overwriting an existing job with the same ID but keeping its
 * structured job. Returns the job ID.
 */
async function crawlAndSaveJob(url: URL): Promise<string> {
  const crawled = await jobDescriptionToMarkdown(url);
  const job = sourceJob({ markdown: crawled.markdown, metadata: { ...crawled.metadata } });
  await upsertJob(job, crawled.metadata);
  return job.id;
}

export const crawlerService = restate.service({
  name: "Crawler",
  handlers: {
    /**
     * Crawls job pages {@link crawlConcurrency} at a time: saves each job and publishes
     * `job-crawled` for it, also when the job was crawled before. A page whose
     * {@link crawlRetryPolicy} attempts all fail, e.g. an unsupported site or a page that does not
     * convert to a valid job, is reported failed without stopping the others. Results are in input
     * order.
     */
    crawlJobs: restate.handlers.handler(
      { input: restate.serde.schema(crawlJobsInputSchema) },
      async (ctx: restate.Context, { urls }): Promise<CrawlJobsOutput> => {
        const results: CrawlJobsOutput = [];
        for (let start = 0; start < urls.length; start += crawlConcurrency) {
          const batch = await RestatePromise.all(
            urls.slice(start, start + crawlConcurrency).map((url) =>
              ctx
                .run("crawl-job", () => crawlAndSaveJob(new URL(url)), crawlRetryPolicy)
                .map((jobId, failure): CrawlJobResult => {
                  if (failure) return { status: "failed", url, error: failure.message };
                  // SAFETY: Restate passes the value whenever the step did not fail.
                  return { status: "crawled", url, jobId: jobId! };
                }),
            ),
          );
          for (const result of batch) {
            if (result.status === "crawled") {
              publishDomainEvent(ctx, { type: "job-crawled", payload: { jobId: result.jobId } });
            }
          }
          results.push(...batch);
        }
        return results;
      },
    ),
  },
});
