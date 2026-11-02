import { Effect } from "effect";
import type {
  ApiProvider,
  AssertionValueFunctionContext,
  CallApiContextParams,
  ProviderResponse,
} from "promptfoo";

import { evalErrorMessage } from "#lib/eval";
import { parseMarkdownWithMeta } from "#lib/markdown";
import type { StructuredJob } from "#packages/structured-job/schema";
import { StructuredJob as StructuredJobService } from "#packages/structured-job/service";
import type { StructuredResume } from "#packages/structured-resume/schema";
import { StructuredResume as StructuredResumeService } from "#packages/structured-resume/service";

import type { CriterionAssessment } from "../schema";
import { MatchingCore } from "../service";

/** The matcher's answer: one criterion assessment per job criterion, in job order. */
export interface ProviderMatch {
  assessments: ReadonlyArray<CriterionAssessment>;
}

/**
 * promptfoo provider, end to end: job Markdown → criterions, resume Markdown → numbered lines and
 * roles, then one criterion assessment per criterion with the timeline as of `vars.asOf` (YYYY-MM). `output` is a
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
      const [structuredJob, structuredResume] = await Promise.all([
        Effect.runPromise(
          StructuredJobService.Service.use((service) => service.extract(jobDocument.markdown)).pipe(
            Effect.provide(StructuredJobService.layer),
          ),
        ),
        Effect.runPromise(
          StructuredResumeService.Service.use((service) =>
            service.extract(resumeDocument.markdown),
          ).pipe(Effect.provide(StructuredResumeService.layer)),
        ),
      ]);
      const match: ProviderMatch = {
        assessments: await Effect.runPromise(
          MatchingCore.Service.use((service) =>
            service.assessCriterions({ resume: structuredResume, job: structuredJob, asOf }),
          ).pipe(Effect.provide(MatchingCore.layer)),
        ),
      };
      return {
        output: formatMatch(match, structuredJob),
        metadata: { match, structuredJob, structuredResume },
      };
    } catch (error) {
      return { error: evalErrorMessage(error) };
    }
  }
}

/** Match and its input documents, for resolving criterion and evidence references in assertions. */
export function providerMatch(context: AssertionValueFunctionContext): {
  match: ProviderMatch;
  structuredJob: StructuredJob;
  structuredResume: StructuredResume;
} {
  const match: ProviderMatch | undefined = context.providerResponse?.metadata?.match;
  const structuredJob: StructuredJob | undefined =
    context.providerResponse?.metadata?.structuredJob;
  const structuredResume: StructuredResume | undefined =
    context.providerResponse?.metadata?.structuredResume;
  if (!match) throw new Error("Provider response has no metadata.match");
  if (!structuredJob || !structuredResume)
    throw new Error("Provider response has no matching input documents");
  return { match, structuredJob, structuredResume };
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
