/** Resume export's tables, in the `resume_export` Postgres schema; private to resume-export. */
import { jsonb, pgSchema, text, timestamp } from "drizzle-orm/pg-core";

export const schema = pgSchema("resume_export");

/**
 * A resume version's filled resume template, stored once it fits. Replaced only when an
 * non-matchable version's Markdown changed since it was filled; matchable versions' text never changes.
 */
export const filledTemplates = schema.table("filled_templates", {
  /** Profile's resume version ID; no FK across module schemas. */
  resumeVersionId: text("resume_version_id").primaryKey(),
  /** SHA-256 (hex) of the Markdown the template was filled from. */
  markdownSha256: text("markdown_sha256").notNull(),
  /** The encoded filled template. */
  template: jsonb("template").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
