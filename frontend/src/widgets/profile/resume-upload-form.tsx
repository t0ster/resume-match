import { useState } from "react"
import { Plus, Upload } from "lucide-react"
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

/** Accepted resume file formats; Markdown and plain text are sent to the backend as Markdown. */
export type ResumeFormat = "pdf" | "markdown" | "text"

/** Title, selected resume file and work preferences; the form reads the file but does not upload it. */
export type ResumeUploadInput = {
  title: string
  file: File
  format: ResumeFormat
  country: string
  workArrangements: Array<string>
}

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

type CountryOption = { code: string; name: string }
type WorkArrangementOption = {
  value: string
  label: string
  description: string
}

/**
 * Titled PDF, Markdown or plain-text resume form built from shadcn controls, with searchable
 * country selection. Stays busy until `onAdd` settles; a rejection shows a retry message.
 */
export function ResumeUploadForm({
  countries,
  workArrangements,
  disabled = false,
  onAdd,
}: {
  countries: Array<CountryOption>
  workArrangements: ReadonlyArray<WorkArrangementOption>
  /** Disables every control, e.g. until the page is hydrated. */
  disabled?: boolean
  onAdd: (input: ResumeUploadInput) => Promise<void>
}) {
  const [file, setFile] = useState<File>()
  const [country, setCountry] = useState<CountryOption | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const inactive = busy || disabled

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
          await onAdd({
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
                items={countries}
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
                {workArrangements.map((arrangement) => (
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
