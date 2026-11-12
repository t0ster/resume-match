/**
 * AI SDK model calls (the gateway's and TypeSafe's): gateway model settings, structured output
 * schemas, and {@link callModel}, which translates failures into {@link ModelError}s.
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
import { Clock, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import { Headers } from "effect/http";

import { settings } from "../config";
import {
  type ModelError,
  ModelOutputInvalid,
  ModelRateLimited,
  ModelRefused,
  ModelUnavailable,
  retryRateLimits,
  unavailableOrRejected,
} from "./errors";
import { modelFetch } from "./transport";

/**
 * Model and provider options for the OpenAI-compatible gateway, to spread into
 * `generateText`/`streamText`. Configured by GATEWAY_BASE_URL, GATEWAY_API_KEY
 * and GATEWAY_MODEL, with optional GATEWAY_SERVICE_TIER.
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
    providerOptions: {
      openai: {
        store: false,
        reasoningEffort,
        ...Option.match(settings.gatewayServiceTier, {
          onNone: () => ({}),
          onSome: (serviceTier) => ({ serviceTier }),
        }),
      },
    },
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
 * Translates an AI SDK call's rejection into a {@link ModelError}. HTTP 429 is a rate limit;
 * other HTTP failures follow the AI SDK's `isRetryable`; a successful status means the response
 * body did not parse. Unrecognized rejections, such as invalid arguments, are defects.
 */
const toModelError =
  (operation: string) =>
  (cause: unknown): Effect.Effect<never, ModelError> => {
    if (APICallError.isInstance(cause)) {
      const { statusCode } = cause;
      if (statusCode !== undefined && statusCode < 300) {
        return Effect.fail(new ModelOutputInvalid({ operation, cause }));
      }
      if (statusCode === 429) {
        return Effect.flatMap(Clock.currentTimeMillis, (now) =>
          Effect.fail(
            new ModelRateLimited({
              operation,
              retryAfter: retryAfter(cause.responseHeaders ?? {}, now),
              cause,
            }),
          ),
        );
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
 * How long a 429 response asks to wait: `retry-after-ms` (milliseconds), else `Retry-After`
 * (seconds or an HTTP date, from `now`); absent or invalid headers give none. The AI SDK copies
 * `Response.headers`, whose names are lowercase.
 */
const retryAfter = (
  headers: Readonly<Record<string, string>>,
  now: number,
): Duration.Duration | undefined => {
  const ms = headers["retry-after-ms"]?.trim();
  if (ms && /^\d+(\.\d+)?$/.test(ms)) return Duration.millis(Number(ms));
  const value = headers["retry-after"];
  if (value === undefined) return undefined;
  const parsed = Headers.parseRetryAfter(value);
  return Result.isSuccess(parsed) ? Headers.retryAfterDelay(parsed.success, now) : undefined;
};

/**
 * Runs one AI SDK call as an Effect. `call` gets `{ abortSignal, maxRetries: 0 }` to spread into
 * the SDK call: interruption aborts the request and the SDK never retries. Rate limits are waited
 * out here ({@link retryRateLimits}); callers decide on other failures. Rejections become {@link ModelError}s by {@link toModelError}, unrecognized
 * ones defects.
 */
export const callModel = <A>(
  operation: string,
  call: (options: { readonly abortSignal: AbortSignal; readonly maxRetries: 0 }) => PromiseLike<A>,
): Effect.Effect<A, ModelError> =>
  Effect.tryPromise({
    try: (abortSignal) => call({ abortSignal, maxRetries: 0 }),
    catch: (cause) => cause,
  }).pipe(Effect.catch(toModelError(operation)), retryRateLimits);
