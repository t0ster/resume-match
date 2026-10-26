import { createIsomorphicFn } from "@tanstack/react-start"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as RpcClient from "effect/rpc/RpcClient"
import type * as Rpc from "effect/rpc/Rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"
import type * as RpcGroup from "effect/rpc/RpcGroup"
import * as RpcSerialization from "effect/rpc/RpcSerialization"
import { TodosRpc } from "./todos-contract"
import { todosServerService } from "./todos-server"

/** Both transports implement the same schema-derived RPC methods. */
export type TodosMethods = {
  readonly [Operation in RpcGroup.Rpcs<typeof TodosRpc> as Operation["_tag"]]: (
    input: Rpc.Payload<Operation>
  ) => Effect.Effect<
    Rpc.Success<Operation>,
    Rpc.Error<Operation> | RpcClientError
  >
}

/** Generated RPC methods are Effects; SSR substitutes the local service. */
export class TodosClient extends Context.Service<TodosClient, TodosMethods>()(
  "todos/TodosClient"
) {}

/** Selects the transport at build time, keeping the store out of browser bundles. */
export const makeTodosClientLayer = createIsomorphicFn()
  .server(() => Layer.effect(TodosClient, todosServerService))
  .client(() =>
    Layer.effect(TodosClient, RpcClient.make(TodosRpc)).pipe(
      Layer.provide(
        RpcClient.layerProtocolHttp({ url: "/api/todos/rpc" }).pipe(
          Layer.provide([FetchHttpClient.layer, RpcSerialization.layerNdjson])
        )
      )
    )
  )
