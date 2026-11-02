import {
  RegistryContext,
  useAtomRefresh,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react"
import { Link } from "@tanstack/react-router"
import * as Cause from "effect/Cause"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import { ListTodo } from "lucide-react"
import { useContext, useState } from "react"
import type { TodoFilter, TodoId } from "@repo/backend/todos/schema"
import { Button } from "#components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"
import { Input } from "#components/ui/input"
import { Label } from "#components/ui/label"
import { Spinner } from "#components/ui/spinner"
import { TodoList } from "#pages/todos-v2/ui/todo-list"
import {
  anyTodoRowSavingAtom,
  createTodoRow,
  todoFeedAtom,
  loadTodoPageAtom,
  setTodoFilterAtom,
  TodosReadFailed,
  visibleTodoIdsAtom,
  todoWindowAtom,
} from "#pages/todos-v2/atoms.ts"
import { todoEdgeCursor } from "#pages/todos-v2/lib/todo-feed.ts"

const filters: ReadonlyArray<{ value: TodoFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
]

const readFailureMessage = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause)
  return error instanceof TodosReadFailed
    ? error.message
    : "Todos could not be loaded."
}

/** The todo feed: create form, filter, and a bounded, virtualized window of pages. */
export function TodosV2Page() {
  const window = useAtomValue(todoWindowAtom)
  const visible = useAtomValue(visibleTodoIdsAtom)
  const filter = useAtomValue(setTodoFilterAtom)
  const setFilter = useAtomSet(setTodoFilterAtom)
  const loadResult = useAtomValue(loadTodoPageAtom)
  const loadPage = useAtomSet(loadTodoPageAtom)
  const retryLoad = useAtomRefresh(loadTodoPageAtom)
  const refreshWindow = useAtomRefresh(todoFeedAtom)
  const registry = useContext(RegistryContext)
  const [title, setTitle] = useState("")

  const loadingPage = loadResult.waiting
  const saving = useAtomValue(anyTodoRowSavingAtom)
  const refresh = () => {
    loadPage(Atom.Reset)
    refreshWindow()
  }
  const canLoad = AsyncResult.isSuccess(window)
    ? {
        next: todoEdgeCursor(window.value, "next") !== null,
        previous: todoEdgeCursor(window.value, "previous") !== null,
      }
    : { next: false, previous: false }
  const retained = AsyncResult.isSuccess(window)
    ? window.value.pages.reduce((sum, page) => sum + page.ids.length, 0)
    : 0
  const loadFailed =
    AsyncResult.isFailure(loadResult) &&
    !Cause.hasInterruptsOnly(loadResult.cause)

  return (
    <main className="mx-auto flex h-dvh max-w-2xl flex-col gap-4 px-4 py-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Todos v2</h1>
        <Button variant="ghost" nativeButton={false} render={<Link to="/" />}>
          Back to app
        </Button>
      </header>

      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const trimmed = title.trim()
          if (!trimmed) return
          createTodoRow(registry, {
            id: crypto.randomUUID() as TodoId,
            title: trimmed,
          })
          setTitle("")
        }}
      >
        <div className="flex-1 space-y-1">
          <Label htmlFor="todo-v2-title">New todo</Label>
          <Input
            id="todo-v2-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What needs doing?"
            maxLength={200}
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={!title.trim()}>
          Add
        </Button>
      </form>

      <div className="flex items-center justify-between gap-4">
        <div role="group" aria-label="Filter todos" className="flex gap-1">
          {filters.map((option) => (
            <Button
              key={option.value}
              size="xs"
              variant={option.value === filter ? "default" : "outline"}
              aria-pressed={option.value === filter}
              onClick={() => setFilter(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <p role="status" className="text-xs text-muted-foreground">
            {(window.waiting || loadingPage || saving) && (
              <Spinner className="mr-1 inline size-3" aria-hidden="true" />
            )}
            {window.waiting
              ? "Loading…"
              : loadingPage
                ? "Loading more…"
                : saving
                  ? "Saving…"
                  : `${retained} loaded`}
          </p>
          <Button
            variant="outline"
            size="xs"
            disabled={window.waiting}
            onClick={refresh}
          >
            Refresh
          </Button>
        </div>
      </div>

      {loadFailed && (
        <div
          role="alert"
          className="flex items-center gap-2 text-sm text-destructive"
        >
          More todos could not be loaded.
          <Button variant="outline" size="xs" onClick={retryLoad}>
            Retry
          </Button>
        </div>
      )}

      {AsyncResult.isFailure(window) ? (
        <div role="alert" className="space-y-2">
          <p>{readFailureMessage(window.cause)}</p>
          <Button onClick={refresh} disabled={window.waiting}>
            Retry loading
          </Button>
        </div>
      ) : AsyncResult.isSuccess(visible) ? (
        visible.value.length === 0 && !canLoad.next && !canLoad.previous ? (
          <Empty className="m-auto p-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListTodo aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No todos</EmptyTitle>
              <EmptyDescription>
                {filter === "all"
                  ? "Add your first todo above."
                  : `No ${filter} todos.`}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <section
            aria-label="Todo list"
            className="flex min-h-0 flex-1 flex-col rounded-lg border"
          >
            <TodoList
              key={filter}
              ids={visible.value}
              canLoad={canLoad}
              paused={loadingPage || loadFailed}
              onLoad={loadPage}
            />
          </section>
        )
      ) : null}
    </main>
  )
}
