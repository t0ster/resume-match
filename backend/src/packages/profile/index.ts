/**
 * Profiles of users: a user's candidates, each holding a user-entered title, candidate metadata
 * and resumes. A candidate is created with its root resume, which is processing until its
 * Markdown and structured resume are stored, then ready; resumes are never edited. Candidates are
 * only soft-deleted. Functions take the external user ID; the profile is created with the user's
 * first candidate.
 *
 * Creation runs on Restate: {@link profileService} stores the candidate with a processing root
 * resume and returns; {@link resumeProcessing} converts and extracts the resume in the background.
 * Journals are dropped on completion so Restate does not keep resumes.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { pdfToMarkdown } from "#packages/pdf-to-markdown";
import { extractStructuredResume } from "#packages/structured-resume";

import {
  completeResume,
  ensureProfile,
  findCandidate,
  insertProcessingCandidate,
  listCandidates as listStoredCandidates,
  softDeleteCandidate,
} from "./lib/store";
import {
  createCandidateInputSchema,
  deleteCandidateInputSchema,
  getCandidateInputSchema,
  listCandidatesInputSchema,
  type Candidate,
  type CandidateSummary,
  type CreateCandidateInput,
  type CreateCandidateOutput,
  type DeleteCandidateInput,
  type DeleteCandidateOutput,
  type GetCandidateInput,
  type ListCandidatesInput,
} from "./schema";

export type { CandidateMetadata } from "./schema";

/** Input of `ResumeProcessing/run`; sent only by `Profile/createCandidate`. */
interface ResumeProcessingInput {
  source: CreateCandidateInput["resume"];
}

/** Restate keeps no journal after completion: inputs and step results hold resumes. */
const journalRetention = { seconds: 0 };

/**
 * Background processing of one resume, keyed by resume ID: source → Markdown → structured resume,
 * then marks the resume ready.
 */
export const resumeProcessing = restate.workflow({
  name: "ResumeProcessing",
  handlers: {
    run: async (ctx: restate.WorkflowContext, input: ResumeProcessingInput): Promise<void> => {
      const resumeId = ctx.key;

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

      // 3. Store both; the resume becomes ready.
      await ctx.run("complete-resume", () => completeResume(resumeId, markdown, structured));
    },
  },
  options: { journalRetention, ingressPrivate: true },
});

/** Candidate creation; call with the candidate ID as the idempotency key. */
export const profileService = restate.service({
  name: "Profile",
  handlers: {
    /**
     * Creates a candidate with a processing root resume for the user, and the user's profile with
     * the first one, then starts {@link resumeProcessing} and returns without waiting. Rejects a
     * taken candidate or resume ID with 409.
     */
    createCandidate: restate.handlers.handler(
      { input: restate.serde.schema(createCandidateInputSchema) },
      async (ctx: restate.Context, input): Promise<CreateCandidateOutput> => {
        const { userId, candidateId, resumeId, title, metadata, resume } = input;
        const created = await ctx.run("insert-processing-candidate", async () =>
          insertProcessingCandidate(await ensureProfile(userId), {
            candidateId,
            resumeId,
            title,
            metadata,
          }),
        );
        if (!created) {
          throw new restate.TerminalError(
            `Candidate ${candidateId} or resume ${resumeId} already exists`,
            { errorCode: 409 },
          );
        }
        ctx.workflowSendClient(resumeProcessing, resumeId).run({ source: resume });
        return { candidateId, resumeId };
      },
    ),
  },
  options: { journalRetention },
});

/**
 * One of the user's candidates with its root resume; undefined when absent, deleted or not owned
 * by the user.
 * Parses input before querying; invalid input rejects with a ZodError.
 */
export async function getCandidate(input: GetCandidateInput): Promise<Candidate | undefined> {
  const { userId, candidateId } = getCandidateInputSchema.parse(input);
  return findCandidate(userId, candidateId);
}

/**
 * The user's candidates that are not deleted, oldest first, without resume Markdown or structured
 * resumes. Parses input before querying; invalid input rejects with a ZodError.
 */
export async function listCandidates(input: ListCandidatesInput): Promise<CandidateSummary[]> {
  const { userId } = listCandidatesInputSchema.parse(input);
  return listStoredCandidates(userId);
}

/**
 * Soft-deletes one of the user's candidates; undefined when absent or not owned by the user.
 * Deleting a deleted candidate succeeds. Processing of its resumes still completes.
 * Parses input before querying; invalid input rejects with a ZodError.
 */
export async function deleteCandidate(
  input: DeleteCandidateInput,
): Promise<DeleteCandidateOutput | undefined> {
  const { userId, candidateId } = deleteCandidateInputSchema.parse(input);
  return (await softDeleteCandidate(userId, candidateId)) ? { candidateId } : undefined;
}
