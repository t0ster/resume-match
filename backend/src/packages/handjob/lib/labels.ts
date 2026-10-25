import { asc, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { InvalidInputError } from "#lib/errors";
import { db } from "#packages/db";
import { labels, profiles } from "#packages/db/schema";

import {
  createLabelInputSchema,
  labelSchema,
  listLabelsInputSchema,
  listLabelsOutputSchema,
  type CreateLabelInput,
  type ListLabelsInput,
} from "../schema";

/** Label storage failed; the HTTP boundary returns no database or user details. */
export class LabelStoreFailed extends Schema.TaggedError<LabelStoreFailed>()("LabelStoreFailed", {
  operation: Schema.Literals(["listLabels", "createLabel", "setJobLabel"]),
  cause: Schema.Unknown,
}) {
  override get message() {
    return `Label storage failed during ${this.operation}`;
  }
}

const labelColumns = { id: labels.id, name: labels.name, color: labels.color };

/** Lists only this user's labels, oldest first; legacy colorless labels display as zinc. */
export const listLabels = Effect.fn("Handjob.listLabels")(function* (input: ListLabelsInput) {
  const parsed = listLabelsInputSchema.safeParse(input);
  if (!parsed.success) return yield* Effect.fail(new InvalidInputError({ cause: parsed.error }));
  const rows = yield* Effect.tryPromise({
    try: () =>
      db
        .select(labelColumns)
        .from(labels)
        .innerJoin(profiles, eq(profiles.id, labels.profileId))
        .where(eq(profiles.userId, parsed.data.userId))
        .orderBy(asc(labels.createdAt), asc(labels.id)),
    catch: (cause) => new LabelStoreFailed({ operation: "listLabels", cause }),
  });
  return listLabelsOutputSchema.parse(rows.map((row) => ({ ...row, color: row.color ?? "zinc" })));
});

/** Creates a label under the caller's profile, creating that profile on first use atomically. */
export const createLabel = Effect.fn("Handjob.createLabel")(function* (input: CreateLabelInput) {
  const parsed = createLabelInputSchema.safeParse(input);
  if (!parsed.success) return yield* Effect.fail(new InvalidInputError({ cause: parsed.error }));
  const { userId, name, color } = parsed.data;
  const row = yield* Effect.tryPromise({
    try: () =>
      db.transaction(async (tx) => {
        const [profile] = await tx
          .insert(profiles)
          .values({ userId })
          .onConflictDoUpdate({ target: profiles.userId, set: { userId } })
          .returning({ id: profiles.id });
        if (!profile) throw new Error("Label profile insert returned no row");
        const [label] = await tx
          .insert(labels)
          .values({ profileId: profile.id, name, color })
          .returning(labelColumns);
        return label;
      }),
    catch: (cause) => new LabelStoreFailed({ operation: "createLabel", cause }),
  });
  return labelSchema.parse(row);
});
