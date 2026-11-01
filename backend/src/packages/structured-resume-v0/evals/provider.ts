import { Effect } from "effect";
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval";
import { parseMarkdownWithMeta } from "#lib/markdown";

import { StructuredResumeV0 } from "../service";

/** promptfoo provider: runs StructuredResumeV0.extract on `vars.resume`. */
export default class StructuredResumeV0Provider implements ApiProvider {
  id = () => "structured-resume-v0";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { resume } = context?.vars ?? {};
    if (typeof resume !== "string") {
      return { error: "vars.resume must be a string" };
    }
    try {
      return {
        output: await Effect.runPromise(
          StructuredResumeV0.Service.use((service) =>
            service.extract({ resume: parseMarkdownWithMeta(resume) }),
          ).pipe(Effect.provide(StructuredResumeV0.layer)),
        ),
      };
    } catch (error) {
      return { error: evalErrorMessage(error) };
    }
  }
}
