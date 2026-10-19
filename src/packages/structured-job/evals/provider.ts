import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { extractJobCriterions, jobMetadataSchema, type StructuredJob } from "../index";

/**
 * promptfoo provider: runs extractJobCriterions on `vars.job` (Markdown body) and
 * `vars.jobMetadata`. `output` is a readable criterion list for the judge and the results table; the full
 * `StructuredJob` is in `metadata.structuredJob`.
 */
export default class StructuredJobProvider implements ApiProvider {
  id = () => "structured-job";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job, jobMetadata } = context?.vars ?? {};
    if (typeof job !== "string") {
      return { error: "vars.job must be a string" };
    }
    try {
      const structuredJob = await extractJobCriterions({
        markdown: job,
        metadata: jobMetadataSchema.parse(jobMetadata),
      });
      return { output: formatCriterions(structuredJob), metadata: { structuredJob } };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}

/** One numbered block per criterion: description, importance, and its job quotes. */
function formatCriterions(job: StructuredJob): string {
  return job.criterions
    .map((criterion, index) =>
      [
        `${index + 1}. ${criterion.description} (${criterion.importance})`,
        ...criterion.evidenceIds.map((id) => `   > ${job.evidence[id]?.quote}`),
      ].join("\n"),
    )
    .join("\n\n");
}
