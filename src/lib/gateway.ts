import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

/**
 * Model and provider options for the OpenAI-compatible gateway, to spread into
 * `generateText`/`streamText`. Configured by GATEWAY_BASE_URL, GATEWAY_API_KEY
 * and GATEWAY_MODEL.
 */
export function modelSettings() {
  const { GATEWAY_BASE_URL, GATEWAY_API_KEY, GATEWAY_MODEL } = process.env;
  if (!GATEWAY_BASE_URL || !GATEWAY_API_KEY || !GATEWAY_MODEL) {
    throw new Error(
      "GATEWAY_BASE_URL, GATEWAY_API_KEY and GATEWAY_MODEL are required",
    );
  }
  const gateway = createOpenAI({
    baseURL: GATEWAY_BASE_URL,
    apiKey: GATEWAY_API_KEY,
  });
  return {
    model: gateway.chat(GATEWAY_MODEL) satisfies LanguageModel,
    providerOptions: { openai: { reasoningEffort: "low" } },
  };
}
