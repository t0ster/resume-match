/**
 * Implements profile's Restate contracts; {@link ProfileRestateHandlers} registers them with the
 * Restate endpoint. Inputs and step results hold resumes, so Restate keeps no journal after
 * completion.
 */
import { Restate } from "@t0ster/restate-effect";
import { Effect, Layer, Schema } from "effect";

import { isRetryableModelError, modelErrorSchema } from "#lib/llm/errors";
import { ResumeExtraction } from "#packages/resume-extraction/service";

import { ProfileStore } from "./lib/store";
import { ProfileRestate } from "./restate";
import {
  type CreateResumeInput,
  originalVersionId,
  ResumeAlreadyExists,
  ResumeNotFound,
  ResumeVersionAlreadyExists,
  ResumeVersionNotEditable,
  ResumeVersionNotFound,
  globalMatchingEnabledSchema,
  resumeVersionAddedSchema,
  resumeVersionIdSchema,
} from "./schema";
import { GlobalMatchingEnabledListener, ResumeVersionAddedListener } from "./service";

const journalRetention = "0 seconds";

const resumeProcessing = Restate.client(ProfileRestate.ResumeProcessing);

/** The version `ResumeProcessing` processes: its key. */
const currentResumeVersionId = Restate.key.pipe(
  Effect.flatMap(Schema.decodeEffect(resumeVersionIdSchema)),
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
          yield* resumeProcessing
            .key(originalVersionId(resume.resumeId))
            .run({ source }, { discard: true });
        }
        return { resumeId: resume.resumeId };
      }),
    createResumeVersion: ({ userId, source, ...version }) =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        const invocationId = yield* Restate.currentInvocationId;
        const created = yield* Restate.run(
          "insert-processing-resume-version",
          store.beginResumeVersionCreation(userId, version, invocationId),
          {
            success: Schema.Literals(["processing-required", "already-processed"]),
            error: Schema.Union([ResumeNotFound, ResumeVersionAlreadyExists]),
          },
        );
        // Restate may have forgotten a completed processing run; never repeat paid processing.
        if (created === "processing-required") {
          yield* resumeProcessing.key(version.resumeVersionId).run({ source }, { discard: true });
        }
        return { resumeVersionId: version.resumeVersionId };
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
 * Converts the resume version's source to Markdown and stores it; whether its text is ready. A PDF
 * without text fails the version instead. Extraction that ends otherwise marks the version failed.
 */
const prepareResume = (source: CreateResumeInput["source"]) =>
  Effect.gen(function* () {
    const store = yield* ProfileStore.Service;
    const resumeExtraction = yield* ResumeExtraction.Service;
    const resumeVersionId = yield* currentResumeVersionId;
    // Retryable model failures get three step attempts; then any model failure dies, the
    // invocation fails and `Restate.onError` marks the version failed.
    const markdown =
      "markdown" in source
        ? source.markdown
        : yield* Restate.run(
            "resume-extraction",
            resumeExtraction.fromPdf(Uint8Array.fromBase64(source.pdfBase64)),
            {
              success: Schema.String,
              error: modelErrorSchema,
              retry: { while: isRetryableModelError },
            },
          ).pipe(Effect.orDie);
    // A PDF without text, e.g. a scan, converts to blank Markdown: nothing to analyze or match.
    if (!markdown.trim()) {
      yield* Restate.run("fail-resume", store.failResumeVersion(resumeVersionId), {
        success: Schema.Void,
        error: Schema.Never,
      });
      return false;
    }
    yield* Restate.run("complete-resume", store.completeResumeVersion(resumeVersionId, markdown), {
      success: Schema.Void,
      error: Schema.Never,
    });
    return true;
  }).pipe(
    // Extraction ended for good without a result: the invocation was cancelled or failed.
    // shortcut: fail-resume shares the step retry budget, so a persistently failing write
    // leaves the version processing; fine until such writes are seen.
    Restate.onError(() =>
      Effect.gen(function* () {
        const store = yield* ProfileStore.Service;
        yield* Restate.run("fail-resume", store.failResumeVersion(yield* currentResumeVersionId), {
          success: Schema.Void,
          error: Schema.Never,
        });
      }).pipe(Effect.orDie),
    ),
  );

const resumeProcessingHandlers = ProfileRestate.ResumeProcessing.toLayer(
  {
    run: ({ source }) =>
      Effect.gen(function* () {
        if (!(yield* prepareResume(source))) return;
        // After the text is ready: a failure from here on leaves it ready.
        const resumeVersionId = yield* currentResumeVersionId;
        const store = yield* ProfileStore.Service;
        const event = yield* Restate.run(
          "read-resume-version",
          Effect.map(store.getResumeVersion(resumeVersionId), (version) =>
            version
              ? { profileId: version.profileId, resumeId: version.resumeId, resumeVersionId }
              : null,
          ),
          { success: Schema.NullOr(resumeVersionAddedSchema), error: Schema.Never },
        );
        // A resume deleted meanwhile is never analyzed.
        if (event) yield* (yield* ResumeVersionAddedListener).resumeVersionAdded(event);
      }),
  },
  // Bounded steps, then a defect fails the invocation, so `Restate.onError` marks it failed.
  {
    journalRetention,
    onDefect: "fail",
    runRetry: { maxAttempts: 3, initialInterval: "2 seconds" },
  },
).pipe(Layer.provide([ProfileStore.layer, ResumeExtraction.layer]));

const resumeMatchingHandlers = ProfileRestate.ResumeMatching.toLayer({
  enableGlobalMatching: (input) =>
    Effect.gen(function* () {
      const store = yield* ProfileStore.Service;
      const event = yield* Restate.run(
        "enable-global-matching",
        store.enableGlobalMatching(input),
        {
          success: globalMatchingEnabledSchema,
          error: ResumeVersionNotFound,
        },
      );
      // Re-sending after a repeated promotion is safe: matching fills only missing results.
      yield* (yield* GlobalMatchingEnabledListener).globalMatchingEnabled(event);
    }),
  updateResumeVersion: (input) =>
    Effect.gen(function* () {
      const store = yield* ProfileStore.Service;
      const event = yield* Restate.run("update-resume-version", store.updateResumeVersion(input), {
        success: resumeVersionAddedSchema,
        error: Schema.Union([ResumeVersionNotFound, ResumeVersionNotEditable]),
      });
      // Now matchable: analyzed and matched like a new version; a non-matchable edit starts nothing.
      if (!input.nonMatchable) yield* (yield* ResumeVersionAddedListener).resumeVersionAdded(event);
    }),
  setMatchingStopped: (input) =>
    Effect.gen(function* () {
      const store = yield* ProfileStore.Service;
      const event = yield* Restate.run("set-matching-stopped", store.setMatchingStopped(input), {
        success: resumeVersionAddedSchema,
        error: ResumeVersionNotFound,
      });
      if (!input.stopped) yield* (yield* ResumeVersionAddedListener).resumeVersionAdded(event);
    }),
}).pipe(Layer.provide(ProfileStore.layer));

/** Profile's Restate handlers; the endpoint provides its durable listeners. */
export const ProfileRestateHandlers = Layer.mergeAll(
  resumeCreationHandlers,
  resumeProcessingHandlers,
  resumeMatchingHandlers,
);
