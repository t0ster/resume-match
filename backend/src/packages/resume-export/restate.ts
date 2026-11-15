/**
 * Restate contract of resume export: filling a version's resume template once. Schemas and
 * declared failures only; `./restate.handlers` implements it.
 */
export * as ResumeExportRestate from "./restate";

import { Restate } from "@t0ster/restate-effect";
import { Schema } from "effect";

import { ResumeVersionNotFound } from "#packages/profile/schema";

import { filledTemplateSchema, ResumeNotExportable } from "./schema";

/**
 * Fills resume templates, keyed by resume version ID, and holds no state: one version's requests
 * run one at a time, so concurrent exports of a version make one model call. Callers check the
 * version's owner and text status first.
 */
export const TemplateFilling = Restate.object("TemplateFilling", {
  /**
   * The version's stored filled template, if filled from its current Markdown; otherwise fills
   * it from the version's Markdown and stores it, replacing one filled from a non-matchable version's
   * older Markdown. A version that does not fit is reported, not stored, so a later request asks
   * the model again. A version deleted since the caller's check is not found.
   */
  getFilledTemplate: Restate.handler({
    input: Schema.Void,
    success: filledTemplateSchema,
    error: Schema.Union([ResumeNotExportable, ResumeVersionNotFound]),
  }),
});
