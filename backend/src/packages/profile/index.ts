/**
 * User profiles (candidate facts and preferences) and their resumes with titles, Markdown and
 * structured content.
 * Creation returns while processing continues in Restate. Resumes are soft-deleted.
 * Functions take the external user ID; the profile is created with its first write or resume.
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { parseInput } from "#lib/errors";
import { pdfToMarkdown } from "#packages/pdf-to-markdown";
import { extractStructuredResume } from "#packages/structured-resume";

import {
  completeResumeVersion,
  ensureProfile,
  findProfile,
  findResume,
  insertProcessingResume,
  listResumes as listStoredResumes,
  saveProfile,
  softDeleteResume,
} from "./lib/store";
import {
  createResumeInputSchema,
  getProfileInputSchema,
  getResumeInputSchema,
  listResumesInputSchema,
  resumeRefSchema,
  updateProfileInputSchema,
  type CreateResumeInput,
  type CreateResumeOutput,
  type DeleteResumeOutput,
  type GetProfileInput,
  type ListResumesInput,
  type Profile,
  type Resume,
  type GetResumeInput,
  type ResumeRef,
  type ResumeSummary,
  type UpdateProfileInput,
} from "./schema";

/** Input of `ResumeProcessing/run`; sent only by `Profile/createResume`. */
type ResumeProcessingInput = Pick<CreateResumeInput, "source">;

/** Restate keeps no journal after completion: inputs and step results hold resumes. */
const journalRetention = { seconds: 0 };

/** Profile of a user who has stated nothing yet. */
const emptyProfile: Profile = {
  country: null,
  employmentTypes: [],
  locationTypes: [],
  languages: {},
};

/**
 * The user's candidate facts and preferences; an empty profile for unknown users. Invalid input
 * rejects with an InvalidInputError.
 */
export async function getProfile(input: GetProfileInput): Promise<Profile> {
  const { userId } = parseInput(getProfileInputSchema, input);
  return (await findProfile(userId)) ?? emptyProfile;
}

/**
 * Replaces the user's candidate facts and preferences, creating the profile on first use.
 * Invalid input rejects with an InvalidInputError.
 */
export async function updateProfile(input: UpdateProfileInput): Promise<Profile> {
  const { userId, ...profile } = parseInput(updateProfileInputSchema, input);
  return saveProfile(userId, profile);
}

/**
 * Background processing of one resume's original version, keyed by resume ID (the version reuses
 * it): source → Markdown → structured resume, then marks the version ready.
 */
export const resumeProcessing = restate.workflow({
  name: "ResumeProcessing",
  handlers: {
    run: async (ctx: restate.WorkflowContext, input: ResumeProcessingInput): Promise<void> => {
      const resumeVersionId = ctx.key;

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

      // 3. Store both; the version (and so the resume) becomes ready.
      await ctx.run("complete-resume", () =>
        completeResumeVersion(resumeVersionId, markdown, structured),
      );
    },
  },
  options: { journalRetention, ingressPrivate: true },
});

/** Resume creation; call with the caller's creation request ID as the idempotency key. */
export const profileService = restate.service({
  name: "Profile",
  handlers: {
    /**
     * Creates a resume with a processing original version for the user, and the user's
     * profile with the first one, then starts {@link resumeProcessing} and returns without
     * waiting. Rejects a taken resume ID with 409.
     */
    createResume: restate.handlers.handler(
      { input: restate.serde.schema(createResumeInputSchema) },
      async (ctx: restate.Context, input): Promise<CreateResumeOutput> => {
        const { userId, source, ...resume } = input;
        const { resumeId } = resume;
        const created = await ctx.run("insert-processing-resume", async () =>
          insertProcessingResume(await ensureProfile(userId), resume),
        );
        if (!created) {
          throw new restate.TerminalError(`Resume ${resumeId} already exists`, { errorCode: 409 });
        }
        ctx.workflowSendClient(resumeProcessing, resumeId).run({ source });
        return { resumeId };
      },
    ),
  },
  options: { journalRetention },
});

/**
 * One of the user's resumes; undefined when absent, deleted or
 * not owned by the user. Invalid input rejects with an InvalidInputError.
 */
export async function getResume(input: GetResumeInput): Promise<Resume | undefined> {
  const { userId, resumeId } = parseInput(getResumeInputSchema, input);
  return findResume(userId, resumeId);
}

/**
 * The user's resumes that are not deleted, oldest first, without resume Markdown or
 * structured resumes. Invalid input rejects with an InvalidInputError.
 */
export async function listResumes(input: ListResumesInput): Promise<ResumeSummary[]> {
  const { userId } = parseInput(listResumesInputSchema, input);
  return listStoredResumes(userId);
}

/**
 * Soft-deletes one of the user's resumes; undefined when absent or not owned by the user.
 * Deleting a deleted resume succeeds. Background processing still completes. Its matches leave
 * the job list; jobs and their triage remain. Invalid input rejects with an InvalidInputError.
 */
export async function deleteResume(input: ResumeRef): Promise<DeleteResumeOutput | undefined> {
  const { userId, resumeId } = parseInput(resumeRefSchema, input);
  return (await softDeleteResume(userId, resumeId)) ? { resumeId } : undefined;
}
