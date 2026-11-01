import { Effect } from "effect";
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval";

import type { StructuredJob } from "../schema";
import { StructuredJob as StructuredJobService } from "../service";

/**
 * promptfoo provider: runs StructuredJob.extract on `vars.job` (Markdown body). `output` is a readable criterion list for the judge and the results table; the full
 * `StructuredJob` is in `metadata.structuredJob`.
 */
export default class StructuredJobProvider implements ApiProvider {
  id = () => "structured-job";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job } = context?.vars ?? {};
    if (typeof job !== "string") {
      return { error: "vars.job must be a string" };
    }
    try {
      const structuredJob = await Effect.runPromise(
        StructuredJobService.Service.use((service) => service.extract(job)).pipe(
          Effect.provide(StructuredJobService.layer),
        ),
      );
      return { output: formatCriterions(structuredJob), metadata: { structuredJob } };
    } catch (error) {
      return { error: evalErrorMessage(error) };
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
