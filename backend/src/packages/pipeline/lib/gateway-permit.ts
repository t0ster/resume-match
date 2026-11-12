/** The LLM gateway as a shared resource of pipeline's model steps. */
import { Semaphore } from "@t0ster/restate-effect/semaphore";

import { Semaphores } from "#lib/semaphores";

/**
 * Caps concurrent gateway-heavy Restate steps (`structure-job`, `assess-criterions`) across all
 * invocations. Each holder gets at most three attempts, about 33 minutes at Restate's default
 * attempt ceiling of about 11 minutes (1-minute inactivity plus 10-minute abort timeout); the
 * 45-minute lease, which reclaims a killed holder's permit, outlasts them. Attempts Restate aborts
 * (a call busy past that ceiling) count only toward the invocation's three attempts; after them it
 * pauses, keeping its permit until the lease runs out while its caller waits.
 */
export const gatewaySemaphore = Semaphore.make(Semaphores, "llm-gateway", 16, {
  lease: "45 minutes",
});
