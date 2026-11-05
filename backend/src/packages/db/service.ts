export * as Database from "./service";

import * as PgClient from "@effect/sql-pg/PgClient";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { makeWithDefaults, type EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Context, Layer } from "effect";
import { isSqlError, type SqlError } from "effect/sql/SqlError";

import { settings } from "#lib/config";

/** Native failures of operations that combine queries with transactions. */
export type DatabaseError = SqlError | EffectDrizzleQueryError;

/** Whether a failure is a native database error, as opposed to a domain error. */
export const isDatabaseError = (error: unknown): error is DatabaseError =>
  isSqlError(error) || error instanceof EffectDrizzleQueryError;

/**
 * Native database capability: one scoped pool per server process, shared by all stores and
 * listeners. Transactions and pool lifetime belong to Effect SQL.
 */
export type Interface = EffectPgDatabase;

export class Service extends Context.Service<Service, Interface>()("resume-match/db/Database") {}

export const layer = Layer.effect(Service, makeWithDefaults()).pipe(
  Layer.provide(PgClient.layer({ url: settings.databaseUrl })),
);
