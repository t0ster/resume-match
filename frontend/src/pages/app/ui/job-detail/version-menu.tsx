import type { MatchingScope } from "@repo/backend/profile/schema"
import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import {
  CirclePause,
  CirclePlay,
  Ellipsis,
  Layers,
  PenLine,
  Trash2,
} from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "#components/ui/alert-dialog"
import { Button } from "#components/ui/button"
import { IconAction } from "../shared/icon-action"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import {
  deleteResumeVersion,
  enableGlobalMatching,
  setMatchingStopped,
} from "#pages/app/api/app.functions.ts"
import {
  appQueryKey,
  jobListQueryKey,
  jobQueryKey,
  resumesQueryOptions,
} from "#pages/app/api/app.queries.ts"

const deleteErrors = {
  ResumeVersionNotFound: "This version no longer exists.",
  OriginalVersionNotDeletable:
    "The original version can't be deleted; delete the resume instead.",
} as const

/** The shown version's actions menu; delete asks for confirmation and spares the original. */
export function VersionMenu({
  resumeVersionId,
  title,
  deletable,
  onRename,
  onDeleted,
  matchingScope,
  nonMatchable,
  matchingStopped,
}: {
  resumeVersionId: string
  title: string
  /** False for the original version, which goes only with its resume. */
  deletable: boolean
  onRename: () => void
  /** Called once the version is deleted, before lists refresh. */
  onDeleted: () => void
  matchingScope: MatchingScope
  nonMatchable: boolean
  matchingStopped: boolean
}) {
  const client = useQueryClient()
  const hydrated = useHydrated()
  const remove = useServerFn(deleteResumeVersion)
  const promote = useServerFn(enableGlobalMatching)
  const promotion = useMutation({
    mutationFn: () => promote({ data: { resumeVersionId } }),
    // Its scope changes and matching starts: refresh versions, Compare versions and list scores.
    onSuccess: () => client.invalidateQueries({ queryKey: appQueryKey }),
  })
  const setStopped = useServerFn(setMatchingStopped)
  const stopping = useMutation({
    mutationFn: (stopped: boolean) =>
      setStopped({ data: { resumeVersionId, stopped } }),
    onSuccess: () => client.invalidateQueries({ queryKey: appQueryKey }),
  })
  const [confirming, setConfirming] = useState(false)
  const mutation = useMutation({
    mutationFn: () => remove({ data: { resumeVersionId } }),
    onSuccess: async (result) => {
      if (!result.ok) return
      setConfirming(false)
      onDeleted()
      // Its matches are gone too: refresh versions, Compare versions and list scores.
      await Promise.all(
        [resumesQueryOptions.queryKey, jobQueryKey, jobListQueryKey].map(
          (queryKey) => client.invalidateQueries({ queryKey })
        )
      )
    },
  })
  const error =
    mutation.data?.ok === false
      ? deleteErrors[mutation.data.error]
      : mutation.isError
        ? "This version could not be deleted. Please try again."
        : ""

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={!hydrated}
          render={
            <IconAction label="More version actions">
              <Ellipsis aria-hidden="true" />
            </IconAction>
          }
        />
        <DropdownMenuContent
          align="end"
          className={matchingScope.kind === "job" ? "w-48" : undefined}
        >
          {matchingScope.kind === "job" && (
            <DropdownMenuItem
              disabled={promotion.isPending}
              onClick={() => promotion.mutate()}
              className="whitespace-nowrap"
            >
              <Layers aria-hidden="true" />
              Use for all jobs
            </DropdownMenuItem>
          )}
          {(!nonMatchable || matchingStopped) && (
            <DropdownMenuItem
              disabled={stopping.isPending}
              onClick={() => stopping.mutate(!matchingStopped)}
              className="whitespace-nowrap"
            >
              {matchingStopped ? (
                <CirclePlay aria-hidden="true" />
              ) : (
                <CirclePause aria-hidden="true" />
              )}
              {matchingStopped ? "Resume matching" : "Stop matching"}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={onRename}>
            <PenLine aria-hidden="true" />
            Rename…
          </DropdownMenuItem>
          {deletable && (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                mutation.reset()
                setConfirming(true)
              }}
            >
              <Trash2 aria-hidden="true" />
              Delete version
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {stopping.isError && (
        <p role="alert" className="text-xs text-red-700">
          Could not change matching. Please try again.
        </p>
      )}
      {promotion.isError && (
        <p role="alert" className="text-xs text-red-700">
          Could not enable matching for all jobs. Please try again.
        </p>
      )}
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!mutation.isPending) setConfirming(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              Delete {title}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Its matches are removed too.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>
              Cancel
            </AlertDialogCancel>
            {/* Not AlertDialogAction: the dialog stays open until deletion succeeds. */}
            <Button
              variant="destructive"
              className="text-red-700 dark:text-red-300"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? "Deleting…" : "Delete version"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
