/**
 * Native PostgreSQL capability. Only the storage layer talks to this package.
 *
 * @packageDocumentation
 */

export { EffectDatabase, effectDatabaseLayer } from "./effect-database";
export { normalizeDatabaseError } from "./query-error";
