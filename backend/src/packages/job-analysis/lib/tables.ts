/** Job-analysis's tables, in the `analysis` Postgres schema; private to job-analysis. */
import { bigint, jsonb, pgSchema, text, timestamp } from "drizzle-orm/pg-core";

export const schema = pgSchema("analysis");

/** resume-match `StructuredJob`: criterions and the job quotes they rest on. */
interface StructuredJobColumn {
  criterions: readonly {
    id: string;
    description: string;
    importance: "required" | "preferred";
    /** Keys into `evidence`. */
    evidenceIds: readonly string[];
  }[];
  /** Exact job Markdown substrings by evidence ID. */
  evidence: Record<string, { quote: string }>;
}

/** One classifier's 0–1 score. */
interface ClassifierScore {
  score: number;
}

/** Job classifier results by classifier ID; absent keys mean no result. Shapes owned by `classify`. */
interface JobClassifierResultsColumn {
  "job-professionalism"?: ClassifierScore;
  "job-professionalism-extended"?: ClassifierScore & {
    aspects: {
      roleSpecificity: ClassifierScore;
      requirementAssessability: ClassifierScore;
      requirementPriority: ClassifierScore;
      requirementRelevance: ClassifierScore;
      organizationalContext: ClassifierScore;
      realisticExpectationDisclosure: ClassifierScore;
      internalConsistency: ClassifierScore;
    };
  };
}

/**
 * A catalog job's analysis: its structured job and job classifier results, computed from the
 * job's Markdown. The job is referenced by ID only, without a foreign key: job-catalog owns it.
 */
export const jobs = schema.table("jobs", {
  /** Catalog job ID, e.g. "djinni:853571". */
  jobId: text("job_id").primaryKey(),
  /** resume-match `StructuredJob`: criterions and evidence; NULL = not computed yet. */
  structured: jsonb("structured").$type<StructuredJobColumn>(),
  /** Job classifier results by classifier ID. */
  classifierResults: jsonb("classifier_results")
    .$type<JobClassifierResultsColumn>()
    .notNull()
    .default({}),
  /** Incremented by every write in the same statement; orders `JobAnalysisChanged` events per job. */
  revision: bigint("revision", { mode: "number" }).notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
