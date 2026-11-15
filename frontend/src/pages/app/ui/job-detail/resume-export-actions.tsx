import { useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { FileDown } from "lucide-react"
import type { ResumeTemplateId } from "@repo/backend/resume-export/schema"
import { toast } from "sonner"
import { Button } from "#components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "#components/ui/dialog"
import { Spinner } from "#components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group"
import { exportResumeVersionPdf } from "#pages/app/api/app.functions.ts"
import { resumePreviewQueryOptions } from "#pages/app/api/app.queries.ts"
import type { ResumeExportRefusal } from "#pages/app/api/app.queries.ts"
import { IconAction } from "../shared/icon-action"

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
  toast.error("This version doesn't fit the resume templates", {
    description: details.join(". ") || undefined,
  })
}

const templates: ReadonlyArray<{ id: ResumeTemplateId; name: string }> = [
  { id: "a", name: "A" },
  { id: "b", name: "B" },
  { id: "c", name: "C" },
]

const templateStorageKey = "resume-match:resume-template"

/** The last template the user picked, or A. */
function rememberedTemplate(): ResumeTemplateId {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(templateStorageKey)
  } catch {
    // Storage denied: fall back to the default.
  }
  return templates.find(({ id }) => id === stored)?.id ?? "a"
}

/** An Export-as-PDF button for a ready resume version: a template preview dialog that saves the PDF. */
export function ResumeExportActions({
  resumeVersionId,
  versionTitle,
}: {
  resumeVersionId: string
  versionTitle: string
}) {
  const client = useQueryClient()
  const [template, setTemplate] = useState<ResumeTemplateId>("a")
  // Reads what the actions fetch; the actions own fetching so a failure toasts exactly once.
  const preview = useQuery({
    ...resumePreviewQueryOptions(resumeVersionId, template),
    enabled: false,
  })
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

  const showPreview = (next: ResumeTemplateId) => {
    const isLatest = startAction()
    setTemplate(next)
    setOpen(true)
    client
      .fetchQuery(resumePreviewQueryOptions(resumeVersionId, next))
      .catch((error: unknown) => {
        // A stale failure must not toast or close a dialog a later action opened.
        if (!isLatest()) return
        setOpen(false)
        toastExportFailure(error)
      })
  }

  const selectTemplate = (next: ResumeTemplateId) => {
    try {
      localStorage.setItem(templateStorageKey, next)
    } catch {
      // Storage denied or full: the pick lasts until the page reloads.
    }
    showPreview(next)
  }

  const savePdf = async () => {
    const isLatest = startAction()
    setSaving(true)
    try {
      const result = await exportResumeVersionPdf({
        data: { resumeVersionId, template },
      })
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
      <IconAction
        type="button"
        label="Export as PDF…"
        onClick={() => showPreview(rememberedTemplate())}
      >
        <FileDown aria-hidden="true" />
      </IconAction>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[90vh] flex-col gap-4 sm:max-w-[calc(210mm+3rem)]">
          <DialogHeader>
            <DialogTitle>Preview: {versionTitle}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Template</span>
            <ToggleGroup
              variant="outline"
              spacing={0}
              aria-label="Template"
              value={[template]}
              onValueChange={(value: string[]) => {
                const next = templates.find(({ id }) => id === value[0])
                if (next) selectTemplate(next.id)
              }}
            >
              {templates.map(({ id, name }) => (
                <ToggleGroupItem
                  key={id}
                  value={id}
                  aria-label={`Template ${name}`}
                >
                  {name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button
              type="button"
              className="ml-auto"
              disabled={saving}
              onClick={() => void savePdf()}
            >
              {saving ? (
                <Spinner aria-hidden="true" />
              ) : (
                <FileDown aria-hidden="true" />
              )}
              Save as PDF
            </Button>
          </div>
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
