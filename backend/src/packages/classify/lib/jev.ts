import { typeSafeAi } from "@ai-sdk/typesafe-ai";
import {
  type Experimental_DecisionQuestion,
  type Experimental_DecisionResult,
  type Experimental_DecisionState,
  experimental_decide,
} from "ai";
import { Effect } from "effect";

import { type ModelError, modelFailure } from "#lib/llm";

import type { ClassifierId } from "../schema";

/**
 * Asks Jev the questions about the state, once: no SDK retries, callers own retrying. Times out
 * after 60 seconds, aborting the request.
 */
export function decideWithJev<const Q extends Record<string, Experimental_DecisionQuestion>>(
  classifier: ClassifierId,
  state: Experimental_DecisionState,
  questions: Q,
): Effect.Effect<Experimental_DecisionResult<Q>, ModelError> {
  return Effect.tryPromise({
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
}
