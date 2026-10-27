/**
 * Typed Effect failures across Restate: an expected failure is a TerminalError (code 500) whose
 * metadata holds the Effect error encoded with its declared schema, cause included. A TerminalError
 * without decodable metadata is a defect or a cancellation (409). Callers decode failures with the
 * callee's declared schema and handle them by tag.
 *
 * Handler bodies are Effects. Steps (`ctx.run`) and calls to typed services are
 * {@link RestateCall}s: `yield*` one for its value or declared failure, or race several with
 * {@link raceRestate}, which Restate journals so replays settle them in the same order.
 */
import * as restate from "@restatedev/restate-sdk";
import * as ingressSdk from "@restatedev/restate-sdk-clients";
import { Cause, Context, Data, Effect, Exit, Redacted, Result, Schema } from "effect";
import type { z } from "zod";

/** Metadata key of a TerminalError's encoded Effect error. */
const effectErrorKey = "effectError";

/** The expected failures a step or handler declares: a schema of tagged Effect errors. */
export type FailureSchema<E> = Schema.Codec<E, unknown>;

/** Unknown when `E` has no errors outside `T`; otherwise names the missing ones. */
type CoversFailures<T, E> = [E] extends [T] ? unknown : { readonly missingErrors: Exclude<E, T> };

/**
 * A failure schema checked at compile time to decode exactly the error type `E`, so an error
 * added to `E` without a schema member fails typechecking:
 * `failureSchemaFor<FetchJobError>()(Schema.Union([...]))`.
 */
export function failureSchemaFor<E>() {
  return <S extends FailureSchema<E>>(schema: S & CoversFailures<S["Type"], E>): S => schema;
}

/** JSON string codec of a failure schema. */
function failureJson<E>(failure: FailureSchema<E>) {
  return Schema.fromJsonString(Schema.toCodecJson(failure));
}

/** A TerminalError carrying a declared Effect error: its message, and the error in its metadata. */
function typedTerminalError<E extends Error>(
  error: E,
  failure: FailureSchema<E>,
): restate.TerminalError {
  return new restate.TerminalError(error.message, {
    metadata: { [effectErrorKey]: Schema.encodeSync(failureJson(failure))(error) },
  });
}

/**
 * The declared Effect error a TerminalError's metadata (from a `ctx` call, or the body of an
 * ingress error response) carries; undefined for a defect or cancellation.
 */
export function decodeTerminalErrorMetadata<E>(
  metadata: Readonly<Record<string, string>> | undefined,
  failure: FailureSchema<E>,
): E | undefined {
  const encoded = metadata?.[effectErrorKey];
  if (encoded === undefined) return undefined;
  return Result.getOrUndefined(Schema.decodeUnknownResult(failureJson(failure))(encoded));
}

/** {@link decodeTerminalErrorMetadata} of a call's failure; undefined unless a TerminalError. */
function decodeTerminalError<E>(failure: unknown, schema: FailureSchema<E>): E | undefined {
  return failure instanceof restate.TerminalError
    ? decodeTerminalErrorMetadata(failure.metadata, schema)
    : undefined;
}

/**
 * A journaled Restate operation: a step or a call. Its command is issued when it is created.
 * `yield*` it in an Effect for its value, or its declared failure; a defect or cancellation dies.
 */
export class RestateCall<A, E> {
  constructor(
    /** The outcome; rejects for a defect, a cancellation or the end of the attempt. */
    private readonly outcome: restate.RestatePromise<Result.Result<A, E>>,
  ) {}

  /** The call as an Effect. */
  get effect(): Effect.Effect<A, E> {
    return awaitRestate(this.outcome).pipe(
      Effect.flatMap((result) =>
        Result.isSuccess(result) ? Effect.succeed(result.success) : Effect.fail(result.failure),
      ),
    );
  }

  [Symbol.iterator]() {
    return this.effect[Symbol.iterator]();
  }

  /** The outcome mapped for {@link raceRestate}; a defect or cancellation rejects. */
  settled<B>(f: (result: Result.Result<A, E>) => B): restate.RestatePromise<B> {
    return this.outcome.map((result, defect) => {
      if (defect !== undefined) throw defect;
      // SAFETY: Restate omits the failure only for a successful promise, with its value.
      return f(result as Result.Result<A, E>);
    });
  }
}

/**
 * Waits for a journaled Restate operation, including state reads and clock reads that expose
 * ordinary Promises rather than RestatePromises. A rejection dies and is rethrown unchanged.
 */
export function awaitRestate<T>(promise: PromiseLike<T>): Effect.Effect<T> {
  return Effect.callback<T>((resume) => {
    promise.then(
      (value) => resume(Effect.succeed(value)),
      (error: unknown) => resume(Effect.die(error)),
    );
  });
}

/** The first of several outcomes to settle, in an order Restate journals for replay. */
export function raceRestate<T>(
  promises: ReadonlyArray<restate.RestatePromise<T>>,
): Effect.Effect<T> {
  return awaitRestate(restate.RestatePromise.race(promises));
}

/** Every call's value or declared failure, once all settled; a defect or cancellation dies. */
export function settleAll<A, E>(
  calls: ReadonlyArray<RestateCall<A, E>>,
): Effect.Effect<Array<Result.Result<A, E>>> {
  return awaitRestate(restate.RestatePromise.all(calls.map((call) => call.settled((r) => r))));
}

/** A RestateCall of a promise that fails with a declared Effect error as a typed TerminalError. */
function typedCall<A, E>(
  promise: restate.RestatePromise<A>,
  failure: FailureSchema<E>,
): RestateCall<A, E> {
  return new RestateCall(
    promise.map((value, error) => {
      // SAFETY: Restate omits the error only for a successful call, with its value.
      if (error === undefined) return Result.succeed(value as A);
      const declared = decodeTerminalError(error, failure);
      if (declared === undefined) throw error;
      return Result.fail(declared);
    }),
  );
}

/** How a step treats its declared failures: their schema, which are retryable, and retries. */
interface StepOptions<E> extends Omit<restate.RunOptions<unknown>, "serde"> {
  failure: FailureSchema<E>;
  isRetryable: (error: E) => boolean;
}

/**
 * Journals an Effect with ctx.run. A declared failure fails the step with a typed TerminalError;
 * a retryable one is retried with Restate's run options first, and after the last attempt becomes
 * the same typed TerminalError. Defects and local interruption fail it with an untyped
 * TerminalError. Attempt completion interrupts execution. With several failures in a Cause, the
 * first typed failure counts; defects and interruption take precedence.
 */
export function runStep<A, E extends Error>(
  ctx: restate.Context,
  name: string,
  operation: Effect.Effect<A, E>,
  { failure, isRetryable, ...runOptions }: StepOptions<E>,
): RestateCall<A, E> {
  const encode = Schema.encodeSync(failureJson(failure));
  const decode = Schema.decodeUnknownResult(failureJson(failure));
  const run = ctx
    .run(
      name,
      async () => {
        const signal = ctx.request().attemptCompletedSignal;
        if (signal.aborted) throw new Error("Restate attempt ended before Effect execution");
        const exit = await Effect.runPromiseExit(operation, { signal });
        if (signal.aborted) throw new Error("Restate attempt ended during Effect execution");
        if (Exit.isSuccess(exit)) return exit.value;
        const failed = exit.cause.reasons.find(Cause.isFailReason);
        if (
          failed &&
          !exit.cause.reasons.some(Cause.isDieReason) &&
          !exit.cause.reasons.some(Cause.isInterruptReason)
        ) {
          // Restate keeps only a retryable error's message: it carries the encoded error.
          if (isRetryable(failed.error)) throw new Error(encode(failed.error));
          throw typedTerminalError(failed.error, failure);
        }
        ctx.console.error("Restate Effect stopped", {
          step: name,
          invocationId: ctx.request().id,
          reasons: exit.cause.reasons.map((reason) => reason._tag),
        });
        throw new restate.TerminalError("Effect stopped because of an internal error.");
      },
      runOptions,
    )
    .map((value, error) => {
      // SAFETY: Restate omits the error only for a successful step, with its value.
      if (error === undefined) return value as A;
      if (error.metadata?.[effectErrorKey] !== undefined) throw error;
      // Retries exhausted: Restate's TerminalError has the last attempt's message only.
      const exhausted = decode(error.message);
      if (Result.isSuccess(exhausted)) throw typedTerminalError(exhausted.success, failure);
      throw error;
    });
  return typedCall(run, failure);
}

/** Whether a Cause only reflects the end of the attempt: interruption or Restate suspension. */
export function isAttemptEnd(cause: Cause.Cause<unknown>): boolean {
  return (
    Cause.hasInterruptsOnly(cause) ||
    cause.reasons.some(
      (reason) => Cause.isDieReason(reason) && restate.internal.isSuspendedError(reason.defect),
    )
  );
}

/**
 * Runs a named handler body, including synchronous defects. Declared failures become typed
 * TerminalErrors; existing TerminalErrors and suspensions pass through unchanged. Other defects
 * become untyped TerminalErrors. The end of the attempt interrupts the body.
 */
function effectHandlerBody<C extends restate.Context, I, A, E extends Error, R>(
  body: (ctx: C, input: I) => Effect.Effect<A, E, R> | Effect.fn.Return<A, E, R>,
  failure: FailureSchema<E>,
  services: Context.Context<R>,
): (ctx: C, input: I) => Promise<A> {
  return async (ctx, input) => {
    const { service, handler } = ctx.request().target;
    const operation = Effect.fn(`${service}.${handler}`)(function* () {
      return yield* body(ctx, input);
    })();
    const signal = ctx.request().attemptCompletedSignal;
    const exit = await Effect.runPromiseExitWith(services)(operation, { signal });
    if (Exit.isSuccess(exit)) return exit.value;
    const { reasons } = exit.cause;
    const passThrough = reasons.find(
      (reason) =>
        Cause.isDieReason(reason) &&
        (reason.defect instanceof restate.TerminalError ||
          restate.internal.isSuspendedError(reason.defect)),
    );
    if (passThrough && Cause.isDieReason(passThrough)) throw passThrough.defect;
    if (signal.aborted) throw new Error("Restate attempt ended during handler execution");
    const failed = reasons.find(Cause.isFailReason);
    if (failed && !reasons.some(Cause.isDieReason) && !reasons.some(Cause.isInterruptReason)) {
      throw typedTerminalError(failed.error, failure);
    }
    ctx.console.error("Restate handler stopped", {
      invocationId: ctx.request().id,
      reasons: reasons.map((reason) => reason._tag),
    });
    throw new restate.TerminalError("Handler stopped because of an internal error.");
  };
}

/** A Restate handler with its declared Effect failures and context capabilities. */
export interface TypedHandler<I, A, E, C extends restate.Context = restate.Context, R = never> {
  /** Bind the process startup capabilities before endpoint registration. */
  readonly bind: (services: Context.Context<R>) => (ctx: C, input: I) => Promise<A>;
  /** The expected failures it throws as typed TerminalErrors. */
  readonly failure: FailureSchema<E>;
}

/**
 * A service handler whose body is an Effect or generator, with context and input inferred.
 * Adds a span named after the service and handler. Declared failures become typed TerminalErrors.
 */
export function typedHandler<
  I,
  A,
  E extends Error,
  Y extends Effect.Effect<unknown, NoInfer<E>, unknown>,
>(
  options: { input: z.ZodType<I>; failure: FailureSchema<E> },
  body: (ctx: restate.Context, input: NoInfer<I>) => Generator<Y, A, unknown>,
): TypedHandler<I, A, E, restate.Context, Effect.Services<Y>>;
export function typedHandler<I, A, E extends Error, R = never>(
  options: { input: z.ZodType<I>; failure: FailureSchema<E> },
  body: (ctx: restate.Context, input: NoInfer<I>) => Effect.Effect<A, NoInfer<E>, R>,
): TypedHandler<I, A, E, restate.Context, R>;
export function typedHandler<I, A, E extends Error, R = never>(
  { input, failure }: { input: z.ZodType<I>; failure: FailureSchema<E> },
  body: (
    ctx: restate.Context,
    input: NoInfer<I>,
  ) => Effect.Effect<A, NoInfer<E>, R> | Effect.fn.Return<A, NoInfer<E>, R>,
): TypedHandler<I, A, E, restate.Context, R> {
  return {
    bind: (services) =>
      restate.handlers.handler(
        { input: restate.serde.schema(input) },
        effectHandlerBody(body, failure, services),
      ),
    failure,
  };
}

/** A workflow's run handler with its keyed workflow context and declared Effect failures. */
export function typedWorkflowHandler<
  I,
  A,
  E extends Error,
  Y extends Effect.Effect<unknown, NoInfer<E>, unknown>,
>(
  options: { input: z.ZodType<I>; failure: FailureSchema<E> },
  body: (ctx: restate.WorkflowContext, input: NoInfer<I>) => Generator<Y, A, unknown>,
): TypedHandler<I, A, E, restate.WorkflowContext, Effect.Services<Y>>;
export function typedWorkflowHandler<I, A, E extends Error, R = never>(
  options: { input: z.ZodType<I>; failure: FailureSchema<E> },
  body: (ctx: restate.WorkflowContext, input: NoInfer<I>) => Effect.Effect<A, NoInfer<E>, R>,
): TypedHandler<I, A, E, restate.WorkflowContext, R>;
export function typedWorkflowHandler<I, A, E extends Error, R = never>(
  { input, failure }: { input: z.ZodType<I>; failure: FailureSchema<E> },
  body: (
    ctx: restate.WorkflowContext,
    input: NoInfer<I>,
  ) => Effect.Effect<A, NoInfer<E>, R> | Effect.fn.Return<A, NoInfer<E>, R>,
): TypedHandler<I, A, E, restate.WorkflowContext, R> {
  return {
    bind: (services) =>
      restate.handlers.workflow.workflow(
        { input: restate.serde.schema(input) },
        effectHandlerBody(body, failure, services),
      ),
    failure,
  };
}

/** A keyed workflow with its native client identity and startup dependency binding. */
export interface TypedWorkflow<Name extends string, I, A, R> {
  readonly definition: restate.WorkflowDefinition<
    Name,
    { run: restate.RemoveVoidArgument<(ctx: restate.WorkflowContext, input: I) => Promise<A>> }
  >;
  /** Bind startup capabilities before registering the workflow with the endpoint. */
  readonly bind: (services: Context.Context<R>) => TypedWorkflow<Name, I, A, R>["definition"];
}

/** A keyed workflow; register bind(services), and use definition for native workflow clients. */
export function typedWorkflow<const Name extends string, I, A, E, R>(
  name: Name,
  handlers: { run: TypedHandler<I, A, E, restate.WorkflowContext, R> },
  options?: restate.WorkflowOptions,
): TypedWorkflow<Name, I, A, R> {
  const definition: TypedWorkflow<Name, I, A, R>["definition"] = { name };
  return {
    definition,
    /** Register the workflow using the process-owned startup capabilities. */
    bind(services: Context.Context<R>): typeof definition {
      return restate.workflow({
        name,
        handlers: { run: handlers.run.bind(services) },
        ...(options && { options }),
      });
    },
  };
}

/** Builds one object handler mode without widening the context available to its body. */
function objectHandlerFor<C extends restate.ObjectSharedContext>(
  wrap: <A, I>(
    options: restate.ObjectHandlerOpts<I, A>,
    body: (ctx: C, input: I) => Promise<A>,
  ) => (ctx: C, input: I) => Promise<A>,
) {
  function create<A, E extends Error, Y extends Effect.Effect<unknown, NoInfer<E>, unknown>>(
    options: { input?: never; failure: FailureSchema<E>; ingressPrivate?: boolean },
    body: (ctx: C, input: void) => Generator<Y, A, unknown>,
  ): TypedHandler<void, A, E, C, Effect.Services<Y>>;
  function create<I, A, E extends Error, Y extends Effect.Effect<unknown, NoInfer<E>, unknown>>(
    options: { input: z.ZodType<I>; failure: FailureSchema<E>; ingressPrivate?: boolean },
    body: (ctx: C, input: NoInfer<I>) => Generator<Y, A, unknown>,
  ): TypedHandler<I, A, E, C, Effect.Services<Y>>;
  function create<A, E extends Error, R = never>(
    options: { input?: never; failure: FailureSchema<E>; ingressPrivate?: boolean },
    body: (ctx: C, input: void) => Effect.Effect<A, NoInfer<E>, R>,
  ): TypedHandler<void, A, E, C, R>;
  function create<I, A, E extends Error, R = never>(
    options: { input: z.ZodType<I>; failure: FailureSchema<E>; ingressPrivate?: boolean },
    body: (ctx: C, input: NoInfer<I>) => Effect.Effect<A, NoInfer<E>, R>,
  ): TypedHandler<I, A, E, C, R>;
  function create<I, A, E extends Error, R = never>(
    {
      input,
      failure,
      ...options
    }: { input?: z.ZodType<I>; failure: FailureSchema<E>; ingressPrivate?: boolean },
    body: (
      ctx: C,
      input: NoInfer<I>,
    ) => Effect.Effect<A, NoInfer<E>, R> | Effect.fn.Return<A, NoInfer<E>, R>,
  ): TypedHandler<I, A, E, C, R> {
    return {
      bind: (services) =>
        wrap(
          { ...options, ...(input && { input: restate.serde.schema(input) }) },
          effectHandlerBody(body, failure, services),
        ),
      failure,
    };
  }
  return create;
}

/**
 * Effect or generator bodies for virtual objects. Exclusive handlers can write state; shared
 * handlers can only read. Omit `input` for a no-argument handler; use `Schema.Never` for no failures.
 */
export const typedObjectHandler = {
  exclusive: objectHandlerFor<restate.ObjectContext>(restate.handlers.object.exclusive),
  shared: objectHandlerFor<restate.ObjectSharedContext>(restate.handlers.object.shared),
};

// oxlint-disable-next-line typescript/no-explicit-any -- handler input types vary per handler.
type AnyTypedHandler<C extends restate.Context = restate.Context> = TypedHandler<
  any,
  any,
  any,
  C,
  any
>;

type HandlerServices<H> = {
  [K in keyof H]: H[K] extends TypedHandler<infer _I, infer _A, infer _E, infer _C, infer R>
    ? R
    : never;
}[keyof H];

/** A typed service or keyed virtual object's calls from another handler. */
export type TypedRestateClient<H extends Record<string, AnyTypedHandler<never>>> = {
  [K in keyof H]: H[K] extends TypedHandler<infer I, infer A, infer E, infer _C, infer _R>
    ? (input: I) => RestateCall<A, E>
    : never;
};

/** Decodes a service/object client's failures using each callee's own schema. */
function typedClient<H extends Record<string, AnyTypedHandler<never>>>(
  handlers: H,
  client: unknown,
): TypedRestateClient<H> {
  // SAFETY: callers pass the SDK proxy for this exact handler map, with one method per handler.
  const calls = client as Record<string, (input: unknown) => restate.RestatePromise<unknown>>;
  // SAFETY: one typed call per handler, with the handler's declared failure schema.
  return Object.fromEntries(
    Object.entries(handlers).map(([key, { failure }]) => [
      key,
      (input: unknown) => typedCall(calls[key]!(input), failure),
    ]),
  ) as TypedRestateClient<H>;
}

/** An ambiguous ingress HTTP failure; its private evidence must not reach responses or logs. */
export class RestateIngressError extends Data.TaggedError("RestateIngressError")<{
  readonly service: string;
  readonly handler: string;
  readonly status: number;
  readonly cause: Redacted.Redacted<unknown>;
}> {
  override get message() {
    return "Restate ingress request failed";
  }
}

/**
 * Lazy request/reply Effects retaining SDK inputs and options. Only declared and HTTP failures
 * enter the typed error channel; other SDK rejections remain defects.
 */
export type TypedIngressClient<H extends Record<string, AnyTypedHandler<never>>> = {
  [K in keyof H]: H[K] extends TypedHandler<infer I, infer A, infer E, infer _C, infer _R>
    ? (
        ...args: [I] extends [void]
          ? [opts?: ingressSdk.Opts<unknown, A>]
          : [input: I, opts?: ingressSdk.Opts<I, A>]
      ) => Effect.Effect<A, E | RestateIngressError>
    : never;
};

/** Only the declared failure metadata is interpreted; the SDK does not retain provenance. */
const ingressErrorBodySchema = Schema.fromJsonString(
  Schema.Struct({
    metadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  }),
);

/** Keeps ordinary ingress requests separate from journaled Restate calls. */
function typedIngressClient<H extends Record<string, AnyTypedHandler<never>>>(
  name: string,
  handlers: H,
  client: unknown,
): TypedIngressClient<H> {
  // SAFETY: the SDK proxy was constructed from this exact handler map.
  const calls = client as Record<string, (...args: unknown[]) => PromiseLike<unknown>>;
  // SAFETY: every method forwards its original SDK arguments and uses its own failure schema.
  return Object.fromEntries(
    Object.entries(handlers).map(([key, { failure }]) => [
      key,
      (...args: unknown[]) =>
        Effect.callback<unknown, H[typeof key]["failure"]["Type"] | RestateIngressError>(
          (resume) => {
            const call = calls[key];
            if (!call) return resume(Effect.die(new Error("Restate ingress handler missing")));
            call(...args).then(
              (value) => resume(Effect.succeed(value)),
              (error: unknown) => {
                resume(
                  Effect.suspend(() => {
                    // Keep other SDK errors as defects: this client only adds typed handling for declared failures and HTTP errors.
                    if (!(error instanceof ingressSdk.HttpCallError)) return Effect.die(error);
                    const body = Schema.decodeUnknownResult(ingressErrorBodySchema)(
                      error.responseText,
                    );
                    const declared = Result.isSuccess(body)
                      ? decodeTerminalErrorMetadata(body.success.metadata, failure)
                      : undefined;
                    return Effect.fail(
                      declared ??
                        new RestateIngressError({
                          service: name,
                          handler: key,
                          status: error.status,
                          cause: Redacted.make(error),
                        }),
                    );
                  }),
                );
              },
            );
          },
        ),
    ]),
  ) as unknown as TypedIngressClient<H>;
}

/**
 * A Restate service whose handlers declare their expected failures. `bind(services)` is registered
 * with the endpoint; `definition` is only the client identity; `client(ctx)` calls it from another handler, each call a {@link RestateCall};
 * `ingressClient(ingress)` makes lazy external request/reply Effects using the same declarations.
 */
export function typedService<const Name extends string, H extends Record<string, AnyTypedHandler>>(
  name: Name,
  handlers: H,
  options?: Parameters<typeof restate.service>[0]["options"],
) {
  const definition: restate.ServiceDefinition<
    Name,
    { [K in keyof H]: restate.RemoveVoidArgument<ReturnType<H[K]["bind"]>> }
  > = { name };
  // SAFETY: every key retains the failure schema of the corresponding handler.
  const failures = Object.fromEntries(
    Object.entries(handlers).map(([key, { failure }]) => [key, failure]),
  ) as { [K in keyof H]: H[K]["failure"] };
  return {
    definition,
    failures,
    /** Register handlers using the process-owned startup capabilities. */
    bind(services: Context.Context<HandlerServices<H>>): typeof definition {
      // SAFETY: the map preserves every handler's SDK wrapper and its input/result types.
      return restate.service({
        name,
        handlers: Object.fromEntries(
          Object.entries(handlers).map(([key, handler]) => [key, handler.bind(services)]),
        ) as never,
        ...(options && { options }),
      }) as unknown as typeof definition;
    },
    ingressClient(ingress: ingressSdk.Ingress): TypedIngressClient<H> {
      // SAFETY: definition contains exactly these service handlers.
      return typedIngressClient(name, handlers, ingress.serviceClient(definition as never));
    },
    client(ctx: restate.Context): TypedRestateClient<H> {
      // SAFETY: definition contains exactly the handlers supplied above.
      return typedClient(handlers, ctx.serviceClient(definition as never));
    },
  };
}

/**
 * A keyed Restate virtual object retaining exclusive/shared handler access. Register `bind(services)`;
 * call `client(ctx, key)` for journaled calls or `ingressClient(ingress, key)` for lazy external
 * Effects. Native asynchronous sends still use `definition` and do not expose eventual failures.
 */
export function typedObject<
  const Name extends string,
  H extends Record<string, AnyTypedHandler<restate.ObjectContext>>,
>(name: Name, handlers: H, options?: restate.ObjectOptions) {
  const definition: restate.VirtualObjectDefinition<
    Name,
    { [K in keyof H]: restate.RemoveVoidArgument<ReturnType<H[K]["bind"]>> }
  > = { name };
  // SAFETY: every key retains the failure schema of the corresponding object handler.
  const failures = Object.fromEntries(
    Object.entries(handlers).map(([key, { failure }]) => [key, failure]),
  ) as { [K in keyof H]: H[K]["failure"] };
  return {
    definition,
    failures,
    /** Register handlers using the process-owned startup capabilities. */
    bind(services: Context.Context<HandlerServices<H>>): typeof definition {
      // SAFETY: the map preserves every handler's SDK wrapper and its input/result types.
      return restate.object({
        name,
        handlers: Object.fromEntries(
          Object.entries(handlers).map(([key, handler]) => [key, handler.bind(services)]),
        ) as never,
        ...(options && { options }),
      }) as unknown as typeof definition;
    },
    ingressClient(ingress: ingressSdk.Ingress, key: string): TypedIngressClient<H> {
      // SAFETY: definition contains exactly these object handlers.
      return typedIngressClient(name, handlers, ingress.objectClient(definition as never, key));
    },
    client(ctx: restate.Context, key: string): TypedRestateClient<H> {
      // SAFETY: definition contains exactly the object handlers supplied above.
      return typedClient(handlers, ctx.objectClient(definition as never, key));
    },
  };
}
