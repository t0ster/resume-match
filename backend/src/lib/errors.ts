import { Effect } from "effect";
import type { z } from "zod";

/** A requested resource is missing or unavailable to the caller; HTTP maps this to 404. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

/** An operation's input does not match its schema; HTTP maps this to 400. */
export class InvalidInputError extends Error {
  constructor(options: { cause: z.ZodError }) {
    super("Invalid operation input", options);
    this.name = "InvalidInputError";
  }
}

/**
 * Parses an operation's input with its schema.
 * @throws {InvalidInputError} When the input does not match, with the ZodError as its cause.
 */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new InvalidInputError({ cause: parsed.error });
  return parsed.data;
}

/** Parse operation input without moving validation failures into the defect channel. */
export function parseInputEffect<T>(
  schema: z.ZodType<T>,
  input: unknown,
): Effect.Effect<T, InvalidInputError> {
  return Effect.suspend(() => {
    const parsed = schema.safeParse(input);
    return parsed.success
      ? Effect.succeed(parsed.data)
      : Effect.fail(new InvalidInputError({ cause: parsed.error }));
  });
}
