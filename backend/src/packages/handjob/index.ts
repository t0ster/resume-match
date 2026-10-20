/**
 * Job screening and triage for a user's candidates, stored in the database.
 *
 * @packageDocumentation
 */
import type { MatchJobInput, MatchJobOutput } from "./schema";

export type { CriterionMatch, MatchJobInput, MatchJobOutput } from "./schema";

/**
 * Matches one of the user's candidates against a crawled job and stores the criterion matches on
 * their fit, creating the fit (untriaged) when missing and keeping its triage state otherwise.
 * Durations are resolved as of the current month. The job's structured job is extracted and
 * stored once, when missing, so criterion IDs stay stable across candidates. Re-matching
 * overwrites the criterion matches.
 *
 * Undefined when the candidate is absent, deleted or not owned by the user, or the job is absent.
 * Parses input with `matchJobInputSchema` before querying; invalid input rejects with a ZodError.
 */
export async function matchJob(_input: MatchJobInput): Promise<MatchJobOutput | undefined> {
  throw new Error("Not implemented: handjob.matchJob");
}
