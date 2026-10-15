import { z } from "zod";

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

/** schema.org JobPosting `jobLocationType` values; absent means not stated. */
export const locationTypeSchema = z.enum(["TELECOMMUTE"]);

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

/** Prepends `frontmatter` as YAML; omits undefined fields. Each site module defines its own shape. */
export function withFrontmatter(frontmatter: object, markdown: string): string {
  return `---\n${Bun.YAML.stringify(frontmatter, null, 2)}\n---\n\n${markdown}`;
}

/** Signature of every site module's `jobToMarkdown`. */
export type JobToMarkdown = (url: URL, session: ScrapeSession) => Promise<string>;
