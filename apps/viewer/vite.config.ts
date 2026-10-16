import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const config = defineConfig(({ mode }) => {
  // Server functions call root packages, which read gateway settings from the root .env.
  const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
  Object.assign(process.env, loadEnv(mode, repoRoot, ""), process.env);

  return {
    resolve: { tsconfigPaths: true },
    plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
  };
});

export default config;
