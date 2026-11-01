import { Effect } from "effect";
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval";
import { parseMarkdownWithMeta } from "#lib/markdown";

import { Classify } from "../../service";

/** promptfoo provider: scores seniority fit of `vars.resume` to `vars.job`; `output` is the 0–1 score. */
export default class SeniorityFitProvider implements ApiProvider {
  id = () => "seniority-fit";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job, resume } = context?.vars ?? {};
    if (typeof job !== "string" || typeof resume !== "string") {
      return { error: "vars.job and vars.resume must be strings" };
    }
    try {
      const { score } = await Effect.runPromise(
        Classify.Service.use((service) =>
          service.classify({
            classifier: "seniority-fit",
            resumeMarkdown: parseMarkdownWithMeta(resume).markdown,
            jobMarkdown: parseMarkdownWithMeta(job).markdown,
          }),
        ).pipe(Effect.provide(Classify.layer)),
      );
      return { output: score };
    } catch (error) {
      return { error: evalErrorMessage(error) };
    }
  }
}
