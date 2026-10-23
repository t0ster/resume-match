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

/** Shared database for DATABASE_URL; the pool connects on the first query. */
export const db: Db = drizzle(postgres(Redacted.value(settings.databaseUrl)));
