import * as PgClient from "@effect/sql-pg/PgClient";
import { makeWithDefaults, type EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Context, Layer } from "effect";

import { settings } from "#lib/settings";

/** Native database capability; transactions and pool lifetime belong to Effect SQL. */
export class EffectDatabase extends Context.Service<EffectDatabase, EffectPgDatabase>()(
  "resume-match/EffectDatabase",
) {}

/** One scoped native pool per server process, alongside the temporary legacy pool. */
export const effectDatabaseLayer = Layer.effect(EffectDatabase, makeWithDefaults()).pipe(
  Layer.provide(PgClient.layer({ url: settings.databaseUrl })),
);
