/**
 * Restate contracts of profile: durable resume creation and processing. Schemas and declared
 * failures only; `./restate.handlers` implements them.
 */
export * as ProfileRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import {
  createResumeInputSchema,
  createResumeOutputSchema,
  createResumeVersionInputSchema,
  createResumeVersionOutputSchema,
  ResumeAlreadyExists,
  ResumeNotFound,
  ResumeVersionAlreadyExists,
  resumeVersionRefSchema,
  setMatchingStoppedInputSchema,
  ResumeVersionNotEditable,
  ResumeVersionNotFound,
  updateResumeVersionInputSchema,
} from "./schema";

/**
 * Turns a created resume version's source into its Markdown, then publishes `ResumeVersionAdded`;
 * keyed by resume version ID (an original's is its resume's ID).
 */
export const ResumeProcessing = Restate.workflow(
  "ResumeProcessing",
  {
    run: Restate.handler({
      input: Schema.Struct({ source: createResumeInputSchema.fields.source }),
      success: Schema.Void,
    }),
  },
  { ingressPrivate: true },
);

/**
 * Creates a resume with an extracting original version, and the user's profile with the first
 * one, or a version derived from a resume's original; then starts {@link ResumeProcessing} without
 * waiting. Callers reuse the creation request ID as the idempotency key; a different creation for
 * a taken resume ID fails.
 */
export const ResumeCreation = Restate.service("ResumeCreation", {
  createResume: Restate.handler({
    input: createResumeInputSchema.mapFields(Struct.omit(["requestId"])),
    success: createResumeOutputSchema,
    error: ResumeAlreadyExists,
  }),
  createResumeVersion: Restate.handler({
    input: createResumeVersionInputSchema.mapFields(Struct.omit(["requestId"])),
    success: createResumeVersionOutputSchema,
    error: Schema.Union([ResumeNotFound, ResumeVersionAlreadyExists]),
  }),
});

/**
 * Changes what a version is matched against durably before notifying a listener: promotion to
 * global matching never re-analyzes text; a non-matchable version made matchable is announced as
 * added, so it is analyzed and matched.
 */
export const ResumeMatching = Restate.service("ResumeMatching", {
  enableGlobalMatching: Restate.handler({
    input: resumeVersionRefSchema,
    success: Schema.Void,
    error: ResumeVersionNotFound,
  }),
  /**
   * Replaces a non-matchable version's Markdown; unless it stays non-matchable, also makes it
   * matchable and publishes `ResumeVersionAdded`.
   */
  updateResumeVersion: Restate.handler({
    input: updateResumeVersionInputSchema,
    success: Schema.Void,
    error: Schema.Union([ResumeVersionNotFound, ResumeVersionNotEditable]),
  }),
  /** Resuming publishes `ResumeVersionAdded`, so missing analysis and matches are computed. */
  setMatchingStopped: Restate.handler({
    input: setMatchingStoppedInputSchema,
    success: Schema.Void,
    error: ResumeVersionNotFound,
  }),
});
