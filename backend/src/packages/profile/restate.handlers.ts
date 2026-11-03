/**
 * Implements profile's Restate contracts; {@link ProfileRestateHandlers} registers them with the
 * Restate endpoint. Inputs and step results hold resumes, so Restate keeps no journal after
 * completion.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { userIdSchema } from "#lib/auth";
import { PdfToMarkdown } from "#packages/pdf-to-markdown/service";
import { structuredResumeSchema } from "#packages/structured-resume/schema";
import { StructuredResume } from "#packages/structured-resume/service";

import { ProfileStore } from "./lib/store";
import { ProfileRestate } from "./restate";
import {
  type CreateResumeInput,
  originalVersionId,
  ResumeAlreadyExists,
  resumeIdSchema,
} from "./schema";
import { ResumeReadyListener } from "./service";

const journalRetention = "0 seconds";

const resumeProcessing = Restate.client(ProfileRestate.ResumeProcessing);

/** The original version `ResumeProcessing` processes: its key is the resume ID. */
const currentOriginalVersionId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(resumeIdSchema)),
  Effect.map(originalVersionId),
  Effect.orDie,
);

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

/**
 * Converts and extracts the resume version, then completes it; whether it is ready. A PDF without
 * text fails the version instead. Processing that ends otherwise marks the version failed.
 */
const prepareResume = (source: CreateResumeInput["source"]) =>
  Effect.gen(function* () {
    const store = yield* ProfileStore.Service;
    const pdfToMarkdown = yield* PdfToMarkdown.Service;
    const structuredResume = yield* StructuredResume.Service;
    const resumeVersionId = yield* currentOriginalVersionId;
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
      yield* Restate.run("fail-resume", store.failResumeVersion(resumeVersionId), {
        success: Schema.Void,
        error: Schema.Never,
      });
      return false;
    }
    const structured = yield* Restate.run(
      "extract-structured-resume",
      structuredResume.extract(markdown).pipe(Effect.orDie),
      { success: structuredResumeSchema, error: Schema.Never },
    );
    yield* Restate.run(
      "complete-resume",
      store.completeResumeVersion(resumeVersionId, markdown, structured),
      { success: Schema.Void, error: Schema.Never },
    );
    return true;
  }).pipe(
    // Processing ended for good without a result: the invocation was cancelled or failed.
    // shortcut: fail-resume shares the step retry budget, so a persistently failing write
    // leaves the version processing; fine until such writes are seen.
    Restate.onError(() =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        yield* Restate.run(
          "fail-resume",
          store.failResumeVersion(yield* currentOriginalVersionId),
          {
            success: Schema.Void,
            error: Schema.Never,
          },
        );
      }).pipe(Effect.orDie),
    ),
  );

const resumeProcessingHandlers = ProfileRestate.ResumeProcessing.toLayer(
  {
    run: ({ source }) =>
      Effect.gen(function* () {
        if (!(yield* prepareResume(source))) return;
        // After the version is ready: a failure from here on leaves it ready.
        const resumeVersionId = yield* currentOriginalVersionId;
        const resumeId = resumeIdSchema.make(resumeVersionId);
        const store = yield* ProfileStore.Service;
        const userId = yield* Restate.run("find-resume-owner", store.findResumeOwner(resumeId), {
          success: userIdSchema,
          error: Schema.Never,
        });
        yield* (yield* ResumeReadyListener).resumeReady({ userId, resumeId, resumeVersionId });
      }),
  },
  // Bounded steps, then a defect fails the invocation, so `Restate.onError` marks it failed.
  {
    journalRetention,
    onDefect: "fail",
    runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
  },
).pipe(Layer.provide([ProfileStore.layer, PdfToMarkdown.layer, StructuredResume.layer]));

/** Profile's Restate handlers; the endpoint provides {@link ResumeReadyListener}. */
export const ProfileRestateHandlers = Layer.mergeAll(
  resumeCreationHandlers,
  resumeProcessingHandlers,
);
