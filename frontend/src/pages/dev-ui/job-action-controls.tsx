import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { stageSchema } from "@repo/backend/handjob/schema"
import type { Stage } from "@repo/backend/api/client"
import { Button } from "#components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select"
import {
  setJobSeen,
  setJobStage,
  setJobStarred,
  setJobHidden,
} from "#pages/dev-ui/api/job-actions.functions.ts"
import {
  jobActionMutationKey,
  jobEntriesQueryOptions,
} from "#pages/dev-ui/api/handjob.queries.ts"

const stageItems = [
  { value: "inbox", label: "Inbox" },
  ...stageSchema.options.map((stage) => ({
    value: stage,
    label: stage.charAt(0).toUpperCase() + stage.slice(1),
  })),
]

/** Confirm writes before refreshing the displayed resume; no optimistic saved state. */
function useJobActionMutation<T>(
  resumeId: string,
  save: (input: T) => Promise<unknown>
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: jobActionMutationKey,
    mutationFn: save,
    retry: false,
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: jobEntriesQueryOptions(resumeId).queryKey,
      }),
  })
}

/** Explicit setters for one job or a checked group; notes remain a separate single-job control. */
export function JobActionControls({
  resumeId,
  jobIds,
}: {
  resumeId: string
  jobIds: Array<string>
}): React.JSX.Element {
  const seen = useJobActionMutation(resumeId, (value: boolean) =>
    setJobSeen({ data: { resumeId, jobIds, seen: value } })
  )
  const stage = useJobActionMutation(resumeId, (value: Stage | null) =>
    setJobStage({ data: { resumeId, jobIds, stage: value } })
  )
  const starred = useJobActionMutation(resumeId, (value: boolean) =>
    setJobStarred({ data: { resumeId, jobIds, starred: value } })
  )
  const hidden = useJobActionMutation(resumeId, (value: boolean) =>
    setJobHidden({ data: { resumeId, jobIds, hidden: value } })
  )
  const mutations = [seen, stage, starred, hidden]
  const pending = mutations.some((mutation) => mutation.isPending)
  const writing = useIsMutating({ mutationKey: jobActionMutationKey }) > 0
  const error = mutations.find((mutation) => mutation.error)?.error
  const disabled = writing || jobIds.length === 0 || jobIds.length > 500
  const run = (action: () => void) => {
    for (const mutation of mutations) mutation.reset()
    action()
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => seen.mutate(true))}
        >
          Mark seen
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => seen.mutate(false))}
        >
          Mark unseen
        </Button>
        <Select<string>
          items={stageItems}
          value={null}
          disabled={disabled}
          onValueChange={(value) => {
            if (value === "inbox") run(() => stage.mutate(null))
            else {
              const parsed = stageSchema.safeParse(value)
              if (parsed.success) run(() => stage.mutate(parsed.data))
            }
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label="Set job stage"
            className="min-w-36"
          >
            <SelectValue placeholder="Set stage…" />
          </SelectTrigger>
          <SelectContent>
            {stageItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => starred.mutate(true))}
        >
          Star
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => starred.mutate(false))}
        >
          Unstar
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => hidden.mutate(true))}
        >
          Hide
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => run(() => hidden.mutate(false))}
        >
          Restore
        </Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {pending
          ? "Saving…"
          : mutations.some((mutation) => mutation.isSuccess)
            ? "Saved"
            : ""}
      </p>
      {jobIds.length > 500 && (
        <p role="alert">Select at most 500 jobs per action.</p>
      )}
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-300">
          Not saved: {error.message}
        </p>
      )}
    </div>
  )
}
