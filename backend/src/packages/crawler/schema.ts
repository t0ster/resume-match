/**
 * Side-effect-free crawler operation contracts; shared by the service and its callers.
 * @packageDocumentation
 */
import { z } from "zod";

/** Input of Crawler/crawlJobs: job pages to crawl, e.g. "https://djinni.co/jobs/853571-…/". */
export const crawlJobsInputSchema = z.object({ urls: z.array(z.url()).min(1) });

/** Job page crawl input. */
export type CrawlJobsInput = z.infer<typeof crawlJobsInputSchema>;

/** API input of crawler/crawlJobs: the user whose crawler runs the crawl, and its job pages. */
export const startCrawlInputSchema = crawlJobsInputSchema.extend({ userId: z.string().min(1) });

/** Crawl start input scoped to one user. */
export type StartCrawlInput = z.infer<typeof startCrawlInputSchema>;

/** Acknowledges a queued crawl without waiting for it; progress is read with getCrawlStatus. */
export const startCrawlOutputSchema = z.object({ userId: z.string().min(1) });

/** Crawl start acknowledgement, not the crawl's outcome. */
export type StartCrawlOutput = z.infer<typeof startCrawlOutputSchema>;

/** API input of crawler/getCrawlStatus: the user whose latest crawl is reported. */
export const getCrawlStatusInputSchema = z.object({ userId: z.string().min(1) });

/** Crawl status lookup input. */
export type GetCrawlStatusInput = z.infer<typeof getCrawlStatusInputSchema>;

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

/** Progress of one `Crawler/<userId>/crawlJobs` call: running, or done with every URL's outcome. */
export const crawlProgressSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("crawling"),
    /** ISO 8601 start time. */
    startedAt: z.iso.datetime(),
    /** Number of URLs in the call. */
    total: z.number().int().positive(),
    /** Outcomes of the URLs crawled so far, in input order. */
    results: crawlJobsOutputSchema,
  }),
  z.object({
    status: z.literal("done"),
    /** ISO 8601 start time. */
    startedAt: z.iso.datetime(),
    /** ISO 8601 finish time. */
    finishedAt: z.iso.datetime(),
    /** Number of URLs in the call. */
    total: z.number().int().positive(),
    /** One outcome per URL, in input order. */
    results: crawlJobsOutputSchema,
  }),
]);

/** One crawl call's progress. */
export type CrawlProgress = z.infer<typeof crawlProgressSchema>;

/** Output of Crawler/getCrawlStatus: the user's latest crawl call; null before the first. */
export const crawlStatusSchema = z.object({ latestCrawl: crawlProgressSchema.nullable() });

/** A user's crawl status. */
export type CrawlStatus = z.infer<typeof crawlStatusSchema>;
