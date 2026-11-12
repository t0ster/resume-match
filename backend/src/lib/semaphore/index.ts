/**
 * Durable semaphores: at most `permits` invocations hold a permit at once, across every handler,
 * process and restart, such as callers of an API with a concurrency limit. A semaphore is a
 * description; its permits live in the Restate object `resume-match.Semaphores` (see `object.ts`),
 * which `Semaphores.layer` registers once. Moved from `@t0ster/restate-effect/semaphore` 0.8.0.
 */
import { Restate } from "@t0ster/restate-effect";
import { Context, Duration, Effect, Layer, Schema } from "effect";

import { type Limits, objectLayer, objectName, semaphoresClient } from "./object";

declare const registeredId: unique symbol;
/**
 * Proof that the endpoint serves the semaphore `K`: `withPermit` requires it, so a semaphore not
 * given to `Semaphores.layer` is a type error.
 */
export interface Registered<K extends string> {
  readonly [registeredId]: (key: K) => K;
}
type RegisteredOf<S extends Semaphore> = S extends Semaphore<infer K> ? Registered<K> : never;

const registeredKey = (name: string) =>
  Context.Service<Registered<any>, string>(`#lib/semaphore/Registered/${name}`);

/** A durable counting semaphore. Make one with `make`; use it with `withPermit`. */
export interface Semaphore<K extends string = string> {
  /** Every semaphore with this name shares its permits. */
  readonly name: K;
  /** How many invocations hold a permit at once, at most. */
  readonly permits: number;
  /** How long a holder keeps its permit, at most: then the semaphore reclaims it. */
  readonly lease: Duration.Duration;
}

/**
 * Describes a semaphore. Its limits apply where it is given to `Semaphores.layer`: the object owns
 * them, so changing them is safe on a live server. A raise frees slots at the object's next
 * operation; a cut does not revoke current holders.
 *
 * `lease` (default 15 minutes) bounds how long a holder keeps its permit, so a killed holder,
 * which never releases it, frees it eventually. A holder still running when its lease passes
 * loses the permit without being told, so set it above the longest hold, retries and suspensions
 * included.
 */
export const make = <const K extends string>(
  name: K,
  permits: number,
  options?: { readonly lease?: Duration.Input },
): Semaphore<K> => {
  if (!name) throw new Error("A semaphore needs a nonempty name");
  if (!Number.isSafeInteger(permits) || permits < 1)
    throw new Error(`Semaphore ${name}: permits must be a positive integer, got ${permits}`);
  const lease = Duration.fromInputUnsafe(options?.lease ?? "15 minutes");
  if (!Duration.isFinite(lease) || !Duration.isPositive(lease))
    throw new Error(`Semaphore ${name}: the lease must be positive and finite`);
  return Object.freeze({ name, permits, lease });
};

/** The object that keeps the semaphores' permits; register `Semaphores.layer(...)` once. */
export const Semaphores = {
  name: objectName,
  /**
   * Implements the object for these semaphores, with their limits, and provides `Registered` for
   * each. Provide it to the implementation Layers whose handlers use `withPermit`.
   */
  layer: <const S extends ReadonlyArray<Semaphore>>(
    ...semaphores: S
  ): Layer.Layer<RegisteredOf<S[number]>, never, Restate.Endpoint> => {
    const limits = new Map<string, Limits>();
    for (const semaphore of semaphores) {
      const lease = Math.ceil(Duration.toMillis(semaphore.lease));
      const known = limits.get(semaphore.name);
      if (known !== undefined && (known.permits !== semaphore.permits || known.lease !== lease))
        throw new Error(`Semaphore ${semaphore.name} is given twice, with different limits`);
      limits.set(semaphore.name, { permits: semaphore.permits, lease });
    }
    const proof = Layer.succeedContext(
      [...limits.keys()].reduce(
        (context, key) => Context.add(context, registeredKey(key), key),
        Context.empty() as Context.Context<any>,
      ),
    );
    return Layer.merge(objectLayer(limits), proof) as Layer.Layer<any, never, Restate.Endpoint>;
  },
};

/** The semaphores whose permit the current fiber runs under, so that a nested `withPermit` runs under it. */
const Held = Context.Reference<ReadonlySet<string>>("#lib/semaphore/Held", {
  defaultValue: () => new Set(),
});

const permit = <A, E, R>(self: Semaphore, effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    yield* registeredKey(self.name);
    // Recorded: the durable cleanup key below, as in restate-effect 0.8.0.
    const id = `${objectName}/${self.name}`;
    const held = yield* Held;
    if (held.has(id)) return yield* effect;
    const semaphore = semaphoresClient.key(self.name);
    const holder = yield* Restate.currentInvocationId;
    const acquire = Effect.gen(function* () {
      const granted = yield* Restate.awakeable(Schema.Void);
      // One way, without awaiting the send's invocation ID.
      yield* Restate.fork(semaphore.acquire({ holder, awakeable: granted.id }, { discard: true }));
      yield* granted.promise;
    });
    // Not awaited, so it works after Effect.timeout interrupted a durable operation that is still pending.
    const release = Restate.fork(semaphore.release({ holder }, { discard: true })).pipe(
      // A release that cannot be sent leaves the permit held until the lease passes: never silently.
      Effect.tapCause((cause) =>
        Effect.logError(`Semaphore ${self.name}: could not release the permit`, cause),
      ),
    );
    // The key: after a caught defect, the deferred release goes before the next acquire of this semaphore.
    return yield* Effect.andThen(
      acquire,
      Effect.provideService(effect, Held, new Set([...held, id])),
    ).pipe(Restate.ensuring(release, { key: `semaphore:${id}` }));
  });

/**
 * Runs `effect` holding one permit, inside a handler of an implementation Layer provided
 * `Semaphores.layer(semaphore, …)`, which the types require: waits for a permit durably, first in,
 * first out (a waiting invocation suspends, holding nothing), runs `effect`, then releases the
 * permit when it succeeds, fails for good, is cancelled or interrupted, also while still waiting;
 * after a caught defect, when the handler ends or at the next `withPermit` of this semaphore. Not
 * when only an attempt ends: the invocation is the holder, so its retries and replays keep the
 * permit, and a nested `withPermit` of the same semaphore runs under it. A killed invocation keeps
 * its permit until the lease passes (see `make`).
 *
 * Do not bound it with `Effect.timeout` or `Effect.race`: race the durable operation inside it
 * against `Restate.sleep` with `Restate.raceAll` instead.
 */
export const withPermit =
  <S extends Semaphore>(self: S) =>
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R | Restate.Invocation | RegisteredOf<S>> =>
    permit(self, effect) as Effect.Effect<A, E, R | Restate.Invocation | RegisteredOf<S>>;
