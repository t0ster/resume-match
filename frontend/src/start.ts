import { createSerializationAdapter } from "@tanstack/react-router"
import { createCsrfMiddleware, createStart } from "@tanstack/react-start"

/** Backend contracts decode URL fields to `URL`; server functions send them as `href`. */
const urlAdapter = createSerializationAdapter({
  key: "url",
  test: (value): value is URL => value instanceof URL,
  toSerializable: (url) => url.href,
  fromSerializable: (href) => new URL(href),
})

/** Keeps Start's default cross-site request protection, which a custom start instance replaces. */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
})

/** Start options for every request: CSRF protection and URL serialization. */
export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
  serializationAdapters: [urlAdapter],
}))
