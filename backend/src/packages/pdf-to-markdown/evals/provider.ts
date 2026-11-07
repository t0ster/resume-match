import { readFile } from "node:fs/promises";

import { Effect } from "effect";
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval";

import { PdfToMarkdown } from "../service";

/** promptfoo provider: converts the committed synthetic fixture PDF named by `vars.fixture` with the real service. */
export default class PdfToMarkdownProvider implements ApiProvider {
  id = () => "pdf-to-markdown";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    try {
      const pdf = await readFile(new URL(`./fixtures/${String(context?.vars.fixture)}`, import.meta.url));
      return {
        output: await Effect.runPromise(
          PdfToMarkdown.Service.use((service) => service.convert(pdf)).pipe(
            Effect.provide(PdfToMarkdown.layer),
          ),
        ),
      };
    } catch (error) {
      return { error: evalErrorMessage(error) };
    }
  }
}
