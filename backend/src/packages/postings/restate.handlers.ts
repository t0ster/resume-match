/**
 * Implements postings' Restate contracts; {@link PostingsRestateHandlers} registers them with the
 * Restate endpoint. A defect fails the invocation at once, and its caller dies too.
 */
import { BunServices } from "@effect/platform-bun";
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";
import { HttpClient, type HttpClientRequest } from "effect/http";

import { makeCurlImpersonateHttpClient } from "#lib/curl-impersonate";
import {
  crawledJobSchema,
  type JobSource,
  type SearchPage,
  searchPageSchema,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";
import { JobScraper } from "#packages/job-scraper/service";

import { storeCrawledJob } from "./lib/job-fetching";
import { identifyJob } from "./lib/sources/identify-job";
import { SearchFoundNoJobs } from "./lib/sources/schema";
import { JobSources } from "./lib/sources/service";
import { PostingsStore } from "./lib/store";
import { type FindJobError, findJobError, JobFetching, SiteFetchSlot } from "./restate";
import { storedPostingSchema } from "./schema";

const siteFetchSlot = Restate.Client.orDie(Restate.client(SiteFetchSlot));

/**
 * Every handler: steps get three attempts, the first retry after two seconds, then a defect fails
 * the invocation at once, so callers die or get an error instead of waiting.
 */
const handlerOptions = {
  onDefect: "fail",
  runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
} as const;

/**
 * Whether another attempt may succeed, per find-job failure tag: temporary outages, and salary
 * extraction outputs a fresh model call may get right. Every
 * tag must be listed, so a new error cannot compile without a retry decision.
 */
const retryableFindJobErrors = {
  UnsupportedJobSite: false,
  NotAJobPageUrl: false,
  JobPageNotFound: false,
  JobPageUnavailable: true,
  JobPageRequestRejected: false,
  JobPageUnreadable: false,
  JobConversionFailed: false,
  ModelUnavailable: true,
  ModelRequestRejected: false,
  ModelRefused: false,
  ModelOutputInvalid: true,
  SalaryEvidenceNotFound: true,
} as const satisfies Record<FindJobError["_tag"], boolean>;

/** Fetch slots per job source: the most concurrent requests to one site. */
const slotsPerSource = 2;

/** A stable 32-bit FNV-1a hash of the text. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return value >>> 0;
}

/** The `SiteFetchSlot` key of a request to `url`: its job source and a slot chosen by URL hash. */
const fetchSlotKey = (source: JobSource, url: URL) =>
  `${source}:${hash(url.href) % slotsPerSource}`;

/** The URL's job source; an unsupported site fails. */
const jobSource = (url: URL) => {
  const source = JobScraper.jobSource(url);
  return source ? Effect.succeed(source) : Effect.fail(new UnsupportedJobSite({ url: url.href }));
};

/** Only temporary fetch failures are worth another site request. */
const retryUnavailable = {
  while: (error: { _tag: string }) => error._tag === "JobPageUnavailable",
};

const jobFetchingHandlers = JobFetching.toLayer(
  {
    findOrFetchJob: (url) =>
      Effect.gen(function* () {
        const jobId = yield* identifyJob(url);
        const stored = yield* Restate.run(
          "find-job",
          Effect.map(
            Effect.flatMap(PostingsStore.Service, (store) => store.findJob(jobId)),
            (job) => job ?? null,
          ),
          { success: Schema.NullOr(storedPostingSchema), error: Schema.Never },
        );
        if (stored) return stored;
        const crawled = yield* siteFetchSlot
          .key(fetchSlotKey(yield* jobSource(url), url))
          .crawlJobPage(url);
        return yield* Restate.run("store-job", storeCrawledJob(url, jobId, crawled), {
          success: storedPostingSchema,
          error: findJobError,
          retry: { while: (error: FindJobError) => retryableFindJobErrors[error._tag] },
        });
      }),
    searchJobUrls: (url) =>
      Effect.gen(function* () {
        const source = yield* jobSource(url);
        const jobUrls = new Map<string, URL>();
        const visited = new Set<string>();
        let pageUrl: URL | undefined = url;
        while (pageUrl && !visited.has(pageUrl.href)) {
          visited.add(pageUrl.href);
          const page: SearchPage = yield* siteFetchSlot
            .key(fetchSlotKey(source, pageUrl))
            .readSearchPage(pageUrl);
          for (const jobUrl of page.jobUrls) jobUrls.set(jobUrl.href, jobUrl);
          pageUrl = page.nextPageUrl;
        }
        if (jobUrls.size === 0) return yield* new SearchFoundNoJobs({ url: url.href });
        return [...jobUrls.values()];
      }),
  },
  handlerOptions,
);

const siteFetchSlotHandlers = SiteFetchSlot.toLayer(
  {
    crawlJobPage: (url) =>
      Restate.run(
        "crawl-job-page",
        Effect.flatMap(JobScraper.Service, (scraper) => scraper.jobPageToMarkdown(url)),
        {
          success: crawledJobSchema,
          error: SiteFetchSlot.handlers.crawlJobPage.error,
          retry: retryUnavailable,
        },
      ),
    readSearchPage: (url) =>
      Restate.run(
        "read-search-page",
        Effect.flatMap(JobScraper.Service, (scraper) => scraper.readSearchPage(url)),
        {
          success: searchPageSchema,
          error: SiteFetchSlot.handlers.readSearchPage.error,
          retry: retryUnavailable,
        },
      ),
  },
  handlerOptions,
);

/**
 * The scraper's HTTP client: `*.indeed.com` through curl-impersonate as Safari (Indeed rejects
 * other fingerprints, including Safari 2601), other hosts through the endpoint's client.
 */
const jobScraperHttpClient = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const fallback = yield* HttpClient.HttpClient;
    const indeed = yield* makeCurlImpersonateHttpClient({ target: "safari270" });
    // Dispatches to the chosen client's postprocess, so its own wrapper keeps scoped aborts.
    return HttpClient.makeWith(
      (effect) =>
        Effect.flatMap(effect, (request) => {
          const hostname = URL.parse(request.url)?.hostname ?? "";
          const client =
            hostname === "indeed.com" || hostname.endsWith(".indeed.com") ? indeed : fallback;
          return client.postprocess(client.preprocess(request));
        }),
      (request: HttpClientRequest.HttpClientRequest) => Effect.succeed(request),
    );
  }),
).pipe(Layer.provide(BunServices.layer));

/** Postings' Restate handlers, with their dependencies. */
export const PostingsRestateHandlers = Layer.mergeAll(
  jobFetchingHandlers,
  siteFetchSlotHandlers,
).pipe(
  Layer.provide([
    PostingsStore.layer,
    JobSources.layer,
    JobScraper.layer.pipe(Layer.provide(jobScraperHttpClient)),
  ]),
);
