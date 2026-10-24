/**
 * A resume's job list entry as matching writes it: the match, each match classifier result, and
 * the match status. The status follows from the stored match, and only this module sets it:
 *
 * - processing: matching started, or the entry exists without a match yet;
 * - ready: a match is stored; it stays ready until a recompute starts;
 * - failed: matching ended without storing a match.
 *
 * Each operation is one atomic statement and never touches triage or labels. A stored match
 * wins over a concurrently computed one; stored classifier results win unless replaced.
 */
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import { classifierResultsSchema } from "#packages/classify/schema";
import { db } from "#packages/db";
import { resumeJobs } from "#packages/db/schema";
import { criterionAssessmentSchema } from "#packages/matching-core/schema";

import type { JobStoreError } from "./errors";
import { jobStoreQuery } from "./store";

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
export interface ResumeJobResults {
  match?: Match;
  classifierResults: MatchClassifierResults;
}

const entryKey = (resumeId: string, jobId: string) =>
  and(eq(resumeJobs.resumeId, resumeId), eq(resumeJobs.jobId, jobId));

/** No match is stored on the entry. */
const unmatched = sql`${resumeJobs.criterionAssessments} is null`;

/** The resume's stored results for the job; undefined when the job is not in its job list. */
export const findResumeJobResults = Effect.fn("JobListEntry.findResumeJobResults")(function* (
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
export function startMatch(resumeId: string, jobId: string, { recompute }: { recompute: boolean }) {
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
export function storeMatch(resumeId: string, jobId: string, match: Match) {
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
export function storeClassifierResult<K extends MatchClassifierId>(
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
