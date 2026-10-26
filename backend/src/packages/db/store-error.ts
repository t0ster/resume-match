import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Cause, Effect, Schema } from "effect";
import { isSqlError, type SqlError } from "effect/sql/SqlError";

const storeErrorFields = {
  operation: Schema.String,
  reason: Schema.String,
};

/** Transient storage failure; classification does not authorize retrying a write. */
export class StoreUnavailable extends Schema.TaggedError<StoreUnavailable>()(
  "StoreUnavailable",
  storeErrorFields,
) {
  override get message(): string {
    return "Database store unavailable";
  }
}

/** Permanent operational storage failure, with no SQL, parameters, or driver cause. */
export class StoreFailed extends Schema.TaggedError<StoreFailed>()(
  "StoreFailed",
  storeErrorFields,
) {
  override get message(): string {
    return "Database store failed";
  }
}

/** Redacted operational failures; invalid SQL, data, and integrity remain defects. */
export type StoreError = StoreUnavailable | StoreFailed;

function sqlFailureCause(operation: string, error: SqlError): Cause.Cause<StoreError> {
  const { reason } = error;
  const cause = reason.cause;
  const code =
    typeof cause === "object" && cause !== null && "code" in cause && typeof cause.code === "string"
      ? cause.code
      : undefined;
  const defect =
    reason._tag === "SqlSyntaxError" ||
    reason._tag === "UniqueViolation" ||
    reason._tag === "ConstraintError" ||
    (reason._tag === "UnknownError" && code === undefined) ||
    (code !== undefined && /^(22|23|42|0A|XX)/.test(code) && code !== "42501");
  if (defect) return Cause.die(new Error("Database query defect"));
  // Preserve the legacy exceptions and SQLSTATE classes not classified by the driver.
  const unavailable =
    code !== "08P01" &&
    code !== "ENOTFOUND" &&
    (reason.isRetryable ||
      (code !== undefined &&
        (/^(08|40|53)/.test(code) || ["57P01", "57P02", "57P03"].includes(code))));
  const fields = { operation, reason: reason._tag };
  return Cause.fail(unavailable ? new StoreUnavailable(fields) : new StoreFailed(fields));
}

function storeFailureCause(
  operation: string,
  cause: Cause.Cause<unknown>,
): Cause.Cause<StoreError> {
  return Cause.fromReasons(
    cause.reasons.flatMap((reason) => {
      if (Cause.isInterruptReason(reason)) return [reason];
      if (Cause.isFailReason(reason)) {
        if (reason.error instanceof EffectDrizzleQueryError && Cause.isCause(reason.error.cause)) {
          return storeFailureCause(operation, reason.error.cause).reasons;
        }
        if (isSqlError(reason.error)) return sqlFailureCause(operation, reason.error).reasons;
      }
      return Cause.die(new Error("Database query defect")).reasons;
    }),
  );
}

/**
 * Classify only native database calls, before row parsing or domain failures.
 * Preserves interruption; redacts even defects. Never retries.
 */
export const storeQuery =
  (operation: string) =>
  <A, R>(
    query: Effect.Effect<A, SqlError | EffectDrizzleQueryError, R>,
  ): Effect.Effect<A, StoreError, R> =>
    query.pipe(
      // SQL spans include statement text; retain the caller's operation span instead.
      Effect.withTracerEnabled(false),
      Effect.catchCause((cause) => Effect.failCause(storeFailureCause(operation, cause))),
    );
