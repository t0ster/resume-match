import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Link } from "@tanstack/react-router"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import { LoaderCircle, Trash2 } from "lucide-react"
import { useState } from "react"
import { Button } from "#components/ui/button"
import { Checkbox } from "#components/ui/checkbox"
import { Input } from "#components/ui/input"
import { Label } from "#components/ui/label"
import {
  changeTodoAtom,
  confirmedTodosAtom,
  pendingTodosAtom,
  todoChangeId,
  todoChangesConflict,
  todoFailuresAtom,
  visibleTodosAtom,
} from "./todos-atoms"
import { TodoRequestId, TodoTitle } from "./todos-contract"

/** Todos render from the loader's registry, including operation-local optimism. */
export function TodosPage() {
  const todos = useAtomValue(visibleTodosAtom)
  const pending = useAtomValue(pendingTodosAtom)
  const failures = useAtomValue(todoFailuresAtom)
  const setFailures = useAtomSet(todoFailuresAtom)
  const changeTodo = useAtomSet(changeTodoAtom)
  const refreshTodos = useAtomRefresh(confirmedTodosAtom)
  const [title, setTitle] = useState("")
  const ready = AsyncResult.isSuccess(todos) && !todos.waiting
  const retryingAdd = pending.some(
    (change) => change._tag === "Add" && change.retrying
  )

  return (
    <main className="mx-auto max-w-xl space-y-6 px-4 py-12">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Todos</h1>
        <Button variant="ghost" nativeButton={false} render={<Link to="/" />}>
          Back to app
        </Button>
      </header>

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          const trimmed = title.trim()
          if (!ready || !trimmed || trimmed.length > 200) return
          changeTodo({
            _tag: "Add",
            requestId: TodoRequestId.make(crypto.randomUUID()),
            title: TodoTitle.make(trimmed),
            retrying: false,
          })
          setTitle("")
        }}
      >
        <Label htmlFor="todo-title">New todo</Label>
        <div className="flex gap-2">
          <Input
            id="todo-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What needs doing?"
            maxLength={200}
            autoComplete="off"
          />
          <Button type="submit" disabled={!ready || !title.trim()}>
            Add
          </Button>
        </div>
      </form>

      <div className="flex items-center justify-between gap-4">
        <p role="status" className="text-sm text-muted-foreground">
          {AsyncResult.isSuccess(todos)
            ? `${todos.value.filter((todo) => !todo.completed).length} remaining`
            : "Loading todos…"}
          {pending.length > 0 && ` · ${pending.length} saving…`}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={pending.length > 0 || todos.waiting}
          onClick={refreshTodos}
        >
          Refresh
        </Button>
      </div>

      {failures.map(({ change, message }) => {
        const retry =
          change._tag === "Add" ? { ...change, retrying: true } : change
        return (
          <div
            key={change.requestId}
            role="alert"
            className="space-y-2 rounded-lg border border-destructive p-3 text-sm"
          >
            <p>{message}</p>
            {change._tag === "Add" && <p>{change.title}</p>}
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={
                  !ready ||
                  pending.some((item) => todoChangesConflict(item, retry))
                }
                onClick={() => changeTodo(retry)}
              >
                Retry
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setFailures((current) =>
                    current.filter(
                      (item) => item.change.requestId !== change.requestId
                    )
                  )
                }
              >
                Dismiss
              </Button>
            </div>
          </div>
        )
      })}

      {AsyncResult.isFailure(todos) ? (
        <div role="alert" className="space-y-2">
          <p>Todos could not be loaded.</p>
          <Button onClick={refreshTodos} disabled={todos.waiting}>
            Retry loading
          </Button>
        </div>
      ) : AsyncResult.isSuccess(todos) ? (
        todos.value.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">
            Nothing to do yet. Add your first todo above.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {todos.value.map((todo) => {
              const saving = pending.some(
                (change) => todoChangeId(change) === todo.id
              )
              return (
                <li
                  key={todo.id}
                  className="flex items-center gap-3 p-3"
                  aria-busy={saving}
                >
                  <Checkbox
                    id={`todo-${todo.id}`}
                    checked={todo.completed}
                    disabled={saving || retryingAdd || !ready}
                    onCheckedChange={(completed) =>
                      changeTodo({
                        _tag: "SetCompleted",
                        requestId: TodoRequestId.make(crypto.randomUUID()),
                        id: todo.id,
                        completed: completed === true,
                      })
                    }
                  />
                  <Label
                    htmlFor={`todo-${todo.id}`}
                    className={`min-w-0 flex-1 break-words ${todo.completed ? "text-muted-foreground line-through" : ""}`}
                  >
                    {todo.title}
                  </Label>
                  {saving && (
                    <LoaderCircle
                      className="size-4 animate-spin"
                      aria-label="Saving"
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${todo.title}`}
                    disabled={saving || retryingAdd || !ready}
                    onClick={() =>
                      changeTodo({
                        _tag: "Delete",
                        requestId: TodoRequestId.make(crypto.randomUUID()),
                        id: todo.id,
                      })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              )
            })}
          </ul>
        )
      ) : (
        <p role="status">Loading todos…</p>
      )}
    </main>
  )
}
