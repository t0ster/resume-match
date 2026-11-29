import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { compareArtifacts } from "@repo/backend/job-list/schema"
import type { ArtifactContent } from "@repo/backend/job-list/schema"
import {
  createArtifact,
  deleteArtifact,
  updateArtifact,
} from "#pages/app/api/job-actions.functions.ts"
import type { getJobDetail } from "#pages/app/api/app.functions.ts"
import { appQueryKey, jobQueryKey } from "../api/app.queries"
import { artifactBadge } from "../model/artifacts"
import type { JobArtifact } from "../model/types"
import { patchCachedRows } from "./use-job-actions"

type JobRead = Awaited<ReturnType<typeof getJobDetail>>

/** Artifact writes; separate from job actions, so they never block triage. */
const artifactMutationKey = [...appQueryKey, "artifactAction"] as const

/**
 * Writes to one job's artifacts, kept in its open-job read and its rows' counts. Adding and editing
 * wait for the backend; deleting removes the artifact at once and offers Undo, which adds it again
 * with the same ID and content.
 */
export function useArtifactActions(jobId: string) {
  const client = useQueryClient()
  const queryKey = [...jobQueryKey, jobId]

  /** Rewrites the open job's artifacts, in order, and its rows' artifact counts. */
  const setArtifacts = (
    change: (artifacts: ReadonlyArray<JobArtifact>) => JobArtifact[]
  ) => {
    let count: number | undefined
    client.setQueriesData<JobRead>({ queryKey }, (read) => {
      if (!read) return read
      const artifacts = change(read.detail.artifacts).sort(compareArtifacts)
      count = artifacts.length
      return { ...read, detail: { ...read.detail, artifacts } }
    })
    if (count !== undefined) {
      const artifactCount = count
      patchCachedRows(client, (item) =>
        item.id === jobId ? { ...item, artifactCount } : item
      )
    }
  }
  const upsert = (saved: JobArtifact) =>
    setArtifacts((artifacts) => [
      ...artifacts.filter(({ id }) => id !== saved.id),
      saved,
    ])
  /** Reads the job again once no artifact write of it is pending. */
  const settle = () => {
    if (
      client.isMutating({ mutationKey: [...artifactMutationKey, jobId] }) <= 1
    )
      void client.invalidateQueries({ queryKey })
  }

  const create = useMutation({
    mutationKey: [...artifactMutationKey, jobId],
    mutationFn: (input: { id: string; content: ArtifactContent }) =>
      createArtifact({ data: { jobId, id: input.id, ...input.content } }),
    retry: false,
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey })
      upsert(saved)
    },
    onSettled: settle,
  })
  const update = useMutation({
    mutationKey: [...artifactMutationKey, jobId],
    mutationFn: (input: { id: JobArtifact["id"]; content: ArtifactContent }) =>
      updateArtifact({ data: { id: input.id, ...input.content } }),
    retry: false,
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey })
      upsert(saved)
    },
    onSettled: settle,
  })
  const remove = useMutation({
    mutationKey: [...artifactMutationKey, jobId],
    mutationFn: (artifact: JobArtifact) =>
      deleteArtifact({ data: { id: artifact.id } }),
    retry: false,
    onMutate: async (artifact) => {
      await client.cancelQueries({ queryKey })
      setArtifacts((artifacts) =>
        artifacts.filter(({ id }) => id !== artifact.id)
      )
    },
    onError: async (_error, artifact) => {
      await client.cancelQueries({ queryKey })
      upsert(artifact)
      toast.error("Could not delete the artifact; it is back in the list.")
    },
    onSettled: settle,
  })

  return {
    create,
    update,
    /** Deletes the artifact at once and shows a toast whose Undo adds it back. */
    remove: (artifact: JobArtifact) => {
      const deleted = remove.mutateAsync(artifact)
      toast(`${artifactBadge(artifact).label} deleted`, {
        action: {
          label: "Undo",
          // After the deletion settles, so the re-creation cannot arrive first.
          onClick: () =>
            void deleted
              .catch(() => undefined)
              .then(() =>
                create.mutateAsync({
                  id: artifact.id,
                  content: {
                    ...(artifact.kind === "message"
                      ? { kind: artifact.kind, direction: artifact.direction }
                      : { kind: artifact.kind, direction: null }),
                    title: artifact.title,
                    body: artifact.body,
                    date: artifact.date,
                  },
                })
              )
              .catch(() =>
                toast.error("Could not restore the artifact.", {
                  duration: Infinity,
                })
              ),
        },
      })
    },
  }
}
