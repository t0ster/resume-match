export * as ResumeExportStore from "./store";

import { and, eq } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import { Database } from "#packages/db/service";
import type { ResumeVersionId } from "#packages/profile/schema";

import { type FilledTemplate, filledTemplateSchema } from "../schema";
import { filledTemplates } from "./tables";

export interface Interface {
  /**
   * The version's stored filled template, if it was filled from Markdown with this SHA-256;
   * undefined before it is filled or after a non-matchable version's Markdown changed.
   */
  readonly findFilledTemplate: (
    resumeVersionId: ResumeVersionId,
    markdownSha256: string,
  ) => Effect.Effect<FilledTemplate | undefined>;
  /** Stores the version's filled template and the hash of its Markdown, replacing a stored one. */
  readonly saveFilledTemplate: (
    resumeVersionId: ResumeVersionId,
    markdownSha256: string,
    template: FilledTemplate,
  ) => Effect.Effect<void>;
}

/** Filled template persistence. Database failures and invalid stored templates are defects. */
export class Service extends Context.Service<Service, Interface>()(
  "resume-match/resume-export/ResumeExportStore",
) {}

const decodeTemplate = Schema.decodeUnknownEffect(filledTemplateSchema);
const encodeTemplate = Schema.encodeEffect(filledTemplateSchema);

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* Database.Service;
    return Service.of({
      findFilledTemplate: Effect.fn("findFilledTemplate")(function* (
        resumeVersionId,
        markdownSha256,
      ) {
        const [row] = yield* db
          .select({ template: filledTemplates.template })
          .from(filledTemplates)
          .where(
            and(
              eq(filledTemplates.resumeVersionId, resumeVersionId),
              eq(filledTemplates.markdownSha256, markdownSha256),
            ),
          );
        return row && (yield* decodeTemplate(row.template));
      }, Effect.orDie),
      saveFilledTemplate: Effect.fn("saveFilledTemplate")(function* (
        resumeVersionId,
        markdownSha256,
        template,
      ) {
        const encoded = yield* encodeTemplate(template);
        yield* db
          .insert(filledTemplates)
          .values({ resumeVersionId, markdownSha256, template: encoded })
          .onConflictDoUpdate({
            target: filledTemplates.resumeVersionId,
            set: { markdownSha256, template: encoded },
          });
      }, Effect.orDie),
    });
  }),
);
