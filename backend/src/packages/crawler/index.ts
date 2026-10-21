/**
 * Crawling service: fetches job pages through `crawler-core`, converts each source's document to
 * a source-independent job, and saves jobs to the database.
 *
 * Crawling runs on Restate: {@link crawler}, keyed by user ID, crawls and saves jobs, publishing
 * `job-crawled` on the event bus for each. Jobs are shared by all users; the key only queues each
 * user's crawls, so one user's crawls run one call at a time while different users' run
 * concurrently.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { RestatePromise } from "@restatedev/restate-sdk";

import { jobDescriptionToMarkdown } from "#packages/crawler-core";
import { publishDomainEvent } from "#packages/eventbus";

import { upsertJob } from "./lib/store";
import {
  type CrawlJobResult,
  type CrawlJobsOutput,
  type CrawlProgress,
  type CrawlStatus,
  crawlJobsInputSchema,
} from "./schema";
import { sourceJob } from "./source-job";

export type {
  CrawlJobResult,
  CrawlJobsInput,
  CrawlJobsOutput,
  CrawlProgress,
  CrawlStatus,
} from "./schema";

/** Job pages crawled at once by one `Crawler/crawlJobs` call; keeps load on job sites low. */
const crawlConcurrency = 4;

/**
 * Crawl retries: transient fetch failures recover within a few attempts; unsupported sites and
 * pages that do not convert to a valid job fail every attempt.
 */
const crawlRetryPolicy = { maxRetryAttempts: 3, initialRetryInterval: { seconds: 5 } };

/**
 * Crawls one job page and saves it, overwriting an existing job with the same ID; its structured
 * job is kept only while the job Markdown is unchanged. Returns the job ID.
 */
async function crawlAndSaveJob(url: URL): Promise<string> {
  const crawled = await jobDescriptionToMarkdown(url);
  const job = sourceJob({ markdown: crawled.markdown, metadata: { ...crawled.metadata } });
  await upsertJob(job, crawled.metadata);
  return job.id;
}

/** State of one user's crawler. */
interface CrawlerState {
  /** Progress of the latest `crawlJobs` call, updated after each batch. */
  latestCrawl: CrawlProgress;
}

/**
 * Crawler of one user's job pages, keyed by user ID: `Crawler/<userId>/crawlJobs` crawls,
 * `Crawler/<userId>/getCrawlStatus` reports progress.
 */
export const crawler = restate.object({
  name: "Crawler",
  handlers: {
    /**
     * Crawls job pages {@link crawlConcurrency} at a time: saves each job and publishes
     * `job-crawled` for it, also when the job was crawled before. A page whose
     * {@link crawlRetryPolicy} attempts all fail, e.g. an unsupported site or a page that does not
     * convert to a valid job, is reported failed without stopping the others. Results are in input
     * order. Calls for the same user queue behind each other; progress is visible through
     * `getCrawlStatus` after each batch.
     */
    crawlJobs: restate.handlers.object.exclusive(
      { input: restate.serde.schema(crawlJobsInputSchema) },
      async (ctx: restate.ObjectContext<CrawlerState>, { urls }): Promise<CrawlJobsOutput> => {
        const startedAt = await ctx.date.toJSON();
        const total = urls.length;
        const results: CrawlJobsOutput = [];
        ctx.set("latestCrawl", { status: "crawling", startedAt, total, results: [...results] });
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
              publishDomainEvent(ctx, {
                type: "job-crawled",
                payload: { jobId: result.jobId, userId: ctx.key },
              });
            }
          }
          results.push(...batch);
          ctx.set("latestCrawl", { status: "crawling", startedAt, total, results: [...results] });
        }
        const finishedAt = await ctx.date.toJSON();
        ctx.set("latestCrawl", { status: "done", startedAt, finishedAt, total, results });
        return results;
      },
    ),
    /**
     * The user's latest crawl call: in progress (outcomes so far) or done; `latestCrawl` is null
     * before the first. Runs alongside a crawl; calls still queued are not reported.
     */
    getCrawlStatus: restate.handlers.object.shared(
      async (ctx: restate.ObjectSharedContext<CrawlerState>): Promise<CrawlStatus> => ({
        latestCrawl: (await ctx.get("latestCrawl")) ?? null,
      }),
    ),
  },
});
