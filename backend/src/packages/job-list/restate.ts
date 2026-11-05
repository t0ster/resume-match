/**
 * Restate contracts of the job list: {@link JobListSync} keeps job-list's copies of postings, job
 * classifiers and match list items current from pipeline's events, and adds entries on imports.
 * Schemas only; `./restate.handlers` implements them.
 *
 * Database failures are defects, which Restate retries.
 */
export * as JobListRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import {
  jobAnalysisChangedSchema,
  jobImportedSchema,
  matchChangedSchema,
} from "#packages/pipeline/schema";

/** Copies and entries from pipeline's events; each upsert is revision-guarded. */
export const JobListSync = Restate.service(
  "JobListSync",
  {
    /**
     * Stores the posting's list facts unless a stored copy has the same or a higher posting
     * revision, and adds the job to the profile's job list unless an entry exists: triage, trash
     * and deletion are kept, so a deleted entry stays deleted.
     */
    onJobImported: Restate.handler({ input: jobImportedSchema, success: Schema.Void }),
    /** Stores the job classifier results unless a stored copy has the same or a higher revision. */
    onJobAnalysisChanged: Restate.handler({
      input: jobAnalysisChangedSchema,
      success: Schema.Void,
    }),
    /** Stores the match's list facts unless a stored copy has the same or a higher revision. */
    onMatchChanged: Restate.handler({ input: matchChangedSchema, success: Schema.Void }),
  },
  { ingressPrivate: true },
);
