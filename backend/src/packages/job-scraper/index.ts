import { Effect } from "effect";

import { jobSite } from "./lib/job-site";
import type { JobPageIdError } from "./schema";

/**
 * The stable ID of the job a job page URL addresses, as its crawled document's `metadata.id`;
 * URL variants of one job page share it. Reads only the URL: no network access.
 */
export const jobPageId = Effect.fn("JobScraper.jobPageId")(function* (
  url: URL,
): Effect.fn.Return<string, JobPageIdError> {
  const { site } = yield* jobSite(url);
  return yield* site.jobPageId(url);
});
