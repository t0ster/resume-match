import type { RefObject } from "react"
import { useIsFetching, useIsMutating } from "@tanstack/react-query"
import { BriefcaseBusiness, LoaderCircle, Search, X } from "lucide-react"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#components/ui/input-group"
import { Kbd } from "#components/ui/kbd"
import { ShortcutsHelp } from "./shortcuts/shortcuts-help"

/** App bar with one reserved status slot for all pending reads and writes. */
export function AppHeader({
  query,
  onQueryChange,
  searchRef,
  searchDisabled,
  helpOpen,
  onHelpOpenChange,
}: {
  query: string
  onQueryChange: (query: string) => void
  searchRef: RefObject<HTMLInputElement | null>
  /** No job list to search. */
  searchDisabled: boolean
  helpOpen: boolean
  onHelpOpenChange: (open: boolean) => void
}) {
  const fetching = useIsFetching()
  const mutating = useIsMutating()
  return (
    // The brand spans the sidebar so search lines up with the job list.
    <header className="flex h-14 shrink-0 items-center gap-3 px-4 lg:gap-0">
      <div className="flex shrink-0 items-center gap-2.5 lg:w-60">
        <span className="flex size-8 items-center justify-center bg-foreground text-background">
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
            {query ? (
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
            ) : (
              <Kbd className="hidden sm:inline-flex">/</Kbd>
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
        <ShortcutsHelp open={helpOpen} onOpenChange={onHelpOpenChange} />
      </div>
    </header>
  )
}
