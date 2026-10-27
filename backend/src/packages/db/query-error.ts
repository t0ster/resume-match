import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Cause, Effect } from "effect";
import { isSqlError, type SqlError } from "effect/sql/SqlError";

function unwrapQueryCause(cause: Cause.Cause<unknown>): Cause.Cause<SqlError> {
  return Cause.fromReasons(
    cause.reasons.flatMap((reason) => {
      if (!Cause.isFailReason(reason)) return [reason];
      if (isSqlError(reason.error)) return Cause.fail(reason.error).reasons;
      if (reason.error instanceof EffectDrizzleQueryError && Cause.isCause(reason.error.cause)) {
        return unwrapQueryCause(reason.error.cause).reasons;
      }
      return Cause.die(reason.error).reasons;
    }),
  );
}

/** Unwrap native Drizzle query failures without reclassifying SQL errors, defects or interruption. */
export function normalizeDatabaseError<A, E, R>(
  query: Effect.Effect<A, E, R>,
): Effect.Effect<A, Exclude<E, EffectDrizzleQueryError> | SqlError, R> {
  return query.pipe(
    Effect.catchCause((cause) =>
      // SAFETY: only Drizzle's wrapper is replaced, by its native SQL cause; all other reasons survive.
      Effect.failCause(
        Cause.fromReasons(
          cause.reasons.flatMap<Cause.Reason<unknown>>((reason) => {
            if (!Cause.isFailReason(reason) || !(reason.error instanceof EffectDrizzleQueryError))
              return [reason];
            return Cause.isCause(reason.error.cause)
              ? unwrapQueryCause(reason.error.cause).reasons
              : Cause.die(reason.error).reasons;
          }),
        ) as Cause.Cause<Exclude<E, EffectDrizzleQueryError> | SqlError>,
      ),
    ),
  );
}
