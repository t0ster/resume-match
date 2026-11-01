/**
 * Job sources: fetches a job page through `job-scraper` and converts the crawled job to a
 * source-independent job. job-sources owns source-to-job conversion; job-scraper owns site
 * recognition and page parsing. No database access. Expected HTTP, page and conversion failures are the errors in `./schema`;
 * unexpected failures are defects. A job's ID comes from its URL alone: the package's plain
 * `identifyJob`, not a service method.
 */
export * as JobSources from "./service";

import { Context, type Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";

import type * as JobSourcesSchema from "./schema";

export interface Interface {
  /** Fetches one job page and converts it to a job with its offline state and no structured job. */
  readonly fetchJob: (
    url: URL,
  ) => Effect.Effect<JobSourcesSchema.FetchedJob, JobSourcesSchema.FetchJobError>;
}

/** Jobs of supported job sites, by URL. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/job-sources/JobSources",
) {}

// TODO(#20): implement; provides `JobScraper.layer`.
export declare const layer: Layer.Layer<Service, never, HttpClient.HttpClient>;
