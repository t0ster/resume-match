export * as ResumeExportStore from "./store";

import { eq } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import { Database } from "#packages/db/service";
import type { ResumeVersionId } from "#packages/profile/schema";

import { type FilledTemplate, filledTemplateSchema } from "../schema";
import { filledTemplates } from "./tables";

export interface Interface {
  /** The version's stored filled template; undefined before it is filled. */
  readonly findFilledTemplate: (
    resumeVersionId: ResumeVersionId,
  ) => Effect.Effect<FilledTemplate | undefined>;
  /** Stores the version's filled template; a stored one is kept. */
  readonly saveFilledTemplate: (
    resumeVersionId: ResumeVersionId,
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
      findFilledTemplate: Effect.fn("findFilledTemplate")(function* (resumeVersionId) {
        const [row] = yield* db
          .select({ template: filledTemplates.template })
          .from(filledTemplates)
          .where(eq(filledTemplates.resumeVersionId, resumeVersionId));
        return row && (yield* decodeTemplate(row.template));
      }, Effect.orDie),
      saveFilledTemplate: Effect.fn("saveFilledTemplate")(function* (resumeVersionId, template) {
        yield* db
          .insert(filledTemplates)
          .values({ resumeVersionId, template: yield* encodeTemplate(template) })
          .onConflictDoNothing();
      }, Effect.orDie),
    });
  }),
);
