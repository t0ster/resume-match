/**
 * Expected failures of model calls, shared by every model client: each client module translates
 * its own failures into them and waits out rate limits with {@link retryRateLimits}.
 */
import { Duration, Effect, Random, Schedule, Schema } from "effect";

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

/**
 * The provider's rate limit (HTTP 429) that outlasted the client's waits ({@link retryRateLimits});
 * not worth another step attempt. `retryAfter` is how long the provider asked to wait, if it said.
 */
export class ModelRateLimited extends Schema.TaggedError<ModelRateLimited>()("ModelRateLimited", {
  operation: Schema.String,
  retryAfter: Schema.optional(Schema.Duration),
  cause: Schema.Defect(),
}) {
  override get message() {
    const after = this.retryAfter ? `; retry after ${Duration.format(this.retryAfter)}` : "";
    return `Model rate limited during ${this.operation}${after}`;
  }
}

/** A model provider rejected the request itself, e.g. authentication or invalid input. */
export class ModelRequestRejected extends Schema.TaggedError<ModelRequestRejected>()(
  "ModelRequestRejected",
  {
    operation: Schema.String,
    statusCode: Schema.optional(Schema.Number),
    cause: Schema.Defect(),
  },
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
 * fresh attempt may get right. Rate limits are not: the model clients already waited them out
 * ({@link retryRateLimits}). Every tag is listed, so a new error cannot compile without a retry
 * decision.
 */
export const retryableModelErrors = {
  ModelUnavailable: true,
  ModelRateLimited: false,
  ModelRequestRejected: false,
  ModelRefused: false,
  ModelOutputInvalid: true,
} as const satisfies Record<ModelError["_tag"], boolean>;

/** Whether another attempt of a failed model call may succeed; for `Restate.run`'s `retry.while`. */
export const isRetryableModelError = (error: ModelError): boolean =>
  retryableModelErrors[error._tag];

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

/** Longest exponential backoff between rate-limited attempts. */
const maxBackoff = Duration.seconds(60);

/** How long rate limits are waited out, from the first rate-limited failure. */
const rateLimitBudget = Duration.minutes(5);

/**
 * Waits out rate limits: 5 s doubling to 60 s, jittered ±20 %; at least Retry-After when the
 * provider sent it, jittered up to 20 % upward only. Stops after 10 attempts, or when the next
 * wait would end more than 5 minutes after the first failure: then the `ModelRateLimited` is the
 * result.
 */
export const retryRateLimits = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.retry(self, {
    while: (error) => error instanceof ModelRateLimited,
    schedule: Schedule.exponential("5 seconds").pipe(
      Schedule.modifyDelay(({ input, duration }) =>
        Effect.map(Random.next, (random) => {
          const backoff = Duration.times(Duration.min(duration, maxBackoff), 0.8 + 0.4 * random);
          const retryAfter = input instanceof ModelRateLimited ? input.retryAfter : undefined;
          // A floor, not the wait: after repeated 429s a short Retry-After has not worked.
          return retryAfter
            ? Duration.max(backoff, Duration.times(retryAfter, 1 + 0.2 * random))
            : backoff;
        }),
      ),
      Schedule.while(
        ({ attempt, elapsed, duration }) =>
          attempt <= 9 &&
          Duration.isLessThanOrEqualTo(
            Duration.sum(Duration.millis(elapsed), duration),
            rateLimitBudget,
          ),
      ),
    ),
  });
