import { useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { Plus } from "lucide-react"
import type { CreateResumeInput } from "@repo/backend/profile/schema"
import { Button } from "#components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "#components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "#components/ui/field"
import { Input } from "#components/ui/input"
import { createResume } from "#pages/dev-profile/api/profile.functions.ts"
import {
  jobListQueryKey,
  resumesQueryOptions as appResumesQueryOptions,
} from "#pages/app/api/app.queries.ts"
import { resumesQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import { jobEntriesQueryOptions } from "#pages/dev-ui/api/jobs.queries.ts"
import { ResumeFileField, resumeFileSource } from "./resume-file-field"

/**
 * Add resume panel: a titled PDF, Markdown or plain-text resume file. Creates a resume, refreshes
 * the resume list, then reports the new resume ID.
 * Controls stay disabled until hydration and while adding; failures show a retry message.
 */
export function AddResume({
  onAdded,
}: {
  onAdded: (resume: { resumeId: string; title: string }) => void
}) {
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const create = useServerFn(createResume)
  const [file, setFile] = useState<File>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [fileError, setFileError] = useState("")
  const [nameError, setNameError] = useState("")
  const nameInput = useRef<HTMLInputElement>(null)
  const fileButton = useRef<HTMLButtonElement>(null)
  // One resume ID: retries after a failure reuse it, so a lost response cannot create a
  // second resume. Cleared once the creation succeeds.
  const pendingResumeId = useRef<string>(undefined)
  const requestId = useRef<string>(undefined)
  const inactive = busy || !hydrated

  const createMutation = useMutation({
    mutationFn: (input: {
      title: string
      source: CreateResumeInput["source"]
    }) => {
      pendingResumeId.current ??= crypto.randomUUID()
      requestId.current ??= crypto.randomUUID()
      return create({
        data: {
          resumeId: pendingResumeId.current,
          requestId: requestId.current,
          title: input.title,
          source: input.source,
        },
      })
    },
    onSuccess: async ({ resumeId }, { title }) => {
      pendingResumeId.current = undefined
      requestId.current = undefined
      // Matching starts once the resume is ready: refresh resumes and job lists so they poll.
      await Promise.all(
        [
          resumesQueryOptions.queryKey,
          appResumesQueryOptions.queryKey,
          jobListQueryKey,
          jobEntriesQueryOptions().queryKey,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
      )
      onAdded({ resumeId, title })
    },
  })

  return (
    <form
      noValidate
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const title = String(data.get("title") ?? "").trim()
        setError("")
        setNameError("")
        if (!title) {
          setNameError("Enter a name for this resume.")
          nameInput.current?.focus()
          return
        }
        if (title.length > 200) {
          setNameError("Choose a resume name of 200 characters or fewer.")
          nameInput.current?.focus()
          return
        }
        setBusy(true)
        try {
          const picked = await resumeFileSource(file)
          if ("error" in picked) {
            setFileError(picked.error)
            fileButton.current?.focus()
            return
          }
          await createMutation.mutateAsync({ title, source: picked.source })
        } catch {
          setError("This resume could not be added. Please try again.")
        } finally {
          setBusy(false)
        }
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Add a resume</h2>
          </CardTitle>
          <CardDescription>
            Name the kind of role, then choose your resume file. Once it is
            ready, it is matched against your job list.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="resume-title">Resume name</FieldLabel>
              <Input
                ref={nameInput}
                id="resume-title"
                name="title"
                required
                maxLength={200}
                autoComplete="off"
                placeholder="e.g. Backend engineer…"
                disabled={inactive}
                aria-describedby="resume-title-hint resume-name-error"
                aria-invalid={Boolean(nameError)}
                onChange={() => setNameError("")}
              />
              <FieldDescription id="resume-title-hint">
                The kind of role you apply for, e.g. “Backend engineer”.
              </FieldDescription>
              <FieldError id="resume-name-error">{nameError}</FieldError>
            </Field>
            <ResumeFileField
              id="resume-file"
              label="Resume file"
              file={file}
              error={fileError}
              disabled={inactive}
              buttonRef={fileButton}
              onSelect={setFile}
              onError={(message) => {
                setFileError(message)
                setError("")
              }}
            />
            <FieldError className="text-red-700 dark:text-red-300">
              {error}
            </FieldError>
            <Field>
              <Button type="submit" disabled={inactive} className="w-fit">
                <Plus aria-hidden="true" />
                {busy ? "Adding resume…" : "Add resume"}
              </Button>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
    </form>
  )
}
