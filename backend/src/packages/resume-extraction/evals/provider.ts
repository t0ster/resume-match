import { readFile } from "node:fs/promises";

import { Effect } from "effect";
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval";

import { ResumeExtraction } from "../service";

/** promptfoo provider: converts the committed synthetic fixture PDF named by `vars.fixture` with the real service. */
export default class ResumeExtractionProvider implements ApiProvider {
  id = () => "resume-extraction";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    try {
      const pdf = await readFile(
        new URL(`./fixtures/${String(context?.vars.fixture)}`, import.meta.url),
      );
      return {
        output: await Effect.runPromise(
          ResumeExtraction.Service.use((service) => service.fromPdf(pdf)).pipe(
            Effect.provide(ResumeExtraction.layer),
          ),
        ),
      };
    } catch (error) {
      return { error: evalErrorMessage(error) };
    }
  }
}
