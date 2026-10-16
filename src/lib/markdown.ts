import { parse as parseYaml } from "yaml";

/** Markdown body and typed metadata, kept separate from YAML frontmatter serialization. */
export interface MarkdownWithMeta<M = Record<string, unknown>> {
  markdown: string;
  metadata: M;
}

/** CLI/file adapter: separates YAML frontmatter from Markdown; absent frontmatter yields empty metadata. */
export function parseMarkdownWithMeta(document: string): MarkdownWithMeta {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(document);
  if (!match) return { markdown: document, metadata: {} };
  const parsed: unknown = parseYaml(match[1] ?? "");
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Markdown frontmatter is not a YAML mapping");
  }
  return {
    markdown: document.slice(match[0].length),
    // SAFETY: YAML parsing above established a non-null, non-array object with string keys.
    metadata: parsed as Record<string, unknown>,
  };
}

/** CLI/file adapter: serializes metadata as YAML frontmatter before the Markdown body. */
export function serializeMarkdownWithMeta<M extends object>(document: MarkdownWithMeta<M>): string {
  return `---\n${Bun.YAML.stringify(document.metadata, null, 2)}\n---\n\n${document.markdown}`;
}
