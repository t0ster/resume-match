/**
 * Generates a single-page HTML reference from package-root exports and their JSDoc.
 * Uses the existing SWC parser; never imports or executes the documented modules.
 */
import { mkdir, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

import {
  type Declaration,
  type Expression,
  parse,
  type Span,
  type VariableDeclarator,
} from "@swc/core";
import { Schema } from "effect";

interface ApiMember {
  name: string;
  description: string;
  signature: string;
}

interface ApiSymbol {
  name: string;
  /** The declared name in its source file; re-exports may rename `name`. */
  localName: string;
  kind: string;
  description: string;
  signature: string;
  source: string;
  /** Interfaces: their members, shown as a service's methods. */
  members?: ApiMember[];
  /** `Context.Service` classes: the interface they provide and their tag key. */
  service?: { interfaceName: string; key: string };
  /** `Layer.*(Tag, …)` constants: the local name of the tag they build. */
  layerFor?: string;
  /** HTTP API groups and Restate services/objects: their operations, in declaration order. */
  contract?: ApiContract;
  /** `Schema.TaggedError` classes: their HTTP status and fields as written. */
  error?: { status?: string; fields: string[] };
}

interface ApiOperation {
  name: string;
  /** HTTP endpoints: method and full path, e.g. `POST /profile/getProfile`. */
  route?: string;
  description: string;
  /** Option properties as written, e.g. `payload: getProfileInputSchema`. */
  fields: string[];
}

interface ApiContract {
  kind: string;
  key: string;
  /** Contract-wide options as written, e.g. `{ ingressPrivate: true }`. */
  options?: string;
  operations: ApiOperation[];
}

const functionNodeTypes = new Set(["ArrowFunctionExpression", "FunctionExpression"]);

/** SWC types JSX member expressions without a span; every node parsed here has one. */
const spanOf = (node: object): Span => (node as { span: Span }).span;

/** Whether an AST node holds implementation, i.e. any function expression. */
function containsFunction(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  if (functionNodeTypes.has((node as { type?: string }).type ?? "")) return true;
  return Object.values(node).some(containsFunction);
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
  return {
    label: `Layer ${rank}`,
    rank,
    packages: cruiserPackageList(element.expression),
  };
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
  const ast = await parse(text, {
    syntax: "typescript",
    tsx: path.endsWith(".tsx"),
  });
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

  /** An expression with function bodies elided: `Layer.effect(Service, …)`, `(id: Id) => …`. */
  function shortExpression(expression: Expression): string {
    if (!containsFunction(expression)) return slice(spanOf(expression));
    switch (expression.type) {
      case "ArrowFunctionExpression":
        return `${slice({
          ...expression.span,
          end: spanOf(expression.body).start,
        }).trimEnd()} …`;
      case "FunctionExpression":
        return "function (…) {…}";
      case "MemberExpression":
        return expression.property.type === "Identifier"
          ? `${shortExpression(expression.object)}.${expression.property.value}`
          : "…";
      case "CallExpression": {
        if (expression.callee.type === "Super" || expression.callee.type === "Import") return "…";
        const args = expression.arguments.map(({ expression: argument }) => {
          const text = slice(spanOf(argument));
          return !containsFunction(argument) && text.length <= 40 && !text.includes("\n")
            ? text
            : "…";
        });
        const collapsed = args.filter((arg, index) => arg !== "…" || args[index - 1] !== "…");
        return `${shortExpression(expression.callee)}(${collapsed.join(", ")})`;
      }
      default:
        return "…";
    }
  }

  /** `name: Type` when annotated, otherwise `name = <initializer without implementation>`. */
  function constSignature(variable: VariableDeclarator) {
    const { init } = variable;
    if (!init) return slice(variable.span);
    const head = slice({ ...variable.span, end: spanOf(init).start })
      .replace(/\s*=\s*$/, "")
      .trim();
    if (head.includes(":") && containsFunction(init)) return head;
    return `${head} = ${shortExpression(init)}`;
  }

  /** The tag a `Layer.*(Tag, …)` initializer builds, looking through `.pipe(…)`. */
  function layerTarget(init: Expression | undefined): string | undefined {
    let expression = init;
    while (
      expression?.type === "CallExpression" &&
      expression.callee.type === "MemberExpression" &&
      expression.callee.property.type === "Identifier" &&
      expression.callee.property.value === "pipe" &&
      expression.callee.object.type === "CallExpression"
    ) {
      expression = expression.callee.object;
    }
    if (
      expression?.type !== "CallExpression" ||
      expression.callee.type !== "MemberExpression" ||
      expression.callee.object.type !== "Identifier" ||
      expression.callee.object.value !== "Layer"
    )
      return undefined;
    const first = expression.arguments[0]?.expression;
    return first?.type === "Identifier" ? first.value : undefined;
  }

  /** `key: value` lines of an options object literal, as written. */
  function optionFields(expression: Expression | undefined): string[] {
    if (expression?.type !== "ObjectExpression") return [];
    return expression.properties.map((property) =>
      property.type === "KeyValueProperty"
        ? `${slice(spanOf(property.key))}: ${slice(spanOf(property.value))}`
        : slice(spanOf(property)),
    );
  }

  const stringArgument = (expression: Expression | undefined) =>
    expression?.type === "StringLiteral" ? expression.value : undefined;

  /** `class X extends Schema.TaggedError<X>()("Tag", { fields }, { httpApiStatus: 404 })`. */
  function taggedError(superClass: Expression | undefined): ApiSymbol["error"] {
    if (superClass?.type !== "CallExpression" || superClass.callee.type !== "CallExpression")
      return;
    const inner = superClass.callee.callee;
    if (inner.type !== "MemberExpression" || !/^Schema\.TaggedError$/.test(slice(spanOf(inner))))
      return;
    const [, fields, options] = superClass.arguments.map((argument) => argument.expression);
    const status =
      options?.type === "ObjectExpression"
        ? options.properties.find(
            (property) =>
              property.type === "KeyValueProperty" &&
              slice(spanOf(property.key)) === "httpApiStatus",
          )
        : undefined;
    return {
      ...(status?.type === "KeyValueProperty" && {
        status: slice(spanOf(status.value)),
      }),
      fields: optionFields(fields),
    };
  }

  /** `class X extends HttpApiGroup.make("g").add(HttpApiEndpoint.post(…), …).prefix("/p")`. */
  function httpGroup(superClass: Expression | undefined): ApiContract | undefined {
    const added: Expression[][] = [];
    let prefix = "";
    let expression = superClass;
    while (
      expression?.type === "CallExpression" &&
      expression.callee.type === "MemberExpression" &&
      expression.callee.property.type === "Identifier"
    ) {
      const method = expression.callee.property.value;
      const args = expression.arguments.map((argument) => argument.expression);
      if (method === "make") {
        if (
          expression.callee.object.type !== "Identifier" ||
          expression.callee.object.value !== "HttpApiGroup"
        )
          return undefined;
        const key = stringArgument(args[0]);
        if (key === undefined) return undefined;
        const operations = added.reverse().flatMap((endpoints) =>
          endpoints.flatMap((endpoint) => {
            if (
              endpoint.type !== "CallExpression" ||
              endpoint.callee.type !== "MemberExpression" ||
              endpoint.callee.object.type !== "Identifier" ||
              endpoint.callee.object.value !== "HttpApiEndpoint" ||
              endpoint.callee.property.type !== "Identifier"
            )
              throw new Error(
                `API docs does not support this HttpApiGroup.add argument in ${path}`,
              );
            const [name, route, options] = endpoint.arguments.map(
              (argument) => argument.expression,
            );
            return [
              {
                name: stringArgument(name) ?? slice(spanOf(endpoint)),
                route: `${endpoint.callee.property.value.toUpperCase()} ${prefix}${
                  stringArgument(route) ?? ""
                }`,
                description: descriptionAt(endpoint.span.start),
                fields: optionFields(options),
              },
            ];
          }),
        );
        return { kind: "HTTP API group", key, operations };
      }
      if (method === "add") added.push(args);
      else if (method === "prefix") prefix = stringArgument(args[0]) ?? prefix;
      else return undefined;
      expression = expression.callee.object;
    }
    return undefined;
  }

  /** `Restate.service|object|workflow("Key", { handler: Restate.handler({…}), … }, options?)`. */
  function restateContract(init: Expression | undefined): ApiContract | undefined {
    if (
      init?.type !== "CallExpression" ||
      init.callee.type !== "MemberExpression" ||
      init.callee.object.type !== "Identifier" ||
      init.callee.object.value !== "Restate" ||
      init.callee.property.type !== "Identifier"
    )
      return undefined;
    const kind = init.callee.property.value;
    if (kind !== "service" && kind !== "object" && kind !== "workflow") return undefined;
    const [keyArgument, handlers, options] = init.arguments.map((argument) => argument.expression);
    const key = stringArgument(keyArgument);
    if (key === undefined || handlers?.type !== "ObjectExpression") return undefined;
    const operations = handlers.properties.map((property) => {
      if (property.type !== "KeyValueProperty" || property.value.type !== "CallExpression") {
        throw new Error(`API docs does not support this Restate ${kind} handler in ${path}`);
      }
      return {
        name: slice(spanOf(property.key)),
        description: descriptionAt(spanOf(property.key).start),
        fields: optionFields(property.value.arguments[0]?.expression),
      };
    });
    return {
      kind: `Restate ${kind}`,
      key,
      ...(options && { options: slice(spanOf(options)) }),
      operations,
    };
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
        localName: declaration.identifier.value,
        kind: "function",
        signature: slice({ ...declaration.span, end }).trimEnd() + ";",
      });
    } else if (declaration.type === "TsInterfaceDeclaration") {
      symbols.push({
        ...base,
        name: declaration.id.value,
        localName: declaration.id.value,
        kind: "interface",
        signature: slice(declaration.span),
        members: declaration.body.body.flatMap((member) => {
          if (
            (member.type !== "TsPropertySignature" && member.type !== "TsMethodSignature") ||
            member.key.type !== "Identifier"
          )
            return [];
          return [
            {
              name: member.key.value,
              description: descriptionAt(member.span.start),
              signature: slice(member.span).replace(/[;,]\s*$/, ""),
            },
          ];
        }),
      });
    } else if (declaration.type === "TsTypeAliasDeclaration") {
      symbols.push({
        ...base,
        name: declaration.id.value,
        localName: declaration.id.value,
        kind: "type",
        signature: slice(declaration.span),
      });
    } else if (declaration.type === "ClassDeclaration") {
      const signature = slice(declaration.span);
      const service = /extends\s+Context\.Service<\s*\w+\s*,\s*(\w+)\s*>\(\)\(\s*"([^"]+)"/.exec(
        signature,
      );
      const contract = httpGroup(declaration.superClass ?? undefined);
      const error = taggedError(declaration.superClass ?? undefined);
      symbols.push({
        ...base,
        name: declaration.identifier.value,
        localName: declaration.identifier.value,
        kind: "class",
        signature,
        ...(service && {
          service: { interfaceName: service[1] ?? "", key: service[2] ?? "" },
        }),
        ...(contract && { contract }),
        ...(error && { error }),
      });
    } else if (declaration.type === "VariableDeclaration") {
      for (const variable of declaration.declarations) {
        if (variable.id.type !== "Identifier") {
          throw new Error(`API docs does not support destructured exports in ${path}`);
        }
        const layerFor = layerTarget(variable.init);
        const contract = restateContract(variable.init);
        symbols.push({
          ...base,
          name: variable.id.value,
          localName: variable.id.value,
          kind: declaration.kind,
          signature: `${declaration.kind} ${constSignature(variable)};`,
          ...(layerFor && { layerFor }),
          ...(contract && { contract }),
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
          symbols.push({
            ...method,
            name: `${variable.id.value}.${property.key.value}`,
          });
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
        symbols.push({
          ...symbol,
          name: specifier.exported?.value ?? symbol.name,
        });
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

type Entry =
  | { type: "symbol"; symbol: ApiSymbol }
  | {
      type: "service";
      symbol: ApiSymbol;
      methods?: ApiSymbol;
      layers: ApiSymbol[];
    }
  /** A schema constant titled by its `typeof schema.Type` alias; `aliases` holds every alias. */
  | {
      type: "schema";
      symbol: ApiSymbol;
      schema: ApiSymbol;
      aliases: ApiSymbol[];
    };

const schemaAlias = /^type \w+ = typeof (\w+)\.(Type|Encoded);?$/;

const sourceFile = (symbol: ApiSymbol) => symbol.source.replace(/:\d+$/, "");

/**
 * Folds each `Context.Service` class, its interface and the layers built for it (all from the
 * same source file) into one service entry, and each schema constant with its `typeof X.Type`
 * aliases into one schema entry at the schema's place; every other symbol stays its own entry.
 */
function packageEntries(symbols: ApiSymbol[]): Entry[] {
  const folded = new Set<ApiSymbol>();
  const services = new Map<ApiSymbol, Extract<Entry, { type: "service" }>>();
  for (const symbol of symbols) {
    if (!symbol.service) continue;
    const sameFile = symbols.filter(
      (candidate) => candidate !== symbol && sourceFile(candidate) === sourceFile(symbol),
    );
    const methods = sameFile.find(
      (candidate) =>
        (candidate.kind === "interface" || candidate.kind === "type") &&
        candidate.localName === symbol.service?.interfaceName,
    );
    const layers = sameFile.filter((candidate) => candidate.layerFor === symbol.localName);
    for (const part of [methods, ...layers]) if (part) folded.add(part);
    services.set(symbol, { type: "service", symbol, methods, layers });
  }
  const schemas = new Map<ApiSymbol, Extract<Entry, { type: "schema" }>>();
  for (const alias of symbols) {
    const target = alias.kind === "type" && schemaAlias.exec(alias.signature.trim())?.[1];
    if (!target) continue;
    const schema = symbols.find((symbol) => symbol.kind === "const" && symbol.name === target);
    if (!schema) continue;
    folded.add(alias);
    const entry = schemas.get(schema);
    if (entry) entry.aliases.push(alias);
    else
      schemas.set(schema, {
        type: "schema",
        symbol: alias,
        schema,
        aliases: [alias],
      });
  }
  for (const entry of schemas.values()) {
    // Title the card with the decoded type when both `.Type` and `.Encoded` aliases exist.
    entry.symbol = entry.aliases.find((alias) => alias.signature.includes(".Type")) ?? entry.symbol;
  }
  return symbols
    .filter((symbol) => !folded.has(symbol))
    .map((symbol) => services.get(symbol) ?? schemas.get(symbol) ?? { type: "symbol", symbol });
}

const packages: Array<{
  name: string;
  entries: Entry[];
  layer: (typeof layers)[number];
  dependencies: Array<{ name: string; typeOnly: boolean }>;
  overviews: Array<{ entryPoint: string; description: string }>;
  /** Self-namespaces such as `export * as Pipeline from "./service"`, by file. */
  namespaces: Array<{ alias: string; file: string }>;
}> = [];
for (const name of [...assignedPackages].sort((a, b) => a.localeCompare(b))) {
  const directory = join(packagesDir, name);
  const symbols: ApiSymbol[] = [];
  const overviews: Array<{ entryPoint: string; description: string }> = [];
  const namespaces: Array<{ alias: string; file: string }> = [];
  for (const file of (await readdir(directory)).sort()) {
    if (!/\.tsx?$/.test(file) || file.endsWith(".d.ts")) continue;
    const path = join(directory, file);
    symbols.push(...(await publicSymbols(path)));
    const description = moduleDescriptions.get(path);
    if (description) overviews.push({ entryPoint: file, description });
    const self = `./${file.replace(/\.tsx?$/, "")}`;
    for (const [, alias, target] of (await Bun.file(path).text()).matchAll(
      /^export \* as (\w+) from "([^"]+)";?$/gm,
    )) {
      if (alias && target === self) namespaces.push({ alias, file });
    }
  }
  // The package's own overview first, then file overviews (labeled when there are several).
  const priority = (file: string) => {
    const rank = ["index", "service", "schema"].indexOf(file.replace(/\.tsx?$/, ""));
    return rank === -1 ? 3 : rank;
  };
  overviews.sort((a, b) => priority(a.entryPoint) - priority(b.entryPoint));
  packages.push({
    name,
    entries: packageEntries(symbols),
    overviews,
    namespaces,
    layer: packageLayer(name),
    dependencies: [...(dependenciesByPackage.get(name) ?? [])]
      .map(([name, typeOnly]) => ({ name, typeOnly }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  });
}
packages.sort((a, b) => b.layer.rank - a.layer.rank || a.name.localeCompare(b.name));

const count = packages.reduce((total, pkg) => total + pkg.entries.length, 0);

/**
 * Stable fragment IDs from names (`profile.Service.getProfile`), unique across the page. A type
 * sharing its name with a value in the same package (a schema's `.Type` beside a Restate object)
 * gets `.type` appended, whatever order the files list them in.
 */
const usedIds = new Set<string>();
const typeKinds = new Set(["type", "interface"]);
const sharedNames = new Map(
  packages.map((pkg) => {
    const names = pkg.entries.map(({ symbol }) => symbol);
    const values = new Set(names.filter((s) => !typeKinds.has(s.kind)).map((s) => s.name));
    return [
      pkg.name,
      new Set(names.filter((s) => typeKinds.has(s.kind) && values.has(s.name)).map((s) => s.name)),
    ];
  }),
);
function symbolId(pkg: string, symbol: ApiSymbol): string {
  return typeKinds.has(symbol.kind) && sharedNames.get(pkg)?.has(symbol.name)
    ? anchorId(pkg, symbol.name, "type")
    : anchorId(pkg, symbol.name);
}
function anchorId(...parts: string[]): string {
  const base = parts.join(".");
  let id = base;
  for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
  usedIds.add(id);
  return id;
}

/** Per package, every documented name and the anchor of the card (or member) that documents it. */
const linkTargets = new Map<string, Map<string, string>>();
function registerName(pkg: string, name: string, id: string) {
  const names = linkTargets.get(pkg) ?? new Map<string, string>();
  linkTargets.set(pkg, names);
  if (!names.has(name)) names.set(name, id);
}

const entryGroups = ["Services", "Contracts", "Schemas and types", "Errors", "Other"] as const;
type EntryGroup = (typeof entryGroups)[number];

function entryGroup(entry: Entry): EntryGroup {
  if (entry.type === "service") return "Services";
  if (entry.type === "schema") return "Schemas and types";
  const { symbol } = entry;
  if (symbol.contract) return "Contracts";
  if (symbol.error) return "Errors";
  if (typeKinds.has(symbol.kind) || /^const \w+(:[^=]+)? = Schema\./.test(symbol.signature))
    return "Schemas and types";
  return "Other";
}

const groupSlug = (group: EntryGroup) => group.toLowerCase().replace(/\W+/g, "-");

/**
 * Source links to GitHub at the checked-out commit, so line numbers stay true after later edits.
 * Plain text when `origin` is not on GitHub or git is unavailable.
 */
function git(...args: string[]): string | undefined {
  const result = Bun.spawnSync(["git", ...args], { cwd: repoRoot });
  return result.success ? result.stdout.toString().trim() : undefined;
}
const githubRepo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(
  git("remote", "get-url", "origin") ?? "",
)?.[1];
const commit = git("rev-parse", "HEAD");
const sourceBase =
  githubRepo && commit
    ? `https://github.com/${githubRepo}/blob/${commit}/${relative(repoRoot, root)
        .split(sep)
        .join("/")}/`
    : undefined;
function sourceHtml(...sources: string[]): string {
  return `<span class="source">${sources
    .map((source) => {
      const [, file, line] = /^(.*):(\d+)$/.exec(source) ?? [];
      return sourceBase && file
        ? `<a href="${escapeHtml(
            `${sourceBase}${file.split(sep).join("/")}#L${line}`,
          )}">${escapeHtml(source)}</a>`
        : escapeHtml(source);
    })
    .join(" · ")}</span>`;
}

/**
 * JSDoc prose as HTML: blank lines split paragraphs, source line wraps are joined, `-`/`*`/`1.`
 * lines become lists, and backticks and `{@link X}` become inline code (linked in the page).
 */
function inlineProse(text: string): string {
  return escapeHtml(text)
    .replace(/\{@link(?:code|plain)?\s+([^\s}|]+)(?:[\s|]+([^}]+))?\}/g, (_, target, label) =>
      label ? `${label.trim()} (<code>${target}</code>)` : `<code>${target}</code>`,
    )
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}
function prose(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const items: string[] = [];
      const lines: string[] = [];
      let ordered = false;
      for (const line of block.split("\n").map((l) => l.trim())) {
        const item = /^([-*]|\d+[.)])\s+(.*)$/.exec(line);
        if (item) {
          ordered = /\d/.test(item[1] ?? "");
          items.push(item[2] ?? "");
        } else if (items.length) items[items.length - 1] += ` ${line}`;
        else lines.push(line);
      }
      const paragraph = lines.length ? `<p>${inlineProse(lines.join(" "))}</p>` : "";
      const tag = ordered ? "ol" : "ul";
      const list = items.length
        ? `<${tag}>${items.map((item) => `<li>${inlineProse(item)}</li>`).join("")}</${tag}>`
        : "";
      return paragraph + list;
    })
    .join("");
}

const codePanel = (code: string) =>
  `<div class="code-panel"><div class="code-label">TypeScript</div><pre><code class="language-typescript">${escapeHtml(
    code,
  )}</code></pre></div>`;
const description = (text: string) => (text ? `<div class="description">${prose(text)}</div>` : "");

const entryIds = new Map<Entry, string>();

/** A package's cards under group headings, after a contents list of every entry by group. */
function renderPackageEntries(pkg: string, entries: Entry[]): string {
  const grouped = entryGroups.flatMap((group) => {
    const members = entries.filter((entry) => entryGroup(entry) === group);
    if (!members.length) return [];
    const id = `${pkg}--${groupSlug(group)}`;
    usedIds.add(id);
    // Render in group order so the cards and the contents list agree.
    const cards =
      group === "Errors"
        ? [renderErrorTable(pkg, members)]
        : members.map((entry) => renderEntry(pkg, entry));
    return [{ group, id, members, cards }];
  });
  const toc = `<nav class="package-toc" aria-label="${escapeHtml(pkg)} contents">${grouped
    .map(
      ({ group, id, members }) =>
        `<div><a class="toc-group" href="#${escapeHtml(
          id,
        )}">${group}</a><span class="toc-items">${members
          .map((entry) => {
            const entryId = entryIds.get(entry) ?? "";
            return `<a href="#${escapeHtml(entryId)}">${escapeHtml(entry.symbol.name)}</a>`;
          })
          .join(" ")}</span></div>`,
    )
    .join("")}</nav>`;
  return `${toc}
${grouped
  .map(
    ({ group, id, members, cards }) =>
      `<div class="entry-group" id="${escapeHtml(
        id,
      )}"><h3 class="group-title">${group}<span class="badge" data-variant="secondary">${
        members.length
      }</span></h3>
${cards.join("\n")}</div>`,
  )
  .join("\n")}`;
}

/** A package's domain errors as one table: their HTTP status and fields say all a card would. */
function renderErrorTable(pkg: string, entries: Entry[]): string {
  const rows = entries.map((entry) => {
    const { symbol } = entry;
    const id = symbolId(pkg, symbol);
    registerName(pkg, symbol.name, id);
    entryIds.set(entry, id);
    const fields = symbol.error?.fields ?? [];
    return `<tr id="${escapeHtml(id)}" class="error-row">
<td><a class="error-name" href="#${escapeHtml(id)}">${escapeHtml(symbol.name)}</a></td>
<td class="status">${
      symbol.error?.status
        ? escapeHtml(symbol.error.status)
        : '<span class="none" title="No httpApiStatus">—</span>'
    }</td>
<td>${
      fields.map((field) => `<code>${escapeHtml(field)}</code>`).join("<br>") ||
      '<span class="none">None</span>'
    }</td>
<td>${description(symbol.description)}${sourceHtml(symbol.source)}</td>
</tr>`;
  });
  return `<div class="card error-table"><table class="table">
<thead><tr><th>Error</th><th>Status</th><th>Fields</th><th>Meaning</th></tr></thead>
<tbody>${rows.join("\n")}</tbody></table></div>`;
}

/**
 * A schema card's text: the type's docstring as a one-line summary above the schema's, dropped
 * when either already starts with the other.
 */
function schemaDescriptions(summary: string, details: string): string {
  const normal = (text: string) =>
    text
      .replace(/[.\s]+$/, "")
      .replace(/\s+/g, " ")
      .toLowerCase();
  if (!summary || !details || normal(details).startsWith(normal(summary)))
    return description(details || summary);
  if (normal(summary).startsWith(normal(details))) return description(summary);
  return `<div class="description summary">${prose(summary)}</div>${description(details)}`;
}

/**
 * An undocumented operation's docs from the service method of the same name: HTTP groups by their
 * key (`jobList` → job-list), Restate contracts by their own package.
 */
function inheritedDescription(pkg: string, contract: ApiContract, operation: string): string {
  const owner =
    contract.kind === "HTTP API group"
      ? contract.key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
      : pkg;
  const service = primaryServices.get(owner);
  const member = service?.methods?.members?.find((candidate) => candidate.name === operation);
  if (!service || !member?.description) return "";
  const alias = serviceNamespaces.get(owner) ?? `${owner}.Service`;
  return `${description(member.description)}<p class="inherited">From <code>${escapeHtml(
    `${alias}.${member.name}`,
  )}</code></p>`;
}

function renderEntry(pkg: string, entry: Entry): string {
  const { symbol } = entry;
  const id = symbolId(pkg, symbol);
  registerName(pkg, symbol.name, id);
  entryIds.set(entry, id);
  const title = (kind: string, extra = "") =>
    `<h4 class="symbol-title"><span class="badge" data-variant="secondary">${escapeHtml(
      kind,
    )}</span><a href="#${escapeHtml(id)}">${escapeHtml(symbol.name)}</a>${extra}</h4>`;
  const footer = `<footer>${sourceHtml(symbol.source)}</footer>`;
  const keyCode = (key: string) => ` <code class="service-key">${escapeHtml(key)}</code>`;
  if (entry.type === "schema") {
    const { schema, aliases } = entry;
    const schemaId = anchorId(pkg, schema.name);
    registerName(pkg, schema.name, schemaId);
    for (const alias of aliases) registerName(pkg, alias.name, id);
    const descriptions = schemaDescriptions(symbol.description, schema.description);
    const otherAliases = aliases.filter((alias) => alias !== symbol);
    return `<article id="${escapeHtml(id)}" class="card schema"><span id="${escapeHtml(
      schemaId,
    )}" class="anchor"></span>
<header>${title("schema", keyCode(schema.name))}
${descriptions}</header>
<section>${codePanel(
      [...otherAliases.map((alias) => alias.signature), schema.signature].join("\n\n"),
    )}</section>
<footer>${sourceHtml(...[schema, ...aliases].map((part) => part.source))}</footer>
</article>`;
  }
  const { contract } = symbol;
  if (entry.type === "symbol" && contract) {
    return `<article id="${escapeHtml(id)}" class="card contract">
<header>${title(contract.kind, keyCode(contract.key))}
${description(symbol.description)}${
      contract.options ? `<p class="source">Options: ${escapeHtml(contract.options)}</p>` : ""
    }</header>
<div class="members"><div class="eyebrow">${contract.operations.length} operations</div>
${contract.operations
  .map((operation) => {
    const operationId = anchorId(pkg, symbol.name, operation.name);
    return `<div id="${escapeHtml(operationId)}" class="member"><h5><a href="#${escapeHtml(
      operationId,
    )}">${escapeHtml(operation.name)}</a>${
      operation.route ? ` <span class="route">${escapeHtml(operation.route)}</span>` : ""
    }</h5>
${
  operation.description
    ? description(operation.description)
    : inheritedDescription(pkg, contract, operation.name)
}${operation.fields.length ? codePanel(operation.fields.join("\n")) : ""}</div>`;
  })
  .join("\n")}</div>
${footer}
</article>`;
  }
  if (entry.type === "symbol") {
    return `<article id="${escapeHtml(id)}" class="card">
<header>${title(symbol.kind)}
${description(symbol.description)}</header>
<section>${codePanel(symbol.signature)}</section>
${footer}
</article>`;
  }
  const key = symbol.service
    ? ` <code class="service-key">${escapeHtml(symbol.service.key)}</code>`
    : "";
  const methods = entry.methods;
  if (methods) registerName(pkg, methods.name, id);
  const methodsHtml = methods?.members?.length
    ? `<div class="members"><div class="eyebrow">Methods · <span class="source">${escapeHtml(
        methods.name,
      )}</span></div>
${description(methods.description === symbol.description ? "" : methods.description)}
${methods.members
  .map((member) => {
    const memberId = anchorId(pkg, symbol.name, member.name);
    return `<div id="${escapeHtml(memberId)}" class="member"><h5><a href="#${escapeHtml(
      memberId,
    )}">${escapeHtml(member.name)}</a></h5>
${description(member.description)}${codePanel(member.signature)}</div>`;
  })
  .join("\n")}</div>`
    : methods
      ? `<section>${codePanel(methods.signature)}</section>`
      : "";
  const layersHtml = entry.layers.length
    ? `<div class="members"><div class="eyebrow">Layers</div>
${entry.layers
  .map((layer) => {
    const layerId = symbolId(pkg, layer);
    registerName(pkg, layer.name, layerId);
    return `<div id="${escapeHtml(layerId)}" class="member"><h5><a href="#${escapeHtml(
      layerId,
    )}">${escapeHtml(layer.name)}</a></h5>
${description(layer.description)}${codePanel(layer.signature)}</div>`;
  })
  .join("\n")}</div>`
    : "";
  return `<article id="${escapeHtml(id)}" class="card service">
<header>${title("service", key)}
${description(symbol.description)}</header>
${methodsHtml}
${layersHtml}
${footer}
</article>`;
}
/** Each package's `Service` entry, whose methods document the package's operations. */
const primaryServices = new Map(
  packages.flatMap((pkg) =>
    pkg.entries.flatMap((entry) =>
      entry.type === "service" && entry.symbol.name === "Service"
        ? [[pkg.name, entry] as const]
        : [],
    ),
  ),
);

/** The namespace each package's service module is imported as (`Pipeline`). */
const serviceNamespaces = new Map(
  packages.flatMap((pkg) =>
    pkg.namespaces.flatMap(({ alias, file }) =>
      file.replace(/\.tsx?$/, "") === "service" ? [[pkg.name, alias] as const] : [],
    ),
  ),
);

const renderedEntries = new Map(
  packages.map((pkg) => [pkg.name, renderPackageEntries(pkg.name, pkg.entries)]),
);

/**
 * Link targets for names in code: a package's own names first, then names that only one package
 * documents. Ambiguous names (each package's `Service`, `layer`) link only inside their package.
 */
const owners = new Map<string, Set<string>>();
for (const [pkg, names] of linkTargets) {
  for (const name of names.keys()) owners.set(name, (owners.get(name) ?? new Set()).add(pkg));
}
/**
 * Names docstrings reach a package by: its module namespaces (`Pipeline`, `PipelineRestate`) and
 * its schema namespace (`PipelineSchema`). `Pipeline.classifyJobs` then links to the service
 * method; `Postings.identifyPage` and `PipelineSchema.JobImported` to the package's own names.
 */
const aliasEntries = packages.flatMap((pkg) => {
  const service = primaryServices.get(pkg.name);
  const pascal = pkg.name.includes("/")
    ? undefined
    : pkg.name.replace(/(^|-)(\w)/g, (_, __, letter: string) => letter.toUpperCase());
  return [
    ...pkg.namespaces.map(({ alias, file }) => {
      const base =
        file.replace(/\.tsx?$/, "") === "service" && service ? entryIds.get(service) : undefined;
      return [alias, { pkg: pkg.name, ...(base && { base }) }] as const;
    }),
    ...(pascal ? [[`${pascal}Schema`, { pkg: pkg.name }] as const] : []),
  ];
});
const aliasCounts = new Map<string, number>();
for (const [alias] of aliasEntries) aliasCounts.set(alias, (aliasCounts.get(alias) ?? 0) + 1);

const links = {
  aliases: Object.fromEntries(aliasEntries.filter(([alias]) => aliasCounts.get(alias) === 1)),
  local: Object.fromEntries(
    [...linkTargets].map(([pkg, names]) => [pkg, Object.fromEntries(names)]),
  ),
  global: Object.fromEntries(
    [...owners].flatMap(([name, pkgs]) => {
      const [pkg] = pkgs;
      const id = pkgs.size === 1 && pkg ? linkTargets.get(pkg)?.get(name) : undefined;
      return id ? [[name, id]] : [];
    }),
  ),
};

/** Runs in the page: highlights code, links documented names in it, and filters by search. */
const pageScript = `
const links = JSON.parse(document.getElementById("api-links").textContent);
/**
 * The longest documented prefix of a dotted name, and its anchor. The head is a documented name
 * or a package namespace (\`Profile\` is both); whichever reaches further wins.
 */
function resolve(segments, local) {
  const [head, ...rest] = segments;
  const walk = (id, pkg) => {
    let used = id ? 1 : 0;
    for (const segment of rest) {
      const next =
        (id && document.getElementById(id + "." + segment) ? id + "." + segment : undefined) ??
        (pkg ? links.local[pkg]?.[segment] : undefined);
      if (!next) break;
      id = next;
      pkg = undefined;
      used = used ? used + 1 : 2;
    }
    return id && used ? { id, used } : undefined;
  };
  const alias = links.aliases[head];
  const byName = walk(local[head] ?? links.global[head], undefined);
  const byAlias = alias ? walk(alias.base, alias.pkg) : undefined;
  return (byAlias?.used ?? 0) > (byName?.used ?? 0) ? byAlias : byName ?? byAlias;
}
function linkCode(code) {
  const article = code.closest("article, tr");
  const own = new Set(article ? [article.id, ...[...article.querySelectorAll("[id]")].map((el) => el.id)] : []);
  const local = links.local[code.closest(".package-section")?.id] ?? {};
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement.closest(".hljs-comment, .hljs-string, a") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    const pattern = /[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*/g;
    let fragment = null;
    let last = 0;
    const append = (index, name, id) => {
      fragment ??= document.createDocumentFragment();
      fragment.append(text.slice(last, index));
      const link = document.createElement("a");
      link.href = "#" + id;
      link.className = "code-link";
      link.textContent = name;
      fragment.append(link);
      last = index + name.length;
    };
    for (let match; (match = pattern.exec(text)); ) {
      const segments = match[0].split(".");
      const resolved = resolve(segments, local);
      if (resolved && !own.has(resolved.id)) {
        append(match.index, segments.slice(0, resolved.used).join("."), resolved.id);
      } else if (segments.length > 1) {
        // An unknown chain (\`input.requestId\`): link its names one by one.
        let offset = match.index;
        for (const segment of segments) {
          const id = local[segment] ?? links.global[segment];
          if (id && !own.has(id)) append(offset, segment, id);
          offset += segment.length + 1;
        }
      }
    }
    if (fragment) {
      fragment.append(text.slice(last));
      node.replaceWith(fragment);
    }
  }
}
function filter(query) {
  const q = query.trim().toLowerCase();
  for (const article of document.querySelectorAll("main article, main tr.error-row")) {
    article.dataset.search ??= [...article.querySelectorAll(".symbol-title a, h5 a, .service-key, .error-name")]
      .map((el) => el.textContent).join(" ").toLowerCase();
    article.hidden = Boolean(q) && !article.dataset.search.includes(q);
  }
  for (const el of document.querySelectorAll(".entry-group, .package-section")) {
    el.hidden = Boolean(q) && !el.querySelector("article:not([hidden]), tr.error-row:not([hidden])");
  }
  for (const el of document.querySelectorAll(".package-toc, .package-overview, .dependencies")) el.hidden = Boolean(q);
  document.querySelector(".search-empty").hidden = !q || Boolean(document.querySelector("main article:not([hidden]), main tr.error-row:not([hidden])"));
}
document.addEventListener("DOMContentLoaded", () => {
  if (window.hljs) hljs.highlightAll();
  for (const code of document.querySelectorAll("pre code, .description code, .inherited code, .error-table td code")) linkCode(code);
  const search = document.getElementById("api-search");
  search.addEventListener("input", () => filter(search.value));
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && document.activeElement !== search) { event.preventDefault(); search.focus(); }
    if (event.key === "Escape" && document.activeElement === search) { search.value = ""; filter(""); search.blur(); }
  });
});
`;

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
<script id="api-links" type="application/json">${JSON.stringify(links).replace(
  /</g,
  "\\u003c",
)}</script>
<script>${pageScript}</script>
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
  article h4 { font-size: 17px; font-weight: 600; overflow-wrap: anywhere; }
  .group-title { font-size: 15px; font-weight: 600; color: var(--muted-foreground); text-transform: uppercase; letter-spacing: .04em; display: flex; align-items: center; gap: 8px; margin: 32px 0 16px; }
  .package-toc { display: grid; gap: 10px; margin: 0 0 24px; padding: 16px 20px; border: 1px solid var(--border); border-radius: var(--radius); font-size: 13px; }
  .package-toc > div { display: grid; grid-template-columns: 140px minmax(0, 1fr); gap: 12px; }
  .package-toc .toc-group { font-weight: 600; }
  .package-toc .toc-items { line-height: 1.9; }
  .package-toc .toc-items a { font-family: ui-monospace, monospace; font-size: 12px; margin-right: 6px; white-space: nowrap; }
  .package-toc a:hover, .code-link:hover { text-decoration: underline; }
  .code-link { color: inherit; text-decoration: underline dotted; text-underline-offset: 3px; }
  .search { width: 100%; margin-bottom: 28px; }
  .search-empty { color: var(--muted-foreground); }
  .description { line-height: 1.7; }
  .description p, .description ul, .description ol { margin: 0 0 8px; }
  .description ul, .description ol { padding-left: 20px; }
  .description ul { list-style: disc; }
  .description ol { list-style: decimal; }
  .description code, .error-table td code { font-family: ui-monospace, monospace; font-size: 0.9em; background: var(--muted); border-radius: 4px; padding: 1px 4px; }
  .error-table { padding: 0; overflow-x: auto; }
  .error-table table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .error-table th, .error-table td { text-align: left; vertical-align: top; padding: 10px 12px; border-bottom: 1px solid var(--border); }
  .error-table tr:last-child td { border-bottom: 0; }
  .error-table .status { font-family: ui-monospace, monospace; }
  .error-table .error-name { font-weight: 600; }
  .error-table .none { color: var(--muted-foreground); }
  .error-table .description { margin-bottom: 4px; }
  .source a { color: inherit; }
  .description.summary { font-weight: 500; }
  .inherited { color: var(--muted-foreground); font-size: 12px; margin: 0 0 8px; }
  tr:target { background: var(--accent); }
  .code-panel { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
  .code-label { background: var(--muted); color: var(--muted-foreground); padding: 8px 16px; font: 12px ui-monospace, monospace; border-bottom: 1px solid var(--border); }
  pre { max-height: 32rem; tab-size: 2; margin: 0; }
  pre code { font-size: 13px; line-height: 1.7; }
  .hljs { background: transparent; }
  .service-key { font-size: 12px; font-weight: 400; color: var(--muted-foreground); }
  .members { display: grid; gap: 16px; margin-top: 8px; }
  .member { border-left: 2px solid var(--border); padding-left: 16px; display: grid; gap: 8px; }
  .member h5 { font: 600 14px ui-monospace, monospace; }
  .anchor { display: block; height: 0; }
  .route { font-weight: 400; color: var(--muted-foreground); margin-left: 8px; }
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
<input id="api-search" class="input search" type="search" placeholder="Search names ( / )" aria-label="Search names" autocomplete="off">
${layers
  .map(
    (layer) =>
      `<div class="nav-group"><div class="nav-label">${
        layer.label
      }</div><div class="nav-links">${packages
        .filter((pkg) => pkg.layer.rank === layer.rank)
        .map(
          (pkg) =>
            `<a class="btn" data-variant="ghost" href="#${escapeHtml(pkg.name)}">${escapeHtml(
              pkg.name,
            )}<span class="badge" data-variant="secondary">${pkg.entries.length}</span></a>`,
        )
        .join("")}</div></div>`,
  )
  .join("")}
</nav>
<main id="main">
<header class="page-header"><div class="eyebrow">Package reference</div><h1>Public API</h1>
<div class="counts"><span class="badge" data-variant="outline">${
  packages.length
} packages</span><span class="badge" data-variant="outline">${count} entries</span></div>
<div class="layer-guide" aria-label="Allowed dependency direction">${layers
  .map((layer) => `<span class="badge" data-variant="secondary">${layer.label}</span>`)
  .join('<span aria-hidden="true">→</span>')}</div>
<p class="search-empty" hidden>No names match.</p>
<p class="layer-note">Cross-package imports point downward; skipping layers is allowed, peer imports are not.<br>Layer assignments come from <code>.dependency-cruiser.cjs</code>; every package must belong to exactly one layer.<br>Dependencies are direct package imports from dependency-cruiser, including type-only imports; tests, evals, infrastructure, and npm dependencies are excluded.</p></header>
${packages
  .map(
    (pkg) => `<section id="${escapeHtml(
      pkg.name,
    )}" class="package-section"><h2 class="package-title">${escapeHtml(
      pkg.name,
    )} <span class="badge" data-variant="outline">${
      pkg.layer.label
    }</span><span class="badge" data-variant="secondary">${pkg.entries.length}</span></h2>
${pkg.overviews
  .map(
    (overview) =>
      `<div class="package-overview">${
        pkg.overviews.length > 1 ? `<strong>${escapeHtml(overview.entryPoint)}</strong>` : ""
      }${description(overview.description)}</div>`,
  )
  .join("\n")}
<div class="dependencies"><span>Depends on:</span>${
      pkg.dependencies.length
        ? pkg.dependencies
            .map(
              (dependency) =>
                `<a class="badge" data-variant="outline" href="#${escapeHtml(
                  dependency.name,
                )}">${escapeHtml(dependency.name)}${dependency.typeOnly ? " · type-only" : ""}</a>`,
            )
            .join("")
        : "<span>None</span>"
    }</div>
${renderedEntries.get(pkg.name) ?? ""}</section>`,
  )
  .join("\n")}
<footer class="page-footer">Generated with <code>bun run docs:api</code>. Styled with Basecoat and highlight.js via CDN.</footer>
</main></div>
</body></html>`;

await mkdir(dirname(output), { recursive: true });
await Bun.write(output, html);
console.log(`Generated ${count} entries from ${packages.length} packages → ${output}`);
