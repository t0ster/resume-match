/**
 * Side-effect-free handjob job-list, job and match-reading contracts, shared by the service and HTTP clients.
 * @packageDocumentation
 */
import { z } from "zod";

import { yearMonthSchema } from "#lib/dates";
import {
  jobClassifierResultsSchema,
  resumeJobClassifierResultsSchema,
} from "#packages/classify/schema";
import { assessmentSchema, criterionAssessmentSchema } from "#packages/matching-core/schema";
import { jobCriterionSchema, jobSchema } from "#packages/structured-job/schema";

/** The user's job list. */
export const listJobEntriesInputSchema = z.object({ userId: z.string().regex(/\S/) });

/** Input of listJobEntries. */
export type ListJobEntriesInput = z.infer<typeof listJobEntriesInputSchema>;

/** Posting facts for a job list, without description or extracted criterions. */
export const jobListJobSchema = jobSchema.omit({ markdown: true, structured: true });

/** Shared posting facts in a job list entry. */
export type JobListJob = z.infer<typeof jobListJobSchema>;

/** Pipeline stage; null on an entry means untriaged (inbox). */
export const stageSchema = z.enum([
  "applied",
  "interviewing",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
]);

/** Pipeline stage of a job for the user. */
export type Stage = z.infer<typeof stageSchema>;

/**
 * Status of a match: processing from when matching starts, ready once the match is stored, failed
 * when matching ended without one. A later import or job matching retries a failed match.
 */
export const matchStatusSchema = z.enum(["processing", "ready", "failed"]);

/** Status of a match. */
export type MatchStatus = z.infer<typeof matchStatusSchema>;

/** One resume's match against a job in the job list, with its resume–job classifier results. */
export const jobListMatchSchema = z.object({
  resumeId: z.string().regex(/\S/),
  status: matchStatusSchema,
  /** Month of the retained assessments; null until first matched. */
  asOf: yearMonthSchema.nullable(),
  /** Criterion counts by importance and assessment; null until first matched. */
  summary: z
    .record(
      jobCriterionSchema.shape.importance,
      z.record(assessmentSchema, z.number().int().nonnegative()),
    )
    .nullable(),
  /** Resume–job classifier results; empty until any are stored. */
  classifiers: resumeJobClassifierResultsSchema,
});

/** One resume's match in a job list entry. */
export type JobListMatch = z.infer<typeof jobListMatchSchema>;

/** One job's posting facts, the user's triage and each active resume's match. */
export const jobListEntrySchema = z.object({
  job: jobListJobSchema,
  /** Job-only classifier results; empty until any are stored. */
  jobClassifiers: jobClassifierResultsSchema,
  seenAt: z.iso.datetime().nullable(),
  stage: stageSchema.nullable(),
  stageChangedAt: z.iso.datetime().nullable(),
  hiddenAt: z.iso.datetime().nullable(),
  starredAt: z.iso.datetime().nullable(),
  appliedAt: z.iso.datetime().nullable(),
  note: z.string().nullable(),
  labelIds: z.array(z.string().regex(/\S/)),
  /**
   * One per resume that is not deleted and has a match, oldest resume first; empty when none,
   * and the job is still listed.
   */
  matches: z.array(jobListMatchSchema),
});

/** One job in the user's job list; timestamps are ISO UTC strings. */
export type JobListEntry = z.infer<typeof jobListEntrySchema>;

/** Successful response body: the complete job list, empty when no jobs exist. */
export const listJobEntriesOutputSchema = z.array(jobListEntrySchema);

/** Successful job list response. */
export type ListJobEntriesOutput = z.infer<typeof listJobEntriesOutputSchema>;

/** Input of getMatch: one of the user's resumes and one job. */
export const getMatchInputSchema = z.object({
  userId: z.string().regex(/\S/),
  resumeId: z.string().regex(/\S/),
  jobId: z.string().regex(/\S/),
});

/** Match lookup input scoped to one user's resume. */
export type GetMatchInput = z.infer<typeof getMatchInputSchema>;

/** Job lookup scoped to an entry in the user's job list. */
export const getJobInputSchema = getMatchInputSchema.omit({ resumeId: true });

/** Input of getJob; the job must be in the user's job list. */
export type GetJobInput = z.infer<typeof getJobInputSchema>;

/** Mark 1–500 jobs of the user's job list seen or unseen; duplicate IDs are ignored. */
export const setJobSeenInputSchema = listJobEntriesInputSchema.extend({
  jobIds: z.array(getJobInputSchema.shape.jobId).min(1).max(500),
  seen: z.boolean(),
});

/** Input of setJobSeen; timestamps are assigned by the backend. */
export type SetJobSeenInput = z.infer<typeof setJobSeenInputSchema>;

/** Persisted seen time for every unique requested job, including unchanged jobs. */
export const setJobSeenOutputSchema = z.array(
  jobListEntrySchema.pick({ seenAt: true }).extend({ jobId: getJobInputSchema.shape.jobId }),
);

/** Output of setJobSeen; timestamp strings are ISO UTC. */
export type SetJobSeenOutput = z.infer<typeof setJobSeenOutputSchema>;

/** Set the stage of 1–500 jobs of the user's job list; null returns jobs to Inbox. */
export const setJobStageInputSchema = setJobSeenInputSchema.omit({ seen: true }).extend({
  stage: stageSchema.nullable(),
});

/** Input of setJobStage; timestamps and seen side effects belong to the backend. */
export type SetJobStageInput = z.infer<typeof setJobStageInputSchema>;

/** Persisted stage and its timestamp/seen side effects for every unique requested job. */
export const setJobStageOutputSchema = z.array(
  jobListEntrySchema
    .pick({ stage: true, stageChangedAt: true, appliedAt: true, seenAt: true })
    .extend({ jobId: getJobInputSchema.shape.jobId }),
);

/** Output of setJobStage, including unchanged jobs. */
export type SetJobStageOutput = z.infer<typeof setJobStageOutputSchema>;

/** Star or unstar 1–500 jobs of the user's job list. */
export const setJobStarredInputSchema = setJobSeenInputSchema.omit({ seen: true }).extend({
  starred: z.boolean(),
});

/** Input of setJobStarred. */
export type SetJobStarredInput = z.infer<typeof setJobStarredInputSchema>;

/** Persisted star time for every unique requested job. */
export const setJobStarredOutputSchema = z.array(
  jobListEntrySchema.pick({ starredAt: true }).extend({ jobId: getJobInputSchema.shape.jobId }),
);

/** Output of setJobStarred, including unchanged jobs. */
export type SetJobStarredOutput = z.infer<typeof setJobStarredOutputSchema>;

/** Hide or restore 1–500 jobs of the user's job list; both actions mark jobs seen. */
export const setJobHiddenInputSchema = setJobSeenInputSchema.omit({ seen: true }).extend({
  hidden: z.boolean(),
});

/** Input of setJobHidden. */
export type SetJobHiddenInput = z.infer<typeof setJobHiddenInputSchema>;

/** Persisted hidden and seen times for every unique requested job. */
export const setJobHiddenOutputSchema = z.array(
  jobListEntrySchema
    .pick({ hiddenAt: true, seenAt: true })
    .extend({ jobId: getJobInputSchema.shape.jobId }),
);

/** Output of setJobHidden, including unchanged jobs. */
export type SetJobHiddenOutput = z.infer<typeof setJobHiddenOutputSchema>;

/** Save one job note; blank input clears it, nonblank text is preserved exactly. */
export const setJobNoteInputSchema = getJobInputSchema.extend({
  note: z.string().max(10_000),
});

/** Input of setJobNote; notes never mark a job seen. */
export type SetJobNoteInput = z.infer<typeof setJobNoteInputSchema>;

/** One persisted job note, null when cleared. */
export const setJobNoteOutputSchema = jobListEntrySchema
  .pick({ note: true })
  .extend({ jobId: getJobInputSchema.shape.jobId });

/** Output of setJobNote, a single object rather than a bulk response. */
export type SetJobNoteOutput = z.infer<typeof setJobNoteOutputSchema>;

/** Full job with the user's note and job-only classifiers. */
export const getJobOutputSchema = jobSchema.extend({
  note: jobListEntrySchema.shape.note,
  jobClassifiers: jobListEntrySchema.shape.jobClassifiers,
});

/** A job in the user's job list; the note is the user's, not the shared job's. */
export type GetJobOutput = z.infer<typeof getJobOutputSchema>;

/** A match: its status, criterion assessments and the job's criterions they refer to. */
export const matchSchema = z.object({
  status: matchStatusSchema,
  /**
   * Month the criterion assessments are as of, "YYYY-MM"; null until first matched. Durations of
   * current roles count up to it, so assessments from an earlier month may be outdated.
   */
  asOf: yearMonthSchema.nullable(),
  /** One entry per job criterion, in job order; null until first matched. */
  criterionAssessments: z.array(criterionAssessmentSchema).nullable(),
  /** The job's structured job criterions; null until extracted. */
  criterions: z.record(z.string(), jobCriterionSchema.omit({ id: true })).nullable(),
  /** Job description quotes keyed by the evidence IDs used by criterions. */
  jobEvidence: z.record(z.string(), z.object({ quote: z.string() })),
  /** Cited resume lines keyed by line ID; missing entries indicate unresolved references. */
  resumeEvidence: z.record(z.string(), z.object({ text: z.string() })),
});

/** A match of one resume against one job. */
export type Match = z.infer<typeof matchSchema>;
