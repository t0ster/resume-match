/** The LLM gateway as a shared resource. */
import { Semaphore } from "@t0ster/restate-effect/semaphore";

import { Semaphores } from "../semaphores";

/**
 * Caps concurrent gateway-heavy Restate steps across all invocations. The 45-minute lease, which
 * reclaims a killed holder's permit, outlasts a step's usual hold: three attempts at Restate's
 * default attempt ceiling of about 11 minutes.
 */
export const gatewaySemaphore = Semaphore.make(Semaphores, "llm-gateway", 4, {
  lease: "45 minutes",
});
