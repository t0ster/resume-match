/**
 * Expected failures of model calls, shared by every model client: each client module translates
 * its own failures into them with a {@link ToModelError}.
 */
import { Effect, Schema } from "effect";

/**
 * A model call could not complete: a network error (the transport's idle timeout included) or a
 * transient non-429 status.
 */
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
 * Translates a model client's failure into a {@link ModelError}; `operation` names the model
 * call in the error, e.g. `classify:job-professionalism`.
 */
export type ToModelError<Cause> = (
  operation: string,
) => (cause: Cause) => Effect.Effect<never, ModelError>;

/** A failure no other {@link ModelError} describes: unavailable when retryable, else rejected. */
export const unavailableOrRejected = (
  operation: string,
  retryable: boolean,
  statusCode: number | undefined,
  cause: unknown,
): Effect.Effect<never, ModelError> =>
  Effect.fail(
    retryable
      ? new ModelUnavailable({ operation, statusCode, cause })
      : new ModelRequestRejected({ operation, statusCode, cause }),
  );
