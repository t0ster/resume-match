import type { MarkdownWithMeta } from "#lib/markdown";
import {
  type ClassifierId,
  type ClassifierInput,
  type ClassifierResult,
  classifierIds,
  classify,
} from "#packages/classify";
import type { ClassifierResultKey, MatchStore } from "#packages/match-store";
import type { CandidateMetadata } from "#packages/structured-candidate";

/** Stored documents a classifier may read; the resume loads only when a classifier asks. */
interface ClassifierSources {
  /** Job description Markdown; classifiers read no job metadata. */
  jobDescription: MarkdownWithMeta;
  resume(): Promise<MarkdownWithMeta<CandidateMetadata>>;
}

/**
 * Scope and inputs of each classifier: "job" results are shared by all candidates of a job,
 * "candidate-job" results belong to one candidate–job pair. The only place that knows either.
 */
const classifierScopes: {
  [K in ClassifierId]: {
    scope: "job" | "candidate-job";
    input(sources: ClassifierSources): Promise<ClassifierInput<K>>;
  };
} = {
  "professionalism-aspects": {
    scope: "job",
    input: async ({ jobDescription }) => ({
      classifier: "professionalism-aspects",
      jobDescription,
    }),
  },
  professionalism: {
    scope: "job",
    input: async ({ jobDescription }) => ({ classifier: "professionalism", jobDescription }),
  },
  "cv-relevance": {
    scope: "candidate-job",
    input: async ({ jobDescription, resume }) => ({
      classifier: "cv-relevance",
      jobDescription,
      resume: await resume(),
    }),
  },
  "seniority-fit": {
    scope: "candidate-job",
    input: async ({ jobDescription, resume }) => ({
      classifier: "seniority-fit",
      jobDescription,
      resume: await resume(),
    }),
  },
};

function resultKey(classifier: ClassifierId, candidateId: string, jobId: string) {
  return classifierScopes[classifier].scope === "job"
    ? ({ jobId } satisfies ClassifierResultKey)
    : ({ candidateId, jobId } satisfies ClassifierResultKey);
}

/**
 * Runs one classifier for a candidate and job. Job classifiers store one result shared by all
 * candidates; candidate–job classifiers store one per pair.
 */
export async function runClassifier<K extends ClassifierId>(
  store: MatchStore,
  candidateId: string,
  jobId: string,
  classifier: K,
): Promise<void> {
  const job = await store.getJob(jobId);
  if (job === undefined) {
    throw new Error(`Job document ${jobId} not found`);
  }
  const input = await classifierScopes[classifier].input({
    jobDescription: { markdown: job.markdown, metadata: {} },
    resume: async () => {
      const resume = await store.getCandidateDocument(candidateId);
      if (resume === undefined) {
        throw new Error(`Candidate document ${candidateId} not found`);
      }
      return resume;
    },
  });
  await store.saveClassifierResult(
    resultKey(classifier, candidateId, jobId),
    await classify<K>(input),
  );
}

/**
 * Runs every classifier for a candidate and job in parallel, overwriting stored results. Each
 * result is saved as soon as its classifier finishes; after all settle, rejects naming every
 * failed classifier.
 */
export async function runAllClassifiers(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<void> {
  const outcomes = await Promise.allSettled(
    classifierIds.map((classifier) => runClassifier(store, candidateId, jobId, classifier)),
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

/** Every stored classifier result for a candidate and job, by classifier id. */
export async function readClassifierResults(
  store: MatchStore,
  candidateId: string,
  jobId: string,
): Promise<Partial<Record<ClassifierId, ClassifierResult>>> {
  const results = await Promise.all(
    classifierIds.map((classifier) =>
      store.getClassifierResult(resultKey(classifier, candidateId, jobId), classifier),
    ),
  );
  return Object.fromEntries(
    results.flatMap((result) => (result ? [[result.classifier, result]] : [])),
  );
}
