import { Suspense, useState } from "react"
import {
  useMutation,
  useMutationState,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { DateTime } from "effect"
import { FileText, Layers, Target, LoaderCircle, Trash2 } from "lucide-react"
import {
  originalVersionId,
  type Resume,
  resumeVersionIdSchema,
} from "@repo/backend/profile/schema"
import { Badge } from "#components/ui/badge"
import { Button } from "#components/ui/button"
import { CopyButton } from "#components/ui/copy-button"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "#components/ui/alert-dialog"
import {
  deleteResumeVersion,
  enableGlobalMatching,
  renameResumeVersion,
} from "#pages/dev-profile/api/profile.functions.ts"
import {
  profileQueryKey,
  resumeVersionQueryOptions,
} from "#pages/dev-profile/api/profile.queries.ts"
import { resumeStatusLabel } from "#pages/dev-profile/profile-options.ts"
import {
  appQueryKey,
  jobListQueryKey,
  resumesQueryOptions as appResumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { jobEntriesQueryOptions } from "#pages/dev-ui/api/jobs.queries.ts"
import {
  AddResumeVersion,
  type AddResumeVersionVariables,
  addResumeVersionKey,
} from "./add-resume-version"
import { ResumeMarkdown } from "./resume-markdown"
import { InlineTitleEditor } from "./resume-title-editor"

type VersionSummary = Resume["versions"][number]

/**
 * Versions of one resume: a selectable list (original first), the selected version's Markdown,
 * deletion of non-original versions and a form to add one. The original is selected by default.
 */
export function ResumeVersions({ resume }: { resume: Resume }) {
  const [selectedId, setSelectedId] = useState<string>(resume.id)
  // Pending adds show as processing until the server lists them; a failed add disappears.
  const pendingAdds = useMutationState({
    filters: { mutationKey: addResumeVersionKey(resume.id), status: "pending" },
    select: (mutation) => mutation.state.variables as AddResumeVersionVariables,
  })
  const versions: ReadonlyArray<VersionSummary> = [
    ...resume.versions,
    ...pendingAdds
      .filter(
        (add) => !resume.versions.some(({ id }) => id === add.resumeVersionId)
      )
      .map((add) => ({
        id: resumeVersionIdSchema.make(add.resumeVersionId),
        parentId: originalVersionId(resume.id),
        title: add.title,
        matchingScope: add.matchingScope,
        nonMatchable: false,
        matchingStopped: false,
        createdAt: add.submittedAt,
        status: "processing" as const,
      })),
  ]
  const selected =
    versions.find((version) => version.id === selectedId) ?? versions[0]
  const hydrated = useHydrated()
  const queryClient = useQueryClient()
  const rename = useServerFn(renameResumeVersion)

  return (
    <section aria-labelledby="resume-versions-heading" className="space-y-4">
      <h3 id="resume-versions-heading" className="text-sm font-medium">
        Versions
      </h3>
      <ul className="space-y-2">
        {versions.map((version) => {
          // A pending add the server does not list yet: only its ID can be copied.
          const listed = resume.versions.some(({ id }) => id === version.id)
          return (
            <li key={version.id} className="flex items-stretch gap-2">
              <InlineTitleEditor
                noun="version"
                disabled={!listed}
                title={version.title}
                rename={async (title) => {
                  await rename({ data: { resumeVersionId: version.id, title } })
                  // Version titles also show in the app's resumes and job comparison.
                  await Promise.all(
                    [
                      profileQueryKey,
                      appResumesQueryOptions.queryKey,
                      jobListQueryKey,
                      jobEntriesQueryOptions().queryKey,
                    ].map((queryKey) =>
                      queryClient.invalidateQueries({ queryKey })
                    )
                  )
                }}
              >
                <Button
                  variant="outline"
                  type="button"
                  disabled={!hydrated}
                  aria-pressed={selected.id === version.id}
                  onClick={() => setSelectedId(version.id)}
                  className="h-auto min-w-0 flex-1 flex-wrap items-center justify-start gap-x-3 gap-y-1 p-3 text-left font-normal tracking-normal whitespace-normal normal-case aria-pressed:border-foreground aria-pressed:bg-muted"
                >
                  {version.matchingScope.kind === "global" ? (
                    <Layers aria-label="All jobs" />
                  ) : (
                    <Target
                      aria-label={`This job only: ${version.matchingScope.jobId}`}
                    />
                  )}
                  <span className="text-sm font-medium break-words">
                    {version.title}
                  </span>
                  {!version.parentId && (
                    <Badge variant="secondary">Original</Badge>
                  )}
                  <span className="text-xs text-foreground/75">
                    Added{" "}
                    <time dateTime={DateTime.formatIso(version.createdAt)}>
                      {DateTime.formatIso(version.createdAt).slice(0, 10)}
                    </time>{" "}
                    · {resumeStatusLabel[version.status]}
                  </span>
                </Button>
              </InlineTitleEditor>
              {listed && version.matchingScope.kind === "job" && (
                <EnableGlobalMatching resumeVersionId={version.id} />
              )}
              <CopyButton value={version.id} label="Copy version ID" />
              <CopyButton
                label="Copy Markdown"
                icon={FileText}
                disabled={!hydrated || version.status !== "ready"}
                value={async () => {
                  const ready = await queryClient.fetchQuery(
                    resumeVersionQueryOptions(version.id)
                  )
                  if (ready?.status !== "ready")
                    throw new Error("Version has no Markdown")
                  return ready.markdown
                }}
              />
              {listed && version.parentId && (
                <DeleteVersion
                  version={version}
                  onDeleted={() => {
                    if (selectedId === version.id) setSelectedId(resume.id)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
      <Suspense fallback={<VersionLoading label="Loading version…" />}>
        <VersionContent key={selected.id} version={selected} />
      </Suspense>
      <AddResumeVersion
        key={resume.id}
        resumeId={resume.id}
        onAdded={({ resumeVersionId }) => setSelectedId(resumeVersionId)}
      />
    </section>
  )
}

/** The selected version's Markdown; its status comes from the polled resume summary. */
function VersionContent({ version }: { version: VersionSummary }) {
  if (version.status === "processing")
    return <VersionLoading label="Getting this version ready…" />
  if (version.status === "failed")
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-300">
        Couldn't process this version. If it's a scanned PDF, upload a
        text-based PDF or edit the original's text instead.
      </p>
    )
  return <ReadyVersionContent resumeVersionId={version.id} />
}

function ReadyVersionContent({ resumeVersionId }: { resumeVersionId: string }) {
  const { data: version } = useSuspenseQuery(
    resumeVersionQueryOptions(resumeVersionId)
  )
  if (!version) return null
  if (version.status !== "ready")
    return <VersionLoading label="Getting this version ready…" />
  return <ResumeMarkdown markdown={version.markdown} />
}

function DeleteVersion({
  version,
  onDeleted,
}: {
  version: VersionSummary
  onDeleted: () => void
}) {
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const remove = useServerFn(deleteResumeVersion)
  const [open, setOpen] = useState(false)
  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { resumeVersionId: version.id } }),
    onSuccess: async () => {
      setOpen(false)
      onDeleted()
      await queryClient.invalidateQueries({ queryKey: profileQueryKey })
    },
  })

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) deleteMutation.reset()
      }}
    >
      <AlertDialogTrigger
        disabled={!hydrated || deleteMutation.isPending}
        aria-label={`Delete version ${version.title}`}
        render={
          <Button
            variant="destructive"
            size="sm"
            className="h-auto text-red-700 dark:text-red-300"
          />
        }
      >
        <Trash2 aria-hidden="true" />
        {deleteMutation.isPending ? "Deleting…" : "Delete"}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this version?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {version.title} and its matches will be deleted permanently. The
            original and other versions stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deleteMutation.isError && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            This version could not be deleted. Please try again.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Keep version</AlertDialogCancel>
          {/* Not AlertDialogAction: the dialog stays open until deletion succeeds. */}
          <Button
            variant="destructive"
            className="text-red-700 dark:text-red-300"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
          >
            {deleteMutation.isPending ? "Deleting…" : "Delete version"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function VersionLoading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      {label}
    </p>
  )
}

function EnableGlobalMatching({
  resumeVersionId,
}: {
  resumeVersionId: string
}) {
  const client = useQueryClient()
  const hydrated = useHydrated()
  const promote = useServerFn(enableGlobalMatching)
  const mutation = useMutation({
    mutationFn: () => promote({ data: { resumeVersionId } }),
    onSuccess: async () => {
      await Promise.all(
        [profileQueryKey, appQueryKey, jobEntriesQueryOptions().queryKey].map(
          (queryKey) => client.invalidateQueries({ queryKey })
        )
      )
    },
  })
  return (
    <div>
      <Button
        variant="outline"
        size="sm"
        disabled={!hydrated || mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        <Layers aria-hidden="true" />
        Use for all jobs
      </Button>
      {mutation.isError && (
        <p role="alert" className="text-xs text-red-700">
          Could not enable matching for all jobs. Please try again.
        </p>
      )}
    </div>
  )
}
