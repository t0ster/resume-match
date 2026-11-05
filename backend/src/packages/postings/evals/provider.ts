import { Effect, Schema } from "effect";
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";

import { evalErrorMessage } from "#lib/eval";
import { jobSchema } from "#packages/structured-job/schema";

import { extractSalary } from "../salary";

/**
 * promptfoo provider: runs `extractSalary` on `vars.job` (Markdown body) with
 * `vars.candidateCountries` (JSON). `output` is the salary as JSON (`null` when none).
 */
export default class SalaryProvider implements ApiProvider {
  id = () => "postings:salary";

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job, candidateCountries } = context?.vars ?? {};
    if (typeof job !== "string" || typeof candidateCountries !== "string") {
      return { error: "vars.job and vars.candidateCountries (JSON) must be strings" };
    }
    try {
      const salary = await Effect.runPromise(
        extractSalary({
          markdown: job,
          candidateCountries: Schema.decodeUnknownSync(jobSchema.fields.candidateCountries)(
            JSON.parse(candidateCountries),
          ),
        }),
      );
      return { output: JSON.stringify(salary) };
    } catch (error) {
      return { error: evalErrorMessage(error) };
    }
  }
}
