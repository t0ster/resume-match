/**
 * Implements postings' Restate contracts; {@link PostingsRestateHandlers} registers them with the
 * Restate endpoint. A defect fails the invocation at once, and its caller dies too.
 */
import { BunServices } from "@effect/platform-bun";
import { Restate } from "@t0ster/restate-effect";
import { Semaphore } from "@t0ster/restate-effect/semaphore";
import { Effect, Layer, Schema } from "effect";
import { HttpClient, type HttpClientRequest } from "effect/http";

import { makeCurlImpersonateHttpClient } from "#lib/curl-impersonate";
import { retryableModelErrors } from "#lib/llm/errors";
import { Semaphores } from "#lib/semaphores";
import {
  crawledJobSchema,
  type JobSource,
  indexPageSchema,
  UnsupportedJobSite,
} from "#packages/job-scraper/schema";
import { JobScraper } from "#packages/job-scraper/service";

import { storeCrawledJob } from "./lib/job-fetching";
import { identifyJob } from "./lib/sources/identify-job";
import { SearchFoundNoJobs } from "./lib/sources/schema";
import { JobSources } from "./lib/sources/service";
import { PostingsStore } from "./lib/store";
import { type FindJobError, findJobError, JobFetching, SiteFetch } from "./restate";
import { storedPostingSchema } from "./schema";

const siteFetch = Restate.Client.orDie(Restate.client(SiteFetch));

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
  ...retryableModelErrors,
  SalaryEvidenceNotFound: true,
} as const satisfies Record<FindJobError["_tag"], boolean>;

/** The most concurrent requests to one job site, across all callers. */
const permitsPerSite = 5;

/** Per job source, the semaphore of requests to that site. */
const siteSemaphores = {
  djinni: Semaphore.make(Semaphores, "site-djinni", permitsPerSite),
  builtin: Semaphore.make(Semaphores, "site-builtin", permitsPerSite),
  indeed: Semaphore.make(Semaphores, "site-indeed", permitsPerSite),
} satisfies Record<JobSource, Semaphore.Semaphore<typeof Semaphores.name>>;

/** Runs `self` holding a permit of the URL's job source; an unsupported site fails. */
const withSitePermit =
  (url: URL) =>
  <A, E, R>(self: Effect.Effect<A, E, R>) => {
    const source = JobScraper.jobSource(url);
    return source
      ? self.pipe(Semaphore.withPermit(siteSemaphores[source]))
      : Effect.fail(new UnsupportedJobSite({ url: url.href }));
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
        const crawled = yield* siteFetch.crawlJobPage(url);
        return yield* Restate.run("store-job", storeCrawledJob(url, jobId, crawled), {
          success: storedPostingSchema,
          error: findJobError,
          retry: { while: (error: FindJobError) => retryableFindJobErrors[error._tag] },
        });
      }),
    readIndexPage: (url) => siteFetch.readIndexPage(url),
    searchJobUrls: (url) =>
      Effect.gen(function* () {
        const jobUrls = new Map<string, URL>();
        const visited = new Set<string>();
        const pending = [url];
        for (let pageUrl = pending.shift(); pageUrl; pageUrl = pending.shift()) {
          if (visited.has(pageUrl.href)) continue;
          visited.add(pageUrl.href);
          const page = yield* siteFetch.readIndexPage(pageUrl);
          for (const link of page.links) {
            if (JobScraper.isIndexUrl(link)) pending.push(link);
            else jobUrls.set(link.href, link);
          }
        }
        if (jobUrls.size === 0) return yield* new SearchFoundNoJobs({ url: url.href });
        return [...jobUrls.values()];
      }),
  },
  handlerOptions,
);

const siteFetchHandlers = SiteFetch.toLayer(
  {
    crawlJobPage: (url) =>
      Restate.run(
        "crawl-job-page",
        Effect.flatMap(JobScraper.Service, (scraper) => scraper.jobPageToMarkdown(url)),
        {
          success: crawledJobSchema,
          error: SiteFetch.handlers.crawlJobPage.error,
          retry: retryUnavailable,
        },
      ).pipe(withSitePermit(url)),
    readIndexPage: (url) =>
      Restate.run(
        "read-index-page",
        Effect.flatMap(JobScraper.Service, (scraper) => scraper.readIndexPage(url)),
        {
          success: indexPageSchema,
          error: SiteFetch.handlers.readIndexPage.error,
          retry: retryUnavailable,
        },
      ).pipe(withSitePermit(url)),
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
export const PostingsRestateHandlers = Layer.mergeAll(jobFetchingHandlers, siteFetchHandlers).pipe(
  Layer.provide([
    PostingsStore.layer,
    JobSources.layer,
    JobScraper.layer.pipe(Layer.provide(jobScraperHttpClient)),
  ]),
);
