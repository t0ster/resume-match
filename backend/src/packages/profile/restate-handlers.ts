/**
 * Implements profile's Restate contracts; {@link layer} registers them with the Restate endpoint.
 * Inputs and step results hold resumes, so Restate keeps no journal after
 * completion.
 */
export * as ProfileRestateHandlers from "./restate-handlers";

import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { pdfToMarkdown } from "#packages/pdf-to-markdown";
import { extractStructuredResume } from "#packages/structured-resume";
import { structuredResumeSchema } from "#packages/structured-resume/schema";

import { ProfileStore } from "./lib/store";
import { ResumeCreation, ResumeProcessing } from "./restate";
import { ResumeAlreadyExists } from "./schema";

const journalRetention = "0 seconds";

const resumeProcessing = Restate.client(ResumeProcessing);

const resumeCreationLayer = ResumeCreation.toLayer(
  {
    createResume: ({ userId, source, ...resume }) =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        const invocationId = yield* Restate.currentInvocationId;
        const created = yield* Restate.run(
          "insert-processing-resume",
          store.beginResumeCreation(userId, resume, invocationId),
          {
            success: Schema.Literals(["processing-required", "already-ready"]),
            error: ResumeAlreadyExists,
          },
        );
        // Restate may have forgotten a completed processing run; never repeat paid processing.
        if (created === "processing-required") {
          yield* resumeProcessing.key(resume.resumeId).run({ source }, { discard: true });
        }
        return { resumeId: resume.resumeId };
      }),
  },
  { journalRetention },
).pipe(Layer.provide(ProfileStore.layer));

const resumeProcessingLayer = ResumeProcessing.toLayer(
  {
    run: ({ source }) =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        const resumeId = yield* Restate.key;
        const markdown =
          "markdown" in source
            ? source.markdown
            : yield* Restate.run(
                "pdf-to-markdown",
                Effect.promise(() => pdfToMarkdown(Uint8Array.fromBase64(source.pdfBase64))),
                { success: Schema.String, error: Schema.Never },
              );
        const structured = yield* Restate.run(
          "extract-structured-resume",
          Effect.promise(() => extractStructuredResume(markdown)),
          { success: structuredResumeSchema, error: Schema.Never },
        );
        yield* Restate.run(
          "complete-resume",
          store.completeResumeVersion(resumeId, markdown, structured),
          { success: Schema.Void, error: Schema.Never },
        );
      }),
  },
  { journalRetention },
).pipe(Layer.provide(ProfileStore.layer));

export const layer = Layer.mergeAll(resumeCreationLayer, resumeProcessingLayer);
