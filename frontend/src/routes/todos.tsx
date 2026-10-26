import { createFileRoute } from "@tanstack/react-router"
import { awaitAtomSettled } from "#vendor/effect-atom-tanstack-react-router/router-atom-integration"
import { confirmedTodosAtom } from "#pages/todos/todos-atoms.ts"
import { TodosPage } from "#pages/todos/todos-page"

export const Route = createFileRoute("/todos")({
  loader: async ({ context }) => {
    await awaitAtomSettled(context.registry, confirmedTodosAtom)
  },
  head: () => ({ meta: [{ title: "Todos" }] }),
  component: TodosPage,
})
