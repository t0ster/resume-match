import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval-errors";
import { parseMarkdownWithMeta } from "#lib/markdown";

import { extractCandidateProfile } from "../index";

/** promptfoo provider: runs extractCandidateProfile on `vars.resume`. */
export default class StructuredResumeV0Provider implements ApiProvider {
  id = () => "structured-resume-v0";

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
      return { error: evalErrorMessage(error) };
    }
  }
}
