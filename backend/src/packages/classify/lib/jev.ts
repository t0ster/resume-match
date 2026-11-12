import { createTypeSafeAi } from "@ai-sdk/typesafe-ai";
import {
  type Experimental_DecisionQuestion,
  type Experimental_DecisionState,
  experimental_decide,
} from "ai";
import { Effect, Redacted } from "effect";

import { settings } from "#lib/config";
import { callModel } from "#lib/llm/ai-sdk";
import { modelFetch } from "#lib/llm/transport";

import type { ClassifierId } from "../schema";

/** TypeSafe provider with the configured key, so no key is read at call time. */
const typeSafeAi = createTypeSafeAi({
  apiKey: Redacted.value(settings.typesafeAiApiKey),
  fetch: modelFetch,
});

/**
 * Asks Jev the questions about the state.
 */
export const decideWithJev = Effect.fn("decideWithJev")(function* <
  const Q extends Record<string, Experimental_DecisionQuestion>,
>(classifier: ClassifierId, state: Experimental_DecisionState, questions: Q) {
  yield* Effect.annotateCurrentSpan({ classifier, model: "jev-latest" });
  return yield* callModel(`classify:${classifier}`, (options) =>
    experimental_decide({
      ...options,
      model: typeSafeAi.decisionModel("jev-latest"),
      state,
      questions,
    }),
  );
});
