import { sql } from "drizzle-orm";

import type { DjinniJobMeta } from "#packages/crawler-core";
import { db } from "#packages/db";
import { jobs } from "#packages/db/schema";
import type { Job } from "#packages/structured-job";

/**
 * Inserts or overwrites a job by ID: job fields in columns, the source's own metadata as-is in
 * `meta`. Keeps `structured` while the job Markdown is unchanged and clears it otherwise, so the
 * job is extracted again.
 */
export async function upsertJob(job: Job, sourceMetadata: DjinniJobMeta): Promise<void> {
  const row = {
    title: job.title,
    company: job.company,
    url: job.url,
    datePosted: new Date(job.datePosted),
    lastFetchedAt: new Date(job.lastFetchedAt),
    offline: job.offline,
    markdown: job.markdown,
    salary: job.salary,
    employmentType: job.employmentType,
    locationTypes: job.locationTypes,
    candidateCountries: job.candidateCountries,
    meta: { ...sourceMetadata },
  };
  await db
    .insert(jobs)
    .values({ id: job.id, ...row })
    .onConflictDoUpdate({
      target: jobs.id,
      set: {
        ...row,
        structured: sql`case when ${jobs.markdown} = excluded.markdown then ${jobs.structured} end`,
      },
    });
}
