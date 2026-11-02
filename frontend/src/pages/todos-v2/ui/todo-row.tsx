import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { RotateCw, Trash2, X } from "lucide-react"
import { useContext } from "react"
import { cn } from "cn"
import type { TodoId } from "@repo/backend/todos/schema"
import { Button } from "#components/ui/button"
import { Checkbox } from "#components/ui/checkbox"
import { Label } from "#components/ui/label"
import {
  changeTodoRowAtom,
  dismissTodoCreate,
  todoRowAtom,
  submitTodoRowChange,
  todoRowFailureAtom,
} from "#pages/todos-v2/atoms.ts"
import type { TodoRowChange } from "#pages/todos-v2/atoms.ts"

/** Fixed row height; the virtualizer and scroll anchoring rely on it. */
export const TODO_ROW_HEIGHT = 56

/**
 * One todo: completion, title and delete. Its controls are disabled only while its own change
 * saves; a failed change shows its error and retries the same change.
 */
export function TodoRow({ id }: { id: TodoId }) {
  const todo = useAtomValue(todoRowAtom(id))
  const result = useAtomValue(changeTodoRowAtom(id))
  const registry = useContext(RegistryContext)
  const change = (rowChange: TodoRowChange) =>
    submitTodoRowChange(registry, id, rowChange)
  const saving = result.waiting
  const failure = useAtomValue(todoRowFailureAtom(id))
  const checkboxId = `todo-v2-${id}`

  return (
    <div
      className={cn(
        "flex h-full items-center gap-3 border-b px-3",
        failure && "bg-destructive/5"
      )}
      aria-busy={saving}
    >
      {todo ? (
        <>
          <Checkbox
            id={checkboxId}
            checked={todo.completed}
            disabled={saving}
            onCheckedChange={(completed) =>
              change({ _tag: "SetCompleted", completed: completed === true })
            }
          />
          <Label
            htmlFor={checkboxId}
            className={cn(
              "min-w-0 flex-1 truncate",
              todo.completed && "text-muted-foreground line-through"
            )}
          >
            {todo.title}
          </Label>
        </>
      ) : (
        <p className="min-w-0 flex-1 truncate text-sm">
          {failure?.change._tag === "Create" ? failure.change.title : ""}
        </p>
      )}
      {failure && (
        <>
          <p
            role="alert"
            className="max-w-56 truncate text-xs text-destructive"
          >
            {failure.message}
          </p>
          <Button
            variant="outline"
            size="xs"
            disabled={saving}
            onClick={() => change(failure.change)}
          >
            <RotateCw data-icon="inline-start" aria-hidden="true" />
            Retry
          </Button>
        </>
      )}
      {todo ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${todo.title}`}
          disabled={saving}
          onClick={() => change({ _tag: "Delete" })}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss failed todo"
          onClick={() => dismissTodoCreate(registry, id)}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
