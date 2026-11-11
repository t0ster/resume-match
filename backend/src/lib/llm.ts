import { createOpenAI } from "@ai-sdk/openai";
import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import { Restate } from "@t0ster/restate-effect";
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
import { Cause, Effect, Layer, Redacted, Schema } from "effect";
import type { AiError, LanguageModel as EffectLanguageModel } from "effect/ai";
import { FetchHttpClient } from "effect/http";

import { settings } from "./config";

/**
 * Caps concurrent gateway-heavy Restate steps across all invocations. The lease outlasts a step's
 * longest hold: three attempts of a five-minute call.
 */
export const gatewaySemaphore = Restate.Semaphore.make("resume-match-llm-gateway", 4, {
  lease: "30 minutes",
});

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
  });
  return {
    model: gateway.responses(modelId) satisfies LanguageModel,
    // The gateway rejects stored responses.
    providerOptions: { openai: { store: false, reasoningEffort } },
  };
}

/**
 * Effect AI's `LanguageModel` over the gateway's Chat Completions API, configured by
 * GATEWAY_BASE_URL, GATEWAY_API_KEY and GATEWAY_MODEL, with low reasoning effort. Requests are
 * not retried: callers own retrying.
 */
export const languageModelLayer: Layer.Layer<EffectLanguageModel.LanguageModel> =
  OpenAiLanguageModel.layer({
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
  );

/**
 * Translates an Effect AI failure into a {@link ModelError}, for `Effect.catchTag("AiError", …)`:
 * output that did not parse or fit the schema is invalid output, a content policy refusal is a
 * refusal, a rate limit is a rate limit, and other failures are unavailability when retryable,
 * otherwise rejections.
 */
export function aiFailure(operation: string) {
  return (cause: AiError.AiError): Effect.Effect<never, ModelError> => {
    const statusCode = "http" in cause.reason ? cause.reason.http?.response?.status : undefined;
    switch (cause.reason._tag) {
      case "RateLimitError":
        return Effect.fail(new ModelRateLimited({ operation, cause }));
      case "InvalidOutputError":
      case "StructuredOutputError":
      case "InvalidResponseError":
        return Effect.fail(new ModelOutputInvalid({ operation, cause }));
      case "ContentPolicyError":
        return Effect.fail(new ModelRefused({ operation, cause }));
      default:
        return Effect.fail(
          cause.isRetryable
            ? new ModelUnavailable({ operation, statusCode, cause })
            : new ModelRequestRejected({ operation, statusCode, cause }),
        );
    }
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

/** A model call could not complete: network error, timeout or a transient non-429 status. */
export class ModelUnavailable extends Schema.TaggedError<ModelUnavailable>()("ModelUnavailable", {
  /** The model call, e.g. `classify:job-professionalism`. */
  operation: Schema.String,
  statusCode: Schema.optional(Schema.Number),
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Model unavailable during ${this.operation}`;
  }
}

/** The provider's rate limit (HTTP 429): retry after a longer wait. */
export class ModelRateLimited extends Schema.TaggedError<ModelRateLimited>()("ModelRateLimited", {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Model rate limited during ${this.operation}`;
  }
}

/** A model provider rejected the request itself, e.g. authentication or invalid input. */
export class ModelRequestRejected extends Schema.TaggedError<ModelRequestRejected>()(
  "ModelRequestRejected",
  { operation: Schema.String, statusCode: Schema.optional(Schema.Number), cause: Schema.Defect() },
) {
  override get message() {
    return `Model request rejected during ${this.operation}`;
  }
}

/** A model returned no structured output or output that did not fit the requested shape. */
export class ModelOutputInvalid extends Schema.TaggedError<ModelOutputInvalid>()(
  "ModelOutputInvalid",
  { operation: Schema.String, cause: Schema.Defect() },
) {
  override get message() {
    return `Model output invalid during ${this.operation}`;
  }
}

/** A model declined to answer. */
export class ModelRefused extends Schema.TaggedError<ModelRefused>()("ModelRefused", {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Model refused during ${this.operation}`;
  }
}

/** Expected failures of a model call. */
export type ModelError =
  | ModelUnavailable
  | ModelRateLimited
  | ModelRequestRejected
  | ModelOutputInvalid
  | ModelRefused;

/** Expected failures of a model call, as a schema: declared errors of model-calling handlers. */
export const modelErrorSchema = Schema.Union([
  ModelUnavailable,
  ModelRateLimited,
  ModelRequestRejected,
  ModelOutputInvalid,
  ModelRefused,
]);

/**
 * Whether another attempt may succeed, per model failure tag: temporary outages, and outputs a
 * fresh attempt may get right. Every tag is listed, so a new error cannot compile without a
 * retry decision.
 */
const retryableModelErrors = {
  ModelUnavailable: true,
  ModelRateLimited: true,
  ModelRequestRejected: false,
  ModelRefused: false,
  ModelOutputInvalid: true,
} as const satisfies Record<ModelError["_tag"], boolean>;

/** Whether another attempt of a failed model call may succeed; for `Restate.run`'s `retry.while`. */
export const isRetryableModelError = (error: ModelError): boolean =>
  retryableModelErrors[error._tag];

/**
 * Translates a model call's rejection into a {@link ModelError}, for `Effect.catch` after
 * `Effect.tryPromise`. HTTP 429 is a rate limit; other HTTP failures follow the AI SDK's
 * `isRetryable`; a successful status means the response body did not parse. Unrecognized
 * rejections, such as invalid arguments, are defects.
 */
export function modelFailure(operation: string) {
  return (cause: unknown): Effect.Effect<never, ModelError> => {
    if (APICallError.isInstance(cause)) {
      const { statusCode } = cause;
      if (statusCode !== undefined && statusCode < 300) {
        return Effect.fail(new ModelOutputInvalid({ operation, cause }));
      }
      if (statusCode === 429) {
        return Effect.fail(new ModelRateLimited({ operation, cause }));
      }
      return Effect.fail(
        cause.isRetryable
          ? new ModelUnavailable({ operation, statusCode, cause })
          : new ModelRequestRejected({ operation, statusCode, cause }),
      );
    }
    if (Cause.isTimeoutError(cause)) {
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
}
