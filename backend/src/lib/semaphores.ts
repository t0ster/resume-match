/**
 * The Restate object that keeps the app's semaphores (`Semaphore` from
 * `@t0ster/restate-effect/semaphore`); register `.layer` once.
 */
import { Semaphore } from "@t0ster/restate-effect/semaphore";

export const Semaphores = Semaphore.service("resume-match.Semaphores");
