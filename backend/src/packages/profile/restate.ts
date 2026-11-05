/**
 * Restate contracts of profile: durable resume creation and processing. Schemas and declared
 * failures only; `./restate.handlers` implements them.
 */
export * as ProfileRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema, Struct } from "effect";

import { createResumeInputSchema, createResumeOutputSchema, ResumeAlreadyExists } from "./schema";

/**
 * Turns a created resume's source into its Markdown, then publishes `ResumeVersionAdded`; keyed by
 * resume ID.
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
 * one, then starts {@link ResumeProcessing} without waiting. Callers reuse the creation request ID
 * as the idempotency key; a different creation for a taken resume ID fails.
 */
export const ResumeCreation = Restate.service("ResumeCreation", {
  createResume: Restate.handler({
    input: createResumeInputSchema.mapFields(Struct.omit(["requestId"])),
    success: createResumeOutputSchema,
    error: ResumeAlreadyExists,
  }),
});
