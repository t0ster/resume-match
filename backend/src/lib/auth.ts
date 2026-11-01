/**
 * Authenticated user identity, carried by every request; it exists before the user's profile.
 * @packageDocumentation
 */
import { Schema } from "effect";

/** External auth user ID; the trusted caller supplies it, never the browser. */
export const userIdSchema = Schema.NonEmptyString.pipe(Schema.brand("UserId"));

/** External auth user ID. */
export type UserId = typeof userIdSchema.Type;
