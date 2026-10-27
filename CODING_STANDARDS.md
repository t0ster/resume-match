# Coding standards

The rules a human or an agent holds in their head while writing and reviewing code here.

## Effect

When writing Effect code, inspect the Effect dependency checkout (listed in `.external.json`) for examples of idiomatic usage, tests, module structure, and API design. Treat it as the source of truth for Effect patterns.

Always read `LLMS.md` in the Effect dependency checkout before writing any Effect code.

## Package entry points

Before changing package exports, read `backend/src/packages/README.md`. Import public root files directly; prefer focused entry points over barrel re-exports in `index.ts`.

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
