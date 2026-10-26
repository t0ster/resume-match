/**
 * PostgreSQL schema and connection. Only the storage layer talks to this package.
 *
 * @packageDocumentation
 */

import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Redacted } from "effect";
import postgres from "postgres";

import { settings } from "#lib/settings";

/** Drizzle database handle; query with the tables from `./schema`. */
export type Db = PostgresJsDatabase;

const legacyClient = postgres(Redacted.value(settings.databaseUrl));

/** Shared legacy database; the pool connects on the first query. */
export const db: Db = drizzle({ client: legacyClient });

/** Close the legacy pool after the server stops accepting work. */
export const closeLegacyDatabase = (): Promise<void> => legacyClient.end({ timeout: 5 });

export { EffectDatabase, effectDatabaseLayer } from "./effect-database";
export { StoreFailed, StoreUnavailable, storeQuery, type StoreError } from "./store-error";
