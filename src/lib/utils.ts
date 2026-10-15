const YAML_HEADER = /^---\n([\s\S]*?)\n---\n/;

/** Splits Markdown into its leading YAML header (raw text; undefined when absent) and the body after it. */
export function splitYamlHeader(markdown: string): { header?: string; body: string } {
  const match = YAML_HEADER.exec(markdown);
  if (!match) return { body: markdown };
  return { header: match[1] ?? "", body: markdown.slice(match[0].length) };
}
