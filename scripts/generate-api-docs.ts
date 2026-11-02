/**
 * Generates a single-page HTML reference from package-root exports and their JSDoc.
 * Uses the existing SWC parser; never imports or executes the documented modules.
 */
import { mkdir, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

import { type Declaration, type Expression, parse, type Span } from "@swc/core";
import { Schema } from "effect";

interface ApiSymbol {
  name: string;
  kind: string;
  description: string;
  signature: string;
  source: string;
}

const repoRoot = resolve(import.meta.dir, "..");
const root = resolve(repoRoot, "backend");
const { name: backendPackageName } = Schema.decodeUnknownSync(
  Schema.Struct({ name: Schema.String }),
)(await Bun.file(join(root, "package.json")).json());
const cruiser = await parse(await Bun.file(join(root, ".dependency-cruiser.cjs")).text(), {
  syntax: "ecmascript",
});

function cruiserConstant(name: string): Expression {
  for (const item of cruiser.body) {
    if (item.type !== "VariableDeclaration") continue;
    for (const declaration of item.declarations) {
      if (
        declaration.id.type === "Identifier" &&
        declaration.id.value === name &&
        declaration.init
      ) {
        return declaration.init;
      }
    }
  }
  throw new Error(`API docs cannot find ${name} in .dependency-cruiser.cjs`);
}

function cruiserPackageList(value: Expression): Set<string> {
  if (value.type !== "ArrayExpression") {
    throw new Error("API docs requires each package layer to be a literal array");
  }
  return new Set(
    value.elements.map((element) => {
      if (!element || element.spread || element.expression.type !== "StringLiteral") {
        throw new Error("API docs requires each package layer to contain literal package names");
      }
      return element.expression.value;
    }),
  );
}

const packageRoot = cruiserConstant("PACKAGES_ROOT");
if (packageRoot.type !== "StringLiteral") {
  throw new Error("API docs requires a literal PACKAGES_ROOT in .dependency-cruiser.cjs");
}
const packagesDir = resolve(root, packageRoot.value);
const packageLayers = cruiserConstant("PACKAGE_LAYERS");
if (packageLayers.type !== "ArrayExpression") {
  throw new Error("API docs requires a literal PACKAGE_LAYERS array in .dependency-cruiser.cjs");
}
const layers = packageLayers.elements.map((element, index) => {
  if (!element || element.spread) {
    throw new Error("API docs requires literal package layers without spreads");
  }
  const rank = packageLayers.elements.length - 1 - index;
  return { label: `Layer ${rank}`, rank, packages: cruiserPackageList(element.expression) };
});
const assignedPackages = layers.flatMap((layer) => [...layer.packages]);
if (new Set(assignedPackages).size !== assignedPackages.length) {
  throw new Error("API docs found overlapping package layers in .dependency-cruiser.cjs");
}

function packageLayer(name: string): (typeof layers)[number] {
  const layer = layers.find((layer) => layer.packages.has(name));
  if (!layer) throw new Error(`API docs cannot find a package layer for ${name}`);
  return layer;
}

async function packageDependencies(): Promise<Map<string, Map<string, boolean>>> {
  const child = Bun.spawn(
    [
      process.execPath,
      "--bun",
      "depcruise",
      relative(root, packagesDir),
      "--config",
      ".dependency-cruiser.cjs",
      "--output-type",
      "json",
    ],
    { cwd: root, stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) throw new Error(`API docs dependency analysis failed:\n${stderr || stdout}`);
  const graph = Schema.decodeUnknownSync(
    Schema.Struct({
      modules: Schema.Array(
        Schema.Struct({
          source: Schema.String,
          dependencies: Schema.Array(
            Schema.Struct({
              resolved: Schema.String,
              dependencyTypes: Schema.Array(Schema.String),
            }),
          ),
        }),
      ),
    }),
  )(JSON.parse(stdout));

  const dependencies = new Map<string, Map<string, boolean>>();
  const packagePath = (source: string) =>
    relative(packagesDir, resolve(root, source)).split(sep).join("/");
  const packageOwner = (path: string) =>
    assignedPackages.find((name) => path.startsWith(`${name}/`));
  for (const module of graph.modules) {
    const path = packagePath(module.source);
    const owner = packageOwner(path);
    if (!owner || path.split("/").some((part) => part === "tests" || part === "evals")) continue;
    const imports = dependencies.get(owner) ?? new Map<string, boolean>();
    dependencies.set(owner, imports);
    for (const dependency of module.dependencies) {
      const target = packageOwner(packagePath(dependency.resolved));
      if (!target || target === owner) continue;
      // A package dependency is type-only only when every import of it is type-only.
      const typeOnly = dependency.dependencyTypes.includes("type-only");
      imports.set(target, (imports.get(target) ?? true) && typeOnly);
    }
  }
  return dependencies;
}

const dependenciesByPackage = await packageDependencies();

const output = resolve(repoRoot, process.argv[2] ?? ".scratch/packages.html");
const files = new Map<string, Promise<ApiSymbol[]>>();
const moduleDescriptions = new Map<string, string>();
const packageDocumentationTag = /^\s*@packageDocumentation\s*$/m;

function cleanJsdoc(comment: string): string {
  return comment.replace(/^\s*\* ?/gm, "").trim();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

async function resolveSource(importer: string, specifier: string): Promise<string> {
  if (specifier.startsWith("#") || specifier.startsWith(`${backendPackageName}/`)) {
    return Bun.resolve(specifier, dirname(importer));
  }
  const base = resolve(dirname(importer), specifier);
  if (!specifier.startsWith(".")) {
    throw new Error(`API docs cannot resolve external re-export: ${specifier} in ${importer}`);
  }
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
      if (await Bun.file(candidate).exists()) return candidate;
    }
  }
  throw new Error(`API docs cannot resolve source: ${specifier} in ${importer}`);
}

function publicSymbols(
  path: string,
  ancestors: ReadonlySet<string> = new Set(),
): Promise<ApiSymbol[]> {
  if (ancestors.has(path)) throw new Error(`API docs found a re-export cycle: ${path}`);
  const existing = files.get(path);
  if (existing) return existing;
  const result = readPublicSymbols(path, new Set([...ancestors, path]));
  files.set(path, result);
  return result;
}

async function readPublicSymbols(
  path: string,
  ancestors: ReadonlySet<string>,
): Promise<ApiSymbol[]> {
  const bytes = await Bun.file(path).bytes();
  const source = Buffer.from(bytes);
  const text = source.toString();
  const leadingComment = /^\uFEFF?\s*\/\*\*([\s\S]*?)\*\//.exec(text)?.[1];
  if (leadingComment) {
    const description = cleanJsdoc(leadingComment);
    if (packageDocumentationTag.test(description)) {
      moduleDescriptions.set(path, description.replace(packageDocumentationTag, "").trim());
    }
  }
  const ast = await parse(text, { syntax: "typescript", tsx: path.endsWith(".tsx") });
  const slice = (span: Span) => source.subarray(span.start - 1, span.end - 1).toString();
  const descriptionAt = (start: number) => {
    const prefix = source.subarray(0, start - 1).toString();
    const comment = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*$/.exec(prefix)?.[1];
    const description = comment ? cleanJsdoc(comment) : "";
    return packageDocumentationTag.test(description) ? "" : description;
  };
  const symbols: ApiSymbol[] = [];
  const namespaces = new Map<string, string>();
  for (const item of ast.body) {
    if (item.type !== "ImportDeclaration") continue;
    for (const specifier of item.specifiers) {
      if (specifier.type === "ImportNamespaceSpecifier") {
        namespaces.set(specifier.local.value, item.source.value);
      }
    }
  }

  function addDeclaration(declaration: Declaration, start: number) {
    const base = {
      description: descriptionAt(start),
      source: `${relative(root, path)}:${
        source
          .subarray(0, start - 1)
          .toString()
          .split("\n").length
      }`,
    };
    if (declaration.type === "FunctionDeclaration") {
      const end = declaration.body?.span.start ?? declaration.span.end;
      symbols.push({
        ...base,
        name: declaration.identifier.value,
        kind: "function",
        signature: slice({ ...declaration.span, end }).trimEnd() + ";",
      });
    } else if (
      declaration.type === "TsInterfaceDeclaration" ||
      declaration.type === "TsTypeAliasDeclaration"
    ) {
      symbols.push({
        ...base,
        name: declaration.id.value,
        kind: declaration.type === "TsInterfaceDeclaration" ? "interface" : "type",
        signature: slice(declaration.span),
      });
    } else if (declaration.type === "ClassDeclaration") {
      symbols.push({
        ...base,
        name: declaration.identifier.value,
        kind: "class",
        signature: slice(declaration.span),
      });
    } else if (declaration.type === "VariableDeclaration") {
      for (const variable of declaration.declarations) {
        if (variable.id.type !== "Identifier") {
          throw new Error(`API docs does not support destructured exports in ${path}`);
        }
        symbols.push({
          ...base,
          name: variable.id.value,
          kind: declaration.kind,
          signature: `${declaration.kind} ${slice(variable.span)};`,
        });
      }
    } else {
      throw new Error(`API docs does not support ${declaration.type} in ${path}`);
    }
  }

  for (const item of ast.body) {
    if (item.type === "ExportDeclaration") {
      addDeclaration(item.declaration, item.span.start);
      // Public namespace objects such as job-scraper's djinni expose their referenced methods too.
      if (item.declaration.type !== "VariableDeclaration") continue;
      for (const variable of item.declaration.declarations) {
        if (variable.id.type !== "Identifier" || variable.init?.type !== "ObjectExpression")
          continue;
        for (const property of variable.init.properties) {
          if (property.type !== "KeyValueProperty" || property.key.type !== "Identifier") continue;
          const value = property.value;
          if (
            value.type !== "MemberExpression" ||
            value.object.type !== "Identifier" ||
            value.property.type !== "Identifier"
          )
            continue;
          const specifier = namespaces.get(value.object.value);
          if (!specifier) continue;
          const target = await publicSymbols(await resolveSource(path, specifier), ancestors);
          const methodName = value.property.value;
          const method = target.find((symbol) => symbol.name === methodName);
          if (!method) throw new Error(`API docs cannot resolve namespace method in ${path}`);
          symbols.push({ ...method, name: `${variable.id.value}.${property.key.value}` });
        }
      }
    } else if (item.type === "ExportNamedDeclaration") {
      if (!item.source) throw new Error(`API docs needs a source for named re-exports in ${path}`);
      const targetPath = await resolveSource(path, item.source.value);
      // `export * as X from "./self"` names this module's own exports, already documented here.
      if (
        targetPath === path &&
        item.specifiers.every((specifier) => specifier.type === "ExportNamespaceSpecifier")
      )
        continue;
      const target = await publicSymbols(targetPath, ancestors);
      for (const specifier of item.specifiers) {
        if (specifier.type !== "ExportSpecifier") {
          throw new Error(`API docs does not support ${specifier.type} in ${path}`);
        }
        const symbol = target.find((candidate) => candidate.name === specifier.orig.value);
        if (!symbol)
          throw new Error(`API docs cannot resolve re-export ${specifier.orig.value} in ${path}`);
        symbols.push({ ...symbol, name: specifier.exported?.value ?? symbol.name });
      }
    } else if (item.type === "ExportAllDeclaration") {
      symbols.push(
        ...(await publicSymbols(await resolveSource(path, item.source.value), ancestors)),
      );
    } else if (
      item.type === "ExportDefaultDeclaration" ||
      item.type === "ExportDefaultExpression"
    ) {
      throw new Error(`API docs does not support default exports in ${path}`);
    }
  }
  return symbols;
}

const packages: Array<{
  name: string;
  symbols: ApiSymbol[];
  layer: (typeof layers)[number];
  dependencies: Array<{ name: string; typeOnly: boolean }>;
  overviews: Array<{ entryPoint: string; description: string }>;
}> = [];
for (const name of [...assignedPackages].sort((a, b) => a.localeCompare(b))) {
  const directory = join(packagesDir, name);
  const symbols: ApiSymbol[] = [];
  const overviews: Array<{ entryPoint: string; description: string }> = [];
  for (const file of (await readdir(directory)).sort()) {
    if (!/\.tsx?$/.test(file) || file.endsWith(".d.ts")) continue;
    const path = join(directory, file);
    symbols.push(...(await publicSymbols(path)));
    const description = moduleDescriptions.get(path);
    if (description) overviews.push({ entryPoint: file, description });
  }
  packages.push({
    name,
    symbols,
    overviews,
    layer: packageLayer(name),
    dependencies: [...(dependenciesByPackage.get(name) ?? [])]
      .map(([name, typeOnly]) => ({ name, typeOnly }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  });
}
packages.sort((a, b) => b.layer.rank - a.layer.rank || a.name.localeCompare(b.name));

const count = packages.reduce((total, pkg) => total + pkg.symbols.length, 0);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>resume-match · Public API</title>
<script>
  (() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => {
      document.documentElement.classList.toggle("dark", systemTheme.matches);
      document.documentElement.style.colorScheme = systemTheme.matches ? "dark" : "light";
    };
    syncTheme();
    systemTheme.addEventListener("change", syncTheme);
  })();
</script>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/basecoat-css@1.0.2/dist/basecoat.cdn.min.css" integrity="sha384-XWKdrxzE2X33lI8Q03C9fIbqdLWV11whVNycR2/3bMNJY73EEQOa7rmN+SeiSCor" crossorigin="anonymous">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/styles/github.min.css" media="(prefers-color-scheme: light)" integrity="sha384-eFTL69TLRZTkNfYZOLM+G04821K1qZao/4QLJbet1pP4tcF+fdXq/9CdqAbWRl/L" crossorigin="anonymous">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/styles/github-dark.min.css" media="(prefers-color-scheme: dark)" integrity="sha384-wH75j6z1lH97ZOpMOInqhgKzFkAInZPPSPlZpYKYTOqsaizPvhQZmAtLcPKXpLyH" crossorigin="anonymous">
<script defer src="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/highlight.min.js" integrity="sha384-RH2xi4eIQ/gjtbs9fUXM68sLSi99C7ZWBRX1vDrVv6GQXRibxXLbwO2NGZB74MbU" crossorigin="anonymous"></script>
<script>document.addEventListener("DOMContentLoaded", () => { if (window.hljs) hljs.highlightAll(); });</script>
<style>
  html { scroll-padding-top: 1.5rem; }
  body { background: var(--background); color: var(--foreground); }
  a { text-decoration: none; }
  .api-layout { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 56px; max-width: 1240px; margin: auto; padding: 48px 32px; }
  .api-sidebar { position: sticky; top: 32px; align-self: start; }
  .brand { display: block; font-weight: 650; font-size: 19px; margin-bottom: 36px; letter-spacing: -.035em; }
  .nav-label, .eyebrow { color: var(--muted-foreground); font-size: 12px; margin-bottom: 12px; }
  .nav-links { display: grid; gap: 4px; }
  .nav-group { margin-bottom: 24px; }
  .nav-links .btn { justify-content: space-between; width: 100%; font-weight: 450; }
  main { min-width: 0; }
  .page-header { margin-bottom: 48px; }
  h1 { font-size: clamp(32px, 5vw, 44px); font-weight: 650; letter-spacing: -.045em; line-height: 1.2; }
  .counts, .symbol-title { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
  .layer-guide { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 24px; }
  .layer-note { color: var(--muted-foreground); font-size: 12px; line-height: 1.7; margin-top: 10px; }
  .package-section { margin-bottom: 48px; }
  .package-title { font-size: 22px; font-weight: 600; letter-spacing: -.025em; display: flex; align-items: center; gap: 10px; margin-bottom: 20px; }
  .package-overview { background: var(--muted); border-left: 3px solid var(--border); border-radius: var(--radius); padding: 16px 20px; margin-bottom: 24px; font-size: 14px; }
  .dependencies { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: -8px 0 20px; font-size: 12px; color: var(--muted-foreground); }
  .dependencies a:hover { text-decoration: underline; }
  article.card { margin-bottom: 20px; }
  article h3 { font-size: 17px; font-weight: 600; overflow-wrap: anywhere; }
  .description { white-space: pre-line; line-height: 1.7; }
  .code-panel { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
  .code-label { background: var(--muted); color: var(--muted-foreground); padding: 8px 16px; font: 12px ui-monospace, monospace; border-bottom: 1px solid var(--border); }
  pre { max-height: 32rem; tab-size: 2; margin: 0; }
  pre code { font-size: 13px; line-height: 1.7; }
  .hljs { background: transparent; }
  .source, .page-footer { color: var(--muted-foreground); font-size: 12px; overflow-wrap: anywhere; }
  .source { font-family: ui-monospace, monospace; }
  .page-footer { border-top: 1px solid var(--border); padding-top: 24px; }
  .skip-link { position: fixed; top: -100px; left: 16px; z-index: 10; }
  .skip-link:focus { top: 16px; }
  @media (max-width: 800px) { .api-layout { display: block; padding: 24px 16px; } .api-sidebar { position: static; margin-bottom: 32px; } .brand { margin-bottom: 16px; } .nav-links { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); } }
  @media print { .api-sidebar { display: none; } .api-layout { display: block; padding: 0; } pre { max-height: none; white-space: pre-wrap; } article { break-inside: avoid; } }
</style>
</head>
<body>
<a href="#main" class="btn skip-link">Skip to content</a>
<div class="api-layout">
<nav class="api-sidebar" aria-label="Packages">
<a href="#main" class="brand">resume-match</a>
${layers
  .map(
    (layer) =>
      `<div class="nav-group"><div class="nav-label">${layer.label}</div><div class="nav-links">${packages
        .filter((pkg) => pkg.layer.rank === layer.rank)
        .map(
          (pkg) =>
            `<a class="btn" data-variant="ghost" href="#${escapeHtml(pkg.name)}">${escapeHtml(pkg.name)}<span class="badge" data-variant="secondary">${pkg.symbols.length}</span></a>`,
        )
        .join("")}</div></div>`,
  )
  .join("")}
</nav>
<main id="main">
<header class="page-header"><div class="eyebrow">Package reference</div><h1>Public API</h1>
<div class="counts"><span class="badge" data-variant="outline">${packages.length} packages</span><span class="badge" data-variant="outline">${count} public symbols</span></div>
<div class="layer-guide" aria-label="Allowed dependency direction">${layers.map((layer) => `<span class="badge" data-variant="secondary">${layer.label}</span>`).join('<span aria-hidden="true">→</span>')}</div>
<p class="layer-note">Cross-package imports point downward; skipping layers is allowed, peer imports are not.<br>Layer assignments come from <code>.dependency-cruiser.cjs</code>; every package must belong to exactly one layer.<br>Dependencies are direct package imports from dependency-cruiser, including type-only imports; tests, evals, infrastructure, and npm dependencies are excluded.</p></header>
${packages
  .map(
    (
      pkg,
    ) => `<section id="${escapeHtml(pkg.name)}" class="package-section"><h2 class="package-title">${escapeHtml(pkg.name)} <span class="badge" data-variant="outline">${pkg.layer.label}</span><span class="badge" data-variant="secondary">${pkg.symbols.length}</span></h2>
${pkg.overviews.map((overview) => `<div class="package-overview">${pkg.overviews.length > 1 ? `<strong>${escapeHtml(overview.entryPoint)}</strong>` : ""}<p class="description">${escapeHtml(overview.description)}</p></div>`).join("\n")}
<div class="dependencies"><span>Depends on:</span>${pkg.dependencies.length ? pkg.dependencies.map((dependency) => `<a class="badge" data-variant="outline" href="#${escapeHtml(dependency.name)}">${escapeHtml(dependency.name)}${dependency.typeOnly ? " · type-only" : ""}</a>`).join("") : "<span>None</span>"}</div>
${pkg.symbols
  .map(
    (symbol, index) => `<article id="${escapeHtml(pkg.name)}-${index}" class="card">
<header><h3 class="symbol-title"><span class="badge" data-variant="secondary">${escapeHtml(symbol.kind)}</span><a href="#${escapeHtml(pkg.name)}-${index}">${escapeHtml(symbol.name)}</a></h3>
${symbol.description ? `<p class="description">${escapeHtml(symbol.description)}</p>` : ""}</header>
<section><div class="code-panel"><div class="code-label">TypeScript</div>
<pre><code class="language-typescript">${escapeHtml(symbol.signature)}</code></pre></div></section>
<footer><span class="source">${escapeHtml(symbol.source)}</span></footer>
</article>`,
  )
  .join("\n")}</section>`,
  )
  .join("\n")}
<footer class="page-footer">Generated with <code>bun run docs:api</code>. Styled with Basecoat and highlight.js via CDN.</footer>
</main></div>
</body></html>`;

await mkdir(dirname(output), { recursive: true });
await Bun.write(output, html);
console.log(`Generated ${count} public symbols from ${packages.length} packages → ${output}`);
