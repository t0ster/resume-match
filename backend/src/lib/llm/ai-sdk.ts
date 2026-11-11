/**
 * The AI SDK client for the gateway: model settings, structured output schemas, and translating
 * its failures into {@link ModelError}s.
 */
import { createOpenAI } from "@ai-sdk/openai";
import {
  APICallError,
  Experimental_DecisionRefusalError,
  InvalidResponseDataError,
  JSONParseError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  TypeValidationError,
  type LanguageModel,
} from "ai";
import { Effect, Redacted, Schema } from "effect";

import { settings } from "../config";
import {
  type ModelError,
  ModelOutputInvalid,
  ModelRateLimited,
  ModelRefused,
  ModelUnavailable,
  type ToModelError,
  unavailableOrRejected,
} from "./errors";
import { modelFetch } from "./transport";

/**
 * Model and provider options for the OpenAI-compatible gateway, to spread into
 * `generateText`/`streamText`. Configured by GATEWAY_BASE_URL, GATEWAY_API_KEY
 * and GATEWAY_MODEL.
 */
export function modelSettings() {
  return gatewaySettings(settings.gatewayModel, "low");
}

/**
 * Like `modelSettings`, for eval judges: JUDGE_MODEL instead of GATEWAY_MODEL, so the judge can
 * differ from the model it grades.
 */
export function judgeModelSettings() {
  return gatewaySettings(settings.judgeModel, "medium");
}

function gatewaySettings(modelId: string, reasoningEffort: "low" | "medium") {
  const gateway = createOpenAI({
    baseURL: settings.gatewayBaseUrl.href,
    apiKey: Redacted.value(settings.gatewayApiKey),
    fetch: modelFetch,
  });
  return {
    model: gateway.responses(modelId) satisfies LanguageModel,
    // The gateway rejects stored responses.
    providerOptions: { openai: { store: false, reasoningEffort } },
  };
}

/**
 * The schema of a model's structured output, for `Output.object`: the JSON Schema the model is
 * asked for and the validation of its answer both use the JSON form. OpenAI strict mode requires
 * every field: use `Schema.NullOr`, not optional keys. Extra keys in the answer are dropped.
 */
export function modelOutputSchema<S extends Schema.Codec<unknown, unknown>>(schema: S) {
  return Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(Schema.toCodecJson(schema)));
}

/**
 * Translates an AI SDK call's rejection into a {@link ModelError}, for `Effect.catch` after
 * `Effect.tryPromise`. HTTP 429 is a rate limit; other HTTP failures follow the AI SDK's
 * `isRetryable`; a successful status means the response body did not parse. Unrecognized
 * rejections, such as invalid arguments, are defects.
 */
export const toModelError: ToModelError<unknown> =
  (operation) =>
  (cause): Effect.Effect<never, ModelError> => {
    if (APICallError.isInstance(cause)) {
      const { statusCode } = cause;
      if (statusCode !== undefined && statusCode < 300) {
        return Effect.fail(new ModelOutputInvalid({ operation, cause }));
      }
      if (statusCode === 429) {
        return Effect.fail(new ModelRateLimited({ operation, cause }));
      }
      return unavailableOrRejected(operation, cause.isRetryable, statusCode, cause);
    }
    // The transport's idle timeout (`modelFetch`): the AI SDK passes it through unwrapped.
    if (cause instanceof DOMException && cause.name === "TimeoutError") {
      return Effect.fail(new ModelUnavailable({ operation, cause }));
    }
    if (Experimental_DecisionRefusalError.isInstance(cause)) {
      return Effect.fail(new ModelRefused({ operation, cause }));
    }
    if (
      InvalidResponseDataError.isInstance(cause) ||
      TypeValidationError.isInstance(cause) ||
      JSONParseError.isInstance(cause) ||
      NoObjectGeneratedError.isInstance(cause) ||
      NoOutputGeneratedError.isInstance(cause)
    ) {
      return Effect.fail(new ModelOutputInvalid({ operation, cause }));
    }
    return Effect.die(cause);
  };

/**
 * Runs one AI SDK call as an Effect. `call` gets `{ abortSignal, maxRetries: 0 }` to spread into
 * the SDK call: interruption aborts the request and the SDK never retries, so callers own
 * retrying. Rejections become {@link ModelError}s by {@link toModelError}, unrecognized ones
 * defects.
 */
export const callModel = <A>(
  operation: string,
  call: (options: { readonly abortSignal: AbortSignal; readonly maxRetries: 0 }) => PromiseLike<A>,
): Effect.Effect<A, ModelError> =>
  Effect.tryPromise({
    try: (abortSignal) => call({ abortSignal, maxRetries: 0 }),
    catch: (cause) => cause,
  }).pipe(Effect.catch(toModelError(operation)));
