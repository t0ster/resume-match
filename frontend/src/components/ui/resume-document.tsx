import { useEffect, useState } from "react"
import { ArrowUpRight, FileText } from "lucide-react"
import { Button } from "#components/ui/button"
import { Card, CardContent } from "#components/ui/card"
import {
  resumeFormatLabel,
  type ResumeFormat,
} from "#components/ui/resume-upload-form"

/** Displays an original resume file with a browser-only link; releases its object URL on unmount. */
export function ResumeDocument({
  file,
  format,
}: {
  file: File
  format: ResumeFormat
}) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    // Text files open as UTF-8 text instead of downloading (browsers download text/markdown).
    const objectUrl = URL.createObjectURL(
      format === "pdf"
        ? file
        : new Blob([file], { type: "text/plain;charset=utf-8" })
    )
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file, format])

  const size =
    file.size < 1024 * 1024
      ? `${Math.max(1, Math.ceil(file.size / 1024))} KB`
      : `${(file.size / (1024 * 1024)).toFixed(1)} MB`

  return (
    <Card size="sm" className="bg-muted shadow-none">
      <CardContent className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <FileText className="size-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-medium break-words">{file.name}</h3>
            <p className="mt-1 text-xs text-foreground/75">
              {resumeFormatLabel[format]} document · {size}
            </p>
          </div>
        </div>
        {url && (
          <Button
            variant="outline"
            size="sm"
            render={<a href={url} target="_blank" rel="noopener noreferrer" />}
          >
            Open {resumeFormatLabel[format]} <ArrowUpRight aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
