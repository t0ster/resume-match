import { setResponseHeader } from "@tanstack/react-start/server"
import { Effect, ManagedRuntime } from "effect"
import { BackendApiClient } from "@repo/backend/api/client"

const runtime = ManagedRuntime.make(
  BackendApiClient.layer({
    baseUrl: process.env.BACKEND_API_URL ?? "http://127.0.0.1:47382",
  })
)

/**
 * Calls the backend from a server function; the origin never reaches the browser. Marks the
 * response private and uncached: backend data belongs to one user. Rejects with the call's
 * failure; handle expected domain errors inside `call`. Aborting `signal` interrupts the call,
 * cancelling its backend request.
 */
export function callBackend<TSuccess, TError>(
  call: (api: BackendApiClient.Interface) => Effect.Effect<TSuccess, TError>,
  options?: { readonly signal?: AbortSignal }
): Promise<TSuccess> {
  setResponseHeader("Cache-Control", "private, no-store")
  return runtime.runPromise(
    Effect.gen(function* () {
      return yield* call(yield* BackendApiClient.Service)
    }),
    options
  )
}
