import { createServerFn } from "@tanstack/react-start"
import {
  setJobSeenInputSchema,
  setJobStageInputSchema,
  setJobStarredInputSchema,
  setJobHiddenInputSchema,
  setJobNoteInputSchema,
  type SetJobSeenInput,
  type SetJobStageInput,
  type SetJobStarredInput,
  type SetJobHiddenInput,
  type SetJobNoteInput,
} from "@repo/backend/api/client"
import { backendApi, unwrap } from "#lib/backend-api"
import { profileUserId } from "#lib/profile-user"

/** Marks jobs of the development user's resume seen or unseen. */
export const setJobSeen = createServerFn({ method: "POST" })
  .validator((data: Omit<SetJobSeenInput, "userId">) =>
    setJobSeenInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobSeen({ ...data, userId: profileUserId })
    )
  )

/** Sets stage on jobs of the development user's resume, including backend timestamp side effects. */
export const setJobStage = createServerFn({ method: "POST" })
  .validator((data: Omit<SetJobStageInput, "userId">) =>
    setJobStageInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobStage({ ...data, userId: profileUserId })
    )
  )

/** Stars or unstars jobs of the development user's resume. */
export const setJobStarred = createServerFn({ method: "POST" })
  .validator((data: Omit<SetJobStarredInput, "userId">) =>
    setJobStarredInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobStarred({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** Hides or restores jobs of the development user's resume. */
export const setJobHidden = createServerFn({ method: "POST" })
  .validator((data: Omit<SetJobHiddenInput, "userId">) =>
    setJobHiddenInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobHidden({
        ...data,
        userId: profileUserId,
      })
    )
  )

/** Saves one private note for the development user's resume and job. */
export const setJobNote = createServerFn({ method: "POST" })
  .validator((data: Omit<SetJobNoteInput, "userId">) =>
    setJobNoteInputSchema.omit({ userId: true }).parse(data)
  )
  .handler(async ({ data }) =>
    unwrap(
      await backendApi().handjob.setJobNote({ ...data, userId: profileUserId })
    )
  )
