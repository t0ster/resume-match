import { createTypeSafeAi } from "@ai-sdk/typesafe-ai";
import {
  type Experimental_DecisionQuestion,
  type Experimental_DecisionResult,
  type Experimental_DecisionState,
  experimental_decide,
} from "ai";
import { Effect, Redacted } from "effect";

import { type ModelError, modelFailure } from "#lib/llm";
import { settings } from "#lib/settings";

import type { ClassifierId } from "../schema";

/** TypeSafe provider with the configured key, so no key is read at call time. */
const typeSafeAi = createTypeSafeAi({ apiKey: Redacted.value(settings.typesafeAiApiKey) });

/**
 * Asks Jev the questions about the state, once: no SDK retries, callers own retrying. Times out
 * after 60 seconds, aborting the request.
 */
export const decideWithJev = Effect.fn("decideWithJev")(function* <
  const Q extends Record<string, Experimental_DecisionQuestion>,
>(
  classifier: ClassifierId,
  state: Experimental_DecisionState,
  questions: Q,
): Effect.fn.Return<Experimental_DecisionResult<Q>, ModelError> {
  yield* Effect.annotateCurrentSpan({ classifier, model: "jev-latest" });
  return yield* Effect.tryPromise({
    try: (signal) =>
      experimental_decide({
        model: typeSafeAi.decisionModel("jev-latest"),
        state,
        questions,
        maxRetries: 0,
        abortSignal: signal,
      }),
    catch: (cause) => cause,
  }).pipe(Effect.timeout("60 seconds"), Effect.catch(modelFailure(`classify:${classifier}`)));
});
