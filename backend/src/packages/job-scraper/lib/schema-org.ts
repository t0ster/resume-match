import { Schema } from "effect";

/** schema.org JobPosting `employmentType` values, as published in the page's JSON-LD. */
export const employmentTypeSchema = Schema.Literals([
  "FULL_TIME",
  "PART_TIME",
  "CONTRACTOR",
  "TEMPORARY",
  "INTERN",
  "VOLUNTEER",
  "PER_DIEM",
  "OTHER",
]);

/** schema.org `unitText` values for salary periods, as published in the page's JSON-LD. */
export const salaryPeriodSchema = Schema.Literals(["HOUR", "DAY", "WEEK", "MONTH", "YEAR"]);

/** Work arrangement as a job site states it; job sources normalize it to job `locationTypes`. */
export const locationTypeSchema = Schema.Literals(["TELECOMMUTE", "ONSITE", "HYBRID"]);
