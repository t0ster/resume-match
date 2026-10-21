import type {
  ApiProvider,
  AssertionValueFunctionContext,
  CallApiContextParams,
  ProviderResponse,
} from "promptfoo";

import { parseMarkdownWithMeta } from "#lib/markdown";
import {
  type StructuredCandidate,
  candidateMetadataSchema,
  extractStructuredCandidate,
} from "#packages/structured-candidate";
import { extractStructuredJob, type StructuredJob } from "#packages/structured-job";

import { type CriterionAssessment, matchCandidateToJob } from "../index";

/** The matcher's answer: one match per job criterion, in job order. */
export interface ProviderMatch {
  assessments: CriterionAssessment[];
}

/**
 * promptfoo provider, end to end: job Markdown → criterions, resume Markdown → numbered lines and
 * roles, then one match per criterion with the timeline as of `vars.asOf` (YYYY-MM). `output` is a
 * readable summary for the results table; assertions read the full `ProviderMatch` from
 * `metadata.match`.
 */
export default class MatchingProvider implements ApiProvider {
  id = () => "matching";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job, resume, asOf } = context?.vars ?? {};
    if (typeof job !== "string" || typeof resume !== "string" || typeof asOf !== "string") {
      return { error: "vars.job, vars.resume and vars.asOf must be strings" };
    }
    try {
      const jobDocument = parseMarkdownWithMeta(job);
      const resumeDocument = parseMarkdownWithMeta(resume);
      const [structuredJob, candidate] = await Promise.all([
        extractStructuredJob(jobDocument.markdown),
        extractStructuredCandidate({
          markdown: resumeDocument.markdown,
          metadata: candidateMetadataSchema.parse(resumeDocument.metadata),
        }),
      ]);
      const match: ProviderMatch = {
        assessments: await matchCandidateToJob(candidate, structuredJob, asOf),
      };
      return {
        output: formatMatch(match, structuredJob),
        metadata: { match, structuredJob, candidate },
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}

/** Match and its input documents, for resolving criterion and evidence references in assertions. */
export function providerMatch(context: AssertionValueFunctionContext): {
  match: ProviderMatch;
  structuredJob: StructuredJob;
  candidate: StructuredCandidate;
} {
  const match: ProviderMatch | undefined = context.providerResponse?.metadata?.match;
  const structuredJob: StructuredJob | undefined =
    context.providerResponse?.metadata?.structuredJob;
  const candidate: StructuredCandidate | undefined = context.providerResponse?.metadata?.candidate;
  if (!match) throw new Error("Provider response has no metadata.match");
  if (!structuredJob || !candidate)
    throw new Error("Provider response has no matching input documents");
  return { match, structuredJob, candidate };
}

const LABEL_TEXT: Record<CriterionAssessment["assessment"], string> = {
  met: "MET",
  not_met: "NOT MET",
  unknown: "UNKNOWN",
};

/** One block per criterion: label, criterion, reason, and the follow-up question if any. */
function formatMatch(match: ProviderMatch, job: StructuredJob): string {
  const criterions = new Map(job.criterions.map((criterion) => [criterion.id, criterion]));
  return match.assessments
    .map((m) => {
      const criterion = criterions.get(m.criterionId);
      const lines = [
        `${LABEL_TEXT[m.assessment]} · ${criterion?.description} (${criterion?.importance})`,
        `  ${m.reason}`,
      ];
      if (m.followUpQuestion) lines.push(`  Ask: ${m.followUpQuestion}`);
      return lines.join("\n");
    })
    .join("\n\n");
}
