/**
 * PostgreSQL schema and connection. Only the storage layer talks to this package.
 *
 * @packageDocumentation
 */

import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

/** Drizzle database handle; query with the tables from `./schema`. */
export type Db = PostgresJsDatabase;

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

/** Shared database for DATABASE_URL; the pool connects on the first query. */
export const db: Db = drizzle(postgres(url));
