import { useEffect, useState } from "react"
import {
  ArrowUpRight,
  FileText,
  Plus,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { resumeCountryOptions, resumeWorkArrangements } from "./profile-options"

type ProfileResume = {
  id: string
  file: File
  country: string
  workArrangements: Array<string>
}

type ProfileView = { kind: "create" } | { kind: "resume"; id: string }

const fieldClassName =
  "w-full border bg-background px-3 py-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
const maxResumeBytes = 10 * 1024 * 1024

function countryName(code: string) {
  return (
    resumeCountryOptions.find((country) => country.code === code)?.name ?? code
  )
}

function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.ceil(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Resume management widget; PDF files and preferences stay in browser memory, with no backend calls. */
export function ProfileWidget() {
  const [resumes, setResumes] = useState<Array<ProfileResume>>([])
  const [view, setView] = useState<ProfileView>({ kind: "create" })
  const [announcement, setAnnouncement] = useState("")
  const selected =
    view.kind === "resume"
      ? resumes.find((resume) => resume.id === view.id)
      : undefined

  function addResume(resume: ProfileResume) {
    setResumes((current) => [...current, resume])
    setView({ kind: "resume", id: resume.id })
    setAnnouncement(`${resume.file.name} added.`)
  }

  function removeResume(resume: ProfileResume) {
    const remaining = resumes.filter((item) => item.id !== resume.id)
    setResumes(remaining)
    const next = remaining.at(0)
    setView(next ? { kind: "resume", id: next.id } : { kind: "create" })
    setAnnouncement(`${resume.file.name} removed.`)
  }

  return (
    <main className="mx-auto min-h-svh max-w-6xl px-5 py-10 sm:px-10 sm:py-16">
      <header className="mb-10 space-y-4 border-b pb-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase">
          <UserRound className="size-4" aria-hidden="true" />
          Resume match / Profile
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Your resumes
        </h1>
        <p className="max-w-xl text-sm leading-6 text-muted-foreground">
          Add your resume and tell us where and how you want to work.
        </p>
      </header>
      <div className="grid items-start gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Resumes" className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Resumes{" "}
              <span className="ml-1 text-muted-foreground">
                ({resumes.length})
              </span>
            </h2>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Add another resume"
              onClick={() => setView({ kind: "create" })}
            >
              <Plus aria-hidden="true" />
            </Button>
          </div>
          {resumes.length === 0 ? (
            <div className="border border-dashed p-5">
              <FileText className="mb-3 size-5" aria-hidden="true" />
              <p className="text-sm font-medium">
                Your next opportunity starts here.
              </p>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Add a resume to keep your experience and work preferences
                together.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {resumes.map((resume) => (
                <li key={resume.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === resume.id}
                    onClick={() => setView({ kind: "resume", id: resume.id })}
                    className="flex w-full items-start gap-3 border p-4 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:bg-muted"
                  >
                    <FileText
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium break-words">
                        {resume.file.name}
                      </span>
                      <span className="mt-1 block text-xs text-foreground/75">
                        {countryName(resume.country)} · PDF
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="min-w-0 border p-5 sm:p-8">
          {view.kind === "create" ? (
            <ResumeForm onAdd={addResume} />
          ) : selected ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
                <div className="min-w-0">
                  <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                    Resume
                  </p>
                  <h2 className="text-2xl font-semibold break-words">
                    {selected.file.name}
                  </h2>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  className="text-red-700 dark:text-red-300"
                  onClick={() => removeResume(selected)}
                >
                  <Trash2 aria-hidden="true" /> Remove
                </Button>
              </div>
              <dl className="grid gap-5 border-b py-6 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">
                    Country of residence
                  </dt>
                  <dd className="mt-1">{countryName(selected.country)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Work arrangements</dt>
                  <dd className="mt-1">
                    {selected.workArrangements
                      .map(
                        (value) =>
                          resumeWorkArrangements.find(
                            (option) => option.value === value
                          )?.label
                      )
                      .join(", ")}
                  </dd>
                </div>
              </dl>
              <ResumeDocument key={selected.id} file={selected.file} />
            </>
          ) : null}
        </section>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </main>
  )
}

function ResumeDocument({ file }: { file: File }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-4 bg-muted p-5">
      <div className="flex min-w-0 items-center gap-3">
        <FileText className="size-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="text-sm font-medium break-words">{file.name}</h3>
          <p className="mt-1 text-xs text-foreground/75">
            PDF document · {fileSize(file.size)}
          </p>
        </div>
      </div>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Open PDF <ArrowUpRight className="size-4" aria-hidden="true" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
    </div>
  )
}

function ResumeForm({ onAdd }: { onAdd: (resume: ProfileResume) => void }) {
  const [file, setFile] = useState<File>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  return (
    <form
      className="space-y-7"
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const country = String(data.get("country") ?? "")
        const workArrangements = data.getAll("workArrangement").map(String)
        setError("")
        if (!file || file.size === 0) {
          setError("Choose a nonempty PDF resume.")
          return
        }
        if (file.size > maxResumeBytes) {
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
        if (!country || workArrangements.length === 0) {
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
          onAdd({ id: crypto.randomUUID(), file, country, workArrangements })
        } catch {
          setError("Your file could not be read. Please choose it again.")
        } finally {
          setBusy(false)
        }
      }}
    >
      <div>
        <h2 className="text-xl font-semibold">Add a resume</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Start with your PDF, then add your work preferences.
        </p>
      </div>
      <fieldset disabled={busy} className="space-y-7">
        <div className="space-y-3">
          <label htmlFor="resume-file" className="block text-sm font-medium">
            Resume PDF
          </label>
          <div className="border border-dashed bg-muted/30 p-5 sm:p-6">
            <Upload className="mb-3 size-6" aria-hidden="true" />
            <p className="mb-1 text-sm font-medium">Choose your resume</p>
            <p
              id="resume-file-hint"
              className="mb-4 text-xs leading-5 text-muted-foreground"
            >
              PDF format, up to 10 MB.
            </p>
            <input
              id="resume-file"
              name="resume"
              type="file"
              accept=".pdf,application/pdf"
              required
              aria-describedby="resume-file-hint resume-error"
              onChange={(event) => {
                setFile(event.currentTarget.files?.item(0) ?? undefined)
                setError("")
              }}
              className="block w-full min-w-0 text-sm text-foreground/75 outline-none file:mr-4 file:cursor-pointer file:border file:border-border file:bg-background file:px-4 file:py-2 file:font-medium file:text-foreground hover:file:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          {file && (
            <p className="text-xs text-muted-foreground">
              {fileSize(file.size)} selected
            </p>
          )}
        </div>
        <div className="space-y-2">
          <label htmlFor="resume-country" className="block text-sm font-medium">
            Country of residence
          </label>
          <select
            id="resume-country"
            name="country"
            required
            defaultValue=""
            autoComplete="country"
            aria-describedby="country-hint"
            className={fieldClassName}
          >
            <option value="" disabled>
              Select your country
            </option>
            {resumeCountryOptions.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
          <p
            id="country-hint"
            className="text-xs leading-5 text-muted-foreground"
          >
            Where you currently live, not your nationality.
          </p>
        </div>
        <fieldset aria-describedby="arrangements-hint">
          <legend className="text-sm font-medium">
            How would you like to work?
          </legend>
          <p
            id="arrangements-hint"
            className="mt-2 mb-3 text-xs leading-5 text-muted-foreground"
          >
            Select all arrangements you would consider.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {resumeWorkArrangements.map((arrangement) => (
              <label
                key={arrangement.value}
                className="flex cursor-pointer items-start gap-3 border p-4 has-checked:border-foreground has-checked:bg-muted"
              >
                <input
                  type="checkbox"
                  name="workArrangement"
                  value={arrangement.value}
                  className="mt-0.5 size-4 shrink-0 accent-foreground"
                />
                <span>
                  <span className="block text-sm font-medium">
                    {arrangement.label}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-foreground/75">
                    {arrangement.description}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>
      <p
        id="resume-error"
        role="alert"
        className="text-sm text-red-700 dark:text-red-300"
      >
        {error}
      </p>
      <Button type="submit" disabled={busy}>
        <Plus aria-hidden="true" />
        {busy ? "Checking PDF…" : "Add resume"}
      </Button>
    </form>
  )
}
