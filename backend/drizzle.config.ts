import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/packages/*/lib/tables.ts",
  out: "./src/packages/db/migrations",
  dbCredentials: { url },
});
