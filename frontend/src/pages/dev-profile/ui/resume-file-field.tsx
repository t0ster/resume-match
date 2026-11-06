import { useRef, useState, type Ref } from "react"
import { FileText, Upload } from "lucide-react"
import { cn } from "cn"
import type { CreateResumeInput } from "@repo/backend/profile/schema"
import { Button } from "#components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "#components/ui/field"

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
): Promise<CreateResumeInput["source"]> {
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

/**
 * The selected file as the backend accepts it, or why it cannot be sent: empty, over 10 MB, of
 * another format, or content that does not match its format.
 */
export async function resumeFileSource(
  file: File | undefined
): Promise<{ source: CreateResumeInput["source"] } | { error: string }> {
  if (!file || file.size === 0)
    return { error: "Choose a nonempty resume file." }
  if (file.size > 10 * 1024 * 1024)
    return { error: "Choose a file no larger than 10 MB." }
  const format = resumeFormatOf(file)
  if (!format)
    return {
      error:
        "Choose a PDF, Markdown (.md) or plain-text (.txt) version of your resume.",
    }
  const error = await resumeFileError(file, format)
  return error ? { error } : { source: await sourceOf(file, format) }
}

/**
 * Resume file field: a PDF, Markdown or plain-text file chosen by picker or drag and drop.
 * Rejected selections report their reason through onError and keep the current file.
 */
export function ResumeFileField({
  id,
  label,
  file,
  error,
  disabled,
  buttonRef,
  onSelect,
  onError,
}: {
  id: string
  label: string
  file: File | undefined
  error: string
  disabled: boolean
  buttonRef: Ref<HTMLButtonElement>
  onSelect: (file: File) => void
  onError: (error: string) => void
}) {
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  function select(files: ReadonlyArray<File>) {
    const selectionError = resumeSelectionError(files)
    onError(selectionError ?? "")
    if (!selectionError && files[0]) onSelect(files[0])
  }

  return (
    <Field>
      <FieldLabel id={`${id}-label`} htmlFor={`${id}-button`}>
        {label}
      </FieldLabel>
      <input
        ref={fileInput}
        id={id}
        type="file"
        accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
        hidden
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? [])
          if (files.length) select(files)
          // Permit selecting the same file again after a failed attempt.
          event.currentTarget.value = ""
        }}
      />
      <Button
        ref={buttonRef}
        id={`${id}-button`}
        type="button"
        variant="outline"
        disabled={disabled}
        aria-labelledby={`${id}-label ${id}-action`}
        aria-describedby={`${id}-hint ${id}-status ${id}-error`}
        aria-invalid={Boolean(error)}
        className={cn(
          "h-auto w-full min-w-0 flex-col gap-3 border-dashed bg-muted/20 px-5 py-6 text-center text-sm font-normal tracking-normal whitespace-normal normal-case transition-[background-color,border-color,box-shadow]",
          dragging && "border-primary bg-primary/10 ring-2 ring-primary/25"
        )}
        onClick={() => fileInput.current?.click()}
        onDragEnter={(event) => {
          event.preventDefault()
          if (disabled || !event.dataTransfer.types.includes("Files")) return
          dragDepth.current += 1
          setDragging(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = disabled ? "none" : "copy"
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
          if (!disabled) {
            select(Array.from(event.dataTransfer.files))
          }
        }}
      >
        {file ? (
          <FileText
            className="size-6 text-muted-foreground"
            aria-hidden="true"
          />
        ) : (
          <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
        )}
        <span className="max-w-full font-medium break-words">
          {dragging
            ? "Drop your resume here"
            : file
              ? file.name
              : "Drag your resume here"}
        </span>
        <span
          id={`${id}-action`}
          className="inline-flex min-h-10 items-center justify-center bg-primary px-5 py-2 text-xs font-semibold tracking-widest text-primary-foreground uppercase"
        >
          {file ? "Change File" : "Choose Resume File"}
        </span>
      </Button>
      <FieldDescription id={`${id}-hint`}>
        PDF, Markdown (.md) or plain text (.txt) · Max 10&nbsp;MB
      </FieldDescription>
      <span
        id={`${id}-status`}
        role="status"
        className={file ? "text-sm text-muted-foreground" : "sr-only"}
      >
        {file
          ? `Selected: ${file.name} (${new Intl.NumberFormat(undefined, {
              style: "unit",
              unit: "kilobyte",
              maximumFractionDigits: 1,
            }).format(file.size / 1024)}). Ready to add.`
          : "No file selected."}
      </span>
      <FieldError id={`${id}-error`} aria-live="polite">
        {error}
      </FieldError>
    </Field>
  )
}
