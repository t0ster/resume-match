/**
 * Resume export: a resume version in one of the fixed resume templates, as an HTML preview or a
 * PDF. The templates share one data shape: a version is filled into it once, by one model call, and
 * the filled template is stored; switching templates never calls the model. Arbitrary resume
 * Markdown can also be rendered as a PDF statelessly (`markdownPdf`): filled on every call, never stored. Infrastructure and model failures are defects; callers see only the domain errors in
 * `./schema` and profile's `ResumeVersionNotFound`.
 */
export * as ResumeExport from "./service";

import { BunServices } from "@effect/platform-bun";
import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import { type ResumeVersionRef, ResumeVersionNotFound } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";

import { fillAttempts, fillTemplate, isRetryableFillError } from "./lib/fill";
import { ResumeRenderer } from "./lib/render";
import { TemplateFilling } from "./restate";
import type {
  FilledTemplate,
  MarkdownExportInput,
  ResumeExportInput,
  ResumeNotExportable,
} from "./schema";

export interface Interface {
  /**
   * The user's version, with ready text, in the given template as one self-contained HTML page (inline CSS, no
   * scripts); `name` is the resume's name.
   */
  readonly preview: (
    input: ResumeExportInput,
  ) => Effect.Effect<{ name: string; html: string }, ResumeVersionNotFound | ResumeNotExportable>;
  /** The user's version, with ready text, in the given template as an A4 PDF; `name` is the resume's name. */
  readonly pdf: (
    input: ResumeExportInput,
  ) => Effect.Effect<
    { name: string; pdf: Uint8Array },
    ResumeVersionNotFound | ResumeNotExportable
  >;
  /**
   * Resume Markdown in the given template as an A4 PDF; `name` is the resume's name. Nothing is
   * stored or cached: every call makes a model call.
   */
  readonly markdownPdf: (
    input: MarkdownExportInput,
  ) => Effect.Effect<{ name: string; pdf: Uint8Array }, ResumeNotExportable>;
}

/** Resume versions in the resume templates. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/resume-export/ResumeExport",
) {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const profile = yield* Profile.Service;
    const renderer = yield* ResumeRenderer.Service;
    // Bound to the process transport (ingress); no idempotency key: the object serializes calls.
    const templateFilling = Restate.Client.orDie(yield* Restate.makeClient(TemplateFilling));

    /** The user's version's filled template; not found unless it is the user's with ready text. */
    const filledTemplate = Effect.fnUntraced(function* ({
      userId,
      resumeVersionId,
    }: ResumeVersionRef): Effect.fn.Return<
      FilledTemplate,
      ResumeVersionNotFound | ResumeNotExportable
    > {
      const profileId = yield* profile.getProfileId(userId);
      const version = yield* profile.getResumeVersion(resumeVersionId);
      if (!profileId || version?.profileId !== profileId || version.textStatus !== "ready") {
        return yield* new ResumeVersionNotFound({ resumeVersionId });
      }
      return yield* templateFilling.key(resumeVersionId).getFilledTemplate(undefined);
    });

    return Service.of({
      preview: Effect.fn("ResumeExport.preview")(function* (input) {
        const data = yield* filledTemplate(input);
        return { name: data.name, html: yield* renderer.html(data, input.template) };
      }),
      pdf: Effect.fn("ResumeExport.pdf")(function* (input) {
        const data = yield* filledTemplate(input);
        return { name: data.name, pdf: yield* renderer.pdf(data, input.template) };
      }),
      markdownPdf: Effect.fn("ResumeExport.markdownPdf")(function* ({ markdown, template }) {
        const data = yield* fillTemplate(markdown).pipe(
          Effect.retry({ times: fillAttempts - 1, while: isRetryableFillError }),
          // Model failures after retries are defects; Markdown that does not fit is the caller's.
          Effect.catchIf(
            (error): error is Exclude<typeof error, ResumeNotExportable> =>
              error._tag !== "ResumeNotExportable",
            Effect.die,
          ),
        );
        return { name: data.name, pdf: yield* renderer.pdf(data, template) };
      }),
    });
  }),
).pipe(Layer.provide([Profile.layer, ResumeRenderer.layer.pipe(Layer.provide(BunServices.layer))]));
