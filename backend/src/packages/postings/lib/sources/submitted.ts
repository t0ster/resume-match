import { createHash } from "node:crypto";

import { DateTime, Schema } from "effect";

import type { jobSchema } from "#packages/structured-job/schema";

import { type SubmittedPosting, submittedPostingSchema } from "../../schema";

/** Query parameters that only track a visit; dropped so URL variants of one posting share an ID. */
const trackingParam = /^(utm_.*|ref|refid|trk.*|fbclid|gclid|source)$/i;

/**
 * The submitted posting's job ID, before branding: `submitted:<site>:<id>` from its `externalId`,
 * else `submitted:<host>:<hash>` of its normalized URL (no fragment, `www.` or trailing slash,
 * tracking parameters dropped, the rest sorted).
 */
export function submittedJobKey({ metadata: { url, externalId } }: SubmittedPosting) {
  if (externalId) return `submitted:${externalId.site}:${externalId.id}`;
  const normalized = new URL(url);
  normalized.hash = "";
  normalized.hostname = normalized.hostname.toLowerCase().replace(/^www\./, "");
  // A snapshot of the keys: deleting while iterating the live params skips entries.
  for (const key of new Set(normalized.searchParams.keys())) {
    if (trackingParam.test(key)) normalized.searchParams.delete(key);
  }
  normalized.searchParams.sort();
  normalized.pathname = normalized.pathname.replace(/\/+$/, "") || "/";
  const hash = createHash("sha256").update(normalized.href).digest("base64url").slice(0, 16);
  return `submitted:${normalized.hostname}:${hash}`;
}

/**
 * Converts a submitted posting to an encoded job, as of `now` (its fetch time, and its posting
 * date when it states none); the caller decodes it with `jobSchema`.
 */
export function documentToJob(
  id: string,
  { markdown, metadata }: SubmittedPosting,
  now: DateTime.Utc,
): typeof jobSchema.Encoded {
  return {
    id,
    title: metadata.title,
    company: metadata.company,
    url: metadata.url.href,
    datePosted: DateTime.formatIso(metadata.datePosted ?? now),
    lastFetchedAt: DateTime.formatIso(now),
    offline: metadata.offline ?? false,
    markdown,
    salary: metadata.salary ?? null,
    employmentType: metadata.employmentType ?? null,
    locationTypes: metadata.locationTypes ?? [],
    candidateCountries: metadata.candidateCountries ?? [],
  };
}

/** The submitted posting's metadata in its encoded, JSON-safe form, as `jobs.meta` stores it. */
export const submittedMetadata = (posting: SubmittedPosting): Record<string, unknown> =>
  Schema.encodeSync(submittedPostingSchema.fields.metadata)(posting.metadata);
