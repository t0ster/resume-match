/**
 * Expected operation failures shared by services. The HTTP API maps them to statuses in its
 * `error` handler.
 */
import { Effect, Schema } from "effect";

/** A requested resource is missing or not the caller's. Lets HTTP return 404 instead of 500. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

/** An operation's input does not match its schema; HTTP maps this to 400. */
export class InvalidInputError extends Error {
  constructor(options: { cause: Schema.SchemaError }) {
    super("Invalid operation input", options);
    this.name = "InvalidInputError";
  }
}

/**
 * Decodes operation input. Wraps SchemaError so HTTP can return 400 for bad input, while other
 * decode failures stay 500.
 */
export function parseInputEffect<S extends Schema.Decoder<unknown>>(
  schema: S,
  input: unknown,
): Effect.Effect<S["Type"], InvalidInputError> {
  return Schema.decodeUnknownEffect(schema)(input).pipe(
    Effect.mapError((cause) => new InvalidInputError({ cause })),
  );
}
