/**
 * Resume export: a resume version in the one fixed resume template, as an HTML preview or a PDF.
 * A version is filled into the template once, by one model call, and the filled template is
 * stored. Infrastructure and model failures are defects; callers see only the domain errors in
 * `./schema` and profile's `ResumeVersionNotFound`.
 */
export * as ResumeExport from "./service";

import { BunServices } from "@effect/platform-bun";
import { Restate } from "@t0ster/restate-effect";
import { Context, Effect, Layer } from "effect";

import { type ResumeVersionRef, ResumeVersionNotFound } from "#packages/profile/schema";
import { Profile } from "#packages/profile/service";

import { ResumeRenderer } from "./lib/render";
import { TemplateFilling } from "./restate";
import type { FilledTemplate, ResumeNotExportable } from "./schema";

export interface Interface {
  /**
   * The user's version, with ready text, as one self-contained HTML page (inline CSS, no
   * scripts); `name` is the resume's name.
   */
  readonly preview: (
    input: ResumeVersionRef,
  ) => Effect.Effect<{ name: string; html: string }, ResumeVersionNotFound | ResumeNotExportable>;
  /** The user's version, with ready text, as an A4 PDF; `name` is the resume's name. */
  readonly pdf: (
    input: ResumeVersionRef,
  ) => Effect.Effect<
    { name: string; pdf: Uint8Array },
    ResumeVersionNotFound | ResumeNotExportable
  >;
}

/** Resume versions in the resume template. */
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
        const template = yield* filledTemplate(input);
        return { name: template.name, html: yield* renderer.html(template) };
      }),
      pdf: Effect.fn("ResumeExport.pdf")(function* (input) {
        const template = yield* filledTemplate(input);
        return { name: template.name, pdf: yield* renderer.pdf(template) };
      }),
    });
  }),
).pipe(Layer.provide([Profile.layer, ResumeRenderer.layer.pipe(Layer.provide(BunServices.layer))]));
