/**
 * Profiles of users: a user's resume buckets, each holding a user-entered title and resumes; each
 * resume holds Markdown and facts the text usually omits (country, accepted employment types and
 * work arrangements, languages). A bucket is created with its original resume, which is
 * processing until its Markdown and structured resume are stored, then ready; resumes are never
 * edited. Buckets are only soft-deleted. Functions take the external user ID; the profile is
 * created with the user's first bucket.
 *
 * Creation runs on Restate: {@link profileService} stores the bucket with a processing original
 * resume and returns; {@link resumeProcessing} converts and extracts the resume in the
 * background. Journals are dropped on completion so Restate does not keep resumes.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import { pdfToMarkdown } from "#packages/pdf-to-markdown";
import { extractStructuredResume } from "#packages/structured-resume";

import {
  completeResume,
  ensureProfile,
  findResumeBucket,
  insertProcessingResumeBucket,
  listResumeBuckets as listStoredResumeBuckets,
  softDeleteResumeBucket,
} from "./lib/store";
import {
  createResumeBucketInputSchema,
  deleteResumeBucketInputSchema,
  getResumeBucketInputSchema,
  listResumeBucketsInputSchema,
  type CreateResumeBucketInput,
  type CreateResumeBucketOutput,
  type DeleteResumeBucketInput,
  type DeleteResumeBucketOutput,
  type GetResumeBucketInput,
  type ListResumeBucketsInput,
  type ResumeBucket,
  type ResumeBucketSummary,
} from "./schema";

/** Input of `ResumeProcessing/run`; sent only by `Profile/createResumeBucket`. */
interface ResumeProcessingInput {
  source: CreateResumeBucketInput["source"];
}

/** Restate keeps no journal after completion: inputs and step results hold resumes. */
const journalRetention = { seconds: 0 };

/**
 * Background processing of one resume, keyed by resume ID: source → Markdown → structured
 * resume, then marks the resume ready.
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

/** Resume bucket creation; call with the bucket ID as the idempotency key. */
export const profileService = restate.service({
  name: "Profile",
  handlers: {
    /**
     * Creates a resume bucket with a processing original resume for the user, and the user's
     * profile with the first one, then starts {@link resumeProcessing} and returns without
     * waiting. Rejects a taken bucket or resume ID with 409.
     */
    createResumeBucket: restate.handlers.handler(
      { input: restate.serde.schema(createResumeBucketInputSchema) },
      async (ctx: restate.Context, input): Promise<CreateResumeBucketOutput> => {
        const { userId, source, ...bucket } = input;
        const { bucketId, resumeId } = bucket;
        const created = await ctx.run("insert-processing-resume-bucket", async () =>
          insertProcessingResumeBucket(await ensureProfile(userId), bucket),
        );
        if (!created) {
          throw new restate.TerminalError(
            `Resume bucket ${bucketId} or resume ${resumeId} already exists`,
            { errorCode: 409 },
          );
        }
        ctx.workflowSendClient(resumeProcessing, resumeId).run({ source });
        return { bucketId, resumeId };
      },
    ),
  },
  options: { journalRetention },
});

/**
 * One of the user's resume buckets with its original resume; undefined when absent, deleted or
 * not owned by the user. Parses input before querying; invalid input rejects with a ZodError.
 */
export async function getResumeBucket(
  input: GetResumeBucketInput,
): Promise<ResumeBucket | undefined> {
  const { userId, bucketId } = getResumeBucketInputSchema.parse(input);
  return findResumeBucket(userId, bucketId);
}

/**
 * The user's resume buckets that are not deleted, oldest first, without resume Markdown or
 * structured resumes. Parses input before querying; invalid input rejects with a ZodError.
 */
export async function listResumeBuckets(
  input: ListResumeBucketsInput,
): Promise<ResumeBucketSummary[]> {
  const { userId } = listResumeBucketsInputSchema.parse(input);
  return listStoredResumeBuckets(userId);
}

/**
 * Soft-deletes one of the user's resume buckets; undefined when absent or not owned by the user.
 * Deleting a deleted bucket succeeds. Processing of its resumes still completes.
 * Parses input before querying; invalid input rejects with a ZodError.
 */
export async function deleteResumeBucket(
  input: DeleteResumeBucketInput,
): Promise<DeleteResumeBucketOutput | undefined> {
  const { userId, bucketId } = deleteResumeBucketInputSchema.parse(input);
  return (await softDeleteResumeBucket(userId, bucketId)) ? { bucketId } : undefined;
}
