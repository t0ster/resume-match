/**
 * Implements profile's Restate contracts; {@link ProfileRestateHandlers} registers them with the
 * Restate endpoint. Inputs and step results hold resumes, so Restate keeps no journal after
 * completion.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { PdfToMarkdown } from "#packages/pdf-to-markdown/service";
import { structuredResumeSchema } from "#packages/structured-resume/schema";
import { StructuredResume } from "#packages/structured-resume/service";

import { ProfileStore } from "./lib/store";
import { ProfileRestate } from "./restate";
import { ResumeAlreadyExists } from "./schema";

const journalRetention = "0 seconds";

const resumeProcessing = Restate.client(ProfileRestate.ResumeProcessing);

const resumeCreationHandlers = ProfileRestate.ResumeCreation.toLayer(
  {
    createResume: ({ userId, source, ...resume }) =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        const invocationId = yield* Restate.currentInvocationId;
        const created = yield* Restate.run(
          "insert-processing-resume",
          store.beginResumeCreation(userId, resume, invocationId),
          {
            success: Schema.Literals(["processing-required", "already-processed"]),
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
  // Callers wait through ingress: bounded steps, then a defect fails the call instead of pausing.
  {
    journalRetention,
    onDefect: "fail",
    runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
  },
).pipe(Layer.provide(ProfileStore.layer));

const resumeProcessingHandlers = ProfileRestate.ResumeProcessing.toLayer(
  {
    run: ({ source }) =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        const pdfToMarkdown = yield* PdfToMarkdown.Service;
        const structuredResume = yield* StructuredResume.Service;
        const resumeId = yield* Restate.key;
        // Model failures stay defects: each step gets three attempts, then the invocation fails and
        // `Restate.onError` marks the version failed.
        const markdown =
          "markdown" in source
            ? source.markdown
            : yield* Restate.run(
                "pdf-to-markdown",
                pdfToMarkdown.convert(Uint8Array.fromBase64(source.pdfBase64)).pipe(Effect.orDie),
                { success: Schema.String, error: Schema.Never },
              );
        // A PDF without text, e.g. a scan, converts to blank Markdown: nothing to extract or match.
        if (!markdown.trim()) {
          yield* Restate.run("fail-resume", store.failResumeVersion(resumeId), {
            success: Schema.Void,
            error: Schema.Never,
          });
          return;
        }
        const structured = yield* Restate.run(
          "extract-structured-resume",
          structuredResume.extract(markdown).pipe(Effect.orDie),
          { success: structuredResumeSchema, error: Schema.Never },
        );
        yield* Restate.run(
          "complete-resume",
          store.completeResumeVersion(resumeId, markdown, structured),
          { success: Schema.Void, error: Schema.Never },
        );
      }).pipe(
        // Processing ended for good without a result: the invocation was cancelled or failed.
        // shortcut: fail-resume shares the step retry budget, so a persistently failing write
        // leaves the version processing; fine until such writes are seen.
        Restate.onError(() =>
          Effect.gen(function* () {
            const store = yield* ProfileStore.Service;
            yield* Restate.run("fail-resume", store.failResumeVersion(yield* Restate.key), {
              success: Schema.Void,
              error: Schema.Never,
            });
          }).pipe(Effect.orDie),
        ),
      ),
  },
  // Bounded steps, then a defect fails the invocation, so `Restate.onError` marks it failed.
  {
    journalRetention,
    onDefect: "fail",
    runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
  },
).pipe(Layer.provide([ProfileStore.layer, PdfToMarkdown.layer, StructuredResume.layer]));

export const ProfileRestateHandlers = Layer.mergeAll(
  resumeCreationHandlers,
  resumeProcessingHandlers,
);
