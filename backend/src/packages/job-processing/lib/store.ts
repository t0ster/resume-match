import { DrizzleQueryError, and, asc, desc, eq, isNull } from "drizzle-orm";
import { Effect } from "effect";
import postgres from "postgres";
import { z } from "zod";

import { db } from "#packages/db";
import { jobs, profiles, resumeVersions, resumes } from "#packages/db/schema";
import { type StructuredResume, structuredResumeSchema } from "#packages/structured-resume/schema";

import type { JobSummary, MatchJobInput } from "../schema";
import { type JobStoreError, JobStoreFailed, JobStoreUnavailable } from "./errors";

/** Jobs returned by {@link listLatestJobs}. */
const latestJobsLimit = 100;

/** Classifies known database failures before they leave the persistence boundary. */
function jobStoreFailure(operation: string, code: string, cause: unknown): JobStoreError {
  const transient =
    (/^(08|40|53)/.test(code) && code !== "08P01") ||
    [
      "55P03",
      "57014",
      "57P01",
      "57P02",
      "57P03",
      "ECONNREFUSED",
      "ECONNRESET",
      "EPIPE",
      "ETIMEDOUT",
      "EAI_AGAIN",
      "CONNECTION_CLOSED",
      "CONNECTION_ENDED",
      "CONNECTION_DESTROYED",
      "CONNECT_TIMEOUT",
      "SOCKET_CLOSED",
    ].includes(code);
  return transient
    ? new JobStoreUnavailable({ operation, code, cause })
    : new JobStoreFailed({ operation, code, cause });
}

/** Runs only the database call; parsing and application invariants stay outside this boundary. */
export function jobStoreQuery<A>(operation: string, query: () => PromiseLike<A>) {
  return Effect.tryPromise({ try: async () => await query(), catch: (cause) => cause }).pipe(
    Effect.catch((failure) => {
      // Drizzle's wrapper includes SQL and parameters; retain only the underlying failure.
      const cause = failure instanceof DrizzleQueryError ? failure.cause : failure;
      if (cause instanceof postgres.PostgresError) {
        // Invalid SQL, invalid values and broken integrity constraints are programming defects.
        if (/^(22|23|42|0A|XX)/.test(cause.code) && cause.code !== "42501") {
          return Effect.die(cause);
        }
        return Effect.fail(jobStoreFailure(operation, cause.code, cause));
      }
      if (cause instanceof Error && "code" in cause && typeof cause.code === "string") {
        if (
          [
            "ECONNREFUSED",
            "ECONNRESET",
            "EPIPE",
            "ETIMEDOUT",
            "ENOTFOUND",
            "EAI_AGAIN",
            "CONNECTION_CLOSED",
            "CONNECTION_ENDED",
            "CONNECTION_DESTROYED",
            "CONNECT_TIMEOUT",
            "SOCKET_CLOSED",
          ].includes(cause.code)
        ) {
          return Effect.fail(jobStoreFailure(operation, cause.code, cause));
        }
      }
      return Effect.die(cause);
    }),
  );
}

/** The latest {@link latestJobsLimit} stored jobs, newest posting first. */
export const listLatestJobs = Effect.fn("JobProcessing.listLatestJobs")(
  function* (): Effect.fn.Return<JobSummary[], JobStoreError> {
    const rows = yield* jobStoreQuery("listLatestJobs", () =>
      db
        .select({
          id: jobs.id,
          title: jobs.title,
          company: jobs.company,
          datePosted: jobs.datePosted,
        })
        .from(jobs)
        .orderBy(desc(jobs.datePosted), jobs.id)
        .limit(latestJobsLimit),
    );
    return rows.map((row) => ({ ...row, datePosted: row.datePosted.toISOString() }));
  },
);

/** Joins a resume version to its resume when it is the resume's original version. */
const originalVersionOfResume = and(
  eq(resumes.id, resumeVersions.resumeId),
  isNull(resumeVersions.parentId),
);

/**
 * Snapshot of the versions of the user's ready, non-deleted resumes, oldest resume first;
 * processing resumes are skipped.
 */
export const listReadyResumeVersionIds = Effect.fn("JobProcessing.listReadyResumeVersionIds")(
  function* (userId: string): Effect.fn.Return<string[], JobStoreError> {
    const rows = yield* jobStoreQuery("listReadyResumeVersionIds", () =>
      db
        .select({ id: resumeVersions.id })
        .from(resumeVersions)
        .innerJoin(resumes, originalVersionOfResume)
        .innerJoin(profiles, eq(profiles.id, resumes.profileId))
        .where(
          and(
            eq(profiles.userId, userId),
            eq(resumeVersions.status, "ready"),
            isNull(resumes.deletedAt),
          ),
        )
        .orderBy(asc(resumes.createdAt), asc(resumes.id)),
    );
    return rows.map(({ id }) => id);
  },
);

/** Stored resume lifecycle; persistence values are parsed before leaving this module. */
const resumeStatusSchema = z.enum(["processing", "ready"]);

/**
 * One owned resume's version and its status; absent, deleted and not-owned resumes all return
 * undefined.
 */
export const findOwnedResumeVersion = Effect.fn("JobProcessing.findOwnedResumeVersion")(function* ({
  userId,
  resumeId,
}: Pick<MatchJobInput, "userId" | "resumeId">): Effect.fn.Return<
  { resumeVersionId: string; status: z.infer<typeof resumeStatusSchema> } | undefined,
  JobStoreError
> {
  const [row] = yield* jobStoreQuery("findOwnedResumeVersion", () =>
    db
      .select({ resumeVersionId: resumeVersions.id, status: resumeVersions.status })
      .from(resumeVersions)
      .innerJoin(resumes, originalVersionOfResume)
      .innerJoin(profiles, eq(profiles.id, resumes.profileId))
      .where(and(eq(resumes.id, resumeId), eq(profiles.userId, userId), isNull(resumes.deletedAt))),
  );
  if (!row) return undefined;
  const status = resumeStatusSchema.safeParse(row.status);
  if (!status.success) {
    return yield* new JobStoreFailed({
      operation: "findOwnedResumeVersion",
      code: "INVALID_RESUME_STATUS",
      cause: status.error,
    });
  }
  return { resumeVersionId: row.resumeVersionId, status: status.data };
});

/** A ready resume version's content; undefined unless ready and its resume is not deleted. */
export const findReadyResumeVersion = Effect.fn("JobProcessing.findReadyResumeVersion")(function* (
  resumeVersionId: string,
): Effect.fn.Return<{ markdown: string; structured: StructuredResume } | undefined, JobStoreError> {
  const [row] = yield* jobStoreQuery("findReadyResumeVersion", () =>
    db
      .select({ markdown: resumeVersions.markdown, structured: resumeVersions.structured })
      .from(resumeVersions)
      .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
      .where(
        and(
          eq(resumeVersions.id, resumeVersionId),
          eq(resumeVersions.status, "ready"),
          isNull(resumes.deletedAt),
        ),
      ),
  );
  if (!row?.markdown || !row.structured) return undefined;
  return { markdown: row.markdown, structured: structuredResumeSchema.parse(row.structured) };
});
