/**
 * Side-effect-free catalog of domain events: every event type the event bus carries and the
 * payload it delivers to subscribers.
 * @packageDocumentation
 */
import { z } from "zod";

/** Payload of `job-crawled`: a user crawled a job, and it was saved to the jobs table. */
export const jobCrawledPayloadSchema = z.object({
  jobId: z.string().min(1),
  /** The user whose crawler crawled the job. */
  userId: z.string().min(1),
});

/** Payload of `job-crawled`. */
export type JobCrawledPayload = z.infer<typeof jobCrawledPayloadSchema>;

/** One domain event: its type and the payload subscribers receive. */
export const domainEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("job-crawled"), payload: jobCrawledPayloadSchema }),
]);

/** One domain event, as published. */
export type DomainEvent = z.infer<typeof domainEventSchema>;

/** Payload of each domain event type. */
export type DomainEventPayloads = { [E in DomainEvent as E["type"]]: E["payload"] };

/** Name of a domain event, e.g. "job-crawled". */
export type DomainEventType = keyof DomainEventPayloads;
