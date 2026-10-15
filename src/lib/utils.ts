import { parse as parseYaml } from "yaml";

const YAML_HEADER = /^---\n([\s\S]*?)\n---\n/;

/** Splits Markdown into its leading YAML header (raw text; undefined when absent) and the body after it. */
export function splitYamlHeader(markdown: string): { header?: string; body: string } {
  const match = YAML_HEADER.exec(markdown);
  if (!match) return { body: markdown };
  return { header: match[1] ?? "", body: markdown.slice(match[0].length) };
}

/** Parses a raw YAML header (as returned by splitYamlHeader) that must be a mapping. */
export function parseYamlMapping(header: string): Record<string, unknown> {
  const parsed: unknown = parseYaml(header);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("YAML header is not a mapping");
  }
  return parsed as Record<string, unknown>;
}
