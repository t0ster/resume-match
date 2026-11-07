/**
 * Implements resume export's Restate contract; {@link ResumeExportRestateHandlers} registers it
 * with the Restate endpoint. Steps hold resumes, so Restate keeps no journal after completion.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { isRetryableModelError, type ModelError, modelErrorSchema } from "#lib/llm";
import { ResumeVersionNotFound, resumeVersionIdSchema } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";

import { fillTemplate } from "./lib/fill";
import { ResumeExportStore } from "./lib/store";
import { TemplateFilling } from "./restate";
import { filledTemplateSchema, ResumeNotExportable } from "./schema";

/**
 * Model attempts of one fill: retryable model errors (invalid output included) are retried,
 * ResumeNotExportable never.
 */
const fillAttempts = 3;

/** Whether another fill attempt may succeed: a model failure the shared policy retries. */
const isRetryableFillError = (error: ResumeNotExportable | ModelError) =>
  error._tag !== "ResumeNotExportable" && isRetryableModelError(error);

/** The `TemplateFilling` key: the resume version ID; a key that is not one is a defect. */
const currentResumeVersionId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(resumeVersionIdSchema)),
  Effect.orDie,
);

const templateFillingHandlers = TemplateFilling.toLayer(
  {
    getFilledTemplate: () =>
      Effect.gen(function* () {
        const resumeVersionId = yield* currentResumeVersionId;
        const store = yield* ResumeExportStore.Service;
        const profile = yield* Profile.Service;
        const stored = yield* Restate.run(
          "read-filled-template",
          store.findFilledTemplate(resumeVersionId),
          { success: Schema.UndefinedOr(filledTemplateSchema), error: Schema.Never },
        );
        if (stored) return stored;
        const markdown = yield* Restate.run(
          "read-resume-version",
          // Deleted since the caller's check, or (never expected) without ready text.
          Effect.flatMap(profile.getResumeVersion(resumeVersionId), (version) =>
            version?.textStatus === "ready" && version.markdown !== null
              ? Effect.succeed(version.markdown)
              : Effect.fail(new ResumeVersionNotFound({ resumeVersionId })),
          ),
          { success: Schema.String, error: ResumeVersionNotFound },
        );
        const template = yield* Restate.run("fill-template", fillTemplate(markdown), {
          success: filledTemplateSchema,
          error: Schema.Union([ResumeNotExportable, ...modelErrorSchema.members]),
          retry: {
            maxAttempts: fillAttempts,
            while: isRetryableFillError,
          },
        }).pipe(
          // Model failures after retries are defects; a version that does not fit is the caller's.
          Effect.catchIf(
            (error): error is Exclude<typeof error, ResumeNotExportable> =>
              error._tag !== "ResumeNotExportable",
            Effect.die,
          ),
        );
        yield* Restate.run(
          "store-filled-template",
          store.saveFilledTemplate(resumeVersionId, template),
          { success: Schema.Void, error: Schema.Never },
        );
        return template;
      }),
  },
  // Callers wait through ingress: bounded steps, then a defect fails the call instead of pausing.
  {
    journalRetention: "0 seconds",
    onDefect: "fail",
    runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
  },
);

/** Resume export's Restate handlers, with their dependencies. */
export const ResumeExportRestateHandlers = templateFillingHandlers.pipe(
  Layer.provide([ResumeExportStore.layer, Profile.layer]),
);
