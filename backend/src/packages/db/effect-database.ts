import * as PgClient from "@effect/sql-pg/PgClient";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { makeWithDefaults, type EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Cause, Context, Layer, Schema } from "effect";
import { isSqlError, SqlError } from "effect/sql/SqlError";

import { settings } from "#lib/settings";

/** Preserve Drizzle query errors and their native SQL causes across JSON transport. */
export const drizzleQueryErrorSchema = EffectDrizzleQueryError.mapFields((fields) => ({
  ...fields,
  cause: Schema.Cause(SqlError, Schema.Defect()),
})).pipe(Schema.decodeTo(EffectDrizzleQueryError));

/** Transactions can fail in a query or in the native SQL transaction machinery. */
export const databaseFailureSchema = Schema.Union([drizzleQueryErrorSchema, SqlError]);

/** Native failures of operations that combine queries with transactions. */
export type DatabaseError = typeof databaseFailureSchema.Type;

/** Inspect native SQL retryability without replacing the original database error. */
export function isRetryableDatabaseError(error: DatabaseError): boolean {
  if (isSqlError(error)) return error.isRetryable;
  return (
    Cause.isCause(error.cause) &&
    error.cause.reasons.some(
      (reason) =>
        Cause.isFailReason(reason) && isSqlError(reason.error) && reason.error.isRetryable,
    )
  );
}

/** Native database capability; transactions and pool lifetime belong to Effect SQL. */
export class EffectDatabase extends Context.Service<EffectDatabase, EffectPgDatabase>()(
  "resume-match/EffectDatabase",
) {}

/** One scoped native pool per server process, shared by all stores and listeners. */
export const effectDatabaseLayer = Layer.effect(EffectDatabase, makeWithDefaults()).pipe(
  Layer.provide(PgClient.layer({ url: settings.databaseUrl })),
);
