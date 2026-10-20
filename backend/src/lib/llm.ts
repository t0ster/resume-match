import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

/**
 * Model and provider options for the OpenAI-compatible gateway, to spread into
 * `generateText`/`streamText`. Configured by GATEWAY_BASE_URL, GATEWAY_API_KEY
 * and GATEWAY_MODEL.
 */
export function modelSettings() {
  return gatewaySettings("GATEWAY_MODEL", "low");
}

/**
 * Like `modelSettings`, for eval judges: JUDGE_MODEL instead of GATEWAY_MODEL, so the judge can
 * differ from the model it grades.
 */
export function judgeModelSettings() {
  return gatewaySettings("JUDGE_MODEL", "medium");
}

function gatewaySettings(
  modelVariable: "GATEWAY_MODEL" | "JUDGE_MODEL",
  reasoningEffort: "low" | "medium",
) {
  const { GATEWAY_BASE_URL, GATEWAY_API_KEY } = process.env;
  const modelId = process.env[modelVariable];
  if (!GATEWAY_BASE_URL || !GATEWAY_API_KEY || !modelId) {
    throw new Error(`GATEWAY_BASE_URL, GATEWAY_API_KEY and ${modelVariable} are required`);
  }
  const gateway = createOpenAI({
    baseURL: GATEWAY_BASE_URL,
    apiKey: GATEWAY_API_KEY,
  });
  return {
    model: gateway.responses(modelId) satisfies LanguageModel,
    // The gateway rejects stored responses.
    providerOptions: { openai: { store: false, reasoningEffort } },
  };
}
