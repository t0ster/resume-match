import { createElement } from "react"
import type { ComponentProps } from "react"
import { Streamdown, defaultComponents, defaultRehypePlugins } from "streamdown"
import type { Components, ExtraProps } from "streamdown"

const safeLinkProtocols = new Set(["http:", "https:", "mailto:"])

/** Absolute http, https or mailto URLs only; relative, malformed and other schemes stay text. */
function isSafeLinkHref(href: string | undefined) {
  if (!href || !URL.canParse(href)) return false
  return safeLinkProtocols.has(new URL(href).protocol)
}

function MarkdownLink(props: ComponentProps<"a"> & ExtraProps) {
  if (!isSafeLinkHref(props.href)) return <span>{props.children}</span>
  return createElement(defaultComponents.a, {
    ...props,
    rel: "noopener noreferrer",
  })
}

// Never loads images; shows their alt text instead.
function MarkdownImageAlt({ alt }: ComponentProps<"img"> & ExtraProps) {
  return alt ? <span>{alt}</span> : null
}

const components: Components = { a: MarkdownLink, img: MarkdownImageAlt }

// Omits defaultRehypePlugins.raw so HTML in the source is escaped as text.
const rehypePlugins = [
  defaultRehypePlugins.sanitize,
  defaultRehypePlugins.harden,
]

/** Static, sanitized Markdown with GFM; raw HTML shows as text and images as alt text. */
export function MarkdownContent({
  markdown,
  className,
}: {
  markdown: string
  className?: string
}) {
  return (
    <Streamdown
      mode="static"
      className={className}
      rehypePlugins={rehypePlugins}
      components={components}
      linkSafety={{ enabled: false }}
      controls={false}
      lineNumbers={false}
    >
      {markdown}
    </Streamdown>
  )
}
