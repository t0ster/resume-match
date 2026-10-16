import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { parseMarkdownWithMeta } from "@/lib/markdown-with-meta";

import { extractCandidateProfile } from "../index";

/** promptfoo provider: runs extractCandidateProfile on `vars.resume`. */
export default class StructuredCandidateProvider implements ApiProvider {
  id = () => "structured-candidate";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { resume } = context?.vars ?? {};
    if (typeof resume !== "string") {
      return { error: "vars.resume must be a string" };
    }
    try {
      return {
        output: await extractCandidateProfile({
          resume: parseMarkdownWithMeta(resume),
        }),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
