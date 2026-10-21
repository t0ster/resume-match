/**
 * Side-effect-free crawler operation contracts; shared by the service and its callers.
 * @packageDocumentation
 */
import { z } from "zod";

/** Input of Crawler/crawlJobs: job pages to crawl, e.g. "https://djinni.co/jobs/853571-…/". */
export const crawlJobsInputSchema = z.object({ urls: z.array(z.url()).min(1) });

/** Job page crawl input. */
export type CrawlJobsInput = z.infer<typeof crawlJobsInputSchema>;

/** Outcome of crawling one job page: the saved job's ID, or why crawling failed. */
export const crawlJobResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("crawled"), url: z.url(), jobId: z.string().min(1) }),
  z.object({ status: z.literal("failed"), url: z.url(), error: z.string() }),
]);

/** One crawled job page's outcome. */
export type CrawlJobResult = z.infer<typeof crawlJobResultSchema>;

/** One outcome per input URL, in input order. */
export const crawlJobsOutputSchema = z.array(crawlJobResultSchema);

/** Job page crawl outcomes. */
export type CrawlJobsOutput = z.infer<typeof crawlJobsOutputSchema>;
