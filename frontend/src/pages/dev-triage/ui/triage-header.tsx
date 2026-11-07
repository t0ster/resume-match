import { BriefcaseBusiness, Search, X } from "lucide-react"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#components/ui/input-group"

/** App bar: brand and job search. */
export function TriageHeader({
  query,
  onQueryChange,
}: {
  query: string
  onQueryChange: (query: string) => void
}) {
  return (
    // The brand spans the sidebar so search lines up with the job list.
    <header className="flex h-14 shrink-0 items-center gap-3 px-4 lg:gap-0">
      <div className="flex shrink-0 items-center gap-2.5 lg:w-60">
        <span className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
          <BriefcaseBusiness aria-hidden="true" className="size-4" />
        </span>
        <span className="hidden text-sm font-semibold tracking-tight sm:inline">
          Job triage
        </span>
      </div>
      <form
        role="search"
        className="max-w-2xl flex-1"
        onSubmit={(event) => event.preventDefault()}
      >
        <InputGroup className="h-10">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            // The clear button below replaces the browser's own.
            className="[&::-webkit-search-cancel-button]:appearance-none"
            aria-label="Search jobs"
            placeholder="Search company or title"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            {query && (
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear search"
                onClick={(event) => {
                  onQueryChange("")
                  event.currentTarget
                    .closest("form")
                    ?.querySelector("input")
                    ?.focus()
                }}
              >
                <X aria-hidden="true" />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
    </header>
  )
}
