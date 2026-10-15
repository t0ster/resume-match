import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { extractCandidateProfile } from "../index";

/** promptfoo provider: runs extractCandidateProfile on `vars.resume`. */
export default class StructuredCandidateProvider implements ApiProvider {
  id = () => "structured-candidate";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { resume, documentId } = context?.vars ?? {};
    if (typeof resume !== "string" || typeof documentId !== "string") {
      return { error: "vars.resume and vars.documentId must be strings" };
    }
    try {
      return { output: await extractCandidateProfile({ resume, documentId }) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
