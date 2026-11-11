/** The LLM gateway as a shared resource. */
import { Restate } from "@t0ster/restate-effect";

/**
 * Caps concurrent gateway-heavy Restate steps across all invocations. The 30-minute lease, which
 * reclaims a killed holder's permit, outlasts a step's usual hold: a few model calls.
 */
export const gatewaySemaphore = Restate.Semaphore.make(
  "resume-match-llm-gateway",
  4,
  {
    lease: "30 minutes",
  },
);
