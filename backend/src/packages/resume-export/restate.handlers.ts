/**
 * Implements resume export's Restate contract; {@link ResumeExportRestateHandlers} registers it
 * with the Restate endpoint. Steps hold resumes, so Restate keeps no journal after completion.
 */
import { createHash } from "node:crypto";

import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { modelErrorSchema } from "#lib/llm/errors";
import { ResumeVersionNotFound, resumeVersionIdSchema } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";

import { fillAttempts, fillTemplate, isRetryableFillError } from "./lib/fill";
import { ResumeExportStore } from "./lib/store";
import { TemplateFilling } from "./restate";
import { filledTemplateSchema, ResumeNotExportable } from "./schema";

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
        // A non-matchable version's Markdown changes: a template filled from older Markdown is refilled.
        const markdownSha256 = createHash("sha256").update(markdown).digest("hex");
        const stored = yield* Restate.run(
          "read-filled-template",
          store.findFilledTemplate(resumeVersionId, markdownSha256),
          { success: Schema.UndefinedOr(filledTemplateSchema), error: Schema.Never },
        );
        if (stored) return stored;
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
          store.saveFilledTemplate(resumeVersionId, markdownSha256, template),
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
