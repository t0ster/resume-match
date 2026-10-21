/**
 * Event bus on Restate: publishers emit domain events without knowing who handles them; the
 * `EventBus` service delivers each event to every subscriber of its type.
 *
 * Subscriptions are code: each subscriber package exports its {@link EventSubscriptions} next to
 * its handlers, and the bus is created with all of them where Restate services are served (see
 * {@link createEventBus}). Publishing and each delivery are durable one-way sends: every subscriber
 * runs at least once per event, so subscribers must be idempotent. No event log is kept; a new
 * subscriber does not receive past events.
 *
 * @packageDocumentation
 */
import * as restate from "@restatedev/restate-sdk";

import {
  type DomainEvent,
  type DomainEventPayloads,
  type DomainEventType,
  domainEventSchema,
} from "./schema";

export type { DomainEvent, DomainEventType, JobCrawledPayload } from "./schema";
export { jobCrawledPayloadSchema } from "./schema";

const eventBusServiceName = "EventBus";

/** Handlers of the `EventBus` service, for typed sends by name. */
interface EventBusHandlers {
  publish: (ctx: restate.Context, event: DomainEvent) => Promise<void>;
}

/**
 * Delivers one event payload to one subscriber. Must only send to a Restate handler, e.g.
 * `(ctx, payload) => ctx.serviceSendClient(service).onJobCrawled(payload)`: it runs inside the
 * bus's journaled handler and replays on retry.
 */
export type EventSubscriber<T extends DomainEventType> = (
  ctx: restate.Context,
  payload: DomainEventPayloads[T],
) => void;

/**
 * One subscriber package's event subscriptions: its subscribers by domain event type, e.g.
 * `{ "job-crawled": [(ctx, payload) => ctx.serviceSendClient(service).onJobCrawled(payload)] }`.
 */
export type EventSubscriptions = {
  readonly [T in DomainEventType]?: readonly EventSubscriber<T>[];
};

/** Calls every subscriber of the event's type with its payload, in subscription order. */
function deliverDomainEvent<T extends DomainEventType>(
  ctx: restate.Context,
  subscriptions: readonly EventSubscriptions[],
  event: { type: T; payload: DomainEventPayloads[T] },
): void {
  for (const packageSubscriptions of subscriptions) {
    for (const subscriber of packageSubscriptions[event.type] ?? []) subscriber(ctx, event.payload);
  }
}

/**
 * The `EventBus` Restate service, delivering each published event to the subscribers of every
 * given subscriber package. Reachable only from other Restate services: publish with
 * {@link publishDomainEvent}.
 */
export function createEventBus(subscriptions: readonly EventSubscriptions[]) {
  return restate.service({
    name: eventBusServiceName,
    handlers: {
      publish: restate.handlers.handler(
        { input: restate.serde.schema(domainEventSchema) },
        async (ctx: restate.Context, event): Promise<void> => {
          deliverDomainEvent(ctx, subscriptions, event);
        },
      ),
    },
    options: { ingressPrivate: true },
  });
}

/**
 * Publishes a domain event from a Restate handler: a durable one-way send to the `EventBus`,
 * returning without waiting for delivery.
 */
export function publishDomainEvent(ctx: restate.Context, event: DomainEvent): void {
  ctx.serviceSendClient<EventBusHandlers>({ name: eventBusServiceName }).publish(event);
}
