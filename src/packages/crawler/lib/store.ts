import type { CrawledJob } from "@/packages/crawler-core";
import { db } from "@/packages/db";
import { jobs } from "@/packages/db/schema";
import type { JobMetadata } from "@/packages/structured-job";

/**
 * Inserts or overwrites a job by ID: source-independent metadata in columns, the source's own
 * metadata as-is in `meta`. Leaves `structured` untouched.
 */
export async function upsertJob(job: CrawledJob, metadata: JobMetadata): Promise<void> {
  const row = {
    title: metadata.title,
    company: metadata.company,
    url: metadata.url,
    datePosted: new Date(metadata.datePosted),
    lastFetchedAt: new Date(metadata.lastFetchedAt),
    offline: false,
    markdown: job.markdown,
    employmentType: metadata.employmentType ?? null,
    locationTypes: metadata.locationTypes ?? [],
    candidateCountries: metadata.candidateCountries ?? [],
    meta: { ...job.metadata },
  };
  await db
    .insert(jobs)
    .values({ id: metadata.id, ...row })
    .onConflictDoUpdate({ target: jobs.id, set: row });
}
