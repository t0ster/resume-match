import { createFileRoute } from "@tanstack/react-router"
import { awaitAtomSettled } from "#vendor/effect-atom-tanstack-react-router/router-atom-integration"
import { todoFirstPageAtom } from "#pages/todos-v2/atoms.ts"
import { TodosV2Page } from "#pages/todos-v2/page"

export const Route = createFileRoute("/todos-v2")({
  loader: async ({ context }) => {
    await awaitAtomSettled(context.registry, todoFirstPageAtom)
  },
  head: () => ({ meta: [{ title: "Todos v2" }] }),
  component: TodosV2Page,
})
