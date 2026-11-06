# Coding standards

The rules a human or an agent holds in their head while writing and reviewing code here.

## UI primitives

Prefer shadcn primitives whenever they fit, including prototypes. Install missing primitives rather than recreating their behavior with custom controls.

## Effect

When writing Effect code, inspect the Effect dependency checkout (listed in `.external.json`) for examples of idiomatic usage, tests, module structure, and API design. Treat it as the source of truth for Effect patterns.

Always read `LLMS.md` in the Effect dependency checkout before writing any Effect code.

## Package entry points

Before changing package exports, read `backend/src/packages/README.md`. Import public root files directly; prefer focused entry points over barrel re-exports in `index.ts`.

## Span names

Project convention, not an Effect requirement: a package's named `Effect.fn` spans tell public operations from implementation steps.

- **Public operations** — functions reachable through a package entry point (a root file), including service methods and re-exported implementations wherever they are defined — are named `<Package>.<operation>`: the owning package's PascalCase name, never an internal subsystem or store name (`Pipeline.importUrls`, not `JobImports.importUrls`).
- **Private functions** use their bare function name: `lib/` code, including internal services such as stores and functions exported only between internal files, and local helpers in entry-point files (`importJob` in `pipeline/restate.handlers.ts`).
- A public wrapper and the same-named private implementation keep separate spans: `JobList.createLabel` calls the store's `createLabel`.
- Infrastructure-generated names, such as Restate service and handler spans, stay as generated.

## Derive, don't restate

When a value set, shape or type already has an owner, derive from it instead of retyping it.

Exception: deliberately decoupled boundaries (database persistence types, external protocol shapes) restate on purpose.

```ts
// The owners
const orderStatusSchema = Schema.Literals(["pending", "in_transit", "delivered"]);
const orderSchema = Schema.Struct({ id: Schema.String, status: orderStatusSchema, total: Schema.Number });

// Bad: restated
const countsSchema = Schema.Struct({ pending: Schema.Number, inTransit: Schema.Number, delivered: Schema.Number });
const orderSummarySchema = Schema.Struct({ id: Schema.String, status: Schema.String });
interface Order { id: string; status: string; total: number }

// Good: derived
const countsSchema = Schema.Record(orderStatusSchema, Schema.Number);
const orderSummarySchema = orderSchema.mapFields(Struct.pick(["id", "status"]));
type Order = typeof orderSchema.Type;
```

## Services

- Put the service overview JSDoc on the `Service` class and method docs on its `Interface`.
- Work that needs I/O, a dependency or config is a service method; plain functions for pure work (a URL check, a slug) are fine next to the service in `service.ts`: the capability itself is the method.
- Model-calling packages use `#lib/llm` directly (no injectable model client); HTTP clients stay layer requirements.
- Alongside the Vercel `ai` helpers, packages may use Effect AI's `LanguageModel` service, provided by `languageModelLayer` from `#lib/llm`.

## Persistence

- Schema exports tables only; persistence types stay private.
- ID columns stay unbranded (no domain-brand `$type`, no private brand copies); stores decode returned IDs with the owner's schema, and invalid stored IDs are defects.
