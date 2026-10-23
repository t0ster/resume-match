import type { ReactNode } from "react"
import { cn } from "cn"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty"

/** A centered explanation in place of content, with an optional action. */
export function StatusMessage({
  icon,
  title,
  description,
  action,
  alert = false,
  className,
}: {
  icon: ReactNode
  title: string
  description: ReactNode
  action?: ReactNode
  /** Announce as an error. */
  alert?: boolean
  className?: string
}) {
  return (
    <Empty
      role={alert ? "alert" : "status"}
      className={cn("m-auto p-8", className)}
    >
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}
