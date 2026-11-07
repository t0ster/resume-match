import { useEffect, useRef, useState } from "react"
import type { ReactElement } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Eye, FileDown } from "lucide-react"
import { toast } from "sonner"
import { Button } from "#components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "#components/ui/dialog"
import { Spinner } from "#components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import { exportResumeVersionPdf } from "#pages/app/api/app.functions.ts"
import { resumePreviewQueryOptions } from "#pages/app/api/app.queries.ts"
import type { ResumeExportRefusal } from "#pages/app/api/app.queries.ts"

const slowNote = "The first export of a version can take about half a minute."

/** One toast for a failed export: a template mismatch lists what does not fit. */
function toastExportFailure(error: unknown) {
  const refusal =
    typeof error === "object" &&
    error !== null &&
    "_tag" in error &&
    error._tag === "ResumeNotExportable"
      ? (error as ResumeExportRefusal)
      : undefined
  if (!refusal) {
    toast.error("Export failed. Try again.")
    return
  }
  const details = [
    refusal.missingFields.length > 0 &&
      `Missing fields: ${refusal.missingFields.join(", ")}`,
    refusal.unsupportedSections.length > 0 &&
      `Unsupported sections: ${refusal.unsupportedSections.join(", ")}`,
  ].filter(Boolean)
  toast.error("This version doesn't fit the resume template", {
    description: details.join(". ") || undefined,
  })
}

function IconAction({
  label,
  children,
  ...props
}: {
  label: string
  children: ReactElement
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Preview and Save-as-PDF buttons for a ready resume version. */
export function ResumeExportActions({
  resumeVersionId,
  versionTitle,
}: {
  resumeVersionId: string
  versionTitle: string
}) {
  const client = useQueryClient()
  const options = resumePreviewQueryOptions(resumeVersionId)
  // Reads what the click fetches; the click owns fetching so its failure toasts exactly once.
  const preview = useQuery({ ...options, enabled: false })
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const latestAction = useRef(0)
  const mounted = useRef(false)
  // Set in the body, cleared in cleanup: StrictMode's replayed mount ends mounted.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  /** Starts an action; its check passes only while it is the latest action of a mounted panel. */
  const startAction = () => {
    const action = ++latestAction.current
    return () => mounted.current && action === latestAction.current
  }

  const openPreview = () => {
    const isLatest = startAction()
    setOpen(true)
    client.fetchQuery(options).catch((error: unknown) => {
      // A stale failure must not toast or close a dialog a later action opened.
      if (!isLatest()) return
      setOpen(false)
      toastExportFailure(error)
    })
  }

  const savePdf = async () => {
    const isLatest = startAction()
    setSaving(true)
    try {
      const result = await exportResumeVersionPdf({ data: { resumeVersionId } })
      if (result._tag === "ResumeNotExportable") {
        if (isLatest()) toastExportFailure(result)
        return
      }
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(result.pdf)], { type: "application/pdf" })
      )
      const link = document.createElement("a")
      link.href = url
      link.download = `${result.name} - ${versionTitle}.pdf`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      if (isLatest()) toastExportFailure(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <IconAction label="Preview resume" onClick={openPreview}>
        <Eye aria-hidden="true" />
      </IconAction>
      <IconAction
        label="Save resume as PDF"
        disabled={saving}
        onClick={() => void savePdf()}
      >
        {saving ? (
          <Spinner aria-hidden="true" />
        ) : (
          <FileDown aria-hidden="true" />
        )}
      </IconAction>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[90vh] flex-col gap-4 sm:max-w-[calc(210mm+3rem)]">
          <DialogHeader>
            <DialogTitle>Preview: {versionTitle}</DialogTitle>
          </DialogHeader>
          {preview.data ? (
            <iframe
              sandbox=""
              srcDoc={preview.data.html}
              title={`Resume preview: ${versionTitle}`}
              className="min-h-0 w-full flex-1 border bg-white"
            />
          ) : (
            <p
              role="status"
              className="flex items-center gap-2 text-muted-foreground"
            >
              <Spinner aria-hidden="true" />
              Rendering preview… {slowNote}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
