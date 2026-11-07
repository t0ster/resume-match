import { useRef } from "react"
import { useIsFetching, useIsMutating } from "@tanstack/react-query"
import { cn } from "cn"
import { BriefcaseBusiness, LoaderCircle, Search, X } from "lucide-react"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#components/ui/input-group"
import { Separator } from "#components/ui/separator"
import { SidebarToggle } from "./sidebar/sidebar-toggle"

/** App bar with one reserved status slot for all pending reads and writes. */
export function AppHeader({
  query,
  onQueryChange,
  searchDisabled,
  sidebarCollapsed,
  onSidebarCollapsedChange,
}: {
  query: string
  onQueryChange: (query: string) => void
  /** No job list to search. */
  searchDisabled: boolean
  /** At lg+, the logo shrinks to its icon over the 56px rail. */
  sidebarCollapsed: boolean
  onSidebarCollapsedChange: (collapsed: boolean) => void
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const fetching = useIsFetching()
  const mutating = useIsMutating()
  return (
    // The brand spans the sidebar, so the toggle and search start at the job list's edge.
    <header className="flex h-14 shrink-0 items-center gap-3 px-4 lg:gap-0">
      <div
        className={cn(
          "flex shrink-0 items-center gap-2.5",
          // Collapsed, the cell spans the 56px rail and centres the logo over it.
          sidebarCollapsed ? "lg:-ml-4 lg:w-14 lg:justify-center" : "lg:w-60"
        )}
      >
        <span className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
          <BriefcaseBusiness aria-hidden="true" className="size-4" />
        </span>
        <span
          className={cn(
            "hidden text-sm font-semibold tracking-tight sm:inline",
            sidebarCollapsed && "lg:hidden"
          )}
        >
          Job triage
        </span>
      </div>
      <div className="hidden h-5 items-center gap-2 lg:mr-3 lg:flex">
        <SidebarToggle
          collapsed={sidebarCollapsed}
          onChange={onSidebarCollapsedChange}
        />
        <Separator orientation="vertical" />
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
            ref={searchRef}
            type="search"
            // The clear button below replaces the browser's own.
            className="[&::-webkit-search-cancel-button]:appearance-none"
            aria-label="Search jobs"
            placeholder="Search company or title"
            disabled={searchDisabled}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            {query && (
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => {
                  onQueryChange("")
                  searchRef.current?.focus()
                }}
              >
                <X aria-hidden="true" />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
      <div className="ml-auto flex items-center">
        <span
          role="status"
          className="flex size-8 shrink-0 items-center justify-center text-muted-foreground"
        >
          {(fetching > 0 || mutating > 0) && (
            <>
              <LoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              <span className="sr-only">
                {mutating > 0 ? "Saving changes" : "Loading"}
              </span>
            </>
          )}
        </span>
      </div>
    </header>
  )
}
