import type {
  ApiProvider,
  CallApiContextParams,
  ProviderOptions,
  ProviderResponse,
} from "promptfoo";

import { parseMarkdownWithMeta } from "@/lib/markdown";

import { classify } from "../../index";

type Variant = "overall" | "aspects";

/**
 * promptfoo provider: scores `vars.job` for professionalism. `config.variant` picks the holistic
 * score (`overall`) or the seven-aspect average (`aspects`). `output` is the 0–1 score, with
 * per-aspect scores for `aspects`.
 */
export default class ProfessionalismProvider implements ApiProvider {
  private readonly variant: Variant;

  constructor(options: ProviderOptions) {
    const variant: unknown = options.config?.variant;
    if (variant !== "overall" && variant !== "aspects") {
      throw new Error('config.variant must be "overall" or "aspects"');
    }
    this.variant = variant;
  }

  id = () => `professionalism-${this.variant}`;

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const { job } = context?.vars ?? {};
    if (typeof job !== "string") return { error: "vars.job must be a string" };
    try {
      const jobDescription = parseMarkdownWithMeta(job);
      if (this.variant === "overall") {
        return { output: await classify({ classifier: "professionalism", jobDescription }) };
      }
      const result = await classify({ classifier: "professionalism-aspects", jobDescription });
      if (result.classifier !== "professionalism-aspects") throw new Error("Unexpected result");
      const { score, aspects } = result;
      return {
        output: {
          score,
          aspects: Object.fromEntries(
            Object.entries(aspects).map(([aspect, rating]) => [aspect, rating.score]),
          ),
        },
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
