import { defineConfig } from "vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const config = defineConfig({
  plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
  // Bind IPv4 so 127.0.0.1 works; macOS resolves `localhost` to ::1 only, and clients fall back to 127.0.0.1.
  // `.ts.net`: allow the tailnet hostname behind `tailscale serve`.
  server: { host: "127.0.0.1", allowedHosts: [".ts.net"] },
})

export default config
