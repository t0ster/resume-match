import { createFileRoute } from "@tanstack/react-router"
import { handleTodosRpc } from "#pages/todos/todos-server.ts"

export const Route = createFileRoute("/api/todos/rpc")({
  server: {
    handlers: {
      POST: ({ request }) => handleTodosRpc(request),
    },
  },
})
