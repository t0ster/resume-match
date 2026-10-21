import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Mail,
  Star,
  Tag,
  X,
} from "lucide-react"
import { cn } from "cn"
import { Button } from "#components/ui/button"
import { stageLabels } from "../../model/display"
import type { Label, Triage } from "../../model/types"
import type { TriageActions } from "../../model/triage-controls"
import { IconAction } from "../shared/icon-action"
import { LabelMenu } from "../shared/label-menu"
import { StageMenu } from "../shared/stage-menu"

/** Triage controls for the open job, plus its position and newer/older navigation. */
export function JobDetailToolbar({
  triage,
  labels,
  actions,
  onMarkUnseen,
  position,
  onPrevious,
  onNext,
  onClose,
}: {
  triage: Triage
  labels: Array<Label>
  actions: TriageActions
  onMarkUnseen: () => void
  position: { index: number; total: number }
  onPrevious: (() => void) | undefined
  onNext: (() => void) | undefined
  onClose: () => void
}) {
  return (
    <div
      role="toolbar"
      aria-label="Job actions"
      className="flex h-12 shrink-0 items-center gap-0.5 border-b px-2"
    >
      <IconAction label="Back to list" onClick={onClose} className="md:hidden">
        <ArrowLeft />
      </IconAction>
      <StageMenu
        value={triage.stage}
        onChange={actions.setStage}
        trigger={
          <Button variant="outline" size="xs" className="mr-1 ml-1">
            {triage.stage ? stageLabels[triage.stage] : "Inbox"}
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </Button>
        }
      />
      <LabelMenu
        labels={labels}
        appliedLabelIds={new Set(triage.labelIds)}
        onToggle={actions.toggleLabel}
        trigger={
          <IconAction label="Label">
            <Tag />
          </IconAction>
        }
      />
      <IconAction
        label={triage.starredAt ? "Unstar (S)" : "Star (S)"}
        onClick={() => actions.setStarred(!triage.starredAt)}
      >
        <Star
          className={cn(triage.starredAt && "fill-amber-400 text-amber-500")}
        />
      </IconAction>
      <IconAction
        label={triage.hiddenAt ? "Unhide (H)" : "Hide (H)"}
        onClick={() => actions.setHidden(!triage.hiddenAt)}
      >
        {triage.hiddenAt ? <Eye /> : <EyeOff />}
      </IconAction>
      <IconAction label="Mark as unread (U)" onClick={onMarkUnseen}>
        <Mail />
      </IconAction>
      <div className="ml-auto flex items-center gap-0.5">
        <span className="mr-2 hidden text-xs text-muted-foreground tabular-nums sm:inline">
          {position.index + 1} of {position.total}
        </span>
        <IconAction
          label="Newer (K)"
          disabled={!onPrevious}
          onClick={onPrevious}
        >
          <ChevronLeft />
        </IconAction>
        <IconAction label="Older (J)" disabled={!onNext} onClick={onNext}>
          <ChevronRight />
        </IconAction>
        <IconAction
          label="Close (Esc)"
          onClick={onClose}
          className="hidden md:inline-flex"
        >
          <X />
        </IconAction>
      </div>
    </div>
  )
}
