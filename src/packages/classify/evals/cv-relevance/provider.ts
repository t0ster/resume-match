import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { parseMarkdownWithMeta } from "@/lib/markdown";

import { scoreCandidateJobMatch } from "../../index";

/** promptfoo provider: scores CV relevance of `vars.resume` to `vars.job`; `output` is the 0–1 score. */
export default class CvRelevanceProvider implements ApiProvider {
  id = () => "cv-relevance";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job, resume } = context?.vars ?? {};
    if (typeof job !== "string" || typeof resume !== "string") {
      return { error: "vars.job and vars.resume must be strings" };
    }
    try {
      const score = await scoreCandidateJobMatch({
        resume: parseMarkdownWithMeta(resume),
        jobDescription: parseMarkdownWithMeta(job),
      });
      return { output: { score } };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
