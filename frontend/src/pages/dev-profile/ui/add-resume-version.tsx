import {
  matchingScopeSchema,
  type MatchingScope,
  type CreateResumeInput,
} from "@repo/backend/profile/schema"
import { MatchingScopeFields } from "./matching-scope-fields"
import { useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { DateTime, Schema } from "effect"
import { Plus } from "lucide-react"
import { Button } from "#components/ui/button"
import { Card, CardContent } from "#components/ui/card"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "#components/ui/field"
import { Input } from "#components/ui/input"
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group"
import { Textarea } from "#components/ui/textarea"
import { createResumeVersion } from "#pages/dev-profile/api/profile.functions.ts"
import { profileQueryKey } from "#pages/dev-profile/api/profile.queries.ts"
import {
  jobListQueryKey,
  resumesQueryOptions as appResumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { jobEntriesQueryOptions } from "#pages/dev-ui/api/jobs.queries.ts"
import { ResumeFileField, resumeFileSource } from "./resume-file-field"

type SourceMode = "markdown" | "file"

/** Variables of an add; ResumeVersions shows pending adds from them, not from the query cache. */
export interface AddResumeVersionVariables {
  requestId: string
  resumeVersionId: string
  title: string
  matchingScope: MatchingScope
  source: CreateResumeInput["source"]
  submittedAt: DateTime.Utc
}

/** Mutation key of the adds to one resume. */
export const addResumeVersionKey = (resumeId: string) =>
  ["profile", "addResumeVersion", resumeId] as const

/**
 * Add version form: a titled version of the resume from pasted Markdown or an uploaded file. Hidden behind a button until opened.
 * On submit the version shows at once as processing and is selected; retries of one submit reuse its ID and requestId.
 */
export function AddResumeVersion({
  resumeId,
  onAdded,
}: {
  resumeId: string
  /** Called on submit, before the server confirms, with the new version's ID. */
  onAdded: (version: { resumeVersionId: string }) => void
}) {
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const create = useServerFn(createResumeVersion)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<SourceMode>("markdown")
  const [markdown, setMarkdown] = useState("")
  const [scopeKind, setScopeKind] = useState<MatchingScope["kind"]>("global")
  const [jobId, setJobId] = useState("")
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [titleError, setTitleError] = useState("")
  const [sourceError, setSourceError] = useState("")
  const titleInput = useRef<HTMLInputElement>(null)
  const fileButton = useRef<HTMLButtonElement>(null)
  const markdownInput = useRef<HTMLTextAreaElement>(null)
  // Reused only by retries of one unchanged submission, so a lost response cannot create a
  // second version; cleared when the form closes or its title or source changes.
  const pending = useRef<{ requestId: string; resumeVersionId: string }>(
    undefined
  )
  const inactive = busy || !hydrated

  const createMutation = useMutation({
    mutationKey: addResumeVersionKey(resumeId),
    mutationFn: ({ submittedAt: _, ...input }: AddResumeVersionVariables) =>
      create({ data: { ...input, resumeId } }),
    onSuccess: async () => {
      pending.current = undefined
      // Matching starts once the version is ready: refresh resumes and job lists so they poll.
      await Promise.all(
        [
          profileQueryKey,
          appResumesQueryOptions.queryKey,
          jobListQueryKey,
          jobEntriesQueryOptions().queryKey,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
      )
      setOpen(false)
      setFile(undefined)
    },
  })

  if (!open)
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!hydrated}
        onClick={() => {
          setScopeKind("global")
          setJobId("")
          setMarkdown("")
          setMode("markdown")
          pending.current = undefined
          setOpen(true)
        }}
      >
        <Plus aria-hidden="true" />
        Add version
      </Button>
    )

  return (
    <form
      noValidate
      aria-busy={busy}
      aria-labelledby="add-version-heading"
      onSubmit={async (event) => {
        event.preventDefault()
        const title = String(
          new FormData(event.currentTarget).get("title") ?? ""
        ).trim()
        setError("")
        setTitleError("")
        setSourceError("")
        if (!title || title.length > 200) {
          setTitleError(
            title
              ? "Choose a version name of 200 characters or fewer."
              : "Enter a name for this version."
          )
          titleInput.current?.focus()
          return
        }
        setBusy(true)
        try {
          const matchingScope = Schema.decodeUnknownSync(matchingScopeSchema)(
            scopeKind === "job" ? { kind: "job", jobId } : { kind: "global" }
          )
          let source: CreateResumeInput["source"]
          if (mode === "markdown") {
            if (!markdown.trim()) {
              setSourceError("Enter the resume text for this version.")
              markdownInput.current?.focus()
              return
            }
            source = { markdown }
          } else {
            const picked = await resumeFileSource(file)
            if ("error" in picked) {
              setSourceError(picked.error)
              fileButton.current?.focus()
              return
            }
            source = picked.source
          }
          pending.current ??= {
            requestId: crypto.randomUUID(),
            resumeVersionId: crypto.randomUUID(),
          }
          onAdded({ resumeVersionId: pending.current.resumeVersionId })
          await createMutation.mutateAsync({
            ...pending.current,
            title,
            source,
            matchingScope,
            submittedAt: DateTime.nowUnsafe(),
          })
        } catch {
          setError(
            "This version could not be added. Check the job ID and try again."
          )
        } finally {
          setBusy(false)
        }
      }}
    >
      <Card size="sm">
        <CardContent>
          <h4 id="add-version-heading" className="mb-4 text-sm font-medium">
            Add a version
          </h4>
          <FieldGroup>
            <MatchingScopeFields
              kind={scopeKind}
              jobId={jobId}
              disabled={inactive}
              onKindChange={(kind) => {
                setScopeKind(kind)
                pending.current = undefined
              }}
              onJobIdChange={(id) => {
                setJobId(id)
                pending.current = undefined
              }}
            />
            <Field>
              <FieldLabel htmlFor="version-title">Version name</FieldLabel>
              <Input
                ref={titleInput}
                id="version-title"
                name="title"
                required
                maxLength={200}
                autoComplete="off"
                placeholder="e.g. Tuned for fintech…"
                disabled={inactive}
                aria-describedby="version-title-error"
                aria-invalid={Boolean(titleError)}
                onChange={() => {
                  setTitleError("")
                  pending.current = undefined
                }}
              />
              <FieldError id="version-title-error">{titleError}</FieldError>
            </Field>
            <FieldSet>
              <FieldLegend variant="label">Source</FieldLegend>
              <RadioGroup<SourceMode>
                value={mode}
                onValueChange={(value) => {
                  setMode(value)
                  pending.current = undefined
                  setSourceError("")
                }}
                disabled={inactive}
              >
                <Field orientation="horizontal">
                  <RadioGroupItem
                    id="version-source-markdown"
                    value="markdown"
                  />
                  <FieldLabel htmlFor="version-source-markdown">
                    Markdown
                  </FieldLabel>
                </Field>
                <Field orientation="horizontal">
                  <RadioGroupItem id="version-source-file" value="file" />
                  <FieldLabel htmlFor="version-source-file">
                    Upload a file
                  </FieldLabel>
                </Field>
              </RadioGroup>
            </FieldSet>
            {mode === "markdown" ? (
              <Field>
                <FieldLabel htmlFor="version-markdown">
                  Resume text (Markdown)
                </FieldLabel>
                <Textarea
                  ref={markdownInput}
                  id="version-markdown"
                  value={markdown}
                  onChange={(event) => {
                    setMarkdown(event.currentTarget.value)
                    pending.current = undefined
                    setSourceError("")
                  }}
                  disabled={inactive}
                  className="max-h-[32rem] font-mono text-xs"
                  aria-describedby="version-markdown-error"
                  aria-invalid={Boolean(sourceError)}
                />
                <FieldError id="version-markdown-error">
                  {sourceError}
                </FieldError>
              </Field>
            ) : (
              <ResumeFileField
                id="version-file"
                label="Version file"
                file={file}
                error={sourceError}
                disabled={inactive}
                buttonRef={fileButton}
                onSelect={(selected) => {
                  setFile(selected)
                  pending.current = undefined
                }}
                onError={(message) => {
                  setSourceError(message)
                  setError("")
                }}
              />
            )}
            <FieldError className="text-red-700 dark:text-red-300">
              {error}
            </FieldError>
            <Field orientation="horizontal">
              <Button type="submit" disabled={inactive} className="w-fit">
                <Plus aria-hidden="true" />
                {busy ? "Adding version…" : "Add version"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  pending.current = undefined
                  setOpen(false)
                }}
              >
                Cancel
              </Button>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
    </form>
  )
}
