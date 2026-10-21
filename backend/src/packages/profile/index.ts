/**
 * Profiles of users: a user's resumes, each holding a user-entered title, candidate metadata and
 * resume variants. A resume is created with its original variant, which is processing until its
 * Markdown and structured resume are stored, then ready; variants are never edited. Resumes are
 * only soft-deleted. Functions take the external user ID; the profile is created with the user's
 * first resume.
 *
 * Creation runs on Restate: {@link profileService} stores the resume with a processing original
 * variant and returns; {@link resumeVariantProcessing} converts and extracts the variant in the
 * background. Journals are dropped on completion so Restate does not keep resumes.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { pdfToMarkdown } from "#packages/pdf-to-markdown";
import { extractStructuredResume } from "#packages/structured-resume";

import {
  completeVariant,
  ensureProfile,
  findResume,
  insertProcessingResume,
  listResumes as listStoredResumes,
  softDeleteResume,
} from "./lib/store";
import {
  createResumeInputSchema,
  deleteResumeInputSchema,
  getResumeInputSchema,
  listResumesInputSchema,
  type CreateResumeInput,
  type CreateResumeOutput,
  type DeleteResumeInput,
  type DeleteResumeOutput,
  type GetResumeInput,
  type ListResumesInput,
  type Resume,
  type ResumeSummary,
} from "./schema";

export type { CandidateMetadata } from "./schema";

/** Input of `ResumeVariantProcessing/run`; sent only by `Profile/createResume`. */
interface ResumeVariantProcessingInput {
  source: CreateResumeInput["source"];
}

/** Restate keeps no journal after completion: inputs and step results hold resumes. */
const journalRetention = { seconds: 0 };

/**
 * Background processing of one resume variant, keyed by variant ID: source → Markdown →
 * structured resume, then marks the variant ready.
 */
export const resumeVariantProcessing = restate.workflow({
  name: "ResumeVariantProcessing",
  handlers: {
    run: async (
      ctx: restate.WorkflowContext,
      input: ResumeVariantProcessingInput,
    ): Promise<void> => {
      const variantId = ctx.key;

      // 1. Source → Markdown (LLM call for PDFs).
      const { source } = input;
      const markdown =
        "markdown" in source
          ? source.markdown
          : await ctx.run("pdf-to-markdown", () =>
              pdfToMarkdown(Uint8Array.fromBase64(source.pdfBase64)),
            );

      // 2. Markdown → structured resume (LLM call).
      const structured = await ctx.run("extract-structured-resume", () =>
        extractStructuredResume(markdown),
      );

      // 3. Store both; the variant becomes ready.
      await ctx.run("complete-variant", () => completeVariant(variantId, markdown, structured));
    },
  },
  options: { journalRetention, ingressPrivate: true },
});

/** Resume creation; call with the resume ID as the idempotency key. */
export const profileService = restate.service({
  name: "Profile",
  handlers: {
    /**
     * Creates a resume with a processing original variant for the user, and the user's profile
     * with the first one, then starts {@link resumeVariantProcessing} and returns without waiting.
     * Rejects a taken resume or variant ID with 409.
     */
    createResume: restate.handlers.handler(
      { input: restate.serde.schema(createResumeInputSchema) },
      async (ctx: restate.Context, input): Promise<CreateResumeOutput> => {
        const { userId, resumeId, variantId, title, metadata, source } = input;
        const created = await ctx.run("insert-processing-resume", async () =>
          insertProcessingResume(await ensureProfile(userId), {
            resumeId,
            variantId,
            title,
            metadata,
          }),
        );
        if (!created) {
          throw new restate.TerminalError(
            `Resume ${resumeId} or resume variant ${variantId} already exists`,
            { errorCode: 409 },
          );
        }
        ctx.workflowSendClient(resumeVariantProcessing, variantId).run({ source });
        return { resumeId, variantId };
      },
    ),
  },
  options: { journalRetention },
});

/**
 * One of the user's resumes with its original variant; undefined when absent, deleted or not
 * owned by the user. Parses input before querying; invalid input rejects with a ZodError.
 */
export async function getResume(input: GetResumeInput): Promise<Resume | undefined> {
  const { userId, resumeId } = getResumeInputSchema.parse(input);
  return findResume(userId, resumeId);
}

/**
 * The user's resumes that are not deleted, oldest first, without variant Markdown or structured
 * resumes. Parses input before querying; invalid input rejects with a ZodError.
 */
export async function listResumes(input: ListResumesInput): Promise<ResumeSummary[]> {
  const { userId } = listResumesInputSchema.parse(input);
  return listStoredResumes(userId);
}

/**
 * Soft-deletes one of the user's resumes; undefined when absent or not owned by the user.
 * Deleting a deleted resume succeeds. Processing of its variants still completes.
 * Parses input before querying; invalid input rejects with a ZodError.
 */
export async function deleteResume(
  input: DeleteResumeInput,
): Promise<DeleteResumeOutput | undefined> {
  const { userId, resumeId } = deleteResumeInputSchema.parse(input);
  return (await softDeleteResume(userId, resumeId)) ? { resumeId } : undefined;
}
