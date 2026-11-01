import { Schema } from "effect"
import { getProfileInputSchema } from "@repo/backend/profile/schema"

/** Fixed development user ID for profile server functions. */
export const profileUserId = Schema.decodeSync(
  getProfileInputSchema.fields.userId
)("dev-user")
