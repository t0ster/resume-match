import { Card, CardContent } from "#components/ui/card"
import { MarkdownContent } from "#components/ui/markdown-content"

/** Shows resume Markdown rendered statically; raw HTML stays escaped text. */
export function ResumeMarkdown({ markdown }: { markdown: string }) {
  return (
    <Card size="sm" className="bg-muted shadow-none">
      <CardContent>
        <h3 className="mb-3 text-sm font-medium">Resume preview</h3>
        <div className="max-h-[32rem] overflow-auto">
          <MarkdownContent
            markdown={markdown}
            className="text-sm leading-6 break-words"
          />
        </div>
      </CardContent>
    </Card>
  )
}
