import { createServerFn } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { Schema, Struct } from "effect"
import {
  createTodoInputSchema,
  listTodosInputSchema,
  setTodoCompletedInputSchema,
  todoRefSchema,
} from "@repo/backend/todos/schema"
import { callBackend } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** One page of the development user's todos; the browser never chooses the user. */
export const listTodos = createServerFn({ method: "GET" })
  .validator(
    Schema.toStandardSchemaV1(
      listTodosInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend(
      (api) =>
        api.todos.listTodos({ payload: { ...data, userId: profileUserId } }),
      { signal: getRequest().signal }
    )
  )

/** Creates a todo with a browser-generated ID; repeats with the same title are safe. */
export const createTodo = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      createTodoInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.todos.createTodo({ payload: { ...data, userId: profileUserId } })
    )
  )

/** Sets one of the development user's todos completed or active. */
export const setTodoCompleted = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(
      setTodoCompletedInputSchema.mapFields(Struct.omit(["userId"]))
    )
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.todos.setTodoCompleted({
        payload: { ...data, userId: profileUserId },
      })
    )
  )

/** Deletes one of the development user's todos; repeats are safe. */
export const deleteTodo = createServerFn({ method: "POST" })
  .validator(
    Schema.toStandardSchemaV1(todoRefSchema.mapFields(Struct.omit(["userId"])))
  )
  .handler(async ({ data }) =>
    callBackend((api) =>
      api.todos.deleteTodo({ payload: { ...data, userId: profileUserId } })
    )
  )
