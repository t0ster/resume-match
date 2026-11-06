import { DateTime, Result } from "effect";

import type { MarkdownWithMeta } from "#lib/markdown";
import type { IndeedJobMeta } from "#packages/job-scraper/indeed.schema";
import type { Job, jobSchema } from "#packages/structured-job/schema";

/** Job type suids; null ones (e.g. "5QWDV" Permanent) say nothing about the employment type. */
const employmentTypes: Record<string, Job["employmentType"]> = {
  CF3CP: "full_time",
  ZG59D: "contractor",
  "5QWDV": null,
};

const locationTypes: Record<string, Job["locationTypes"][number]> = {
  REMOTE_ALWAYS: "telecommute",
  REMOTE_HYBRID: "hybrid",
};

/**
 * Converts raw Indeed metadata and Markdown to an encoded job with its offline state; the caller
 * decodes it with `jobSchema`. Fails with the reason a field does not convert.
 */
export function documentToJob({
  markdown,
  metadata,
}: MarkdownWithMeta<IndeedJobMeta>): Result.Result<typeof jobSchema.Encoded, string> {
  const mapped = new Set<Job["employmentType"]>();
  for (const { suid, label } of metadata.jobTypes) {
    if (!Object.hasOwn(employmentTypes, suid)) {
      return Result.fail(`jobTypes: unknown job type "${suid}" ("${label}")`);
    }
    if (employmentTypes[suid]) mapped.add(employmentTypes[suid]);
  }
  if (mapped.size > 1) {
    return Result.fail(`jobTypes: conflicting employment types ${[...mapped].join(", ")}`);
  }
  const remote = metadata.remoteWorkModel?.type;
  if (remote !== undefined && !Object.hasOwn(locationTypes, remote)) {
    return Result.fail(`remoteWorkModel: unknown remote work type "${remote}"`);
  }
  const lastFetchedAt = DateTime.formatIso(metadata.lastFetchedAt);
  return Result.succeed({
    id: metadata.id,
    title: metadata.title,
    company: metadata.company,
    url: metadata.url,
    // Pages carry no posting date; the store keeps the first fetch's on re-fetch.
    datePosted: lastFetchedAt,
    lastFetchedAt,
    offline: metadata.offline,
    markdown,
    // Indeed's figures are mostly its own estimates; salary extraction reads the Markdown instead.
    salary: null,
    employmentType: [...mapped][0] ?? null,
    locationTypes: remote === undefined ? [] : [locationTypes[remote]!],
    // jobCountry is where the posting is, not where candidates may live.
    candidateCountries: [],
  });
}
