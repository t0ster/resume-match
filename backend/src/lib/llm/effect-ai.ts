/**
 * The Effect AI client for the gateway: {@link callLanguageModel} runs a `LanguageModel` call
 * over it and translates failures into {@link ModelError}s.
 */
import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import { Effect, Layer } from "effect";
import type { AiError, LanguageModel } from "effect/ai";
import { FetchHttpClient } from "effect/http";

import { settings } from "../config";
import {
  type ModelError,
  ModelOutputInvalid,
  ModelRateLimited,
  ModelRefused,
  retryRateLimits,
  unavailableOrRejected,
} from "./errors";
import { modelFetch } from "./transport";

/**
 * Effect AI's `LanguageModel` over the gateway's Chat Completions API, configured by
 * GATEWAY_BASE_URL, GATEWAY_API_KEY and GATEWAY_MODEL, with low reasoning effort. The client
 * does not retry requests: {@link callLanguageModel} does.
 */
const languageModelLayer: Layer.Layer<LanguageModel.LanguageModel> = OpenAiLanguageModel.layer({
  // The gateway needs a provider prefix on Chat Completions; the Responses path uses the bare id.
  model: `codex/${settings.gatewayModel}`,
  config: { reasoning: { effort: "low" } },
}).pipe(
  Layer.provide(
    OpenAiClient.layer({
      apiKey: settings.gatewayApiKey,
      apiUrl: settings.gatewayBaseUrl.href.replace(/\/$/, ""),
    }),
  ),
  Layer.provide(FetchHttpClient.layer),
  Layer.provide(Layer.succeed(FetchHttpClient.Fetch, modelFetch)),
);

/**
 * Translates an Effect AI failure into a {@link ModelError}: output that did not parse or fit the
 * schema is invalid output, a content policy refusal is a refusal, a rate limit is a rate limit,
 * and other failures are unavailability when retryable, otherwise rejections.
 */
const toModelError =
  (operation: string) =>
  (cause: AiError.AiError): Effect.Effect<never, ModelError> => {
    const statusCode = "http" in cause.reason ? cause.reason.http?.response?.status : undefined;
    switch (cause.reason._tag) {
      case "RateLimitError":
        return Effect.fail(
          new ModelRateLimited({
            operation,
            retryAfter: cause.reason.retryAfter,
            cause,
          }),
        );
      case "InvalidOutputError":
      case "StructuredOutputError":
      case "InvalidResponseError":
        return Effect.fail(new ModelOutputInvalid({ operation, cause }));
      case "ContentPolicyError":
        return Effect.fail(new ModelRefused({ operation, cause }));
      default:
        return unavailableOrRejected(operation, cause.isRetryable, statusCode, cause);
    }
  };

/**
 * Runs an Effect AI call over {@link languageModelLayer}: failures become {@link ModelError}s by
 * {@link toModelError}, rate limits are waited out ({@link retryRateLimits}), other failures are
 * the caller's to retry.
 */
export const callLanguageModel = <A, R>(
  operation: string,
  effect: Effect.Effect<A, AiError.AiError, R>,
): Effect.Effect<A, ModelError, Exclude<R, LanguageModel.LanguageModel>> =>
  effect.pipe(
    Effect.catchTag("AiError", toModelError(operation)),
    retryRateLimits,
    Effect.provide(languageModelLayer),
  );
