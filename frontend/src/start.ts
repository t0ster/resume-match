import { createSerializationAdapter } from "@tanstack/react-router"
import { createCsrfMiddleware, createStart } from "@tanstack/react-start"
import { DateTime } from "effect"

/** Backend contracts decode URL fields to `URL`; server functions send them as `href`. */
const urlAdapter = createSerializationAdapter({
  key: "url",
  test: (value): value is URL => value instanceof URL,
  toSerializable: (url) => url.href,
  fromSerializable: (href) => new URL(href),
})

/** Backend contracts decode timestamps to `DateTime.Utc`; server functions send them as ISO strings. */
const dateTimeAdapter = createSerializationAdapter({
  key: "dateTime",
  test: (value): value is DateTime.Utc =>
    DateTime.isDateTime(value) && DateTime.isUtc(value),
  toSerializable: DateTime.formatIso,
  fromSerializable: (iso: string) => DateTime.makeUnsafe(iso),
})

/** Keeps Start's default cross-site request protection, which a custom start instance replaces. */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
})

/** Start options for every request: CSRF protection, URL and `DateTime` serialization. */
export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
  serializationAdapters: [urlAdapter, dateTimeAdapter],
}))
