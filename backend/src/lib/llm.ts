import { createOpenAI } from "@ai-sdk/openai";
import {
  APICallError,
  Experimental_DecisionRefusalError,
  InvalidResponseDataError,
  JSONParseError,
  NoObjectGeneratedError,
  TypeValidationError,
  type LanguageModel,
} from "ai";
import { Cause, Effect, Schema } from "effect";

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

/** A model call could not complete: network error, timeout or a transient error status. */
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

/** A model provider rejected the request itself, e.g. authentication or invalid input. */
export class ModelRequestRejected extends Schema.TaggedError<ModelRequestRejected>()(
  "ModelRequestRejected",
  { operation: Schema.String, statusCode: Schema.optional(Schema.Number), cause: Schema.Defect() },
) {
  override get message() {
    return `Model request rejected during ${this.operation}`;
  }
}

/** A model answered, but its output did not fit the requested shape. */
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
  | ModelRequestRejected
  | ModelOutputInvalid
  | ModelRefused;

/**
 * Translates a model call's rejection into a {@link ModelError}, for `Effect.catch` after
 * `Effect.tryPromise`. HTTP failures follow the AI SDK's `isRetryable`; a successful status
 * means the response body did not parse. Unrecognized rejections, such as invalid arguments,
 * are defects.
 */
export function modelFailure(operation: string) {
  return (cause: unknown): Effect.Effect<never, ModelError> => {
    if (APICallError.isInstance(cause)) {
      const { statusCode } = cause;
      if (statusCode !== undefined && statusCode < 300) {
        return Effect.fail(new ModelOutputInvalid({ operation, cause }));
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
      NoObjectGeneratedError.isInstance(cause)
    ) {
      return Effect.fail(new ModelOutputInvalid({ operation, cause }));
    }
    return Effect.die(cause);
  };
}
