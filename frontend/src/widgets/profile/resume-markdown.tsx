import { Card, CardContent } from "#components/ui/card"

/** Shows resume Markdown as plain preformatted text; never renders it as HTML. */
export function ResumeMarkdown({ markdown }: { markdown: string }) {
  return (
    <Card size="sm" className="bg-muted shadow-none">
      <CardContent>
        <h3 className="mb-3 text-sm font-medium">Converted resume</h3>
        <pre className="max-h-[32rem] overflow-auto font-mono text-xs leading-5 break-words whitespace-pre-wrap">
          {markdown}
        </pre>
      </CardContent>
    </Card>
  )
}
