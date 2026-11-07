import { CircleAlert, FileText, LoaderCircle } from "lucide-react"
import { cn } from "cn"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "#components/ui/tooltip"
import type { ResumePickerItem } from "../../model/types"

/**
 * Resume scopes: All resumes first, then each resume by title, oldest first, each with its job
 * count. Choosing a scope filters and scores the job list; it never changes triage.
 * Collapsed, one icon button opens the same scopes as a menu.
 */
export function ResumeList({
  resumes,
  resumeId,
  onChange,
  countOf,
  collapsed = false,
}: {
  resumes: ReadonlyArray<ResumePickerItem>
  /** Undefined for All resumes. */
  resumeId: string | undefined
  onChange: (resumeId: string | undefined) => void
  /** Jobs in a scope (undefined: all resumes); undefined while no job list is shown. */
  countOf: ((resumeId: string | undefined) => number) | undefined
  collapsed?: boolean
}) {
  const scopes = [
    { id: undefined, name: "All resumes" },
    ...resumes.map((resume) => ({ id: resume.id, name: resume.title })),
  ]
  const current =
    scopes.find((scope) => scope.id === resumeId)?.name ?? "Unavailable resume"
  const menu = (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label={`Resume: ${current}`}
                  className="flex h-8 w-full items-center justify-center text-sidebar-foreground/80 transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/40 data-popup-open:bg-sidebar-accent"
                >
                  <FileText aria-hidden="true" className="size-4" />
                </button>
              }
            />
          }
        />
        <TooltipContent side="right">{current}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="right" align="start" className="w-64">
        {/* "" stands for All resumes; resume IDs are UUIDs. */}
        <DropdownMenuRadioGroup
          value={resumeId ?? ""}
          onValueChange={(value: string) => onChange(value || undefined)}
        >
          {scopes.map((scope) => (
            <DropdownMenuRadioItem key={scope.id ?? ""} value={scope.id ?? ""}>
              <span className="flex-1 truncate">{scope.name}</span>
              {countOf && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  <span className="sr-only">, jobs: </span>
                  {countOf(scope.id)}
                </span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  return (
    <section aria-labelledby="resumes-heading">
      <h2
        id="resumes-heading"
        className={cn(
          "mb-1 px-5 text-[0.6875rem] font-semibold tracking-widest text-muted-foreground uppercase",
          collapsed && "sr-only"
        )}
      >
        Resumes
      </h2>
      {collapsed ? (
        menu
      ) : (
        <ul className="space-y-0.5 pr-3">
          <ResumeLink
            name="All resumes"
            count={countOf?.(undefined)}
            active={resumeId === undefined}
            onSelect={() => onChange(undefined)}
          />
          {resumes.map((resume) => (
            <ResumeLink
              key={resume.id}
              name={resume.title}
              status={resume.status}
              count={countOf?.(resume.id)}
              active={resumeId === resume.id}
              onSelect={() => onChange(resume.id)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function ResumeLink({
  name,
  status,
  count,
  active,
  onSelect,
}: {
  name: string
  /** Undefined for All resumes. */
  status?: ResumePickerItem["status"]
  count: number | undefined
  active: boolean
  onSelect: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
        className={cn(
          "flex h-8 w-full items-center gap-2 pr-3 pl-5 text-left text-sm text-sidebar-foreground/80 transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/40",
          active &&
            "bg-sidebar-primary/10 font-semibold text-sidebar-foreground hover:bg-sidebar-primary/15"
        )}
      >
        <span className="flex-1 truncate" title={name}>
          {name}
        </span>
        {status === "processing" && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
            Processing
          </span>
        )}
        {status === "failed" && (
          <span className="inline-flex items-center gap-1 text-xs text-red-700 dark:text-red-300">
            <CircleAlert aria-hidden="true" className="size-3" />
            Failed
          </span>
        )}
        {count !== undefined && (
          <span className="text-xs text-muted-foreground tabular-nums">
            <span className="sr-only">, jobs: </span>
            {count}
          </span>
        )}
      </button>
    </li>
  )
}
