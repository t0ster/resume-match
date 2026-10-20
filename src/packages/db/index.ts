/**
 * PostgreSQL schema and connection. Only the storage layer talks to this package.
 *
 * @packageDocumentation
 */

import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

/** Drizzle database handle; query with the tables from `./schema`. */
export type Db = PostgresJsDatabase;

/** Open database connection; `close` ends the connection pool. */
export interface DbConnection {
  db: Db;
  close(): Promise<void>;
}

/** Connects to PostgreSQL at `url`, by default DATABASE_URL. */
export function connectDb(url = process.env.DATABASE_URL): DbConnection {
  if (!url) throw new Error("DATABASE_URL is required");
  const client = postgres(url);
  return { db: drizzle(client), close: () => client.end() };
}
