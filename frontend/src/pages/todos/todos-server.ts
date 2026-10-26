import "@tanstack/react-start/server-only"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as HttpRouter from "effect/http/HttpRouter"
import * as RpcSerialization from "effect/rpc/RpcSerialization"
import * as RpcServer from "effect/rpc/RpcServer"
import { TodosRpc } from "./todos-contract"
import { TodosService, todosServiceLayer } from "./todos-service"

// One store serves both SSR and HTTP; an SSR registry must never own this layer.
const todosRuntime = ManagedRuntime.make(todosServiceLayer)

/** Server rendering uses the same service as RPC without a localhost round trip. */
export const todosServerService = Effect.map(
  todosRuntime.contextEffect,
  Context.get(TodosService)
)

const handlers = TodosRpc.toLayer(todosServerService)
const rpc = HttpRouter.toWebHandler(
  RpcServer.layerHttp({
    group: TodosRpc,
    path: "/api/todos/rpc",
    protocol: "http",
  }).pipe(Layer.provide(handlers), Layer.provide(RpcSerialization.layerNdjson)),
  { disableLogger: true, routerConfig: { ignoreTrailingSlash: true } }
)

/** Only same-origin browser mutations are accepted by this unauthenticated demo. */
export function handleTodosRpc(request: Request) {
  const origin = request.headers.get("origin")
  if (origin !== null && origin !== new URL(request.url).origin) {
    return Promise.resolve(new Response("Forbidden", { status: 403 }))
  }
  return rpc.handler(request)
}

if (import.meta.env.DEV) {
  import.meta.hot.dispose(async () => {
    await rpc.dispose()
    await todosRuntime.dispose()
  })
}
