/**
 * Profiles of users: a user's candidates, each holding resume Markdown, candidate metadata and
 * the structured candidate. Candidates are created processing and become ready once; never
 * edited. Functions take the external user ID; the profile is created with the user's first
 * candidate.
 *
 * Creation runs on Restate: {@link profileService} stores a processing candidate and returns;
 * {@link candidateProcessing} converts and extracts the resume in the background. Journals are
 * dropped on completion so Restate does not keep resumes.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";
import { z } from "zod";

import { pdfToMarkdown } from "@/packages/pdf-to-markdown";
import {
  type CandidateMetadata,
  candidateMetadataSchema,
  extractStructuredCandidate,
} from "@/packages/structured-candidate";

import {
  type Candidate,
  completeCandidate,
  ensureProfile,
  findCandidate,
  insertProcessingCandidate,
} from "./lib/store";

export type { Candidate } from "./lib/store";

/** Resume PDF as base64, or resume Markdown without frontmatter. */
const resumeSchema = z.union([
  z.object({ pdfBase64: z.base64().min(1) }),
  z.object({ markdown: z.string() }),
]);
type Resume = z.infer<typeof resumeSchema>;

/** Input of `Profile/createCandidate`. */
const createCandidateInputSchema = z.object({
  /** External user ID. */
  userId: z.string().min(1),
  /** Candidate metadata, including the candidate ID; stored as given. */
  metadata: candidateMetadataSchema,
  resume: resumeSchema,
});

/** Candidate lookup input; both IDs must be nonempty. */
const getCandidateInputSchema = z.object({
  userId: z.string().min(1),
  candidateId: z.string().min(1),
});

/** Input of `CandidateProcessing/run`; sent only by `Profile/createCandidate`. */
interface CandidateProcessingInput {
  metadata: CandidateMetadata;
  resume: Resume;
}

/** Restate keeps no journal after completion: inputs and step results hold resumes. */
const journalRetention = { seconds: 0 };

/**
 * Background processing of one candidate, keyed by candidate ID: resume → Markdown → structured
 * candidate, then marks the candidate ready.
 */
export const candidateProcessing = restate.workflow({
  name: "CandidateProcessing",
  handlers: {
    run: async (ctx: restate.WorkflowContext, input: CandidateProcessingInput): Promise<void> => {
      const candidateId = ctx.key;

      // 1. Resume → Markdown (LLM call for PDFs).
      const { resume } = input;
      const markdown =
        "markdown" in resume
          ? resume.markdown
          : await ctx.run("pdf-to-markdown", () =>
              pdfToMarkdown(Uint8Array.fromBase64(resume.pdfBase64)),
            );

      // 2. Markdown → structured candidate (LLM call).
      const structured = await ctx.run("extract-structured-candidate", () =>
        extractStructuredCandidate({ markdown, metadata: input.metadata }),
      );

      // 3. Store both; the candidate becomes ready.
      await ctx.run("complete-candidate", () =>
        completeCandidate(candidateId, markdown, structured),
      );
    },
  },
  options: { journalRetention, ingressPrivate: true },
});

/** Candidate creation; call with the candidate ID as the idempotency key. */
export const profileService = restate.service({
  name: "Profile",
  handlers: {
    /**
     * Creates a processing candidate for the user, and the user's profile with the first one, then
     * starts {@link candidateProcessing} and returns without waiting. Rejects a taken candidate ID
     * with 409.
     */
    createCandidate: restate.handlers.handler(
      { input: restate.serde.schema(createCandidateInputSchema) },
      async (ctx: restate.Context, input): Promise<{ candidateId: string }> => {
        const { userId, metadata, resume } = input;
        const created = await ctx.run("insert-processing-candidate", async () =>
          insertProcessingCandidate(await ensureProfile(userId), metadata),
        );
        if (!created) {
          throw new restate.TerminalError(`Candidate ${metadata.id} already exists`, {
            errorCode: 409,
          });
        }
        ctx.workflowSendClient(candidateProcessing, metadata.id).run({ metadata, resume });
        return { candidateId: metadata.id };
      },
    ),
  },
  options: { journalRetention },
});

/**
 * One of the user's candidates; undefined when absent or not owned by the user.
 * Validates raw input before querying; invalid input rejects with a ZodError.
 */
export async function getCandidate(input: unknown): Promise<Candidate | undefined> {
  const { userId, candidateId } = getCandidateInputSchema.parse(input);
  return findCandidate(userId, candidateId);
}
