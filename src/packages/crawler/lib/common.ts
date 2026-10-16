import { z } from "zod";

import type { MarkdownWithMeta } from "@/lib/markdown-with-meta";

/** schema.org JobPosting `employmentType` values. */
export const employmentTypeSchema = z.enum([
  "FULL_TIME",
  "PART_TIME",
  "CONTRACTOR",
  "TEMPORARY",
  "INTERN",
  "VOLUNTEER",
  "PER_DIEM",
  "OTHER",
]);

/** schema.org `unitText` values for salary periods. */
export const salaryPeriodSchema = z.enum(["HOUR", "DAY", "WEEK", "MONTH", "YEAR"]);

/**
 * State shared across scraping tasks. Site functions cache what they set up here
 * (tokens, cookies) so later tasks reuse it.
 */
export interface ScrapeSession {}

export function createScrapeSession(): ScrapeSession {
  return {};
}

/** Signature of every site module's `jobToMarkdown`. */
export type JobToMarkdown = (url: URL, session: ScrapeSession) => Promise<MarkdownWithMeta>;
