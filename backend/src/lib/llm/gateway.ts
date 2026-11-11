/** The LLM gateway as a shared resource. */
import { Restate } from "@t0ster/restate-effect";

/**
 * Caps concurrent gateway-heavy Restate steps across all invocations. The lease outlasts a step's
 * longest hold: three attempts of a five-minute call.
 */
export const gatewaySemaphore = Restate.Semaphore.make("resume-match-llm-gateway", 4, {
  lease: "30 minutes",
});
