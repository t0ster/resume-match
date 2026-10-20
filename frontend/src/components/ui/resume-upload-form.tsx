import { useState } from "react"
import { Plus, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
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
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** Selected PDF and work preferences; the form reads the file but does not upload it. */
export type ResumeUploadInput = {
  file: File
  country: string
  workArrangements: Array<string>
}

type CountryOption = { code: string; name: string }
type WorkArrangementOption = {
  value: string
  label: string
  description: string
}

/** PDF resume form built from shadcn controls, with searchable country selection. */
export function ResumeUploadForm({
  countries,
  workArrangements,
  onAdd,
}: {
  countries: Array<CountryOption>
  workArrangements: ReadonlyArray<WorkArrangementOption>
  onAdd: (input: ResumeUploadInput) => void
}) {
  const [file, setFile] = useState<File>()
  const [country, setCountry] = useState<CountryOption | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  return (
    <form
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const arrangements = data.getAll("workArrangement").map(String)
        setError("")
        if (!file || file.size === 0) {
          setError("Choose a nonempty PDF resume.")
          return
        }
        if (file.size > 10 * 1024 * 1024) {
          setError("Choose a PDF no larger than 10 MB.")
          return
        }
        if (
          !file.name.toLowerCase().endsWith(".pdf") ||
          (file.type && file.type !== "application/pdf")
        ) {
          setError(
            "This file is not a PDF. Choose a PDF version of your resume."
          )
          return
        }
        if (!country || arrangements.length === 0) {
          setError("Select your country and at least one work arrangement.")
          return
        }
        setBusy(true)
        try {
          const header = await file.slice(0, 5).text()
          if (header !== "%PDF-") {
            setError(
              "This file could not be recognized as a PDF. Choose another file."
            )
            return
          }
          onAdd({ file, country: country.code, workArrangements: arrangements })
        } catch {
          setError("Your file could not be read. Please choose it again.")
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
            Start with your PDF, then add your work preferences.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="resume-file">Resume PDF</FieldLabel>
              <Card
                size="sm"
                className="border border-dashed bg-muted/30 shadow-none"
              >
                <CardContent className="space-y-4">
                  <Upload className="size-6" aria-hidden="true" />
                  <FieldDescription id="resume-file-hint">
                    PDF format, up to 10 MB.
                  </FieldDescription>
                  <Input
                    id="resume-file"
                    name="resume"
                    type="file"
                    accept=".pdf,application/pdf"
                    required
                    disabled={busy}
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
                disabled={busy}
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
                        disabled={busy}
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
              <Button type="submit" disabled={busy} className="w-fit">
                <Plus aria-hidden="true" />
                {busy ? "Checking PDF…" : "Add resume"}
              </Button>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
    </form>
  )
}
