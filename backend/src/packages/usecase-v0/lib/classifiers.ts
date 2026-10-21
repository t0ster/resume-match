import type { MarkdownWithMeta } from "#lib/markdown";
import {
  type ClassifierId,
  type ClassifierInput,
  type ClassifierResult,
  classifierIds,
  classify,
} from "#packages/classify";
import type { ClassifierResultKey, MatchStore } from "#packages/match-store";

/** Stored documents a classifier may read; the resume loads only when a classifier asks. */
interface ClassifierSources {
  /** Job description Markdown. */
  jobMarkdown: string;
  resume(): Promise<MarkdownWithMeta>;
}

/**
 * Scope and inputs of each classifier: "job" results are shared by all resumes of a job,
 * "resume-job" results belong to one resume–job pair. The only place that knows either.
 */
const classifierScopes: {
  [K in ClassifierId]: {
    scope: "job" | "resume-job";
    input(sources: ClassifierSources): Promise<ClassifierInput<K>>;
  };
} = {
  "professionalism-aspects": {
    scope: "job",
    input: async ({ jobMarkdown }) => ({
      classifier: "professionalism-aspects",
      jobMarkdown,
    }),
  },
  professionalism: {
    scope: "job",
    input: async ({ jobMarkdown }) => ({ classifier: "professionalism", jobMarkdown }),
  },
  "cv-relevance": {
    scope: "resume-job",
    input: async ({ jobMarkdown, resume }) => ({
      classifier: "cv-relevance",
      jobMarkdown,
      resume: await resume(),
    }),
  },
  "seniority-fit": {
    scope: "resume-job",
    input: async ({ jobMarkdown, resume }) => ({
      classifier: "seniority-fit",
      jobMarkdown,
      resume: await resume(),
    }),
  },
};

function resultKey(classifier: ClassifierId, resumeId: string, jobId: string) {
  return classifierScopes[classifier].scope === "job"
    ? ({ jobId } satisfies ClassifierResultKey)
    : ({ resumeId, jobId } satisfies ClassifierResultKey);
}

/**
 * Runs one classifier for a resume and job. Job classifiers store one result shared by all
 * resumes; resume–job classifiers store one per pair.
 */
export async function runClassifier<K extends ClassifierId>(
  store: MatchStore,
  resumeId: string,
  jobId: string,
  classifier: K,
): Promise<void> {
  const job = await store.getJob(jobId);
  if (job === undefined) {
    throw new Error(`Job ${jobId} not found`);
  }
  const input = await classifierScopes[classifier].input({
    jobMarkdown: job.markdown,
    resume: async () => {
      const resume = await store.getResumeDocument(resumeId);
      if (resume === undefined) {
        throw new Error(`Resume document ${resumeId} not found`);
      }
      return resume;
    },
  });
  await store.saveClassifierResult(
    resultKey(classifier, resumeId, jobId),
    await classify<K>(input),
  );
}

/**
 * Runs every classifier for a resume and job in parallel, overwriting stored results. Each
 * result is saved as soon as its classifier finishes; after all settle, rejects naming every
 * failed classifier.
 */
export async function runAllClassifiers(
  store: MatchStore,
  resumeId: string,
  jobId: string,
): Promise<void> {
  const outcomes = await Promise.allSettled(
    classifierIds.map((classifier) => runClassifier(store, resumeId, jobId, classifier)),
  );
  const failures = outcomes.flatMap((outcome, index) =>
    outcome.status === "rejected"
      ? [
          `${classifierIds[index]}: ${outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)}`,
        ]
      : [],
  );
  if (failures.length) throw new Error(`Classifiers failed:\n${failures.join("\n")}`);
}

/** Every stored classifier result for a resume and job, by classifier id. */
export async function readClassifierResults(
  store: MatchStore,
  resumeId: string,
  jobId: string,
): Promise<Partial<Record<ClassifierId, ClassifierResult>>> {
  const results = await Promise.all(
    classifierIds.map((classifier) =>
      store.getClassifierResult(resultKey(classifier, resumeId, jobId), classifier),
    ),
  );
  return Object.fromEntries(
    results.flatMap((result) => (result ? [[result.classifier, result]] : [])),
  );
}
