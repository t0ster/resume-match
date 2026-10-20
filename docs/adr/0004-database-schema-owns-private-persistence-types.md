# Database schema owns private persistence types

The database schema describes persistence, not shared application contracts. It exports table definitions only; its enums, interfaces and type aliases remain private. Application contracts are defined independently, rather than imported or inferred from database schema types.

Database adapters connect these representations: direct assignments let TypeScript check structural compatibility; explicit mappings handle differences. Avoid casts that bypass these checks. Duplicate shapes are acceptable at this boundary because keeping application contracts independent of storage is more important than eliminating repetition.

This rule is specific to the database boundary. Elsewhere, higher-level layers may reuse lower-level types when appropriate; duplication is not a general requirement.
