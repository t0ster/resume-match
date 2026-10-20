import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useHydrated } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { Plus, Upload } from "lucide-react"
import type { CreateCandidateInput } from "@repo/backend/api/client"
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
import { createResume } from "#features/profile/api/profile.functions"
import { resumesQueryOptions } from "#features/profile/api/profile.queries"
import {
  resumeCountryOptions,
  resumeWorkArrangements,
} from "#features/profile/profile-options"

/** Accepted resume file formats; Markdown and plain text are sent to the backend as Markdown. */
type ResumeFormat = "pdf" | "markdown" | "text"

const resumeFormatByExtension: Record<string, ResumeFormat> = {
  pdf: "pdf",
  md: "markdown",
  markdown: "markdown",
  txt: "text",
}

function resumeFormatOf(file: File): ResumeFormat | undefined {
  const extension = file.name.toLowerCase().split(".").at(-1) ?? ""
  return resumeFormatByExtension[extension]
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
async function resumeOf(
  file: File,
  format: ResumeFormat
): Promise<CreateCandidateInput["resume"]> {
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

type CountryOption = (typeof resumeCountryOptions)[number]

/**
 * Add resume widget: a titled PDF, Markdown or plain-text resume with country and work
 * arrangements. Creates the resume, refreshes the resume list, then reports the new ID.
 * Controls stay disabled until hydration and while adding; failures show a retry message.
 */
export function AddResume({
  onAdded,
}: {
  onAdded: (resume: { candidateId: string; title: string }) => void
}) {
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const create = useServerFn(createResume)
  const [file, setFile] = useState<File>()
  const [country, setCountry] = useState<CountryOption | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const inactive = busy || !hydrated

  const createMutation = useMutation({
    mutationFn: async (input: {
      title: string
      file: File
      format: ResumeFormat
      country: string
      workArrangements: Array<string>
    }) =>
      create({
        data: {
          title: input.title,
          metadata: {
            // A new ID per attempt: the backend replays results per candidate ID.
            id: crypto.randomUUID(),
            country: input.country,
            locationTypes: resumeWorkArrangements
              .filter((option) => input.workArrangements.includes(option.value))
              .map((option) => option.value),
          },
          resume: await resumeOf(input.file, input.format),
        },
      }),
    onSuccess: async ({ candidateId }, { title }) => {
      await queryClient.invalidateQueries({
        queryKey: resumesQueryOptions.queryKey,
      })
      onAdded({ candidateId, title })
    },
  })

  return (
    <form
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const arrangements = data.getAll("workArrangement").map(String)
        const title = String(data.get("title") ?? "").trim()
        setError("")
        if (!title) {
          setError("Enter a title for this resume.")
          return
        }
        if (!file || file.size === 0) {
          setError("Choose a nonempty resume file.")
          return
        }
        if (file.size > 10 * 1024 * 1024) {
          setError("Choose a file no larger than 10 MB.")
          return
        }
        const format = resumeFormatOf(file)
        if (!format) {
          setError(
            "Choose a PDF, Markdown (.md) or plain-text (.txt) version of your resume."
          )
          return
        }
        if (!country || arrangements.length === 0) {
          setError("Select your country and at least one work arrangement.")
          return
        }
        setBusy(true)
        try {
          const fileError = await resumeFileError(file, format)
          if (fileError) {
            setError(fileError)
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
          setError("Your resume could not be added. Please try again.")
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
            Name your resume, choose its file, then add your work preferences.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="resume-title">Title</FieldLabel>
              <Input
                id="resume-title"
                name="title"
                required
                maxLength={200}
                autoComplete="off"
                placeholder="e.g. Backend engineer…"
                disabled={inactive}
                aria-describedby="resume-title-hint"
              />
              <FieldDescription id="resume-title-hint">
                Your own label for this resume.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="resume-file">Resume file</FieldLabel>
              <Card
                size="sm"
                className="border border-dashed bg-muted/30 shadow-none"
              >
                <CardContent className="space-y-4">
                  <Upload className="size-6" aria-hidden="true" />
                  <FieldDescription id="resume-file-hint">
                    PDF, Markdown (.md) or plain text (.txt), up to 10 MB.
                  </FieldDescription>
                  <Input
                    id="resume-file"
                    name="resume"
                    type="file"
                    accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
                    required
                    disabled={inactive}
                    aria-describedby="resume-file-hint"
                    onChange={(event) => {
                      setFile(event.currentTarget.files?.item(0) ?? undefined)
                      setError("")
                    }}
                  />
                </CardContent>
              </Card>
            </Field>
            <Field>
              <FieldLabel id="resume-country-label" htmlFor="resume-country">
                Country of residence
              </FieldLabel>
              <Combobox
                modal={false}
                items={resumeCountryOptions}
                value={country}
                onValueChange={setCountry}
                itemToStringLabel={(item) => item.name}
                itemToStringValue={(item) => item.code}
                name="country"
                required
                disabled={inactive}
              >
                <ComboboxInput
                  id="resume-country"
                  aria-labelledby="resume-country-label"
                  placeholder="Search countries…"
                  aria-describedby="country-hint"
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
            </Field>
            <FieldSet aria-describedby="arrangements-hint">
              <FieldLegend>How would you like to work?</FieldLegend>
              <FieldDescription id="arrangements-hint">
                Select all arrangements you would consider.
              </FieldDescription>
              <FieldGroup className="grid gap-3 sm:grid-cols-3">
                {resumeWorkArrangements.map((arrangement) => (
                  <FieldLabel
                    key={arrangement.value}
                    htmlFor={`arrangement-${arrangement.value}`}
                  >
                    <Field orientation="horizontal">
                      <Checkbox
                        id={`arrangement-${arrangement.value}`}
                        aria-labelledby={`arrangement-${arrangement.value}-title`}
                        aria-describedby={`arrangement-${arrangement.value}-description`}
                        name="workArrangement"
                        value={arrangement.value}
                        disabled={inactive}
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
