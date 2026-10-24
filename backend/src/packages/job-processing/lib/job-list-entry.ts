/**
 * A resume's job list entry as matching writes it: the match, each match classifier result, and
 * the match status. The status follows from the stored match, and only this module sets it:
 *
 * - processing: matching started, or the entry exists without a match yet;
 * - ready: a match is stored; it stays ready until a recompute starts;
 * - failed: matching ended without storing a match.
 *
 * Matching and classification load the ready resume, skip stored results unless recomputing,
 * and persist the computation's result. Each write is atomic and never touches triage or labels.
 * A stored match wins over a concurrently computed one; stored classifier results win unless
 * replaced. The durable caller records failure only after matching's retries have ended.
 */
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { resumeJobs } from "#packages/db/schema";
import {
  type CriterionAssessment,
  criterionAssessmentSchema,
} from "#packages/matching-core/schema";
import type { StructuredJob } from "#packages/structured-job/schema";
import type { StructuredResume } from "#packages/structured-resume/schema";

import type { ComputeResultError, JobStoreError } from "./errors";
import { findReadyResume, jobStoreQuery } from "./store";

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
const matchSchema = z.object({
  asOf: yearMonthSchema,
  criterionAssessments: criterionAssessmentSchema.array(),
});

/** A match: criterion assessments with the month they are as of; stored whole or absent. */
export type Match = z.infer<typeof matchSchema>;

/** Match classifier results; each is its own result and absent until computed. */
const matchClassifierResultsSchema = classifierResultsSchema.pick({
  "cv-relevance": true,
  "seniority-fit": true,
});
type MatchClassifierResults = z.infer<typeof matchClassifierResultsSchema>;

/** Classifiers whose results are stored on a resume's job list entry: they read both Markdowns. */
export type MatchClassifierId = keyof MatchClassifierResults;

/** Every match classifier. */
export const matchClassifierIds = matchClassifierResultsSchema.keyof().options;

/** A resume's stored results for one job: its match and match classifier results. */
interface ResumeJobResults {
  match?: Match;
  classifierResults: MatchClassifierResults;
}

/**
 * Stores a match computed from the ready resume, skipping stored matches unless `recompute`.
 * Checks a reused match against the structured job; a resume no longer ready keeps its results.
 * Marks processing only after loading the resume. The caller records failure after retries end.
 */
export const matchJobListEntry = Effect.fn("JobListEntry.matchJobListEntry")(function* (
  resumeId: string,
  jobId: string,
  {
    structuredJob,
    recompute,
    computeMatch,
  }: {
    structuredJob: StructuredJob;
    recompute: boolean;
    computeMatch: (resume: StructuredResume) => Effect.Effect<Match, ComputeResultError>;
  },
): Effect.fn.Return<void, ComputeResultError> {
  if (!recompute) {
    const stored = yield* findResumeJobResults(resumeId, jobId);
    if (stored?.match) {
      assertMatchesStructure(stored.match.criterionAssessments, structuredJob.criterions, jobId);
      return;
    }
  }
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  yield* startMatch(resumeId, jobId, { recompute });
  const match = yield* computeMatch(resume.structured);
  yield* storeMatch(resumeId, jobId, match);
});

/**
 * Stores one match classifier result computed from the ready resume's Markdown, skipping stored
 * results unless `recompute`. A resume no longer ready keeps its results; triage is untouched.
 */
export const classifyJobListEntry = Effect.fn("JobListEntry.classifyJobListEntry")(function* <
  K extends MatchClassifierId,
>(
  resumeId: string,
  jobId: string,
  {
    classifier,
    recompute,
    computeResult,
  }: {
    classifier: K;
    recompute: boolean;
    computeResult: (
      resumeMarkdown: string,
    ) => Effect.Effect<NonNullable<MatchClassifierResults[K]>, ComputeResultError>;
  },
): Effect.fn.Return<void, ComputeResultError> {
  if (!recompute) {
    const stored = yield* findResumeJobResults(resumeId, jobId);
    if (stored?.classifierResults[classifier]) return;
  }
  const resume = yield* findReadyResume(resumeId);
  if (!resume) return;
  const result = yield* computeResult(resume.markdown);
  yield* storeClassifierResult(resumeId, jobId, classifier, result, { replace: recompute });
});

const entryKey = (resumeId: string, jobId: string) =>
  and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId));

/** No match is stored on the entry. */
const unmatched = sql`${resumeJobs.criterionAssessments} is null`;

/** The resume's stored results for the job; undefined when the job is not in its job list. */
const findResumeJobResults = Effect.fn("JobListEntry.findResumeJobResults")(function* (
  resumeId: string,
  jobId: string,
): Effect.fn.Return<ResumeJobResults | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findResumeJobResults", () =>
    db
      .select({
        asOf: resumeJobs.matchedAsOf,
        criterionAssessments: resumeJobs.criterionAssessments,
        classifierResults: resumeJobs.classifierResults,
      })
      .from(resumeJobs)
      .where(entryKey(resumeId, jobId)),
  );
  if (!row) return undefined;
  const { asOf, criterionAssessments, classifierResults } = row;
  return {
    ...(criterionAssessments !== null && {
      match: matchSchema.parse({ asOf, criterionAssessments }),
    }),
    classifierResults: matchClassifierResultsSchema.parse(classifierResults ?? {}),
  };
});

/**
 * Marks matching as started: adds the job to the resume's job list as processing, or makes a
 * failed entry processing again. A stored match stays ready, unless `recompute`, which removes it.
 */
function startMatch(resumeId: string, jobId: string, { recompute }: { recompute: boolean }) {
  return jobStoreQuery("startMatch", () =>
    db
      .insert(resumeJobs)
      .values({ resumeId, jobId, matchStatus: "processing" })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: recompute
          ? { matchStatus: "processing", matchedAsOf: null, criterionAssessments: null }
          : { matchStatus: "processing" },
        ...(!recompute && { setWhere: unmatched }),
      }),
  );
}

/** Stores the match and makes the entry ready, unless a match is stored: the stored one wins. */
function storeMatch(resumeId: string, jobId: string, match: Match) {
  const stored = {
    matchStatus: "ready" as const,
    matchedAsOf: match.asOf,
    criterionAssessments: match.criterionAssessments,
  };
  return jobStoreQuery("storeMatch", () =>
    db
      .insert(resumeJobs)
      .values({ resumeId, jobId, ...stored })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: stored,
        setWhere: unmatched,
      }),
  );
}

/** Marks matching as ended without a match: failed, unless a match is stored, which stays ready. */
export function markMatchFailed(resumeId: string, jobId: string) {
  return jobStoreQuery("markMatchFailed", () =>
    db
      .insert(resumeJobs)
      .values({ resumeId, jobId, matchStatus: "failed" })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        set: { matchStatus: "failed" },
        setWhere: unmatched,
      }),
  );
}

/**
 * Stores one match classifier result, adding the job to the resume's job list as processing when
 * absent; the match status is otherwise kept. A stored result wins, unless `replace`.
 */
function storeClassifierResult<K extends MatchClassifierId>(
  resumeId: string,
  jobId: string,
  classifier: K,
  result: NonNullable<MatchClassifierResults[K]>,
  { replace }: { replace: boolean },
) {
  const stored = sql`coalesce(${resumeJobs.classifierResults}, '{}'::jsonb)`;
  const computed = sql`excluded.classifier_results`;
  return jobStoreQuery("storeClassifierResult", () =>
    db
      .insert(resumeJobs)
      .values({
        resumeId,
        jobId,
        matchStatus: "processing",
        classifierResults: { [classifier]: result },
      })
      .onConflictDoUpdate({
        target: [resumeJobs.resumeId, resumeJobs.jobId],
        // jsonb `||` keeps the right operand's keys.
        set: {
          classifierResults: replace
            ? sql`${stored} || ${computed}`
            : sql`${computed} || ${stored}`,
        },
      }),
  );
}

/** A stored match assesses exactly the structured job's criterions; otherwise a defect. */
function assertMatchesStructure(
  assessments: readonly CriterionAssessment[],
  criterions: StructuredJob["criterions"],
  jobId: string,
): void {
  const assessed = assessments.map(({ criterionId }) => criterionId).join(" ");
  if (assessed !== criterions.map(({ id }) => id).join(" ")) {
    throw new Error(`Stored match for job ${jobId} does not assess its structured job criterions`);
  }
}
