import { useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { FileText, Plus, Upload } from "lucide-react"
import { cn } from "cn"
import type { CreateResumeBucketInput } from "@repo/backend/api/client"
import { Button } from "#components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "#components/ui/card"
import { Checkbox } from "#components/ui/checkbox"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "#components/ui/combobox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "#components/ui/field"
import { Input } from "#components/ui/input"
import { createResumeBucket } from "#pages/dev-profile/api/profile.functions.ts"
import { resumeBucketsQueryOptions } from "#pages/dev-profile/api/profile.queries.ts"
import {
  countryOptions,
  workArrangementOptions,
} from "#pages/dev-profile/profile-options.ts"

/** Accepted resume file formats; Markdown and plain text are sent to the backend as Markdown. */
type ResumeFormat = "pdf" | "markdown" | "text"

const resumeFormatByExtension: Partial<Record<string, ResumeFormat>> = {
  pdf: "pdf",
  md: "markdown",
  markdown: "markdown",
  txt: "text",
}

function resumeFormatOf(file: File): ResumeFormat | undefined {
  const extension = file.name.toLowerCase().split(".").at(-1) ?? ""
  return resumeFormatByExtension[extension]
}

function resumeSelectionError(files: ReadonlyArray<File>): string | undefined {
  const file = files.at(0)
  if (files.length !== 1 || !file) return "Choose one resume file at a time."
  if (file.size === 0) return "Choose a nonempty resume file."
  if (file.size > 10 * 1024 * 1024) return "Choose a file no larger than 10 MB."
  if (!resumeFormatOf(file))
    return "Choose a PDF, Markdown (.md) or plain-text (.txt) version of your resume."
  return undefined
}

/** Why the file's content does not match its format; undefined when it does. */
async function resumeFileError(file: File, format: ResumeFormat) {
  try {
    if (format === "pdf") {
      return (await file.slice(0, 5).text()) === "%PDF-"
        ? undefined
        : "This file could not be recognized as a PDF. Choose another file."
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer()
    )
    return text.trim()
      ? undefined
      : "This file has no readable text. Choose a UTF-8 text file with your resume."
  } catch (error) {
    return error instanceof TypeError
      ? "This file has no readable text. Choose a UTF-8 text file with your resume."
      : "Your file could not be read. Please choose it again."
  }
}

/** The file as the backend accepts it: PDF as base64, Markdown and plain text as Markdown. */
async function sourceOf(
  file: File,
  format: ResumeFormat
): Promise<CreateResumeBucketInput["source"]> {
  if (format !== "pdf") return { markdown: await file.text() }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Read failed"))
    reader.readAsDataURL(file)
  })
  // "data:application/pdf;base64,<data>"
  return { pdfBase64: dataUrl.slice(dataUrl.indexOf(",") + 1) }
}

type CountryOption = (typeof countryOptions)[number]

/**
 * Add resume panel: a titled PDF, Markdown or plain-text resume file, country and
 * work arrangements. Creates a resume bucket with its original resume, refreshes the bucket list,
 * then reports the new bucket ID.
 * Controls stay disabled until hydration and while adding; failures show a retry message.
 */
export function AddResume({
  onAdded,
}: {
  onAdded: (bucket: { bucketId: string; title: string }) => void
}) {
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const create = useServerFn(createResumeBucket)
  const [file, setFile] = useState<File>()
  const [country, setCountry] = useState<CountryOption | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [fileError, setFileError] = useState("")
  const [nameError, setNameError] = useState("")
  const [countryError, setCountryError] = useState("")
  const [arrangementsError, setArrangementsError] = useState("")
  const [dragging, setDragging] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)
  const countryInput = useRef<HTMLInputElement>(null)
  const firstArrangement = useRef<HTMLButtonElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const fileButton = useRef<HTMLButtonElement>(null)
  const dragDepth = useRef(0)
  // One creation request: retries after a failure reuse it, so a lost response cannot create a
  // second bucket. Cleared once the creation succeeds.
  const requestId = useRef<string>(undefined)
  const inactive = busy || !hydrated

  function selectResumeFile(files: ReadonlyArray<File>) {
    const selectionError = resumeSelectionError(files)
    setFileError(selectionError ?? "")
    setError("")
    // Keep the current selection if a replacement is rejected.
    if (!selectionError) setFile(files[0])
  }

  const createMutation = useMutation({
    mutationFn: async (input: {
      title: string
      file: File
      format: ResumeFormat
      country: string
      workArrangements: Array<string>
    }) => {
      requestId.current ??= crypto.randomUUID()
      // The original resume reuses the bucket ID.
      const id = crypto.randomUUID()
      return create({
        data: {
          requestId: requestId.current,
          bucketId: id,
          resumeId: id,
          title: input.title,
          country: input.country,
          locationTypes: workArrangementOptions
            .filter((option) => input.workArrangements.includes(option.value))
            .map((option) => option.value),
          source: await sourceOf(input.file, input.format),
        },
      })
    },
    onSuccess: async ({ bucketId }, { title }) => {
      requestId.current = undefined
      await queryClient.invalidateQueries({
        queryKey: resumeBucketsQueryOptions.queryKey,
      })
      onAdded({ bucketId, title })
    },
  })

  return (
    <form
      noValidate
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const arrangements = data.getAll("workArrangement").map(String)
        const title = String(data.get("title") ?? "").trim()
        setError("")
        setNameError("")
        setCountryError("")
        setArrangementsError("")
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
        if (!file || file.size === 0) {
          setFileError("Choose a nonempty resume file.")
          fileButton.current?.focus()
          return
        }
        if (file.size > 10 * 1024 * 1024) {
          setFileError("Choose a file no larger than 10 MB.")
          fileButton.current?.focus()
          return
        }
        const format = resumeFormatOf(file)
        if (!format) {
          setFileError(
            "Choose a PDF, Markdown (.md) or plain-text (.txt) version of your resume."
          )
          fileButton.current?.focus()
          return
        }
        if (!country) {
          setCountryError("Choose your country of residence.")
          countryInput.current?.focus()
          return
        }
        if (arrangements.length === 0) {
          setArrangementsError("Choose at least one work arrangement.")
          firstArrangement.current?.focus()
          return
        }
        setBusy(true)
        try {
          const contentError = await resumeFileError(file, format)
          if (contentError) {
            setFileError(contentError)
            fileButton.current?.focus()
            return
          }
          await createMutation.mutateAsync({
            title,
            file,
            format,
            country: country.code,
            workArrangements: arrangements,
          })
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
            Name the kind of role, choose your resume file, then add your work
            preferences.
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
            <Field>
              <FieldLabel id="resume-file-label" htmlFor="resume-file-button">
                Resume file
              </FieldLabel>
              <input
                ref={fileInput}
                id="resume-file"
                name="resume"
                type="file"
                accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
                hidden
                disabled={inactive}
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? [])
                  if (files.length) selectResumeFile(files)
                  // Permit selecting the same file again after a failed attempt.
                  event.currentTarget.value = ""
                }}
              />
              <Button
                ref={fileButton}
                id="resume-file-button"
                type="button"
                variant="outline"
                disabled={inactive}
                aria-labelledby="resume-file-label resume-file-action"
                aria-describedby="resume-file-hint resume-file-status resume-file-error"
                aria-invalid={Boolean(fileError)}
                className={cn(
                  "h-auto w-full min-w-0 flex-col gap-3 border-dashed bg-muted/20 px-5 py-6 text-center text-sm font-normal tracking-normal whitespace-normal normal-case transition-[background-color,border-color,box-shadow]",
                  dragging &&
                    "border-primary bg-primary/10 ring-2 ring-primary/25"
                )}
                onClick={() => fileInput.current?.click()}
                onDragEnter={(event) => {
                  event.preventDefault()
                  if (inactive || !event.dataTransfer.types.includes("Files"))
                    return
                  dragDepth.current += 1
                  setDragging(true)
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = inactive ? "none" : "copy"
                }}
                onDragLeave={(event) => {
                  event.preventDefault()
                  dragDepth.current = Math.max(0, dragDepth.current - 1)
                  if (dragDepth.current === 0) setDragging(false)
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  dragDepth.current = 0
                  setDragging(false)
                  if (!inactive) {
                    selectResumeFile(Array.from(event.dataTransfer.files))
                  }
                }}
              >
                {file ? (
                  <FileText
                    className="size-6 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : (
                  <Upload
                    className="size-6 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <span className="max-w-full font-medium break-words">
                  {dragging
                    ? "Drop your resume here"
                    : file
                      ? file.name
                      : "Drag your resume here"}
                </span>
                <span
                  id="resume-file-action"
                  className="inline-flex min-h-10 items-center justify-center bg-primary px-5 py-2 text-xs font-semibold tracking-widest text-primary-foreground uppercase"
                >
                  {file ? "Change File" : "Choose Resume File"}
                </span>
              </Button>
              <FieldDescription id="resume-file-hint">
                PDF, Markdown (.md) or plain text (.txt) · Max 10&nbsp;MB
              </FieldDescription>
              <span
                id="resume-file-status"
                role="status"
                className={file ? "text-sm text-muted-foreground" : "sr-only"}
              >
                {file
                  ? `Selected: ${file.name} (${new Intl.NumberFormat(
                      undefined,
                      {
                        style: "unit",
                        unit: "kilobyte",
                        maximumFractionDigits: 1,
                      }
                    ).format(file.size / 1024)}). Ready to add.`
                  : "No file selected."}
              </span>
              <FieldError id="resume-file-error" aria-live="polite">
                {fileError}
              </FieldError>
            </Field>
            <Field>
              <FieldLabel id="resume-country-label" htmlFor="resume-country">
                Country of residence
              </FieldLabel>
              <Combobox
                modal={false}
                items={countryOptions}
                value={country}
                onValueChange={(value) => {
                  setCountry(value)
                  setCountryError("")
                }}
                itemToStringLabel={(item) => item.name}
                itemToStringValue={(item) => item.code}
                name="country"
                required
                disabled={inactive}
              >
                <ComboboxInput
                  ref={countryInput}
                  id="resume-country"
                  aria-labelledby="resume-country-label"
                  placeholder="Search countries…"
                  aria-describedby="country-hint resume-country-error"
                  aria-invalid={Boolean(countryError)}
                  className="w-full"
                  showClear
                />
                <ComboboxContent
                  role="region"
                  aria-label="Country search results"
                >
                  <ComboboxEmpty className="text-foreground/75">
                    No countries found.
                  </ComboboxEmpty>
                  <ComboboxList aria-label="Countries">
                    {(item: CountryOption) => (
                      <ComboboxItem key={item.code} value={item}>
                        {item.name}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
              <FieldDescription id="country-hint">
                Where you currently live, not your nationality.
              </FieldDescription>
              <FieldError id="resume-country-error">{countryError}</FieldError>
            </Field>
            <FieldSet aria-describedby="arrangements-hint resume-arrangements-error">
              <FieldLegend>How would you like to work?</FieldLegend>
              <FieldDescription id="arrangements-hint">
                Choose at least one. Select all arrangements you would consider.
              </FieldDescription>
              <FieldGroup className="grid gap-3 sm:grid-cols-3">
                {workArrangementOptions.map((arrangement) => (
                  <FieldLabel
                    key={arrangement.value}
                    htmlFor={`arrangement-${arrangement.value}`}
                  >
                    <Field orientation="horizontal">
                      <Checkbox
                        ref={
                          arrangement.value === workArrangementOptions[0].value
                            ? firstArrangement
                            : undefined
                        }
                        id={`arrangement-${arrangement.value}`}
                        aria-labelledby={`arrangement-${arrangement.value}-title`}
                        aria-describedby={`arrangement-${arrangement.value}-description`}
                        name="workArrangement"
                        value={arrangement.value}
                        disabled={inactive}
                        onCheckedChange={() => setArrangementsError("")}
                      />
                      <FieldContent>
                        <FieldTitle
                          id={`arrangement-${arrangement.value}-title`}
                        >
                          {arrangement.label}
                        </FieldTitle>
                        <FieldDescription
                          id={`arrangement-${arrangement.value}-description`}
                          className="text-xs text-foreground/75"
                        >
                          {arrangement.description}
                        </FieldDescription>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                ))}
              </FieldGroup>
              <FieldError id="resume-arrangements-error">
                {arrangementsError}
              </FieldError>
            </FieldSet>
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
