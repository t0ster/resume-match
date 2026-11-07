/** Resume export's tables, in the `resume_export` Postgres schema; private to resume-export. */
import { jsonb, pgSchema, text, timestamp } from "drizzle-orm/pg-core";

export const schema = pgSchema("resume_export");

/** A resume version's filled resume template, stored once it fits; never updated. */
export const filledTemplates = schema.table("filled_templates", {
  /** Profile's resume version ID; no FK across module schemas. */
  resumeVersionId: text("resume_version_id").primaryKey(),
  /** The encoded filled template. */
  template: jsonb("template").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
