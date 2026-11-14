/** The postings service, its interface and layer. */
export * as Postings from "./service";

import { Context, Effect, Layer, Schema } from "effect";

import { JobScraper } from "#packages/job-scraper/service";
import { type JobId, jobIdSchema } from "#packages/structured-job/schema";

import { submittedJobKey } from "./lib/sources/submitted";
import { PostingsStore } from "./lib/store";
import type * as PostingsSchema from "./schema";
import { JobNotFound } from "./schema";

/** Operations on global stored job postings. */
export interface Interface {
  /** Temporary, for debugging (the `/dev-ui` job picker): the 100 latest stored postings, newest posting first. */
  readonly listLatestJobs: () => Effect.Effect<ReadonlyArray<PostingsSchema.StoredPosting>>;
  /** A stored posting with its Job Markdown. */
  readonly getJob: (
    jobId: JobId,
  ) => Effect.Effect<PostingsSchema.StoredPosting, PostingsSchema.JobNotFound>;
  /** Up to `limit` stored job IDs, ascending, after `afterJobId` when given (keyset). */
  readonly listJobIds: (
    afterJobId: JobId | null,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<JobId>>;
}

/**
 * Postings: crawls job postings by URL (via job-scraper), normalizes and persists them (the
 * `postings.jobs` table, owned by postings). Fetching runs on Restate (`./restate`). Publishes no
 * events. Infrastructure failures are defects.
 */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/postings/Postings",
) {}

/** Postings backed by its `jobs` table store. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* PostingsStore.Service;

    return Service.of({
      listLatestJobs: Effect.fn("Postings.listLatestJobs")(() => store.listLatestJobs()),
      getJob: Effect.fn("Postings.getJob")(function* (jobId) {
        const job = yield* store.findJob(jobId);
        if (!job) return yield* new JobNotFound({ jobId });
        return job;
      }),
      listJobIds: Effect.fn("Postings.listJobIds")((afterJobId, limit) =>
        store.listJobIds(afterJobId, limit),
      ),
    });
  }),
).pipe(Layer.provide(PostingsStore.layer));

/**
 * The page an import URL addresses, from the URL alone (no network access): a job page keyed by
 * its job ID, or an index page keyed by its site's canonical index key; URL variants of one page
 * share its key. Undefined when the URL is neither.
 */
export const identifyPage = Effect.fn("Postings.identifyPage")(function* (
  url: URL,
): Effect.fn.Return<PostingsSchema.ImportPageIdentity | undefined> {
  const page = yield* JobScraper.identifyPage(url);
  if (page?.kind !== "job") return page;
  // A site's page ID that is not a job ID is a scraper defect.
  return { kind: "job", key: yield* Schema.decodeEffect(jobIdSchema)(page.key).pipe(Effect.orDie) };
});

/**
 * The job ID a submitted posting is stored under, from the posting alone (no network access): its
 * site's own ID when it gives `externalId`, else from its normalized URL, so URL variants of one
 * posting share it. Undefined when its URL is on a supported job site: import those by URL.
 */
export function submittedJobId(posting: PostingsSchema.SubmittedPosting): JobId | undefined {
  if (JobScraper.jobSource(posting.metadata.url)) return undefined;
  return Schema.decodeSync(jobIdSchema)(submittedJobKey(posting));
}
