import { setResponseHeader } from "@tanstack/react-start/server"
import { createApiClient, type ApiResult } from "@repo/backend/api/client"

/**
 * Server-only backend client for server functions; the origin never reaches the browser.
 * Marks the response private and uncached: backend data belongs to one user.
 */
export function backendApi() {
  setResponseHeader("Cache-Control", "private, no-store")
  return createApiClient({
    baseUrl: process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382",
  })
}

/** Backend data, or an Error with the client's message; never includes response bodies. */
export function unwrap<T>(result: ApiResult<T>): T {
  if (result.status === "error") throw new Error(result.error.message)
  return result.data
}
